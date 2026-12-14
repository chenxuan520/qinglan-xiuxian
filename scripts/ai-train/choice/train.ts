import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Worker } from 'node:worker_threads';
import {
  fastChoiceEvalTasks,
  summarizeChoiceEval,
  type ChoiceEvalResult,
  type ChoiceEvalSummary,
  type ChoiceEvalTask,
} from './eval-runner.ts';
import {
  CHOICE_PARAM_COUNT,
  choiceAdamStep,
  createChoiceAdam,
  initChoiceWeights,
  loadChoiceCheckpoint,
  saveChoiceCheckpoint,
} from './model.ts';
import type { ChoiceMode, MoverKind } from './scenarios.ts';

const REPO_ROOT = resolve(fileURLToPath(new URL('../../..', import.meta.url)));
const DEFAULT_OUT_DIR = join(REPO_ROOT, 'artifacts/ai-train/choice');
const WORKER_URL = new URL('./worker.ts', import.meta.url);

interface RolloutReply {
  type: 'rollout';
  mode: ChoiceMode;
  moverKind: MoverKind;
  count: number;
  advSum: number;
  advSqSum: number;
  episodes: number;
  wins: number;
  returnSum: number;
  timeSum: number;
  rerollsUsed: number;
  evolutions: number;
  kingsSum: number;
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
  results: ChoiceEvalResult[];
}

type WorkerReply = RolloutReply | GradReply | EvalReply;

class ManagedChoiceWorker {
  readonly id: number;
  readonly mode: ChoiceMode;
  private worker: Worker;
  private waiter: ((msg: WorkerReply) => void) | null = null;
  private rejecter: ((err: Error) => void) | null = null;

  constructor(
    id: number,
    mode: ChoiceMode,
    slot: number,
    moverKind: MoverKind,
    episodesPerIter: number,
  ) {
    this.id = id;
    this.mode = mode;
    this.worker = new Worker(WORKER_URL, {
      workerData: { workerId: id, mode, slot, moverKind, episodesPerIter },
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
      else console.error(`Choice worker ${id} error:`, err);
    });
  }

  request<T extends WorkerReply>(payload: unknown): Promise<T> {
    return new Promise<T>((res, rej) => {
      if (this.waiter) {
        rej(new Error(`Choice worker ${this.id} busy`));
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

interface WorkerSpec {
  mode: ChoiceMode;
  slot: number;
  moverKind: MoverKind;
  episodesPerIter: number;
}

function buildWorkerSpecs(numWorkers: number): WorkerSpec[] {
  if (numWorkers === 64) {
    const out: WorkerSpec[] = [];
    for (let i = 0; i < 44; i++) {
      out.push({ mode: 'normal', slot: i, moverKind: 'rule', episodesPerIter: 4 });
    }
    for (let i = 0; i < 8; i++) {
      out.push({ mode: 'trial', slot: i, moverKind: 'rule', episodesPerIter: 3 });
    }
    for (let i = 0; i < 10; i++) {
      out.push({ mode: 'normal', slot: 44 + i, moverKind: 'step1', episodesPerIter: 1 });
    }
    for (let i = 0; i < 2; i++) {
      out.push({ mode: 'trial', slot: 8 + i, moverKind: 'step1', episodesPerIter: 1 });
    }
    return out;
  }
  const out: WorkerSpec[] = [];
  const trialCount = Math.max(1, Math.round(numWorkers * 0.15));
  for (let i = 0; i < numWorkers; i++) {
    const isTrial = i >= numWorkers - trialCount;
    const isStep1 = i % 8 === 7;
    out.push({
      mode: isTrial ? 'trial' : 'normal',
      slot: i,
      moverKind: isStep1 ? 'step1' : 'rule',
      episodesPerIter: isStep1 ? 1 : isTrial ? 3 : 4,
    });
  }
  return out;
}

async function runPoolEval(
  workers: ManagedChoiceWorker[],
  tasks: ChoiceEvalTask[],
  moverKind: MoverKind,
  weights: Float32Array | null,
): Promise<ChoiceEvalResult[]> {
  const buckets: { task: ChoiceEvalTask; idx: number }[][] = workers.map(() => []);
  for (let i = 0; i < tasks.length; i++) {
    buckets[i % workers.length].push({ task: tasks[i], idx: i });
  }
  const active = workers
    .map((w, i) => ({ w, items: buckets[i] }))
    .filter((b) => b.items.length > 0);
  const replies = await Promise.all(
    active.map((b) =>
      b.w.request<EvalReply>({
        type: 'eval',
        moverKind,
        weights,
        tasks: b.items.map((x) => x.task),
      }),
    ),
  );
  const out = new Array<ChoiceEvalResult>(tasks.length);
  for (let a = 0; a < active.length; a++) {
    const items = active[a].items;
    const res = replies[a].results;
    for (let k = 0; k < items.length; k++) {
      out[items[k].idx] = res[k];
    }
  }
  return out;
}

function formatSummaryLine(label: string, s: ChoiceEvalSummary): string {
  const p = (v: number) => `${(v * 100).toFixed(1)}%`;
  const rDual = s.campaign.byRoot.dual ? p(s.campaign.byRoot.dual.rate) : '-';
  const rTri = s.campaign.byRoot.triple ? p(s.campaign.byRoot.triple.rate) : '-';
  const rQuad = s.campaign.byRoot.quad ? s.campaign.byRoot.quad.avgStages.toFixed(2) : '-';
  const rFive = s.campaign.byRoot.five ? s.campaign.byRoot.five.avgStages.toFixed(2) : '-';
  const rNone = s.campaign.byRoot.none ? s.campaign.byRoot.none.avgStages.toFixed(2) : '-';
  const fStr =
    s.forged.total > 0
      ? ` | forge=${p(s.forged.winRate)}(pick${p(s.forged.pickRate)},evo${p(s.forged.evolveRate)})`
      : '';
  return `${label}: score=${s.compositeScore.toFixed(2)}(bare${s.bareComposite.toFixed(2)}) | camp=${p(s.campaign.clearRate)}(avg${s.campaign.avgStagesCleared.toFixed(2)}, 双${rDual}, 三${rTri}, 四${rQuad}, 五${rFive}, 无${rNone}, evo=${s.campaign.avgEvolutions.toFixed(1)}, rr=${s.campaign.avgRerollsUsed.toFixed(1)}) | trial=${p(s.trial.winRate)}(${s.trial.avgKings.toFixed(2)}k, evo=${s.trial.avgEvolutions.toFixed(1)})${fStr}`;
}

async function main() {
  const args = process.argv.slice(2);
  let iters = 260;
  let epochs = 4;
  let mbCount = 8;
  let maxLr = 4e-4;
  let minLr = 4e-5;
  let criticLrMult = 2.0;
  let entStart = 0.03;
  let entEnd = 0.002;
  let gamma = 0.995;
  let gaeLambda = 0.97;
  let weightDecay = 2e-4;
  let logitL2 = 1e-4;
  let evalEvery = 20;
  let step1EvalEvery = 60;
  let resumePath: string | null = null;
  let criticWarmup = 0;
  let resetBest = false;
  let tag = 'v1';
  let jobs = Math.min(64, availableParallelism());

  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '--iters') iters = Number(args[++i]);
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
    else if (a === '--step1-eval-every') step1EvalEvery = Number(args[++i]);
    else if (a === '--resume') resumePath = resolve(args[++i]);
    else if (a === '--critic-warmup') criticWarmup = Math.max(0, Number(args[++i]));
    else if (a === '--reset-best') resetBest = true;
    else if (a === '--tag') tag = args[++i];
    else if (a === '--jobs') jobs = Math.max(1, Number(args[++i]));
  }

  mkdirSync(DEFAULT_OUT_DIR, { recursive: true });
  const metricsPath = join(DEFAULT_OUT_DIR, `metrics-${tag}.jsonl`);
  const bestPath = join(DEFAULT_OUT_DIR, 'best.json');
  const latestPath = join(DEFAULT_OUT_DIR, 'latest.json');
  const bestTagPath = join(DEFAULT_OUT_DIR, `best-${tag}.json`);
  const latestTagPath = join(DEFAULT_OUT_DIR, `latest-${tag}.json`);

  let weights = initChoiceWeights(20261210);
  let startIter = 1;
  let totalEpisodes = 0;
  let totalSteps = 0;
  if (resumePath) {
    const ck = loadChoiceCheckpoint(resumePath);
    weights = ck.weights;
    startIter = (ck.meta.iter || 0) + 1;
    totalEpisodes = ck.meta.totalEpisodes || 0;
    totalSteps = ck.meta.totalSteps || 0;
    console.log(
      `Resumed choice AI from ${resumePath} at iter=${startIter}, eps=${totalEpisodes}, steps=${totalSteps}`,
    );
  }

  const adam = createChoiceAdam();
  const specs = buildWorkerSpecs(jobs);
  const workers = specs.map(
    (sp, i) => new ManagedChoiceWorker(i, sp.mode, sp.slot, sp.moverKind, sp.episodesPerIter),
  );
  const fastTasks = fastChoiceEvalTasks('adaptive');

  console.log(
    `Launching Step 2 Choice PPO: workers=${workers.length}, params=${CHOICE_PARAM_COUNT}, iters=${iters}, lr=${maxLr}->${minLr}, ent=${entStart}->${entEnd}, logitL2=${logitL2}, fastEval=${fastTasks.length} tasks`,
  );

  let bestScore = -Infinity;
  let bestTagScore = -Infinity;
  if (!resetBest && existsSync(bestPath)) {
    try {
      const prev = JSON.parse(readFileSync(bestPath, 'utf8')) as { meta?: { score?: number } };
      if (typeof prev.meta?.score === 'number' && Number.isFinite(prev.meta.score)) {
        bestScore = prev.meta.score;
      }
    } catch {
      // ignore invalid existing best file
    }
  }

  const clipEps = 0.2;
  const vfCoef = 0.5;
  const actorMaxGradNorm = 0.5;
  const criticMaxGradNorm = 1.5;
  const aggGrad = new Float32Array(CHOICE_PARAM_COUNT);
  const startedAt = Date.now();

  try {
    const tBase = Date.now();
    const baseRuleRes = await runPoolEval(workers, fastTasks, 'rule', null);
    const baseRuleSum = summarizeChoiceEval(baseRuleRes);
    console.log(
      `[Fast Baseline Rule+Rule | ${((Date.now() - tBase) / 1000).toFixed(1)}s] ${formatSummaryLine('Rule+Rule ', baseRuleSum)}`,
    );

    const tS1 = Date.now();
    const baseStep1Res = await runPoolEval(workers, fastTasks, 'step1', null);
    const baseStep1Sum = summarizeChoiceEval(baseStep1Res);
    console.log(
      `[Fast Baseline Step1+Rule | ${((Date.now() - tS1) / 1000).toFixed(1)}s] ${formatSummaryLine('Step1+Rule', baseStep1Sum)}`,
    );
    writeFileSync(
      join(DEFAULT_OUT_DIR, 'fast-baselines.json'),
      JSON.stringify({ ruleRule: baseRuleSum, step1Rule: baseStep1Sum }, null, 2),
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

      const rollouts = await Promise.all(
        workers.map((w) => w.request<RolloutReply>({ type: 'rollout', weights, gamma, gaeLambda })),
      );

      let stepCount = 0;
      let epCount = 0;
      const byMode: Record<
        ChoiceMode,
        {
          count: number;
          advSum: number;
          advSq: number;
          eps: number;
          wins: number;
          ret: number;
          rerolls: number;
          evos: number;
          kings: number;
        }
      > = {
        normal: {
          count: 0,
          advSum: 0,
          advSq: 0,
          eps: 0,
          wins: 0,
          ret: 0,
          rerolls: 0,
          evos: 0,
          kings: 0,
        },
        trial: {
          count: 0,
          advSum: 0,
          advSq: 0,
          eps: 0,
          wins: 0,
          ret: 0,
          rerolls: 0,
          evos: 0,
          kings: 0,
        },
      };

      for (const r of rollouts) {
        stepCount += r.count;
        epCount += r.episodes;
        const m = byMode[r.mode];
        m.count += r.count;
        m.advSum += r.advSum;
        m.advSq += r.advSqSum;
        m.eps += r.episodes;
        m.wins += r.wins;
        m.ret += r.returnSum;
        m.rerolls += r.rerollsUsed;
        m.evos += r.evolutions;
        m.kings += r.kingsSum;
      }
      totalEpisodes += epCount;
      totalSteps += stepCount;

      const advMeanByMode: Record<ChoiceMode, number> = { normal: 0, trial: 0 };
      const advStdByMode: Record<ChoiceMode, number> = { normal: 1, trial: 1 };
      for (const modeKey of ['normal', 'trial'] as ChoiceMode[]) {
        const m = byMode[modeKey];
        if (m.count <= 0) continue;
        const mean = m.advSum / m.count;
        const variance = Math.max(0, m.advSq / m.count - mean * mean);
        advMeanByMode[modeKey] = mean;
        advStdByMode[modeKey] = Math.sqrt(variance) + 1e-8;
      }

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
          if (totalN === 0) continue;
          for (const g of grads) {
            if (g.n === 0) continue;
            const wgt = g.n / totalN;
            pg += g.pgLoss * wgt;
            vf += g.vfLoss * wgt;
            ent += g.entropy * wgt;
            kl += g.approxKl * wgt;
            clip += g.clipFrac * wgt;
            const buf = g.grad;
            for (let i = 0; i < CHOICE_PARAM_COUNT; i++) aggGrad[i] += buf[i] * wgt;
          }

          const stepRes = choiceAdamStep(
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
      const epsPerSec = epCount / Math.max(1e-3, iterSec);

      if (iter % 5 === 0 || iter === startIter) {
        const n = byMode.normal;
        const t = byMode.trial;
        const nStr = `N:${n.eps}ep(${((n.wins / Math.max(1, n.eps)) * 100).toFixed(0)}%,R=${(n.ret / Math.max(1, n.eps)).toFixed(1)},evo=${(n.evos / Math.max(1, n.eps)).toFixed(1)},rr=${(n.rerolls / Math.max(1, n.eps)).toFixed(1)})`;
        const tStr = `J:${t.eps}ep(${((t.wins / Math.max(1, t.eps)) * 100).toFixed(0)}%,k=${(t.kings / Math.max(1, t.eps)).toFixed(1)},R=${(t.ret / Math.max(1, t.eps)).toFixed(1)})`;
        console.log(
          `[it ${String(iter).padStart(3)} | ${(totalEpisodes / 1000).toFixed(1)}kep | ${stepCount}dec | ${epsPerSec.toFixed(1)}ep/s | ${((Date.now() - startedAt) / 60000).toFixed(1)}m] ent=${lastEnt.toFixed(3)} kl=${lastKl.toFixed(4)} vf=${lastVf.toFixed(2)} clip=${lastClip.toFixed(2)} g=${lastActorG.toFixed(2)}/${lastCriticG.toFixed(2)} | ${nStr} ${tStr}`,
        );
      }

      const isLast = iter === startIter + iters - 1;
      const isEval = iter % evalEvery === 0 || isLast;
      if (isEval) {
        const evT0 = Date.now();
        const ruleAiRes = await runPoolEval(workers, fastTasks, 'rule', weights);
        const ruleAiSum = summarizeChoiceEval(ruleAiRes);
        const evSec = (Date.now() - evT0) / 1000;

        let step1AiSum: ChoiceEvalSummary | null = null;
        if (iter % step1EvalEvery === 0 || isLast) {
          const s1Res = await runPoolEval(workers, fastTasks, 'step1', weights);
          step1AiSum = summarizeChoiceEval(s1Res);
        }

        const meta = {
          iter,
          totalEpisodes,
          totalSteps,
          score: ruleAiSum.compositeScore,
          eval: { ruleAi: ruleAiSum, step1Ai: step1AiSum },
          savedAt: new Date().toISOString(),
        };
        saveChoiceCheckpoint(latestPath, weights, meta);
        saveChoiceCheckpoint(latestTagPath, weights, meta);
        saveChoiceCheckpoint(join(DEFAULT_OUT_DIR, `${tag}-it${iter}.json`), weights, meta);

        let tagBest = '';
        if (ruleAiSum.compositeScore > bestTagScore) {
          bestTagScore = ruleAiSum.compositeScore;
          saveChoiceCheckpoint(bestTagPath, weights, meta);
          tagBest = ' *TAG BEST*';
        }
        if (ruleAiSum.compositeScore > bestScore) {
          bestScore = ruleAiSum.compositeScore;
          saveChoiceCheckpoint(bestPath, weights, meta);
          tagBest = ' *NEW BEST*';
        }

        const topW = ruleAiSum.topWeapons
          .slice(0, 5)
          .map((x) => `${x.id}:${x.pct.toFixed(0)}%`)
          .join(',');
        console.log(
          `  >> [Held-out @ ${iter} | ${evSec.toFixed(1)}s] ${formatSummaryLine('Rule+Choice', ruleAiSum)} (vs ${baseRuleSum.compositeScore.toFixed(2)})${tagBest} | topW=[${topW}]`,
        );
        if (step1AiSum) {
          console.log(
            `     [Step1+Choice] ${formatSummaryLine('Step1+Choice', step1AiSum)} (vs Step1+Rule=${baseStep1Sum.compositeScore.toFixed(2)})`,
          );
        }

        appendFileSync(
          metricsPath,
          JSON.stringify({
            iter,
            totalEpisodes,
            totalSteps,
            actorLr,
            criticLr,
            entCoef,
            pgLoss: lastPg,
            vfLoss: lastVf,
            entropy: lastEnt,
            approxKl: lastKl,
            clipFrac: lastClip,
            ruleAi: ruleAiSum,
            step1Ai: step1AiSum,
          }) + '\n',
        );
      }
    }
  } finally {
    await Promise.all(workers.map((w) => w.terminate().catch(() => {})));
  }

  console.log(
    `Step 2 training finished. Best Rule+Choice score=${bestScore.toFixed(2)} (${bestPath})`,
  );
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
