import assert from 'node:assert/strict';
import { autoplayChoice, autoplayInput, autoplayMoveInterval } from '../../src/battle/autoplay.ts';
import { Game } from '../../src/battle/game.ts';
import { createStrongAutoplay } from '../../src/battle/neural-autoplay.ts';
import type { StrongWeights } from '../../src/battle/neural-weights.ts';
import { battleViewport } from '../../src/battle/view-scale.ts';
import {
  CULTIVATION_PATHS,
  FINAL_TRIAL_STAGE,
  ROOT_STARTERS,
  SPIRIT_ROOTS,
  rootElementsFor,
  treasure,
  type CultivationPath,
  type SpiritRootId,
  type WeaponKind,
} from '../../src/core/data.ts';
import { minimumDifficulty } from '../../src/core/life-mode.ts';
import {
  completeTribulation,
  freshSave,
  lifespanInfo,
  readSave,
  settleRun,
  tribulationDue,
  type SaveData,
} from '../../src/core/progress.ts';
import {
  createMacroCycleState,
  executeMacroPrepAction,
  resetCycleAfterBattle,
  resolveFightAction,
} from '../../src/macro/macro-actions.ts';
import type { MacroWeights } from '../../src/macro/macro-weights.ts';
import { createMacroAiInstance } from '../../src/macro/neural-macro.ts';
import {
  MACRO_BENCHMARK_SEEDS_PER_GROUP,
  MACRO_REPORT_LIFE_MODES,
  type MacroReportLifeMode,
} from '../../src/services/macro-report.ts';
import {
  resolveActivity,
  sectDues,
  sectDuesPending,
  settleSectDues,
} from '../../src/town/mortal.ts';
import type { Device } from '../balance/balance-policy.ts';

export interface MacroCase {
  lifeMode: MacroReportLifeMode;
  root: SpiritRootId;
  path: CultivationPath;
  starter: WeaponKind;
  device: Device;
  seed: number;
  key: string;
}

export interface MacroCampaignSample {
  key: string;
  case: MacroCase;
  sixCleared: boolean;
  trialCleared: boolean;
  battles: number;
  age: number;
  seconds: number;
  stop: string;
}

const MAX_MACRO_STEPS = 2000;
const MAX_MACRO_BATTLES = 120;
const MAX_STAGE_SECONDS = 1200;
const MAX_TRIAL_STAGE_SECONDS = 1140;
const MAX_TRIBULATION_SECONDS = 600;

function seededRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

function withRandom<T>(random: () => number, action: () => T): T {
  const previous = Math.random;
  Math.random = random;
  try {
    return action();
  } finally {
    Math.random = previous;
  }
}

export function macroCaseKey(c: Omit<MacroCase, 'key'>): string {
  return [c.lifeMode, c.root, c.path, c.starter, c.device, c.seed].join('/');
}

export function macroBenchmarkCases(): MacroCase[] {
  const cases: MacroCase[] = [];
  for (const [modeIdx, { id: lifeMode }] of MACRO_REPORT_LIFE_MODES.entries()) {
    for (const [rootIdx, { id: root }] of SPIRIT_ROOTS.entries()) {
      for (const [pathIdx, { id: path }] of CULTIVATION_PATHS.entries()) {
        const starters = Object.values(ROOT_STARTERS).flatMap((pair) =>
          path === 'dual' ? pair : [pair[path === 'demonic' ? 1 : 0]],
        );
        for (let i = 0; i < MACRO_BENCHMARK_SEEDS_PER_GROUP; i++) {
          const starter = starters[i % starters.length];
          const device: Device = i % 2 === 0 ? 'phone' : 'desktop';
          const seed = 101 * (i + 1) + rootIdx * 997 + pathIdx * 31 + modeIdx * 7001;
          const base = { lifeMode, root, path, starter, device, seed };
          cases.push({ ...base, key: macroCaseKey(base) });
        }
      }
    }
  }
  return cases;
}

export function buildMacroInitialSave(c: MacroCase): SaveData {
  const element = treasure(c.starter).element;
  const elements = rootElementsFor(c.root, [element], seededRng(c.seed * 913));
  const pool =
    c.path === 'dual'
      ? Object.values(ROOT_STARTERS).flat()
      : Object.values(ROOT_STARTERS).map((pair) => pair[c.path === 'demonic' ? 1 : 0]);
  const save = withRandom(seededRng(c.seed * 4153), () =>
    freshSave(
      c.root,
      elements,
      c.path,
      c.root === 'none'
        ? () => (pool.indexOf(c.starter) + 0.1) / pool.length
        : seededRng(c.seed * 104729),
    ),
  );
  if (save.starter !== c.starter && c.path === 'dual' && save.artifacts.includes(c.starter)) {
    save.starter = c.starter;
  }
  save.lifeMode = c.lifeMode;
  save.difficulty = minimumDifficulty(save);
  save.autoplay = true;
  save.autoplayBuild = { mode: 'strong', targets: ['', '', '', '', '', ''] };
  const loaded = readSave(JSON.stringify(save), seededRng(c.seed));
  assert.equal(loaded.status, 'ok', `初始存档读取失败：${c.key}`);
  return loaded.save;
}

function viewport(g: Game, device: Device): void {
  g.viewport = device === 'phone' ? battleViewport(390, 844) : battleViewport(1365, 900);
}

type BattleAi = ReturnType<typeof createStrongAutoplay>;

function runTribulation(
  save: SaveData,
  source: Game | null,
  random: () => number,
  device: Device,
  battleAi: BattleAi,
): { won: boolean; seconds: number } {
  battleAi.reset();
  const g = withRandom(random, () => Game.createTribulation(save, source));
  g.random = random;
  viewport(g, device);
  let frame = 0;
  let nextMove = 0;
  while (frame < MAX_TRIBULATION_SECONDS * 30 && g.state !== 'won') {
    if (g.state === 'lost') break;
    if (frame >= nextMove) {
      g.input = battleAi.input(g) ?? autoplayInput(g);
      nextMove = frame + (autoplayMoveInterval(g) <= 60 ? 2 : 4);
    }
    g.update(1 / 30);
    frame++;
  }
  if (g.state !== 'won') return { won: false, seconds: g.time };
  assert.ok(completeTribulation(save, g.tribulation), '天劫通关状态写入失败');
  return { won: true, seconds: g.time };
}

function resolveBoundaries(
  save: SaveData,
  random: () => number,
  device: Device,
  battleAi: BattleAi,
): { ok: boolean; stop: string; seconds: number } {
  let seconds = 0;
  for (let guard = 0; guard < 64; guard++) {
    if (save.completed.includes(FINAL_TRIAL_STAGE)) {
      return { ok: false, stop: 'trial-cleared', seconds };
    }
    if (lifespanInfo(save).remaining <= 0) {
      return { ok: false, stop: 'expired', seconds };
    }
    if (save.mortal.marketSocial?.ambush) {
      return { ok: false, stop: 'ambush', seconds };
    }
    if (tribulationDue(save)) {
      const res = runTribulation(save, null, random, device, battleAi);
      seconds += res.seconds;
      if (!res.won) return { ok: false, stop: 'tribulation-lost', seconds };
      continue;
    }
    if (sectDuesPending(save)) {
      const due = Math.min(save.mortal.member!.dues, sectDues(save).stones);
      assert.ok(settleSectDues(save, save.stones < due, random));
      continue;
    }
    if (save.mortal.activity) {
      if (!resolveActivity(save, random)) return { ok: false, stop: 'activity-blocked', seconds };
      continue;
    }
    return { ok: true, stop: '', seconds };
  }
  return { ok: false, stop: 'boundary-cap', seconds };
}

function runStageBattle(
  save: SaveData,
  stage: number,
  difficulty: number,
  random: () => number,
  device: Device,
  battleAi: BattleAi,
): { state: string; seconds: number } {
  battleAi.reset();
  let g = withRandom(random, () => new Game(save, stage, difficulty, random));
  viewport(g, device);

  let frame = 0;
  let nextMove = 0;
  let stop = '';
  let extraSeconds = 0;
  const maxFrames =
    (stage === FINAL_TRIAL_STAGE ? MAX_TRIAL_STAGE_SECONDS : MAX_STAGE_SECONDS) * 30;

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
      const res = runTribulation(save, g, random, device, battleAi);
      extraSeconds += res.seconds;
      save.tribulationReturn = null;
      if (!res.won) {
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
      viewport(g, device);
      g.resume();
      battleAi.reset();
      nextMove = frame;
    }
    for (let guard = 0; g.state === 'upgrade'; guard++) {
      assert.ok(guard < 200, '升级循环不能无止境');
      const choice = battleAi.choice(g) ?? autoplayChoice(g);
      assert.ok(choice);
      if (choice.reroll) assert.ok(g.reroll());
      else assert.ok(g.choose(choice.index));
    }
    if (g.state === 'won' || g.state === 'lost') continue;
    if (g.state === 'paused') {
      resolveActivity(save, random);
      g.resume();
    }
    assert.equal(g.state, 'playing');
    if (frame >= nextMove) {
      g.input = battleAi.input(g) ?? autoplayInput(g);
      nextMove = frame + (autoplayMoveInterval(g) <= 60 ? 2 : 4);
    }
    g.update(1 / 30);
    frame++;
  }

  const state = stop || (g.state === 'won' ? 'won' : 'timeout');
  if (state !== 'tribulation-lost' && state !== 'restore-failed') {
    settleRun(save, { ...g.snapshot(), victory: state === 'won' });
  }
  return { state, seconds: g.time + extraSeconds };
}

export function simulateMacroCampaign(
  c: MacroCase,
  battleWeights: StrongWeights,
  macroWeights: MacroWeights,
  prepareSave?: (save: SaveData) => void,
): MacroCampaignSample {
  const save = buildMacroInitialSave(c);
  assert.equal(save.spiritRoot, c.root, '初始灵根不符');
  prepareSave?.(save);
  const rng = seededRng(c.seed * 65537 + (c.lifeMode === 'extreme' ? 131 : 0));
  const battleAi = createStrongAutoplay(battleWeights);
  const macroAi = createMacroAiInstance(macroWeights);
  const cycle = createMacroCycleState();

  let battles = 0;
  let seconds = 0;
  let stop = 'step-cap';

  for (let stepIdx = 0; stepIdx < MAX_MACRO_STEPS; stepIdx++) {
    const boundary = resolveBoundaries(save, rng, c.device, battleAi);
    seconds += boundary.seconds;
    if (!boundary.ok) {
      stop = boundary.stop;
      break;
    }

    const rec = macroAi.recommend(save, cycle, 1, false);
    if (rec.blocked || !rec.items.length) {
      stop = rec.blocked ? rec.blocker : 'no-action';
      break;
    }
    const action = rec.items[0].action;
    const exec = withRandom(rng, () => executeMacroPrepAction(save, action, cycle, rng));
    if (!exec.ok) {
      stop = 'invalid-action';
      break;
    }
    if (!exec.isFight) continue;

    if (battles >= MAX_MACRO_BATTLES) {
      stop = 'run-cap';
      break;
    }
    const target = resolveFightAction(save, action) ?? {
      stage: Math.min(5, save.unlocked),
      difficulty: minimumDifficulty(save),
    };
    const battleRng = seededRng(c.seed * 65537 + save.runs * 131 + target.stage * 97);
    const res = runStageBattle(
      save,
      target.stage,
      target.difficulty,
      battleRng,
      c.device,
      battleAi,
    );
    battles++;
    seconds += res.seconds;
    resetCycleAfterBattle(cycle, target.stage, res.state === 'won');

    if (save.completed.includes(FINAL_TRIAL_STAGE)) {
      stop = 'trial-cleared';
      break;
    }
    if (c.lifeMode === 'extreme' && (res.state === 'lost' || res.state === 'timeout')) {
      stop = 'extreme-lost';
      break;
    }
    if (
      res.state === 'expired' ||
      res.state === 'tribulation-lost' ||
      res.state === 'restore-failed'
    ) {
      stop = res.state;
      break;
    }
  }

  assert.equal(
    save.adUsage.revive + save.adUsage.lifespan + save.adUsage.supplies + save.adUsage.root,
    0,
    '超级 AI 仙途托管测评须全程零广告',
  );
  const startRoot = SPIRIT_ROOTS.find((r) => r.id === c.root);
  const finalRoot = SPIRIT_ROOTS.find((r) => r.id === save.spiritRoot);
  assert.ok(
    startRoot && finalRoot && finalRoot.rate >= startRoot.rate,
    `终局灵根异常：${save.spiritRoot}`,
  );

  return {
    key: c.key,
    case: c,
    sixCleared: [0, 1, 2, 3, 4, 5].every((s) => save.completed.includes(s)),
    trialCleared: save.completed.includes(FINAL_TRIAL_STAGE),
    battles,
    age: save.age,
    seconds,
    stop,
  };
}
