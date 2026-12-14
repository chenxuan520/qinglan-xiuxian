import { isMainThread, parentPort, workerData } from 'node:worker_threads';
import { runEvalTask, type EvalTask } from './eval-runner.ts';
import {
  PARAM_COUNT,
  createForwardScratch,
  forwardSingle,
  ppoMinibatchGrad,
  sampleAction,
} from './model.ts';
import { OBS_DIM } from './observation.ts';
import { BattleEnv, makeSeeded, type Cadence, type Mode } from './scenarios.ts';

if (!isMainThread && parentPort) {
  const { workerId, mode, slot, cadence, maxHorizon, evalOnly } = workerData as {
    workerId: number;
    mode: Mode;
    slot: number;
    cadence: Cadence;
    maxHorizon: number;
    evalOnly?: boolean;
  };

  const env = evalOnly ? null : new BattleEnv(mode, slot, cadence);
  let episodeIndex = 1;
  if (env) env.reset(100_000 + workerId * 100_000 + episodeIndex);

  const actionRand = makeSeeded(20261209 + workerId * 7919);
  const shuffleRand = makeSeeded(918273 + workerId * 3571);
  const sc = createForwardScratch();

  const w64 = new Float64Array(PARAM_COUNT);
  const obs = new Float64Array(maxHorizon * OBS_DIM);
  const obsSingle64 = new Float64Array(OBS_DIM);
  const act = new Int32Array(maxHorizon);
  const oldLogp = new Float64Array(maxHorizon);
  const val = new Float64Array(maxHorizon);
  const rew = new Float64Array(maxHorizon);
  const done = new Uint8Array(maxHorizon);
  const ret = new Float64Array(maxHorizon);
  const adv = new Float64Array(maxHorizon);
  const perm = new Int32Array(maxHorizon);
  const grad64 = new Float64Array(PARAM_COUNT);
  const gradOut = new Float32Array(PARAM_COUNT);

  let curHorizon = maxHorizon;
  let epReturn = 0;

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
            horizon: number;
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
            weights: Float32Array | null;
            tasks: EvalTask[];
          },
    ) => {
      if (msg.type === 'eval') {
        const results = msg.tasks.map((task) => runEvalTask(task, msg.weights));
        parentPort!.postMessage({ type: 'eval', results });
        return;
      }

      if (msg.type === 'rollout') {
        if (!env) throw new Error('evalOnly worker received rollout');
        const T = Math.min(msg.horizon, maxHorizon);
        for (let i = 0; i < PARAM_COUNT; i++) w64[i] = msg.weights[i];
        curHorizon = T;
        let episodes = 0;
        let wins = 0;
        let returnSum = 0;
        let timeSum = 0;
        let roundSum = 0;
        let bossesSum = 0;
        let waitActions = 0;
        let lastDone = false;

        for (let t = 0; t < T; t++) {
          obs.set(env.obs, t * OBS_DIM);
          const fw = forwardSingle(w64, obs, t * OBS_DIM, sc, false);
          const a = sampleAction(fw.probs, actionRand);
          if (a === 16) waitActions++;
          act[t] = a;
          oldLogp[t] = fw.logProbs[a];
          val[t] = fw.value;

          const out = env.step(a);
          rew[t] = out.reward;
          done[t] = out.done ? 1 : 0;
          epReturn += out.reward;
          bossesSum += out.bossesKilled;
          lastDone = out.done;

          if (out.done) {
            episodes++;
            if (out.won) wins++;
            returnSum += epReturn;
            timeSum += out.time;
            roundSum += out.endlessRound;
            epReturn = 0;
            episodeIndex++;
            env.reset(100_000 + workerId * 100_000 + episodeIndex);
          }
        }

        let nextVal = 0;
        if (!lastDone) {
          obsSingle64.set(env.obs);
          nextVal = forwardSingle(w64, obsSingle64, 0, sc, false).value;
        }
        let gae = 0;
        let advSum = 0;
        let advSqSum = 0;
        for (let t = T - 1; t >= 0; t--) {
          const nonTerm = done[t] ? 0 : 1;
          const delta = rew[t] + msg.gamma * nextVal * nonTerm - val[t];
          gae = delta + msg.gamma * msg.gaeLambda * nonTerm * gae;
          adv[t] = gae;
          ret[t] = gae + val[t];
          nextVal = val[t];
          advSum += gae;
          advSqSum += gae * gae;
        }

        parentPort!.postMessage({
          type: 'rollout',
          mode,
          count: T,
          advSum,
          advSqSum,
          episodes,
          wins,
          returnSum,
          timeSum,
          roundSum,
          bossesSum,
          waitActions,
        });
        return;
      }

      if (msg.type === 'grad') {
        if (msg.shuffle) shufflePerm(curHorizon);
        for (let i = 0; i < PARAM_COUNT; i++) w64[i] = msg.weights[i];
        const start = Math.floor((msg.mbIdx * curHorizon) / msg.mbCount);
        const end = Math.floor(((msg.mbIdx + 1) * curHorizon) / msg.mbCount);
        const indices = perm.subarray(start, end);
        const stats = ppoMinibatchGrad(
          w64,
          grad64,
          obs,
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
        for (let i = 0; i < PARAM_COUNT; i++) gradOut[i] = grad64[i];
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
