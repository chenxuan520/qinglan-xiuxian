import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Worker } from 'node:worker_threads';
import {
  CULTIVATION_PATHS,
  ROOT_STARTERS,
  TREASURES,
  TRIAL_BOSS_STAGES,
  type CultivationPath,
  type WeaponKind,
} from '../../src/core/data.ts';
import {
  STRUCTURED_DIM,
  applyStructuredTheta,
  buildActorLayerScales,
  buildStructuredScales,
  fillGaussianNoise,
  type EsEpisodeSpec,
  type EsEvalOutcome,
} from './es-worker.ts';
import {
  fastEvalTasks,
  summarizeEval,
  type EvalResult,
  type EvalSummary,
  type EvalTask,
} from './eval-runner.ts';
import {
  ACTOR_PARAM_END,
  LAYER_SLICES,
  initWeights,
  loadCheckpoint,
  saveCheckpoint,
} from './model.ts';
import { ENDLESS_PRESETS, makeSeeded, type Cadence } from './scenarios.ts';

const REPO_ROOT = resolve(fileURLToPath(new URL('../..', import.meta.url)));
const DEFAULT_OUT_DIR = join(REPO_ROOT, 'artifacts/ai-train');
const WORKER_URL = new URL('./es-worker.ts', import.meta.url);
const PATHS: CultivationPath[] = CULTIVATION_PATHS.map((p) => p.id);

const IS_ACTOR_WEIGHT = new Uint8Array(ACTOR_PARAM_END);
for (const slice of LAYER_SLICES) {
  if (slice.offset >= ACTOR_PARAM_END) break;
  const end = Math.min(ACTOR_PARAM_END, slice.offset + slice.size);
  if (!slice.name.includes('B') && !slice.name.startsWith('b')) {
    IS_ACTOR_WEIGHT.fill(1, slice.offset, end);
  }
}

type EsWorkerReply =
  | { type: 'eval'; results: EvalResult[] }
  | (EsEvalOutcome & { type: 'es_eval'; workerId: number });

class ManagedEsWorker {
  readonly id: number;
  private worker: Worker;
  private waiter: ((msg: EsWorkerReply) => void) | null = null;
  private rejecter: ((err: Error) => void) | null = null;

  constructor(id: number) {
    this.id = id;
    this.worker = new Worker(WORKER_URL, { workerData: { workerId: id } });
    this.worker.on('message', (msg: EsWorkerReply) => {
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
      else console.error(`ES Worker ${id} error:`, err);
    });
  }

  request<T extends EsWorkerReply>(payload: unknown): Promise<T> {
    return new Promise<T>((res, rej) => {
      if (this.waiter) {
        rej(new Error(`ES Worker ${this.id} busy`));
        return;
      }
      this.waiter = res as (msg: EsWorkerReply) => void;
      this.rejecter = rej;
      this.worker.postMessage(payload);
    });
  }

  terminate(): Promise<number> {
    return this.worker.terminate();
  }
}

async function runPoolEval(
  workers: ManagedEsWorker[],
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
      b.w.request<Extract<EsWorkerReply, { type: 'eval' }>>({
        type: 'eval',
        weights,
        tasks: b.items.map((x) => x.task),
      }),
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

/** Tie-aware centered rank normalization into [-0.5, +0.5]. */
function centeredRankTransform(values: number[]): Float64Array {
  const n = values.length;
  const out = new Float64Array(n);
  if (n <= 1) return out;
  const order = Array.from({ length: n }, (_, i) => i).sort((a, b) => values[a] - values[b]);
  if (values[order[0]] === values[order[n - 1]]) return out;
  let i = 0;
  while (i < n) {
    let j = i + 1;
    while (j < n && values[order[j]] === values[order[i]]) j++;
    const avgRank = 0.5 * (i + j - 1);
    const centered = avgRank / (n - 1) - 0.5;
    for (let k = i; k < j; k++) out[order[k]] = centered;
    i = j;
  }
  return out;
}

function pickCampaignSpec(
  root: 'dual' | 'triple' | 'quad',
  maxStages: number,
  seed: number,
  cadence: Cadence,
): EsEpisodeSpec {
  const rng = makeSeeded(seed);
  const path = PATHS[Math.floor(rng() * PATHS.length)];
  const starters = Object.values(ROOT_STARTERS).flatMap((pair) =>
    path === 'dual' ? pair : [pair[path === 'demonic' ? 1 : 0]],
  );
  const starter = starters[Math.floor(rng() * starters.length)];
  const device = rng() < 0.5 ? 'phone' : 'desktop';
  return {
    kind: 'campaign',
    root,
    path,
    starter,
    device,
    difficulty: 0,
    seed,
    maxStages,
    cadence,
  };
}

function pickTrialSpec(step: number, seed: number, cadence: Cadence): EsEpisodeSpec {
  const rng = makeSeeded(seed);
  const path = PATHS[Math.floor(rng() * PATHS.length)];
  const valid = TREASURES.filter((t) => path === 'dual' || t.school === path);
  const weapons: WeaponKind[] = [];
  weapons.push(path !== 'demonic' ? 'sword' : 'skull');
  while (weapons.length < 6 && weapons.length < valid.length) {
    const cand = valid[Math.floor(rng() * valid.length)].id;
    if (!weapons.includes(cand)) weapons.push(cand);
  }
  const device = rng() < 0.5 ? 'phone' : 'desktop';
  return {
    kind: 'trial',
    step,
    forgeLevel: 5,
    path,
    weapons,
    device,
    seed,
    cadence,
  };
}

function buildEsBatch(gen: number, cadence: Cadence): { specs: EsEpisodeSpec[]; label: string } {
  const baseSeed = 500_000 + gen * 1009;
  const rot = (gen - 1) % 10;
  let spec: EsEpisodeSpec;
  let label: string;
  if (rot === 1 || rot === 6) {
    spec = pickCampaignSpec('dual', 6, baseSeed + 2, cadence);
    label = `dual(${spec.kind === 'campaign' ? `${spec.path}/${spec.starter}` : ''})`;
  } else if (rot === 2) {
    spec = pickTrialSpec(21, baseSeed + 3, cadence);
    label = `trial21+5(${spec.kind === 'trial' ? spec.path : ''})`;
  } else if (rot === 7) {
    spec = pickTrialSpec(23, baseSeed + 5, cadence);
    label = `trial23+5(${spec.kind === 'trial' ? spec.path : ''})`;
  } else if (rot === 8) {
    spec = pickCampaignSpec('quad', 3, baseSeed + 4, cadence);
    label = `quad3(${spec.kind === 'campaign' ? `${spec.path}/${spec.starter}` : ''})`;
  } else if (rot === 4 || rot === 9) {
    const anchorSeed = baseSeed + (rot === 4 ? 6 : 17);
    const rng = makeSeeded(anchorSeed);
    const endlessPresetIndex = Math.floor(rng() * Math.min(4, ENDLESS_PRESETS.length));
    const tribRound = 5 + Math.floor(rng() * 5);
    spec = {
      kind: 'anchor',
      endlessPresetIndex,
      tribRound,
      seed: anchorSeed,
      cadence,
    };
    label = `anchor(E#${endlessPresetIndex}+T${tribRound})`;
  } else {
    spec = pickCampaignSpec('triple', 6, baseSeed + 1, cadence);
    label = `triple(${spec.kind === 'campaign' ? `${spec.path}/${spec.starter}` : ''})`;
  }
  return { specs: [spec], label };
}

function computeS17Score(s: EvalSummary): number {
  return (
    s.campaign.clearRate * 50 +
    (s.campaign.avgStagesCleared / 6) * 15 +
    s.trial.winRate * 25 +
    (s.trial.avgKings / TRIAL_BOSS_STAGES.length) * 10
  );
}

function formatSummaryLine(label: string, s: EvalSummary): string {
  const p = (v: number) => `${(v * 100).toFixed(1)}%`;
  const rDual = s.campaign.byRoot.dual ? p(s.campaign.byRoot.dual.rate) : '-';
  const rTri = s.campaign.byRoot.triple ? p(s.campaign.byRoot.triple.rate) : '-';
  const s17 = computeS17Score(s);
  const hi =
    s.highTrib.total > 0
      ? ` | hiTrib=${p(s.highTrib.winRate)}/${p(s.highTrib.cleanWinRate)}(${s.highTrib.avgHits.toFixed(1)}h)`
      : '';
  return `${label}: score=${s.compositeScore.toFixed(2)} s17=${s17.toFixed(2)} | camp=${p(s.campaign.clearRate)}(avg${s.campaign.avgStagesCleared.toFixed(2)}, 双${rDual}, 三${rTri}, 铁${s.campaign.avgIron.toFixed(1)}) | trial=${p(s.trial.winRate)}(${s.trial.avgKings.toFixed(2)}k) | end=${s.endless.avgRound.toFixed(2)}r/${s.endless.avgBosses.toFixed(1)}b | trib=${p(s.tribulation.winRate)}/${p(s.tribulation.cleanWinRate)}(${s.tribulation.avgHits.toFixed(2)}h)${hi}`;
}

async function main() {
  const args = process.argv.slice(2);
  let resumePath: string | null = null;
  let tag = 'v15';
  let gens = 200;
  let sigmaStart = 0.03;
  let sigmaEnd = 0.01;
  let lrStart = 0.006;
  let minLr = 0.0015;
  let momentum = 0.65;
  let emaDecay = 0.72;
  let wd = 5e-4;
  let accum = 5;
  let rollbackDrop = 2.5;
  let evalEvery = 10;
  let jobs = Math.min(64, availableParallelism());
  let cadence: Cadence = 'adaptive';
  let subspace: 'full' | 'structured' = 'structured';

  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '--resume') resumePath = resolve(args[++i]);
    else if (a === '--tag') tag = args[++i];
    else if (a === '--gens') gens = Math.max(1, Number(args[++i]));
    else if (a === '--sigma-start') sigmaStart = Number(args[++i]);
    else if (a === '--sigma-end') sigmaEnd = Number(args[++i]);
    else if (a === '--lr') lrStart = Number(args[++i]);
    else if (a === '--min-lr') minLr = Number(args[++i]);
    else if (a === '--momentum') momentum = Number(args[++i]);
    else if (a === '--ema-decay') emaDecay = Number(args[++i]);
    else if (a === '--wd') wd = Number(args[++i]);
    else if (a === '--accum') accum = Math.max(1, Number(args[++i]));
    else if (a === '--rollback-drop') rollbackDrop = Math.max(0, Number(args[++i]));
    else if (a === '--eval-every') evalEvery = Math.max(1, Number(args[++i]));
    else if (a === '--jobs') jobs = Number(args[++i]);
    else if (a === '--cadence') cadence = args[++i] as Cadence;
    else if (a === '--subspace') subspace = args[++i] === 'full' ? 'full' : 'structured';
  }

  jobs = Math.max(2, jobs - (jobs % 2));
  const numPairs = jobs / 2;

  mkdirSync(DEFAULT_OUT_DIR, { recursive: true });
  const metricsPath = join(DEFAULT_OUT_DIR, `metrics-${tag}.jsonl`);
  const bestPath = join(DEFAULT_OUT_DIR, 'best.json');
  const latestPath = join(DEFAULT_OUT_DIR, 'latest.json');
  const latestTagPath = join(DEFAULT_OUT_DIR, `latest-${tag}.json`);
  const bestTagPath = join(DEFAULT_OUT_DIR, `best-${tag}.json`);
  const bestS17Path = join(DEFAULT_OUT_DIR, `best-${tag}-s17.json`);

  let centerWeights = initWeights(20261210);
  let baseIter = 0;
  let totalSteps = 0;
  if (resumePath) {
    const ck = loadCheckpoint(resumePath);
    centerWeights = ck.weights;
    baseIter = ck.meta.iter || 0;
    totalSteps = ck.meta.totalSteps || 0;
    console.log(`Resumed from ${resumePath} (baseIter=${baseIter}, totalSteps=${totalSteps})`);
  }

  let bestScore = -Infinity;
  let bestTagScore = -Infinity;
  let bestTagS17 = -Infinity;
  if (existsSync(bestPath)) {
    try {
      const prev = JSON.parse(readFileSync(bestPath, 'utf8')) as { meta?: { score?: number } };
      if (typeof prev.meta?.score === 'number' && Number.isFinite(prev.meta.score)) {
        bestScore = prev.meta.score;
      }
    } catch {
      // ignore invalid existing best file
    }
  }

  const isStructured = subspace === 'structured';
  const activeDim = isStructured ? STRUCTURED_DIM : ACTOR_PARAM_END;
  const workers = Array.from({ length: jobs }, (_, i) => new ManagedEsWorker(i));
  const fastTasks = fastEvalTasks(cadence);
  console.log(
    `Launching OpenAI-ES: tag=${tag}, subspace=${subspace} (dim=${activeDim}), workers=${jobs} (${numPairs} antithetic pairs), gens=${gens}, accum=${accum}, rollbackDrop=${rollbackDrop}, sigma=${sigmaStart}->${sigmaEnd}, lr=${lrStart}->${minLr}, momentum=${momentum}, emaDecay=${emaDecay}, wd=${wd}, evalEvery=${evalEvery}, cadence=${cadence}`,
  );

  const baseWeights = new Float32Array(centerWeights);
  const structScales = buildStructuredScales(baseWeights);
  const theta = new Float64Array(STRUCTURED_DIM);
  const emaTheta = new Float64Array(STRUCTURED_DIM);
  const bestTagTheta = new Float64Array(STRUCTURED_DIM);
  const vel = new Float64Array(activeDim);
  const grad = new Float64Array(activeDim);
  const gradAccum = new Float64Array(activeDim);
  const epsBuf = new Float64Array(activeDim);
  const bestTagWeights = new Float32Array(centerWeights);
  const emaWeights = new Float32Array(centerWeights);
  let emaSteps = 0;
  let lrScale = 1.0;
  let accumBatches = 0;
  let sigmaScale = 1.0;
  const startedAt = Date.now();

  try {
    // 1. Evaluate Baseline & Gen-0 initial weights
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

    const runAndRecordEval = async (gen: number, pairDelta = 0, batchLabel = 'init') => {
      if (isStructured) {
        applyStructuredTheta(baseWeights, theta, structScales, centerWeights);
        applyStructuredTheta(baseWeights, emaTheta, structScales, emaWeights);
      }
      const tEv = Date.now();
      const evResults = await runPoolEval(workers, fastTasks, centerWeights);
      const evSummary = summarizeEval(evResults);
      const s17Score = computeS17Score(evSummary);
      const evSec = (Date.now() - tEv) / 1000;
      const meta = {
        iter: baseIter + gen,
        gen,
        totalSteps,
        cadence,
        score: evSummary.compositeScore,
        s17Score,
        eval: evSummary,
        savedAt: new Date().toISOString(),
      };
      saveCheckpoint(latestPath, centerWeights, meta);
      saveCheckpoint(latestTagPath, centerWeights, meta);

      const flags: string[] = [];
      if (evSummary.compositeScore > bestTagScore) {
        bestTagScore = evSummary.compositeScore;
        bestTagWeights.set(centerWeights);
        if (isStructured) bestTagTheta.set(theta);
        saveCheckpoint(bestTagPath, centerWeights, meta);
        flags.push('*TAG BEST*');
      }
      if (s17Score > bestTagS17) {
        bestTagS17 = s17Score;
        saveCheckpoint(bestS17Path, centerWeights, meta);
        flags.push('*S1-7 BEST*');
      }
      if (evSummary.compositeScore > bestScore) {
        bestScore = evSummary.compositeScore;
        saveCheckpoint(bestPath, centerWeights, meta);
        flags.push('*NEW BEST*');
      }

      console.log(
        `  >> [ES Eval @ gen ${gen} (it ${meta.iter}) | ${evSec.toFixed(1)}s] ${formatSummaryLine('AI', evSummary)} (vs Base=${baseSummary.compositeScore.toFixed(2)}) ${flags.join(' ')}`,
      );
      appendFileSync(
        metricsPath,
        JSON.stringify({
          gen,
          iter: meta.iter,
          batch: batchLabel,
          pairDelta,
          s17Score,
          eval: evSummary,
        }) + '\n',
      );

      let emaComposite = -Infinity;
      if (gen > 0 && emaSteps >= 2) {
        const tEma = Date.now();
        const emaResults = await runPoolEval(workers, fastTasks, emaWeights);
        const emaSummary = summarizeEval(emaResults);
        const emaS17 = computeS17Score(emaSummary);
        const emaSec = (Date.now() - tEma) / 1000;
        emaComposite = emaSummary.compositeScore;
        const emaMeta = {
          iter: baseIter + gen,
          gen,
          totalSteps,
          cadence,
          ema: true,
          score: emaComposite,
          s17Score: emaS17,
          eval: emaSummary,
          savedAt: new Date().toISOString(),
        };
        const emaFlags: string[] = [];
        if (emaComposite > bestTagScore) {
          bestTagScore = emaComposite;
          bestTagWeights.set(emaWeights);
          if (isStructured) bestTagTheta.set(emaTheta);
          saveCheckpoint(bestTagPath, emaWeights, emaMeta);
          emaFlags.push('*TAG BEST*');
        }
        if (emaS17 > bestTagS17) {
          bestTagS17 = emaS17;
          saveCheckpoint(bestS17Path, emaWeights, emaMeta);
          emaFlags.push('*S1-7 BEST*');
        }
        if (emaComposite > bestScore) {
          bestScore = emaComposite;
          saveCheckpoint(bestPath, emaWeights, emaMeta);
          emaFlags.push('*NEW BEST*');
        }
        console.log(
          `  >> [ES EMA  @ gen ${gen} (it ${emaMeta.iter}) | ${emaSec.toFixed(1)}s] ${formatSummaryLine('EMA', emaSummary)} (vs Base=${baseSummary.compositeScore.toFixed(2)}) ${emaFlags.join(' ')}`,
        );
        appendFileSync(
          metricsPath,
          JSON.stringify({
            gen,
            iter: emaMeta.iter,
            ema: true,
            batch: batchLabel,
            pairDelta,
            s17Score: emaS17,
            eval: emaSummary,
          }) + '\n',
        );
      }

      const bestGenComposite = Math.max(evSummary.compositeScore, emaComposite);
      if (rollbackDrop > 0 && gen > 0 && bestGenComposite < bestTagScore - rollbackDrop) {
        if (isStructured) {
          theta.set(bestTagTheta);
          emaTheta.set(bestTagTheta);
          applyStructuredTheta(baseWeights, theta, structScales, centerWeights);
          applyStructuredTheta(baseWeights, emaTheta, structScales, emaWeights);
        } else {
          centerWeights.set(bestTagWeights);
          emaWeights.set(bestTagWeights);
        }
        vel.fill(0);
        gradAccum.fill(0);
        accumBatches = 0;
        emaSteps = 0;
        sigmaScale *= 0.85;
        lrScale = Math.max(0.4, lrScale * 0.85);
        console.log(
          `  >> [ROLLBACK @ gen ${gen}] bestGen=${bestGenComposite.toFixed(2)} < bestTag=${bestTagScore.toFixed(2)}-${rollbackDrop.toFixed(1)} -> restored bestTag (sigScale=${sigmaScale.toFixed(2)}, lrScale=${lrScale.toFixed(2)})`,
        );
      }
    };

    await runAndRecordEval(0);

    // 2. Main OpenAI-ES loop (CRN antithetic pairs + multi-batch accumulation + elite rollback)
    for (let gen = 1; gen <= gens; gen++) {
      const genT0 = Date.now();
      const progress = (gen - 1) / Math.max(1, gens - 1);
      const sigma = Math.max(0.002, (sigmaStart - (sigmaStart - sigmaEnd) * progress) * sigmaScale);
      const lr = minLr + (lrStart - minLr) * 0.5 * (1 + Math.cos(Math.PI * progress));
      const layerScales = isStructured ? null : buildActorLayerScales(centerWeights);
      const { specs, label } = buildEsBatch(gen, cadence);

      const noiseSeeds = new Uint32Array(numPairs);
      for (let p = 0; p < numPairs; p++) {
        noiseSeeds[p] = (gen * 1315423911 + (p + 1) * 2654435761) >>> 0 || 1;
      }

      const replies = await Promise.all(
        workers.map((w, wid) => {
          const pairIdx = wid >> 1;
          const sign: 1 | -1 = (wid & 1) === 0 ? 1 : -1;
          return w.request<Extract<EsWorkerReply, { type: 'es_eval' }>>(
            isStructured
              ? {
                  type: 'es_eval_subspace',
                  baseWeights,
                  theta,
                  structScales,
                  noiseSeed: noiseSeeds[pairIdx],
                  sign,
                  sigma,
                  batch: specs,
                }
              : {
                  type: 'es_eval',
                  centerWeights,
                  layerScales,
                  noiseSeed: noiseSeeds[pairIdx],
                  sign,
                  sigma,
                  batch: specs,
                },
          );
        }),
      );

      const fit0 = replies.map((r) => r.scores[0] ?? 0);
      const rank0 = centeredRankTransform(fit0);

      grad.fill(0);
      let pairDeltaSum = 0;
      let tripleClearSum = 0;
      let ironSum = 0;
      let clearedSum = 0;
      let maxStagesSum = 0;
      for (let p = 0; p < numPairs; p++) {
        const idxPos = 2 * p;
        const idxNeg = 2 * p + 1;
        pairDeltaSum += Math.abs(fit0[idxPos] - fit0[idxNeg]);
        const diff = rank0[idxPos] - rank0[idxNeg];
        if (diff !== 0) {
          fillGaussianNoise(activeDim, noiseSeeds[p], epsBuf);
          for (let i = 0; i < activeDim; i++) grad[i] += diff * epsBuf[i];
        }
      }
      for (const r of replies) {
        tripleClearSum += r.tripleClear;
        ironSum += r.iron;
        clearedSum += r.clearedStages;
        maxStagesSum += r.maxStages;
      }

      const invPairs = 1 / Math.max(1, numPairs);
      const pairDelta = pairDeltaSum * invPairs;
      if (pairDelta >= 0.05) {
        for (let i = 0; i < activeDim; i++) gradAccum[i] += grad[i] * invPairs;
        accumBatches++;
      }

      let gradNormSq = 0;
      let statusTag = accumBatches > 0 ? ` [ACC ${accumBatches}/${accum}]` : ' [SKIP_TIE]';
      if ((gen % accum === 0 || gen === gens) && accumBatches > 0) {
        const invAcc = 1 / accumBatches;
        let velSq = 0;
        for (let i = 0; i < activeDim; i++) {
          const g = gradAccum[i] * invAcc;
          gradNormSq += g * g;
          const v = momentum * vel[i] + g;
          vel[i] = v;
          velSq += v * v;
        }
        const vRms = Math.sqrt(velSq / Math.max(1, activeDim));
        const invVRms = vRms > 1e-12 ? 1 / vRms : 0;
        const effLr = lr * lrScale;
        if (isStructured) {
          for (let i = 0; i < STRUCTURED_DIM; i++) {
            const next = theta[i] * (1 - effLr * wd) + effLr * (vel[i] * invVRms);
            if (Number.isFinite(next)) theta[i] = Math.max(-1.5, Math.min(1.5, next));
          }
          emaSteps++;
          const alpha = 1 - emaDecay;
          for (let i = 0; i < STRUCTURED_DIM; i++) {
            emaTheta[i] = emaDecay * emaTheta[i] + alpha * theta[i];
          }
          applyStructuredTheta(baseWeights, theta, structScales, centerWeights);
          applyStructuredTheta(baseWeights, emaTheta, structScales, emaWeights);
        } else {
          for (let i = 0; i < ACTOR_PARAM_END; i++) {
            const stepLr = effLr * layerScales![i];
            const wdFactor = wd > 0 && IS_ACTOR_WEIGHT[i] ? 1 - stepLr * wd : 1;
            const next = centerWeights[i] * wdFactor + stepLr * (vel[i] * invVRms);
            if (Number.isFinite(next)) centerWeights[i] = next;
          }
          emaSteps++;
          const alpha = 1 - emaDecay;
          for (let i = 0; i < ACTOR_PARAM_END; i++) {
            emaWeights[i] = emaDecay * emaWeights[i] + alpha * centerWeights[i];
          }
        }
        gradAccum.fill(0);
        accumBatches = 0;
        statusTag = ` [STEP g=${Math.sqrt(gradNormSq).toFixed(1)} ema=${emaSteps}]`;
      }

      const fit0Avg = fit0.reduce((a, b) => a + b, 0) / jobs;
      const genSec = (Date.now() - genT0) / 1000;
      const elapsedMin = (Date.now() - startedAt) / 60000;
      const triPct = ((tripleClearSum / jobs) * 100).toFixed(1);
      const stgRatio = maxStagesSum > 0 ? (clearedSum / maxStagesSum).toFixed(2) : '-';
      const avgIron = (ironSum / jobs).toFixed(1);
      console.log(
        `[gen ${String(gen).padStart(3)} | ${genSec.toFixed(1)}s | ${elapsedMin.toFixed(1)}m] sig=${sigma.toFixed(4)} lr=${lr.toFixed(4)} | d=${pairDelta.toFixed(2)} | f=${fit0Avg.toFixed(2)} tri=${triPct}% stg=${stgRatio} fe=${avgIron} | ${label}${statusTag}`,
      );

      if (gen % evalEvery === 0 || gen === gens) {
        await runAndRecordEval(gen, pairDelta, label);
      }
    }
  } finally {
    await Promise.all(workers.map((w) => w.terminate().catch(() => {})));
  }

  console.log(
    `OpenAI-ES finished (${tag}). Best composite=${bestScore.toFixed(2)}, bestTagComposite=${bestTagScore.toFixed(2)}, bestTagS17=${bestTagS17.toFixed(2)}`,
  );
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
