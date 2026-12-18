import { isMainThread, parentPort, workerData } from 'node:worker_threads';
import { makeSeeded } from '../scenarios.ts';
import { MACRO_NUM_ACTIONS } from './actions.ts';
import {
  createBattleAgentPair,
  randomCareerSpec,
  runEarnedRuleCareer,
  runMacroCareer,
  type BattleAgentPair,
  type MacroCadence,
  type MacroDevice,
  type MacroRewardShaping,
  type MacroSimMode,
} from './env.ts';
import { MACRO_PARAM_COUNT, createMacroScratch, ppoMacroMinibatchGrad } from './model.ts';
import { MACRO_OBS_DIM } from './obs.ts';
import { loadSurrogateCheckpoint } from './surrogate.ts';
import type { CultivationPath, SpiritRootId, WeaponKind } from '../../../src/core/data.ts';
import type { LifeMode } from '../../../src/core/life-mode.ts';

export interface MacroEvalTask {
  root: SpiritRootId;
  path: CultivationPath;
  starter: WeaponKind;
  device: MacroDevice;
  seed: number;
}

export interface MacroEvalResult {
  root: SpiritRootId;
  clearedNormal: number;
  wonTrial: boolean;
  runs: number;
  maxSameStage: number;
  stop: string;
}

if (!isMainThread && parentPort) {
  const {
    workerId,
    simMode,
    careersPerIter,
    surrogatePath,
    cadence,
    evalOnly,
    useStep1Move,
    useStep2Choice,
    lifeMode = 'normal',
    rewardShaping,
  } = workerData as {
    workerId: number;
    simMode: MacroSimMode;
    careersPerIter: number;
    surrogatePath: string;
    cadence: MacroCadence;
    evalOnly?: boolean;
    useStep1Move: boolean;
    useStep2Choice: boolean;
    lifeMode?: LifeMode;
    rewardShaping?: MacroRewardShaping;
  };

  const surrogateWeights =
    simMode === 'surrogate'
      ? Float64Array.from(loadSurrogateCheckpoint(surrogatePath).weights)
      : undefined;
  const agents: BattleAgentPair | undefined =
    simMode === 'real' ? createBattleAgentPair({ useStep1Move, useStep2Choice }) : undefined;

  const actionRand = makeSeeded(20261210 + workerId * 7919);
  const shuffleRand = makeSeeded(918273 + workerId * 3571);
  const sc = createMacroScratch();

  const w64 = new Float64Array(MACRO_PARAM_COUNT);
  const grad64 = new Float64Array(MACRO_PARAM_COUNT);
  const gradOut = new Float32Array(MACRO_PARAM_COUNT);

  let cap = 2048;
  let obs = new Float64Array(cap * MACRO_OBS_DIM);
  let masks = new Uint8Array(cap * MACRO_NUM_ACTIONS);
  let act = new Int32Array(cap);
  let oldLogp = new Float64Array(cap);
  let adv = new Float64Array(cap);
  let ret = new Float64Array(cap);
  let perm = new Int32Array(cap);
  let count = 0;
  let careerIndex = 0;

  function ensureCap(needed: number): void {
    if (needed <= cap) return;
    const nextCap = Math.max(needed, cap * 2);
    const nextObs = new Float64Array(nextCap * MACRO_OBS_DIM);
    nextObs.set(obs.subarray(0, count * MACRO_OBS_DIM));
    obs = nextObs;

    const nextMasks = new Uint8Array(nextCap * MACRO_NUM_ACTIONS);
    nextMasks.set(masks.subarray(0, count * MACRO_NUM_ACTIONS));
    masks = nextMasks;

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
        | { type: 'rollout'; weights: Float32Array; gamma: number; gaeLambda: number }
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
            tasks: MacroEvalTask[];
            weights: Float32Array | null;
            profile?: 'bare' | 'earned';
            evalSimMode?: MacroSimMode;
          },
    ) => {
      if (msg.type === 'eval') {
        const mode: MacroSimMode = msg.evalSimMode ?? simMode;
        const evalAgents =
          mode === 'real'
            ? (agents ?? createBattleAgentPair({ useStep1Move, useStep2Choice }))
            : undefined;
        const results: MacroEvalResult[] = msg.tasks.map((t) => {
          if (!msg.weights) {
            const r = runEarnedRuleCareer({
              simMode: mode,
              root: t.root,
              path: t.path,
              starter: t.starter,
              device: t.device,
              seed: t.seed,
              lifeMode,
              profile: msg.profile ?? 'earned',
              surrogateWeights,
              agents: evalAgents,
              cadence,
            });
            return {
              root: r.root,
              clearedNormal: r.clearedNormal,
              wonTrial: r.wonTrial,
              runs: r.runs,
              maxSameStage: r.maxSameStage,
              stop: r.stop,
            };
          }
          const r = runMacroCareer({
            simMode: mode,
            root: t.root,
            path: t.path,
            starter: t.starter,
            device: t.device,
            seed: t.seed,
            lifeMode,
            weights: msg.weights,
            deterministic: true,
            surrogateWeights,
            agents: evalAgents,
            cadence,
            recordTrajectory: false,
          });
          return {
            root: r.root,
            clearedNormal: r.clearedNormal,
            wonTrial: r.wonTrial,
            runs: r.runs,
            maxSameStage: r.maxSameStage,
            stop: r.stop,
          };
        });
        parentPort!.postMessage({ type: 'eval', results });
        return;
      }

      if (msg.type === 'rollout') {
        if (evalOnly) throw new Error('evalOnly worker received rollout');
        for (let i = 0; i < MACRO_PARAM_COUNT; i++) w64[i] = msg.weights[i];
        count = 0;
        let careers = 0;
        let trialWins = 0;
        let clearedSum = 0;
        let sixClearCount = 0;
        let returnSum = 0;
        let runsSum = 0;
        let advSum = 0;
        let advSqSum = 0;

        for (let e = 0; e < careersPerIter; e++) {
          careerIndex++;
          const seed = 1_000_000 + workerId * 100_000 + careerIndex;
          const spec = randomCareerSpec(seed * 7 + e * 31);
          const res = runMacroCareer({
            simMode,
            root: spec.root,
            path: spec.path,
            starter: spec.starter,
            device: spec.device,
            seed,
            lifeMode,
            weights: w64,
            deterministic: false,
            surrogateWeights,
            agents,
            cadence,
            gamma: msg.gamma,
            gaeLambda: msg.gaeLambda,
            rand: actionRand,
            recordTrajectory: true,
            rewardShaping,
          });
          careers++;
          if (res.wonTrial) trialWins++;
          if (res.clearedNormal >= 6) sixClearCount++;
          clearedSum += res.clearedNormal;
          returnSum += res.returnSum;
          runsSum += res.runs;

          if (res.count === 0) continue;
          ensureCap(count + res.count);
          for (let t = 0; t < res.count; t++) {
            const idx = count++;
            obs.set(res.obs[t], idx * MACRO_OBS_DIM);
            masks.set(res.masks[t], idx * MACRO_NUM_ACTIONS);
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
          count,
          advSum,
          advSqSum,
          careers,
          trialWins,
          sixClearCount,
          clearedSum,
          returnSum,
          runsSum,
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
        const start = Math.floor((msg.mbIdx * count) / msg.mbCount);
        const end = Math.floor(((msg.mbIdx + 1) * count) / msg.mbCount);
        const slice = perm.subarray(start, end);
        const stats = ppoMacroMinibatchGrad(
          msg.weights,
          grad64,
          obs,
          masks,
          act,
          oldLogp,
          adv,
          ret,
          slice,
          msg.advMean,
          msg.advStd,
          msg.clipEps,
          msg.vfCoef,
          msg.entCoef,
          sc,
          msg.logitL2 ?? 0,
        );
        for (let i = 0; i < MACRO_PARAM_COUNT; i++) gradOut[i] = grad64[i];
        parentPort!.postMessage({
          type: 'grad',
          grad: gradOut,
          n: slice.length,
          ...stats,
        });
      }
    },
  );
}
