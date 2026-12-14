import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { IN_CHANNELS, NUM_ACTIONS, NUM_SECTORS, OBS_DIM } from './observation.ts';

export const S = NUM_SECTORS; // 16
export const C0 = IN_CHANNELS; // 36

// Actor trunk dimensions (policy-only)
export const A1 = 64;
export const A2 = 64;
export const A2_POOL = 2 * A2; // 128 ([mean, max] global context)
export const ACTX = 32;
export const A3_IN = A2 + ACTX; // 96
export const A3 = 48;

// Critic trunk dimensions (value-only)
export const V1 = 40;
export const V2 = 40;
export const V3 = 32;
export const VHID = 64;

// Actor parameter offsets
const OFF_AW1 = 0;
const SIZE_AW1 = A1 * 3 * C0; // 5184
const OFF_AB1 = OFF_AW1 + SIZE_AW1;
const SIZE_AB1 = A1; // 48

const OFF_AW2 = OFF_AB1 + SIZE_AB1;
const SIZE_AW2 = A2 * 3 * A1; // 6912
const OFF_AB2 = OFF_AW2 + SIZE_AW2;
const SIZE_AB2 = A2; // 48

const OFF_AW_CTX = OFF_AB2 + SIZE_AB2;
const SIZE_AW_CTX = ACTX * A2_POOL; // 4096
const OFF_AB_CTX = OFF_AW_CTX + SIZE_AW_CTX;
const SIZE_AB_CTX = ACTX; // 32

const OFF_AW3 = OFF_AB_CTX + SIZE_AB_CTX;
const SIZE_AW3 = A3 * 3 * A3_IN; // 6912
const OFF_AB3 = OFF_AW3 + SIZE_AW3;
const SIZE_AB3 = A3; // 32

const OFF_AW4 = OFF_AB3 + SIZE_AB3;
const SIZE_AW4 = A3 * 3 * A3; // 3072
const OFF_AB4 = OFF_AW4 + SIZE_AW4;
const SIZE_AB4 = A3; // 32

export const OFF_W_PI = OFF_AB4 + SIZE_AB4;
const SIZE_W_PI = A3; // 32
const OFF_B_PI = OFF_W_PI + SIZE_W_PI; // 1

const OFF_W_WAIT = OFF_B_PI + 1;
const SIZE_W_WAIT = A3; // 32
const OFF_B_WAIT = OFF_W_WAIT + SIZE_W_WAIT; // 1

export const ACTOR_PARAM_END = OFF_B_WAIT + 1; // 23482

// Critic parameter offsets
const OFF_CW1 = ACTOR_PARAM_END;
const SIZE_CW1 = V1 * 3 * C0; // 3456
const OFF_CB1 = OFF_CW1 + SIZE_CW1;
const SIZE_CB1 = V1; // 32

const OFF_CW2 = OFF_CB1 + SIZE_CB1;
const SIZE_CW2 = V2 * 3 * V1; // 3072
const OFF_CB2 = OFF_CW2 + SIZE_CW2;
const SIZE_CB2 = V2; // 32

const OFF_CW3 = OFF_CB2 + SIZE_CB2;
const SIZE_CW3 = V3 * 3 * V2; // 2304
const OFF_CB3 = OFF_CW3 + SIZE_CW3;
const SIZE_CB3 = V3; // 24

const OFF_CW_V1 = OFF_CB3 + SIZE_CB3;
const SIZE_CW_V1 = VHID * (2 * V3); // 2304
const OFF_CB_V1 = OFF_CW_V1 + SIZE_CW_V1;
const SIZE_CB_V1 = VHID; // 48

const OFF_CW_V2 = OFF_CB_V1 + SIZE_CB_V1;
const SIZE_CW_V2 = VHID; // 48
const OFF_CB_V2 = OFF_CW_V2 + SIZE_CW_V2; // 1

export const PARAM_COUNT = OFF_CB_V2 + 1; // 34803

export const LAYER_SLICES = [
  { name: 'aW1', offset: OFF_AW1, size: SIZE_AW1 },
  { name: 'aB1', offset: OFF_AB1, size: SIZE_AB1 },
  { name: 'aW2', offset: OFF_AW2, size: SIZE_AW2 },
  { name: 'aB2', offset: OFF_AB2, size: SIZE_AB2 },
  { name: 'aWCtx', offset: OFF_AW_CTX, size: SIZE_AW_CTX },
  { name: 'aBCtx', offset: OFF_AB_CTX, size: SIZE_AB_CTX },
  { name: 'aW3', offset: OFF_AW3, size: SIZE_AW3 },
  { name: 'aB3', offset: OFF_AB3, size: SIZE_AB3 },
  { name: 'aW4', offset: OFF_AW4, size: SIZE_AW4 },
  { name: 'aB4', offset: OFF_AB4, size: SIZE_AB4 },
  { name: 'wPi', offset: OFF_W_PI, size: SIZE_W_PI },
  { name: 'bPi', offset: OFF_B_PI, size: 1 },
  { name: 'wWait', offset: OFF_W_WAIT, size: SIZE_W_WAIT },
  { name: 'bWait', offset: OFF_B_WAIT, size: 1 },
  { name: 'cW1', offset: OFF_CW1, size: SIZE_CW1 },
  { name: 'cB1', offset: OFF_CB1, size: SIZE_CB1 },
  { name: 'cW2', offset: OFF_CW2, size: SIZE_CW2 },
  { name: 'cB2', offset: OFF_CB2, size: SIZE_CB2 },
  { name: 'cW3', offset: OFF_CW3, size: SIZE_CW3 },
  { name: 'cB3', offset: OFF_CB3, size: SIZE_CB3 },
  { name: 'cWV1', offset: OFF_CW_V1, size: SIZE_CW_V1 },
  { name: 'cBV1', offset: OFF_CB_V1, size: SIZE_CB_V1 },
  { name: 'cWV2', offset: OFF_CW_V2, size: SIZE_CW_V2 },
  { name: 'cBV2', offset: OFF_CB_V2, size: 1 },
] as const;

const IS_WEIGHT_MASK = new Uint8Array(PARAM_COUNT);
for (const slice of LAYER_SLICES) {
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

export function initWeights(seed = 20261209): Float32Array {
  const w = new Float32Array(PARAM_COUNT);
  const rand = makeRng(seed);
  // Actor trunk
  fillNormal(w, OFF_AW1, SIZE_AW1, Math.sqrt(2 / (3 * C0)), rand);
  fillNormal(w, OFF_AW2, SIZE_AW2, Math.sqrt(1 / (3 * A1)), rand);
  fillNormal(w, OFF_AW_CTX, SIZE_AW_CTX, Math.sqrt(2 / A2_POOL), rand);
  fillNormal(w, OFF_AW3, SIZE_AW3, Math.sqrt(2 / (3 * A3_IN)), rand);
  fillNormal(w, OFF_AW4, SIZE_AW4, Math.sqrt(1 / (3 * A3)), rand);
  fillNormal(w, OFF_W_PI, SIZE_W_PI, 0.08, rand);
  fillNormal(w, OFF_W_WAIT, SIZE_W_WAIT, 0.08, rand);
  // Critic trunk
  fillNormal(w, OFF_CW1, SIZE_CW1, Math.sqrt(2 / (3 * C0)), rand);
  fillNormal(w, OFF_CW2, SIZE_CW2, Math.sqrt(1 / (3 * V1)), rand);
  fillNormal(w, OFF_CW3, SIZE_CW3, Math.sqrt(2 / (3 * V2)), rand);
  fillNormal(w, OFF_CW_V1, SIZE_CW_V1, Math.sqrt(2 / (2 * V3)), rand);
  fillNormal(w, OFF_CW_V2, SIZE_CW_V2, 1 / Math.sqrt(VHID), rand);
  return w;
}

export interface ForwardScratch {
  // Actor forward
  ah1: Float64Array;
  ar2: Float64Array;
  ah2: Float64Array;
  am2: Float64Array;
  amx2: Float64Array;
  aarg2: Int32Array;
  apool2: Float64Array;
  actx: Float64Array;
  ain3: Float64Array;
  ah3: Float64Array;
  ar4: Float64Array;
  ah4: Float64Array;
  am4: Float64Array;
  logits: Float64Array;
  probs: Float64Array;
  logProbs: Float64Array;
  // Critic forward
  ch1: Float64Array;
  cr2: Float64Array;
  ch2: Float64Array;
  ch3: Float64Array;
  cm3: Float64Array;
  cmx3: Float64Array;
  carg3: Int32Array;
  vPool: Float64Array;
  vHid: Float64Array;
  // Actor backward
  dLogits: Float64Array;
  dAm4: Float64Array;
  dAh4: Float64Array;
  dAr4: Float64Array;
  dAh3: Float64Array;
  dAin3: Float64Array;
  dActx: Float64Array;
  dApool2: Float64Array;
  dAh2: Float64Array;
  dAr2: Float64Array;
  dAh1: Float64Array;
  // Critic backward
  dVHid: Float64Array;
  dVPool: Float64Array;
  dCm3: Float64Array;
  dCh3: Float64Array;
  dCh2: Float64Array;
  dCr2: Float64Array;
  dCh1: Float64Array;
}

export function createForwardScratch(): ForwardScratch {
  return {
    ah1: new Float64Array(S * A1),
    ar2: new Float64Array(S * A2),
    ah2: new Float64Array(S * A2),
    am2: new Float64Array(A2),
    amx2: new Float64Array(A2),
    aarg2: new Int32Array(A2),
    apool2: new Float64Array(A2_POOL),
    actx: new Float64Array(ACTX),
    ain3: new Float64Array(S * A3_IN),
    ah3: new Float64Array(S * A3),
    ar4: new Float64Array(S * A3),
    ah4: new Float64Array(S * A3),
    am4: new Float64Array(A3),
    logits: new Float64Array(NUM_ACTIONS),
    probs: new Float64Array(NUM_ACTIONS),
    logProbs: new Float64Array(NUM_ACTIONS),
    ch1: new Float64Array(S * V1),
    cr2: new Float64Array(S * V2),
    ch2: new Float64Array(S * V2),
    ch3: new Float64Array(S * V3),
    cm3: new Float64Array(V3),
    cmx3: new Float64Array(V3),
    carg3: new Int32Array(V3),
    vPool: new Float64Array(2 * V3),
    vHid: new Float64Array(VHID),
    dLogits: new Float64Array(NUM_ACTIONS),
    dAm4: new Float64Array(A3),
    dAh4: new Float64Array(S * A3),
    dAr4: new Float64Array(S * A3),
    dAh3: new Float64Array(S * A3),
    dAin3: new Float64Array(S * A3_IN),
    dActx: new Float64Array(ACTX),
    dApool2: new Float64Array(A2_POOL),
    dAh2: new Float64Array(S * A2),
    dAr2: new Float64Array(S * A2),
    dAh1: new Float64Array(S * A1),
    dVHid: new Float64Array(VHID),
    dVPool: new Float64Array(2 * V3),
    dCm3: new Float64Array(V3),
    dCh3: new Float64Array(S * V3),
    dCh2: new Float64Array(S * V2),
    dCr2: new Float64Array(S * V2),
    dCh1: new Float64Array(S * V1),
  };
}

const defaultScratch = createForwardScratch();

function circConv1dRelu(
  inp: FloatArray,
  inpOff: number,
  inC: number,
  w: FloatArray,
  wOff: number,
  bOff: number,
  out: FloatArray,
  outC: number,
): void {
  for (let s = 0; s < S; s++) {
    const sm = (s + 15) & 15;
    const sp = (s + 1) & 15;
    const inM = inpOff + sm * inC;
    const in0 = inpOff + s * inC;
    const inP = inpOff + sp * inC;
    const oBase = s * outC;
    for (let co = 0; co < outC; co++) {
      let sum = w[bOff + co];
      const wM = wOff + (co * 3 + 0) * inC;
      const w0 = wOff + (co * 3 + 1) * inC;
      const wP = wOff + (co * 3 + 2) * inC;
      for (let ci = 0; ci < inC; ci++) {
        sum += inp[inM + ci] * w[wM + ci] + inp[in0 + ci] * w[w0 + ci] + inp[inP + ci] * w[wP + ci];
      }
      out[oBase + co] = sum > 0 ? sum : 0;
    }
  }
}

function circConv1dBackprop(
  inp: FloatArray,
  inpOff: number,
  inC: number,
  w: FloatArray,
  wOff: number,
  bOff: number,
  dOutBuf: FloatArray,
  outC: number,
  gradOut: FloatArray,
  dInBuf: FloatArray | null,
): void {
  for (let s = 0; s < S; s++) {
    const sm = (s + 15) & 15;
    const sp = (s + 1) & 15;
    const inM = inpOff + sm * inC;
    const in0 = inpOff + s * inC;
    const inP = inpOff + sp * inC;
    const oBase = s * outC;
    for (let co = 0; co < outC; co++) {
      const dOut = dOutBuf[oBase + co];
      if (dOut === 0) continue;
      gradOut[bOff + co] += dOut;
      const wM = wOff + (co * 3 + 0) * inC;
      const w0 = wOff + (co * 3 + 1) * inC;
      const wP = wOff + (co * 3 + 2) * inC;
      if (dInBuf) {
        const dM = sm * inC;
        const d0 = s * inC;
        const dP = sp * inC;
        for (let ci = 0; ci < inC; ci++) {
          gradOut[wM + ci] += dOut * inp[inM + ci];
          gradOut[w0 + ci] += dOut * inp[in0 + ci];
          gradOut[wP + ci] += dOut * inp[inP + ci];
          dInBuf[dM + ci] += dOut * w[wM + ci];
          dInBuf[d0 + ci] += dOut * w[w0 + ci];
          dInBuf[dP + ci] += dOut * w[wP + ci];
        }
      } else {
        for (let ci = 0; ci < inC; ci++) {
          gradOut[wM + ci] += dOut * inp[inM + ci];
          gradOut[w0 + ci] += dOut * inp[in0 + ci];
          gradOut[wP + ci] += dOut * inp[inP + ci];
        }
      }
    }
  }
}

export interface ForwardResult {
  logits: Float64Array;
  probs: Float64Array;
  logProbs: Float64Array;
  value: number;
  entropy: number;
}

export function forwardSingle(
  weights: FloatArray,
  obs: FloatArray,
  obsOffset = 0,
  sc: ForwardScratch = defaultScratch,
  skipValue = false,
): ForwardResult {
  const invS = 1 / S;

  // ---- Actor Forward ----
  circConv1dRelu(obs, obsOffset, C0, weights, OFF_AW1, OFF_AB1, sc.ah1, A1);
  circConv1dRelu(sc.ah1, 0, A1, weights, OFF_AW2, OFF_AB2, sc.ar2, A2);

  sc.am2.fill(0);
  sc.amx2.fill(-1e30);
  sc.aarg2.fill(0);
  for (let s = 0; s < S; s++) {
    const off = s * A2;
    for (let c = 0; c < A2; c++) {
      const v = sc.ar2[off + c] + sc.ah1[off + c];
      sc.ah2[off + c] = v;
      sc.am2[c] += v;
      if (v > sc.amx2[c]) {
        sc.amx2[c] = v;
        sc.aarg2[c] = s;
      }
    }
  }
  for (let c = 0; c < A2; c++) {
    sc.am2[c] *= invS;
    sc.apool2[c] = sc.am2[c];
    sc.apool2[A2 + c] = sc.amx2[c];
  }

  for (let k = 0; k < ACTX; k++) {
    let sum = weights[OFF_AB_CTX + k];
    const wOff = OFF_AW_CTX + k * A2_POOL;
    for (let c = 0; c < A2_POOL; c++) sum += sc.apool2[c] * weights[wOff + c];
    sc.actx[k] = sum > 0 ? sum : 0;
  }

  for (let s = 0; s < S; s++) {
    const hOff = s * A2;
    const iOff = s * A3_IN;
    for (let c = 0; c < A2; c++) sc.ain3[iOff + c] = sc.ah2[hOff + c];
    for (let k = 0; k < ACTX; k++) sc.ain3[iOff + A2 + k] = sc.actx[k];
  }

  circConv1dRelu(sc.ain3, 0, A3_IN, weights, OFF_AW3, OFF_AB3, sc.ah3, A3);
  circConv1dRelu(sc.ah3, 0, A3, weights, OFF_AW4, OFF_AB4, sc.ar4, A3);

  sc.am4.fill(0);
  for (let s = 0; s < S; s++) {
    const off = s * A3;
    for (let c = 0; c < A3; c++) {
      const v = sc.ar4[off + c] + sc.ah3[off + c];
      sc.ah4[off + c] = v;
      sc.am4[c] += v;
    }
  }
  for (let c = 0; c < A3; c++) sc.am4[c] *= invS;

  for (let s = 0; s < S; s++) {
    let sum = weights[OFF_B_PI];
    const off = s * A3;
    for (let c = 0; c < A3; c++) sum += sc.ah4[off + c] * weights[OFF_W_PI + c];
    sc.logits[s] = sum;
  }
  let waitLogit = weights[OFF_B_WAIT];
  for (let c = 0; c < A3; c++) waitLogit += sc.am4[c] * weights[OFF_W_WAIT + c];
  sc.logits[16] = waitLogit;

  let maxLogit = sc.logits[0];
  for (let a = 1; a < NUM_ACTIONS; a++) {
    if (sc.logits[a] > maxLogit) maxLogit = sc.logits[a];
  }
  let sumExp = 0;
  for (let a = 0; a < NUM_ACTIONS; a++) {
    const e = Math.exp(sc.logits[a] - maxLogit);
    sc.probs[a] = e;
    sumExp += e;
  }
  const logSumExp = maxLogit + Math.log(sumExp);
  const invSum = 1 / sumExp;
  let entropy = 0;
  for (let a = 0; a < NUM_ACTIONS; a++) {
    sc.probs[a] *= invSum;
    const lp = sc.logits[a] - logSumExp;
    sc.logProbs[a] = lp;
    entropy -= sc.probs[a] * lp;
  }

  // ---- Critic Forward ----
  let value = 0;
  if (!skipValue) {
    circConv1dRelu(obs, obsOffset, C0, weights, OFF_CW1, OFF_CB1, sc.ch1, V1);
    circConv1dRelu(sc.ch1, 0, V1, weights, OFF_CW2, OFF_CB2, sc.cr2, V2);
    for (let i = 0; i < S * V2; i++) sc.ch2[i] = sc.cr2[i] + sc.ch1[i];
    circConv1dRelu(sc.ch2, 0, V2, weights, OFF_CW3, OFF_CB3, sc.ch3, V3);

    for (let c = 0; c < V3; c++) {
      sc.cmx3[c] = sc.ch3[c];
      sc.carg3[c] = 0;
      sc.cm3[c] = sc.ch3[c];
    }
    for (let s = 1; s < S; s++) {
      const off = s * V3;
      for (let c = 0; c < V3; c++) {
        const v = sc.ch3[off + c];
        sc.cm3[c] += v;
        if (v > sc.cmx3[c]) {
          sc.cmx3[c] = v;
          sc.carg3[c] = s;
        }
      }
    }
    for (let c = 0; c < V3; c++) {
      sc.vPool[c] = sc.cm3[c] * invS;
      sc.vPool[V3 + c] = sc.cmx3[c];
    }

    for (let h = 0; h < VHID; h++) {
      let sum = weights[OFF_CB_V1 + h];
      const wOff = OFF_CW_V1 + h * (2 * V3);
      for (let c = 0; c < 2 * V3; c++) sum += sc.vPool[c] * weights[wOff + c];
      sc.vHid[h] = sum > 0 ? sum : 0;
    }
    value = weights[OFF_CB_V2];
    for (let h = 0; h < VHID; h++) value += sc.vHid[h] * weights[OFF_CW_V2 + h];
  }

  return {
    logits: sc.logits,
    probs: sc.probs,
    logProbs: sc.logProbs,
    value,
    entropy,
  };
}

export function sampleAction(probs: FloatArray, rand: () => number): number {
  let u = rand();
  for (let a = 0; a < NUM_ACTIONS - 1; a++) {
    u -= probs[a];
    if (u <= 0) return a;
  }
  return NUM_ACTIONS - 1;
}

export function argmaxAction(logits: FloatArray): number {
  let best = 0;
  let bestV = logits[0];
  for (let a = 1; a < NUM_ACTIONS; a++) {
    if (logits[a] > bestV) {
      bestV = logits[a];
      best = a;
    }
  }
  return best;
}

export interface PpoStats {
  totalLoss: number;
  pgLoss: number;
  vfLoss: number;
  entropy: number;
  approxKl: number;
  clipFrac: number;
}

export function ppoMinibatchGrad(
  weights: FloatArray,
  gradOut: FloatArray,
  obsBatch: FloatArray,
  actBatch: Int32Array,
  oldLogpBatch: FloatArray,
  advBatch: FloatArray,
  retBatch: FloatArray,
  indices: Int32Array | number[],
  advMean: number,
  advStd: number,
  clipEps: number,
  vfCoef: number,
  entCoef: number,
  sc: ForwardScratch = defaultScratch,
  logitL2 = 0,
): PpoStats {
  gradOut.fill(0);
  const N = indices.length;
  const invN = 1 / Math.max(1, N);
  const invS = 1 / S;
  const invA = 1 / NUM_ACTIONS;

  let pgLossSum = 0;
  let vfLossSum = 0;
  let entSum = 0;
  let klSum = 0;
  let clipCount = 0;
  let logitRegSum = 0;

  for (let ii = 0; ii < N; ii++) {
    const idx = indices[ii];
    const obsOff = idx * OBS_DIM;
    const act = actBatch[idx];
    const oldLogp = oldLogpBatch[idx];
    const adv = (advBatch[idx] - advMean) / advStd;
    const ret = retBatch[idx];

    const fw = forwardSingle(weights, obsBatch, obsOff, sc, false);
    const newLogp = fw.logProbs[act];
    const logRatio = newLogp - oldLogp;
    const ratioClampedDiff = logRatio < -10 ? -10 : logRatio > 10 ? 10 : logRatio;
    const ratioInBounds = logRatio >= -10 && logRatio <= 10;
    const ratio = Math.exp(ratioClampedDiff);

    const surr1 = ratio * adv;
    const clippedRatio =
      ratio < 1 - clipEps ? 1 - clipEps : ratio > 1 + clipEps ? 1 + clipEps : ratio;
    const surr2 = clippedRatio * adv;
    const useSurr1 = surr1 <= surr2;

    if (!useSurr1) clipCount++;
    pgLossSum += -(useSurr1 ? surr1 : surr2);

    const diffV = fw.value - ret;
    vfLossSum += 0.5 * diffV * diffV;
    entSum += fw.entropy;
    klSum += ratio - 1 - logRatio;

    const dLossDLogp = useSurr1 && ratioInBounds ? -ratio * adv : 0;
    for (let a = 0; a < NUM_ACTIONS; a++) {
      const p = fw.probs[a];
      const indicator = a === act ? 1 : 0;
      const l = fw.logits[a];
      if (logitL2 > 0) logitRegSum += 0.5 * logitL2 * l * l * invA;
      sc.dLogits[a] =
        (dLossDLogp * (indicator - p) +
          entCoef * p * (fw.logProbs[a] + fw.entropy) +
          logitL2 * l * invA) *
        invN;
    }
    const dValue = vfCoef * diffV * invN;

    // ---- Actor Backprop ----
    sc.dAm4.fill(0);
    const dWait = sc.dLogits[16];
    gradOut[OFF_B_WAIT] += dWait;
    for (let c = 0; c < A3; c++) {
      gradOut[OFF_W_WAIT + c] += dWait * sc.am4[c];
      sc.dAm4[c] += dWait * weights[OFF_W_WAIT + c];
    }

    for (let s = 0; s < S; s++) {
      const dLog = sc.dLogits[s];
      gradOut[OFF_B_PI] += dLog;
      const off = s * A3;
      for (let c = 0; c < A3; c++) {
        gradOut[OFF_W_PI + c] += dLog * sc.ah4[off + c];
        sc.dAh4[off + c] = dLog * weights[OFF_W_PI + c] + sc.dAm4[c] * invS;
      }
    }

    // Residual split: ah4 = ar4 + ah3
    for (let i = 0; i < S * A3; i++) {
      sc.dAh3[i] = sc.dAh4[i];
      sc.dAr4[i] = sc.ar4[i] > 0 ? sc.dAh4[i] : 0;
    }

    circConv1dBackprop(sc.ah3, 0, A3, weights, OFF_AW4, OFF_AB4, sc.dAr4, A3, gradOut, sc.dAh3);

    for (let i = 0; i < S * A3; i++) {
      if (sc.ah3[i] <= 0) sc.dAh3[i] = 0;
    }

    sc.dAin3.fill(0);
    circConv1dBackprop(
      sc.ain3,
      0,
      A3_IN,
      weights,
      OFF_AW3,
      OFF_AB3,
      sc.dAh3,
      A3,
      gradOut,
      sc.dAin3,
    );

    sc.dActx.fill(0);
    for (let s = 0; s < S; s++) {
      const iOff = s * A3_IN;
      const hOff = s * A2;
      for (let c = 0; c < A2; c++) sc.dAh2[hOff + c] = sc.dAin3[iOff + c];
      for (let k = 0; k < ACTX; k++) sc.dActx[k] += sc.dAin3[iOff + A2 + k];
    }

    sc.dApool2.fill(0);
    for (let k = 0; k < ACTX; k++) {
      if (sc.actx[k] <= 0) continue;
      const dk = sc.dActx[k];
      if (dk === 0) continue;
      gradOut[OFF_AB_CTX + k] += dk;
      const wOff = OFF_AW_CTX + k * A2_POOL;
      for (let c = 0; c < A2_POOL; c++) {
        gradOut[wOff + c] += dk * sc.apool2[c];
        sc.dApool2[c] += dk * weights[wOff + c];
      }
    }
    for (let c = 0; c < A2; c++) {
      const dMean = sc.dApool2[c] * invS;
      for (let s = 0; s < S; s++) sc.dAh2[s * A2 + c] += dMean;
      sc.dAh2[sc.aarg2[c] * A2 + c] += sc.dApool2[A2 + c];
    }

    // Residual split: ah2 = ar2 + ah1
    for (let i = 0; i < S * A2; i++) {
      sc.dAh1[i] = sc.dAh2[i];
      sc.dAr2[i] = sc.ar2[i] > 0 ? sc.dAh2[i] : 0;
    }

    circConv1dBackprop(sc.ah1, 0, A1, weights, OFF_AW2, OFF_AB2, sc.dAr2, A2, gradOut, sc.dAh1);

    for (let i = 0; i < S * A1; i++) {
      if (sc.ah1[i] <= 0) sc.dAh1[i] = 0;
    }

    circConv1dBackprop(obsBatch, obsOff, C0, weights, OFF_AW1, OFF_AB1, sc.dAh1, A1, gradOut, null);

    // ---- Critic Backprop ----
    gradOut[OFF_CB_V2] += dValue;
    for (let h = 0; h < VHID; h++) {
      gradOut[OFF_CW_V2 + h] += dValue * sc.vHid[h];
      sc.dVHid[h] = sc.vHid[h] > 0 ? dValue * weights[OFF_CW_V2 + h] : 0;
    }

    sc.dVPool.fill(0);
    for (let h = 0; h < VHID; h++) {
      const dv = sc.dVHid[h];
      if (dv === 0) continue;
      gradOut[OFF_CB_V1 + h] += dv;
      const wOff = OFF_CW_V1 + h * (2 * V3);
      for (let c = 0; c < 2 * V3; c++) {
        gradOut[wOff + c] += dv * sc.vPool[c];
        sc.dVPool[c] += dv * weights[wOff + c];
      }
    }

    sc.dCh3.fill(0);
    for (let c = 0; c < V3; c++) {
      const dm = sc.dVPool[c] * invS;
      for (let s = 0; s < S; s++) sc.dCh3[s * V3 + c] += dm;
      sc.dCh3[sc.carg3[c] * V3 + c] += sc.dVPool[V3 + c];
    }
    for (let i = 0; i < S * V3; i++) {
      if (sc.ch3[i] <= 0) sc.dCh3[i] = 0;
    }

    sc.dCh2.fill(0);
    circConv1dBackprop(sc.ch2, 0, V2, weights, OFF_CW3, OFF_CB3, sc.dCh3, V3, gradOut, sc.dCh2);

    // Residual split: ch2 = cr2 + ch1
    for (let i = 0; i < S * V2; i++) {
      sc.dCh1[i] = sc.dCh2[i];
      sc.dCr2[i] = sc.cr2[i] > 0 ? sc.dCh2[i] : 0;
    }

    circConv1dBackprop(sc.ch1, 0, V1, weights, OFF_CW2, OFF_CB2, sc.dCr2, V2, gradOut, sc.dCh1);

    for (let i = 0; i < S * V1; i++) {
      if (sc.ch1[i] <= 0) sc.dCh1[i] = 0;
    }

    circConv1dBackprop(obsBatch, obsOff, C0, weights, OFF_CW1, OFF_CB1, sc.dCh1, V1, gradOut, null);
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

export interface AdamState {
  m: Float64Array;
  v: Float64Array;
  step: number;
}

export function createAdam(): AdamState {
  return {
    m: new Float64Array(PARAM_COUNT),
    v: new Float64Array(PARAM_COUNT),
    step: 0,
  };
}

export function adamStep(
  weights: Float32Array,
  grad: FloatArray,
  adam: AdamState,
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
  for (let i = ACTOR_PARAM_END; i < PARAM_COUNT; i++) {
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

  for (let i = 0; i < PARAM_COUNT; i++) {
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

export interface CheckpointMeta {
  iter: number;
  totalSteps: number;
  cadence: string;
  score?: number;
  eval?: unknown;
  savedAt: string;
}

export function saveCheckpoint(path: string, weights: Float32Array, meta: CheckpointMeta): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(
    path,
    JSON.stringify({
      paramCount: PARAM_COUNT,
      meta,
      weights: Array.from(weights),
    }),
  );
}

export function loadCheckpoint(path: string): { weights: Float32Array; meta: CheckpointMeta } {
  const raw = JSON.parse(readFileSync(path, 'utf8')) as {
    paramCount: number;
    meta: CheckpointMeta;
    weights: number[];
  };
  if (raw.paramCount !== PARAM_COUNT || raw.weights.length !== PARAM_COUNT) {
    throw new Error(
      `Checkpoint paramCount mismatch: got ${raw.weights.length}, expected ${PARAM_COUNT}`,
    );
  }
  return {
    weights: Float32Array.from(raw.weights),
    meta: raw.meta,
  };
}
