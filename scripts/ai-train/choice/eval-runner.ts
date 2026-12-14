import { autoplayChoice, autoplayMoveInterval } from '../../../src/battle/autoplay.ts';
import { Game } from '../../../src/battle/game.ts';
import { battleViewport } from '../../../src/battle/view-scale.ts';
import {
  FINAL_TRIAL_STAGE,
  ROOT_STARTERS,
  SPIRIT_ROOTS,
  STAGES,
  TREASURES,
  TRIAL_BOSS_STAGES,
  allowsSchool,
  rootElementsFor,
  treasure,
  type CultivationPath,
  type SpiritRootId,
  type WeaponKind,
} from '../../../src/core/data.ts';
import {
  completeTribulation,
  freshSave,
  lifespanInfo,
  readSave,
  realmCost,
  settleRun,
  tribulationDue,
  type SaveData,
} from '../../../src/core/progress.ts';
import { resolveActivity, sectDuesPending, settleSectDues } from '../../../src/town/mortal.ts';
import { balanceCases, type BalanceCase } from '../../balance/balance-policy.ts';
import { makeSeeded, withRandom, type Cadence } from '../scenarios.ts';
import { argmaxMaskedAction, createChoiceScratch, forwardChoiceSingle } from './model.ts';
import { CHOICE_OBS_DIM, encodeChoiceObservation } from './obs.ts';
import { createMover, type MoverKind } from './scenarios.ts';

export type ChoiceEvalTask =
  | { kind: 'campaign'; case: BalanceCase; stageCount: number; cadence: Cadence }
  | {
      kind: 'trial';
      step: number;
      seed: number;
      forgeLevel: number;
      maxSeconds: number;
      cadence: Cadence;
    }
  | {
      kind: 'forged';
      root: SpiritRootId;
      path: CultivationPath;
      starter: WeaponKind;
      stage: number;
      step: number;
      difficulty: number;
      training: number;
      forged: { id: WeaponKind; level: number }[];
      device: 'phone' | 'desktop';
      seed: number;
      cadence: Cadence;
    };

export type ChoiceEvalResult =
  | {
      kind: 'campaign';
      root: SpiritRootId;
      path: string;
      starter: string;
      device: string;
      complete: boolean;
      cleared: number;
      stop: string;
      seconds: number;
      iron: number;
      weapons: string[];
      passives: string[];
      evolutions: number;
      rerollsUsed: number;
    }
  | {
      kind: 'trial';
      step: number;
      seed: number;
      forgeLevel: number;
      state: string;
      seconds: number;
      kings: number;
      level: number;
      weapons: string[];
      passives: string[];
      evolutions: number;
      rerollsUsed: number;
    }
  | {
      kind: 'forged';
      root: SpiritRootId;
      path: string;
      stage: number;
      won: boolean;
      seconds: number;
      forgedTargets: number;
      forgedPicked: number;
      forgedEvolved: number;
      forgedLevelSum: number;
      weapons: string[];
      passives: string[];
      evolutions: number;
      rerollsUsed: number;
    };

const choiceScratch = createChoiceScratch();
const choiceObs = new Float32Array(CHOICE_OBS_DIM);

interface Chooser {
  apply(g: Game): { rerollsUsed: number; evolutions: number };
}

function makeChooser(weights: Float32Array | null): Chooser {
  if (!weights) {
    return {
      apply(g: Game) {
        let rerollsUsed = 0;
        let evolutions = 0;
        for (let guard = 0; g.state === 'upgrade' && guard < 200; guard++) {
          const ch = autoplayChoice(g);
          if (!ch) break;
          if (ch.reroll) {
            rerollsUsed++;
            g.reroll();
          } else {
            if (g.choices[ch.index]?.type === 'evolve') evolutions++;
            g.choose(ch.index);
          }
        }
        return { rerollsUsed, evolutions };
      },
    };
  }
  const w64 = Float64Array.from(weights);
  return {
    apply(g: Game) {
      let rerollsUsed = 0;
      let evolutions = 0;
      for (let guard = 0; g.state === 'upgrade' && guard < 200; guard++) {
        if (g.choices.length === 0) break;
        if (g.choices.length === 1 && g.rerolls === 0) {
          if (g.choices[0].type === 'evolve') evolutions++;
          g.choose(0);
          continue;
        }
        const enc = encodeChoiceObservation(g, choiceObs);
        const fw = forwardChoiceSingle(
          w64,
          enc.obs,
          0,
          enc.numCards,
          enc.canReroll,
          choiceScratch,
          true,
        );
        const a = argmaxMaskedAction(fw.logits, enc.numCards, enc.canReroll);
        if (a === 3) {
          rerollsUsed++;
          g.reroll();
        } else {
          if (g.choices[a]?.type === 'evolve') evolutions++;
          g.choose(a);
        }
      }
      return { rerollsUsed, evolutions };
    },
  };
}

function moveStepFrames(g: Game, cadence: Cadence): number {
  return cadence === 'fixed4' ? 4 : autoplayMoveInterval(g) <= 60 ? 2 : 4;
}

function buildEvalSave(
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
  save.autoplay = true;
  const loaded = readSave(JSON.stringify(save), makeSeeded(seed));
  return loaded.status === 'ok' ? loaded.save : save;
}

function initialBareSave(c: BalanceCase): SaveData {
  return buildEvalSave(c.root, c.path, c.starter, c.seed);
}

function runBareTrial(
  save: SaveData,
  source: Game | null,
  random: () => number,
  c: BalanceCase,
  mover: ReturnType<typeof createMover>,
  cadence: Cadence,
): boolean {
  mover.reset();
  const g = withRandom(random, () => Game.createTribulation(save, source));
  g.random = random;
  g.viewport = c.device === 'phone' ? battleViewport(390, 844) : battleViewport(1365, 900);
  let frame = 0;
  let nextMoveAt = 0;
  while (frame < 600 * 30 && g.state !== 'won') {
    if (g.state === 'lost') break;
    if (frame >= nextMoveAt) {
      g.input = mover.stepMove(g);
      nextMoveAt = frame + moveStepFrames(g, cadence);
    }
    g.update(1 / 30);
    frame++;
  }
  if (g.state !== 'won') return false;
  completeTribulation(save, g.tribulation);
  return true;
}

export function runChoiceEvalTask(
  task: ChoiceEvalTask,
  moverKind: MoverKind,
  choiceWeights: Float32Array | null,
): ChoiceEvalResult {
  const mover = createMover(moverKind);
  const chooser = makeChooser(choiceWeights);

  if (task.kind === 'campaign') {
    const c = task.case;
    const save = initialBareSave(c);
    let stop = 'attempt-cap';
    let pickedIron = 0;
    let totalSec = 0;
    let totalRerolls = 0;
    let totalEvolutions = 0;
    let lastWeapons: string[] = [];
    let lastPassives: string[] = [];

    for (let stage = 0; stage < task.stageCount; stage++) {
      mover.reset();
      const prepRng = makeSeeded(c.seed * 781 + save.runs * 101 + stage * 137);
      let prepOk = true;
      for (let guard = 0; guard < 1000; guard++) {
        if (tribulationDue(save)) {
          if (
            !withRandom(prepRng, () => runBareTrial(save, null, prepRng, c, mover, task.cadence))
          ) {
            stop = 'tribulation-lost';
            prepOk = false;
            break;
          }
          continue;
        }
        if (lifespanInfo(save).remaining === 0) {
          stop = 'expired';
          prepOk = false;
          break;
        }
        if (sectDuesPending(save)) {
          if (save.stones < save.mortal.member!.dues || !settleSectDues(save, false, prepRng)) {
            stop = 'dues-stop';
            prepOk = false;
            break;
          }
          continue;
        }
        break;
      }
      if (!prepOk) break;

      const fightSeedRng = makeSeeded(c.seed);
      const random = makeSeeded(c.seed * 104729 + 1 * 101 + stage * 15485863);
      let g = withRandom(fightSeedRng, () => new Game(save, stage, c.difficulty, random));
      g.viewport = c.device === 'phone' ? battleViewport(390, 844) : battleViewport(1365, 900);

      let frame = 0;
      let nextMoveAt = 0;
      let stageStop = '';
      while (frame < 1200 * 30 && g.state !== 'won') {
        if (g.expired) {
          stageStop = 'expired';
          break;
        }
        if (g.state === 'lost') {
          stageStop = 'lost';
          break;
        }
        if (tribulationDue(save)) {
          const snapshot = g.snapshot();
          save.tribulationReturn = snapshot;
          const wonTrib = runBareTrial(save, g, random, c, mover, task.cadence);
          save.tribulationReturn = null;
          if (!wonTrib) {
            stageStop = 'tribulation-lost';
            break;
          }
          const restored = withRandom(random, () => Game.restore(save, snapshot));
          if (!restored) {
            stageStop = 'restore-failed';
            break;
          }
          g = restored;
          g.random = random;
          g.viewport = c.device === 'phone' ? battleViewport(390, 844) : battleViewport(1365, 900);
          g.resume();
          mover.reset();
        }
        if (g.state === 'upgrade') {
          const st = chooser.apply(g);
          totalRerolls += st.rerollsUsed;
          totalEvolutions += st.evolutions;
        }
        if (g.state === 'won' || g.state === 'lost') continue;
        if (g.state === 'paused') {
          resolveActivity(save, random);
          g.resume();
        }
        if (frame >= nextMoveAt) {
          g.input = mover.stepMove(g);
          nextMoveAt = frame + moveStepFrames(g, task.cadence);
        }
        g.update(1 / 30);
        frame++;
      }

      pickedIron += g.iron;
      totalSec += g.time;
      lastWeapons = g.weapons.map((w) => w.id);
      lastPassives = Object.keys(g.passives);
      const state = stageStop || (g.state === 'won' ? 'won' : 'timeout');
      if (['won', 'lost', 'expired'].includes(state)) {
        settleRun(save, { ...g.snapshot(), victory: state === 'won' });
      }
      stop = state;
      if (state !== 'won') break;
    }

    return {
      kind: 'campaign',
      root: c.root,
      path: c.path,
      starter: c.starter,
      device: c.device,
      complete: save.completed.includes(6),
      cleared: save.completed.length,
      stop,
      seconds: totalSec,
      iron: pickedIron,
      weapons: lastWeapons,
      passives: lastPassives,
      evolutions: totalEvolutions,
      rerollsUsed: totalRerolls,
    };
  }

  if (task.kind === 'forged') {
    const save = buildEvalSave(task.root, task.path, task.starter, task.seed);
    save.unlocked = task.stage;
    save.completed = Array.from({ length: task.stage }, (_, i) => i);
    save.cultivation = Array.from({ length: task.step }, (_, i) => realmCost(i)).reduce(
      (a, b) => a + b,
      0,
    );
    save.training = {
      vitality: task.training,
      power: task.training,
      speed: Math.max(0, task.training - 1),
    };
    save.forge = Object.fromEntries(task.forged.map((f) => [f.id, f.level]));
    save.artifacts = [...new Set([...save.artifacts, ...task.forged.map((f) => f.id)])];
    save.nextTribulationAge = 1e9;
    save.autoplay = true;

    const random = makeSeeded(task.seed * 104729 + task.stage * 15485863);
    const g = withRandom(
      makeSeeded(task.seed),
      () => new Game(save, task.stage, task.difficulty, random),
    );
    g.viewport = task.device === 'phone' ? battleViewport(390, 844) : battleViewport(1365, 900);

    const maxFrames = Math.ceil(Math.min(1200, STAGES[task.stage].minutes * 60 + 240) * 30);
    let nextMoveAt = 0;
    let totalRerolls = 0;
    let totalEvolutions = 0;
    for (
      let frame = 0;
      frame < maxFrames && !g.expired && g.state !== 'won' && g.state !== 'lost';
      frame++
    ) {
      if (g.state === 'upgrade') {
        const st = chooser.apply(g);
        totalRerolls += st.rerollsUsed;
        totalEvolutions += st.evolutions;
      }
      if (g.expired || (g.state as string) === 'won' || (g.state as string) === 'lost') break;
      if (g.state === 'paused') g.resume();
      if (frame >= nextMoveAt) {
        g.input = mover.stepMove(g);
        nextMoveAt = frame + moveStepFrames(g, task.cadence);
      }
      g.update(1 / 30);
    }

    let forgedPicked = 0;
    let forgedEvolved = 0;
    let forgedLevelSum = 0;
    for (const f of task.forged) {
      const ownedW = g.weapons.find((w) => w.id === f.id);
      if (ownedW) {
        forgedPicked++;
        if (ownedW.evolved) forgedEvolved++;
        forgedLevelSum += ownedW.evolved ? 7 : ownedW.level;
      }
    }

    return {
      kind: 'forged',
      root: task.root,
      path: task.path,
      stage: task.stage,
      won: g.state === 'won' && !g.expired,
      seconds: g.time,
      forgedTargets: task.forged.length,
      forgedPicked,
      forgedEvolved,
      forgedLevelSum,
      weapons: g.weapons.map((w) => w.id),
      passives: Object.keys(g.passives),
      evolutions: totalEvolutions,
      rerollsUsed: totalRerolls,
    };
  }

  // Trial task
  const save = freshSave();
  save.unlocked = FINAL_TRIAL_STAGE;
  save.completed = [0, 1, 2, 3, 4, 5];
  save.cultivation = Array.from({ length: task.step }, (_, i) => realmCost(i)).reduce(
    (a, b) => a + b,
    0,
  );
  save.training = { vitality: 10, power: 10, speed: 8 };
  save.forge = Object.fromEntries(
    ['sword', 'orbit', 'lightning', 'pulse', 'fire', 'chain'].map((id) => [id, task.forgeLevel]),
  );
  save.artifacts = [...new Set([...save.artifacts, ...Object.keys(save.forge)])];
  save.autoplay = true;

  const g = new Game(save, FINAL_TRIAL_STAGE, 0, makeSeeded(task.seed));
  mover.reset();
  let nextMoveAt = 0;
  let totalRerolls = 0;
  let totalEvolutions = 0;

  for (let frame = 0; frame < task.maxSeconds * 30 && !['won', 'lost'].includes(g.state); frame++) {
    if (g.state === 'upgrade') {
      const st = chooser.apply(g);
      totalRerolls += st.rerollsUsed;
      totalEvolutions += st.evolutions;
    }
    if (g.state === 'won' || g.state === 'lost') break;
    if (frame >= nextMoveAt) {
      g.input = mover.stepMove(g);
      nextMoveAt = frame + moveStepFrames(g, task.cadence);
    }
    g.update(1 / 30);
  }

  return {
    kind: 'trial',
    step: task.step,
    seed: task.seed,
    forgeLevel: task.forgeLevel,
    state: g.state === 'won' || g.state === 'lost' ? g.state : 'timeout',
    seconds: g.time,
    kings: g.trialBossesDefeated,
    level: g.level,
    weapons: g.weapons.map((w) => w.id),
    passives: Object.keys(g.passives),
    evolutions: totalEvolutions,
    rerollsUsed: totalRerolls,
  };
}

function buildForgedEvalTasks(count: number, cadence: Cadence): ChoiceEvalTask[] {
  const templates: {
    root: SpiritRootId;
    stage: number;
    step: number;
    diff: number;
    training: number;
    levels: number[];
  }[] = [
    { root: 'quad', stage: 3, step: 14, diff: 0, training: 4, levels: [10] },
    { root: 'five', stage: 2, step: 9, diff: 0, training: 2, levels: [10] },
    { root: 'triple', stage: 4, step: 17, diff: 0, training: 4, levels: [9, 7] },
    { root: 'dual', stage: 4, step: 16, diff: 1, training: 3, levels: [10, 8] },
    { root: 'none', stage: 1, step: 8, diff: 0, training: 2, levels: [10] },
    { root: 'triple', stage: 5, step: 19, diff: 0, training: 5, levels: [10, 8] },
  ];
  const paths: CultivationPath[] = ['orthodox', 'demonic', 'dual'];
  const out: ChoiceEvalTask[] = [];
  for (let i = 0; i < count; i++) {
    const tpl = templates[i % templates.length];
    const path = paths[(i + Math.floor(i / templates.length)) % paths.length];
    const device: 'phone' | 'desktop' = i % 2 === 0 ? 'phone' : 'desktop';
    const legalStarters = Object.values(ROOT_STARTERS).flatMap((pair) =>
      path === 'dual' ? pair : [pair[path === 'demonic' ? 1 : 0]],
    );
    const starter = legalStarters[i % legalStarters.length];
    const pool = TREASURES.filter((t) => allowsSchool(path, t.school) && t.id !== starter);
    const forged: { id: WeaponKind; level: number }[] = [];
    for (let k = 0; k < tpl.levels.length; k++) {
      let idx = (i * 7 + k * 13) % pool.length;
      while (forged.some((f) => f.id === pool[idx].id)) {
        idx = (idx + 1) % pool.length;
      }
      forged.push({ id: pool[idx].id, level: tpl.levels[k] });
    }
    out.push({
      kind: 'forged',
      root: tpl.root,
      path,
      starter,
      stage: tpl.stage,
      step: tpl.step,
      difficulty: tpl.diff,
      training: tpl.training,
      forged,
      device,
      seed: 5001 + i,
      cadence,
    });
  }
  return out;
}

export function fastChoiceEvalTasks(cadence: Cadence = 'adaptive'): ChoiceEvalTask[] {
  const tasks: ChoiceEvalTask[] = [];
  const allBare = balanceCases(true, [0]).filter((c) => c.profile === 'bare');
  const pickByRoot: Record<SpiritRootId, number> = {
    heaven: 6,
    variant: 6,
    dual: 24,
    triple: 36,
    quad: 20,
    five: 16,
    none: 12,
  };
  for (const [root, quota] of Object.entries(pickByRoot) as [SpiritRootId, number][]) {
    const pool = allBare.filter((c) => c.root === root);
    const step = Math.max(1, Math.floor(pool.length / quota));
    for (let i = 0, taken = 0; i < pool.length && taken < quota; i += step, taken++) {
      tasks.push({ kind: 'campaign', case: pool[i], stageCount: 6, cadence });
    }
  }
  // All 36 held-out Final Trial tasks
  for (const forgeLevel of [5, 10]) {
    const seeds = forgeLevel === 5 ? [41, 82, 123, 164, 205, 246] : [41, 82, 123];
    for (const step of [15, 18, 21, 23]) {
      for (const seed of seeds) {
        tasks.push({ kind: 'trial', step, seed, forgeLevel, maxSeconds: 1140, cadence });
      }
    }
  }
  tasks.push(...buildForgedEvalTasks(48, cadence));
  return tasks;
}

export function fullChoiceEvalTasks(cadence: Cadence = 'adaptive'): ChoiceEvalTask[] {
  const tasks: ChoiceEvalTask[] = [];
  const ciBare = balanceCases(true, [0]).filter((c) => c.profile === 'bare');
  for (const c of ciBare) {
    tasks.push({ kind: 'campaign', case: c, stageCount: 6, cadence });
  }
  for (const forgeLevel of [5, 10]) {
    const seeds = forgeLevel === 5 ? [41, 82, 123, 164, 205, 246] : [41, 82, 123];
    for (const step of [15, 18, 21, 23]) {
      for (const seed of seeds) {
        tasks.push({ kind: 'trial', step, seed, forgeLevel, maxSeconds: 1140, cadence });
      }
    }
  }
  tasks.push(...buildForgedEvalTasks(120, cadence));
  return tasks;
}

export interface ChoiceEvalSummary {
  campaign: {
    total: number;
    clearedAll: number;
    clearRate: number;
    avgStagesCleared: number;
    avgIron: number;
    avgEvolutions: number;
    avgRerollsUsed: number;
    byRoot: Record<string, { clearedAll: number; total: number; rate: number; avgStages: number }>;
  };
  trial: {
    total: number;
    wins: number;
    winRate: number;
    avgKings: number;
    avgSeconds: number;
    avgLevel: number;
    avgEvolutions: number;
    avgRerollsUsed: number;
  };
  forged: {
    total: number;
    wins: number;
    winRate: number;
    pickRate: number;
    evolveRate: number;
    avgLevel: number;
  };
  topWeapons: { id: string; pct: number }[];
  topPassives: { id: string; pct: number }[];
  bareComposite: number;
  compositeScore: number;
}

export function summarizeChoiceEval(results: ChoiceEvalResult[]): ChoiceEvalSummary {
  const campaigns = results.filter(
    (r): r is Extract<ChoiceEvalResult, { kind: 'campaign' }> => r.kind === 'campaign',
  );
  const trials = results.filter(
    (r): r is Extract<ChoiceEvalResult, { kind: 'trial' }> => r.kind === 'trial',
  );
  const forgedResults = results.filter(
    (r): r is Extract<ChoiceEvalResult, { kind: 'forged' }> => r.kind === 'forged',
  );

  const byRoot: Record<
    string,
    { clearedAll: number; total: number; rate: number; avgStages: number }
  > = {};
  for (const { id } of SPIRIT_ROOTS) {
    const sub = campaigns.filter((c) => c.root === id);
    if (!sub.length) continue;
    const clearedAll = sub.filter((c) => c.cleared >= 6).length;
    const avgStages = sub.reduce((a, b) => a + b.cleared, 0) / sub.length;
    byRoot[id] = { clearedAll, total: sub.length, rate: clearedAll / sub.length, avgStages };
  }

  const campClearedAll = campaigns.filter((c) => c.cleared >= 6).length;
  const campAvgStages = campaigns.length
    ? campaigns.reduce((a, b) => a + b.cleared, 0) / campaigns.length
    : 0;
  const campAvgIron = campaigns.length
    ? campaigns.reduce((a, b) => a + b.iron, 0) / campaigns.length
    : 0;
  const campAvgEvo = campaigns.length
    ? campaigns.reduce((a, b) => a + b.evolutions, 0) / campaigns.length
    : 0;
  const campAvgReroll = campaigns.length
    ? campaigns.reduce((a, b) => a + b.rerollsUsed, 0) / campaigns.length
    : 0;

  const trialWins = trials.filter((t) => t.state === 'won').length;
  const trialAvgKings = trials.length ? trials.reduce((a, b) => a + b.kings, 0) / trials.length : 0;
  const trialAvgSec = trials.length ? trials.reduce((a, b) => a + b.seconds, 0) / trials.length : 0;
  const trialAvgLv = trials.length ? trials.reduce((a, b) => a + b.level, 0) / trials.length : 0;
  const trialAvgEvo = trials.length
    ? trials.reduce((a, b) => a + b.evolutions, 0) / trials.length
    : 0;
  const trialAvgReroll = trials.length
    ? trials.reduce((a, b) => a + b.rerollsUsed, 0) / trials.length
    : 0;

  const forgedTotal = forgedResults.length;
  const forgedWins = forgedResults.filter((r) => r.won).length;
  const forgedTargetsSum = forgedResults.reduce((a, r) => a + r.forgedTargets, 0);
  const forgedPickedSum = forgedResults.reduce((a, r) => a + r.forgedPicked, 0);
  const forgedEvolvedSum = forgedResults.reduce((a, r) => a + r.forgedEvolved, 0);
  const forgedLevelSum = forgedResults.reduce((a, r) => a + r.forgedLevelSum, 0);
  const forgedWinRate = forgedTotal ? forgedWins / forgedTotal : 0;
  const forgedPickRate = forgedTargetsSum ? forgedPickedSum / forgedTargetsSum : 0;
  const forgedEvolveRate = forgedTargetsSum ? forgedEvolvedSum / forgedTargetsSum : 0;
  const forgedAvgLevel = forgedTargetsSum ? forgedLevelSum / forgedTargetsSum : 0;

  const cRate = campaigns.length ? campClearedAll / campaigns.length : 0;
  const tRate = trials.length ? trialWins / trials.length : 0;
  const bareComposite =
    cRate * 45 +
    (campAvgStages / 6) * 20 +
    tRate * 25 +
    (trialAvgKings / TRIAL_BOSS_STAGES.length) * 10;
  const compositeScore =
    forgedTotal > 0 ? bareComposite * 0.8 + forgedWinRate * 100 * 0.2 : bareComposite;

  const wepCounts = new Map<string, number>();
  const pasCounts = new Map<string, number>();
  for (const r of results) {
    for (const wid of r.weapons) wepCounts.set(wid, (wepCounts.get(wid) || 0) + 1);
    for (const pid of r.passives) pasCounts.set(pid, (pasCounts.get(pid) || 0) + 1);
  }
  const denom = Math.max(1, results.length);
  const topWeapons = [...wepCounts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 10)
    .map(([id, cnt]) => ({ id, pct: (cnt / denom) * 100 }));
  const topPassives = [...pasCounts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 10)
    .map(([id, cnt]) => ({ id, pct: (cnt / denom) * 100 }));

  return {
    campaign: {
      total: campaigns.length,
      clearedAll: campClearedAll,
      clearRate: cRate,
      avgStagesCleared: campAvgStages,
      avgIron: campAvgIron,
      avgEvolutions: campAvgEvo,
      avgRerollsUsed: campAvgReroll,
      byRoot,
    },
    trial: {
      total: trials.length,
      wins: trialWins,
      winRate: tRate,
      avgKings: trialAvgKings,
      avgSeconds: trialAvgSec,
      avgLevel: trialAvgLv,
      avgEvolutions: trialAvgEvo,
      avgRerollsUsed: trialAvgReroll,
    },
    forged: {
      total: forgedTotal,
      wins: forgedWins,
      winRate: forgedWinRate,
      pickRate: forgedPickRate,
      evolveRate: forgedEvolveRate,
      avgLevel: forgedAvgLevel,
    },
    topWeapons,
    topPassives,
    bareComposite,
    compositeScore,
  };
}
