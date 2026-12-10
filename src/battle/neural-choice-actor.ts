import {
  CARD_DIM,
  CHOICE_OBS_DIM,
  GLOBAL_DIM,
  MAX_CARDS,
  NUM_ACTIONS,
} from './neural-choice-observation.ts';

const IN_CARD = CARD_DIM + GLOBAL_DIM;
const H1 = 96;
const H2 = 64;
const H2_POOL = 2 * H2;
const CTX = 32;
const H3_IN = H2 + CTX;
const H3 = 48;
const RHID = 48;
const RIN = GLOBAL_DIM + H2_POOL;

const OFF_AW1 = 0;
const OFF_AB1 = OFF_AW1 + H1 * IN_CARD;
const OFF_AW2 = OFF_AB1 + H1;
const OFF_AB2 = OFF_AW2 + H2 * H1;
const OFF_AW_CTX = OFF_AB2 + H2;
const OFF_AB_CTX = OFF_AW_CTX + CTX * H2_POOL;
const OFF_AW3 = OFF_AB_CTX + CTX;
const OFF_AB3 = OFF_AW3 + H3 * H3_IN;
const OFF_W_PI = OFF_AB3 + H3;
const OFF_B_PI = OFF_W_PI + H3;
const OFF_AWR1 = OFF_B_PI + 1;
const OFF_ABR1 = OFF_AWR1 + RHID * RIN;
const OFF_W_R2 = OFF_ABR1 + RHID;
const OFF_B_R2 = OFF_W_R2 + RHID;
export const CHOICE_ACTOR_COUNT = OFF_B_R2 + 1;

/** 只读 Actor，输出包含非法卡片的 -1e9 掩码，暂存区仅分配一次。 */
export function createChoiceActor(weights: Readonly<Float32Array>) {
  if (weights.length !== CHOICE_ACTOR_COUNT || !weights.every(Number.isFinite)) {
    throw new Error('选技策略权重无效');
  }
  const sc = {
    inCard: new Float64Array(MAX_CARDS * IN_CARD),
    ah1: new Float64Array(MAX_CARDS * H1),
    ah2: new Float64Array(MAX_CARDS * H2),
    apool: new Float64Array(H2_POOL),
    actx: new Float64Array(CTX),
    ain3: new Float64Array(MAX_CARDS * H3_IN),
    rin: new Float64Array(RIN),
    logits: new Float64Array(NUM_ACTIONS),
  };
  return (obs: Float32Array, numCards: number, canReroll: boolean): Float64Array => {
    if (
      obs.length !== CHOICE_OBS_DIM ||
      !obs.every(Number.isFinite) ||
      !Number.isInteger(numCards) ||
      numCards < 0 ||
      numCards > MAX_CARDS
    ) {
      throw new Error('选技策略观测无效');
    }
    const nC = numCards;
    for (let i = 0; i < nC; i++) {
      const dst = i * IN_CARD;
      const cSrc = GLOBAL_DIM + i * CARD_DIM;
      for (let k = 0; k < CARD_DIM; k++) sc.inCard[dst + k] = obs[cSrc + k];
      for (let k = 0; k < GLOBAL_DIM; k++) sc.inCard[dst + CARD_DIM + k] = obs[k];
    }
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
    if (nC > 0) {
      const invC = 1 / nC;
      for (let c = 0; c < H2; c++) {
        let sum = 0;
        let mx = -Infinity;
        for (let i = 0; i < nC; i++) {
          const v = sc.ah2[i * H2 + c];
          sum += v;
          if (v > mx) mx = v;
        }
        sc.apool[c] = sum * invC;
        sc.apool[H2 + c] = mx;
      }
    } else {
      sc.apool.fill(0);
    }
    for (let k = 0; k < CTX; k++) {
      let sum = weights[OFF_AB_CTX + k];
      const wOff = OFF_AW_CTX + k * H2_POOL;
      for (let c = 0; c < H2_POOL; c++) sum += sc.apool[c] * weights[wOff + c];
      sc.actx[k] = sum > 0 ? sum : 0;
    }
    sc.logits.fill(-1e9);
    for (let i = 0; i < nC; i++) {
      const in3Off = i * H3_IN;
      const h2Off = i * H2;
      for (let c = 0; c < H2; c++) sc.ain3[in3Off + c] = sc.ah2[h2Off + c];
      for (let c = 0; c < CTX; c++) sc.ain3[in3Off + H2 + c] = sc.actx[c];
      let logit = weights[OFF_B_PI];
      for (let o = 0; o < H3; o++) {
        let sum = weights[OFF_AB3 + o];
        const wOff = OFF_AW3 + o * H3_IN;
        for (let k = 0; k < H3_IN; k++) sum += sc.ain3[in3Off + k] * weights[wOff + k];
        const act = sum > 0 ? sum : 0;
        logit += act * weights[OFF_W_PI + o];
      }
      sc.logits[i] = logit;
    }
    if (canReroll) {
      for (let k = 0; k < GLOBAL_DIM; k++) sc.rin[k] = obs[k];
      for (let k = 0; k < H2_POOL; k++) sc.rin[GLOBAL_DIM + k] = sc.apool[k];
      let rLogit = weights[OFF_B_R2];
      for (let o = 0; o < RHID; o++) {
        let sum = weights[OFF_ABR1 + o];
        const wOff = OFF_AWR1 + o * RIN;
        for (let k = 0; k < RIN; k++) sum += sc.rin[k] * weights[wOff + k];
        const act = sum > 0 ? sum : 0;
        rLogit += act * weights[OFF_W_R2 + o];
      }
      sc.logits[3] = rLogit;
    }
    return sc.logits;
  };
}
