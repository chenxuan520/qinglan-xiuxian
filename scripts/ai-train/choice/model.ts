import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { CARD_DIM, CHOICE_OBS_DIM, GLOBAL_DIM, MAX_CARDS, NUM_ACTIONS } from './obs.ts';

export const IN_CARD = CARD_DIM + GLOBAL_DIM; // 274

// Actor trunk (permutation-equivariant card encoder + set pool + reroll head)
export const H1 = 96;
export const H2 = 64;
export const H2_POOL = 2 * H2; // 128
export const CTX = 32;
export const H3_IN = H2 + CTX; // 96
export const H3 = 48;
export const RHID = 48;
export const RIN = GLOBAL_DIM + H2_POOL; // 302

// Critic trunk (permutation-invariant state value)
export const V1 = 48;
export const V1_POOL = 2 * V1; // 96
export const VIN = GLOBAL_DIM + V1_POOL; // 270
export const VHID = 48;

// Actor parameter offsets
const OFF_AW1 = 0;
const SIZE_AW1 = H1 * IN_CARD; // 26304
const OFF_AB1 = OFF_AW1 + SIZE_AW1;
const SIZE_AB1 = H1; // 96

const OFF_AW2 = OFF_AB1 + SIZE_AB1;
const SIZE_AW2 = H2 * H1; // 6144
const OFF_AB2 = OFF_AW2 + SIZE_AW2;
const SIZE_AB2 = H2; // 64

const OFF_AW_CTX = OFF_AB2 + SIZE_AB2;
const SIZE_AW_CTX = CTX * H2_POOL; // 4096
const OFF_AB_CTX = OFF_AW_CTX + SIZE_AW_CTX;
const SIZE_AB_CTX = CTX; // 32

const OFF_AW3 = OFF_AB_CTX + SIZE_AB_CTX;
const SIZE_AW3 = H3 * H3_IN; // 4608
const OFF_AB3 = OFF_AW3 + SIZE_AW3;
const SIZE_AB3 = H3; // 48

const OFF_W_PI = OFF_AB3 + SIZE_AB3;
const SIZE_W_PI = H3; // 48
const OFF_B_PI = OFF_W_PI + SIZE_W_PI; // 1

const OFF_AWR1 = OFF_B_PI + 1;
const SIZE_AWR1 = RHID * RIN; // 14496
const OFF_ABR1 = OFF_AWR1 + SIZE_AWR1;
const SIZE_ABR1 = RHID; // 48

const OFF_W_R2 = OFF_ABR1 + SIZE_ABR1;
const SIZE_W_R2 = RHID; // 48
const OFF_B_R2 = OFF_W_R2 + SIZE_W_R2; // 1

export const ACTOR_PARAM_END = OFF_B_R2 + 1; // 56034

// Critic parameter offsets
const OFF_CW1 = ACTOR_PARAM_END;
const SIZE_CW1 = V1 * IN_CARD; // 13152
const OFF_CB1 = OFF_CW1 + SIZE_CW1;
const SIZE_CB1 = V1; // 48

const OFF_CWV1 = OFF_CB1 + SIZE_CB1;
const SIZE_CWV1 = VHID * VIN; // 12960
const OFF_CBV1 = OFF_CWV1 + SIZE_CWV1;
const SIZE_CBV1 = VHID; // 48

const OFF_CWV2 = OFF_CBV1 + SIZE_CBV1;
const SIZE_CWV2 = VHID; // 48
const OFF_CBV2 = OFF_CWV2 + SIZE_CWV2; // 1

export const CHOICE_PARAM_COUNT = OFF_CBV2 + 1; // 82291

export const CHOICE_LAYER_SLICES = [
  { name: 'aW1', offset: OFF_AW1, size: SIZE_AW1 },
  { name: 'aB1', offset: OFF_AB1, size: SIZE_AB1 },
  { name: 'aW2', offset: OFF_AW2, size: SIZE_AW2 },
  { name: 'aB2', offset: OFF_AB2, size: SIZE_AB2 },
  { name: 'aWCtx', offset: OFF_AW_CTX, size: SIZE_AW_CTX },
  { name: 'aBCtx', offset: OFF_AB_CTX, size: SIZE_AB_CTX },
  { name: 'aW3', offset: OFF_AW3, size: SIZE_AW3 },
  { name: 'aB3', offset: OFF_AB3, size: SIZE_AB3 },
  { name: 'wPi', offset: OFF_W_PI, size: SIZE_W_PI },
  { name: 'bPi', offset: OFF_B_PI, size: 1 },
  { name: 'aWR1', offset: OFF_AWR1, size: SIZE_AWR1 },
  { name: 'aBR1', offset: OFF_ABR1, size: SIZE_ABR1 },
  { name: 'wR2', offset: OFF_W_R2, size: SIZE_W_R2 },
  { name: 'bR2', offset: OFF_B_R2, size: 1 },
  { name: 'cW1', offset: OFF_CW1, size: SIZE_CW1 },
  { name: 'cB1', offset: OFF_CB1, size: SIZE_CB1 },
  { name: 'cWV1', offset: OFF_CWV1, size: SIZE_CWV1 },
  { name: 'cBV1', offset: OFF_CBV1, size: SIZE_CBV1 },
  { name: 'cWV2', offset: OFF_CWV2, size: SIZE_CWV2 },
  { name: 'cBV2', offset: OFF_CBV2, size: 1 },
] as const;

const IS_WEIGHT_MASK = new Uint8Array(CHOICE_PARAM_COUNT);
for (const slice of CHOICE_LAYER_SLICES) {
  if (!slice.name.includes('B') && !slice.name.startsWith('b')) {
    IS_WEIGHT_MASK.fill(1, slice.offset, slice.offset + slice.size);
  }
}

type FloatArray = Float32Array | Float64Array;

function makeRng(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function fillNormal(
  arr: FloatArray,
  offset: number,
  count: number,
  std: number,
  rand: () => number,
): void {
  for (let i = 0; i < count; i += 2) {
    const u1 = Math.max(1e-12, rand());
    const u2 = rand();
    const r = Math.sqrt(-2 * Math.log(u1)) * std;
    const theta = 2 * Math.PI * u2;
    arr[offset + i] = r * Math.cos(theta);
    if (i + 1 < count) arr[offset + i + 1] = r * Math.sin(theta);
  }
}

export function initChoiceWeights(seed = 20261210): Float32Array {
  const w = new Float32Array(CHOICE_PARAM_COUNT);
  const rand = makeRng(seed);
  // Actor trunk
  fillNormal(w, OFF_AW1, SIZE_AW1, Math.sqrt(2 / IN_CARD), rand);
  fillNormal(w, OFF_AW2, SIZE_AW2, Math.sqrt(2 / H1), rand);
  fillNormal(w, OFF_AW_CTX, SIZE_AW_CTX, Math.sqrt(2 / H2_POOL), rand);
  fillNormal(w, OFF_AW3, SIZE_AW3, Math.sqrt(2 / H3_IN), rand);
  fillNormal(w, OFF_W_PI, SIZE_W_PI, 0.06, rand);
  fillNormal(w, OFF_AWR1, SIZE_AWR1, Math.sqrt(2 / RIN), rand);
  fillNormal(w, OFF_W_R2, SIZE_W_R2, 0.06, rand);
  w[OFF_B_R2] = -0.3; // slight initial bias toward picking a card unless cards look bad
  // Critic trunk
  fillNormal(w, OFF_CW1, SIZE_CW1, Math.sqrt(2 / IN_CARD), rand);
  fillNormal(w, OFF_CWV1, SIZE_CWV1, Math.sqrt(2 / VIN), rand);
  fillNormal(w, OFF_CWV2, SIZE_CWV2, 1 / Math.sqrt(VHID), rand);
  return w;
}

export interface ChoiceForwardScratch {
  inCard: Float64Array;
  ah1: Float64Array;
  ah2: Float64Array;
  apool: Float64Array;
  aarg: Int32Array;
  actx: Float64Array;
  ain3: Float64Array;
  ah3: Float64Array;
  rin: Float64Array;
  rhid: Float64Array;
  mask: Uint8Array;
  logits: Float64Array;
  probs: Float64Array;
  logProbs: Float64Array;
  ch1: Float64Array;
  cpool: Float64Array;
  carg: Int32Array;
  vin: Float64Array;
  vhid: Float64Array;
  // Backward buffers
  dLogits: Float64Array;
  dRhid: Float64Array;
  dRin: Float64Array;
  dAh3: Float64Array;
  dAin3: Float64Array;
  dActx: Float64Array;
  dApool: Float64Array;
  dAh2: Float64Array;
  dAh1: Float64Array;
  dVhid: Float64Array;
  dVin: Float64Array;
  dCpool: Float64Array;
  dCh1: Float64Array;
}

export function createChoiceScratch(): ChoiceForwardScratch {
  return {
    inCard: new Float64Array(MAX_CARDS * IN_CARD),
    ah1: new Float64Array(MAX_CARDS * H1),
    ah2: new Float64Array(MAX_CARDS * H2),
    apool: new Float64Array(H2_POOL),
    aarg: new Int32Array(H2),
    actx: new Float64Array(CTX),
    ain3: new Float64Array(MAX_CARDS * H3_IN),
    ah3: new Float64Array(MAX_CARDS * H3),
    rin: new Float64Array(RIN),
    rhid: new Float64Array(RHID),
    mask: new Uint8Array(NUM_ACTIONS),
    logits: new Float64Array(NUM_ACTIONS),
    probs: new Float64Array(NUM_ACTIONS),
    logProbs: new Float64Array(NUM_ACTIONS),
    ch1: new Float64Array(MAX_CARDS * V1),
    cpool: new Float64Array(V1_POOL),
    carg: new Int32Array(V1),
    vin: new Float64Array(VIN),
    vhid: new Float64Array(VHID),
    dLogits: new Float64Array(NUM_ACTIONS),
    dRhid: new Float64Array(RHID),
    dRin: new Float64Array(RIN),
    dAh3: new Float64Array(MAX_CARDS * H3),
    dAin3: new Float64Array(MAX_CARDS * H3_IN),
    dActx: new Float64Array(CTX),
    dApool: new Float64Array(H2_POOL),
    dAh2: new Float64Array(MAX_CARDS * H2),
    dAh1: new Float64Array(MAX_CARDS * H1),
    dVhid: new Float64Array(VHID),
    dVin: new Float64Array(VIN),
    dCpool: new Float64Array(V1_POOL),
    dCh1: new Float64Array(MAX_CARDS * V1),
  };
}

const defaultScratch = createChoiceScratch();

export interface ChoiceForwardOut {
  logits: Float64Array;
  probs: Float64Array;
  logProbs: Float64Array;
  value: number;
  entropy: number;
  legalCount: number;
}

export function forwardChoiceSingle(
  weights: FloatArray,
  obsBatch: FloatArray,
  obsOff: number,
  numCards: number,
  canReroll: boolean,
  sc: ChoiceForwardScratch = defaultScratch,
  skipValue = false,
): ChoiceForwardOut {
  const nC = Math.max(0, Math.min(MAX_CARDS, numCards));
  const mask = sc.mask;
  mask[0] = nC > 0 ? 1 : 0;
  mask[1] = nC > 1 ? 1 : 0;
  mask[2] = nC > 2 ? 1 : 0;
  mask[3] = canReroll ? 1 : 0;

  // Build [C_i, G] input block for each valid card
  for (let i = 0; i < nC; i++) {
    const dst = i * IN_CARD;
    const cSrc = obsOff + GLOBAL_DIM + i * CARD_DIM;
    for (let k = 0; k < CARD_DIM; k++) sc.inCard[dst + k] = obsBatch[cSrc + k];
    for (let k = 0; k < GLOBAL_DIM; k++) sc.inCard[dst + CARD_DIM + k] = obsBatch[obsOff + k];
  }

  // Layer 1 & 2 per card
  for (let i = 0; i < nC; i++) {
    const inOff = i * IN_CARD;
    const h1Off = i * H1;
    for (let o = 0; o < H1; o++) {
      let sum = weights[OFF_AB1 + o];
      const wOff = OFF_AW1 + o * IN_CARD;
      for (let k = 0; k < IN_CARD; k++) sum += sc.inCard[inOff + k] * weights[wOff + k];
      sc.ah1[h1Off + o] = sum > 0 ? sum : 0;
    }
    const h2Off = i * H2;
    for (let o = 0; o < H2; o++) {
      let sum = weights[OFF_AB2 + o];
      const wOff = OFF_AW2 + o * H1;
      for (let k = 0; k < H1; k++) sum += sc.ah1[h1Off + k] * weights[wOff + k];
      sc.ah2[h2Off + o] = sum > 0 ? sum : 0;
    }
  }

  // Symmetric pool over nC cards
  if (nC > 0) {
    const invC = 1 / nC;
    for (let c = 0; c < H2; c++) {
      let sum = 0;
      let mx = -Infinity;
      let arg = 0;
      for (let i = 0; i < nC; i++) {
        const v = sc.ah2[i * H2 + c];
        sum += v;
        if (v > mx) {
          mx = v;
          arg = i;
        }
      }
      sc.apool[c] = sum * invC;
      sc.apool[H2 + c] = mx;
      sc.aarg[c] = arg;
    }
  } else {
    sc.apool.fill(0);
    sc.aarg.fill(-1);
  }

  // Context projection
  for (let k = 0; k < CTX; k++) {
    let sum = weights[OFF_AB_CTX + k];
    const wOff = OFF_AW_CTX + k * H2_POOL;
    for (let c = 0; c < H2_POOL; c++) sum += sc.apool[c] * weights[wOff + c];
    sc.actx[k] = sum > 0 ? sum : 0;
  }

  // Per-card score head
  sc.logits.fill(-1e9);
  for (let i = 0; i < nC; i++) {
    const in3Off = i * H3_IN;
    const h2Off = i * H2;
    for (let c = 0; c < H2; c++) sc.ain3[in3Off + c] = sc.ah2[h2Off + c];
    for (let c = 0; c < CTX; c++) sc.ain3[in3Off + H2 + c] = sc.actx[c];

    const h3Off = i * H3;
    let logit = weights[OFF_B_PI];
    for (let o = 0; o < H3; o++) {
      let sum = weights[OFF_AB3 + o];
      const wOff = OFF_AW3 + o * H3_IN;
      for (let k = 0; k < H3_IN; k++) sum += sc.ain3[in3Off + k] * weights[wOff + k];
      const act = sum > 0 ? sum : 0;
      sc.ah3[h3Off + o] = act;
      logit += act * weights[OFF_W_PI + o];
    }
    sc.logits[i] = logit;
  }

  // Reroll head (only evaluate when legal or always? Evaluate if canReroll to match exact masked backprop)
  if (canReroll) {
    for (let k = 0; k < GLOBAL_DIM; k++) sc.rin[k] = obsBatch[obsOff + k];
    for (let k = 0; k < H2_POOL; k++) sc.rin[GLOBAL_DIM + k] = sc.apool[k];
    let rLogit = weights[OFF_B_R2];
    for (let o = 0; o < RHID; o++) {
      let sum = weights[OFF_ABR1 + o];
      const wOff = OFF_AWR1 + o * RIN;
      for (let k = 0; k < RIN; k++) sum += sc.rin[k] * weights[wOff + k];
      const act = sum > 0 ? sum : 0;
      sc.rhid[o] = act;
      rLogit += act * weights[OFF_W_R2 + o];
    }
    sc.logits[3] = rLogit;
  } else {
    sc.rhid.fill(0);
  }

  // Masked softmax
  let maxLogit = -Infinity;
  let legalCount = 0;
  for (let a = 0; a < NUM_ACTIONS; a++) {
    if (!mask[a]) continue;
    legalCount++;
    if (sc.logits[a] > maxLogit) maxLogit = sc.logits[a];
  }
  let expSum = 0;
  for (let a = 0; a < NUM_ACTIONS; a++) {
    if (!mask[a]) {
      sc.probs[a] = 0;
      continue;
    }
    const e = Math.exp(sc.logits[a] - maxLogit);
    sc.probs[a] = e;
    expSum += e;
  }
  const invSum = expSum > 0 ? 1 / expSum : 1;
  const logZ = Math.log(Math.max(1e-30, expSum));
  let entropy = 0;
  for (let a = 0; a < NUM_ACTIONS; a++) {
    if (!mask[a]) {
      sc.probs[a] = 0;
      sc.logProbs[a] = -1e9;
      continue;
    }
    sc.probs[a] *= invSum;
    const lp = sc.logits[a] - maxLogit - logZ;
    sc.logProbs[a] = lp;
    entropy -= sc.probs[a] * lp;
  }

  let value = 0;
  if (!skipValue) {
    for (let i = 0; i < nC; i++) {
      const inOff = i * IN_CARD;
      const chOff = i * V1;
      for (let o = 0; o < V1; o++) {
        let sum = weights[OFF_CB1 + o];
        const wOff = OFF_CW1 + o * IN_CARD;
        for (let k = 0; k < IN_CARD; k++) sum += sc.inCard[inOff + k] * weights[wOff + k];
        sc.ch1[chOff + o] = sum > 0 ? sum : 0;
      }
    }
    if (nC > 0) {
      const invC = 1 / nC;
      for (let c = 0; c < V1; c++) {
        let sum = 0;
        let mx = -Infinity;
        let arg = 0;
        for (let i = 0; i < nC; i++) {
          const v = sc.ch1[i * V1 + c];
          sum += v;
          if (v > mx) {
            mx = v;
            arg = i;
          }
        }
        sc.cpool[c] = sum * invC;
        sc.cpool[V1 + c] = mx;
        sc.carg[c] = arg;
      }
    } else {
      sc.cpool.fill(0);
      sc.carg.fill(-1);
    }

    for (let k = 0; k < GLOBAL_DIM; k++) sc.vin[k] = obsBatch[obsOff + k];
    for (let k = 0; k < V1_POOL; k++) sc.vin[GLOBAL_DIM + k] = sc.cpool[k];
    value = weights[OFF_CBV2];
    for (let o = 0; o < VHID; o++) {
      let sum = weights[OFF_CBV1 + o];
      const wOff = OFF_CWV1 + o * VIN;
      for (let k = 0; k < VIN; k++) sum += sc.vin[k] * weights[wOff + k];
      const act = sum > 0 ? sum : 0;
      sc.vhid[o] = act;
      value += act * weights[OFF_CWV2 + o];
    }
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

export function sampleMaskedAction(
  probs: FloatArray,
  mask: Uint8Array,
  rand: () => number,
): number {
  const u = rand();
  let cum = 0;
  let lastLegal = 0;
  for (let a = 0; a < NUM_ACTIONS; a++) {
    if (!mask[a]) continue;
    lastLegal = a;
    cum += probs[a];
    if (u <= cum) return a;
  }
  return lastLegal;
}

export function argmaxMaskedAction(
  logits: FloatArray,
  numCards: number,
  canReroll: boolean,
): number {
  const nC = Math.max(0, Math.min(MAX_CARDS, numCards));
  let best = 0;
  let bestVal = -Infinity;
  for (let i = 0; i < nC; i++) {
    if (logits[i] > bestVal) {
      bestVal = logits[i];
      best = i;
    }
  }
  if (canReroll && logits[3] > bestVal) best = 3;
  return best;
}

export interface ChoiceMinibatchStats {
  totalLoss: number;
  pgLoss: number;
  vfLoss: number;
  entropy: number;
  approxKl: number;
  clipFrac: number;
}

export function ppoChoiceMinibatchGrad(
  weights: FloatArray,
  gradOut: FloatArray,
  obsBatch: FloatArray,
  numCardsBatch: Uint8Array,
  canRerollBatch: Uint8Array,
  actBatch: Int32Array,
  oldLogpBatch: Float64Array,
  advBatch: Float64Array,
  retBatch: Float64Array,
  indices: Int32Array,
  advMean: number,
  advStd: number,
  clipEps: number,
  vfCoef: number,
  entCoef: number,
  sc: ChoiceForwardScratch = defaultScratch,
  logitL2 = 0,
): ChoiceMinibatchStats {
  gradOut.fill(0);
  const N = indices.length;
  if (N === 0) {
    return { totalLoss: 0, pgLoss: 0, vfLoss: 0, entropy: 0, approxKl: 0, clipFrac: 0 };
  }
  const invN = 1 / N;
  const invAdvStd = 1 / Math.max(1e-8, advStd);

  let pgLossSum = 0;
  let vfLossSum = 0;
  let entSum = 0;
  let klSum = 0;
  let logitRegSum = 0;
  let clipCount = 0;

  for (let m = 0; m < N; m++) {
    const idx = indices[m];
    const obsOff = idx * CHOICE_OBS_DIM;
    const nC = numCardsBatch[idx];
    const canReroll = canRerollBatch[idx] !== 0;
    const fw = forwardChoiceSingle(weights, obsBatch, obsOff, nC, canReroll, sc, false);
    const invLegal = 1 / Math.max(1, fw.legalCount);

    const act = actBatch[idx];
    const adv = (advBatch[idx] - advMean) * invAdvStd;
    const ret = retBatch[idx];

    const newLogp = fw.logProbs[act];
    const logRatio = newLogp - oldLogpBatch[idx];
    const clampedDiff = Math.max(-20, Math.min(20, logRatio));
    const logRatioInBounds = logRatio >= -20 && logRatio <= 20;
    const ratio = Math.exp(clampedDiff);
    const surr1 = ratio * adv;
    const clippedRatio =
      ratio > 1 + clipEps ? 1 + clipEps : ratio < 1 - clipEps ? 1 - clipEps : ratio;
    const surr2 = clippedRatio * adv;
    const useSurr1 = surr1 <= surr2;
    if (!useSurr1) clipCount++;

    pgLossSum += -(useSurr1 ? surr1 : surr2);
    const diffV = fw.value - ret;
    vfLossSum += 0.5 * diffV * diffV;
    entSum += fw.entropy;
    klSum += ratio - 1 - logRatio;

    const dLossDLogp = useSurr1 && logRatioInBounds ? -ratio * adv : 0;
    sc.dLogits.fill(0);
    for (let a = 0; a < NUM_ACTIONS; a++) {
      if (!sc.mask[a]) continue;
      const p = fw.probs[a];
      const indicator = a === act ? 1 : 0;
      const l = fw.logits[a];
      if (logitL2 > 0) logitRegSum += 0.5 * logitL2 * l * l * invLegal;
      sc.dLogits[a] =
        (dLossDLogp * (indicator - p) +
          entCoef * p * (fw.logProbs[a] + fw.entropy) +
          logitL2 * l * invLegal) *
        invN;
    }
    const dValue = vfCoef * diffV * invN;

    // ---- Actor Backprop ----
    sc.dApool.fill(0);

    // Reroll head backprop
    if (canReroll) {
      const dRLogit = sc.dLogits[3];
      gradOut[OFF_B_R2] += dRLogit;
      for (let o = 0; o < RHID; o++) {
        gradOut[OFF_W_R2 + o] += dRLogit * sc.rhid[o];
        sc.dRhid[o] = sc.rhid[o] > 0 ? dRLogit * weights[OFF_W_R2 + o] : 0;
      }
      for (let k = 0; k < H2_POOL; k++) sc.dApool[k] = 0;
      for (let o = 0; o < RHID; o++) {
        const dr = sc.dRhid[o];
        if (dr === 0) continue;
        gradOut[OFF_ABR1 + o] += dr;
        const wOff = OFF_AWR1 + o * RIN;
        for (let k = 0; k < RIN; k++) gradOut[wOff + k] += dr * sc.rin[k];
        for (let k = 0; k < H2_POOL; k++) sc.dApool[k] += dr * weights[wOff + GLOBAL_DIM + k];
      }
    }

    // Per-card logits -> ah3 -> ain3 -> (ah2, actx)
    sc.dActx.fill(0);
    for (let i = 0; i < nC; i++) {
      const dLog = sc.dLogits[i];
      gradOut[OFF_B_PI] += dLog;
      const h3Off = i * H3;
      const in3Off = i * H3_IN;
      for (let o = 0; o < H3; o++) {
        gradOut[OFF_W_PI + o] += dLog * sc.ah3[h3Off + o];
        sc.dAh3[h3Off + o] = sc.ah3[h3Off + o] > 0 ? dLog * weights[OFF_W_PI + o] : 0;
      }
      const dAin3Off = i * H3_IN;
      for (let k = 0; k < H3_IN; k++) sc.dAin3[dAin3Off + k] = 0;
      for (let o = 0; o < H3; o++) {
        const d3 = sc.dAh3[h3Off + o];
        if (d3 === 0) continue;
        gradOut[OFF_AB3 + o] += d3;
        const wOff = OFF_AW3 + o * H3_IN;
        for (let k = 0; k < H3_IN; k++) {
          gradOut[wOff + k] += d3 * sc.ain3[in3Off + k];
          sc.dAin3[dAin3Off + k] += d3 * weights[wOff + k];
        }
      }
      const dH2Off = i * H2;
      for (let c = 0; c < H2; c++) sc.dAh2[dH2Off + c] = sc.dAin3[dAin3Off + c];
      for (let c = 0; c < CTX; c++) sc.dActx[c] += sc.dAin3[dAin3Off + H2 + c];
    }

    // Context -> apool
    for (let k = 0; k < CTX; k++) {
      if (sc.actx[k] <= 0) continue;
      const dk = sc.dActx[k];
      if (dk === 0) continue;
      gradOut[OFF_AB_CTX + k] += dk;
      const wOff = OFF_AW_CTX + k * H2_POOL;
      for (let c = 0; c < H2_POOL; c++) {
        gradOut[wOff + c] += dk * sc.apool[c];
        sc.dApool[c] += dk * weights[wOff + c];
      }
    }

    // apool -> ah2
    if (nC > 0) {
      const invC = 1 / nC;
      for (let c = 0; c < H2; c++) {
        const dm = sc.dApool[c] * invC;
        for (let i = 0; i < nC; i++) sc.dAh2[i * H2 + c] += dm;
        const arg = sc.aarg[c];
        if (arg >= 0) sc.dAh2[arg * H2 + c] += sc.dApool[H2 + c];
      }
    }

    // ah2 -> ah1 -> weights(aW1, aB1)
    for (let i = 0; i < nC; i++) {
      const h1Off = i * H1;
      const dH1Off = i * H1;
      const dH2Off = i * H2;
      const inOff = i * IN_CARD;
      for (let k = 0; k < H1; k++) sc.dAh1[dH1Off + k] = 0;
      for (let o = 0; o < H2; o++) {
        if (sc.ah2[i * H2 + o] <= 0) continue;
        const d2 = sc.dAh2[dH2Off + o];
        if (d2 === 0) continue;
        gradOut[OFF_AB2 + o] += d2;
        const wOff = OFF_AW2 + o * H1;
        for (let k = 0; k < H1; k++) {
          gradOut[wOff + k] += d2 * sc.ah1[h1Off + k];
          sc.dAh1[dH1Off + k] += d2 * weights[wOff + k];
        }
      }
      for (let o = 0; o < H1; o++) {
        if (sc.ah1[h1Off + o] <= 0) continue;
        const d1 = sc.dAh1[dH1Off + o];
        if (d1 === 0) continue;
        gradOut[OFF_AB1 + o] += d1;
        const wOff = OFF_AW1 + o * IN_CARD;
        for (let k = 0; k < IN_CARD; k++) gradOut[wOff + k] += d1 * sc.inCard[inOff + k];
      }
    }

    // ---- Critic Backprop ----
    gradOut[OFF_CBV2] += dValue;
    for (let o = 0; o < VHID; o++) {
      gradOut[OFF_CWV2 + o] += dValue * sc.vhid[o];
      sc.dVhid[o] = sc.vhid[o] > 0 ? dValue * weights[OFF_CWV2 + o] : 0;
    }

    sc.dCpool.fill(0);
    for (let o = 0; o < VHID; o++) {
      const dv = sc.dVhid[o];
      if (dv === 0) continue;
      gradOut[OFF_CBV1 + o] += dv;
      const wOff = OFF_CWV1 + o * VIN;
      for (let k = 0; k < VIN; k++) gradOut[wOff + k] += dv * sc.vin[k];
      for (let k = 0; k < V1_POOL; k++) sc.dCpool[k] += dv * weights[wOff + GLOBAL_DIM + k];
    }

    if (nC > 0) {
      const invC = 1 / nC;
      for (let i = 0; i < nC; i++) {
        const dChOff = i * V1;
        for (let c = 0; c < V1; c++) sc.dCh1[dChOff + c] = sc.dCpool[c] * invC;
      }
      for (let c = 0; c < V1; c++) {
        const arg = sc.carg[c];
        if (arg >= 0) sc.dCh1[arg * V1 + c] += sc.dCpool[V1 + c];
      }
      for (let i = 0; i < nC; i++) {
        const chOff = i * V1;
        const inOff = i * IN_CARD;
        for (let o = 0; o < V1; o++) {
          if (sc.ch1[chOff + o] <= 0) continue;
          const dc = sc.dCh1[chOff + o];
          if (dc === 0) continue;
          gradOut[OFF_CB1 + o] += dc;
          const wOff = OFF_CW1 + o * IN_CARD;
          for (let k = 0; k < IN_CARD; k++) gradOut[wOff + k] += dc * sc.inCard[inOff + k];
        }
      }
    }
  }

  return {
    totalLoss: (pgLossSum + vfCoef * vfLossSum - entCoef * entSum + logitRegSum) * invN,
    pgLoss: pgLossSum * invN,
    vfLoss: vfLossSum * invN,
    entropy: entSum * invN,
    approxKl: klSum * invN,
    clipFrac: clipCount * invN,
  };
}

export interface ChoiceAdamState {
  m: Float64Array;
  v: Float64Array;
  step: number;
}

export function createChoiceAdam(): ChoiceAdamState {
  return {
    m: new Float64Array(CHOICE_PARAM_COUNT),
    v: new Float64Array(CHOICE_PARAM_COUNT),
    step: 0,
  };
}

export function choiceAdamStep(
  weights: Float32Array,
  grad: FloatArray,
  adam: ChoiceAdamState,
  actorLr: number,
  criticLr = actorLr,
  actorMaxNorm = 0.5,
  criticMaxNorm = 1.5,
  weightDecay = 0,
): { gradNorm: number; actorGradNorm: number; criticGradNorm: number } {
  let actorNormSq = 0;
  for (let i = 0; i < ACTOR_PARAM_END; i++) {
    const g = grad[i];
    if (Number.isFinite(g)) actorNormSq += g * g;
  }
  let criticNormSq = 0;
  for (let i = ACTOR_PARAM_END; i < CHOICE_PARAM_COUNT; i++) {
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

  for (let i = 0; i < CHOICE_PARAM_COUNT; i++) {
    const isActor = i < ACTOR_PARAM_END;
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

export interface ChoiceCheckpointMeta {
  iter: number;
  totalEpisodes: number;
  totalSteps: number;
  score?: number;
  eval?: unknown;
  savedAt: string;
}

export function saveChoiceCheckpoint(
  path: string,
  weights: Float32Array,
  meta: ChoiceCheckpointMeta,
): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(
    path,
    JSON.stringify({
      paramCount: CHOICE_PARAM_COUNT,
      meta,
      weights: Array.from(weights),
    }),
  );
}

export function loadChoiceCheckpoint(path: string): {
  weights: Float32Array;
  meta: ChoiceCheckpointMeta;
} {
  const raw = JSON.parse(readFileSync(path, 'utf8')) as {
    paramCount: number;
    meta: ChoiceCheckpointMeta;
    weights: number[];
  };
  if (raw.paramCount !== CHOICE_PARAM_COUNT || raw.weights.length !== CHOICE_PARAM_COUNT) {
    throw new Error(
      `Choice checkpoint paramCount mismatch: got ${raw.weights.length}, expected ${CHOICE_PARAM_COUNT}`,
    );
  }
  return {
    weights: Float32Array.from(raw.weights),
    meta: raw.meta,
  };
}
