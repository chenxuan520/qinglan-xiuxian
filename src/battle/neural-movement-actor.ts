import { IN_CHANNELS, NUM_ACTIONS, NUM_SECTORS, OBS_DIM } from './neural-observation.ts';

const S = NUM_SECTORS;
const C0 = IN_CHANNELS;
const A1 = 64;
const A2 = 64;
const A2_POOL = 2 * A2;
const ACTX = 32;
const A3_IN = A2 + ACTX;
const A3 = 48;

const OFF_AW1 = 0;
const OFF_AB1 = OFF_AW1 + A1 * 3 * C0;
const OFF_AW2 = OFF_AB1 + A1;
const OFF_AB2 = OFF_AW2 + A2 * 3 * A1;
const OFF_AW_CTX = OFF_AB2 + A2;
const OFF_AB_CTX = OFF_AW_CTX + ACTX * A2_POOL;
const OFF_AW3 = OFF_AB_CTX + ACTX;
const OFF_AB3 = OFF_AW3 + A3 * 3 * A3_IN;
const OFF_AW4 = OFF_AB3 + A3;
const OFF_AB4 = OFF_AW4 + A3 * 3 * A3;
const OFF_W_PI = OFF_AB4 + A3;
const OFF_B_PI = OFF_W_PI + A3;
const OFF_W_WAIT = OFF_B_PI + 1;
const OFF_B_WAIT = OFF_W_WAIT + A3;
export const MOVEMENT_ACTOR_COUNT = OFF_B_WAIT + 1;

type FloatArray = Float32Array | Float64Array;

function circConv1dRelu(
  inp: FloatArray,
  inC: number,
  w: Readonly<Float32Array>,
  wOff: number,
  bOff: number,
  out: Float64Array,
  outC: number,
): void {
  for (let s = 0; s < S; s++) {
    const sm = (s + 15) & 15;
    const sp = (s + 1) & 15;
    const inM = sm * inC;
    const in0 = s * inC;
    const inP = sp * inC;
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

/** 只读 Actor，Float64 暂存区保持原前向计算顺序；返回数组在下次调用时复用。 */
export function createMovementActor(weights: Readonly<Float32Array>) {
  if (weights.length !== MOVEMENT_ACTOR_COUNT || !weights.every(Number.isFinite)) {
    throw new Error('走位策略权重无效');
  }
  const sc = {
    ah1: new Float64Array(S * A1),
    ar2: new Float64Array(S * A2),
    ah2: new Float64Array(S * A2),
    am2: new Float64Array(A2),
    amx2: new Float64Array(A2),
    apool2: new Float64Array(A2_POOL),
    actx: new Float64Array(ACTX),
    ain3: new Float64Array(S * A3_IN),
    ah3: new Float64Array(S * A3),
    ar4: new Float64Array(S * A3),
    ah4: new Float64Array(S * A3),
    am4: new Float64Array(A3),
    logits: new Float64Array(NUM_ACTIONS),
  };
  return (obs: Float32Array): Float64Array => {
    if (obs.length !== OBS_DIM || !obs.every(Number.isFinite)) {
      throw new Error('走位策略观测无效');
    }
    const invS = 1 / S;
    circConv1dRelu(obs, C0, weights, OFF_AW1, OFF_AB1, sc.ah1, A1);
    circConv1dRelu(sc.ah1, A1, weights, OFF_AW2, OFF_AB2, sc.ar2, A2);
    sc.am2.fill(0);
    sc.amx2.fill(-1e30);
    for (let s = 0; s < S; s++) {
      const off = s * A2;
      for (let c = 0; c < A2; c++) {
        const v = sc.ar2[off + c] + sc.ah1[off + c];
        sc.ah2[off + c] = v;
        sc.am2[c] += v;
        if (v > sc.amx2[c]) sc.amx2[c] = v;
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
    circConv1dRelu(sc.ain3, A3_IN, weights, OFF_AW3, OFF_AB3, sc.ah3, A3);
    circConv1dRelu(sc.ah3, A3, weights, OFF_AW4, OFF_AB4, sc.ar4, A3);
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
    return sc.logits;
  };
}
