import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Worker } from 'node:worker_threads';
import { CULTIVATION_PATHS, ROOT_STARTERS, SPIRIT_ROOTS } from '../../../src/core/data.ts';
import type { LifeMode } from '../../../src/core/life-mode.ts';
import type { MacroCadence, MacroRewardShaping, MacroSimMode } from './env.ts';
import {
  MACRO_PARAM_COUNT,
  createMacroAdam,
  initMacroWeights,
  loadMacroCheckpoint,
  macroAdamStep,
  saveMacroCheckpoint,
} from './model.ts';
import type { MacroEvalResult, MacroEvalTask } from './worker.ts';

const REPO_ROOT = resolve(fileURLToPath(new URL('../../..', import.meta.url)));
const DEFAULT_OUT_DIR = join(REPO_ROOT, 'artifacts/ai-train/macro');
const WORKER_URL = new URL('./worker.ts', import.meta.url);

interface RolloutReply {
  type: 'rollout';
  count: number;
  advSum: number;
  advSqSum: number;
  careers: number;
  trialWins: number;
  sixClearCount: number;
  clearedSum: number;
  returnSum: number;
  runsSum: number;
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
  results: MacroEvalResult[];
}

type WorkerReply = RolloutReply | GradReply | EvalReply;

class ManagedMacroWorker {
  readonly id: number;
  private worker: Worker;
  private waiter: ((msg: WorkerReply) => void) | null = null;
  private rejecter: ((err: Error) => void) | null = null;

  constructor(
    id: number,
    simMode: MacroSimMode,
    careersPerIter: number,
    surrogatePath: string,
    cadence: MacroCadence,
    lifeMode: LifeMode = 'normal',
    rewardShaping?: MacroRewardShaping,
  ) {
    this.id = id;
    this.worker = new Worker(WORKER_URL, {
      workerData: {
        workerId: id,
        simMode,
        careersPerIter,
        surrogatePath,
        cadence,
        lifeMode,
        rewardShaping,
        useStep1Move: true,
        useStep2Choice: true,
      },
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
      else console.error(`Macro worker ${id} error:`, err);
    });
  }

  request<T extends WorkerReply>(payload: unknown): Promise<T> {
    return new Promise<T>((res, rej) => {
      if (this.waiter) {
        rej(new Error(`Macro worker ${this.id} busy`));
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

export function buildMacroEvalTasks(perRoot = 24): MacroEvalTask[] {
  const tasks: MacroEvalTask[] = [];
  const paths = CULTIVATION_PATHS.map((p) => p.id);
  let idx = 0;
  for (const { id: root } of SPIRIT_ROOTS) {
    for (let k = 0; k < perRoot; k++) {
      const path = paths[(idx + k) % paths.length];
      const starters = Object.values(ROOT_STARTERS).flatMap((pair) =>
        path === 'dual' ? pair : [pair[path === 'demonic' ? 1 : 0]],
      );
      tasks.push({
        root,
        path,
        starter: starters[k % starters.length],
        device: k % 2 === 0 ? 'phone' : 'desktop',
        seed: 90001 + idx,
      });
      idx++;
    }
  }
  return tasks;
}

export interface MacroEvalSummary {
  total: number;
  trialWinRate: number;
  sixClearRate: number;
  avgCleared: number;
  avgRuns: number;
  avgMaxSame: number;
  peakSame: number;
  compositeScore: number;
  byRoot: Record<
    string,
    {
      total: number;
      trialRate: number;
      sixRate: number;
      avgCleared: number;
      avgRuns: number;
      avgMaxSame: number;
    }
  >;
}

export function summarizeMacroEval(results: MacroEvalResult[]): MacroEvalSummary {
  const n = Math.max(1, results.length);
  const trialWins = results.filter((r) => r.wonTrial).length;
  const sixClears = results.filter((r) => r.clearedNormal >= 6).length;
  const clearedSum = results.reduce((a, r) => a + r.clearedNormal, 0);
  const runsSum = results.reduce((a, r) => a + r.runs, 0);
  const maxSameSum = results.reduce((a, r) => a + (r.maxSameStage ?? 0), 0);
  const peakSame = results.reduce((m, r) => Math.max(m, r.maxSameStage ?? 0), 0);
  const trialRate = trialWins / n;
  const sixRate = sixClears / n;
  const avgCleared = clearedSum / n;
  const compositeScore = trialRate * 50 + sixRate * 30 + (avgCleared / 6) * 20;

  const byRoot: MacroEvalSummary['byRoot'] = {};
  for (const { id: root } of SPIRIT_ROOTS) {
    const sub = results.filter((r) => r.root === root);
    if (!sub.length) continue;
    byRoot[root] = {
      total: sub.length,
      trialRate: sub.filter((r) => r.wonTrial).length / sub.length,
      sixRate: sub.filter((r) => r.clearedNormal >= 6).length / sub.length,
      avgCleared: sub.reduce((a, r) => a + r.clearedNormal, 0) / sub.length,
      avgRuns: sub.reduce((a, r) => a + r.runs, 0) / sub.length,
      avgMaxSame: sub.reduce((a, r) => a + (r.maxSameStage ?? 0), 0) / sub.length,
    };
  }

  return {
    total: results.length,
    trialWinRate: trialRate,
    sixClearRate: sixRate,
    avgCleared,
    avgRuns: runsSum / n,
    avgMaxSame: maxSameSum / n,
    peakSame,
    compositeScore,
    byRoot,
  };
}

async function runPoolEval(
  workers: ManagedMacroWorker[],
  tasks: MacroEvalTask[],
  weights: Float32Array | null,
  profile: 'bare' | 'earned' = 'earned',
): Promise<MacroEvalResult[]> {
  const buckets: { task: MacroEvalTask; idx: number }[][] = workers.map(() => []);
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
        tasks: b.items.map((x) => x.task),
        weights,
        profile,
      }),
    ),
  );
  const out = new Array<MacroEvalResult>(tasks.length);
  for (let a = 0; a < active.length; a++) {
    const items = active[a].items;
    const res = replies[a].results;
    for (let k = 0; k < items.length; k++) out[items[k].idx] = res[k];
  }
  return out;
}

function fmtSummary(label: string, s: MacroEvalSummary): string {
  const p = (v: number) => `${(v * 100).toFixed(1)}%`;
  const r3 = s.byRoot.triple ? p(s.byRoot.triple.sixRate) : '-';
  const r4 = s.byRoot.quad ? s.byRoot.quad.avgCleared.toFixed(2) : '-';
  const r5 = s.byRoot.five ? s.byRoot.five.avgCleared.toFixed(2) : '-';
  const r0 = s.byRoot.none ? s.byRoot.none.avgCleared.toFixed(2) : '-';
  return `${label}: score=${s.compositeScore.toFixed(2)} | trial=${p(s.trialWinRate)} | six=${p(s.sixClearRate)}(avg${s.avgCleared.toFixed(2)}, 三${r3}, 四${r4}, 五${r5}, 无${r0}) | runs=${s.avgRuns.toFixed(1)} same=${s.avgMaxSame.toFixed(1)}(pk${s.peakSame})`;
}

async function main() {
  const args = process.argv.slice(2);
  let mode: MacroSimMode = 'surrogate';
  let lifeMode: LifeMode = 'normal';
  let surrogatePath = join(DEFAULT_OUT_DIR, 'surrogate.json');
  let cadence: MacroCadence = 'adaptive';
  let iters = 200;
  let careersPerWorker = 16;
  let epochs = 4;
  let mbCount = 8;
  let maxLr = 3e-4;
  let minLr = 3e-5;
  let criticLrMult = 2.0;
  let entStart = 0.025;
  let entEnd = 0.002;
  let gamma = 0.995;
  let gaeLambda = 0.97;
  let weightDecay = 2e-4;
  let logitL2 = 1e-4;
  let evalEvery = 20;
  let resumePath: string | null = null;
  let criticWarmup = 0;
  let resetBest = false;
  let noUpdateGlobalBest = false;
  let tag = 's3-surr';
  let jobs = Math.min(64, availableParallelism());
  let battleCost = 0;
  let repeatCost = 0;
  let repeatFree = 2;
  let failExtraCost = 0;
  let exemptNoneS0 = false;

  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '--mode') mode = args[++i] as MacroSimMode;
    else if (a === '--life-mode') lifeMode = args[++i] as LifeMode;
    else if (a === '--surrogate') surrogatePath = resolve(args[++i]);
    else if (a === '--cadence') cadence = args[++i] as MacroCadence;
    else if (a === '--iters') iters = Number(args[++i]);
    else if (a === '--careers-per-worker') careersPerWorker = Number(args[++i]);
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
    else if (a === '--critic-warmup') criticWarmup = Math.max(0, Number(args[++i]));
    else if (a === '--reset-best') resetBest = true;
    else if (a === '--no-update-global-best') noUpdateGlobalBest = true;
    else if (a === '--tag') tag = args[++i];
    else if (a === '--jobs') jobs = Math.max(1, Number(args[++i]));
    else if (a === '--battle-cost') battleCost = Number(args[++i]);
    else if (a === '--repeat-cost') repeatCost = Number(args[++i]);
    else if (a === '--repeat-free') repeatFree = Number(args[++i]);
    else if (a === '--fail-extra-cost') failExtraCost = Number(args[++i]);
    else if (a === '--exempt-none-s0') exemptNoneS0 = true;
  }
  const rewardShaping: MacroRewardShaping | undefined =
    battleCost > 0 || repeatCost > 0 || failExtraCost > 0
      ? { battleCost, repeatCost, repeatFree, failExtraCost, exemptNoneS0 }
      : undefined;

  mkdirSync(DEFAULT_OUT_DIR, { recursive: true });
  const metricsPath = join(DEFAULT_OUT_DIR, `metrics-${tag}.jsonl`);
  const bestPath = join(
    DEFAULT_OUT_DIR,
    lifeMode === 'extreme' ? 'best-extreme.json' : 'best.json',
  );
  const latestPath = join(
    DEFAULT_OUT_DIR,
    noUpdateGlobalBest
      ? `latest-${tag}.json`
      : lifeMode === 'extreme'
        ? 'latest-extreme.json'
        : 'latest.json',
  );
  const bestTagPath = join(DEFAULT_OUT_DIR, `best-${tag}.json`);

  let weights = initMacroWeights(20261210);
  let startIter = 1;
  let totalCareers = 0;
  let totalSteps = 0;
  if (resumePath) {
    const ck = loadMacroCheckpoint(resumePath);
    weights = ck.weights;
    startIter = (ck.meta.iter || 0) + 1;
    totalCareers = ck.meta.totalCareers || 0;
    totalSteps = ck.meta.totalSteps || 0;
    console.log(
      `Resumed macro AI from ${resumePath} at iter=${startIter}, careers=${totalCareers}, steps=${totalSteps}`,
    );
  }

  const adam = createMacroAdam();
  const workers = Array.from(
    { length: jobs },
    (_, i) =>
      new ManagedMacroWorker(
        i,
        mode,
        careersPerWorker,
        surrogatePath,
        cadence,
        lifeMode,
        rewardShaping,
      ),
  );
  const evalTasks = buildMacroEvalTasks(mode === 'surrogate' ? 24 : 12);

  console.log(
    `Launching Step 3 Macro PPO: mode=${mode}, lifeMode=${lifeMode}, workers=${workers.length}, params=${MACRO_PARAM_COUNT}, iters=${iters}, careers/it=${jobs * careersPerWorker}, eval=${evalTasks.length} tasks${rewardShaping ? `, shaping=${JSON.stringify(rewardShaping)}` : ''}`,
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
      // ignore malformed best
    }
  }

  const aggGrad = new Float32Array(MACRO_PARAM_COUNT);
  const startedAt = Date.now();

  try {
    const baseEarned = summarizeMacroEval(await runPoolEval(workers, evalTasks, null, 'earned'));
    console.log(`[Baseline EarnedRule] ${fmtSummary('EarnedRule', baseEarned)}`);
    writeFileSync(
      join(DEFAULT_OUT_DIR, `baseline-${tag}.json`),
      JSON.stringify(baseEarned, null, 2),
    );

    for (let iter = startIter; iter < startIter + iters; iter++) {
      const iterT0 = Date.now();
      const localIter = iter - startIter + 1;
      const effIters = Math.max(1, iters - criticWarmup);
      const activeIter = Math.max(0, localIter - criticWarmup);
      const progress = Math.max(0, activeIter - 1) / Math.max(1, effIters - 1);
      const cosine = 0.5 * (1 + Math.cos(Math.PI * progress));
      let actorLr: number;
      if (localIter <= criticWarmup) actorLr = 0;
      else if (activeIter <= 10) actorLr = maxLr * (activeIter / 10);
      else actorLr = minLr + (maxLr - minLr) * cosine;
      const criticBaseLr = localIter <= criticWarmup ? maxLr : minLr + (maxLr - minLr) * cosine;
      const criticLr = criticBaseLr * criticLrMult;
      const entCoef = entStart - (entStart - entEnd) * progress;

      const rollouts = await Promise.all(
        workers.map((w) => w.request<RolloutReply>({ type: 'rollout', weights, gamma, gaeLambda })),
      );

      let stepCount = 0;
      let carCount = 0;
      let trialWins = 0;
      let sixClears = 0;
      let clearedSum = 0;
      let returnSum = 0;
      let runsSum = 0;
      let advSum = 0;
      let advSq = 0;

      for (const r of rollouts) {
        stepCount += r.count;
        carCount += r.careers;
        trialWins += r.trialWins;
        sixClears += r.sixClearCount;
        clearedSum += r.clearedSum;
        returnSum += r.returnSum;
        runsSum += r.runsSum;
        advSum += r.advSum;
        advSq += r.advSqSum;
      }
      totalCareers += carCount;
      totalSteps += stepCount;

      const advMean = stepCount > 0 ? advSum / stepCount : 0;
      const advVar = stepCount > 0 ? Math.max(0, advSq / stepCount - advMean * advMean) : 1;
      const advStd = Math.sqrt(advVar) + 1e-8;

      let lastVf = 0;
      let lastEnt = 0;
      let lastKl = 0;
      let lastClip = 0;
      let lastActorG = 0;
      let lastCriticG = 0;
      let mbDone = 0;
      let earlyStop = false;

      for (let ep = 0; ep < epochs && !earlyStop; ep++) {
        for (let mb = 0; mb < mbCount; mb++) {
          const grads = await Promise.all(
            workers.map((w) =>
              w.request<GradReply>({
                type: 'grad',
                weights,
                shuffle: mb === 0,
                mbIdx: mb,
                mbCount,
                advMean,
                advStd,
                clipEps: 0.2,
                vfCoef: 0.5,
                entCoef,
                logitL2,
              }),
            ),
          );
          aggGrad.fill(0);
          let totalN = 0;
          let vf = 0;
          let ent = 0;
          let kl = 0;
          let clip = 0;
          for (const g of grads) totalN += g.n;
          if (totalN === 0) continue;
          for (const g of grads) {
            if (g.n === 0) continue;
            const wgt = g.n / totalN;
            vf += g.vfLoss * wgt;
            ent += g.entropy * wgt;
            kl += g.approxKl * wgt;
            clip += g.clipFrac * wgt;
            const buf = g.grad;
            for (let i = 0; i < MACRO_PARAM_COUNT; i++) aggGrad[i] += buf[i] * wgt;
          }
          const st = macroAdamStep(
            weights,
            aggGrad,
            adam,
            actorLr,
            criticLr,
            0.5,
            1.5,
            weightDecay,
          );
          lastVf += vf;
          lastEnt += ent;
          lastKl += kl;
          lastClip += clip;
          lastActorG += st.actorGradNorm;
          lastCriticG += st.criticGradNorm;
          mbDone++;
          if (kl > 0.04) {
            earlyStop = true;
            break;
          }
        }
      }

      const invMb = 1 / Math.max(1, mbDone);
      lastVf *= invMb;
      lastEnt *= invMb;
      lastKl *= invMb;
      lastClip *= invMb;
      lastActorG *= invMb;
      lastCriticG *= invMb;

      const sec = (Date.now() - iterT0) / 1000;
      if (iter % 5 === 0 || iter === startIter) {
        const elapsed = ((Date.now() - startedAt) / 60000).toFixed(1);
        console.log(
          `[it ${String(iter).padStart(3)} | ${(totalCareers / 1000).toFixed(1)}kcar | ${stepCount}dec | ${(carCount / Math.max(1e-3, sec)).toFixed(0)}car/s | ${elapsed}m] ent=${lastEnt.toFixed(3)} kl=${lastKl.toFixed(4)} vf=${lastVf.toFixed(2)} clip=${lastClip.toFixed(2)} g=${lastActorG.toFixed(2)}/${lastCriticG.toFixed(2)} | trial=${((trialWins / Math.max(1, carCount)) * 100).toFixed(1)}% six=${((sixClears / Math.max(1, carCount)) * 100).toFixed(1)}% avgS=${(clearedSum / Math.max(1, carCount)).toFixed(2)} runs=${(runsSum / Math.max(1, carCount)).toFixed(1)} R=${(returnSum / Math.max(1, carCount)).toFixed(1)}`,
        );
      }

      const isLast = iter === startIter + iters - 1;
      if (iter % evalEvery === 0 || isLast) {
        const evT0 = Date.now();
        const evSum = summarizeMacroEval(await runPoolEval(workers, evalTasks, weights));
        const evSec = (Date.now() - evT0) / 1000;
        const meta = {
          iter,
          mode,
          lifeMode,
          totalCareers,
          totalSteps,
          score: evSum.compositeScore,
          eval: evSum,
          savedAt: new Date().toISOString(),
        };
        saveMacroCheckpoint(latestPath, weights, meta);
        saveMacroCheckpoint(join(DEFAULT_OUT_DIR, `${tag}-it${iter}.json`), weights, meta);
        let mark = '';
        if (evSum.compositeScore > bestTagScore) {
          bestTagScore = evSum.compositeScore;
          saveMacroCheckpoint(bestTagPath, weights, meta);
          mark = ' *TAG BEST*';
        }
        if (evSum.compositeScore > bestScore) {
          bestScore = evSum.compositeScore;
          if (!noUpdateGlobalBest) {
            saveMacroCheckpoint(bestPath, weights, meta);
            mark = ' *NEW BEST*';
          }
        }
        console.log(
          `  >> [Held-out @ ${iter} | ${evSec.toFixed(1)}s] ${fmtSummary('MacroAI   ', evSum)} (vs Earned=${baseEarned.compositeScore.toFixed(2)})${mark}`,
        );
        appendFileSync(
          metricsPath,
          JSON.stringify({
            iter,
            mode,
            totalCareers,
            totalSteps,
            actorLr,
            criticLr,
            vfLoss: lastVf,
            entropy: lastEnt,
            approxKl: lastKl,
            eval: evSum,
          }) + '\n',
        );
      }
    }
  } finally {
    await Promise.all(workers.map((w) => w.terminate().catch(() => {})));
  }

  console.log(`Step 3 training finished. Best score=${bestScore.toFixed(2)} (${bestPath})`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    console.error(err);
    process.exitCode = 1;
  });
}
