import { isMainThread, parentPort, workerData } from 'node:worker_threads';
import { makeSeeded } from '../scenarios.ts';
import { CHOICE_PARAM_COUNT, createChoiceScratch, ppoChoiceMinibatchGrad } from './model.ts';
import { CHOICE_OBS_DIM } from './obs.ts';
import { runChoiceEvalTask, type ChoiceEvalTask } from './eval-runner.ts';
import { createMover, runChoiceEpisode, type ChoiceMode, type MoverKind } from './scenarios.ts';

if (!isMainThread && parentPort) {
  const { workerId, mode, slot, moverKind, episodesPerIter, evalOnly } = workerData as {
    workerId: number;
    mode: ChoiceMode;
    slot: number;
    moverKind: MoverKind;
    episodesPerIter: number;
    evalOnly?: boolean;
  };

  const mover = createMover(moverKind);
  const actionRand = makeSeeded(20261210 + workerId * 7919);
  const shuffleRand = makeSeeded(918273 + workerId * 3571);
  const sc = createChoiceScratch();

  const w64 = new Float64Array(CHOICE_PARAM_COUNT);
  const grad64 = new Float64Array(CHOICE_PARAM_COUNT);
  const gradOut = new Float32Array(CHOICE_PARAM_COUNT);

  let cap = 2048;
  let obs = new Float64Array(cap * CHOICE_OBS_DIM);
  let numCardsArr = new Uint8Array(cap);
  let canRerollArr = new Uint8Array(cap);
  let act = new Int32Array(cap);
  let oldLogp = new Float64Array(cap);
  let adv = new Float64Array(cap);
  let ret = new Float64Array(cap);
  let perm = new Int32Array(cap);
  let count = 0;
  let episodeIndex = 0;

  function ensureCap(needed: number): void {
    if (needed <= cap) return;
    const nextCap = Math.max(needed, cap * 2);
    const nextObs = new Float64Array(nextCap * CHOICE_OBS_DIM);
    nextObs.set(obs.subarray(0, count * CHOICE_OBS_DIM));
    obs = nextObs;

    const growU8 = (src: Uint8Array) => {
      const dst = new Uint8Array(nextCap);
      dst.set(src.subarray(0, count));
      return dst;
    };
    const growI32 = (src: Int32Array) => {
      const dst = new Int32Array(nextCap);
      dst.set(src.subarray(0, count));
      return dst;
    };
    const growF64 = (src: Float64Array) => {
      const dst = new Float64Array(nextCap);
      dst.set(src.subarray(0, count));
      return dst;
    };

    numCardsArr = growU8(numCardsArr);
    canRerollArr = growU8(canRerollArr);
    act = growI32(act);
    oldLogp = growF64(oldLogp);
    adv = growF64(adv);
    ret = growF64(ret);
    perm = new Int32Array(nextCap);
    cap = nextCap;
  }

  function shufflePerm(n: number): void {
    for (let i = 0; i < n; i++) perm[i] = i;
    for (let i = n - 1; i > 0; i--) {
      const j = Math.floor(shuffleRand() * (i + 1));
      const tmp = perm[i];
      perm[i] = perm[j];
      perm[j] = tmp;
    }
  }

  parentPort.on(
    'message',
    (
      msg:
        | {
            type: 'rollout';
            weights: Float32Array;
            gamma: number;
            gaeLambda: number;
          }
        | {
            type: 'grad';
            weights: Float32Array;
            shuffle: boolean;
            mbIdx: number;
            mbCount: number;
            advMean: number;
            advStd: number;
            clipEps: number;
            vfCoef: number;
            entCoef: number;
            logitL2?: number;
          }
        | {
            type: 'eval';
            moverKind: MoverKind;
            weights: Float32Array | null;
            tasks: ChoiceEvalTask[];
          },
    ) => {
      if (msg.type === 'eval') {
        const results = msg.tasks.map((task) =>
          runChoiceEvalTask(task, msg.moverKind, msg.weights),
        );
        parentPort!.postMessage({ type: 'eval', results });
        return;
      }

      if (msg.type === 'rollout') {
        if (evalOnly) throw new Error('evalOnly worker received rollout');
        for (let i = 0; i < CHOICE_PARAM_COUNT; i++) w64[i] = msg.weights[i];
        count = 0;
        let episodes = 0;
        let wins = 0;
        let returnSum = 0;
        let timeSum = 0;
        let rerollsUsed = 0;
        let evolutions = 0;
        let kingsSum = 0;
        let advSum = 0;
        let advSqSum = 0;

        for (let e = 0; e < episodesPerIter; e++) {
          episodeIndex++;
          // Strictly >= 1_000_000 seeds so held-out eval seeds (<= ~1000) never collide
          const epSeed = 1_000_000 + workerId * 100_000 + episodeIndex;
          const res = runChoiceEpisode({
            mode,
            slot,
            seed: epSeed,
            mover,
            isStep1Mover: moverKind === 'step1',
            weights: w64,
            gamma: msg.gamma,
            gaeLambda: msg.gaeLambda,
            rand: actionRand,
          });
          episodes++;
          if (res.won) wins++;
          returnSum += res.returnSum;
          timeSum += res.time;
          rerollsUsed += res.rerollsUsed;
          evolutions += res.evolutions;
          kingsSum += res.trialKings;

          if (res.count === 0) continue;
          ensureCap(count + res.count);
          for (let t = 0; t < res.count; t++) {
            const idx = count++;
            obs.set(res.obs[t], idx * CHOICE_OBS_DIM);
            numCardsArr[idx] = res.numCards[t];
            canRerollArr[idx] = res.canReroll[t] ? 1 : 0;
            act[idx] = res.act[t];
            oldLogp[idx] = res.oldLogp[t];
            ret[idx] = res.ret[t];
            const g = res.adv[t];
            adv[idx] = g;
            advSum += g;
            advSqSum += g * g;
          }
        }

        parentPort!.postMessage({
          type: 'rollout',
          mode,
          moverKind,
          count,
          advSum,
          advSqSum,
          episodes,
          wins,
          returnSum,
          timeSum,
          rerollsUsed,
          evolutions,
          kingsSum,
        });
        return;
      }

      if (msg.type === 'grad') {
        if (count === 0) {
          gradOut.fill(0);
          parentPort!.postMessage({
            type: 'grad',
            grad: gradOut,
            n: 0,
            totalLoss: 0,
            pgLoss: 0,
            vfLoss: 0,
            entropy: 0,
            approxKl: 0,
            clipFrac: 0,
          });
          return;
        }
        if (msg.shuffle) shufflePerm(count);
        for (let i = 0; i < CHOICE_PARAM_COUNT; i++) w64[i] = msg.weights[i];
        const start = Math.floor((msg.mbIdx * count) / msg.mbCount);
        const end = Math.floor(((msg.mbIdx + 1) * count) / msg.mbCount);
        const indices = perm.subarray(start, end);
        const stats = ppoChoiceMinibatchGrad(
          w64,
          grad64,
          obs,
          numCardsArr,
          canRerollArr,
          act,
          oldLogp,
          adv,
          ret,
          indices,
          msg.advMean,
          msg.advStd,
          msg.clipEps,
          msg.vfCoef,
          msg.entCoef,
          sc,
          msg.logitL2 ?? 0,
        );
        for (let i = 0; i < CHOICE_PARAM_COUNT; i++) gradOut[i] = grad64[i];
        parentPort!.postMessage({
          type: 'grad',
          grad: gradOut,
          n: indices.length,
          ...stats,
        });
      }
    },
  );
}
