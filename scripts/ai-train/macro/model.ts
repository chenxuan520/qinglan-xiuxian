import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import {
  ACT_FORGE_BASE,
  ACT_JOIN_SECT_BASE,
  ACT_MED_COMMON_BASE,
  ACT_SEEK_ART_BASE,
  ACT_SEEK_CURIO_BASE,
  ACT_STARTER_BASE,
  MACRO_CURIO_COUNT,
  MACRO_MED_COUNT,
  MACRO_NUM_ACTIONS,
  MACRO_SECT_COUNT,
  MACRO_WEAPON_COUNT,
  SCALAR_ACTION_INDICES,
} from './actions.ts';
import {
  MACRO_CURIO_DIM,
  MACRO_CURIO_OFF,
  MACRO_GLOBAL_DIM,
  MACRO_MED_DIM,
  MACRO_MED_OFF,
  MACRO_OBS_DIM,
  MACRO_SECT_DIM,
  MACRO_SECT_OFF,
  MACRO_WEAPON_DIM,
  MACRO_WEAPON_OFF,
} from './obs.ts';

export const MG1 = 128;
export const MG2 = 96;

export const MWH = 48;
export const MW_IN = MACRO_WEAPON_DIM + MG2; // 114
export const MW_POOL = 2 * MWH; // 96

export const MSH = 32;
export const MS_IN = MACRO_SECT_DIM + MG2; // 108
export const MS_POOL = 2 * MSH; // 64

export const MMH = 24;
export const MM_IN = MACRO_MED_DIM + MG2; // 104

export const MCH = 24;
export const MC_IN = MACRO_CURIO_DIM + MG2; // 104

export const MSC_IN = MG2 + MW_POOL + MS_POOL; // 256
export const MSC_H = 64;
export const MSC_OUT = SCALAR_ACTION_INDICES.length; // 22

export const CV_WH = 24;
export const CV_WPOOL = 2 * CV_WH; // 48
export const CV_SH = 16;
export const CV_SPOOL = 2 * CV_SH; // 32
export const CV_IN = MACRO_GLOBAL_DIM + CV_WPOOL + CV_SPOOL; // 164
export const CV_H1 = 96;
export const CV_H2 = 48;

// Actor offsets
let ptr = 0;
const alloc = (sz: number) => {
  const o = ptr;
  ptr += sz;
  return o;
};

const OFF_GW1 = alloc(MG1 * MACRO_GLOBAL_DIM);
const SIZE_GW1 = MG1 * MACRO_GLOBAL_DIM;
const OFF_GB1 = alloc(MG1);
const OFF_GW2 = alloc(MG2 * MG1);
const SIZE_GW2 = MG2 * MG1;
const OFF_GB2 = alloc(MG2);

const OFF_WW1 = alloc(MWH * MW_IN);
const SIZE_WW1 = MWH * MW_IN;
const OFF_WB1 = alloc(MWH);
const OFF_WOUT_W = alloc(3 * MWH);
const SIZE_WOUT_W = 3 * MWH;
const OFF_WOUT_B = alloc(3);

const OFF_SW1 = alloc(MSH * MS_IN);
const SIZE_SW1 = MSH * MS_IN;
const OFF_SB1 = alloc(MSH);
const OFF_SOUT_W = alloc(MSH);
const OFF_SOUT_B = alloc(1);

const OFF_MW1 = alloc(MMH * MM_IN);
const SIZE_MW1 = MMH * MM_IN;
const OFF_MB1 = alloc(MMH);
const OFF_MOUT_W = alloc(MMH);
const OFF_MOUT_B = alloc(1);

const OFF_CW1 = alloc(MCH * MC_IN);
const SIZE_CW1 = MCH * MC_IN;
const OFF_CB1 = alloc(MCH);
const OFF_COUT_W = alloc(MCH);
const OFF_COUT_B = alloc(1);

const OFF_SCW1 = alloc(MSC_H * MSC_IN);
const SIZE_SCW1 = MSC_H * MSC_IN;
const OFF_SCB1 = alloc(MSC_H);
const OFF_SCOUT_W = alloc(MSC_OUT * MSC_H);
const SIZE_SCOUT_W = MSC_OUT * MSC_H;
const OFF_SCOUT_B = alloc(MSC_OUT);

export const MACRO_ACTOR_PARAM_END = ptr;

// Critic offsets
const OFF_CV_WW = alloc(CV_WH * MACRO_WEAPON_DIM);
const SIZE_CV_WW = CV_WH * MACRO_WEAPON_DIM;
const OFF_CV_WB = alloc(CV_WH);
const OFF_CV_SW = alloc(CV_SH * MACRO_SECT_DIM);
const SIZE_CV_SW = CV_SH * MACRO_SECT_DIM;
const OFF_CV_SB = alloc(CV_SH);
const OFF_VW1 = alloc(CV_H1 * CV_IN);
const SIZE_VW1 = CV_H1 * CV_IN;
const OFF_VB1 = alloc(CV_H1);
const OFF_VW2 = alloc(CV_H2 * CV_H1);
const SIZE_VW2 = CV_H2 * CV_H1;
const OFF_VB2 = alloc(CV_H2);
const OFF_VW3 = alloc(CV_H2);
const OFF_VB3 = alloc(1);

export const MACRO_PARAM_COUNT = ptr;

export const MACRO_LAYER_SLICES = [
  { name: 'gW1', offset: OFF_GW1, size: SIZE_GW1, isBias: false },
  { name: 'gB1', offset: OFF_GB1, size: MG1, isBias: true },
  { name: 'gW2', offset: OFF_GW2, size: SIZE_GW2, isBias: false },
  { name: 'gB2', offset: OFF_GB2, size: MG2, isBias: true },
  { name: 'wW1', offset: OFF_WW1, size: SIZE_WW1, isBias: false },
  { name: 'wB1', offset: OFF_WB1, size: MWH, isBias: true },
  { name: 'wOutW', offset: OFF_WOUT_W, size: SIZE_WOUT_W, isBias: false },
  { name: 'wOutB', offset: OFF_WOUT_B, size: 3, isBias: true },
  { name: 'sW1', offset: OFF_SW1, size: SIZE_SW1, isBias: false },
  { name: 'sB1', offset: OFF_SB1, size: MSH, isBias: true },
  { name: 'sOutW', offset: OFF_SOUT_W, size: MSH, isBias: false },
  { name: 'sOutB', offset: OFF_SOUT_B, size: 1, isBias: true },
  { name: 'mW1', offset: OFF_MW1, size: SIZE_MW1, isBias: false },
  { name: 'mB1', offset: OFF_MB1, size: MMH, isBias: true },
  { name: 'mOutW', offset: OFF_MOUT_W, size: MMH, isBias: false },
  { name: 'mOutB', offset: OFF_MOUT_B, size: 1, isBias: true },
  { name: 'cW1', offset: OFF_CW1, size: SIZE_CW1, isBias: false },
  { name: 'cB1', offset: OFF_CB1, size: MCH, isBias: true },
  { name: 'cOutW', offset: OFF_COUT_W, size: MCH, isBias: false },
  { name: 'cOutB', offset: OFF_COUT_B, size: 1, isBias: true },
  { name: 'scW1', offset: OFF_SCW1, size: SIZE_SCW1, isBias: false },
  { name: 'scB1', offset: OFF_SCB1, size: MSC_H, isBias: true },
  { name: 'scOutW', offset: OFF_SCOUT_W, size: SIZE_SCOUT_W, isBias: false },
  { name: 'scOutB', offset: OFF_SCOUT_B, size: MSC_OUT, isBias: true },
  { name: 'vcWW', offset: OFF_CV_WW, size: SIZE_CV_WW, isBias: false },
  { name: 'vcWB', offset: OFF_CV_WB, size: CV_WH, isBias: true },
  { name: 'vcSW', offset: OFF_CV_SW, size: SIZE_CV_SW, isBias: false },
  { name: 'vcSB', offset: OFF_CV_SB, size: CV_SH, isBias: true },
  { name: 'vW1', offset: OFF_VW1, size: SIZE_VW1, isBias: false },
  { name: 'vB1', offset: OFF_VB1, size: CV_H1, isBias: true },
  { name: 'vW2', offset: OFF_VW2, size: SIZE_VW2, isBias: false },
  { name: 'vB2', offset: OFF_VB2, size: CV_H2, isBias: true },
  { name: 'vW3', offset: OFF_VW3, size: CV_H2, isBias: false },
  { name: 'vB3', offset: OFF_VB3, size: 1, isBias: true },
] as const;

const IS_WEIGHT_MASK = new Uint8Array(MACRO_PARAM_COUNT);
for (const sl of MACRO_LAYER_SLICES) {
  if (!sl.isBias) IS_WEIGHT_MASK.fill(1, sl.offset, sl.offset + sl.size);
}

type FloatArray = Float32Array | Float64Array;

function makeRng(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function fillNormal(arr: FloatArray, off: number, count: number, std: number, rand: () => number) {
  for (let i = 0; i < count; i += 2) {
    const u1 = Math.max(1e-12, rand());
    const u2 = rand();
    const r = Math.sqrt(-2 * Math.log(u1)) * std;
    const th = 2 * Math.PI * u2;
    arr[off + i] = r * Math.cos(th);
    if (i + 1 < count) arr[off + i + 1] = r * Math.sin(th);
  }
}

export function initMacroWeights(seed = 20261210): Float32Array {
  const w = new Float32Array(MACRO_PARAM_COUNT);
  const rand = makeRng(seed);
  fillNormal(w, OFF_GW1, SIZE_GW1, 1 / Math.sqrt(MACRO_GLOBAL_DIM), rand);
  fillNormal(w, OFF_GW2, SIZE_GW2, 1 / Math.sqrt(MG1), rand);
  fillNormal(w, OFF_WW1, SIZE_WW1, 1 / Math.sqrt(MW_IN), rand);
  fillNormal(w, OFF_WOUT_W, SIZE_WOUT_W, 0.05, rand);
  fillNormal(w, OFF_SW1, SIZE_SW1, 1 / Math.sqrt(MS_IN), rand);
  fillNormal(w, OFF_SOUT_W, MSH, 0.05, rand);
  fillNormal(w, OFF_MW1, SIZE_MW1, 1 / Math.sqrt(MM_IN), rand);
  fillNormal(w, OFF_MOUT_W, MMH, 0.05, rand);
  fillNormal(w, OFF_CW1, SIZE_CW1, 1 / Math.sqrt(MC_IN), rand);
  fillNormal(w, OFF_COUT_W, MCH, 0.05, rand);
  fillNormal(w, OFF_SCW1, SIZE_SCW1, 1 / Math.sqrt(MSC_IN), rand);
  fillNormal(w, OFF_SCOUT_W, SIZE_SCOUT_W, 0.05, rand);
  fillNormal(w, OFF_CV_WW, SIZE_CV_WW, 1 / Math.sqrt(MACRO_WEAPON_DIM), rand);
  fillNormal(w, OFF_CV_SW, SIZE_CV_SW, 1 / Math.sqrt(MACRO_SECT_DIM), rand);
  fillNormal(w, OFF_VW1, SIZE_VW1, 1 / Math.sqrt(CV_IN), rand);
  fillNormal(w, OFF_VW2, SIZE_VW2, 1 / Math.sqrt(CV_H1), rand);
  fillNormal(w, OFF_VW3, CV_H2, 1 / Math.sqrt(CV_H2), rand);
  return w;
}

export interface MacroScratch {
  gh1: Float64Array;
  gEmb: Float64Array;
  wh: Float64Array;
  wPool: Float64Array;
  wArg: Int32Array;
  sh: Float64Array;
  sPool: Float64Array;
  sArg: Int32Array;
  mh: Float64Array;
  ch: Float64Array;
  scIn: Float64Array;
  scH: Float64Array;
  logits: Float64Array;
  probs: Float64Array;
  logProbs: Float64Array;
  // Critic forward
  vcWh: Float64Array;
  vcWPool: Float64Array;
  vcWArg: Int32Array;
  vcSh: Float64Array;
  vcSPool: Float64Array;
  vcSArg: Int32Array;
  cvIn: Float64Array;
  vh1: Float64Array;
  vh2: Float64Array;
  // Backward buffers
  dLogits: Float64Array;
  dScH: Float64Array;
  dScIn: Float64Array;
  dWPool: Float64Array;
  dSPool: Float64Array;
  dWh: Float64Array;
  dSh: Float64Array;
  dMh: Float64Array;
  dCh: Float64Array;
  dGEmb: Float64Array;
  dGh1: Float64Array;
  dVh2: Float64Array;
  dVh1: Float64Array;
  dCvIn: Float64Array;
  dVcWPool: Float64Array;
  dVcSPool: Float64Array;
  dVcWh: Float64Array;
  dVcSh: Float64Array;
}

export function createMacroScratch(): MacroScratch {
  return {
    gh1: new Float64Array(MG1),
    gEmb: new Float64Array(MG2),
    wh: new Float64Array(MACRO_WEAPON_COUNT * MWH),
    wPool: new Float64Array(MW_POOL),
    wArg: new Int32Array(MWH),
    sh: new Float64Array(MACRO_SECT_COUNT * MSH),
    sPool: new Float64Array(MS_POOL),
    sArg: new Int32Array(MSH),
    mh: new Float64Array(MACRO_MED_COUNT * MMH),
    ch: new Float64Array(MACRO_CURIO_COUNT * MCH),
    scIn: new Float64Array(MSC_IN),
    scH: new Float64Array(MSC_H),
    logits: new Float64Array(MACRO_NUM_ACTIONS),
    probs: new Float64Array(MACRO_NUM_ACTIONS),
    logProbs: new Float64Array(MACRO_NUM_ACTIONS),
    vcWh: new Float64Array(MACRO_WEAPON_COUNT * CV_WH),
    vcWPool: new Float64Array(CV_WPOOL),
    vcWArg: new Int32Array(CV_WH),
    vcSh: new Float64Array(MACRO_SECT_COUNT * CV_SH),
    vcSPool: new Float64Array(CV_SPOOL),
    vcSArg: new Int32Array(CV_SH),
    cvIn: new Float64Array(CV_IN),
    vh1: new Float64Array(CV_H1),
    vh2: new Float64Array(CV_H2),
    dLogits: new Float64Array(MACRO_NUM_ACTIONS),
    dScH: new Float64Array(MSC_H),
    dScIn: new Float64Array(MSC_IN),
    dWPool: new Float64Array(MW_POOL),
    dSPool: new Float64Array(MS_POOL),
    dWh: new Float64Array(MACRO_WEAPON_COUNT * MWH),
    dSh: new Float64Array(MACRO_SECT_COUNT * MSH),
    dMh: new Float64Array(MACRO_MED_COUNT * MMH),
    dCh: new Float64Array(MACRO_CURIO_COUNT * MCH),
    dGEmb: new Float64Array(MG2),
    dGh1: new Float64Array(MG1),
    dVh2: new Float64Array(CV_H2),
    dVh1: new Float64Array(CV_H1),
    dCvIn: new Float64Array(CV_IN),
    dVcWPool: new Float64Array(CV_WPOOL),
    dVcSPool: new Float64Array(CV_SPOOL),
    dVcWh: new Float64Array(MACRO_WEAPON_COUNT * CV_WH),
    dVcSh: new Float64Array(MACRO_SECT_COUNT * CV_SH),
  };
}

const defaultMacroScratch = createMacroScratch();

export interface MacroForwardOut {
  logits: Float64Array;
  probs: Float64Array;
  logProbs: Float64Array;
  value: number;
  entropy: number;
  legalCount: number;
}

function poolEntities(
  src: Float64Array,
  count: number,
  hid: number,
  poolOut: Float64Array,
  argOut: Int32Array,
): void {
  const invC = 1 / count;
  for (let c = 0; c < hid; c++) {
    let sum = 0;
    let mx = -Infinity;
    let arg = 0;
    for (let i = 0; i < count; i++) {
      const v = src[i * hid + c];
      sum += v;
      if (v > mx) {
        mx = v;
        arg = i;
      }
    }
    poolOut[c] = sum * invC;
    poolOut[hid + c] = mx;
    argOut[c] = arg;
  }
}

export function forwardMacroSingle(
  weights: FloatArray,
  obsBatch: FloatArray,
  obsOff: number,
  maskBatch: Uint8Array,
  maskOff: number,
  sc: MacroScratch = defaultMacroScratch,
  skipValue = false,
): MacroForwardOut {
  // Actor Global trunk: 84 -> 128 -> 96
  for (let o = 0; o < MG1; o++) {
    let s = weights[OFF_GB1 + o];
    const wOff = OFF_GW1 + o * MACRO_GLOBAL_DIM;
    for (let k = 0; k < MACRO_GLOBAL_DIM; k++) s += weights[wOff + k] * obsBatch[obsOff + k];
    sc.gh1[o] = Math.tanh(s);
  }
  for (let o = 0; o < MG2; o++) {
    let s = weights[OFF_GB2 + o];
    const wOff = OFF_GW2 + o * MG1;
    for (let k = 0; k < MG1; k++) s += weights[wOff + k] * sc.gh1[k];
    sc.gEmb[o] = Math.tanh(s);
  }

  sc.logits.fill(-1e9);

  // Shared Weapon encoder + 3 heads + pool
  for (let i = 0; i < MACRO_WEAPON_COUNT; i++) {
    const fOff = obsOff + MACRO_WEAPON_OFF + i * MACRO_WEAPON_DIM;
    const hOff = i * MWH;
    for (let o = 0; o < MWH; o++) {
      let s = weights[OFF_WB1 + o];
      const wOff = OFF_WW1 + o * MW_IN;
      for (let k = 0; k < MACRO_WEAPON_DIM; k++) s += weights[wOff + k] * obsBatch[fOff + k];
      for (let k = 0; k < MG2; k++) s += weights[wOff + MACRO_WEAPON_DIM + k] * sc.gEmb[k];
      sc.wh[hOff + o] = Math.tanh(s);
    }
    const actBases = [ACT_FORGE_BASE, ACT_STARTER_BASE, ACT_SEEK_ART_BASE];
    for (let hd = 0; hd < 3; hd++) {
      let l = weights[OFF_WOUT_B + hd];
      const wOff = OFF_WOUT_W + hd * MWH;
      for (let k = 0; k < MWH; k++) l += weights[wOff + k] * sc.wh[hOff + k];
      sc.logits[actBases[hd] + i] = l;
    }
  }
  poolEntities(sc.wh, MACRO_WEAPON_COUNT, MWH, sc.wPool, sc.wArg);

  // Shared Sect encoder + head + pool
  for (let i = 0; i < MACRO_SECT_COUNT; i++) {
    const fOff = obsOff + MACRO_SECT_OFF + i * MACRO_SECT_DIM;
    const hOff = i * MSH;
    for (let o = 0; o < MSH; o++) {
      let s = weights[OFF_SB1 + o];
      const wOff = OFF_SW1 + o * MS_IN;
      for (let k = 0; k < MACRO_SECT_DIM; k++) s += weights[wOff + k] * obsBatch[fOff + k];
      for (let k = 0; k < MG2; k++) s += weights[wOff + MACRO_SECT_DIM + k] * sc.gEmb[k];
      sc.sh[hOff + o] = Math.tanh(s);
    }
    let l = weights[OFF_SOUT_B];
    for (let k = 0; k < MSH; k++) l += weights[OFF_SOUT_W + k] * sc.sh[hOff + k];
    sc.logits[ACT_JOIN_SECT_BASE + i] = l;
  }
  poolEntities(sc.sh, MACRO_SECT_COUNT, MSH, sc.sPool, sc.sArg);

  // Shared Med encoder + head
  for (let i = 0; i < MACRO_MED_COUNT; i++) {
    const fOff = obsOff + MACRO_MED_OFF + i * MACRO_MED_DIM;
    const hOff = i * MMH;
    for (let o = 0; o < MMH; o++) {
      let s = weights[OFF_MB1 + o];
      const wOff = OFF_MW1 + o * MM_IN;
      for (let k = 0; k < MACRO_MED_DIM; k++) s += weights[wOff + k] * obsBatch[fOff + k];
      for (let k = 0; k < MG2; k++) s += weights[wOff + MACRO_MED_DIM + k] * sc.gEmb[k];
      sc.mh[hOff + o] = Math.tanh(s);
    }
    let l = weights[OFF_MOUT_B];
    for (let k = 0; k < MMH; k++) l += weights[OFF_MOUT_W + k] * sc.mh[hOff + k];
    sc.logits[ACT_MED_COMMON_BASE + i] = l;
  }

  // Shared Curio encoder + head
  for (let i = 0; i < MACRO_CURIO_COUNT; i++) {
    const fOff = obsOff + MACRO_CURIO_OFF + i * MACRO_CURIO_DIM;
    const hOff = i * MCH;
    for (let o = 0; o < MCH; o++) {
      let s = weights[OFF_CB1 + o];
      const wOff = OFF_CW1 + o * MC_IN;
      for (let k = 0; k < MACRO_CURIO_DIM; k++) s += weights[wOff + k] * obsBatch[fOff + k];
      for (let k = 0; k < MG2; k++) s += weights[wOff + MACRO_CURIO_DIM + k] * sc.gEmb[k];
      sc.ch[hOff + o] = Math.tanh(s);
    }
    let l = weights[OFF_COUT_B];
    for (let k = 0; k < MCH; k++) l += weights[OFF_COUT_W + k] * sc.ch[hOff + k];
    sc.logits[ACT_SEEK_CURIO_BASE + i] = l;
  }

  // Scalar action head
  sc.scIn.set(sc.gEmb, 0);
  sc.scIn.set(sc.wPool, MG2);
  sc.scIn.set(sc.sPool, MG2 + MW_POOL);
  for (let o = 0; o < MSC_H; o++) {
    let s = weights[OFF_SCB1 + o];
    const wOff = OFF_SCW1 + o * MSC_IN;
    for (let k = 0; k < MSC_IN; k++) s += weights[wOff + k] * sc.scIn[k];
    sc.scH[o] = Math.tanh(s);
  }
  for (let j = 0; j < MSC_OUT; j++) {
    let l = weights[OFF_SCOUT_B + j];
    const wOff = OFF_SCOUT_W + j * MSC_H;
    for (let k = 0; k < MSC_H; k++) l += weights[wOff + k] * sc.scH[k];
    sc.logits[SCALAR_ACTION_INDICES[j]] = l;
  }

  // Masked softmax
  let maxLogit = -Infinity;
  let legalCount = 0;
  for (let a = 0; a < MACRO_NUM_ACTIONS; a++) {
    if (maskBatch[maskOff + a]) {
      legalCount++;
      if (sc.logits[a] > maxLogit) maxLogit = sc.logits[a];
    } else {
      sc.logits[a] = -1e9;
    }
  }

  let sumExp = 0;
  for (let a = 0; a < MACRO_NUM_ACTIONS; a++) {
    if (maskBatch[maskOff + a]) {
      const e = Math.exp(sc.logits[a] - maxLogit);
      sc.probs[a] = e;
      sumExp += e;
    } else {
      sc.probs[a] = 0;
    }
  }
  const invSum = sumExp > 0 ? 1 / sumExp : 1;
  const logNorm = maxLogit + Math.log(Math.max(1e-30, sumExp));
  let entropy = 0;
  for (let a = 0; a < MACRO_NUM_ACTIONS; a++) {
    if (maskBatch[maskOff + a]) {
      const p = sc.probs[a] * invSum;
      sc.probs[a] = p;
      const lp = sc.logits[a] - logNorm;
      sc.logProbs[a] = lp;
      entropy -= p * lp;
    } else {
      sc.probs[a] = 0;
      sc.logProbs[a] = -1e9;
    }
  }

  let value = 0;
  if (!skipValue) {
    for (let i = 0; i < MACRO_WEAPON_COUNT; i++) {
      const fOff = obsOff + MACRO_WEAPON_OFF + i * MACRO_WEAPON_DIM;
      const hOff = i * CV_WH;
      for (let o = 0; o < CV_WH; o++) {
        let s = weights[OFF_CV_WB + o];
        const wOff = OFF_CV_WW + o * MACRO_WEAPON_DIM;
        for (let k = 0; k < MACRO_WEAPON_DIM; k++) s += weights[wOff + k] * obsBatch[fOff + k];
        sc.vcWh[hOff + o] = Math.tanh(s);
      }
    }
    poolEntities(sc.vcWh, MACRO_WEAPON_COUNT, CV_WH, sc.vcWPool, sc.vcWArg);

    for (let i = 0; i < MACRO_SECT_COUNT; i++) {
      const fOff = obsOff + MACRO_SECT_OFF + i * MACRO_SECT_DIM;
      const hOff = i * CV_SH;
      for (let o = 0; o < CV_SH; o++) {
        let s = weights[OFF_CV_SB + o];
        const wOff = OFF_CV_SW + o * MACRO_SECT_DIM;
        for (let k = 0; k < MACRO_SECT_DIM; k++) s += weights[wOff + k] * obsBatch[fOff + k];
        sc.vcSh[hOff + o] = Math.tanh(s);
      }
    }
    poolEntities(sc.vcSh, MACRO_SECT_COUNT, CV_SH, sc.vcSPool, sc.vcSArg);

    for (let k = 0; k < MACRO_GLOBAL_DIM; k++) sc.cvIn[k] = obsBatch[obsOff + k];
    sc.cvIn.set(sc.vcWPool, MACRO_GLOBAL_DIM);
    sc.cvIn.set(sc.vcSPool, MACRO_GLOBAL_DIM + CV_WPOOL);

    for (let o = 0; o < CV_H1; o++) {
      let s = weights[OFF_VB1 + o];
      const wOff = OFF_VW1 + o * CV_IN;
      for (let k = 0; k < CV_IN; k++) s += weights[wOff + k] * sc.cvIn[k];
      sc.vh1[o] = Math.tanh(s);
    }
    for (let o = 0; o < CV_H2; o++) {
      let s = weights[OFF_VB2 + o];
      const wOff = OFF_VW2 + o * CV_H1;
      for (let k = 0; k < CV_H1; k++) s += weights[wOff + k] * sc.vh1[k];
      sc.vh2[o] = Math.tanh(s);
    }
    value = weights[OFF_VB3];
    for (let k = 0; k < CV_H2; k++) value += weights[OFF_VW3 + k] * sc.vh2[k];
  }

  return {
    logits: sc.logits,
    probs: sc.probs,
    logProbs: sc.logProbs,
    value,
    entropy,
    legalCount,
  };
}

export function sampleMaskedMacroAction(
  probs: FloatArray,
  maskBatch: Uint8Array,
  maskOff: number,
  rand: () => number,
): number {
  let u = rand();
  let lastLegal = 0;
  for (let a = 0; a < MACRO_NUM_ACTIONS; a++) {
    if (!maskBatch[maskOff + a]) continue;
    lastLegal = a;
    u -= probs[a];
    if (u <= 0) return a;
  }
  return lastLegal;
}

export function argmaxMaskedMacroAction(
  logits: FloatArray,
  maskBatch: Uint8Array,
  maskOff: number,
): number {
  let bestA = 0;
  let bestL = -Infinity;
  for (let a = 0; a < MACRO_NUM_ACTIONS; a++) {
    if (!maskBatch[maskOff + a]) continue;
    if (logits[a] > bestL) {
      bestL = logits[a];
      bestA = a;
    }
  }
  return bestA;
}

export function ppoMacroMinibatchGrad(
  weights: FloatArray,
  gradOut: FloatArray,
  obsBatch: FloatArray,
  maskBatch: Uint8Array,
  actBatch: Int32Array,
  oldLogpBatch: FloatArray,
  advBatch: FloatArray,
  retBatch: FloatArray,
  indices: Int32Array,
  advMean: number,
  advStd: number,
  clipEps: number,
  vfCoef: number,
  entCoef: number,
  sc: MacroScratch = defaultMacroScratch,
  logitL2 = 0,
): {
  totalLoss: number;
  pgLoss: number;
  vfLoss: number;
  entropy: number;
  approxKl: number;
  clipFrac: number;
} {
  gradOut.fill(0);
  const N = indices.length;
  if (N === 0) {
    return { totalLoss: 0, pgLoss: 0, vfLoss: 0, entropy: 0, approxKl: 0, clipFrac: 0 };
  }
  const invN = 1 / N;
  const invStd = 1 / Math.max(1e-8, advStd);

  let totalPg = 0;
  let totalVf = 0;
  let totalEnt = 0;
  let totalKl = 0;
  let totalClip = 0;
  let totalL2 = 0;

  for (let b = 0; b < N; b++) {
    const idx = indices[b];
    const obsOff = idx * MACRO_OBS_DIM;
    const maskOff = idx * MACRO_NUM_ACTIONS;
    const fw = forwardMacroSingle(weights, obsBatch, obsOff, maskBatch, maskOff, sc, false);

    const a = actBatch[idx];
    const adv = (advBatch[idx] - advMean) * invStd;
    const logRatio = fw.logProbs[a] - oldLogpBatch[idx];
    const clampedLogR = logRatio < -20 ? -20 : logRatio > 20 ? 20 : logRatio;
    const ratio = Math.exp(clampedLogR);
    const unclipped = ratio * adv;
    const clipRatio = ratio < 1 - clipEps ? 1 - clipEps : ratio > 1 + clipEps ? 1 + clipEps : ratio;
    const clipped = clipRatio * adv;
    const pgObj = unclipped < clipped ? unclipped : clipped;

    const useUnclipped =
      unclipped < clipped - 1e-12 ||
      (unclipped <= clipped + 1e-12 && logRatio >= -20 && logRatio <= 20);
    if (Math.abs(ratio - 1) > clipEps) totalClip++;
    totalPg -= pgObj;
    totalKl += oldLogpBatch[idx] - fw.logProbs[a];
    totalEnt += fw.entropy;

    const vErr = fw.value - retBatch[idx];
    totalVf += 0.5 * vErr * vErr;

    // Gradient wrt masked logits
    const pgScale = useUnclipped ? -adv * ratio * invN : 0;
    const entScale = -entCoef * invN;
    const l2Scale = logitL2 > 0 && fw.legalCount > 0 ? (logitL2 * invN) / fw.legalCount : 0;

    let l2Sum = 0;
    for (let k = 0; k < MACRO_NUM_ACTIONS; k++) {
      if (!maskBatch[maskOff + k]) {
        sc.dLogits[k] = 0;
        continue;
      }
      const p = fw.probs[k];
      const lp = fw.logProbs[k];
      const dLogP = k === a ? pgScale : 0;
      const dLogitPolicy = dLogP - p * pgScale + entScale * p * (-lp - fw.entropy);
      const l = fw.logits[k];
      if (l2Scale > 0) l2Sum += 0.5 * l * l;
      sc.dLogits[k] = dLogitPolicy + l2Scale * l;
    }
    if (logitL2 > 0 && fw.legalCount > 0) totalL2 += (0.5 * logitL2 * l2Sum * 2) / fw.legalCount;

    // Backprop Critic
    const dV = vfCoef * vErr * invN;
    gradOut[OFF_VB3] += dV;
    sc.dVh2.fill(0);
    for (let k = 0; k < CV_H2; k++) {
      gradOut[OFF_VW3 + k] += dV * sc.vh2[k];
      sc.dVh2[k] = dV * weights[OFF_VW3 + k];
    }
    sc.dVh1.fill(0);
    for (let o = 0; o < CV_H2; o++) {
      const z = sc.vh2[o];
      const g = sc.dVh2[o] * (1 - z * z);
      gradOut[OFF_VB2 + o] += g;
      const wOff = OFF_VW2 + o * CV_H1;
      for (let k = 0; k < CV_H1; k++) {
        gradOut[wOff + k] += g * sc.vh1[k];
        sc.dVh1[k] += g * weights[wOff + k];
      }
    }
    sc.dCvIn.fill(0);
    for (let o = 0; o < CV_H1; o++) {
      const z = sc.vh1[o];
      const g = sc.dVh1[o] * (1 - z * z);
      gradOut[OFF_VB1 + o] += g;
      const wOff = OFF_VW1 + o * CV_IN;
      for (let k = 0; k < CV_IN; k++) {
        gradOut[wOff + k] += g * sc.cvIn[k];
        sc.dCvIn[k] += g * weights[wOff + k];
      }
    }
    // Critic Weapon pool
    const vcWOffIn = MACRO_GLOBAL_DIM;
    const invW = 1 / MACRO_WEAPON_COUNT;
    for (let i = 0; i < MACRO_WEAPON_COUNT; i++) {
      const fOff = obsOff + MACRO_WEAPON_OFF + i * MACRO_WEAPON_DIM;
      const hOff = i * CV_WH;
      for (let o = 0; o < CV_WH; o++) {
        let dH = sc.dCvIn[vcWOffIn + o] * invW;
        if (sc.vcWArg[o] === i) dH += sc.dCvIn[vcWOffIn + CV_WH + o];
        const z = sc.vcWh[hOff + o];
        const g = dH * (1 - z * z);
        gradOut[OFF_CV_WB + o] += g;
        const wOff = OFF_CV_WW + o * MACRO_WEAPON_DIM;
        for (let k = 0; k < MACRO_WEAPON_DIM; k++) gradOut[wOff + k] += g * obsBatch[fOff + k];
      }
    }
    // Critic Sect pool
    const vcSOffIn = MACRO_GLOBAL_DIM + CV_WPOOL;
    const invS = 1 / MACRO_SECT_COUNT;
    for (let i = 0; i < MACRO_SECT_COUNT; i++) {
      const fOff = obsOff + MACRO_SECT_OFF + i * MACRO_SECT_DIM;
      const hOff = i * CV_SH;
      for (let o = 0; o < CV_SH; o++) {
        let dH = sc.dCvIn[vcSOffIn + o] * invS;
        if (sc.vcSArg[o] === i) dH += sc.dCvIn[vcSOffIn + CV_SH + o];
        const z = sc.vcSh[hOff + o];
        const g = dH * (1 - z * z);
        gradOut[OFF_CV_SB + o] += g;
        const wOff = OFF_CV_SW + o * MACRO_SECT_DIM;
        for (let k = 0; k < MACRO_SECT_DIM; k++) gradOut[wOff + k] += g * obsBatch[fOff + k];
      }
    }

    // Backprop Actor
    // 1. Scalar head
    sc.dScH.fill(0);
    for (let j = 0; j < MSC_OUT; j++) {
      const dl = sc.dLogits[SCALAR_ACTION_INDICES[j]];
      if (dl === 0) continue;
      gradOut[OFF_SCOUT_B + j] += dl;
      const wOff = OFF_SCOUT_W + j * MSC_H;
      for (let k = 0; k < MSC_H; k++) {
        gradOut[wOff + k] += dl * sc.scH[k];
        sc.dScH[k] += dl * weights[wOff + k];
      }
    }
    sc.dScIn.fill(0);
    for (let o = 0; o < MSC_H; o++) {
      const z = sc.scH[o];
      const g = sc.dScH[o] * (1 - z * z);
      gradOut[OFF_SCB1 + o] += g;
      const wOff = OFF_SCW1 + o * MSC_IN;
      for (let k = 0; k < MSC_IN; k++) {
        gradOut[wOff + k] += g * sc.scIn[k];
        sc.dScIn[k] += g * weights[wOff + k];
      }
    }

    sc.dGEmb.set(sc.dScIn.subarray(0, MG2), 0);
    sc.dWPool.set(sc.dScIn.subarray(MG2, MG2 + MW_POOL), 0);
    sc.dSPool.set(sc.dScIn.subarray(MG2 + MW_POOL, MSC_IN), 0);

    // 2. Shared Weapon head + pool
    const wActBases = [ACT_FORGE_BASE, ACT_STARTER_BASE, ACT_SEEK_ART_BASE];
    for (let i = 0; i < MACRO_WEAPON_COUNT; i++) {
      const fOff = obsOff + MACRO_WEAPON_OFF + i * MACRO_WEAPON_DIM;
      const hOff = i * MWH;
      const dH = sc.dWh;
      for (let o = 0; o < MWH; o++) {
        let g = sc.dWPool[o] * invW;
        if (sc.wArg[o] === i) g += sc.dWPool[MWH + o];
        dH[o] = g;
      }
      for (let hd = 0; hd < 3; hd++) {
        const dl = sc.dLogits[wActBases[hd] + i];
        if (dl === 0) continue;
        gradOut[OFF_WOUT_B + hd] += dl;
        const outWOff = OFF_WOUT_W + hd * MWH;
        for (let k = 0; k < MWH; k++) {
          gradOut[outWOff + k] += dl * sc.wh[hOff + k];
          dH[k] += dl * weights[outWOff + k];
        }
      }
      for (let o = 0; o < MWH; o++) {
        const z = sc.wh[hOff + o];
        const g = dH[o] * (1 - z * z);
        gradOut[OFF_WB1 + o] += g;
        const wOff = OFF_WW1 + o * MW_IN;
        for (let k = 0; k < MACRO_WEAPON_DIM; k++) gradOut[wOff + k] += g * obsBatch[fOff + k];
        for (let k = 0; k < MG2; k++) {
          gradOut[wOff + MACRO_WEAPON_DIM + k] += g * sc.gEmb[k];
          sc.dGEmb[k] += g * weights[wOff + MACRO_WEAPON_DIM + k];
        }
      }
    }

    // 3. Shared Sect head + pool
    for (let i = 0; i < MACRO_SECT_COUNT; i++) {
      const fOff = obsOff + MACRO_SECT_OFF + i * MACRO_SECT_DIM;
      const hOff = i * MSH;
      const dl = sc.dLogits[ACT_JOIN_SECT_BASE + i];
      if (dl !== 0) gradOut[OFF_SOUT_B] += dl;
      for (let o = 0; o < MSH; o++) {
        let dH = sc.dSPool[o] * invS;
        if (sc.sArg[o] === i) dH += sc.dSPool[MSH + o];
        if (dl !== 0) {
          gradOut[OFF_SOUT_W + o] += dl * sc.sh[hOff + o];
          dH += dl * weights[OFF_SOUT_W + o];
        }
        const z = sc.sh[hOff + o];
        const g = dH * (1 - z * z);
        gradOut[OFF_SB1 + o] += g;
        const wOff = OFF_SW1 + o * MS_IN;
        for (let k = 0; k < MACRO_SECT_DIM; k++) gradOut[wOff + k] += g * obsBatch[fOff + k];
        for (let k = 0; k < MG2; k++) {
          gradOut[wOff + MACRO_SECT_DIM + k] += g * sc.gEmb[k];
          sc.dGEmb[k] += g * weights[wOff + MACRO_SECT_DIM + k];
        }
      }
    }

    // 4. Shared Med head
    for (let i = 0; i < MACRO_MED_COUNT; i++) {
      const dl = sc.dLogits[ACT_MED_COMMON_BASE + i];
      if (dl === 0) continue;
      const fOff = obsOff + MACRO_MED_OFF + i * MACRO_MED_DIM;
      const hOff = i * MMH;
      gradOut[OFF_MOUT_B] += dl;
      for (let o = 0; o < MMH; o++) {
        gradOut[OFF_MOUT_W + o] += dl * sc.mh[hOff + o];
        const z = sc.mh[hOff + o];
        const g = dl * weights[OFF_MOUT_W + o] * (1 - z * z);
        gradOut[OFF_MB1 + o] += g;
        const wOff = OFF_MW1 + o * MM_IN;
        for (let k = 0; k < MACRO_MED_DIM; k++) gradOut[wOff + k] += g * obsBatch[fOff + k];
        for (let k = 0; k < MG2; k++) {
          gradOut[wOff + MACRO_MED_DIM + k] += g * sc.gEmb[k];
          sc.dGEmb[k] += g * weights[wOff + MACRO_MED_DIM + k];
        }
      }
    }

    // 5. Shared Curio head
    for (let i = 0; i < MACRO_CURIO_COUNT; i++) {
      const dl = sc.dLogits[ACT_SEEK_CURIO_BASE + i];
      if (dl === 0) continue;
      const fOff = obsOff + MACRO_CURIO_OFF + i * MACRO_CURIO_DIM;
      const hOff = i * MCH;
      gradOut[OFF_COUT_B] += dl;
      for (let o = 0; o < MCH; o++) {
        gradOut[OFF_COUT_W + o] += dl * sc.ch[hOff + o];
        const z = sc.ch[hOff + o];
        const g = dl * weights[OFF_COUT_W + o] * (1 - z * z);
        gradOut[OFF_CB1 + o] += g;
        const wOff = OFF_CW1 + o * MC_IN;
        for (let k = 0; k < MACRO_CURIO_DIM; k++) gradOut[wOff + k] += g * obsBatch[fOff + k];
        for (let k = 0; k < MG2; k++) {
          gradOut[wOff + MACRO_CURIO_DIM + k] += g * sc.gEmb[k];
          sc.dGEmb[k] += g * weights[wOff + MACRO_CURIO_DIM + k];
        }
      }
    }

    // 6. Actor Global trunk backward
    sc.dGh1.fill(0);
    for (let o = 0; o < MG2; o++) {
      const z = sc.gEmb[o];
      const g = sc.dGEmb[o] * (1 - z * z);
      gradOut[OFF_GB2 + o] += g;
      const wOff = OFF_GW2 + o * MG1;
      for (let k = 0; k < MG1; k++) {
        gradOut[wOff + k] += g * sc.gh1[k];
        sc.dGh1[k] += g * weights[wOff + k];
      }
    }
    for (let o = 0; o < MG1; o++) {
      const z = sc.gh1[o];
      const g = sc.dGh1[o] * (1 - z * z);
      gradOut[OFF_GB1 + o] += g;
      const wOff = OFF_GW1 + o * MACRO_GLOBAL_DIM;
      for (let k = 0; k < MACRO_GLOBAL_DIM; k++) gradOut[wOff + k] += g * obsBatch[obsOff + k];
    }
  }

  return {
    totalLoss: (totalPg + vfCoef * totalVf - entCoef * totalEnt + totalL2) * invN,
    pgLoss: totalPg * invN,
    vfLoss: totalVf * invN,
    entropy: totalEnt * invN,
    approxKl: totalKl * invN,
    clipFrac: totalClip * invN,
  };
}

export interface MacroAdamState {
  m: Float64Array;
  v: Float64Array;
  step: number;
}

export function createMacroAdam(): MacroAdamState {
  return {
    m: new Float64Array(MACRO_PARAM_COUNT),
    v: new Float64Array(MACRO_PARAM_COUNT),
    step: 0,
  };
}

export function macroAdamStep(
  weights: Float32Array,
  grad: FloatArray,
  adam: MacroAdamState,
  actorLr: number,
  criticLr = actorLr,
  actorMaxNorm = 0.5,
  criticMaxNorm = 1.5,
  weightDecay = 0,
): { gradNorm: number; actorGradNorm: number; criticGradNorm: number } {
  let actorNormSq = 0;
  for (let i = 0; i < MACRO_ACTOR_PARAM_END; i++) {
    const g = grad[i];
    if (Number.isFinite(g)) actorNormSq += g * g;
  }
  let criticNormSq = 0;
  for (let i = MACRO_ACTOR_PARAM_END; i < MACRO_PARAM_COUNT; i++) {
    const g = grad[i];
    if (Number.isFinite(g)) criticNormSq += g * g;
  }
  const actorGradNorm = Math.sqrt(actorNormSq);
  const criticGradNorm = Math.sqrt(criticNormSq);
  const gradNorm = Math.sqrt(actorNormSq + criticNormSq);
  const actorScale = actorGradNorm > actorMaxNorm ? actorMaxNorm / actorGradNorm : 1;
  const criticScale = criticGradNorm > criticMaxNorm ? criticMaxNorm / criticGradNorm : 1;

  adam.step++;
  const b1 = 0.9;
  const b2 = 0.999;
  const eps = 1e-8;
  const bc1 = 1 - b1 ** adam.step;
  const bc2 = 1 - b2 ** adam.step;

  for (let i = 0; i < MACRO_PARAM_COUNT; i++) {
    const isActor = i < MACRO_ACTOR_PARAM_END;
    const scale = isActor ? actorScale : criticScale;
    const lr = isActor ? actorLr : criticLr;
    const g = Number.isFinite(grad[i]) ? grad[i] * scale : 0;
    const m = b1 * adam.m[i] + (1 - b1) * g;
    const v = b2 * adam.v[i] + (1 - b2) * g * g;
    adam.m[i] = m;
    adam.v[i] = v;
    const mHat = m / bc1;
    const vHat = v / bc2;
    const wdFactor = weightDecay > 0 && IS_WEIGHT_MASK[i] ? 1 - lr * weightDecay : 1;
    const next = weights[i] * wdFactor - (lr * mHat) / (Math.sqrt(vHat) + eps);
    if (Number.isFinite(next)) weights[i] = next;
  }

  return { gradNorm, actorGradNorm, criticGradNorm };
}

export interface MacroCheckpointMeta {
  iter: number;
  mode: 'surrogate' | 'real';
  totalCareers: number;
  totalSteps: number;
  score?: number;
  eval?: unknown;
  savedAt: string;
}

export function saveMacroCheckpoint(
  path: string,
  weights: Float32Array,
  meta: MacroCheckpointMeta,
): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(
    path,
    JSON.stringify({ paramCount: MACRO_PARAM_COUNT, meta, weights: Array.from(weights) }),
  );
}

export const PHASE3A_PARAM_COUNT = 76629;

export function upgradePhase3ATo3BWeights(oldW: Float32Array): Float32Array {
  if (oldW.length !== PHASE3A_PARAM_COUNT) {
    throw new Error(`Expected ${PHASE3A_PARAM_COUNT} Phase 3A params, got ${oldW.length}`);
  }
  const oldG = 84;
  const oldScOut = 22;
  const oldCvIn = oldG + CV_WPOOL + CV_SPOOL; // 164
  let op = 0;
  const take = (sz: number) => {
    const o = op;
    op += sz;
    return o;
  };

  const oldGW1 = take(MG1 * oldG);
  const oldGB1 = take(MG1);
  const oldGW2 = take(MG2 * MG1);
  const oldGB2 = take(MG2);
  const oldWW1 = take(SIZE_WW1);
  const oldWB1 = take(MWH);
  const oldWOutW = take(SIZE_WOUT_W);
  const oldWOutB = take(3);
  const oldSW1 = take(SIZE_SW1);
  const oldSB1 = take(MSH);
  const oldSOutW = take(MSH);
  const oldSOutB = take(1);
  const oldMW1 = take(SIZE_MW1);
  const oldMB1 = take(MMH);
  const oldMOutW = take(MMH);
  const oldMOutB = take(1);
  const oldCW1 = take(SIZE_CW1);
  const oldCB1 = take(MCH);
  const oldCOutW = take(MCH);
  const oldCOutB = take(1);
  const oldScW1 = take(SIZE_SCW1);
  const oldScB1 = take(MSC_H);
  const oldScOutW = take(oldScOut * MSC_H);
  const oldScOutB = take(oldScOut);
  const oldCvWW = take(SIZE_CV_WW);
  const oldCvWB = take(CV_WH);
  const oldCvSW = take(SIZE_CV_SW);
  const oldCvSB = take(CV_SH);
  const oldVW1 = take(CV_H1 * oldCvIn);
  const oldVB1 = take(CV_H1);
  const oldVW2 = take(SIZE_VW2);
  const oldVB2 = take(CV_H2);
  const oldVW3 = take(CV_H2);
  const oldVB3 = take(1);
  if (op !== PHASE3A_PARAM_COUNT) {
    throw new Error(`Phase 3A offset mismatch: ${op} !== ${PHASE3A_PARAM_COUNT}`);
  }

  const next = new Float32Array(MACRO_PARAM_COUNT);
  for (let r = 0; r < MG1; r++) {
    next.set(
      oldW.subarray(oldGW1 + r * oldG, oldGW1 + (r + 1) * oldG),
      OFF_GW1 + r * MACRO_GLOBAL_DIM,
    );
  }
  const copyRange = (oldOff: number, newOff: number, len: number) =>
    next.set(oldW.subarray(oldOff, oldOff + len), newOff);

  copyRange(oldGB1, OFF_GB1, MG1);
  copyRange(oldGW2, OFF_GW2, SIZE_GW2);
  copyRange(oldGB2, OFF_GB2, MG2);
  copyRange(oldWW1, OFF_WW1, SIZE_WW1);
  copyRange(oldWB1, OFF_WB1, MWH);
  copyRange(oldWOutW, OFF_WOUT_W, SIZE_WOUT_W);
  copyRange(oldWOutB, OFF_WOUT_B, 3);
  copyRange(oldSW1, OFF_SW1, SIZE_SW1);
  copyRange(oldSB1, OFF_SB1, MSH);
  copyRange(oldSOutW, OFF_SOUT_W, MSH);
  copyRange(oldSOutB, OFF_SOUT_B, 1);
  copyRange(oldMW1, OFF_MW1, SIZE_MW1);
  copyRange(oldMB1, OFF_MB1, MMH);
  copyRange(oldMOutW, OFF_MOUT_W, MMH);
  copyRange(oldMOutB, OFF_MOUT_B, 1);
  copyRange(oldCW1, OFF_CW1, SIZE_CW1);
  copyRange(oldCB1, OFF_CB1, MCH);
  copyRange(oldCOutW, OFF_COUT_W, MCH);
  copyRange(oldCOutB, OFF_COUT_B, 1);
  copyRange(oldScW1, OFF_SCW1, SIZE_SCW1);
  copyRange(oldScB1, OFF_SCB1, MSC_H);
  copyRange(oldScOutW, OFF_SCOUT_W, oldScOut * MSC_H);
  copyRange(oldScOutB, OFF_SCOUT_B, oldScOut);
  copyRange(oldCvWW, OFF_CV_WW, SIZE_CV_WW);
  copyRange(oldCvWB, OFF_CV_WB, CV_WH);
  copyRange(oldCvSW, OFF_CV_SW, SIZE_CV_SW);
  copyRange(oldCvSB, OFF_CV_SB, CV_SH);

  const poolDim = CV_WPOOL + CV_SPOOL; // 80
  for (let r = 0; r < CV_H1; r++) {
    const srcRow = oldVW1 + r * oldCvIn;
    const dstRow = OFF_VW1 + r * CV_IN;
    next.set(oldW.subarray(srcRow, srcRow + oldG), dstRow);
    next.set(oldW.subarray(srcRow + oldG, srcRow + oldG + poolDim), dstRow + MACRO_GLOBAL_DIM);
  }
  copyRange(oldVB1, OFF_VB1, CV_H1);
  copyRange(oldVW2, OFF_VW2, SIZE_VW2);
  copyRange(oldVB2, OFF_VB2, CV_H2);
  copyRange(oldVW3, OFF_VW3, CV_H2);
  copyRange(oldVB3, OFF_VB3, 1);
  return next;
}

export function loadMacroCheckpoint(path: string): {
  weights: Float32Array;
  meta: MacroCheckpointMeta;
} {
  const raw = JSON.parse(readFileSync(path, 'utf8')) as {
    paramCount: number;
    meta: MacroCheckpointMeta;
    weights: number[];
  };
  if (raw.weights.length === PHASE3A_PARAM_COUNT && MACRO_PARAM_COUNT !== PHASE3A_PARAM_COUNT) {
    console.log(
      `[loadMacroCheckpoint] Upgraded Phase 3A (${PHASE3A_PARAM_COUNT}) -> Phase 3B (${MACRO_PARAM_COUNT}) weights.`,
    );
    return {
      weights: upgradePhase3ATo3BWeights(Float32Array.from(raw.weights)),
      meta: raw.meta,
    };
  }
  if (raw.paramCount !== MACRO_PARAM_COUNT || raw.weights.length !== MACRO_PARAM_COUNT) {
    throw new Error(
      `Macro checkpoint paramCount mismatch: got ${raw.weights.length}, expected ${MACRO_PARAM_COUNT}`,
    );
  }
  return { weights: Float32Array.from(raw.weights), meta: raw.meta };
}
