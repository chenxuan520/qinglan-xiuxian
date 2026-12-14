import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { autoplayMoveInterval } from '../../../src/battle/autoplay.ts';
import { Game } from '../../../src/battle/game.ts';
import { battleViewport } from '../../../src/battle/view-scale.ts';
import {
  CULTIVATION_PATHS,
  FINAL_TRIAL_STAGE,
  PASSIVES,
  ROOT_STARTERS,
  SPIRIT_ROOTS,
  STAGES,
  TREASURES,
  type SpiritRootId,
} from '../../../src/core/data.ts';
import type { LifeMode } from '../../../src/core/life-mode.ts';
import { realmCost } from '../../../src/core/progress.ts';
import { CURIO_IDS } from '../../../src/items/curio-data.ts';
import { MEDICINES, grantMedicine } from '../../../src/items/medicine-data.ts';
import { useMedicine } from '../../../src/items/medicine.ts';
import { makeSeeded, withRandom } from '../scenarios.ts';
import {
  buildInitialCareerSave,
  createBattleAgentPair,
  mixSeed,
  randomCareerSpec,
  runMacroCareer,
} from './env.ts';
import { loadMacroCheckpoint } from './model.ts';
import {
  SURROGATE_IN_DIM,
  SURROGATE_OUT_DIM,
  SURROGATE_PARAM_COUNT,
  createSurrogateAdam,
  createSurrogateScratch,
  encodeSurrogateInput,
  initSurrogateWeights,
  saveSurrogateCheckpoint,
  surrogateAdamStep,
  surrogateMinibatchGrad,
} from './surrogate.ts';

const REPO_ROOT = resolve(fileURLToPath(new URL('../../..', import.meta.url)));
const DEFAULT_OUT_DIR = join(REPO_ROOT, 'artifacts/ai-train/macro');

interface RawSurrogateRow {
  x: number[];
  t: [number, number, number, number, number, number];
}

const EXTREME_WEIGHTED_ROOTS: readonly SpiritRootId[] = [
  'heaven',
  'variant',
  'dual',
  'triple',
  'triple',
  'quad',
  'quad',
  'quad',
  'five',
  'five',
  'five',
  'none',
  'none',
  'none',
];

const DAGGER_ROOT_CYCLE: readonly SpiritRootId[] = [
  'heaven',
  'variant',
  'dual',
  'dual',
  'triple',
  'triple',
  'quad',
  'quad',
  'five',
  'five',
  'none',
  'none',
  'none',
];

function sampleSurrogateBattle(
  seed: number,
  agents: ReturnType<typeof createBattleAgentPair>,
  lifeMode: LifeMode = 'normal',
  lateForgeCalib = false,
  weakRootCalib = false,
): RawSurrogateRow {
  const rng = makeSeeded(mixSeed(seed));
  const root = weakRootCalib
    ? rng() < 0.35
      ? 'five'
      : 'none'
    : lateForgeCalib || lifeMode === 'normal'
      ? SPIRIT_ROOTS[Math.floor(rng() * SPIRIT_ROOTS.length)].id
      : EXTREME_WEIGHTED_ROOTS[Math.floor(rng() * EXTREME_WEIGHTED_ROOTS.length)];
  const path = CULTIVATION_PATHS[Math.floor(rng() * CULTIVATION_PATHS.length)].id;
  const earlyPrepped = !lateForgeCalib && !weakRootCalib && lifeMode === 'extreme' && rng() < 0.35;
  let stage: number;
  if (weakRootCalib) {
    const uSt = rng();
    stage = uSt < 0.25 ? 0 : uSt < 0.45 ? 1 : uSt < 0.6 ? 2 : 3 + Math.floor(rng() * 4);
  } else if (lateForgeCalib) {
    stage = rng() < 0.7 ? FINAL_TRIAL_STAGE : 5;
  } else if (earlyPrepped) {
    stage = Math.floor(rng() * 3);
  } else {
    stage = Math.floor(rng() * (FINAL_TRIAL_STAGE + 1));
  }
  const difficulty = weakRootCalib
    ? lifeMode === 'extreme'
      ? 1
      : stage >= 1 && rng() < 0.15
        ? 1
        : 0
    : lateForgeCalib
      ? 1
      : lifeMode === 'extreme'
        ? stage === FINAL_TRIAL_STAGE
          ? 1
          : stage >= 2 && rng() < (earlyPrepped ? 0.15 : 0.18)
            ? 2
            : 1
        : stage === FINAL_TRIAL_STAGE
          ? 0
          : stage >= 2 && rng() < 0.25
            ? 1
            : 0;

  const legalWeapons = TREASURES.filter((t) => path === 'dual' || t.school === path);
  const starters = Object.values(ROOT_STARTERS).flatMap((pair) =>
    path === 'dual' ? pair : [pair[path === 'demonic' ? 1 : 0]],
  );
  const baseStarter = starters[Math.floor(rng() * starters.length)];
  const save = buildInitialCareerSave(root, path, baseStarter, seed, lifeMode);
  save.unlocked = stage;
  save.completed = Array.from({ length: stage }, (_, i) => i);

  // Sample realistic cultivation step, training, and forge distributions
  const sparseEarly = !weakRootCalib && !lateForgeCalib && !earlyPrepped && rng() < 0.2;
  let calibNaked = false;
  let step = 0;
  if (weakRootCalib) {
    const stepRanges: [number, number][] = [
      [0, 4],
      [3, 8],
      [6, 12],
      [9, 16],
      [12, 20],
      [15, 23],
      [15, 23],
    ];
    const [minS, maxS] = stepRanges[stage] ?? [0, 23];
    step = minS + Math.floor(rng() * (maxS - minS + 1));
    save.cultivation = Array.from({ length: step }, (_, i) => realmCost(i)).reduce(
      (a, b) => a + b,
      0,
    );
    const trainMax = Math.min(20, 2 + stage * 3);
    save.training = {
      vitality: Math.floor(rng() * (trainMax + 1)),
      power: Math.floor(rng() * (trainMax + 1)),
      speed: Math.floor(rng() * (trainMax + 1)),
    };
    const extraCount = Math.floor(rng() * 5);
    for (let k = 0; k < extraCount; k++) {
      const wid = legalWeapons[Math.floor(rng() * legalWeapons.length)].id;
      if (!save.artifacts.includes(wid)) save.artifacts.push(wid);
      save.forge[wid] = Math.floor(rng() * 9);
    }
    if (rng() < 0.5) {
      const ownedLegal = save.artifacts.filter((id) => legalWeapons.some((t) => t.id === id));
      if (ownedLegal.length > 0) save.starter = ownedLegal[Math.floor(rng() * ownedLegal.length)];
    }
    save.forge[save.starter] = rng() < 0.5 ? Math.floor(rng() * 4) : 4 + Math.floor(rng() * 7);
  } else if (lateForgeCalib) {
    calibNaked = rng() < 0.5;
    step = rng() < 0.65 ? 21 + Math.floor(rng() * 3) : 18 + Math.floor(rng() * 3);
    save.cultivation = Array.from({ length: step }, (_, i) => realmCost(i)).reduce(
      (a, b) => a + b,
      0,
    );
    if (calibNaked) {
      save.training = {
        vitality: Math.floor(rng() * 5),
        power: Math.floor(rng() * 5),
        speed: Math.floor(rng() * 5),
      };
      const extraCount = Math.floor(rng() * 3);
      for (let k = 0; k < extraCount; k++) {
        const wid = legalWeapons[Math.floor(rng() * legalWeapons.length)].id;
        if (!save.artifacts.includes(wid)) save.artifacts.push(wid);
        save.forge[wid] = Math.floor(rng() * 3);
      }
      save.forge[save.starter] = Math.floor(rng() * 3);
    } else {
      save.training = {
        vitality: Math.floor(rng() * 17),
        power: Math.floor(rng() * 17),
        speed: Math.floor(rng() * 17),
      };
      const extraCount = 1 + Math.floor(rng() * 6);
      for (let k = 0; k < extraCount; k++) {
        const wid = legalWeapons[Math.floor(rng() * legalWeapons.length)].id;
        if (!save.artifacts.includes(wid)) save.artifacts.push(wid);
        save.forge[wid] = Math.floor(rng() * 11);
      }
      const highForgedCount = 1 + (rng() < 0.5 ? 1 : 0);
      for (let k = 0; k < highForgedCount; k++) {
        const wid = legalWeapons[Math.floor(rng() * legalWeapons.length)].id;
        if (!save.artifacts.includes(wid)) save.artifacts.push(wid);
        save.forge[wid] = 4 + Math.floor(rng() * 7);
      }
      if (rng() < 0.6) {
        const ownedLegal = save.artifacts.filter((id) => legalWeapons.some((t) => t.id === id));
        if (ownedLegal.length > 0) save.starter = ownedLegal[Math.floor(rng() * ownedLegal.length)];
      }
      save.forge[save.starter] = 4 + Math.floor(rng() * 7);
    }
  } else if (earlyPrepped) {
    step = Math.floor(rng() * (Math.min(8, stage * 3 + 3) + 1));
    save.cultivation = Array.from({ length: step }, (_, i) => realmCost(i)).reduce(
      (a, b) => a + b,
      0,
    );
    save.training = {
      vitality: Math.floor(rng() * 5),
      power: Math.floor(rng() * 5),
      speed: Math.floor(rng() * 5),
    };
    const extraCount = Math.floor(rng() * 3);
    for (let k = 0; k < extraCount; k++) {
      const wid = legalWeapons[Math.floor(rng() * legalWeapons.length)].id;
      if (!save.artifacts.includes(wid)) save.artifacts.push(wid);
      save.forge[wid] = Math.floor(rng() * 3);
    }
    save.forge[save.starter] = Math.floor(rng() * 5);
  } else if (sparseEarly) {
    step = Math.floor(rng() * (Math.min(23, stage * 3 + 2) + 1));
    save.cultivation = Array.from({ length: step }, (_, i) => realmCost(i)).reduce(
      (a, b) => a + b,
      0,
    );
    const sparseTrainMax = Math.min(3, stage + 1);
    save.training = {
      vitality: Math.floor(rng() * (sparseTrainMax + 1)),
      power: Math.floor(rng() * (sparseTrainMax + 1)),
      speed: Math.floor(rng() * (sparseTrainMax + 1)),
    };
    save.forge[save.starter] = rng() < 0.5 ? 0 : Math.floor(rng() * Math.min(4, stage + 2));
  } else {
    const minStep = stage === 0 ? 0 : Math.max(0, stage * 3 - 2);
    const maxStep = stage === FINAL_TRIAL_STAGE ? 23 : Math.min(23, stage * 4 + 4);
    step = minStep + Math.floor(rng() * (maxStep - minStep + 1));
    save.cultivation = Array.from({ length: step }, (_, i) => realmCost(i)).reduce(
      (a, b) => a + b,
      0,
    );

    const trainMax = Math.min(26, 2 + stage * 4);
    save.training = {
      vitality: Math.floor(rng() * (trainMax + 1)),
      power: Math.floor(rng() * (trainMax + 1)),
      speed: Math.floor(rng() * (trainMax + 1)),
    };
    const extraCount = Math.floor(rng() * 9);
    for (let k = 0; k < extraCount; k++) {
      const wid = legalWeapons[Math.floor(rng() * legalWeapons.length)].id;
      if (!save.artifacts.includes(wid)) save.artifacts.push(wid);
      const maxF = stage <= 1 ? 5 : 10;
      save.forge[wid] = Math.floor(rng() * (maxF + 1));
    }
    if (rng() < 0.6) {
      const ownedLegal = save.artifacts.filter((id) => legalWeapons.some((t) => t.id === id));
      if (ownedLegal.length > 0) save.starter = ownedLegal[Math.floor(rng() * ownedLegal.length)];
    }
    save.forge[save.starter] = Math.min(
      10,
      (save.forge[save.starter] || 0) + (rng() < 0.5 ? 0 : Math.floor(rng() * 6)),
    );
  }

  // Optional sect + mastery
  if (rng() < (lateForgeCalib ? (calibNaked ? 0.35 : 0.65) : earlyPrepped ? 0.5 : 0.55)) {
    const legalPassives = PASSIVES.filter((p) => path === 'dual' || p.school === path);
    const sectId = legalPassives[Math.floor(rng() * legalPassives.length)].id;
    save.mortal.member = { id: sectId, dueAt: save.age + 1000, dues: 0 };
    save.mortal.mastery[sectId] = earlyPrepped
      ? Math.floor(rng() * Math.min(4, Math.floor(step / 2) + 2))
      : Math.floor(rng() * Math.min(11, Math.floor(step / 2) + 2));
  }

  // Optional active medicines & curios
  if (
    rng() <
    (weakRootCalib ? 0.7 : lateForgeCalib ? (calibNaked ? 0.25 : 0.75) : earlyPrepped ? 0.65 : 0.45)
  ) {
    const timed = MEDICINES.filter(
      (m) =>
        m.years > 0 &&
        m.stage <= Math.max(1, stage) &&
        (!earlyPrepped || m.tier === '凡品' || m.tier === '灵品'),
    );
    const medCount = 1 + Math.floor(rng() * 3);
    for (let k = 0; k < medCount && timed.length > 0; k++) {
      const m = timed[Math.floor(rng() * timed.length)];
      grantMedicine(save.medicine, m.id);
      useMedicine(save, m.id, false, 1, rng);
    }
  }
  for (let i = 1; i < CURIO_IDS.length; i++) {
    if (rng() < 0.08 * stage) {
      save.curios.bag[CURIO_IDS[i]] = 1;
      save.curios.acquired.push(CURIO_IDS[i]);
    }
  }
  save.nextTribulationAge = 1e9;

  const x = encodeSurrogateInput(save, stage, difficulty);
  agents.resetMove();
  const g = withRandom(rng, () => new Game(save, stage, difficulty, rng));
  g.viewport = rng() < 0.5 ? battleViewport(390, 844) : battleViewport(1365, 900);
  const maxFrames = Math.ceil(
    (stage === FINAL_TRIAL_STAGE ? 1140 : STAGES[stage].minutes * 60 + 240) * 30,
  );
  let nextMove = 0;
  for (let f = 0; f < maxFrames && !g.expired && g.state !== 'won' && g.state !== 'lost'; f++) {
    if (g.state === 'upgrade') agents.applyChoices(g);
    if ((g.state as string) === 'won' || (g.state as string) === 'lost') break;
    if (g.state === 'paused') g.resume();
    if (f >= nextMove) {
      g.input = agents.stepMove(g);
      nextMove = f + (autoplayMoveInterval(g) <= 60 ? 2 : 4);
    }
    g.update(1 / 30);
  }

  const won = g.state === 'won' && !g.expired ? 1 : 0;
  const mins = Math.max(1 / 12, g.time / 60);
  const logT = Math.log(Math.max(15, g.time));
  const row: RawSurrogateRow = {
    x: Array.from(x),
    t: [
      won,
      won ? logT : 0,
      won ? 0 : logT,
      Math.log1p(Math.max(0, g.iron) / mins),
      Math.log1p(Math.max(0, g.kills) / mins),
      Math.log1p(Math.max(0, g.level) / mins),
    ],
  };
  return row;
}

if (!isMainThread && parentPort) {
  const {
    daggerPath,
    lifeMode = 'normal',
    lateForgeCalib = false,
    stratifiedRoots = false,
    weakRootCalib = false,
  } = (workerData ?? {}) as {
    daggerPath?: string;
    lifeMode?: LifeMode;
    lateForgeCalib?: boolean;
    stratifiedRoots?: boolean;
    weakRootCalib?: boolean;
  };
  const agents = createBattleAgentPair({ useStep1Move: true, useStep2Choice: true });
  const daggerWeights = daggerPath ? loadMacroCheckpoint(daggerPath).weights : null;
  parentPort.on('message', (msg: { seeds?: number[] }) => {
    if (!msg.seeds) return;
    const rows: RawSurrogateRow[] = [];
    if (daggerWeights) {
      for (const seed of msg.seeds) {
        const forcedRoot = stratifiedRoots
          ? DAGGER_ROOT_CYCLE[Math.abs(seed) % DAGGER_ROOT_CYCLE.length]
          : undefined;
        const spec = randomCareerSpec(seed, forcedRoot);
        runMacroCareer({
          simMode: 'real',
          ...spec,
          seed,
          lifeMode,
          weights: daggerWeights,
          deterministic: false,
          epsilonExplore: 0.15,
          agents,
          cadence: 'adaptive',
          recordTrajectory: false,
          onBattleRecord: (row) => rows.push(row),
        });
      }
    } else {
      for (const s of msg.seeds)
        rows.push(sampleSurrogateBattle(s, agents, lifeMode, lateForgeCalib, weakRootCalib));
    }
    parentPort!.postMessage({ rows });
  });
} else if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  let samples = 24000;
  let epochs = 35;
  let jobs = Math.min(64, availableParallelism());
  let trainOnly = false;
  let outDir = DEFAULT_OUT_DIR;
  let daggerPath = '';
  let lifeMode: LifeMode = 'normal';
  let lateForgeCalib = false;
  let stratifiedRoots = false;
  let weakRootCalib = false;
  const baseDataPaths: string[] = [];
  let minDifficulty = 0;
  let outDataPath = '';
  let outCkPath = '';

  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '--samples') samples = Number(args[++i]);
    else if (a === '--epochs') epochs = Number(args[++i]);
    else if (a === '--jobs') jobs = Math.max(1, Number(args[++i]));
    else if (a === '--train-only') trainOnly = true;
    else if (a === '--out-dir') outDir = resolve(args[++i]);
    else if (a === '--dagger') daggerPath = resolve(args[++i]);
    else if (a === '--life-mode') lifeMode = args[++i] as LifeMode;
    else if (a === '--late-forge-calib') lateForgeCalib = true;
    else if (a === '--stratified-roots') stratifiedRoots = true;
    else if (a === '--weak-root-calib') weakRootCalib = true;
    else if (a === '--base-data') baseDataPaths.push(resolve(args[++i]));
    else if (a === '--min-difficulty') minDifficulty = Math.max(0, Number(args[++i]));
    else if (a === '--out-data') outDataPath = resolve(args[++i]);
    else if (a === '--out-ck') outCkPath = resolve(args[++i]);
  }

  mkdirSync(outDir, { recursive: true });
  const dataPath = outDataPath || join(outDir, 'surrogate-data.jsonl');
  const ckPath = outCkPath || join(outDir, 'surrogate.json');

  const runMain = async () => {
    if (!trainOnly || !existsSync(dataPath)) {
      console.log(
        daggerPath
          ? `Collecting ${samples} on-policy DAgger real battles (${daggerPath}, lifeMode=${lifeMode}${stratifiedRoots ? ', stratifiedRoots' : ''}) across ${jobs} workers...`
          : `Collecting ${samples} real (Step1+Step2, lifeMode=${lifeMode}${lateForgeCalib ? ', lateForgeCalib' : ''}${weakRootCalib ? ', weakRootCalib' : ''}) battles across ${jobs} workers...`,
      );
      writeFileSync(dataPath, '');
      const t0 = Date.now();
      const batchSize = daggerPath ? 1 : 4;
      const seedOffset =
        (daggerPath ? 300000 : 200000) +
        (lifeMode === 'extreme' ? 1000000 : 0) +
        (lateForgeCalib ? 2000000 : 0) +
        (weakRootCalib ? 4000000 : 0);
      const workerCount = daggerPath
        ? jobs
        : Math.min(jobs, Math.max(1, Math.ceil(samples / batchSize)));
      let nextIdx = 0;
      let done = 0;
      let nextLogAt = Math.min(samples, 512);

      const nextSeeds = (): number[] | null => {
        if (done >= samples) return null;
        if (!daggerPath && nextIdx >= samples) return null;
        const start = nextIdx;
        const end = daggerPath ? start + 1 : Math.min(samples, start + batchSize);
        nextIdx = end;
        return Array.from({ length: end - start }, (_, k) => seedOffset + start + k);
      };

      await new Promise<void>((resAll, rejAll) => {
        let activeWorkers = workerCount;
        let failed = false;

        for (let w = 0; w < workerCount; w++) {
          const initSeeds = nextSeeds();
          if (!initSeeds) {
            activeWorkers--;
            if (activeWorkers === 0) resAll();
            continue;
          }
          const worker = new Worker(new URL(import.meta.url), {
            workerData: { daggerPath, lifeMode, lateForgeCalib, stratifiedRoots, weakRootCalib },
          });
          worker.on('message', (msg: { rows: RawSurrogateRow[] }) => {
            if (failed) return;
            const remain = Math.max(0, samples - done);
            const slice = remain >= msg.rows.length ? msg.rows : msg.rows.slice(0, remain);
            if (slice.length > 0) {
              appendFileSync(dataPath, slice.map((r) => JSON.stringify(r)).join('\n') + '\n');
              done += slice.length;
            }
            if (done >= nextLogAt && done > 0) {
              const sec = Math.max(0.001, (Date.now() - t0) / 1000);
              const rate = done / sec;
              const eta = Math.max(0, (samples - done) / Math.max(1e-3, rate));
              console.log(
                `  [collect ${done}/${samples}] ${sec.toFixed(1)}s | ${rate.toFixed(1)} battles/s | ETA ${eta.toFixed(0)}s`,
              );
              while (nextLogAt <= done) {
                nextLogAt = nextLogAt >= samples ? samples + 1 : Math.min(samples, nextLogAt + 512);
              }
            }
            const more = nextSeeds();
            if (more) {
              worker.postMessage({ seeds: more });
            } else {
              worker.terminate().catch(() => {});
              activeWorkers--;
              if (activeWorkers === 0) resAll();
            }
          });
          worker.on('error', (err: Error) => {
            if (failed) return;
            failed = true;
            rejAll(err);
          });
          worker.postMessage({ seeds: initSeeds });
        }
      });
      console.log(
        `Collected ${done} battles in ${((Date.now() - t0) / 1000).toFixed(1)}s -> ${dataPath}`,
      );
    }

    const minDiffNorm = minDifficulty / 2 - 1e-6;
    const baseLines: string[] = [];
    for (const p of baseDataPaths) {
      if (!existsSync(p)) continue;
      for (const line of readFileSync(p, 'utf8').trim().split('\n')) {
        if (!line) continue;
        if (minDifficulty > 0) {
          const row = JSON.parse(line) as RawSurrogateRow;
          if (row.x[7] < minDiffNorm) continue;
        }
        baseLines.push(line);
      }
    }
    const newLines = readFileSync(dataPath, 'utf8').trim().split('\n').filter(Boolean);
    const lines = [...baseLines, ...newLines];
    const N = lines.length;
    const inputs = new Float32Array(N * SURROGATE_IN_DIM);
    const targets = new Float32Array(N * SURROGATE_OUT_DIM);
    for (let i = 0; i < N; i++) {
      const row = JSON.parse(lines[i]) as RawSurrogateRow;
      inputs.set(row.x, i * SURROGATE_IN_DIM);
      targets.set(row.t, i * SURROGATE_OUT_DIM);
    }

    const splitRand = makeSeeded(20261211);
    const perm = new Int32Array(N);
    for (let i = 0; i < N; i++) perm[i] = i;
    for (let i = N - 1; i > 0; i--) {
      const j = Math.floor(splitRand() * (i + 1));
      const tmp = perm[i];
      perm[i] = perm[j];
      perm[j] = tmp;
    }
    const nTrain = Math.floor(N * 0.9);
    const trainIdx = perm.slice(0, nTrain);
    const valIdx = perm.slice(nTrain);
    if (baseLines.length > 0) {
      console.log(
        `Combined dataset: base=${baseLines.length} + new=${newLines.length} -> total=${N} (train=${nTrain}, val=${valIdx.length})`,
      );
    }

    const weights = initSurrogateWeights(20261210);
    const grad = new Float64Array(SURROGATE_PARAM_COUNT);
    const adam = createSurrogateAdam();
    const sc = createSurrogateScratch();
    const rand = makeSeeded(999111);
    const mbSize = 256;
    let bestValLoss = Infinity;
    let bestWeights = weights.slice();

    console.log(
      `Training BattleSurrogate (${SURROGATE_PARAM_COUNT} params) on ${nTrain} train / ${valIdx.length} val samples...`,
    );
    for (let ep = 1; ep <= epochs; ep++) {
      for (let i = nTrain - 1; i > 0; i--) {
        const j = Math.floor(rand() * (i + 1));
        const tmp = trainIdx[i];
        trainIdx[i] = trainIdx[j];
        trainIdx[j] = tmp;
      }
      const lr =
        1e-3 * (0.1 + 0.9 * 0.5 * (1 + Math.cos((Math.PI * (ep - 1)) / Math.max(1, epochs - 1))));
      let sumLoss = 0;
      let sumAcc = 0;
      let steps = 0;
      for (let off = 0; off < nTrain; off += mbSize) {
        const slice = trainIdx.subarray(off, Math.min(nTrain, off + mbSize));
        const st = surrogateMinibatchGrad(weights, grad, inputs, targets, slice, sc);
        surrogateAdamStep(weights, grad, adam, lr, 1e-4);
        sumLoss += st.loss;
        sumAcc += st.acc;
        steps++;
      }
      const valSt = surrogateMinibatchGrad(weights, grad, inputs, targets, valIdx, sc);
      if (valSt.loss < bestValLoss) {
        bestValLoss = valSt.loss;
        bestWeights = weights.slice();
      }
      if (ep === 1 || ep % 5 === 0 || ep === epochs) {
        console.log(
          `[ep ${String(ep).padStart(2)}/${epochs}] trainLoss=${(sumLoss / steps).toFixed(4)} acc=${((sumAcc / steps) * 100).toFixed(1)}% | valLoss=${valSt.loss.toFixed(4)} bce=${valSt.bce.toFixed(4)} reg=${valSt.reg.toFixed(4)} valAcc=${(valSt.acc * 100).toFixed(1)}%`,
        );
      }
    }
    saveSurrogateCheckpoint(ckPath, bestWeights, {
      samples: N,
      bestValLoss,
      trainedAt: new Date().toISOString(),
    });
    console.log(`Saved BattleSurrogate to ${ckPath} (bestValLoss=${bestValLoss.toFixed(4)}).`);
  };

  runMain().catch((err) => {
    console.error(err);
    process.exitCode = 1;
  });
}
