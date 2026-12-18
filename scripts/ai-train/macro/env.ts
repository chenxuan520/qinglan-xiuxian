import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  autoplayChoice,
  autoplayInput,
  autoplayMoveInterval,
} from '../../../src/battle/autoplay.ts';
import { Game } from '../../../src/battle/game.ts';
import { battleViewport } from '../../../src/battle/view-scale.ts';
import {
  CULTIVATION_PATHS,
  FINAL_TRIAL_STAGE,
  REALM_LIFESPANS,
  ROOT_STARTERS,
  SPIRIT_ROOTS,
  STAGE_YEARS_PER_MINUTE,
  STAGES,
  TRIAL_BOSS_STAGES,
  allowsSchool,
  cultivationRate,
  rootElementsFor,
  treasure,
  type CultivationPath,
  type SpiritRootId,
  type WeaponKind,
} from '../../../src/core/data.ts';
import { isExtremeLife, minimumDifficulty, type LifeMode } from '../../../src/core/life-mode.ts';
import {
  bossCultivationReward,
  completeTribulation,
  cultivationReward,
  dropArtifacts,
  forge,
  freshSave,
  lifespanInfo,
  readSave,
  realmInfo,
  settleRun,
  train,
  trainingYears,
  tribulationDue,
  type SaveData,
} from '../../../src/core/progress.ts';
import { bossCurio } from '../../../src/items/curio-data.ts';
import { medicineEffects, medicineLoot } from '../../../src/items/medicine-data.ts';
import {
  resolveActivity,
  sectDues,
  sectDuesPending,
  settleSectDues,
} from '../../../src/town/mortal.ts';
import { CHOICE_OBS_DIM, encodeChoiceObservation } from '../choice/obs.ts';
import {
  argmaxMaskedAction,
  createChoiceScratch,
  forwardChoiceSingle,
  loadChoiceCheckpoint,
} from '../choice/model.ts';
import { OBS_DIM, actionToVector, encodeObservation } from '../observation.ts';
import { argmaxAction, createForwardScratch, forwardSingle, loadCheckpoint } from '../model.ts';
import { makeSeeded, withRandom } from '../scenarios.ts';
import {
  ACT_FIGHT_BASE,
  MACRO_NUM_ACTIONS,
  createMacroCycleState,
  executeMacroPrepAction,
  resetCycleAfterBattle,
  resolveFightAction,
  computeMacroLegalMask,
} from './actions.ts';
import {
  MACRO_PARAM_COUNT,
  argmaxMaskedMacroAction,
  createMacroScratch,
  forwardMacroSingle,
  sampleMaskedMacroAction,
} from './model.ts';
import { MACRO_OBS_DIM, encodeMacroObservation } from './obs.ts';
import {
  SURROGATE_IN_DIM,
  createSurrogateScratch,
  encodeSurrogateInput,
  predictBattleOutcome,
} from './surrogate.ts';

export type MacroSimMode = 'surrogate' | 'real';
export type MacroDevice = 'phone' | 'desktop';
export type MacroCadence = 'adaptive' | 'fixed4';

const REPO_ROOT = resolve(fileURLToPath(new URL('../../..', import.meta.url)));
export const DEFAULT_STEP1_WEIGHTS_PATH = resolve(
  REPO_ROOT,
  'artifacts/ai-train/step1-movement-best.json',
);
export const DEFAULT_STEP2_WEIGHTS_PATH = resolve(REPO_ROOT, 'artifacts/ai-train/choice/best.json');

const STAGE_FIRST_CLEAR_REWARDS = [3, 4, 5, 7, 9, 12];
const TRIAL_CLEAR_REWARD = 25;

// Calibrated from Step 1 full 1,004-task evaluation (R1..9 = 100%, R10..12 drops off)
const SURROGATE_TRIBULATION_WIN_PROB = [1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 0.2, 0.05, 0];

// Measured real-engine non-boss combatCultivation per kill (normal + 4x elite) across S0..S6
const SURROGATE_NON_BOSS_CULT_PER_KILL = [0.29, 2.03, 3.27, 6.22, 11.95, 21.26, 28.05];

export interface BattleAgentPair {
  stepMove(g: Game): { x: number; y: number };
  resetMove(): void;
  applyChoices(g: Game): void;
}

let cachedStep1: Float64Array | null = null;
let cachedStep2: Float64Array | null = null;

export function createBattleAgentPair(opts: {
  useStep1Move: boolean;
  useStep2Choice: boolean;
  step1Path?: string;
  step2Path?: string;
}): BattleAgentPair {
  let step1Weights: Float64Array | null = null;
  if (opts.useStep1Move) {
    if (!cachedStep1 || opts.step1Path) {
      const p = opts.step1Path ?? DEFAULT_STEP1_WEIGHTS_PATH;
      const loaded = Float64Array.from(loadCheckpoint(p).weights);
      if (!opts.step1Path) cachedStep1 = loaded;
      step1Weights = loaded;
    } else {
      step1Weights = cachedStep1;
    }
  }

  let step2Weights: Float64Array | null = null;
  if (opts.useStep2Choice) {
    if (!cachedStep2 || opts.step2Path) {
      const p = opts.step2Path ?? DEFAULT_STEP2_WEIGHTS_PATH;
      const loaded = Float64Array.from(loadChoiceCheckpoint(p).weights);
      if (!opts.step2Path) cachedStep2 = loaded;
      step2Weights = loaded;
    } else {
      step2Weights = cachedStep2;
    }
  }

  const moveScratch = createForwardScratch();
  const moveObs = new Float32Array(OBS_DIM);
  let prevMove = 16;

  const choiceScratch = createChoiceScratch();
  const choiceObs = new Float32Array(CHOICE_OBS_DIM);

  return {
    stepMove(g: Game) {
      if (!step1Weights) return autoplayInput(g);
      encodeObservation(g, prevMove, moveObs);
      const fw = forwardSingle(step1Weights, moveObs, 0, moveScratch, true);
      prevMove = argmaxAction(fw.logits);
      return actionToVector(prevMove);
    },
    resetMove() {
      prevMove = 16;
    },
    applyChoices(g: Game) {
      for (let guard = 0; g.state === 'upgrade' && guard < 200; guard++) {
        if (!step2Weights) {
          const ch = autoplayChoice(g);
          if (!ch) break;
          if (ch.reroll) g.reroll();
          else g.choose(ch.index);
        } else {
          if (g.choices.length === 0) break;
          if (g.choices.length === 1 && g.rerolls === 0) {
            g.choose(0);
            continue;
          }
          const enc = encodeChoiceObservation(g, choiceObs);
          const fw = forwardChoiceSingle(
            step2Weights,
            enc.obs,
            0,
            enc.numCards,
            enc.canReroll,
            choiceScratch,
            true,
          );
          const a = argmaxMaskedAction(fw.logits, enc.numCards, enc.canReroll);
          if (a === 3) g.reroll();
          else g.choose(a);
        }
      }
    },
  };
}

export function buildInitialCareerSave(
  root: SpiritRootId,
  path: CultivationPath,
  starter: WeaponKind,
  seed: number,
  lifeMode: LifeMode = 'normal',
): SaveData {
  const element = treasure(starter).element;
  const elements = rootElementsFor(root, [element], makeSeeded(seed * 913));
  const pool =
    path === 'dual'
      ? Object.values(ROOT_STARTERS).flat()
      : Object.values(ROOT_STARTERS).map((pair) => pair[path === 'demonic' ? 1 : 0]);
  const save = withRandom(makeSeeded(seed * 4153), () =>
    freshSave(
      root,
      elements,
      path,
      root === 'none'
        ? () => (pool.indexOf(starter) + 0.1) / pool.length
        : makeSeeded(seed * 104729),
    ),
  );
  if (save.starter !== starter && path === 'dual' && save.artifacts.includes(starter)) {
    save.starter = starter;
  }
  save.lifeMode = lifeMode;
  save.difficulty = minimumDifficulty(save);
  save.autoplay = true;
  const loaded = readSave(JSON.stringify(save), makeSeeded(seed));
  return loaded.status === 'ok' ? loaded.save : save;
}

const WEIGHTED_ROOTS: SpiritRootId[] = [
  'heaven',
  'variant',
  'dual',
  'dual',
  'triple',
  'triple',
  'quad',
  'quad',
  'quad',
  'five',
  'five',
  'five',
  'five',
  'none',
  'none',
  'none',
  'none',
  'none',
];

export function mixSeed(seed: number): number {
  let h = (seed ^ 0x9e3779b9) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35) >>> 0;
  return (h ^ (h >>> 16)) >>> 0 || 1;
}

export function randomCareerSpec(
  seed: number,
  forcedRoot?: SpiritRootId,
): {
  root: SpiritRootId;
  path: CultivationPath;
  starter: WeaponKind;
  device: MacroDevice;
} {
  const rng = makeSeeded(mixSeed(seed));
  const root = forcedRoot ?? WEIGHTED_ROOTS[Math.floor(rng() * WEIGHTED_ROOTS.length)];
  const path = CULTIVATION_PATHS[Math.floor(rng() * CULTIVATION_PATHS.length)].id;
  const starters = Object.values(ROOT_STARTERS).flatMap((pair) =>
    path === 'dual' ? pair : [pair[path === 'demonic' ? 1 : 0]],
  );
  const starter = starters[Math.floor(rng() * starters.length)];
  const device: MacroDevice = rng() < 0.5 ? 'phone' : 'desktop';
  return { root, path, starter, device };
}

function runRealTribulationBattle(
  save: SaveData,
  source: Game | null,
  random: () => number,
  device: MacroDevice,
  agents: BattleAgentPair,
  cadence: MacroCadence,
): boolean {
  agents.resetMove();
  const g = withRandom(random, () => Game.createTribulation(save, source));
  g.random = random;
  g.viewport = device === 'phone' ? battleViewport(390, 844) : battleViewport(1365, 900);
  let frame = 0;
  let nextMove = 0;
  while (frame < 600 * 30 && g.state !== 'won') {
    if (g.state === 'lost') break;
    if (frame >= nextMove) {
      g.input = agents.stepMove(g);
      nextMove = frame + (cadence === 'fixed4' ? 4 : autoplayMoveInterval(g) <= 60 ? 2 : 4);
    }
    g.update(1 / 30);
    frame++;
  }
  if (g.state !== 'won') return false;
  completeTribulation(save, g.tribulation);
  return true;
}

export interface BattleRecordRow {
  x: number[];
  t: [number, number, number, number, number, number];
}

function runRealStageBattle(
  save: SaveData,
  stage: number,
  difficulty: number,
  random: () => number,
  device: MacroDevice,
  agents: BattleAgentPair,
  cadence: MacroCadence,
  onBattleRecord?: (row: BattleRecordRow) => void,
): { state: string; time: number } {
  const recordX = onBattleRecord ? Array.from(encodeSurrogateInput(save, stage, difficulty)) : null;
  agents.resetMove();
  let g = withRandom(random, () => new Game(save, stage, difficulty, random));
  g.viewport = device === 'phone' ? battleViewport(390, 844) : battleViewport(1365, 900);

  let frame = 0;
  let nextMove = 0;
  let stop = '';
  const maxFrames = Math.ceil((stage === FINAL_TRIAL_STAGE ? 1140 : 1200) * 30);

  while (frame < maxFrames && g.state !== 'won') {
    if (g.expired) {
      stop = 'expired';
      break;
    }
    if (g.state === 'lost') {
      stop = 'lost';
      break;
    }
    if (tribulationDue(save)) {
      const snapshot = g.snapshot();
      save.tribulationReturn = snapshot;
      const wonTrib = runRealTribulationBattle(save, g, random, device, agents, cadence);
      save.tribulationReturn = null;
      if (!wonTrib) {
        stop = 'tribulation-lost';
        break;
      }
      const restored = withRandom(random, () => Game.restore(save, snapshot));
      if (!restored) {
        stop = 'restore-failed';
        break;
      }
      g = restored;
      g.random = random;
      g.viewport = device === 'phone' ? battleViewport(390, 844) : battleViewport(1365, 900);
      g.resume();
      agents.resetMove();
    }
    if (g.state === 'upgrade') {
      agents.applyChoices(g);
    }
    if ((g.state as string) === 'won' || (g.state as string) === 'lost') continue;
    if (g.state === 'paused') {
      resolveActivity(save, random);
      g.resume();
    }
    if (frame >= nextMove) {
      g.input = agents.stepMove(g);
      nextMove = frame + (cadence === 'fixed4' ? 4 : autoplayMoveInterval(g) <= 60 ? 2 : 4);
    }
    g.update(1 / 30);
    frame++;
  }

  const state = stop || (g.state === 'won' ? 'won' : 'timeout');
  if (recordX && state !== 'tribulation-lost' && state !== 'restore-failed') {
    const wonFlag = state === 'won' ? 1 : 0;
    const mins = Math.max(1 / 12, g.time / 60);
    const logT = Math.log(Math.max(15, g.time));
    onBattleRecord!({
      x: recordX,
      t: [
        wonFlag,
        wonFlag ? logT : 0,
        wonFlag ? 0 : logT,
        Math.log1p(Math.max(0, g.iron) / mins),
        Math.log1p(Math.max(0, g.kills) / mins),
        Math.log1p(Math.max(0, g.level) / mins),
      ],
    });
  }
  if (['won', 'lost', 'expired'].includes(state)) {
    settleRun(save, { ...g.snapshot(), victory: state === 'won' });
  }
  return { state, time: g.time };
}

function runSurrogateStageBattle(
  save: SaveData,
  stage: number,
  difficulty: number,
  rng: () => number,
  surrogateWeights: FloatArray,
  surrScratch: ReturnType<typeof createSurrogateScratch>,
  surrIn: Float32Array,
): { state: string; time: number } {
  const pred = predictBattleOutcome(
    surrogateWeights,
    save,
    stage,
    difficulty,
    rng,
    surrScratch,
    surrIn,
  );
  const startAge = save.age;
  const battleYears = (pred.time * STAGE_YEARS_PER_MINUTE[stage]) / 60;
  const rate = cultivationRate(stage);
  const nonBossPerKill = SURROGATE_NON_BOSS_CULT_PER_KILL[stage] ?? 0;
  const medMid = medicineEffects(save.medicine, startAge + battleYears * 0.5);
  const medBoss = medicineEffects(save.medicine, startAge + Math.max(0, battleYears - 0.01));

  let state: string = pred.victory ? 'won' : 'lost';
  let actualTime = pred.time;
  let actualKills = pred.kills;
  let actualIron = pred.iron;
  let actualLevel = pred.level;

  // Match Game.ts:724-734 & 1166: mid-battle kills/levels credit cultivation and can break through to extend lifespan
  let limit = lifespanInfo(save).limit;
  if (Number.isFinite(limit) && battleYears > 0 && startAge + battleYears >= limit - 1e-9) {
    for (let iter = 0; iter < 3 && startAge + battleYears >= limit - 1e-9; iter++) {
      const frac = Math.max(0, Math.min(1, (limit - startAge) / battleYears));
      const mk = Math.max(1, Math.round(pred.kills * frac));
      const ml = Math.max(1, Math.round(pred.level * frac));
      const baseNB = mk * nonBossPerKill;
      const medNB =
        medMid.cultivation > 1 ? (mk * 0.7 * rate + baseNB) * (medMid.cultivation - 1) : 0;
      const midCult = cultivationReward(
        {
          kills: mk,
          level: ml,
          difficulty,
          combatCultivation: baseNB + medNB,
          spiritRoot: save.spiritRoot,
          stage,
        },
        0,
      );
      const rAfter = realmInfo(
        save.cultivation + midCult,
        save.completed.includes(FINAL_TRIAL_STAGE),
      );
      const nextLimit =
        rAfter.step >= 24 ? Infinity : REALM_LIFESPANS[rAfter.index] + save.lifespanBonus;
      if (nextLimit <= limit) break;
      limit = nextLimit;
    }
  }

  if (Number.isFinite(limit) && battleYears > 0 && startAge + battleYears >= limit - 1e-9) {
    const frac = Math.max(0, Math.min(1, (limit - startAge) / battleYears));
    save.age = limit;
    state = 'expired';
    actualTime *= frac;
    actualKills = Math.max(1, Math.round(actualKills * frac));
    actualIron = Math.round(actualIron * frac);
    actualLevel = Math.max(1, Math.round(actualLevel * frac));
  } else {
    save.age = startAge + battleYears;
    if (
      !save.completed.includes(FINAL_TRIAL_STAGE) &&
      save.nextTribulationAge > 0 &&
      save.age >= save.nextTribulationAge - 1e-9
    ) {
      save.age = save.nextTribulationAge;
      const round = save.tribulations + 1;
      const pTrib =
        SURROGATE_TRIBULATION_WIN_PROB[
          Math.min(round - 1, SURROGATE_TRIBULATION_WIN_PROB.length - 1)
        ] ?? 0;
      if (rng() >= pTrib) {
        return { state: 'tribulation-lost', time: actualTime };
      }
      completeTribulation(save, round);
    }
  }

  let curios: Record<string, number> | undefined;
  const baseNonBoss = actualKills * nonBossPerKill;
  const medNonBoss =
    medMid.cultivation > 1
      ? (actualKills * 0.7 * rate + baseNonBoss) * (medMid.cultivation - 1)
      : 0;
  let combatCultivation = baseNonBoss + medNonBoss;
  if (state === 'won') {
    if (stage === FINAL_TRIAL_STAGE) {
      for (let idx = 0; idx < TRIAL_BOSS_STAGES.length; idx++) {
        dropArtifacts(save, rng);
        const curio = bossCurio(
          save,
          stage,
          idx,
          idx === TRIAL_BOSS_STAGES.length - 1,
          true,
          curios ?? {},
        );
        if (curio) (curios ??= {})[curio] = 1;
        combatCultivation +=
          bossCultivationReward(stage, TRIAL_BOSS_STAGES[idx]) * medBoss.bossCultivation;
      }
      medicineLoot(save.medicine, stage, !save.completed.includes(stage), true, rng);
    } else {
      dropArtifacts(save, rng);
      medicineLoot(save.medicine, stage, !save.completed.includes(stage), false, rng);
      const curio = bossCurio(save, stage, 1, true, true, {});
      if (curio) curios = { [curio]: 1 };
      combatCultivation += bossCultivationReward(stage, stage) * medBoss.bossCultivation;
    }
  }

  settleRun(save, {
    stage,
    difficulty,
    kills: actualKills,
    time: actualTime,
    victory: state === 'won',
    iron: actualIron,
    level: actualLevel,
    combatCultivation,
    spiritRoot: save.spiritRoot,
    path: save.path,
    startedImmortal: false,
    loot: curios ? { curios } : undefined,
  });

  return { state, time: actualTime };
}

type FloatArray = Float32Array | Float64Array;

function resolveBoundaries(
  save: SaveData,
  rng: () => number,
  simMode: MacroSimMode,
  device: MacroDevice,
  agents: BattleAgentPair | null,
  cadence: MacroCadence,
): { alive: boolean; reason: string } {
  for (let guard = 0; guard < 64; guard++) {
    if (tribulationDue(save)) {
      if (simMode === 'real' && agents) {
        if (!runRealTribulationBattle(save, null, rng, device, agents, cadence)) {
          return { alive: false, reason: 'tribulation-lost' };
        }
      } else {
        const round = save.tribulations + 1;
        const p =
          SURROGATE_TRIBULATION_WIN_PROB[
            Math.min(round - 1, SURROGATE_TRIBULATION_WIN_PROB.length - 1)
          ] ?? 0;
        if (rng() >= p) return { alive: false, reason: 'tribulation-lost' };
        completeTribulation(save, round);
      }
      continue;
    }
    if (lifespanInfo(save).remaining <= 0) {
      return { alive: false, reason: 'expired' };
    }
    if (sectDuesPending(save)) {
      const dueCost = Math.min(save.mortal.member!.dues, sectDues(save).stones);
      if (save.stones >= dueCost) {
        settleSectDues(save, false, rng);
      } else {
        settleSectDues(save, true, rng);
      }
      continue;
    }
    return { alive: true, reason: '' };
  }
  return { alive: false, reason: 'boundary-cap' };
}

export interface MacroRewardShaping {
  battleCost?: number;
  repeatCost?: number;
  repeatFree?: number;
  failExtraCost?: number;
  exemptNoneS0?: boolean;
}

export interface MacroCareerResult {
  count: number;
  obs: Float32Array[];
  masks: Uint8Array[];
  act: number[];
  oldLogp: number[];
  val: number[];
  rew: number[];
  ret: number[];
  adv: number[];
  root: SpiritRootId;
  path: CultivationPath;
  clearedNormal: number;
  wonTrial: boolean;
  runs: number;
  maxSameStage: number;
  stop: string;
  returnSum: number;
  actionHistogram: Record<string, number>;
}

export function runMacroCareer(opts: {
  simMode: MacroSimMode;
  root: SpiritRootId;
  path: CultivationPath;
  starter: WeaponKind;
  device: MacroDevice;
  seed: number;
  lifeMode?: LifeMode;
  weights: FloatArray;
  deterministic?: boolean;
  surrogateWeights?: FloatArray;
  agents?: BattleAgentPair;
  cadence?: MacroCadence;
  gamma?: number;
  gaeLambda?: number;
  rand?: () => number;
  recordTrajectory?: boolean;
  epsilonExplore?: number;
  rewardShaping?: MacroRewardShaping;
  onBattleRecord?: (row: BattleRecordRow) => void;
}): MacroCareerResult {
  const {
    simMode,
    root,
    path,
    starter,
    device,
    seed,
    lifeMode = 'normal',
    weights,
    deterministic = false,
    surrogateWeights,
    agents = null,
    cadence = 'adaptive',
    gamma = 0.995,
    gaeLambda = 0.97,
    rand = makeSeeded(seed * 31337 + 17),
    recordTrajectory = true,
    epsilonExplore = 0,
    rewardShaping,
    onBattleRecord,
  } = opts;
  const battleCost = rewardShaping?.battleCost ?? 0;
  const repeatCost = rewardShaping?.repeatCost ?? 0;
  const repeatFree = rewardShaping?.repeatFree ?? 2;
  const failExtraCost = rewardShaping?.failExtraCost ?? 0;
  const exemptNoneS0 = rewardShaping?.exemptNoneS0 ?? false;

  if (weights.length !== MACRO_PARAM_COUNT) {
    throw new Error(`Invalid macro weights len=${weights.length}`);
  }
  if (simMode === 'surrogate' && !surrogateWeights) {
    throw new Error('surrogateWeights required when simMode=surrogate');
  }
  if (simMode === 'real' && !agents) {
    throw new Error('agents required when simMode=real');
  }

  const save = buildInitialCareerSave(root, path, starter, seed, lifeMode);
  const cycle = createMacroCycleState();
  const sc = createMacroScratch();
  const surrScratch = createSurrogateScratch();
  const surrIn = new Float32Array(SURROGATE_IN_DIM);
  const rng = makeSeeded(seed * 104729 + 7919);

  const obsList: Float32Array[] = [];
  const maskList: Uint8Array[] = [];
  const actList: number[] = [];
  const logpList: number[] = [];
  const valList: number[] = [];
  const rewList: number[] = [];
  const hist: Record<string, number> = {
    fight: 0,
    train: 0,
    forge: 0,
    starter: 0,
    seekArt: 0,
    sect: 0,
    iron: 0,
    med: 0,
    curio: 0,
    job: 0,
    auction: 0,
    shop: 0,
    sectSvc: 0,
  };

  let stop = 'step-cap';
  const maxSteps = 420;
  const maxBattles = 55;
  const stageFights = new Int32Array(7);

  for (
    let step = 0;
    step < maxSteps && save.runs < maxBattles && !save.completed.includes(FINAL_TRIAL_STAGE);
    step++
  ) {
    const bnd = resolveBoundaries(save, rng, simMode, device, agents, cadence);
    if (!bnd.alive) {
      stop = bnd.reason;
      break;
    }

    const mask = new Uint8Array(MACRO_NUM_ACTIONS);
    computeMacroLegalMask(save, cycle, mask);
    const obs = encodeMacroObservation(save, cycle, mask);
    const fw = forwardMacroSingle(weights, obs, 0, mask, 0, sc, !recordTrajectory);
    let a: number;
    if (epsilonExplore > 0 && rand() < epsilonExplore) {
      const legal: number[] = [];
      for (let i = 0; i < MACRO_NUM_ACTIONS; i++) if (mask[i]) legal.push(i);
      a = legal.length > 0 ? legal[Math.floor(rand() * legal.length)] : 0;
    } else {
      a = deterministic
        ? argmaxMaskedMacroAction(fw.logits, mask, 0)
        : sampleMaskedMacroAction(fw.probs, mask, 0, rand);
    }

    if (recordTrajectory) {
      obsList.push(obs);
      maskList.push(mask);
      actList.push(a);
      logpList.push(fw.logProbs[a]);
      valList.push(fw.value);
    }

    if (a < 9) hist.fight++;
    else if (a < 12) hist.train++;
    else if (a < 48) hist.forge++;
    else if (a < 84) hist.starter++;
    else if (a < 120) hist.seekArt++;
    else if (a < 141) hist.sect++;
    else if (a < 145) hist.iron++;
    else if (a < 154) hist.med++;
    else if (a < 162) hist.curio++;
    else if (a === 162 || a === 163) hist.job++;
    else if (a >= 164 && a <= 175) hist.auction++;
    else if (a === 176 || a === 177) hist.shop++;
    else if (a === 178) hist.sectSvc++;

    const exec = executeMacroPrepAction(save, a, cycle, rng);
    if (!exec.isFight) {
      if (recordTrajectory) rewList.push(0);
      continue;
    }

    const target = resolveFightAction(save, a) ?? {
      stage: Math.min(5, save.unlocked),
      difficulty: minimumDifficulty(save),
    };
    const prevCompleted = new Set(save.completed);
    const prevStep = realmInfo(save.cultivation, save.completed.includes(FINAL_TRIAL_STAGE)).step;
    const bSeed = makeSeeded(seed * 65537 + save.runs * 131 + target.stage * 97);

    const res =
      simMode === 'real' && agents
        ? runRealStageBattle(
            save,
            target.stage,
            target.difficulty,
            bSeed,
            device,
            agents,
            cadence,
            onBattleRecord,
          )
        : runSurrogateStageBattle(
            save,
            target.stage,
            target.difficulty,
            bSeed,
            surrogateWeights!,
            surrScratch,
            surrIn,
          );

    const won = res.state === 'won';
    resetCycleAfterBattle(cycle, target.stage, won);

    const stageIdx = Math.max(0, Math.min(6, target.stage));
    const visits = ++stageFights[stageIdx];
    const exempt = exemptNoneS0 && root === 'none' && stageIdx === 0;
    let stepReward = won ? 0 : -(0.35 + failExtraCost);
    if (!exempt) {
      if (battleCost > 0) stepReward -= battleCost;
      if (repeatCost > 0 && visits > repeatFree) {
        stepReward -= Math.min(2.0, repeatCost * (visits - repeatFree));
      }
    }
    const newStep = realmInfo(save.cultivation, save.completed.includes(FINAL_TRIAL_STAGE)).step;
    if (newStep > prevStep) {
      stepReward += 0.35 * (newStep - prevStep);
    }
    if (
      [0, 1, 2, 3, 4, 5].every((s) => prevCompleted.has(s)) &&
      target.stage !== FINAL_TRIAL_STAGE
    ) {
      stepReward -= 0.08;
    }
    for (let s = 0; s < 6; s++) {
      if (save.completed.includes(s) && !prevCompleted.has(s)) {
        stepReward += STAGE_FIRST_CLEAR_REWARDS[s];
      }
    }
    if (save.completed.includes(FINAL_TRIAL_STAGE) && !prevCompleted.has(FINAL_TRIAL_STAGE)) {
      const life = lifespanInfo(save);
      const lifeRatio = Number.isFinite(life.limit)
        ? Math.max(0, life.remaining / Math.max(1, life.limit))
        : 1;
      stepReward += TRIAL_CLEAR_REWARD + 2.0 * lifeRatio;
      stop = 'won-trial';
    }
    if (isExtremeLife(save) && (res.state === 'lost' || res.state === 'timeout')) {
      if (!save.completed.includes(FINAL_TRIAL_STAGE)) {
        stepReward -= 15.0;
      }
      stop = 'extreme-lost';
      if (recordTrajectory) rewList.push(stepReward);
      break;
    }
    if (
      res.state === 'expired' ||
      res.state === 'tribulation-lost' ||
      res.state === 'restore-failed'
    ) {
      if (!save.completed.includes(FINAL_TRIAL_STAGE)) {
        stepReward -= res.state === 'tribulation-lost' ? 10.0 : 6.0;
      }
      stop = res.state;
      if (recordTrajectory) rewList.push(stepReward);
      break;
    }
    if (recordTrajectory) rewList.push(stepReward);
  }

  if (
    !save.completed.includes(FINAL_TRIAL_STAGE) &&
    stop === 'step-cap' &&
    rewList.length > 0 &&
    save.runs >= maxBattles
  ) {
    rewList[rewList.length - 1] -= 4.0;
    stop = 'run-cap';
  }

  const count = obsList.length;
  const adv = new Array<number>(count);
  const ret = new Array<number>(count);
  let gae = 0;
  let nextVal = 0;
  let returnSum = 0;
  for (let t = count - 1; t >= 0; t--) {
    returnSum += rewList[t];
    const delta = rewList[t] + gamma * nextVal - valList[t];
    gae = delta + gamma * gaeLambda * gae;
    adv[t] = gae;
    ret[t] = gae + valList[t];
    nextVal = valList[t];
  }

  const clearedNormal = [0, 1, 2, 3, 4, 5].filter((s) => save.completed.includes(s)).length;
  const wonTrial = save.completed.includes(FINAL_TRIAL_STAGE);
  let maxSameStage = 0;
  for (let s = 0; s < stageFights.length; s++) {
    if (stageFights[s] > maxSameStage) maxSameStage = stageFights[s];
  }
  return {
    count,
    obs: obsList,
    masks: maskList,
    act: actList,
    oldLogp: logpList,
    val: valList,
    rew: rewList,
    ret,
    adv,
    root,
    path,
    clearedNormal,
    wonTrial,
    runs: save.runs,
    maxSameStage,
    stop,
    returnSum,
    actionHistogram: hist,
  };
}

/** Repository's existing `earned` zero-ad rule macro policy from balance-simulation.ts */
export function runEarnedRuleCareer(opts: {
  simMode: MacroSimMode;
  root: SpiritRootId;
  path: CultivationPath;
  starter: WeaponKind;
  device: MacroDevice;
  seed: number;
  lifeMode?: LifeMode;
  profile: 'bare' | 'earned';
  surrogateWeights?: FloatArray;
  agents?: BattleAgentPair;
  cadence?: MacroCadence;
}): {
  root: SpiritRootId;
  clearedNormal: number;
  wonTrial: boolean;
  runs: number;
  maxSameStage: number;
  stop: string;
} {
  const {
    simMode,
    root,
    path,
    starter,
    device,
    seed,
    lifeMode = 'normal',
    profile,
    surrogateWeights,
    agents = null,
    cadence = 'adaptive',
  } = opts;
  const save = buildInitialCareerSave(root, path, starter, seed, lifeMode);
  const diff = minimumDifficulty(save);
  const rng = makeSeeded(seed * 104729 + 7919);
  const surrScratch = createSurrogateScratch();
  const surrIn = new Float32Array(SURROGATE_IN_DIM);
  const stageFights = new Int32Array(7);

  let stop = 'attempt-cap';
  for (let stage = 0; stage <= FINAL_TRIAL_STAGE; stage++) {
    let cleared = false;
    let diedExtreme = false;
    for (let attempt = 1; attempt <= 5; attempt++) {
      const bnd = resolveBoundaries(save, rng, simMode, device, agents, cadence);
      if (!bnd.alive) {
        stop = bnd.reason;
        break;
      }
      if (profile === 'earned') {
        const startingAge = save.age;
        const budget = lifespanInfo(save).remaining * 0.2;
        const reserve = (STAGES[stage].minutes + 2) * STAGE_YEARS_PER_MINUTE[stage];
        for (let i = 0; i < 12; i++) {
          forge(save, save.starter);
          for (const kind of ['power', 'vitality', 'speed'] as const) {
            if (
              save.age - startingAge + trainingYears(save) <= budget &&
              lifespanInfo(save).remaining > reserve + 5
            ) {
              train(save, kind);
            }
          }
        }
      }

      const bSeed = makeSeeded(seed * 65537 + save.runs * 131 + stage * 97);
      stageFights[Math.max(0, Math.min(6, stage))]++;
      const res =
        simMode === 'real' && agents
          ? runRealStageBattle(save, stage, diff, bSeed, device, agents, cadence)
          : runSurrogateStageBattle(
              save,
              stage,
              diff,
              bSeed,
              surrogateWeights!,
              surrScratch,
              surrIn,
            );
      if (res.state === 'won') {
        cleared = true;
        if (stage === FINAL_TRIAL_STAGE) stop = 'won-trial';
        break;
      }
      stop =
        isExtremeLife(save) && (res.state === 'lost' || res.state === 'timeout')
          ? 'extreme-lost'
          : res.state;
      if (
        isExtremeLife(save) ||
        res.state === 'expired' ||
        res.state === 'tribulation-lost' ||
        res.state === 'restore-failed'
      ) {
        diedExtreme = true;
        break;
      }
    }
    if (!cleared || diedExtreme) break;
  }

  let maxSameStage = 0;
  for (let s = 0; s < stageFights.length; s++) {
    if (stageFights[s] > maxSameStage) maxSameStage = stageFights[s];
  }
  return {
    root,
    clearedNormal: [0, 1, 2, 3, 4, 5].filter((s) => save.completed.includes(s)).length,
    wonTrial: save.completed.includes(FINAL_TRIAL_STAGE),
    runs: save.runs,
    maxSameStage,
    stop,
  };
}

// Keep unused imports reachable cleanly
void ACT_FIGHT_BASE;
void allowsSchool;
