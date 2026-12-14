import { autoplayChoice, autoplayInput, autoplayMoveInterval } from '../../src/battle/autoplay.ts';
import { Game } from '../../src/battle/game.ts';
import { battleViewport } from '../../src/battle/view-scale.ts';
import {
  FINAL_TRIAL_STAGE,
  ROOT_STARTERS,
  SPIRIT_ROOTS,
  TRIAL_BOSS_STAGES,
  rootElementsFor,
  treasure,
  type SpiritRootId,
} from '../../src/core/data.ts';
import {
  completeTribulation,
  freshSave,
  lifespanInfo,
  readSave,
  realmCost,
  settleRun,
  tribulationDue,
  type SaveData,
} from '../../src/core/progress.ts';
import { resolveActivity, sectDuesPending, settleSectDues } from '../../src/town/mortal.ts';
import { balanceCases, type BalanceCase } from '../balance/balance-policy.ts';
import { argmaxAction, createForwardScratch, forwardSingle } from './model.ts';
import { OBS_DIM, actionToVector, encodeObservation } from './observation.ts';
import {
  ENDLESS_PRESETS,
  createEndlessSave,
  makeSeeded,
  withRandom,
  type Cadence,
} from './scenarios.ts';

export type EvalTask =
  | { kind: 'campaign'; case: BalanceCase; stageCount: number; cadence: Cadence }
  | {
      kind: 'trial';
      step: number;
      seed: number;
      forgeLevel: number;
      maxSeconds: number;
      cadence: Cadence;
    }
  | { kind: 'endless'; presetIndex: number; seed: number; maxSeconds: number; cadence: Cadence }
  | { kind: 'tribulation'; round: number; seed: number; cadence: Cadence };

export type EvalResult =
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
      iron?: number;
      stages: { stage: number; state: string; seconds: number }[];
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
      minHp: number;
    }
  | {
      kind: 'endless';
      preset: string;
      seed: number;
      round: number;
      bosses: number;
      seconds: number;
      state: string;
    }
  | {
      kind: 'tribulation';
      round: number;
      seed: number;
      state: string;
      cleanWin: boolean;
      seconds: number;
      revives: number;
      hits: number;
      bossPct: number;
    };

const evalScratch = createForwardScratch();
const evalObs = new Float32Array(OBS_DIM);
const evalObs64 = new Float64Array(OBS_DIM);

interface Mover {
  stepMove(g: Game): { x: number; y: number };
  reset(): void;
}

function makeMover(weights: Float32Array | null): Mover {
  if (!weights) {
    return {
      stepMove(g: Game) {
        return autoplayInput(g);
      },
      reset() {},
    };
  }
  const w64 = Float64Array.from(weights);
  let prevAction = 16;
  return {
    stepMove(g: Game) {
      encodeObservation(g, prevAction, evalObs);
      evalObs64.set(evalObs);
      const fw = forwardSingle(w64, evalObs64, 0, evalScratch, true);
      const action = argmaxAction(fw.logits);
      prevAction = action;
      return actionToVector(action);
    },
    reset() {
      prevAction = 16;
    },
  };
}

function moveStepFrames(g: Game, cadence: Cadence): number {
  return cadence === 'fixed4' ? 4 : autoplayMoveInterval(g) <= 60 ? 2 : 4;
}

function initialBareSave(c: BalanceCase): SaveData {
  const element = treasure(c.starter).element;
  const elements = rootElementsFor(c.root, [element], makeSeeded(c.seed * 913));
  const pool =
    c.path === 'dual'
      ? Object.values(ROOT_STARTERS).flat()
      : Object.values(ROOT_STARTERS).map((pair) => pair[c.path === 'demonic' ? 1 : 0]);
  const save = withRandom(makeSeeded(c.seed * 4153), () =>
    freshSave(
      c.root,
      elements,
      c.path,
      c.root === 'none'
        ? () => (pool.indexOf(c.starter) + 0.1) / pool.length
        : makeSeeded(c.seed * 104729),
    ),
  );
  if (save.starter !== c.starter && c.path === 'dual' && save.artifacts.includes(c.starter)) {
    save.starter = c.starter;
  }
  save.autoplay = true;
  const loaded = readSave(JSON.stringify(save), makeSeeded(c.seed));
  return loaded.status === 'ok' ? loaded.save : save;
}

function runBareTrial(
  save: SaveData,
  source: Game | null,
  random: () => number,
  c: BalanceCase,
  mover: Mover,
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

function runCampaignTask(
  task: Extract<EvalTask, { kind: 'campaign' }>,
  weights: Float32Array | null,
): EvalResult {
  const c = task.case;
  const save = initialBareSave(c);
  const mover = makeMover(weights);
  const stages: { stage: number; state: string; seconds: number }[] = [];
  let stop = 'attempt-cap';
  let pickedIron = 0;

  for (let stage = 0; stage < task.stageCount; stage++) {
    mover.reset();
    const prepRng = makeSeeded(c.seed * 781 + save.runs * 101 + stage * 137);
    let prepOk = true;
    for (let guard = 0; guard < 1000; guard++) {
      if (tribulationDue(save)) {
        if (!withRandom(prepRng, () => runBareTrial(save, null, prepRng, c, mover, task.cadence))) {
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
      for (let guard = 0; g.state === 'upgrade' && guard < 200; guard++) {
        const choice = autoplayChoice(g);
        if (!choice) break;
        if (choice.reroll) g.reroll();
        else g.choose(choice.index);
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
    const state = stageStop || (g.state === 'won' ? 'won' : 'timeout');
    if (['won', 'lost', 'expired'].includes(state)) {
      settleRun(save, { ...g.snapshot(), victory: state === 'won' });
    }
    stages.push({ stage, state, seconds: g.time });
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
    seconds: stages.reduce((acc, s) => acc + s.seconds, 0),
    iron: pickedIron,
    stages,
  };
}

function runTrialTask(
  task: Extract<EvalTask, { kind: 'trial' }>,
  weights: Float32Array | null,
): EvalResult {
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
  const mover = makeMover(weights);
  let minHp = g.player.hp;
  let nextMoveAt = 0;

  for (let frame = 0; frame < task.maxSeconds * 30 && !['won', 'lost'].includes(g.state); frame++) {
    for (let guard = 0; g.state === 'upgrade' && guard < 200; guard++) {
      const ch = autoplayChoice(g);
      if (!ch) break;
      if (ch.reroll) g.reroll();
      else g.choose(ch.index);
    }
    if (g.state === 'won' || g.state === 'lost') break;
    if (frame >= nextMoveAt) {
      g.input = mover.stepMove(g);
      nextMoveAt = frame + moveStepFrames(g, task.cadence);
    }
    g.update(1 / 30);
    if (g.player.hp < minHp) minHp = g.player.hp;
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
    minHp: Math.max(0, minHp),
  };
}

function runEndlessTask(
  task: Extract<EvalTask, { kind: 'endless' }>,
  weights: Float32Array | null,
): EvalResult {
  const preset = ENDLESS_PRESETS[task.presetIndex];
  const save = createEndlessSave(preset, 'heaven', task.seed);
  const g = Game.createEndless(save, { ...preset.loadout, start: 1 }, makeSeeded(task.seed));
  g.viewport = battleViewport(1365, 900);
  const mover = makeMover(weights);
  let nextMoveAt = 0;

  for (let frame = 0; frame < task.maxSeconds * 30 && g.state !== 'lost'; frame++) {
    if (frame >= nextMoveAt) {
      g.input = mover.stepMove(g);
      nextMoveAt = frame + moveStepFrames(g, task.cadence);
    }
    g.update(1 / 30);
  }

  return {
    kind: 'endless',
    preset: preset.name,
    seed: task.seed,
    round: g.endlessRound,
    bosses: g.endlessBosses,
    seconds: g.time,
    state: g.state === 'lost' ? 'lost' : 'timeout',
  };
}

function runTribulationTask(
  task: Extract<EvalTask, { kind: 'tribulation' }>,
  weights: Float32Array | null,
): EvalResult {
  const rand = makeSeeded(task.seed);
  const save = withRandom(rand, () => freshSave());
  save.cultivation = 1e9;
  save.unlocked = FINAL_TRIAL_STAGE;
  save.training = { vitality: 20, power: 20, speed: 20 };
  save.tribulations = task.round - 1;
  save.nextTribulationAge = 20000;
  save.age = 20000;
  save.autoplay = true;
  const source = new Game(save, FINAL_TRIAL_STAGE, 0, rand);
  source.level = 100;
  source.weapons = ['sword', 'orbit', 'lightning', 'pulse', 'fire', 'chain'].map((id) => ({
    id: id as 'sword',
    level: 6,
    evolved: true,
    timer: 0,
  }));
  source.passives = { guard: 5, duration: 5, haste: 5, power: 5 };
  save.forge = Object.fromEntries(source.weapons.map((w) => [w.id, 10]));
  const g = withRandom(rand, () => Game.createTribulation(save, source));
  g.random = rand;
  let hits = 0;
  g.onEvent = (e) => {
    if (e === 'hurt') hits++;
  };
  const mover = makeMover(weights);
  let nextMoveAt = 0;

  for (let frame = 0; frame < 600 * 30; frame++) {
    if (g.state === 'won') break;
    if (g.state === 'lost' && !g.revive()) break;
    if (frame >= nextMoveAt) {
      g.input = mover.stepMove(g);
      nextMoveAt = frame + moveStepFrames(g, task.cadence);
    }
    g.update(1 / 30);
  }

  return {
    kind: 'tribulation',
    round: task.round,
    seed: task.seed,
    state: g.state,
    cleanWin: g.state === 'won' && g.revivesUsed === 0,
    seconds: g.time,
    revives: g.revivesUsed,
    hits,
    bossPct: Math.round(((g.boss?.hp ?? 0) / Math.max(1, g.boss?.maxHp ?? 1)) * 100),
  };
}

export function runEvalTask(task: EvalTask, weights: Float32Array | null): EvalResult {
  if (task.kind === 'campaign') return runCampaignTask(task, weights);
  if (task.kind === 'trial') return runTrialTask(task, weights);
  if (task.kind === 'endless') return runEndlessTask(task, weights);
  return runTribulationTask(task, weights);
}

export function fastEvalTasks(cadence: Cadence): EvalTask[] {
  const tasks: EvalTask[] = [];
  const allBare = balanceCases(true, [0]).filter((c) => c.profile === 'bare');
  const pickByRoot: Record<SpiritRootId, number> = {
    heaven: 6,
    variant: 6,
    dual: 24,
    triple: 30,
    quad: 16,
    five: 16,
    none: 12,
  };
  for (const [root, quota] of Object.entries(pickByRoot) as [SpiritRootId, number][]) {
    if (quota <= 0) continue;
    const pool = allBare.filter((c) => c.root === root);
    const step = Math.max(1, Math.floor(pool.length / quota));
    for (let i = 0, taken = 0; i < pool.length && taken < quota; i += step, taken++) {
      tasks.push({ kind: 'campaign', case: pool[i], stageCount: 6, cadence });
    }
  }
  for (const step of [15, 18, 21, 23]) {
    for (const seed of [41, 82, 123]) {
      tasks.push({ kind: 'trial', step, seed, forgeLevel: 5, maxSeconds: 1140, cadence });
    }
  }
  for (let p = 0; p < 4; p++) {
    for (const seed of [41, 82, 123, 164]) {
      tasks.push({ kind: 'endless', presetIndex: p, seed, maxSeconds: 450, cadence });
    }
  }
  for (let round = 1; round <= 5; round++) {
    for (const seed of [41, 164, 287]) {
      tasks.push({ kind: 'tribulation', round, seed, cadence });
    }
  }
  for (let round = 6; round <= 12; round++) {
    for (const seed of [41, 164]) {
      tasks.push({ kind: 'tribulation', round, seed, cadence });
    }
  }
  return tasks;
}

export function fullEvalTasks(cadence: Cadence): EvalTask[] {
  const tasks: EvalTask[] = [];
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
  const endlessSeeds = [41, 82, 123, 164, 205, 246, 287, 328, 369, 410, 451, 492];
  for (let p = 0; p < 4; p++) {
    for (const seed of endlessSeeds) {
      tasks.push({ kind: 'endless', presetIndex: p, seed, maxSeconds: 900, cadence });
    }
  }
  for (let round = 1; round <= 5; round++) {
    for (const seed of [41, 82, 123, 164, 205, 246, 287, 328, 369]) {
      tasks.push({ kind: 'tribulation', round, seed, cadence });
    }
  }
  for (let round = 6; round <= 12; round++) {
    for (const seed of [41, 82, 123, 164, 205]) {
      tasks.push({ kind: 'tribulation', round, seed, cadence });
    }
  }
  return tasks;
}

export interface EvalSummary {
  campaign: {
    total: number;
    clearedAll: number;
    clearRate: number;
    avgStagesCleared: number;
    avgIron: number;
    byRoot: Record<string, { clearedAll: number; total: number; rate: number; avgStages: number }>;
  };
  trial: {
    total: number;
    wins: number;
    winRate: number;
    avgKings: number;
    avgSeconds: number;
    avgLevel: number;
  };
  endless: {
    total: number;
    avgRound: number;
    maxRound: number;
    avgBosses: number;
    avgSeconds: number;
  };
  tribulation: {
    total: number;
    wins: number;
    winRate: number;
    cleanWins: number;
    cleanWinRate: number;
    avgRevives: number;
    avgHits: number;
  };
  highTrib: {
    total: number;
    wins: number;
    winRate: number;
    cleanWins: number;
    cleanWinRate: number;
    avgRevives: number;
    avgHits: number;
    byRound: Record<number, { total: number; wins: number; cleanWins: number; avgHits: number }>;
  };
  compositeScore: number;
}

export function summarizeEval(results: EvalResult[]): EvalSummary {
  const campaigns = results.filter(
    (r): r is Extract<EvalResult, { kind: 'campaign' }> => r.kind === 'campaign',
  );
  const trials = results.filter(
    (r): r is Extract<EvalResult, { kind: 'trial' }> => r.kind === 'trial',
  );
  const endlesses = results.filter(
    (r): r is Extract<EvalResult, { kind: 'endless' }> => r.kind === 'endless',
  );
  const tribs = results.filter(
    (r): r is Extract<EvalResult, { kind: 'tribulation' }> =>
      r.kind === 'tribulation' && r.round <= 5,
  );
  const highTribs = results.filter(
    (r): r is Extract<EvalResult, { kind: 'tribulation' }> =>
      r.kind === 'tribulation' && r.round >= 6,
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
    ? campaigns.reduce((a, b) => a + (b.iron ?? 0), 0) / campaigns.length
    : 0;

  const trialWins = trials.filter((t) => t.state === 'won').length;
  const trialAvgKings = trials.length ? trials.reduce((a, b) => a + b.kings, 0) / trials.length : 0;
  const trialAvgSec = trials.length ? trials.reduce((a, b) => a + b.seconds, 0) / trials.length : 0;
  const trialAvgLevel = trials.length ? trials.reduce((a, b) => a + b.level, 0) / trials.length : 0;

  const endAvgRound = endlesses.length
    ? endlesses.reduce((a, b) => a + b.round, 0) / endlesses.length
    : 0;
  const endMaxRound = endlesses.reduce((m, b) => Math.max(m, b.round), 0);
  const endAvgBosses = endlesses.length
    ? endlesses.reduce((a, b) => a + b.bosses, 0) / endlesses.length
    : 0;
  const endAvgSec = endlesses.length
    ? endlesses.reduce((a, b) => a + b.seconds, 0) / endlesses.length
    : 0;

  const tribWins = tribs.filter((t) => t.state === 'won').length;
  const tribCleanWins = tribs.filter((t) => t.cleanWin).length;
  const tribAvgRev = tribs.length ? tribs.reduce((a, b) => a + b.revives, 0) / tribs.length : 0;
  const tribAvgHits = tribs.length ? tribs.reduce((a, b) => a + b.hits, 0) / tribs.length : 0;

  const highWins = highTribs.filter((t) => t.state === 'won').length;
  const highCleanWins = highTribs.filter((t) => t.cleanWin).length;
  const highAvgRev = highTribs.length
    ? highTribs.reduce((a, b) => a + b.revives, 0) / highTribs.length
    : 0;
  const highAvgHits = highTribs.length
    ? highTribs.reduce((a, b) => a + b.hits, 0) / highTribs.length
    : 0;
  const highByRound: Record<
    number,
    { total: number; wins: number; cleanWins: number; avgHits: number }
  > = {};
  for (let round = 6; round <= 12; round++) {
    const sub = highTribs.filter((t) => t.round === round);
    if (!sub.length) continue;
    highByRound[round] = {
      total: sub.length,
      wins: sub.filter((t) => t.state === 'won').length,
      cleanWins: sub.filter((t) => t.cleanWin).length,
      avgHits: sub.reduce((a, b) => a + b.hits, 0) / sub.length,
    };
  }

  const cRate = campaigns.length ? campClearedAll / campaigns.length : 0;
  const tRate = trials.length ? trialWins / trials.length : 0;
  const tribRate = tribs.length ? tribWins / tribs.length : 0;
  const tribCleanRate = tribs.length ? tribCleanWins / tribs.length : 0;

  // Composite score balanced across all 4 battlefields (~20-35 pts per mode)
  const compositeScore =
    cRate * 35 +
    (campAvgStages / 6) * 10 +
    (tRate * 20 + (trialAvgKings / TRIAL_BOSS_STAGES.length) * 10) +
    (endAvgRound * 2.0 + endAvgBosses * 0.15) +
    (tribRate * 15 + tribCleanRate * 15 - tribAvgHits * 0.15);

  return {
    campaign: {
      total: campaigns.length,
      clearedAll: campClearedAll,
      clearRate: cRate,
      avgStagesCleared: campAvgStages,
      avgIron: campAvgIron,
      byRoot,
    },
    trial: {
      total: trials.length,
      wins: trialWins,
      winRate: tRate,
      avgKings: trialAvgKings,
      avgSeconds: trialAvgSec,
      avgLevel: trialAvgLevel,
    },
    endless: {
      total: endlesses.length,
      avgRound: endAvgRound,
      maxRound: endMaxRound,
      avgBosses: endAvgBosses,
      avgSeconds: endAvgSec,
    },
    tribulation: {
      total: tribs.length,
      wins: tribWins,
      winRate: tribRate,
      cleanWins: tribCleanWins,
      cleanWinRate: tribCleanRate,
      avgRevives: tribAvgRev,
      avgHits: tribAvgHits,
    },
    highTrib: {
      total: highTribs.length,
      wins: highWins,
      winRate: highTribs.length ? highWins / highTribs.length : 0,
      cleanWins: highCleanWins,
      cleanWinRate: highTribs.length ? highCleanWins / highTribs.length : 0,
      avgRevives: highAvgRev,
      avgHits: highAvgHits,
      byRound: highByRound,
    },
    compositeScore,
  };
}
