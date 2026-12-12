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
} from './macro-actions.ts';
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
} from './macro-observation.ts';

const MG1 = 128;
const MG2 = 96;

const MWH = 48;
const MW_IN = MACRO_WEAPON_DIM + MG2; // 114
const MW_POOL = 2 * MWH; // 96

const MSH = 32;
const MS_IN = MACRO_SECT_DIM + MG2; // 108
const MS_POOL = 2 * MSH; // 64

const MMH = 24;
const MM_IN = MACRO_MED_DIM + MG2; // 104

const MCH = 24;
const MC_IN = MACRO_CURIO_DIM + MG2; // 104

const MSC_IN = MG2 + MW_POOL + MS_POOL; // 256
const MSC_H = 64;
const MSC_OUT = SCALAR_ACTION_INDICES.length; // 39

let ptr = 0;
const alloc = (sz: number) => {
  const o = ptr;
  ptr += sz;
  return o;
};

const OFF_GW1 = alloc(MG1 * MACRO_GLOBAL_DIM);
const OFF_GB1 = alloc(MG1);
const OFF_GW2 = alloc(MG2 * MG1);
const OFF_GB2 = alloc(MG2);

const OFF_WW1 = alloc(MWH * MW_IN);
const OFF_WB1 = alloc(MWH);
const OFF_WOUT_W = alloc(3 * MWH);
const OFF_WOUT_B = alloc(3);

const OFF_SW1 = alloc(MSH * MS_IN);
const OFF_SB1 = alloc(MSH);
const OFF_SOUT_W = alloc(MSH);
const OFF_SOUT_B = alloc(1);

const OFF_MW1 = alloc(MMH * MM_IN);
const OFF_MB1 = alloc(MMH);
const OFF_MOUT_W = alloc(MMH);
const OFF_MOUT_B = alloc(1);

const OFF_CW1 = alloc(MCH * MC_IN);
const OFF_CB1 = alloc(MCH);
const OFF_COUT_W = alloc(MCH);
const OFF_COUT_B = alloc(1);

const OFF_SCW1 = alloc(MSC_H * MSC_IN);
const OFF_SCB1 = alloc(MSC_H);
const OFF_SCOUT_W = alloc(MSC_OUT * MSC_H);
const OFF_SCOUT_B = alloc(MSC_OUT);

export const MACRO_ACTOR_COUNT = ptr; // 61645

function poolEntities(src: Float64Array, count: number, hid: number, poolOut: Float64Array): void {
  const invC = 1 / count;
  for (let c = 0; c < hid; c++) {
    let sum = 0;
    let mx = -Infinity;
    for (let i = 0; i < count; i++) {
      const v = src[i * hid + c];
      sum += v;
      if (v > mx) mx = v;
    }
    poolOut[c] = sum * invC;
    poolOut[hid + c] = mx;
  }
}

/** 只读宏观 Actor，对非法动作输出 -1e9 掩码，暂存区仅分配一次。 */
export function createMacroActor(weights: Readonly<Float32Array>) {
  if (weights.length !== MACRO_ACTOR_COUNT || !weights.every(Number.isFinite)) {
    throw new Error('宏观策略权重无效');
  }
  const gh1 = new Float64Array(MG1);
  const gEmb = new Float64Array(MG2);
  const wh = new Float64Array(MACRO_WEAPON_COUNT * MWH);
  const wPool = new Float64Array(MW_POOL);
  const sh = new Float64Array(MACRO_SECT_COUNT * MSH);
  const sPool = new Float64Array(MS_POOL);
  const mh = new Float64Array(MACRO_MED_COUNT * MMH);
  const ch = new Float64Array(MACRO_CURIO_COUNT * MCH);
  const scIn = new Float64Array(MSC_IN);
  const scH = new Float64Array(MSC_H);
  const logits = new Float64Array(MACRO_NUM_ACTIONS);

  return (obs: Float32Array, legalMask: Uint8Array): Float64Array => {
    if (
      obs.length !== MACRO_OBS_DIM ||
      legalMask.length !== MACRO_NUM_ACTIONS ||
      !obs.every(Number.isFinite)
    ) {
      throw new Error('宏观策略观测或掩码无效');
    }

    // Actor Global trunk: 124 -> 128 -> 96
    for (let o = 0; o < MG1; o++) {
      let s = weights[OFF_GB1 + o];
      const wOff = OFF_GW1 + o * MACRO_GLOBAL_DIM;
      for (let k = 0; k < MACRO_GLOBAL_DIM; k++) s += weights[wOff + k] * obs[k];
      gh1[o] = Math.tanh(s);
    }
    for (let o = 0; o < MG2; o++) {
      let s = weights[OFF_GB2 + o];
      const wOff = OFF_GW2 + o * MG1;
      for (let k = 0; k < MG1; k++) s += weights[wOff + k] * gh1[k];
      gEmb[o] = Math.tanh(s);
    }

    logits.fill(-1e9);

    // Shared Weapon encoder + 3 heads + pool
    for (let i = 0; i < MACRO_WEAPON_COUNT; i++) {
      const fOff = MACRO_WEAPON_OFF + i * MACRO_WEAPON_DIM;
      const hOff = i * MWH;
      for (let o = 0; o < MWH; o++) {
        let s = weights[OFF_WB1 + o];
        const wOff = OFF_WW1 + o * MW_IN;
        for (let k = 0; k < MACRO_WEAPON_DIM; k++) s += weights[wOff + k] * obs[fOff + k];
        for (let k = 0; k < MG2; k++) s += weights[wOff + MACRO_WEAPON_DIM + k] * gEmb[k];
        wh[hOff + o] = Math.tanh(s);
      }
      const actBases = [ACT_FORGE_BASE, ACT_STARTER_BASE, ACT_SEEK_ART_BASE];
      for (let hd = 0; hd < 3; hd++) {
        let l = weights[OFF_WOUT_B + hd];
        const wOff = OFF_WOUT_W + hd * MWH;
        for (let k = 0; k < MWH; k++) l += weights[wOff + k] * wh[hOff + k];
        logits[actBases[hd] + i] = l;
      }
    }
    poolEntities(wh, MACRO_WEAPON_COUNT, MWH, wPool);

    // Shared Sect encoder + head + pool
    for (let i = 0; i < MACRO_SECT_COUNT; i++) {
      const fOff = MACRO_SECT_OFF + i * MACRO_SECT_DIM;
      const hOff = i * MSH;
      for (let o = 0; o < MSH; o++) {
        let s = weights[OFF_SB1 + o];
        const wOff = OFF_SW1 + o * MS_IN;
        for (let k = 0; k < MACRO_SECT_DIM; k++) s += weights[wOff + k] * obs[fOff + k];
        for (let k = 0; k < MG2; k++) s += weights[wOff + MACRO_SECT_DIM + k] * gEmb[k];
        sh[hOff + o] = Math.tanh(s);
      }
      let l = weights[OFF_SOUT_B];
      for (let k = 0; k < MSH; k++) l += weights[OFF_SOUT_W + k] * sh[hOff + k];
      logits[ACT_JOIN_SECT_BASE + i] = l;
    }
    poolEntities(sh, MACRO_SECT_COUNT, MSH, sPool);

    // Shared Med encoder + head
    for (let i = 0; i < MACRO_MED_COUNT; i++) {
      const fOff = MACRO_MED_OFF + i * MACRO_MED_DIM;
      const hOff = i * MMH;
      for (let o = 0; o < MMH; o++) {
        let s = weights[OFF_MB1 + o];
        const wOff = OFF_MW1 + o * MM_IN;
        for (let k = 0; k < MACRO_MED_DIM; k++) s += weights[wOff + k] * obs[fOff + k];
        for (let k = 0; k < MG2; k++) s += weights[wOff + MACRO_MED_DIM + k] * gEmb[k];
        mh[hOff + o] = Math.tanh(s);
      }
      let l = weights[OFF_MOUT_B];
      for (let k = 0; k < MMH; k++) l += weights[OFF_MOUT_W + k] * mh[hOff + k];
      logits[ACT_MED_COMMON_BASE + i] = l;
    }

    // Shared Curio encoder + head
    for (let i = 0; i < MACRO_CURIO_COUNT; i++) {
      const fOff = MACRO_CURIO_OFF + i * MACRO_CURIO_DIM;
      const hOff = i * MCH;
      for (let o = 0; o < MCH; o++) {
        let s = weights[OFF_CB1 + o];
        const wOff = OFF_CW1 + o * MC_IN;
        for (let k = 0; k < MACRO_CURIO_DIM; k++) s += weights[wOff + k] * obs[fOff + k];
        for (let k = 0; k < MG2; k++) s += weights[wOff + MACRO_CURIO_DIM + k] * gEmb[k];
        ch[hOff + o] = Math.tanh(s);
      }
      let l = weights[OFF_COUT_B];
      for (let k = 0; k < MCH; k++) l += weights[OFF_COUT_W + k] * ch[hOff + k];
      logits[ACT_SEEK_CURIO_BASE + i] = l;
    }

    // Scalar action head
    scIn.set(gEmb, 0);
    scIn.set(wPool, MG2);
    scIn.set(sPool, MG2 + MW_POOL);
    for (let o = 0; o < MSC_H; o++) {
      let s = weights[OFF_SCB1 + o];
      const wOff = OFF_SCW1 + o * MSC_IN;
      for (let k = 0; k < MSC_IN; k++) s += weights[wOff + k] * scIn[k];
      scH[o] = Math.tanh(s);
    }
    for (let j = 0; j < MSC_OUT; j++) {
      let l = weights[OFF_SCOUT_B + j];
      const wOff = OFF_SCOUT_W + j * MSC_H;
      for (let k = 0; k < MSC_H; k++) l += weights[wOff + k] * scH[k];
      logits[SCALAR_ACTION_INDICES[j]] = l;
    }

    for (let a = 0; a < MACRO_NUM_ACTIONS; a++) {
      if (!legalMask[a]) logits[a] = -1e9;
    }
    return logits;
  };
}
