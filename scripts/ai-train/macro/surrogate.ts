import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import {
  CULTIVATION_PATHS,
  FINAL_TRIAL_STAGE,
  SPIRIT_ROOTS,
  STAGES,
  TREASURES,
  allowsSchool,
  evolutionPassives,
  spiritRootInfo,
  treasure,
  weaponRootBonus,
  type SpiritRootId,
} from '../../../src/core/data.ts';
import {
  forgeDamageBonus,
  realmBonuses,
  realmDamageMultiplier,
  realmHealthMultiplier,
  realmInfo,
  type SaveData,
} from '../../../src/core/progress.ts';
import { CURIO_IDS, ownsCurio } from '../../../src/items/curio-data.ts';
import { medicineEffects } from '../../../src/items/medicine-data.ts';
import { effectiveMasteryLevel } from '../../../src/town/mortal.ts';
import { SECT_ART_UNLOCK_MASTERY } from '../../../src/battle/sect-art-data.ts';

export const SURROGATE_IN_DIM = 68;
export const SURROGATE_H1 = 128;
export const SURROGATE_H2 = 128;
export const SURROGATE_OUT_DIM = 6; // [winLogit, logTimeWin, logTimeLoss, logIronPerMin, logKillsPerMin, logLevelPerMin]

const OFF_W1 = 0;
const SIZE_W1 = SURROGATE_H1 * SURROGATE_IN_DIM; // 8704
const OFF_B1 = OFF_W1 + SIZE_W1;
const SIZE_B1 = SURROGATE_H1; // 128

const OFF_W2 = OFF_B1 + SIZE_B1;
const SIZE_W2 = SURROGATE_H2 * SURROGATE_H1; // 16384
const OFF_B2 = OFF_W2 + SIZE_W2;
const SIZE_B2 = SURROGATE_H2; // 128

const OFF_W3 = OFF_B2 + SIZE_B2;
const SIZE_W3 = SURROGATE_OUT_DIM * SURROGATE_H2; // 768
const OFF_B3 = OFF_W3 + SIZE_W3;
const SIZE_B3 = SURROGATE_OUT_DIM; // 6

export const SURROGATE_PARAM_COUNT = OFF_B3 + SIZE_B3; // 26118

export const SURROGATE_LAYER_SLICES = [
  { name: 'sW1', offset: OFF_W1, size: SIZE_W1 },
  { name: 'sB1', offset: OFF_B1, size: SIZE_B1 },
  { name: 'sW2', offset: OFF_W2, size: SIZE_W2 },
  { name: 'sB2', offset: OFF_B2, size: SIZE_B2 },
  { name: 'sW3', offset: OFF_W3, size: SIZE_W3 },
  { name: 'sB3', offset: OFF_B3, size: SIZE_B3 },
] as const;

type FloatArray = Float32Array | Float64Array;

const ROOT_INDEX = new Map<SpiritRootId, number>(SPIRIT_ROOTS.map((r, i) => [r.id, i]));
const PATH_INDEX = new Map(CULTIVATION_PATHS.map((p, i) => [p.id, i]));

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function makeRng(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function fillNormal(arr: FloatArray, off: number, len: number, std: number, rand: () => number) {
  for (let i = 0; i < len; i += 2) {
    const u1 = Math.max(1e-12, rand());
    const u2 = rand();
    const r = Math.sqrt(-2 * Math.log(u1)) * std;
    const t = 2 * Math.PI * u2;
    arr[off + i] = r * Math.cos(t);
    if (i + 1 < len) arr[off + i + 1] = r * Math.sin(t);
  }
}

export function initSurrogateWeights(seed = 20261210): Float32Array {
  const w = new Float32Array(SURROGATE_PARAM_COUNT);
  const rand = makeRng(seed);
  fillNormal(w, OFF_W1, SIZE_W1, 1 / Math.sqrt(SURROGATE_IN_DIM), rand);
  fillNormal(w, OFF_W2, SIZE_W2, 1 / Math.sqrt(SURROGATE_H1), rand);
  fillNormal(w, OFF_W3, SIZE_W3, 1 / Math.sqrt(SURROGATE_H2), rand);
  return w;
}

export function encodeSurrogateInput(
  save: SaveData,
  stage: number,
  difficulty: number,
  out: Float32Array = new Float32Array(SURROGATE_IN_DIM),
): Float32Array {
  out.fill(0);

  // 0..6: stage one-hot, 7: difficulty
  if (stage >= 0 && stage <= FINAL_TRIAL_STAGE) out[stage] = 1;
  out[7] = difficulty / 2;

  // 8..14: root one-hot
  const rIdx = ROOT_INDEX.get(save.spiritRoot);
  if (rIdx !== undefined) out[8 + rIdx] = 1;

  // 15..18: root stats
  const root = spiritRootInfo(save.spiritRoot);
  out[15] = root.rate;
  out[16] = root.damageBonus / 15;
  out[17] = root.baseSpeed / 175;
  out[18] = root.count / 5;

  // 19..21: path
  const pIdx = PATH_INDEX.get(save.path);
  if (pIdx !== undefined) out[19 + pIdx] = 1;

  // 22..23: realm
  const realm = realmInfo(save.cultivation, save.completed.includes(FINAL_TRIAL_STAGE));
  out[22] = realm.step / 24;
  out[23] = realm.index / 8;

  // 24..26: training
  out[24] = save.training.vitality / 20;
  out[25] = save.training.power / 20;
  out[26] = save.training.speed / 20;

  // 27..31: starter info
  const st = treasure(save.starter);
  const stForge = save.forge[save.starter] || 0;
  out[27] = stForge / 10;
  out[28] = forgeDamageBonus(stForge) / 2.0;
  out[29] = weaponRootBonus(save.spiritRoot, save.rootElements, st) / 0.15;
  out[30] = st.damage / 50;
  out[31] = clamp(1 / Math.max(0.25, st.cooldown) / 2, 0, 1.5);

  // 32..39: top-6 legal weapon forge bonuses sorted desc + highForgeCount + avgLegalForgeBonus
  const legalArtBonuses: { id: string; fl: number; fb: number }[] = [];
  for (const t of TREASURES) {
    if (!save.artifacts.includes(t.id) || !allowsSchool(save.path, t.school)) continue;
    const fl = save.forge[t.id] || 0;
    legalArtBonuses.push({ id: t.id, fl, fb: forgeDamageBonus(fl) });
  }
  legalArtBonuses.sort((a, b) => b.fb - a.fb);
  let highCount = 0;
  let sumFb = 0;
  for (let i = 0; i < legalArtBonuses.length; i++) {
    if (legalArtBonuses[i].fl >= 5) highCount++;
    sumFb += legalArtBonuses[i].fb;
  }
  for (let i = 0; i < 6 && i < legalArtBonuses.length; i++) {
    out[32 + i] = legalArtBonuses[i].fb / 2.0;
  }
  out[38] = clamp(highCount / 6, 0, 1);
  out[39] = legalArtBonuses.length > 0 ? sumFb / (legalArtBonuses.length * 2.0) : 0;

  // 40..44: sect features
  const member = save.mortal.member;
  const effM = effectiveMasteryLevel(save);
  out[40] = member ? 1 : 0;
  out[41] = effM / 10;
  out[42] = effM >= SECT_ART_UNLOCK_MASTERY ? 1 : 0;
  out[43] = member && evolutionPassives(st, save.path).includes(member.id) ? 1 : 0;
  out[44] =
    member &&
    legalArtBonuses
      .slice(0, 3)
      .some((x) => evolutionPassives(treasure(x.id), save.path).includes(member.id))
      ? 1
      : 0;

  // 45..51: medicine effects
  const me = medicineEffects(save.medicine, save.age);
  out[45] = clamp(me.damage - 1, -0.5, 1.5);
  out[46] = clamp(me.hp - 1, -0.5, 1.5);
  out[47] = clamp(me.regen - 1, -0.5, 1.5);
  out[48] = clamp(1 - me.cooldown, 0, 0.5);
  out[49] = clamp(me.area - 1, 0, 1);
  out[50] = clamp(1 - me.armor, -0.5, 0.5);
  out[51] = clamp(me.crit * 5, 0, 1);

  // 52..60: curios
  for (let i = 0; i < CURIO_IDS.length; i++) {
    out[52 + i] = ownsCurio(save, CURIO_IDS[i]) ? 1 : 0;
  }

  // 61..67: misc realm & collection context
  out[61] = legalArtBonuses.length / TREASURES.length;
  out[62] = clamp(
    (save.retreatBonus.vitality + save.retreatBonus.power + save.retreatBonus.speed) / 30,
    0,
    1,
  );
  const rb = realmBonuses(realm.step);
  out[63] = clamp(rb.damage / 5, 0, 1.5);
  out[64] = clamp(Math.log1p(realmHealthMultiplier(realm.step)) / 8, 0, 1.5);
  out[65] = clamp(Math.log1p(realmDamageMultiplier(realm.step)) / 5, 0, 1.5);
  out[66] = save.lifespanBonus > 0 ? 1 : 0;
  out[67] = save.completed.includes(stage) ? 1 : 0;

  for (let i = 0; i < SURROGATE_IN_DIM; i++) {
    if (!Number.isFinite(out[i])) out[i] = 0;
  }
  return out;
}

export interface SurrogateScratch {
  h1: Float64Array;
  h2: Float64Array;
  out: Float64Array;
  dOut: Float64Array;
  dH2: Float64Array;
  dH1: Float64Array;
}

export function createSurrogateScratch(): SurrogateScratch {
  return {
    h1: new Float64Array(SURROGATE_H1),
    h2: new Float64Array(SURROGATE_H2),
    out: new Float64Array(SURROGATE_OUT_DIM),
    dOut: new Float64Array(SURROGATE_OUT_DIM),
    dH2: new Float64Array(SURROGATE_H2),
    dH1: new Float64Array(SURROGATE_H1),
  };
}

export function forwardSurrogateSingle(
  weights: FloatArray,
  input: FloatArray,
  inOff: number,
  sc: SurrogateScratch,
): Float64Array {
  for (let o = 0; o < SURROGATE_H1; o++) {
    let s = weights[OFF_B1 + o];
    const wOff = OFF_W1 + o * SURROGATE_IN_DIM;
    for (let k = 0; k < SURROGATE_IN_DIM; k++) s += weights[wOff + k] * input[inOff + k];
    sc.h1[o] = Math.tanh(s);
  }
  for (let o = 0; o < SURROGATE_H2; o++) {
    let s = weights[OFF_B2 + o];
    const wOff = OFF_W2 + o * SURROGATE_H1;
    for (let k = 0; k < SURROGATE_H1; k++) s += weights[wOff + k] * sc.h1[k];
    sc.h2[o] = Math.tanh(s);
  }
  for (let o = 0; o < SURROGATE_OUT_DIM; o++) {
    let s = weights[OFF_B3 + o];
    const wOff = OFF_W3 + o * SURROGATE_H2;
    for (let k = 0; k < SURROGATE_H2; k++) s += weights[wOff + k] * sc.h2[k];
    sc.out[o] = s;
  }
  return sc.out;
}

export interface SurrogateSample {
  x: Float32Array;
  won: number; // 0 or 1
  logTimeWin: number;
  logTimeLoss: number;
  logIronPerMin: number;
  logKillsPerMin: number;
  logLevelPerMin: number;
}

function huber(err: number, delta = 1.0): { loss: number; grad: number } {
  const abs = Math.abs(err);
  if (abs <= delta) return { loss: 0.5 * err * err, grad: err };
  return { loss: delta * (abs - 0.5 * delta), grad: err > 0 ? delta : -delta };
}

export function surrogateMinibatchGrad(
  weights: FloatArray,
  gradOut: FloatArray,
  inputs: FloatArray,
  targets: FloatArray, // N * 6: [won, logTimeWin, logTimeLoss, logIronPerMin, logKillsPerMin, logLevelPerMin]
  indices: Int32Array,
  sc: SurrogateScratch,
): { loss: number; bce: number; reg: number; acc: number } {
  gradOut.fill(0);
  const N = indices.length;
  if (N === 0) return { loss: 0, bce: 0, reg: 0, acc: 0 };
  const invN = 1 / N;
  let totalBce = 0;
  let totalReg = 0;
  let correct = 0;

  for (let b = 0; b < N; b++) {
    const idx = indices[b];
    const xOff = idx * SURROGATE_IN_DIM;
    const tOff = idx * SURROGATE_OUT_DIM;
    const pred = forwardSurrogateSingle(weights, inputs, xOff, sc);

    const won = targets[tOff];
    const logit = pred[0];
    const p = 1 / (1 + Math.exp(-clamp(logit, -30, 30)));
    const bce = -(
      won * Math.log(Math.max(1e-12, p)) +
      (1 - won) * Math.log(Math.max(1e-12, 1 - p))
    );
    totalBce += bce;
    if ((p >= 0.5 ? 1 : 0) === won) correct++;
    sc.dOut[0] = (p - won) * invN;

    // Masked win/loss duration + continuous rate heads
    let reg = 0;
    if (won > 0.5) {
      const h = huber(pred[1] - targets[tOff + 1]);
      reg += h.loss;
      sc.dOut[1] = h.grad * invN;
      sc.dOut[2] = 0;
    } else {
      const h = huber(pred[2] - targets[tOff + 2]);
      reg += h.loss;
      sc.dOut[1] = 0;
      sc.dOut[2] = h.grad * invN;
    }
    for (let j = 3; j < SURROGATE_OUT_DIM; j++) {
      const h = huber(pred[j] - targets[tOff + j]);
      reg += h.loss;
      sc.dOut[j] = h.grad * invN;
    }
    totalReg += reg;

    // Backprop layer 3 -> h2
    sc.dH2.fill(0);
    for (let o = 0; o < SURROGATE_OUT_DIM; o++) {
      const g = sc.dOut[o];
      gradOut[OFF_B3 + o] += g;
      const wOff = OFF_W3 + o * SURROGATE_H2;
      for (let k = 0; k < SURROGATE_H2; k++) {
        gradOut[wOff + k] += g * sc.h2[k];
        sc.dH2[k] += g * weights[wOff + k];
      }
    }

    // Backprop layer 2 -> h1
    sc.dH1.fill(0);
    for (let o = 0; o < SURROGATE_H2; o++) {
      const z = sc.h2[o];
      const g = sc.dH2[o] * (1 - z * z);
      gradOut[OFF_B2 + o] += g;
      const wOff = OFF_W2 + o * SURROGATE_H1;
      for (let k = 0; k < SURROGATE_H1; k++) {
        gradOut[wOff + k] += g * sc.h1[k];
        sc.dH1[k] += g * weights[wOff + k];
      }
    }

    // Backprop layer 1 -> input
    for (let o = 0; o < SURROGATE_H1; o++) {
      const z = sc.h1[o];
      const g = sc.dH1[o] * (1 - z * z);
      gradOut[OFF_B1 + o] += g;
      const wOff = OFF_W1 + o * SURROGATE_IN_DIM;
      for (let k = 0; k < SURROGATE_IN_DIM; k++) {
        gradOut[wOff + k] += g * inputs[xOff + k];
      }
    }
  }

  return {
    loss: (totalBce + totalReg) * invN,
    bce: totalBce * invN,
    reg: totalReg * invN,
    acc: correct * invN,
  };
}

export interface SurrogateAdamState {
  m: Float64Array;
  v: Float64Array;
  step: number;
}

export function createSurrogateAdam(): SurrogateAdamState {
  return {
    m: new Float64Array(SURROGATE_PARAM_COUNT),
    v: new Float64Array(SURROGATE_PARAM_COUNT),
    step: 0,
  };
}

export function surrogateAdamStep(
  weights: Float32Array,
  grad: FloatArray,
  adam: SurrogateAdamState,
  lr = 1e-3,
  weightDecay = 1e-4,
): void {
  adam.step++;
  const b1 = 0.9;
  const b2 = 0.999;
  const bc1 = 1 - b1 ** adam.step;
  const bc2 = 1 - b2 ** adam.step;
  for (let i = 0; i < SURROGATE_PARAM_COUNT; i++) {
    const g = Number.isFinite(grad[i]) ? grad[i] : 0;
    adam.m[i] = b1 * adam.m[i] + (1 - b1) * g;
    adam.v[i] = b2 * adam.v[i] + (1 - b2) * g * g;
    const isBias =
      (i >= OFF_B1 && i < OFF_B1 + SIZE_B1) || (i >= OFF_B2 && i < OFF_B2 + SIZE_B2) || i >= OFF_B3;
    const wd = !isBias ? 1 - lr * weightDecay : 1;
    const mHat = adam.m[i] / bc1;
    const vHat = adam.v[i] / bc2;
    const next = weights[i] * wd - (lr * mHat) / (Math.sqrt(vHat) + 1e-8);
    if (Number.isFinite(next)) weights[i] = next;
  }
}

export function saveSurrogateCheckpoint(
  path: string,
  weights: Float32Array,
  meta: Record<string, unknown>,
): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(
    path,
    JSON.stringify({ paramCount: SURROGATE_PARAM_COUNT, meta, weights: Array.from(weights) }),
  );
}

export function loadSurrogateCheckpoint(path: string): {
  weights: Float32Array;
  meta: Record<string, unknown>;
} {
  const raw = JSON.parse(readFileSync(path, 'utf8')) as {
    paramCount: number;
    meta: Record<string, unknown>;
    weights: number[];
  };
  if (raw.paramCount !== SURROGATE_PARAM_COUNT || raw.weights.length !== SURROGATE_PARAM_COUNT) {
    throw new Error(`Invalid surrogate paramCount ${raw.weights.length}`);
  }
  return { weights: Float32Array.from(raw.weights), meta: raw.meta };
}

const defaultSurrScratch = createSurrogateScratch();
const defaultSurrIn = new Float32Array(SURROGATE_IN_DIM);

export function predictBattleOutcome(
  weights: FloatArray,
  save: SaveData,
  stage: number,
  difficulty: number,
  rng: () => number,
  sc: SurrogateScratch = defaultSurrScratch,
  inBuf: Float32Array = defaultSurrIn,
) {
  encodeSurrogateInput(save, stage, difficulty, inBuf);
  const pred = forwardSurrogateSingle(weights, inBuf, 0, sc);
  const pWin = 1 / (1 + Math.exp(-clamp(pred[0], -20, 20)));
  const victory = rng() < pWin;
  const maxStageSec = stage === FINAL_TRIAL_STAGE ? 1140 : STAGES[stage].minutes * 60 + 240;
  const rawLogT = victory ? pred[1] : pred[2];
  const time = clamp(Math.exp(clamp(rawLogT, 1, 7.5)), 15, maxStageSec);
  const mins = time / 60;
  const ironRate = Math.max(0, Math.exp(clamp(pred[3], -4, 6)) - 1);
  const killsRate = Math.max(10, Math.exp(clamp(pred[4], 1, 9)) - 1);
  const levelRate = Math.max(0.2, Math.exp(clamp(pred[5], -3, 5)) - 1);
  return {
    stage,
    difficulty,
    kills: Math.max(1, Math.round(killsRate * mins)),
    time,
    victory,
    iron: Math.max(0, Math.round(ironRate * mins)),
    level: Math.min(100, Math.max(1, Math.round(levelRate * mins))),
    spiritRoot: save.spiritRoot,
    path: save.path,
    startedImmortal: false,
    pWin,
  };
}
