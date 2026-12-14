import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { autoplayInput, autoplayMoveInterval } from '../../../src/battle/autoplay.ts';
import { Game } from '../../../src/battle/game.ts';
import type { Enemy } from '../../../src/battle/game-types.ts';
import {
  CULTIVATION_PATHS,
  FINAL_TRIAL_STAGE,
  ROOT_STARTERS,
  STAGES,
  TREASURES,
  TRIAL_BOSS_STAGES,
  rootElementsFor,
  treasure,
  type CultivationPath,
  type SpiritRootId,
  type WeaponKind,
} from '../../../src/core/data.ts';
import { freshSave, readSave, type SaveData } from '../../../src/core/progress.ts';
import { PASSIVES } from '../../../src/core/data.ts';
import { argmaxAction, createForwardScratch, forwardSingle, loadCheckpoint } from '../model.ts';
import { OBS_DIM, actionToVector, encodeObservation } from '../observation.ts';
import { applyViewport, makeSeeded, withRandom } from '../scenarios.ts';
import {
  argmaxMaskedAction,
  CHOICE_PARAM_COUNT,
  createChoiceScratch,
  forwardChoiceSingle,
  sampleMaskedAction,
} from './model.ts';
import { CHOICE_OBS_DIM, encodeChoiceObservation } from './obs.ts';

export type ChoiceMode = 'normal' | 'trial';
export type MoverKind = 'rule' | 'step1';

const REPO_ROOT = resolve(fileURLToPath(new URL('../../..', import.meta.url)));
const DEFAULT_STEP1_PATH = resolve(REPO_ROOT, 'artifacts/ai-train/step1-movement-best.json');

export interface Step1Mover {
  stepMove(g: Game): { x: number; y: number };
  reset(): void;
}

let cachedStep1Weights: Float64Array | null = null;
export function getStep1Weights(path = DEFAULT_STEP1_PATH): Float64Array {
  if (!cachedStep1Weights) {
    cachedStep1Weights = Float64Array.from(loadCheckpoint(path).weights);
  }
  return cachedStep1Weights;
}

export function createMover(kind: MoverKind, step1Path = DEFAULT_STEP1_PATH): Step1Mover {
  if (kind === 'rule') {
    return {
      stepMove(g: Game) {
        return autoplayInput(g);
      },
      reset() {},
    };
  }
  const w64 = getStep1Weights(step1Path);
  const sc = createForwardScratch();
  const obs = new Float32Array(OBS_DIM);
  let prev = 16;
  return {
    stepMove(g: Game) {
      encodeObservation(g, prev, obs);
      const fw = forwardSingle(w64, obs, 0, sc, true);
      prev = argmaxAction(fw.logits);
      return actionToVector(prev);
    },
    reset() {
      prev = 16;
    },
  };
}

const NORMAL_ROOTS: SpiritRootId[] = [
  'dual',
  'dual',
  'triple',
  'triple',
  'triple',
  'quad',
  'quad',
  'five',
  'five',
  'none',
  'heaven',
  'variant',
];

const BARE_STAGE_STEPS_BY_ROOT: Record<SpiritRootId, number[]> = {
  heaven: [0, 11, 12, 14, 17, 20],
  variant: [0, 11, 12, 14, 17, 20],
  dual: [0, 8, 11, 14, 17, 20],
  triple: [0, 8, 11, 13, 15, 18],
  quad: [0, 7, 10, 12, 14, 17],
  five: [0, 6, 9, 11, 13, 16],
  none: [0, 5, 8, 10, 12, 15],
};

// Focus stages where weapon/passive choices strongly determine clear rates (S3, S5, S6 + S1/S2 maintenance)
const STRONG_ROOT_STAGE_SCHEDULE = [0, 0, 1, 1, 2, 2, 2, 2, 3, 3, 4, 4, 4, 5, 5, 5, 5, 5];
const TRIAL_ROOTS: SpiritRootId[] = ['heaven', 'variant', 'dual'];
const PATHS: CultivationPath[] = CULTIVATION_PATHS.map((p) => p.id);
const EVAL_TRIAL_WEAPONS: WeaponKind[] = ['sword', 'orbit', 'lightning', 'pulse', 'fire', 'chain'];

function buildCampaignSave(
  root: SpiritRootId,
  path: CultivationPath,
  starter: WeaponKind,
  seed: number,
): SaveData {
  const element = treasure(starter).element;
  const elements = rootElementsFor(root, [element], makeSeeded(seed * 913));
  const pool =
    path === 'dual'
      ? Object.values(ROOT_STARTERS).flat()
      : Object.values(ROOT_STARTERS).map((pair) => pair[path === 'demonic' ? 1 : 0]);
  const raw = withRandom(makeSeeded(seed * 4153), () =>
    freshSave(
      root,
      elements,
      path,
      root === 'none'
        ? () => (pool.indexOf(starter) + 0.1) / pool.length
        : makeSeeded(seed * 104729),
    ),
  );
  if (raw.starter !== starter && path === 'dual' && raw.artifacts.includes(starter)) {
    raw.starter = starter;
  }
  raw.autoplay = true;
  const loaded = readSave(JSON.stringify(raw), makeSeeded(seed));
  return loaded.status === 'ok' ? loaded.save : raw;
}

export function createChoiceTrainingGame(
  mode: ChoiceMode,
  seed: number,
  slot: number,
): { game: Game; maxTime: number } {
  const rng = makeSeeded(seed * 104729 + slot * 7919);
  const device: 'phone' | 'desktop' = rng() < 0.5 ? 'phone' : 'desktop';

  if (mode === 'normal') {
    const root = NORMAL_ROOTS[Math.floor(rng() * NORMAL_ROOTS.length)];
    const regime = rng();
    const isBare = regime < 0.45;

    let stage: number;
    if (isBare) {
      if (root === 'none') {
        stage = rng() < 0.8 ? 0 : 1;
      } else if (root === 'five') {
        const u = rng();
        stage = u < 0.4 ? 0 : u < 0.85 ? 1 : 2;
      } else if (root === 'quad') {
        const u = rng();
        stage = u < 0.25 ? 0 : u < 0.65 ? 1 : u < 0.85 ? 2 : 3;
      } else {
        stage =
          STRONG_ROOT_STAGE_SCHEDULE[
            (slot + Math.floor(rng() * 5)) % STRONG_ROOT_STAGE_SCHEDULE.length
          ];
      }
    } else if (root === 'none') {
      const stages = [1, 1, 2, 2];
      stage = stages[Math.floor(rng() * stages.length)];
    } else if (root === 'five') {
      const stages = [1, 2, 2, 3];
      stage = stages[Math.floor(rng() * stages.length)];
    } else if (root === 'quad') {
      const stages = [2, 3, 3, 4];
      stage = stages[Math.floor(rng() * stages.length)];
    } else {
      const stages = [3, 4, 4, 5, 5];
      stage = stages[Math.floor(rng() * stages.length)];
    }

    const path = PATHS[Math.floor(rng() * PATHS.length)];
    const starters = Object.values(ROOT_STARTERS).flatMap((pair) =>
      path === 'dual' ? pair : [pair[path === 'demonic' ? 1 : 0]],
    );
    const starter = starters[Math.floor(rng() * starters.length)];
    const save = buildCampaignSave(root, path, starter, seed);
    save.unlocked = stage;
    save.completed = Array.from({ length: stage }, (_, i) => i);
    const stageSteps = BARE_STAGE_STEPS_BY_ROOT[root] ?? BARE_STAGE_STEPS_BY_ROOT.dual;
    const jitter = isBare
      ? stage === 0
        ? 0
        : Math.floor(rng() * 3) - 1
      : regime < 0.8
        ? Math.floor(rng() * 3)
        : Math.floor(rng() * 3) - 1;
    const stepIdx = Math.max(0, Math.min(21, stageSteps[stage] + jitter));
    save.cultivation = cultivationAtStep(stepIdx);

    let diff = 0;
    const validWeps = TREASURES.filter((t) => path === 'dual' || t.school === path);
    if (!isBare && regime < 0.8) {
      // 35% Focused Uneven Forge regime (Single-Core / Dual-Core Carry)
      const coreCount = rng() < 0.5 ? 1 : 2;
      const forgeCarryLevels = [5, 6, 7, 8, 9, 9, 10, 10];
      const nonStarters = validWeps.filter((t) => t.id !== starter);
      const core1 =
        rng() < 0.35 || nonStarters.length === 0
          ? starter
          : nonStarters[Math.floor(rng() * nonStarters.length)].id;
      const pickedCores: WeaponKind[] = [core1];
      if (coreCount === 2) {
        const rest = validWeps.filter((t) => t.id !== core1);
        if (rest.length > 0) pickedCores.push(rest[Math.floor(rng() * rest.length)].id);
      }
      let maxCoreForge = 0;
      for (const wid of pickedCores) {
        const lv = forgeCarryLevels[Math.floor(rng() * forgeCarryLevels.length)];
        save.forge[wid] = lv;
        if (lv > maxCoreForge) maxCoreForge = lv;
      }
      save.artifacts = [...new Set([...save.artifacts, ...pickedCores])];
      const tr = 2 + Math.floor(rng() * 5);
      save.training = { vitality: tr, power: tr, speed: Math.max(0, tr - 1) };
      if (
        (root === 'dual' || root === 'triple' || root === 'heaven' || root === 'variant') &&
        stage >= 3 &&
        maxCoreForge >= 8 &&
        rng() < 0.4
      ) {
        diff = 1;
      }
    } else if (!isBare) {
      // 20% Mixed Progression regime (Stepped Forge + Training + Sect Mastery)
      const tr = 2 + Math.floor(rng() * 9);
      save.training = { vitality: tr, power: tr, speed: Math.max(1, tr - 2) };
      const numForged = 2 + Math.floor(rng() * 4);
      const pool = [...validWeps];
      const forgedIds: WeaponKind[] = [];
      for (let k = 0; k < numForged && pool.length > 0; k++) {
        const idx =
          k === 0 && rng() < 0.4
            ? pool.findIndex((t) => t.id === starter)
            : Math.floor(rng() * pool.length);
        const pickedIdx = idx >= 0 ? idx : Math.floor(rng() * pool.length);
        const wid = pool.splice(pickedIdx, 1)[0].id;
        const lv =
          k === 0
            ? 7 + Math.floor(rng() * 4)
            : k === 1
              ? 4 + Math.floor(rng() * 5)
              : 1 + Math.floor(rng() * 5);
        save.forge[wid] = lv;
        forgedIds.push(wid);
      }
      save.artifacts = [...new Set([...save.artifacts, ...forgedIds])];
      if (rng() < 0.5 && stage >= 2) {
        const sectPassives = PASSIVES.filter((p) => path === 'dual' || p.school === path);
        const pickedP = sectPassives[Math.floor(rng() * sectPassives.length)].id;
        const mastery = 3 + Math.floor(rng() * 6);
        save.mortal.member = {
          id: pickedP,
          dueAt: save.age + 1000,
          dues: 0,
        };
        save.mortal.mastery[pickedP] = mastery;
      }
      if (tr >= 6 && stage <= 4 && rng() < 0.35) {
        diff = 1;
      }
    }

    save.nextTribulationAge = 1e9;
    const g = new Game(save, stage, diff, rng, save.path, rng);
    applyViewport(g, device);
    return { game: g, maxTime: Math.min(1200, STAGES[stage].minutes * 60 + 240) };
  }

  // Trial mode
  const steps = [18, 18, 21, 21, 22, 23, 23];
  const step = steps[Math.floor(rng() * steps.length)];
  const root = TRIAL_ROOTS[Math.floor(rng() * TRIAL_ROOTS.length)];
  const useEvalLoadout = rng() < 0.5;
  const path: CultivationPath = useEvalLoadout ? 'dual' : PATHS[Math.floor(rng() * PATHS.length)];
  const validWeapons = TREASURES.filter((t) => path === 'dual' || t.school === path);
  const picked: WeaponKind[] = [];
  const forgeMap: Record<string, number> = {};

  if (useEvalLoadout) {
    picked.push(...EVAL_TRIAL_WEAPONS);
    const evalLevels = [5, 5, 8, 10];
    const forgeLv = evalLevels[Math.floor(rng() * evalLevels.length)];
    for (const id of picked) forgeMap[id] = forgeLv;
  } else {
    const pool = [...validWeapons];
    while (picked.length < 6 && pool.length > 0) {
      const idx = Math.floor(rng() * pool.length);
      picked.push(pool.splice(idx, 1)[0].id);
    }
    const coreCount = rng() < 0.5 ? 1 : 2;
    const lvs = picked.map((_, i) => {
      if (i < coreCount) return rng() < 0.5 ? 9 : 10;
      if (i < coreCount + 2) return 4 + Math.floor(rng() * 3);
      const lowOpts = [0, 0, 2];
      return lowOpts[Math.floor(rng() * lowOpts.length)];
    });
    if (rng() < 0.5 && lvs.length > coreCount + 2) {
      const swapIdx = coreCount + 2 + Math.floor(rng() * (lvs.length - (coreCount + 2)));
      [picked[0], picked[swapIdx]] = [picked[swapIdx], picked[0]];
      [lvs[0], lvs[swapIdx]] = [lvs[swapIdx], lvs[0]];
    }
    for (let i = 0; i < picked.length; i++) {
      if (lvs[i] > 0) forgeMap[picked[i]] = lvs[i];
    }
  }

  const save = buildCampaignSave(root, path, picked[0], seed);
  save.unlocked = FINAL_TRIAL_STAGE;
  save.completed = [0, 1, 2, 3, 4, 5];
  save.cultivation = cultivationAtStep(step);
  save.training = {
    vitality: 9 + Math.floor(rng() * 3),
    power: 9 + Math.floor(rng() * 3),
    speed: 7 + Math.floor(rng() * 3),
  };
  save.forge = forgeMap;
  save.artifacts = [...new Set([...save.artifacts, ...Object.keys(forgeMap)])];
  save.nextTribulationAge = 1e9;
  const g = new Game(save, FINAL_TRIAL_STAGE, 0, rng, save.path, rng);
  applyViewport(g, device);
  return { game: g, maxTime: 1140 };
}

import { realmCost } from '../../../src/core/progress.ts';
function cultivationAtStep(step: number): number {
  let total = 0;
  for (let i = 0; i < step; i++) total += realmCost(i);
  return total;
}

export interface ChoiceEpisodeResult {
  count: number;
  obs: Float32Array[];
  numCards: number[];
  canReroll: boolean[];
  act: number[];
  oldLogp: number[];
  val: number[];
  rew: number[];
  ret: number[];
  adv: number[];
  won: boolean;
  time: number;
  level: number;
  trialKings: number;
  rerollsUsed: number;
  evolutions: number;
  returnSum: number;
}

export function runChoiceEpisode(params: {
  mode: ChoiceMode;
  slot: number;
  seed: number;
  mover: Step1Mover;
  isStep1Mover?: boolean;
  weights: Float64Array;
  gamma: number;
  gaeLambda: number;
  rand: () => number;
}): ChoiceEpisodeResult {
  const { mode, slot, seed, mover, isStep1Mover = false, weights, gamma, gaeLambda, rand } = params;
  if (weights.length !== CHOICE_PARAM_COUNT) {
    throw new Error(`Invalid weights len=${weights.length}`);
  }
  const { game: g, maxTime } = createChoiceTrainingGame(mode, seed, slot);
  mover.reset();

  const sc = createChoiceScratch();
  const obsList: Float32Array[] = [];
  const numCardsList: number[] = [];
  const canRerollList: boolean[] = [];
  const actList: number[] = [];
  const oldLogpList: number[] = [];
  const valList: number[] = [];
  const rewList: number[] = [];
  const actAppliedWasReroll: boolean[] = [];

  let preBossCredit = 0;
  let prevTime = g.time;
  let prevBossSpawned = g.bossSpawned;
  let prevTrialBosses = g.trialBossesDefeated;
  const bossRefs = new Map<number, { enemy: Enemy; hp: number; maxHp: number }>();

  const syncBossRefs = () => {
    bossRefs.clear();
    for (const e of g.enemies) {
      if (e.boss && !e.dead) {
        bossRefs.set(e.id, { enemy: e, hp: e.hp, maxHp: Math.max(1, e.maxHp) });
      }
    }
  };

  const computeIntervalReward = (wasReroll: boolean): number => {
    let r = wasReroll ? -0.02 : 0;
    const dt = Math.max(0, g.time - prevTime);
    if (!prevBossSpawned && !g.isFinalTrial && dt > 0 && preBossCredit < 1.0) {
      const add = Math.min(1.0 - preBossCredit, (0.4 * dt) / Math.max(1, g.stageDuration));
      preBossCredit += add;
      r += add;
    }

    const activeBossIds = new Set<number>();
    for (const e of g.enemies) {
      if (e.boss && !e.dead) activeBossIds.add(e.id);
    }
    let bossFracDealt = 0;
    for (const [id, ref] of bossRefs) {
      const deadNow = ref.enemy.dead || !activeBossIds.has(id);
      const curHp = deadNow ? 0 : Math.max(0, ref.enemy.hp);
      if (curHp < ref.hp) {
        bossFracDealt += Math.min(1, (ref.hp - curHp) / ref.maxHp);
      }
    }
    if (g.isFinalTrial) {
      const deltaKings = Math.max(0, g.trialBossesDefeated - prevTrialBosses);
      r += 1.0 * bossFracDealt + 1.8 * deltaKings;
    } else {
      r += 2.5 * bossFracDealt;
    }

    prevTime = g.time;
    prevBossSpawned = g.bossSpawned;
    prevTrialBosses = g.trialBossesDefeated;
    syncBossRefs();
    return Number.isFinite(r) ? r : 0;
  };

  syncBossRefs();

  let rerollsUsed = 0;
  let evolutions = 0;
  let nextMoveFrame = 0;
  const maxFrames = Math.ceil(maxTime * 30);

  for (
    let frame = 0;
    frame < maxFrames && !g.expired && g.state !== 'won' && g.state !== 'lost';
    frame++
  ) {
    for (let guard = 0; g.state === 'upgrade' && guard < 100; guard++) {
      if (g.choices.length === 0) break;
      if (g.choices.length === 1 && g.rerolls === 0) {
        if (g.choices[0].type === 'evolve') evolutions++;
        g.choose(0);
        continue;
      }

      if (obsList.length > 0) {
        const lastWasReroll = actAppliedWasReroll[actAppliedWasReroll.length - 1];
        rewList.push(computeIntervalReward(lastWasReroll));
      }

      const enc = encodeChoiceObservation(g);
      const fw = forwardChoiceSingle(weights, enc.obs, 0, enc.numCards, enc.canReroll, sc, false);
      const a = sampleMaskedAction(fw.probs, sc.mask, rand);

      obsList.push(enc.obs);
      numCardsList.push(enc.numCards);
      canRerollList.push(enc.canReroll);
      actList.push(a);
      oldLogpList.push(fw.logProbs[a]);
      valList.push(fw.value);

      if (a === 3) {
        rerollsUsed++;
        actAppliedWasReroll.push(true);
        g.reroll();
      } else {
        if (g.choices[a]?.type === 'evolve') evolutions++;
        actAppliedWasReroll.push(false);
        g.choose(a);
      }
    }

    if (g.expired || (g.state as string) === 'won' || (g.state as string) === 'lost') break;
    if (g.state === 'paused') g.resume();
    if (frame >= nextMoveFrame) {
      g.input = mover.stepMove(g);
      nextMoveFrame =
        frame + (mode === 'trial' && isStep1Mover ? 4 : autoplayMoveInterval(g) <= 60 ? 2 : 4);
    }
    g.update(1 / 30);
  }

  const won = g.state === 'won' && !g.expired;
  if (obsList.length > 0) {
    const lastWasReroll = actAppliedWasReroll[actAppliedWasReroll.length - 1];
    let termRew = computeIntervalReward(lastWasReroll);
    if (won) {
      const timeBonus = 3.0 * Math.max(0, Math.min(1, (maxTime - g.time) / Math.max(1, maxTime)));
      termRew += 14.0 + timeBonus;
    } else {
      termRew -= 10.0;
    }
    rewList.push(Number.isFinite(termRew) ? termRew : 0);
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

  // Silence unused import warning cleanly while keeping TRIAL_BOSS_STAGES verifiable
  void FINAL_TRIAL_STAGE;
  void TRIAL_BOSS_STAGES;

  return {
    count,
    obs: obsList,
    numCards: numCardsList,
    canReroll: canRerollList,
    act: actList,
    oldLogp: oldLogpList,
    val: valList,
    rew: rewList,
    ret,
    adv,
    won,
    time: g.time,
    level: g.level,
    trialKings: g.trialBossesDefeated,
    rerollsUsed,
    evolutions,
    returnSum,
  };
}
