import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Worker } from 'node:worker_threads';
import {
  fastEvalTasks,
  summarizeEval,
  type EvalResult,
  type EvalSummary,
  type EvalTask,
} from './eval-runner.ts';
import {
  ACTOR_PARAM_END,
  OFF_W_PI,
  PARAM_COUNT,
  adamStep,
  createAdam,
  initWeights,
  loadCheckpoint,
  saveCheckpoint,
} from './model.ts';
import type { Cadence, Mode } from './scenarios.ts';

const REPO_ROOT = resolve(fileURLToPath(new URL('../..', import.meta.url)));
const DEFAULT_OUT_DIR = join(REPO_ROOT, 'artifacts/ai-train');
const WORKER_URL = new URL('./worker.ts', import.meta.url);

interface RolloutReply {
  type: 'rollout';
  mode: Mode;
  count: number;
  advSum: number;
  advSqSum: number;
  episodes: number;
  wins: number;
  returnSum: number;
  timeSum: number;
  roundSum: number;
  bossesSum: number;
  waitActions: number;
}

interface GradReply {
  type: 'grad';
  grad: Float32Array;
  n: number;
  totalLoss: number;
  pgLoss: number;
  vfLoss: number;
  entropy: number;
  approxKl: number;
  clipFrac: number;
}

interface EvalReply {
  type: 'eval';
  results: EvalResult[];
}

type WorkerReply = RolloutReply | GradReply | EvalReply;

class ManagedWorker {
  readonly id: number;
  readonly mode: Mode;
  private worker: Worker;
  private waiter: ((msg: WorkerReply) => void) | null = null;
  private rejecter: ((err: Error) => void) | null = null;

  constructor(id: number, mode: Mode, slot: number, cadence: Cadence, maxHorizon: number) {
    this.id = id;
    this.mode = mode;
    this.worker = new Worker(WORKER_URL, {
      workerData: { workerId: id, mode, slot, cadence, maxHorizon },
    });
    this.worker.on('message', (msg: WorkerReply) => {
      const cb = this.waiter;
      this.waiter = null;
      this.rejecter = null;
      if (cb) cb(msg);
    });
    this.worker.on('error', (err: Error) => {
      const rej = this.rejecter;
      this.waiter = null;
      this.rejecter = null;
      if (rej) rej(err);
      else console.error(`Worker ${id} error:`, err);
    });
  }

  request<T extends WorkerReply>(payload: unknown): Promise<T> {
    return new Promise<T>((res, rej) => {
      if (this.waiter) {
        rej(new Error(`Worker ${this.id} busy`));
        return;
      }
      this.waiter = res as (msg: WorkerReply) => void;
      this.rejecter = rej;
      this.worker.postMessage(payload);
    });
  }

  terminate(): Promise<number> {
    return this.worker.terminate();
  }
}

function buildWorkerModes(numWorkers: number): { mode: Mode; slot: number }[] {
  if (numWorkers === 64) {
    const out: { mode: Mode; slot: number }[] = [];
    for (let i = 0; i < 40; i++) out.push({ mode: 'normal', slot: i });
    for (let i = 0; i < 10; i++) out.push({ mode: 'trial', slot: i });
    for (let i = 0; i < 8; i++) out.push({ mode: 'endless', slot: i });
    for (let i = 0; i < 6; i++) out.push({ mode: 'tribulation', slot: i });
    return out;
  }
  const weights: [Mode, number][] = [
    ['normal', 0.625],
    ['trial', 0.15625],
    ['endless', 0.125],
    ['tribulation', 0.09375],
  ];
  const counts = weights.map(([, w]) => Math.max(1, Math.round(numWorkers * w)));
  while (counts.reduce((a, b) => a + b, 0) > numWorkers) {
    const idx = counts.indexOf(Math.max(...counts));
    counts[idx]--;
  }
  while (counts.reduce((a, b) => a + b, 0) < numWorkers) {
    counts[0]++;
  }
  const out: { mode: Mode; slot: number }[] = [];
  counts.forEach((cnt, idx) => {
    const mode = weights[idx][0];
    for (let s = 0; s < cnt; s++) out.push({ mode, slot: s });
  });
  return out;
}

async function runPoolEval(
  workers: ManagedWorker[],
  tasks: EvalTask[],
  weights: Float32Array | null,
): Promise<EvalResult[]> {
  const buckets: { task: EvalTask; idx: number }[][] = workers.map(() => []);
  for (let i = 0; i < tasks.length; i++) {
    buckets[i % workers.length].push({ task: tasks[i], idx: i });
  }
  const active = workers
    .map((w, i) => ({ w, items: buckets[i] }))
    .filter((b) => b.items.length > 0);
  const replies = await Promise.all(
    active.map((b) =>
      b.w.request<EvalReply>({ type: 'eval', weights, tasks: b.items.map((x) => x.task) }),
    ),
  );
  const out = new Array<EvalResult>(tasks.length);
  for (let a = 0; a < active.length; a++) {
    const items = active[a].items;
    const res = replies[a].results;
    for (let k = 0; k < items.length; k++) {
      out[items[k].idx] = res[k];
    }
  }
  return out;
}

function formatSummaryLine(label: string, s: EvalSummary): string {
  const p = (v: number) => `${(v * 100).toFixed(1)}%`;
  const rDual = s.campaign.byRoot.dual ? p(s.campaign.byRoot.dual.rate) : '-';
  const rTri = s.campaign.byRoot.triple ? p(s.campaign.byRoot.triple.rate) : '-';
  const rQuad = s.campaign.byRoot.quad ? s.campaign.byRoot.quad.avgStages.toFixed(2) : '-';
  const rFive = s.campaign.byRoot.five ? s.campaign.byRoot.five.avgStages.toFixed(2) : '-';
  const rNone = s.campaign.byRoot.none ? s.campaign.byRoot.none.avgStages.toFixed(2) : '-';
  const hi =
    s.highTrib.total > 0
      ? ` | hiTrib(6-12)=${p(s.highTrib.winRate)}/clean=${p(s.highTrib.cleanWinRate)}(hits=${s.highTrib.avgHits.toFixed(1)})`
      : '';
  return `${label}: score=${s.compositeScore.toFixed(2)} | camp=${p(s.campaign.clearRate)}(avg${s.campaign.avgStagesCleared.toFixed(2)}, 双${rDual}, 三${rTri}, 四${rQuad}, 五${rFive}, 无${rNone}, 铁${s.campaign.avgIron.toFixed(1)}) | trial=${p(s.trial.winRate)}(${s.trial.avgKings.toFixed(1)}k) | end=${s.endless.avgRound.toFixed(2)}r/${s.endless.avgBosses.toFixed(1)}b | trib=${p(s.tribulation.winRate)}/clean=${p(s.tribulation.cleanWinRate)}(hits=${s.tribulation.avgHits.toFixed(1)})${hi}`;
}

async function main() {
  const args = process.argv.slice(2);
  let iters = 1200;
  let horizon = 256;
  let epochs = 3;
  let mbCount = 6;
  let maxLr = 6e-4;
  let minLr = 5e-5;
  let criticLrMult = 2.0;
  let entStart = 0.008;
  let entEnd = 0.0005;
  let gamma = 0.996;
  let gaeLambda = 0.97;
  let weightDecay = 2e-4;
  let logitL2 = 3e-4;
  let evalEvery = 40;
  let resumePath: string | null = null;
  let resumeActorScale = 1;
  let criticWarmup = 0;
  let resetBest = false;
  let noGlobalBest = false;
  let cadence: Cadence = 'adaptive';
  let tag = 'run';
  let jobs = Math.min(64, availableParallelism());

  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '--iters') iters = Number(args[++i]);
    else if (a === '--horizon') horizon = Number(args[++i]);
    else if (a === '--epochs') epochs = Number(args[++i]);
    else if (a === '--mb') mbCount = Number(args[++i]);
    else if (a === '--lr') maxLr = Number(args[++i]);
    else if (a === '--min-lr') minLr = Number(args[++i]);
    else if (a === '--critic-lr-mult') criticLrMult = Number(args[++i]);
    else if (a === '--ent-start') entStart = Number(args[++i]);
    else if (a === '--ent-end') entEnd = Number(args[++i]);
    else if (a === '--gamma') gamma = Number(args[++i]);
    else if (a === '--gae-lambda') gaeLambda = Number(args[++i]);
    else if (a === '--weight-decay') weightDecay = Number(args[++i]);
    else if (a === '--logit-l2') logitL2 = Number(args[++i]);
    else if (a === '--eval-every') evalEvery = Number(args[++i]);
    else if (a === '--resume') resumePath = resolve(args[++i]);
    else if (a === '--resume-actor-scale') resumeActorScale = Number(args[++i]);
    else if (a === '--critic-warmup') criticWarmup = Math.max(0, Number(args[++i]));
    else if (a === '--reset-best') resetBest = true;
    else if (a === '--no-global-best') noGlobalBest = true;
    else if (a === '--cadence') cadence = args[++i] as Cadence;
    else if (a === '--tag') tag = args[++i];
    else if (a === '--jobs') jobs = Math.max(1, Number(args[++i]));
  }

  mkdirSync(DEFAULT_OUT_DIR, { recursive: true });
  const metricsPath = join(DEFAULT_OUT_DIR, `metrics-${tag}.jsonl`);
  const bestPath = join(DEFAULT_OUT_DIR, 'best.json');
  const latestPath = join(DEFAULT_OUT_DIR, 'latest.json');
  const latestTagPath = join(DEFAULT_OUT_DIR, `latest-${tag}.json`);
  const bestTagPath = join(DEFAULT_OUT_DIR, `best-${tag}.json`);

  let weights = initWeights(20261209);
  let startIter = 1;
  let totalSteps = 0;
  if (resumePath) {
    const ck = loadCheckpoint(resumePath);
    weights = ck.weights;
    if (resumeActorScale !== 1 && Number.isFinite(resumeActorScale) && resumeActorScale > 0) {
      for (let i = OFF_W_PI; i < ACTOR_PARAM_END; i++) {
        weights[i] *= resumeActorScale;
      }
      console.log(
        `Scaled actor output head [${OFF_W_PI}..${ACTOR_PARAM_END}) by ${resumeActorScale}`,
      );
    }
    startIter = (ck.meta.iter || 0) + 1;
    totalSteps = ck.meta.totalSteps || 0;
    console.log(`Resumed from ${resumePath} at iter=${startIter}, totalSteps=${totalSteps}`);
  }

  const adam = createAdam();
  const specs = buildWorkerModes(jobs);
  const workers = specs.map((sp, i) => new ManagedWorker(i, sp.mode, sp.slot, cadence, horizon));

  const fastTasks = fastEvalTasks(cadence);
  console.log(
    `Launching PPO training: workers=${workers.length} (normal=${specs.filter((s) => s.mode === 'normal').length}, trial=${specs.filter((s) => s.mode === 'trial').length}, endless=${specs.filter((s) => s.mode === 'endless').length}, trib=${specs.filter((s) => s.mode === 'tribulation').length}), horizon=${horizon}, cadence=${cadence}, iters=${iters}, logitL2=${logitL2}, fastEval=${fastTasks.length} tasks`,
  );

  let bestScore = -Infinity;
  let bestTagScore = -Infinity;
  if (!resetBest && existsSync(bestPath)) {
    try {
      const prevBest = JSON.parse(readFileSync(bestPath, 'utf8')) as { meta?: { score?: number } };
      if (typeof prevBest.meta?.score === 'number' && Number.isFinite(prevBest.meta.score)) {
        bestScore = prevBest.meta.score;
      }
    } catch {
      // ignore invalid existing best file
    }
  }
  if (!resetBest && resumePath && existsSync(bestTagPath)) {
    try {
      const prevTagBest = JSON.parse(readFileSync(bestTagPath, 'utf8')) as {
        meta?: { score?: number };
      };
      if (typeof prevTagBest.meta?.score === 'number' && Number.isFinite(prevTagBest.meta.score)) {
        bestTagScore = prevTagBest.meta.score;
      }
    } catch {
      // ignore invalid existing tag best file
    }
  }
  const clipEps = 0.2;
  const vfCoef = 0.5;
  const actorMaxGradNorm = 0.5;
  const criticMaxGradNorm = 1.5;

  const aggGrad = new Float32Array(PARAM_COUNT);
  const startedAt = Date.now();

  try {
    // Baseline reference on fast held-out suite
    const tBase = Date.now();
    const baseResults = await runPoolEval(workers, fastTasks, null);
    const baseSummary = summarizeEval(baseResults);
    console.log(
      `[Fast Eval Baseline | ${((Date.now() - tBase) / 1000).toFixed(1)}s] ${formatSummaryLine('autoplayInput', baseSummary)}`,
    );
    writeFileSync(
      join(DEFAULT_OUT_DIR, `fast-baseline-${cadence}.json`),
      JSON.stringify(baseSummary, null, 2),
    );

    for (let iter = startIter; iter < startIter + iters; iter++) {
      const iterT0 = Date.now();
      const localIter = iter - startIter + 1;
      const effIters = Math.max(1, iters - criticWarmup);
      const activeIter = Math.max(0, localIter - criticWarmup);
      const progress = Math.max(0, activeIter - 1) / Math.max(1, effIters - 1);
      const cosine = 0.5 * (1 + Math.cos(Math.PI * progress));
      let actorLr: number;
      if (localIter <= criticWarmup) {
        actorLr = 0;
      } else if (activeIter <= 10) {
        actorLr = maxLr * (activeIter / 10);
      } else {
        actorLr = minLr + (maxLr - minLr) * cosine;
      }
      const criticBaseLr = localIter <= criticWarmup ? maxLr : minLr + (maxLr - minLr) * cosine;
      const criticLr = criticBaseLr * criticLrMult;
      const entCoef = entStart - (entStart - entEnd) * progress;

      // 1. Collect distributed rollouts
      const rollouts = await Promise.all(
        workers.map((w) =>
          w.request<RolloutReply>({
            type: 'rollout',
            weights,
            horizon,
            gamma,
            gaeLambda,
          }),
        ),
      );

      let stepCount = 0;
      let totalWaits = 0;
      const byMode: Record<
        Mode,
        {
          count: number;
          advSum: number;
          advSq: number;
          eps: number;
          wins: number;
          ret: number;
          time: number;
          round: number;
          bosses: number;
        }
      > = {
        normal: {
          count: 0,
          advSum: 0,
          advSq: 0,
          eps: 0,
          wins: 0,
          ret: 0,
          time: 0,
          round: 0,
          bosses: 0,
        },
        trial: {
          count: 0,
          advSum: 0,
          advSq: 0,
          eps: 0,
          wins: 0,
          ret: 0,
          time: 0,
          round: 0,
          bosses: 0,
        },
        endless: {
          count: 0,
          advSum: 0,
          advSq: 0,
          eps: 0,
          wins: 0,
          ret: 0,
          time: 0,
          round: 0,
          bosses: 0,
        },
        tribulation: {
          count: 0,
          advSum: 0,
          advSq: 0,
          eps: 0,
          wins: 0,
          ret: 0,
          time: 0,
          round: 0,
          bosses: 0,
        },
      };

      for (const r of rollouts) {
        stepCount += r.count;
        totalWaits += r.waitActions;
        const m = byMode[r.mode];
        m.count += r.count;
        m.advSum += r.advSum;
        m.advSq += r.advSqSum;
        m.eps += r.episodes;
        m.wins += r.wins;
        m.ret += r.returnSum;
        m.time += r.timeSum;
        m.round += r.roundSum;
        m.bosses += r.bossesSum;
      }

      totalSteps += stepCount;
      const advMeanByMode: Record<Mode, number> = {
        normal: 0,
        trial: 0,
        endless: 0,
        tribulation: 0,
      };
      const advStdByMode: Record<Mode, number> = {
        normal: 1,
        trial: 1,
        endless: 1,
        tribulation: 1,
      };
      for (const modeKey of ['normal', 'trial', 'endless', 'tribulation'] as Mode[]) {
        const m = byMode[modeKey];
        if (m.count <= 0) continue;
        const mean = m.advSum / m.count;
        const variance = Math.max(0, m.advSq / m.count - mean * mean);
        advMeanByMode[modeKey] = mean;
        advStdByMode[modeKey] = Math.sqrt(variance) + 1e-8;
      }

      // 2. PPO distributed gradient epochs
      let lastPg = 0;
      let lastVf = 0;
      let lastEnt = 0;
      let lastKl = 0;
      let lastClip = 0;
      let lastActorG = 0;
      let lastCriticG = 0;
      let mbDone = 0;
      let earlyStopped = false;

      for (let ep = 0; ep < epochs && !earlyStopped; ep++) {
        for (let mb = 0; mb < mbCount; mb++) {
          const grads = await Promise.all(
            workers.map((w) =>
              w.request<GradReply>({
                type: 'grad',
                weights,
                shuffle: mb === 0,
                mbIdx: mb,
                mbCount,
                advMean: advMeanByMode[w.mode],
                advStd: advStdByMode[w.mode],
                clipEps,
                vfCoef,
                entCoef,
                logitL2,
              }),
            ),
          );

          aggGrad.fill(0);
          let totalN = 0;
          let pg = 0;
          let vf = 0;
          let ent = 0;
          let kl = 0;
          let clip = 0;
          for (const g of grads) totalN += g.n;
          for (const g of grads) {
            const wgt = g.n / totalN;
            pg += g.pgLoss * wgt;
            vf += g.vfLoss * wgt;
            ent += g.entropy * wgt;
            kl += g.approxKl * wgt;
            clip += g.clipFrac * wgt;
            const buf = g.grad;
            for (let i = 0; i < PARAM_COUNT; i++) aggGrad[i] += buf[i] * wgt;
          }

          const stepRes = adamStep(
            weights,
            aggGrad,
            adam,
            actorLr,
            criticLr,
            actorMaxGradNorm,
            criticMaxGradNorm,
            weightDecay,
          );
          lastPg += pg;
          lastVf += vf;
          lastEnt += ent;
          lastKl += kl;
          lastClip += clip;
          lastActorG += stepRes.actorGradNorm;
          lastCriticG += stepRes.criticGradNorm;
          mbDone++;

          if (kl > 0.04) {
            earlyStopped = true;
            break;
          }
        }
      }

      const invMb = 1 / Math.max(1, mbDone);
      lastPg *= invMb;
      lastVf *= invMb;
      lastEnt *= invMb;
      lastKl *= invMb;
      lastClip *= invMb;
      lastActorG *= invMb;
      lastCriticG *= invMb;

      const iterSec = (Date.now() - iterT0) / 1000;
      const stepsPerSec = stepCount / Math.max(1e-3, iterSec);

      if (iter % 5 === 0 || iter === startIter) {
        const modeTag: Record<Mode, string> = {
          normal: 'N',
          trial: 'J',
          endless: 'E',
          tribulation: 'D',
        };
        const modeStr = (['normal', 'trial', 'endless', 'tribulation'] as Mode[])
          .map((k) => {
            const m = byMode[k];
            const ch = modeTag[k];
            if (m.eps === 0) return `${ch}:0ep`;
            const wr = ((m.wins / m.eps) * 100).toFixed(0);
            const rAvg = (m.ret / m.eps).toFixed(1);
            return k === 'endless'
              ? `${ch}:${m.eps}ep(${(m.round / m.eps).toFixed(1)}r,R=${rAvg})`
              : `${ch}:${m.eps}ep(${wr}%,R=${rAvg})`;
          })
          .join(' ');
        console.log(
          `[it ${String(iter).padStart(4)} | ${(totalSteps / 1e6).toFixed(2)}M | ${stepsPerSec.toFixed(0)}/s | ${((Date.now() - startedAt) / 60000).toFixed(1)}m] ent=${lastEnt.toFixed(2)} kl=${lastKl.toFixed(4)} vf=${lastVf.toFixed(3)} clip=${lastClip.toFixed(2)} g=${lastActorG.toFixed(2)}/${lastCriticG.toFixed(2)} wait=${((totalWaits / stepCount) * 100).toFixed(1)}% | ${modeStr}`,
        );
      }

      const isEvalIter = iter % evalEvery === 0 || iter === startIter + iters - 1;
      if (isEvalIter) {
        const evT0 = Date.now();
        const evResults = await runPoolEval(workers, fastTasks, weights);
        const evSummary = summarizeEval(evResults);
        const evSec = (Date.now() - evT0) / 1000;
        const meta = {
          iter,
          totalSteps,
          cadence,
          score: evSummary.compositeScore,
          eval: evSummary,
          savedAt: new Date().toISOString(),
        };
        if (!noGlobalBest) saveCheckpoint(latestPath, weights, meta);
        saveCheckpoint(latestTagPath, weights, meta);
        saveCheckpoint(join(DEFAULT_OUT_DIR, `${tag}-it${iter}.json`), weights, meta);

        let tagBest = '';
        if (evSummary.compositeScore > bestTagScore) {
          bestTagScore = evSummary.compositeScore;
          saveCheckpoint(bestTagPath, weights, meta);
          tagBest = ' *TAG BEST*';
        }
        if (evSummary.compositeScore > bestScore) {
          bestScore = evSummary.compositeScore;
          if (!noGlobalBest) {
            saveCheckpoint(bestPath, weights, meta);
            tagBest = ' *NEW BEST*';
          }
        }

        console.log(
          `  >> [Held-out Eval @ ${iter} | ${evSec.toFixed(1)}s] ${formatSummaryLine('AI', evSummary)} (vs Base=${baseSummary.compositeScore.toFixed(2)})${tagBest}`,
        );

        appendFileSync(
          metricsPath,
          JSON.stringify({
            iter,
            totalSteps,
            stepsPerSec,
            actorLr,
            criticLr,
            entCoef,
            logitL2,
            pgLoss: lastPg,
            vfLoss: lastVf,
            entropy: lastEnt,
            approxKl: lastKl,
            clipFrac: lastClip,
            eval: evSummary,
          }) + '\n',
        );
      }
    }
  } finally {
    await Promise.all(workers.map((w) => w.terminate().catch(() => {})));
  }

  console.log(
    `Training finished. Best held-out composite=${bestScore.toFixed(2)} saved at ${bestPath}`,
  );
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
