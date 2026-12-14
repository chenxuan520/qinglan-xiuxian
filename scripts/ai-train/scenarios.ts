import { autoplayChoice, autoplayMoveInterval } from '../../src/battle/autoplay.ts';
import { Game } from '../../src/battle/game.ts';
import type { Enemy } from '../../src/battle/game-types.ts';
import type { EndlessLoadout } from '../../src/battle/endless.ts';
import { battleViewport } from '../../src/battle/view-scale.ts';
import {
  CULTIVATION_PATHS,
  FINAL_TRIAL_STAGE,
  MAX_FORGE_LEVEL,
  MAX_RUN_LEVEL,
  MAX_WEAPON_LEVEL,
  ROOT_STARTERS,
  STAGES,
  TREASURES,
  TRIAL_BOSS_TIMES,
  rootElementsFor,
  treasure,
  xpNeeded,
  type CultivationPath,
  type SpiritRootId,
  type WeaponKind,
} from '../../src/core/data.ts';
import {
  completeTribulation,
  freshSave,
  realmCost,
  readSave,
  tribulationDue,
  type SaveData,
} from '../../src/core/progress.ts';
import {
  IN_CHANNELS,
  NUM_SECTORS,
  OBS_DIM,
  SECTOR_CHANNELS,
  actionToVector,
  encodeObservation,
} from './observation.ts';

export type Mode = 'normal' | 'trial' | 'endless' | 'tribulation';
export type Cadence = 'adaptive' | 'fixed4';

export interface EndlessTrainingPreset {
  name: string;
  path: CultivationPath;
  loadout: EndlessLoadout;
}

export const ENDLESS_PRESETS: EndlessTrainingPreset[] = [
  {
    name: '正统均衡',
    path: 'orthodox',
    loadout: {
      weapons: ['sword', 'orbit', 'lightning', 'pulse', 'dragon', 'pagoda'],
      passives: ['power', 'haste', 'guard', 'area'],
    },
  },
  {
    name: '正统远程控制',
    path: 'orthodox',
    loadout: {
      weapons: ['sword', 'ice', 'arrow', 'meteor', 'beads', 'fan'],
      passives: ['haste', 'area', 'duration', 'crit'],
    },
  },
  {
    name: '魔道爆发',
    path: 'demonic',
    loadout: {
      weapons: ['skull', 'scythe', 'bloodpool', 'nail', 'shard', 'fire'],
      passives: ['blood', 'frenzy', 'abyss', 'devour'],
    },
  },
  {
    name: '兼修互济主流',
    path: 'dual',
    loadout: {
      weapons: ['sword', 'lightning', 'dragon', 'skull', 'scythe', 'bloodpool'],
      passives: ['power', 'guard', 'blood', 'frenzy'],
    },
  },
  {
    name: '近身重器',
    path: 'dual',
    loadout: {
      weapons: ['orbit', 'pulse', 'umbrella', 'cauldron', 'bloodpool', 'axe'],
      passives: ['guard', 'bone', 'devour', 'area'],
    },
  },
  {
    name: '兼修术法混搭',
    path: 'dual',
    loadout: {
      weapons: ['talisman', 'poison', 'qin', 'beads', 'fire', 'chain'],
      passives: ['power', 'haste', 'duration', 'spirit'],
    },
  },
];

export function makeSeeded(seed: number): () => number {
  let state = seed >>> 0 || 1;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

export function withRandom<T>(random: () => number, action: () => T): T {
  const prev = Math.random;
  Math.random = random;
  try {
    return action();
  } finally {
    Math.random = prev;
  }
}

export function applyViewport(g: Game, device: 'phone' | 'desktop'): void {
  g.viewport = device === 'phone' ? battleViewport(390, 844) : battleViewport(1365, 900);
}

export function resolveUpgrades(g: Game): void {
  for (let guard = 0; g.state === 'upgrade' && guard < 200; guard++) {
    const choice = autoplayChoice(g);
    if (!choice) break;
    if (choice.reroll) g.reroll();
    else g.choose(choice.index);
  }
}

function grantLevelsForBossPhase(g: Game, targetLevel: number): void {
  const cap = Math.min(MAX_RUN_LEVEL, Math.max(g.level, targetLevel));
  for (let guard = 0; g.level < cap && guard < 200; guard++) {
    g.xp = xpNeeded(g.level);
    g.update(1 / 1000);
    resolveUpgrades(g);
  }
  g.xp = 0;
  g.player.hp = g.player.maxHp;
  g.enemies = [];
  g.shots = [];
  g.zones = [];
  g.pickups = [];
  g.damageTaken = {};
}

export function totalDamageTaken(g: Game): number {
  let total = 0;
  for (const val of Object.values(g.damageTaken)) total += val;
  return total;
}

function cultivationAtStep(step: number): number {
  let total = 0;
  for (let i = 0; i < step; i++) total += realmCost(i);
  return total;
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
  'none',
  'heaven',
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

// Focus Normal slots on measured failure bottlenecks (S1, S2, S3, S5, S6 太虚劫灵)
// while keeping regression coverage on S4.
const NORMAL_STAGE_SCHEDULE = [
  0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 1, 2, 2, 2, 2, 2, 3, 3, 3, 4, 4, 4, 4, 4, 4, 5, 5, 5, 5, 5, 5, 5,
  5, 5, 5, 5, 5, 5, 5,
];

const TRIAL_ROOTS: SpiritRootId[] = ['heaven', 'variant', 'dual'];
const PATHS: CultivationPath[] = CULTIVATION_PATHS.map((p) => p.id);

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

export function createEndlessSave(
  preset: EndlessTrainingPreset,
  root: SpiritRootId,
  seed: number,
): SaveData {
  const rand = makeSeeded(seed * 997);
  const firstEl = treasure(preset.loadout.weapons[0]).element;
  const elements = rootElementsFor(root, [firstEl], rand);
  const save = withRandom(rand, () => freshSave(root, elements, preset.path, rand));
  save.unlocked = FINAL_TRIAL_STAGE;
  save.completed = [0, 1, 2, 3, 4, 5, 6];
  save.cultivation = 1e9;
  save.training = { vitality: 20, power: 20, speed: 20 };
  save.artifacts = [...new Set([...save.artifacts, ...preset.loadout.weapons])];
  save.forge = Object.fromEntries(preset.loadout.weapons.map((id) => [id, MAX_FORGE_LEVEL]));
  save.starter = preset.loadout.weapons[0];
  save.autoplay = true;
  save.mortal.member = null;
  return save;
}

export function createTrainingGame(
  mode: Mode,
  seed: number,
  slot: number,
): { game: Game; maxTime: number } {
  const rng = makeSeeded(seed * 104729 + slot * 7919);
  const device: 'phone' | 'desktop' = rng() < 0.5 ? 'phone' : 'desktop';

  if (mode === 'normal') {
    const root = NORMAL_ROOTS[Math.floor(rng() * NORMAL_ROOTS.length)];
    let stage: number;
    if (root === 'none') {
      stage = rng() < 0.85 ? 0 : 1;
    } else if (root === 'five') {
      const u = rng();
      stage = u < 0.42 ? 0 : u < 0.85 ? 1 : 2;
    } else if (root === 'quad') {
      const u = rng();
      stage = u < 0.25 ? 0 : u < 0.7 ? 1 : u < 0.85 ? 2 : 3;
    } else {
      stage = NORMAL_STAGE_SCHEDULE[slot % NORMAL_STAGE_SCHEDULE.length];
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
    const jitter = stage === 0 ? 0 : Math.floor(rng() * 3) - 1;
    const step = Math.max(0, Math.min(21, stageSteps[stage] + jitter));
    save.cultivation = cultivationAtStep(step);
    // 90% bare (matching CI hard mode), 10% light training/forge
    if (rng() < 0.1) {
      const tr = 2 + Math.floor(rng() * 6);
      save.training = { vitality: tr, power: tr, speed: tr };
      save.forge[starter] = 1 + Math.floor(rng() * 4);
    }
    save.nextTribulationAge = 1e9;
    const g = new Game(save, stage, 0, rng, save.path, rng);
    applyViewport(g, device);
    if (stage === 5 && rng() < 0.5) {
      grantLevelsForBossPhase(g, 36 + Math.floor(rng() * 17));
      g.time = STAGES[5].minutes * 60 - 0.1;
      return { game: g, maxTime: 420 };
    }
    if (stage === 1 && (root === 'quad' || root === 'five' || root === 'triple') && rng() < 0.3) {
      grantLevelsForBossPhase(g, (root === 'triple' ? 22 : 15) + Math.floor(rng() * 10));
      g.time = STAGES[1].minutes * 60 - 0.1;
      return { game: g, maxTime: 300 };
    }
    return { game: g, maxTime: Math.min(1200, STAGES[stage].minutes * 60 + 240) };
  }

  if (mode === 'trial') {
    const steps = [18, 21, 21, 22, 23, 23];
    const step = steps[Math.floor(rng() * steps.length)];
    const root = TRIAL_ROOTS[Math.floor(rng() * TRIAL_ROOTS.length)];
    const path = PATHS[Math.floor(rng() * PATHS.length)];
    const validWeapons = TREASURES.filter((t) => path === 'dual' || t.school === path);
    const picked: WeaponKind[] = [];
    if (path !== 'demonic') picked.push('sword');
    else picked.push('skull');
    while (picked.length < 6 && picked.length < validWeapons.length) {
      const cand = validWeapons[Math.floor(rng() * validWeapons.length)].id;
      if (!picked.includes(cand)) picked.push(cand);
    }
    const save = buildCampaignSave(root, path, picked[0], seed);
    save.unlocked = FINAL_TRIAL_STAGE;
    save.completed = [0, 1, 2, 3, 4, 5];
    save.cultivation = cultivationAtStep(step);
    save.training = {
      vitality: 9 + Math.floor(rng() * 4),
      power: 9 + Math.floor(rng() * 4),
      speed: 7 + Math.floor(rng() * 4),
    };
    const uForge = rng();
    const forgeLv = step === 18 ? 10 : uForge < 0.65 ? 5 : uForge < 0.82 ? 8 : 10;
    save.forge = Object.fromEntries(picked.map((id) => [id, forgeLv]));
    save.artifacts = [...new Set([...save.artifacts, ...picked])];
    save.nextTribulationAge = 1e9;
    const g = new Game(save, FINAL_TRIAL_STAGE, 0, rng, save.path, rng);
    applyViewport(g, device);
    if (slot < 4) {
      grantLevelsForBossPhase(g, 84 + Math.floor(rng() * 17));
      g.trialBossesDefeated = 5;
      g.trialBossesSpawned = 5;
      g.nextTrialBossAt = TRIAL_BOSS_TIMES[5];
      g.time = TRIAL_BOSS_TIMES[5] - 0.5;
      return { game: g, maxTime: 560 };
    }
    return { game: g, maxTime: 1140 };
  }

  if (mode === 'endless') {
    const preset = ENDLESS_PRESETS[Math.floor(rng() * ENDLESS_PRESETS.length)];
    const root = TRIAL_ROOTS[Math.floor(rng() * TRIAL_ROOTS.length)];
    const save = createEndlessSave(preset, root, seed);
    const startRounds = [4, 7, 9, 10, 12];
    const startRound = startRounds[Math.floor(rng() * startRounds.length)];
    const g = Game.createEndless(save, { ...preset.loadout, start: startRound }, rng);
    applyViewport(g, device);
    return { game: g, maxTime: 900 };
  }

  // 20% R1-5, 45% competitive high-round R6-9 frontier, 35% extreme R10-12
  const uTrib = rng();
  const round =
    uTrib < 0.2
      ? 1 + Math.floor(rng() * 5)
      : uTrib < 0.65
        ? 6 + Math.floor(rng() * 4)
        : 10 + Math.floor(rng() * 3);
  const root = TRIAL_ROOTS[Math.floor(rng() * TRIAL_ROOTS.length)];
  const save = withRandom(rng, () =>
    freshSave(root, rootElementsFor(root, ['metal'], rng), 'dual', rng),
  );
  save.unlocked = FINAL_TRIAL_STAGE;
  save.cultivation = 1e9;
  const tr = 16 + Math.floor(rng() * 5);
  save.training = { vitality: tr, power: tr, speed: tr };
  save.tribulations = round - 1;
  save.nextTribulationAge = 20000;
  save.age = 20000;
  save.autoplay = true;
  const source = new Game(save, FINAL_TRIAL_STAGE, 0, rng, 'dual', rng);
  source.level = 100;
  const weaponChoices: WeaponKind[][] = [
    ['sword', 'orbit', 'lightning', 'pulse', 'fire', 'chain'],
    ['sword', 'dragon', 'lightning', 'skull', 'scythe', 'bloodpool'],
    ['orbit', 'ice', 'pagoda', 'beads', 'cauldron', 'fan'],
  ];
  const wIds = weaponChoices[Math.floor(rng() * weaponChoices.length)];
  source.weapons = wIds.map((id) => ({ id, level: 6, evolved: true, timer: 0 }));
  source.passives = { guard: 5, duration: 5, haste: 5, power: 5 };
  const forgeLv = rng() < 0.7 ? 10 : 7;
  save.forge = Object.fromEntries(wIds.map((id) => [id, forgeLv]));
  const g = withRandom(rng, () => Game.createTribulation(save, source));
  g.random = rng;
  applyViewport(g, device);
  return { game: g, maxTime: 600 };
}

export interface StepOutcome {
  reward: number;
  done: boolean;
  won: boolean;
  time: number;
  endlessRound: number;
  bossesKilled: number;
}

export class BattleEnv {
  readonly mode: Mode;
  readonly slot: number;
  readonly cadence: Cadence;
  game!: Game;
  maxTime = 600;
  prevAction = 16;
  obs = new Float32Array(OBS_DIM);

  private prevTime = 0;
  private prevDamageTaken = 0;
  private prevKills = 0;
  private prevLevelProg = 1;
  private prevEndlessRound = 0;
  private prevEndlessBosses = 0;
  private prevTrialBosses = 0;
  private prevSlow = 0;
  private prevImmob = 0;
  private prevSeal = 0;
  private prevEntangle = 0;
  private prevCorrode = 0;
  private prevNearestPickupDist = Infinity;
  private stepSpecialPickups = 0;
  private bossRefs = new Map<number, { enemy: Enemy; hp: number; maxHp: number }>();

  constructor(mode: Mode, slot: number, cadence: Cadence) {
    this.mode = mode;
    this.slot = slot;
    this.cadence = cadence;
    this.reset(100_000 + slot);
  }

  private levelProgress(g: Game): number {
    if (g.endless || g.tribulation) return MAX_RUN_LEVEL;
    if (g.level >= MAX_RUN_LEVEL) return MAX_RUN_LEVEL;
    return g.level + g.xp / Math.max(1, xpNeeded(g.level));
  }

  private nearestPickupDistance(g: Game): number {
    if (g.endless || g.tribulation || g.entangled > 0) return Infinity;
    const p = g.player;
    const canXp = g.level < MAX_RUN_LEVEL;
    const needHeal = !g.isFinalTrial && g.corroded <= 0 && p.hp < p.maxHp * 0.85;
    const needChest = !g.isFinalTrial || g.weapons.some((w) => w.level < MAX_WEAPON_LEVEL);
    let best = Infinity;
    for (let i = 0; i < g.pickups.length; i++) {
      const item = g.pickups[i];
      if (item.pull) continue;
      if (item.kind === 'xp') {
        if (!canXp) continue;
      } else if (item.kind === 'heal') {
        if (!needHeal) continue;
      } else if (item.kind === 'iron') {
        if (g.isFinalTrial) continue;
      } else if (item.kind === 'magnet') {
        if (!canXp) continue;
      } else if (item.kind === 'chest') {
        if (!needChest) continue;
      } else {
        continue;
      }
      const d = Math.hypot(item.x - p.x, item.y - p.y);
      if (d < best) best = d;
    }
    return best;
  }

  private syncSnapshot(): void {
    const g = this.game;
    this.prevTime = g.time;
    this.prevDamageTaken = totalDamageTaken(g);
    this.prevKills = g.kills;
    this.prevLevelProg = this.levelProgress(g);
    this.prevEndlessRound = g.endlessRound;
    this.prevEndlessBosses = g.endlessBosses;
    this.prevTrialBosses = g.trialBossesDefeated;
    this.prevSlow = g.slowed;
    this.prevImmob = g.immobilized;
    this.prevSeal = g.sealed;
    this.prevEntangle = g.entangled;
    this.prevCorrode = g.corroded;
    this.prevNearestPickupDist = this.nearestPickupDistance(g);
    this.bossRefs.clear();
    for (const e of g.enemies) {
      if (e.boss && !e.dead) {
        this.bossRefs.set(e.id, { enemy: e, hp: e.hp, maxHp: Math.max(1, e.maxHp) });
      }
    }
  }

  reset(seed: number): Float32Array {
    const created = createTrainingGame(this.mode, seed, this.slot);
    this.game = created.game;
    this.maxTime = created.maxTime;
    this.prevAction = 16;
    this.stepSpecialPickups = 0;
    this.game.onEvent = (ev) => {
      if (ev === 'chest') {
        if (!this.game.isFinalTrial || this.game.weapons.some((w) => w.level < MAX_WEAPON_LEVEL)) {
          this.stepSpecialPickups += 0.6;
        }
      } else if (ev === 'magnet') {
        if (this.game.level < MAX_RUN_LEVEL) this.stepSpecialPickups += 0.6;
      } else if (
        ev === 'iron' &&
        !this.game.isFinalTrial &&
        !this.game.endless &&
        !this.game.tribulation
      ) {
        this.stepSpecialPickups += 0.55;
      } else if (
        ev === 'heal' &&
        !this.game.isFinalTrial &&
        this.game.player.hp < this.game.player.maxHp * 0.9
      ) {
        this.stepSpecialPickups += 0.8;
      }
    };
    this.syncSnapshot();
    encodeObservation(this.game, this.prevAction, this.obs);
    return this.obs;
  }

  step(action: number): StepOutcome {
    const g = this.game;
    let anySpecialNearby = 0;
    for (let s = 0; s < NUM_SECTORS; s++) {
      const sb = s * IN_CHANNELS;
      const sh = Math.max(
        this.obs[sb + 5],
        this.obs[sb + 7],
        this.obs[sb + 8],
        this.obs[sb + 9],
        this.obs[sb + 10],
        this.obs[sb + 12],
      );
      if (sh > anySpecialNearby) anySpecialNearby = sh;
    }
    let moveSpecialHazard = anySpecialNearby;
    let moveMobThreat = this.obs[SECTOR_CHANNELS + 10];
    if (action >= 0 && action < NUM_SECTORS) {
      const b = action * IN_CHANNELS;
      moveMobThreat = this.obs[b + 3];
      moveSpecialHazard = Math.max(
        this.obs[b + 5],
        this.obs[b + 6],
        this.obs[b + 7],
        this.obs[b + 8],
        this.obs[b + 9],
        this.obs[b + 10],
        this.obs[b + 12],
      );
    }

    const frames = this.cadence === 'fixed4' ? 4 : autoplayMoveInterval(g) <= 60 ? 2 : 4;
    g.input = actionToVector(action);
    this.stepSpecialPickups = 0;

    for (let f = 0; f < frames; f++) {
      if (g.state === 'upgrade') resolveUpgrades(g);
      if (g.state === 'paused') {
        if (tribulationDue(g.save)) completeTribulation(g.save, g.save.tribulations + 1);
        g.resume();
      }
      if (g.state !== 'playing') break;
      g.update(1 / 30);
    }
    if (g.state === 'upgrade') resolveUpgrades(g);

    // Compute scale-balanced dense reward
    const dt = Math.max(0, g.time - this.prevTime);
    let reward = g.tribulation ? 0.005 * dt : 0;

    const curDmgTaken = totalDamageTaken(g);
    const deltaDmg = Math.max(0, curDmgTaken - this.prevDamageTaken);
    const maxHpSafe = Math.max(1, g.player.maxHp);
    const hpRatio = Math.max(0, Math.min(1, g.player.hp / maxHpSafe));
    if (deltaDmg > 0) {
      const dmgFrac = Math.min(1.5, deltaDmg / maxHpSafe);
      const burstExtra = dmgFrac > 0.14 ? 18.0 * (dmgFrac - 0.14) : 0;
      const lowHpMult = hpRatio < 0.55 ? 1 + 0.8 * ((0.55 - hpRatio) / 0.55) : 1;
      reward -= (8.5 * dmgFrac + burstExtra) * lowHpMult;
      if (g.tribulation > 0) reward -= 2.5;
    }

    // Newly inflicted control/ailment penalty
    if (g.slowed > 0.1 && this.prevSlow <= 0.1) reward -= 0.75;
    if (g.immobilized > 0.1 && this.prevImmob <= 0.1) reward -= 2.2;
    if (g.sealed > 0.1 && this.prevSeal <= 0.1) reward -= 0.8;
    if (g.entangled > 0.1 && this.prevEntangle <= 0.1) reward -= 1.6;
    if (g.corroded > 0.1 && this.prevCorrode <= 0.1) reward -= 0.6;

    // Boss HP damage fraction + deaths (scaled down in Endless where rounds summon 7 bosses)
    let deadBossRefs = 0;
    const activeBossIds = new Set<number>();
    for (const e of g.enemies) {
      if (e.boss && !e.dead) activeBossIds.add(e.id);
    }
    const bossDmgWeight = g.endless ? 2.4 : 3.5;
    const bossKillWeight = g.endless ? 2.6 : 3.5;
    for (const [id, ref] of this.bossRefs) {
      const deadNow = ref.enemy.dead || !activeBossIds.has(id);
      const curHp = deadNow ? 0 : Math.max(0, ref.enemy.hp);
      if (curHp < ref.hp) {
        reward += bossDmgWeight * Math.min(1, (ref.hp - curHp) / ref.maxHp);
      }
      if (deadNow) deadBossRefs++;
    }

    let deltaBossKills = 0;
    if (g.endless) deltaBossKills = Math.max(0, g.endlessBosses - this.prevEndlessBosses);
    else if (g.isFinalTrial)
      deltaBossKills = Math.max(0, g.trialBossesDefeated - this.prevTrialBosses);
    else deltaBossKills = deadBossRefs;

    if (deltaBossKills > 0) reward += bossKillWeight * deltaBossKills;

    const deltaKills = Math.max(0, g.kills - this.prevKills);
    const deltaNormalKills = Math.max(0, deltaKills - deltaBossKills);
    if (g.endless && deltaNormalKills > 0) {
      reward += Math.min(0.25, 0.015 * deltaNormalKills);
    }

    if (!g.endless && !g.tribulation) {
      const curProg = this.levelProgress(g);
      const deltaProg = Math.max(0, curProg - this.prevLevelProg);
      const progWeight = g.stage <= 1 && g.level < 20 ? 1.65 : 1.35;
      if (deltaProg > 0) reward += progWeight * deltaProg;
      if (this.stepSpecialPickups > 0) reward += 0.5 * this.stepSpecialPickups;

      const curPickupDist = this.nearestPickupDistance(g);
      if (
        deltaDmg === 0 &&
        g.immobilized <= 0 &&
        g.entangled <= 0 &&
        Number.isFinite(this.prevNearestPickupDist) &&
        Number.isFinite(curPickupDist) &&
        Math.abs(this.prevNearestPickupDist - curPickupDist) < 120 &&
        !(deltaProg > 0 && curPickupDist > this.prevNearestPickupDist)
      ) {
        const diff = (this.prevNearestPickupDist - curPickupDist) / 35;
        const clamped = diff < -1 ? -1 : diff > 1 ? 1 : diff;
        if (clamped > 0 && moveSpecialHazard < 0.15 && moveMobThreat < 0.35) {
          reward += 0.085 * clamped;
        } else if (clamped < 0 && anySpecialNearby < 0.25) {
          reward += 0.085 * clamped;
        }
      }

      const farDistThresh = g.stage <= 1 && !g.bossSpawned && g.level < 20 ? 260 : 350;
      if (
        g.level < MAX_RUN_LEVEL &&
        (!g.isFinalTrial || g.level < 50) &&
        g.immobilized <= 0 &&
        g.entangled <= 0 &&
        Number.isFinite(curPickupDist) &&
        curPickupDist > farDistThresh &&
        anySpecialNearby < 0.25
      ) {
        reward -= 0.16 * Math.min(1, (curPickupDist - farDistThresh) / 500) * dt;
      }
    }

    if (g.endless && g.endlessRound > this.prevEndlessRound) {
      reward += 4.0 * (g.endlessRound - this.prevEndlessRound);
    }

    const won = g.state === 'won';
    const lost = g.state === 'lost';
    const done = won || lost || g.time >= this.maxTime;

    if (won) reward += 24.0;
    else if (lost) reward -= 24.0;

    if (!Number.isFinite(reward)) reward = 0;

    this.prevAction = action;
    this.syncSnapshot();
    encodeObservation(g, this.prevAction, this.obs);

    return {
      reward,
      done,
      won,
      time: g.time,
      endlessRound: g.endlessRound,
      bossesKilled: deltaBossKills,
    };
  }
}
