import { isMainThread, parentPort, workerData } from 'node:worker_threads';
import { autoplayChoice, autoplayMoveInterval } from '../../src/battle/autoplay.ts';
import { Game } from '../../src/battle/game.ts';
import { battleViewport } from '../../src/battle/view-scale.ts';
import {
  FINAL_TRIAL_STAGE,
  ROOT_STARTERS,
  STAGES,
  rootElementsFor,
  treasure,
  type CultivationPath,
  type SpiritRootId,
  type WeaponKind,
} from '../../src/core/data.ts';
import {
  completeTribulation,
  freshSave,
  lifespanInfo,
  readSave,
  realmCost,
  settleRun,
  tribulationDue,
  type SaveData,
} from '../../src/core/progress.ts';
import { resolveActivity, sectDuesPending, settleSectDues } from '../../src/town/mortal.ts';
import { runEvalTask, type EvalTask } from './eval-runner.ts';
import {
  A1,
  A2,
  A3,
  A3_IN,
  ACTOR_PARAM_END,
  C0,
  LAYER_SLICES,
  PARAM_COUNT,
  argmaxAction,
  createForwardScratch,
  forwardSingle,
} from './model.ts';
import { OBS_DIM, actionToVector, encodeObservation } from './observation.ts';
import {
  ENDLESS_PRESETS,
  createEndlessSave,
  makeSeeded,
  withRandom,
  type Cadence,
} from './scenarios.ts';

export type EsEpisodeSpec =
  | {
      kind: 'campaign';
      root: SpiritRootId;
      path: CultivationPath;
      starter: WeaponKind;
      device: 'phone' | 'desktop';
      difficulty: number;
      seed: number;
      maxStages: number;
      cadence: Cadence;
    }
  | {
      kind: 'trial';
      step: number;
      forgeLevel: number;
      path: CultivationPath;
      weapons: WeaponKind[];
      device: 'phone' | 'desktop';
      seed: number;
      cadence: Cadence;
    }
  | {
      kind: 'anchor';
      endlessPresetIndex: number;
      tribRound: number;
      seed: number;
      cadence: Cadence;
    };

export interface EsEvalOutcome {
  scores: number[];
  clearedStages: number;
  maxStages: number;
  tripleClear: number;
  trialWin: number;
  trialKings: number;
  iron: number;
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

const SLICE_MAP = Object.fromEntries(LAYER_SLICES.map((s) => [s.name, s])) as Record<
  (typeof LAYER_SLICES)[number]['name'],
  (typeof LAYER_SLICES)[number]
>;

const ADDITIVE_SLICES = [
  'aB1',
  'aB2',
  'aBCtx',
  'aB3',
  'aB4',
  'wPi',
  'bPi',
  'wWait',
  'bWait',
] as const;

const STRUCTURED_OUT_LAYERS = [
  { slice: SLICE_MAP.aW2, outC: A2, inC: A1, thetaOff: C0 + A1 },
  { slice: SLICE_MAP.aW3, outC: A3, inC: A3_IN, thetaOff: C0 + A1 + A2 },
  { slice: SLICE_MAP.aW4, outC: A3, inC: A3, thetaOff: C0 + A1 + A2 + A3 },
] as const;

export const STRUCTURED_MULTIPLICATIVE_DIM = C0 + A1 + A2 + A3 + A3; // 260
export const STRUCTURED_DIM =
  STRUCTURED_MULTIPLICATIVE_DIM +
  ADDITIVE_SLICES.reduce((sum, name) => sum + SLICE_MAP[name].size, 0); // 614

const inExpBuf = new Float64Array(C0);

/** Deterministic Box-Muller Gaussian noise vector of length `dim`. */
export function fillGaussianNoise(
  dim: number,
  noiseSeed: number,
  out: Float32Array | Float64Array,
): void {
  const rand = makeSeeded(noiseSeed);
  for (let i = 0; i < dim; i += 2) {
    const u1 = Math.max(1e-12, rand());
    const u2 = rand();
    const r = Math.sqrt(-2 * Math.log(u1));
    const theta = 2 * Math.PI * u2;
    out[i] = r * Math.cos(theta);
    if (i + 1 < dim) out[i + 1] = r * Math.sin(theta);
  }
}

/** Deterministic Box-Muller Gaussian noise vector for actor parameters [0..ACTOR_PARAM_END). */
export function fillActorGaussianNoise(noiseSeed: number, out: Float32Array | Float64Array): void {
  fillGaussianNoise(ACTOR_PARAM_END, noiseSeed, out);
}

/** Per-parameter scale for the 614-dim structured Actor subspace. */
export function buildStructuredScales(baseWeights: Float32Array): Float64Array {
  const scales = new Float64Array(STRUCTURED_DIM);
  scales.fill(1.0, 0, STRUCTURED_MULTIPLICATIVE_DIM);
  let tOff = STRUCTURED_MULTIPLICATIVE_DIM;
  for (const name of ADDITIVE_SLICES) {
    const sl = SLICE_MAP[name];
    let sq = 0;
    for (let i = 0; i < sl.size; i++) {
      const v = baseWeights[sl.offset + i];
      sq += v * v;
    }
    const rms = Math.sqrt(sq / Math.max(1, sl.size));
    scales.fill(Math.max(0.12, rms), tOff, tOff + sl.size);
    tOff += sl.size;
  }
  return scales;
}

/** Materialize 614-dim structured subspace parameters into full 61,683-dim weights. */
export function applyStructuredTheta(
  baseWeights: Float32Array,
  theta: Float64Array,
  scales: Float64Array,
  out: Float32Array | Float64Array,
): void {
  out.set(baseWeights);
  for (let ci = 0; ci < C0; ci++) {
    inExpBuf[ci] = Math.exp(clamp(theta[ci], -1.5, 1.5));
  }
  const aw1Off = SLICE_MAP.aW1.offset;
  for (let co = 0; co < A1; co++) {
    const gOut = Math.exp(clamp(theta[C0 + co], -1.5, 1.5));
    for (let tap = 0; tap < 3; tap++) {
      const rowOff = aw1Off + (co * 3 + tap) * C0;
      for (let ci = 0; ci < C0; ci++) {
        const idx = rowOff + ci;
        out[idx] = baseWeights[idx] * gOut * inExpBuf[ci];
      }
    }
  }
  for (const layer of STRUCTURED_OUT_LAYERS) {
    const stride = 3 * layer.inC;
    const baseOff = layer.slice.offset;
    for (let co = 0; co < layer.outC; co++) {
      const gOut = Math.exp(clamp(theta[layer.thetaOff + co], -1.5, 1.5));
      const rowOff = baseOff + co * stride;
      for (let k = 0; k < stride; k++) {
        const idx = rowOff + k;
        out[idx] = baseWeights[idx] * gOut;
      }
    }
  }
  let tOff = STRUCTURED_MULTIPLICATIVE_DIM;
  for (const name of ADDITIVE_SLICES) {
    const sl = SLICE_MAP[name];
    for (let k = 0; k < sl.size; k++) {
      out[sl.offset + k] = baseWeights[sl.offset + k] + theta[tOff + k] * scales[tOff + k];
    }
    tOff += sl.size;
  }
}

/** Per-parameter RMS layer scale for Actor slices [0..ACTOR_PARAM_END). */
export function buildActorLayerScales(weights: Float32Array): Float32Array {
  const scales = new Float32Array(ACTOR_PARAM_END);
  scales.fill(0.05);
  for (const slice of LAYER_SLICES) {
    if (slice.offset >= ACTOR_PARAM_END) break;
    const end = Math.min(ACTOR_PARAM_END, slice.offset + slice.size);
    let sq = 0;
    for (let i = slice.offset; i < end; i++) {
      const v = weights[i];
      sq += v * v;
    }
    const rms = Math.sqrt(sq / Math.max(1, end - slice.offset));
    const s = Math.max(0.05, rms);
    scales.fill(s, slice.offset, end);
  }
  return scales;
}

function moveStepFrames(g: Game, cadence: Cadence): number {
  return cadence === 'fixed4' ? 4 : autoplayMoveInterval(g) <= 60 ? 2 : 4;
}

function buildCampaignSave(
  root: SpiritRootId,
  path: CultivationPath,
  starter: WeaponKind,
  seed: number,
): SaveData {
  const element = treasure(starter).element;
  const elements = rootElementsFor(root, [element], makeSeeded(seed * 913));
  const pool =
    path === 'dual'
      ? Object.values(ROOT_STARTERS).flat()
      : Object.values(ROOT_STARTERS).map((pair) => pair[path === 'demonic' ? 1 : 0]);
  const raw = withRandom(makeSeeded(seed * 4153), () =>
    freshSave(
      root,
      elements,
      path,
      root === 'none'
        ? () => (pool.indexOf(starter) + 0.1) / pool.length
        : makeSeeded(seed * 104729),
    ),
  );
  if (raw.starter !== starter && path === 'dual' && raw.artifacts.includes(starter)) {
    raw.starter = starter;
  }
  raw.autoplay = true;
  const loaded = readSave(JSON.stringify(raw), makeSeeded(seed));
  return loaded.status === 'ok' ? loaded.save : raw;
}

const sc = createForwardScratch();
const obsBuf = new Float32Array(OBS_DIM);

function policyMove(
  w64: Float64Array,
  g: Game,
  prevAction: { v: number },
): { x: number; y: number } {
  encodeObservation(g, prevAction.v, obsBuf);
  const fw = forwardSingle(w64, obsBuf, 0, sc, true);
  const act = argmaxAction(fw.logits);
  prevAction.v = act;
  return actionToVector(act);
}

function runEsTribulationSub(
  save: SaveData,
  source: Game | null,
  random: () => number,
  device: 'phone' | 'desktop',
  w64: Float64Array,
  cadence: Cadence,
): boolean {
  const prevAction = { v: 16 };
  const g = withRandom(random, () => Game.createTribulation(save, source));
  g.random = random;
  g.viewport = device === 'phone' ? battleViewport(390, 844) : battleViewport(1365, 900);
  let frame = 0;
  let nextMoveAt = 0;
  while (frame < 600 * 30 && g.state !== 'won') {
    if (g.state === 'lost') break;
    if (frame >= nextMoveAt) {
      g.input = policyMove(w64, g, prevAction);
      nextMoveAt = frame + moveStepFrames(g, cadence);
    }
    g.update(1 / 30);
    frame++;
  }
  if (g.state !== 'won') return false;
  completeTribulation(save, g.tribulation);
  return true;
}

function evalEsCampaign(
  spec: Extract<EsEpisodeSpec, { kind: 'campaign' }>,
  w64: Float64Array,
): { score: number; cleared: number; iron: number; tripleClear: number } {
  const save = buildCampaignSave(spec.root, spec.path, spec.starter, spec.seed);
  let cleared = 0;
  let totalIron = 0;
  let failProg = 0;

  for (let stage = 0; stage < spec.maxStages; stage++) {
    const prepRng = makeSeeded(spec.seed * 781 + save.runs * 101 + stage * 137);
    let prepOk = true;
    for (let guard = 0; guard < 1000; guard++) {
      if (tribulationDue(save)) {
        if (
          !withRandom(prepRng, () =>
            runEsTribulationSub(save, null, prepRng, spec.device, w64, spec.cadence),
          )
        ) {
          prepOk = false;
          break;
        }
        continue;
      }
      if (lifespanInfo(save).remaining === 0) {
        prepOk = false;
        break;
      }
      if (sectDuesPending(save)) {
        if (save.stones < save.mortal.member!.dues || !settleSectDues(save, false, prepRng)) {
          prepOk = false;
          break;
        }
        continue;
      }
      break;
    }
    if (!prepOk) break;

    const prevAction = { v: 16 };
    const fightSeedRng = makeSeeded(spec.seed);
    const random = makeSeeded(spec.seed * 104729 + 101 + stage * 15485863);
    let g = withRandom(fightSeedRng, () => new Game(save, stage, spec.difficulty, random));
    g.viewport = spec.device === 'phone' ? battleViewport(390, 844) : battleViewport(1365, 900);

    let frame = 0;
    let nextMoveAt = 0;
    let stageStop = '';
    while (frame < 1200 * 30 && g.state !== 'won') {
      if (g.expired) {
        stageStop = 'expired';
        break;
      }
      if (g.state === 'lost') {
        stageStop = 'lost';
        break;
      }
      if (tribulationDue(save)) {
        const snapshot = g.snapshot();
        save.tribulationReturn = snapshot;
        const wonTrib = runEsTribulationSub(save, g, random, spec.device, w64, spec.cadence);
        save.tribulationReturn = null;
        if (!wonTrib) {
          stageStop = 'tribulation-lost';
          break;
        }
        const restored = withRandom(random, () => Game.restore(save, snapshot));
        if (!restored) {
          stageStop = 'restore-failed';
          break;
        }
        g = restored;
        g.random = random;
        g.viewport = spec.device === 'phone' ? battleViewport(390, 844) : battleViewport(1365, 900);
        g.resume();
        prevAction.v = 16;
      }
      for (let guard = 0; g.state === 'upgrade' && guard < 200; guard++) {
        const ch = autoplayChoice(g);
        if (!ch) break;
        if (ch.reroll) g.reroll();
        else g.choose(ch.index);
      }
      if (g.state === 'won' || g.state === 'lost') continue;
      if (g.state === 'paused') {
        resolveActivity(save, random);
        g.resume();
      }
      if (frame >= nextMoveAt) {
        g.input = policyMove(w64, g, prevAction);
        nextMoveAt = frame + moveStepFrames(g, spec.cadence);
      }
      g.update(1 / 30);
      frame++;
    }

    totalIron += g.iron;
    const state = stageStop || (g.state === 'won' ? 'won' : 'timeout');
    if (['won', 'lost', 'expired'].includes(state)) {
      settleRun(save, { ...g.snapshot(), victory: state === 'won' });
    }
    if (state === 'won') {
      cleared++;
    } else {
      const stageDuration = Math.max(1, STAGES[stage].minutes * 60);
      const boss = g.boss;
      const bossHpFrac = boss
        ? clamp(boss.hp / Math.max(1, boss.maxHp), 0, 1)
        : g.bossSpawned
          ? 0
          : 1;
      failProg =
        3.0 * clamp(g.time / stageDuration, 0, 1) +
        5.0 * (g.bossSpawned ? 1 - bossHpFrac : 0) +
        1.0 * clamp(g.level / 45, 0, 1);
      break;
    }
  }

  const score = cleared * 10.0 + failProg + 0.03 * Math.min(260, totalIron);
  const tripleClear = spec.root === 'triple' && cleared >= spec.maxStages ? 1 : 0;
  return { score, cleared, iron: totalIron, tripleClear };
}

function evalEsTrial(
  spec: Extract<EsEpisodeSpec, { kind: 'trial' }>,
  w64: Float64Array,
): { score: number; win: number; kings: number } {
  const firstEl = treasure(spec.weapons[0]).element;
  const elements = rootElementsFor('heaven', [firstEl], makeSeeded(spec.seed * 913));
  const raw = withRandom(makeSeeded(spec.seed * 4153), () =>
    freshSave('heaven', elements, spec.path, makeSeeded(spec.seed * 104729)),
  );
  raw.unlocked = FINAL_TRIAL_STAGE;
  raw.completed = [0, 1, 2, 3, 4, 5];
  raw.cultivation = Array.from({ length: spec.step }, (_, i) => realmCost(i)).reduce(
    (a, b) => a + b,
    0,
  );
  raw.training = { vitality: 10, power: 10, speed: 8 };
  raw.forge = Object.fromEntries(spec.weapons.map((id) => [id, spec.forgeLevel]));
  raw.artifacts = [...new Set([...raw.artifacts, ...spec.weapons])];
  raw.starter = spec.weapons[0];
  raw.autoplay = true;
  raw.nextTribulationAge = 1e9;
  const loaded = readSave(JSON.stringify(raw), makeSeeded(spec.seed));
  const save = loaded.status === 'ok' ? loaded.save : raw;

  const g = new Game(save, FINAL_TRIAL_STAGE, 0, makeSeeded(spec.seed));
  g.viewport = spec.device === 'phone' ? battleViewport(390, 844) : battleViewport(1365, 900);
  const prevAction = { v: 16 };
  let nextMoveAt = 0;

  for (let frame = 0; frame < 1140 * 30 && !['won', 'lost'].includes(g.state); frame++) {
    for (let guard = 0; g.state === 'upgrade' && guard < 200; guard++) {
      const ch = autoplayChoice(g);
      if (!ch) break;
      if (ch.reroll) g.reroll();
      else g.choose(ch.index);
    }
    if (g.state === 'won' || g.state === 'lost') break;
    if (frame >= nextMoveAt) {
      g.input = policyMove(w64, g, prevAction);
      nextMoveAt = frame + moveStepFrames(g, spec.cadence);
    }
    g.update(1 / 30);
  }

  const won = g.state === 'won';
  let score = 0;
  if (won) {
    score = 60.0 + 3.0 * clamp((450 - g.time) / 150, 0, 1);
  } else {
    const boss = g.boss;
    const bossDmgFrac = boss ? 1 - clamp(boss.hp / Math.max(1, boss.maxHp), 0, 1) : 0;
    score = 7.5 * g.trialBossesDefeated + 5.0 * bossDmgFrac + 2.0 * clamp(g.level / 100, 0, 1);
  }
  return { score, win: won ? 1 : 0, kings: g.trialBossesDefeated };
}

function evalEsAnchor(spec: Extract<EsEpisodeSpec, { kind: 'anchor' }>, w64: Float64Array): number {
  // 1. Short Endless burst from R8 (180s max)
  const preset = ENDLESS_PRESETS[spec.endlessPresetIndex % ENDLESS_PRESETS.length];
  const endSave = createEndlessSave(preset, 'heaven', spec.seed);
  const eg = Game.createEndless(endSave, { ...preset.loadout, start: 8 }, makeSeeded(spec.seed));
  eg.viewport = battleViewport(1365, 900);
  const prevEnd = { v: 16 };
  let nextMoveAt = 0;
  for (let frame = 0; frame < 180 * 30 && eg.state !== 'lost'; frame++) {
    if (frame >= nextMoveAt) {
      eg.input = policyMove(w64, eg, prevEnd);
      nextMoveAt = frame + moveStepFrames(eg, spec.cadence);
    }
    eg.update(1 / 30);
  }

  // 2. High-mid Tribulation R5..R9
  const rand = makeSeeded(spec.seed * 7919);
  const tribSave = withRandom(rand, () => freshSave());
  tribSave.cultivation = 1e9;
  tribSave.unlocked = FINAL_TRIAL_STAGE;
  tribSave.training = { vitality: 20, power: 20, speed: 20 };
  tribSave.tribulations = spec.tribRound - 1;
  tribSave.nextTribulationAge = 20000;
  tribSave.age = 20000;
  tribSave.autoplay = true;
  const source = new Game(tribSave, FINAL_TRIAL_STAGE, 0, rand);
  source.level = 100;
  source.weapons = ['sword', 'orbit', 'lightning', 'pulse', 'fire', 'chain'].map((id) => ({
    id: id as 'sword',
    level: 6,
    evolved: true,
    timer: 0,
  }));
  source.passives = { guard: 5, duration: 5, haste: 5, power: 5 };
  tribSave.forge = Object.fromEntries(source.weapons.map((w) => [w.id, 10]));
  const tg = withRandom(rand, () => Game.createTribulation(tribSave, source));
  tg.random = rand;
  let tribHits = 0;
  tg.onEvent = (e) => {
    if (e === 'hurt') tribHits++;
  };
  const prevTrib = { v: 16 };
  nextMoveAt = 0;
  for (let frame = 0; frame < 600 * 30; frame++) {
    if (tg.state === 'won') break;
    if (tg.state === 'lost' && !tg.revive()) break;
    if (frame >= nextMoveAt) {
      tg.input = policyMove(w64, tg, prevTrib);
      nextMoveAt = frame + moveStepFrames(tg, spec.cadence);
    }
    tg.update(1 / 30);
  }

  const tribWon = tg.state === 'won' ? 1 : 0;
  return 8 * (eg.endlessRound - 8) + eg.endlessBosses + (tribWon ? 30 : 0) - 3 * tribHits;
}

function runEsBatch(batch: EsEpisodeSpec[], w64: Float64Array): EsEvalOutcome {
  const scores: number[] = [];
  let clearedStages = 0;
  let maxStages = 0;
  let tripleClear = 0;
  let trialWin = 0;
  let trialKings = 0;
  let iron = 0;

  for (const spec of batch) {
    if (spec.kind === 'campaign') {
      const r = evalEsCampaign(spec, w64);
      scores.push(r.score);
      clearedStages += r.cleared;
      maxStages += spec.maxStages;
      tripleClear += r.tripleClear;
      iron += r.iron;
    } else if (spec.kind === 'trial') {
      const r = evalEsTrial(spec, w64);
      scores.push(r.score);
      trialWin += r.win;
      trialKings += r.kings;
    } else {
      scores.push(evalEsAnchor(spec, w64));
    }
  }

  return {
    scores,
    clearedStages,
    maxStages,
    tripleClear,
    trialWin,
    trialKings,
    iron,
  };
}

if (!isMainThread && parentPort) {
  const { workerId } = workerData as { workerId: number };
  const epsBuf = new Float64Array(ACTOR_PARAM_END);
  const epsSub = new Float64Array(STRUCTURED_DIM);
  const thetaPert = new Float64Array(STRUCTURED_DIM);
  const w64 = new Float64Array(PARAM_COUNT);

  parentPort.on(
    'message',
    (
      msg:
        | { type: 'eval'; weights: Float32Array | null; tasks: EvalTask[] }
        | {
            type: 'es_eval';
            centerWeights: Float32Array;
            layerScales: Float32Array;
            noiseSeed: number;
            sign: 1 | -1;
            sigma: number;
            batch: EsEpisodeSpec[];
          }
        | {
            type: 'es_eval_subspace';
            baseWeights: Float32Array;
            theta: Float64Array;
            structScales: Float64Array;
            noiseSeed: number;
            sign: 1 | -1;
            sigma: number;
            batch: EsEpisodeSpec[];
          },
    ) => {
      if (msg.type === 'eval') {
        const results = msg.tasks.map((t) => runEvalTask(t, msg.weights));
        parentPort!.postMessage({ type: 'eval', results });
        return;
      }

      if (msg.type === 'es_eval') {
        fillActorGaussianNoise(msg.noiseSeed, epsBuf);
        const signedSigma = msg.sign * msg.sigma;
        for (let i = 0; i < ACTOR_PARAM_END; i++) {
          w64[i] = msg.centerWeights[i] + signedSigma * msg.layerScales[i] * epsBuf[i];
        }
        for (let i = ACTOR_PARAM_END; i < PARAM_COUNT; i++) {
          w64[i] = msg.centerWeights[i];
        }

        const outcome = runEsBatch(msg.batch, w64);
        parentPort!.postMessage({
          type: 'es_eval',
          workerId,
          ...outcome,
        } satisfies EsEvalOutcome & { type: 'es_eval'; workerId: number });
        return;
      }

      if (msg.type === 'es_eval_subspace') {
        fillGaussianNoise(STRUCTURED_DIM, msg.noiseSeed, epsSub);
        const signedSigma = msg.sign * msg.sigma;
        for (let i = 0; i < STRUCTURED_DIM; i++) {
          thetaPert[i] = msg.theta[i] + signedSigma * epsSub[i];
        }
        applyStructuredTheta(msg.baseWeights, thetaPert, msg.structScales, w64);

        const outcome = runEsBatch(msg.batch, w64);
        parentPort!.postMessage({
          type: 'es_eval',
          workerId,
          ...outcome,
        } satisfies EsEvalOutcome & { type: 'es_eval'; workerId: number });
      }
    },
  );
}
