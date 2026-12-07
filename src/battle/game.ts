import {
  BOSS_MECHANICS,
  SOVEREIGN_GOLD,
  bossGuardedByHearts,
  bossReturnOut,
  bossShotPose,
  cloneBossMotion,
  segmentDistance,
  validMemoryShape,
  validMemoryWarmup,
  type TrailPoint,
} from './boss-mechanics.ts';
import { enemyCombatStats } from './enemy-stats.ts';
import { ENDLESS, type EndlessLoadout } from './endless.ts';
import { ALTARS, createAltar, type AltarState } from './altars.ts';
import { recordBestiarySeen } from '../content/bestiary-seen.ts';
import { ownsCurio, bossCurio, soulWoodMultiplier } from '../items/curio-data.ts';
import { curioCombo, treasureDisplayName, windThunderCombo } from '../items/curio-combos.ts';
import { powerTrainingEffect, trainingEffect } from '../items/training.ts';
import type {
  Point,
  Weapon,
  Enemy,
  BossAttack,
  Shot,
  Zone,
  Effect,
  Pickup,
  CacheChallenge,
  Choice,
  GameState,
} from './game-types.ts';
export type {
  Point,
  Weapon,
  Enemy,
  Shot,
  Zone,
  Effect,
  Pickup,
  CacheChallenge,
  Choice,
  GameState,
} from './game-types.ts';
import { validateRunSnapshot } from './game-validation.ts';
import {
  contactDamageSource,
  shotDamageSource,
  zoneDamageSource,
  type FatalHit,
} from './damage-source.ts';
import { BOSS_FOLLOWUP } from './boss-followup.ts';
import {
  bossPursuitCooldown,
  bossPursuitSkill,
  bossSkillCooldown,
  bossSkills,
} from './boss-skills.ts';
import {
  regionalEnemyFields,
  regionalEnemyTactics,
  CHARGE_SKILLS,
  type RegionalField,
} from './regional-combat.ts';
import {
  hazardDistance,
  rotateZone,
  slowingHazard,
  bindingHazard,
  entanglingHazard,
  poisonousHazard,
  ENEMY_CONTROL,
} from './regional-hazards.ts';
import { medicineEffects, medicineLoot } from '../items/medicine-data.ts';
import { recordChronicle } from '../content/chronicle.ts';
import { masteryBonus } from '../town/mortal.ts';
import { formatNumber } from '../core/number-format.ts';
import {
  TREASURES,
  PASSIVES,
  STAGES,
  STAGE_COMBAT_SCALING,
  ELITE_PACING,
  cultivationRate,
  FINAL_TRIAL_STAGE,
  TRIAL_BOSS_STAGES,
  TRIAL_BOSS_TIMES,
  TRIAL_PRESSURE_SECONDS,
  TRIAL_BOSS_CAP,
  TRIAL_BOSS_MIN_INTERVAL,
  DIFFICULTIES,
  ENEMIES,
  ENEMY_TACTICS,
  ENEMY_CAST_RANGE,
  ENEMY_FIELD_REACH,
  CACHE_CHALLENGE,
  REGION_ENCOUNTERS,
  STAGE_ENEMIES,
  enemyRoster,
  enemyWave,
  MAX_WEAPONS,
  MAX_PASSIVES,
  MAX_WEAPON_LEVEL,
  MAX_RUN_LEVEL,
  MAX_REVIVES,
  MAX_PASSIVE_LEVEL,
  EVOLVED_DAMAGE,
  EVOLVED_COOLDOWN,
  AWAKENING_BURST,
  weaponDamageMultiplier,
  TAU,
  treasure,
  xpNeeded,
  passive,
  allowsSchool,
  evolutionPassives,
  spiritRootInfo,
  rootElementsFor,
  weaponRootBonus,
  rootStarter,
  REALM_LIFESPANS,
  STAGE_YEARS_PER_MINUTE,
  tribulationRules,
} from '../core/data.ts';
import type {
  CultivationPath,
  WeaponKind,
  SpiritRootId,
  ElementId,
  EnemySkill,
} from '../core/data.ts';
import {
  cultivationReward,
  realmInfo,
  realmBonuses,
  realmDamageMultiplier,
  realmHealthMultiplier,
  forgeDamageBonus,
  dropArtifacts,
  bossCultivationReward,
  extendLifespan,
  syncTribulationClock,
  tribulationDue,
  gainCultivation,
  lifespanInfo,
} from '../core/progress.ts';
import type { SaveData } from '../core/progress.ts';
import { BOSS_ENTRANCE_DURATION } from './boss-entrance.ts';
import {
  REALM_BREAKTHROUGH_COLORS,
  REALM_BREAKTHROUGH_DURATION,
} from '../core/realm-breakthrough.ts';

const distanceSquared = (a: Point, b: Point) => (a.x - b.x) ** 2 + (a.y - b.y) ** 2;
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
const SOVEREIGN_RECOVERY_NOTICE = '九天执劫仙尊 · 劫息回元';
const SOVEREIGN_RECOVERY_DELAY = 3;
const SOVEREIGN_ENRAGED_RECOVERY_DELAY = 1.5;
// 模拟器会临时替换 Math.random；祭坛默认源保留独立引用，不进入该随机序列。
const defaultAltarRandom = Math.random;

// 只计数，不分配临时筛选数组；每次仍按原顺序完整扫描当前集合。
function countMatching<T>(items: T[], matches: (item: T) => boolean) {
  let count = 0;
  for (let i = 0, length = items.length; i < length; i++)
    if (i in items && matches(items[i])) count++;
  return count;
}

export class Game {
  state: GameState = 'playing';
  playerTrail: TrailPoint[] = [];
  time = 0;
  elapsedYears: number | undefined = 0;
  loot = {
    artifacts: [] as string[],
    medicines: {} as Record<string, number>,
    curios: {} as Record<string, number>,
    complete: true,
  };
  level = 1;
  xp = 0;
  kills = 0;
  creditedCultivation = 0;
  combatCultivation = 0;
  iron = 0;
  rerolls = 3;
  player = { x: 0, y: 0, hp: 100, maxHp: 100, invincible: 0, facing: 1, moving: false };
  weapons: Weapon[] = [];
  passives: Record<string, number> = {};
  enemies: Enemy[] = [];
  shots: Shot[] = [];
  zones: Zone[] = [];
  effects: Effect[] = [];
  awakenWaves: { weapon: string; start: number; damage: number; hit: number[] }[] = [];
  pickups: Pickup[] = [];
  choices: Choice[] = [];
  viewport = { width: 1440, height: 900 };
  input: Point = { x: 0, y: 0 };
  notice = '';
  noticeTime = 0;
  slowed = 0;
  immobilized = 0;
  sealed = 0;
  entangled = 0;
  corroded = 0;
  burning = { life: 0, damage: 0 };
  bossSpawned = false;
  trialBossesDefeated = 0;
  trialBossesSpawned = 0;
  nextTrialBossAt = TRIAL_BOSS_TIMES[0];
  trialBossBlocked = false;
  // once 表示已触发；pending 表示尚未前台呈现，续局保留这一事实。
  private sovereignRecoveryAnnounced = false;
  private sovereignRecoveryPending = false;
  damageDealt = 0;
  damageBySource: Record<string, number> = {};
  fatalHit: FatalHit | null = null;
  damageTaken: Record<string, number> = {};
  bossCultivation = 0;
  revivesUsed = 0;
  altar: AltarState | null = null;
  altarSavedAt = -Infinity;
  altarHealthScale: 1 | 0.8 = 1;
  endless = false;
  endlessRound = 0;
  endlessStart = 1;
  endlessPhase: 'kings' | 'sovereign' | 'rest' = 'rest';
  endlessNextAt = 0;
  endlessBosses = 0;
  private endlessNext: 'kings' | 'sovereign' = 'kings';
  private endlessWave = 0;
  private endlessSceneAnnounced = false;
  private altarRandom: () => number;
  cacheChallenge: CacheChallenge | null = null;
  private cacheApproachStartedAt: number | null = null;
  private nextEnemySlowAt = 0;
  private nextEnemyBindAt = 0;
  private nextEnemySealAt = 0;
  private nextEnemyEntangleAt = 0;
  #shownAilments = new Set<string>();
  #pendingAilmentNotices: string[] = [];
  #shownCombos = new Set<string>();
  #guardedBosses = new Set<number>();
  #buddhaCooldown = 0;
  #pendingComboNotices: string[] = [];
  tribulation = 0;
  tribulationStep = 0;
  tribulationNextAt = 1.2;
  tribulationOpeningDamage = 0;
  nextElite = 60;
  onEvent: (name: string, items?: string[]) => void = () => {};
  private spawnBudget = 0;
  private lateEliteWaves = false;
  private serial = 0;
  private nextEnemySkillAt = 0;
  private medicine: ReturnType<typeof medicineEffects>;
  private nextMedicinePulse = 0;
  private baseHp: number;
  private realm: number;
  save: SaveData;
  stage: number;
  difficulty: number;
  path: CultivationPath;
  spiritRoot: SpiritRootId;
  rootElements: ElementId[];
  startedImmortal: boolean;
  random: () => number;
  constructor(
    save: SaveData,
    stage: number,
    difficulty: number,
    random: () => number = Math.random,
    path: CultivationPath = save.mortal.member ? passive(save.mortal.member.id).school : save.path,
    altarRandom: () => number = defaultAltarRandom,
  ) {
    this.save = save;
    this.medicine = medicineEffects(save.medicine, save.age);
    syncTribulationClock(save);
    this.stage = stage;
    this.nextElite = this.eliteInterval;
    this.difficulty = difficulty;
    this.random = random;
    this.altarRandom = altarRandom;
    this.altar = createAltar(stage, this.stageDuration, altarRandom);
    this.path = path;
    this.spiritRoot = save.spiritRoot;
    this.rootElements = [...save.rootElements];
    this.realm = realmInfo(save.cultivation, save.completed.includes(FINAL_TRIAL_STAGE)).step;
    this.startedImmortal = this.realm === 24;
    this.baseHp = spiritRootInfo(this.spiritRoot).baseHp + realmBonuses(this.realm).hp;
    if (save.mortal.member) this.passives[save.mortal.member.id] = 1;
    this.player.hp = this.player.maxHp = this.#maximumHealth();
    const starter =
      TREASURES.find(
        (t) =>
          t.id === save.starter && save.artifacts.includes(t.id) && allowsSchool(path, t.school),
      ) ?? treasure(rootStarter(this.rootElements, path));
    this.weapons.push({ id: starter.id, level: 1, evolved: false, timer: 0 });
    this.announce('踏入秘境 · 妖物将至');
  }
  private passivePower(id: string) {
    return (this.passives[id] || 0) * (1 + masteryBonus(this.save, id));
  }
  #maximumHealth(medicineHp = this.medicine.hp) {
    const base =
      this.baseHp *
      (1 + trainingEffect(this.save.training.vitality) * 0.05 * soulWoodMultiplier(this.save)) *
      (1 + this.passivePower('guard') * 0.1);
    return Math.round(
      base *
        (1 + this.passivePower('bone') * 0.18) *
        (1 - (this.passives.frenzy || 0) * 0.02 * this.medicine.drawback) *
        (this.path === 'orthodox' ? 1.12 : 1) *
        (1 + this.save.tribulations * 0.03) *
        (1 + this.save.retreatBonus.vitality / 100) *
        realmHealthMultiplier(this.realm) *
        medicineHp *
        (ownsCurio(this.save, 'sacred-fragment') ? 1.2 : 1) *
        this.altarHealthScale,
    );
  }
  get boss() {
    return this.enemies.find((e) => e.boss && !e.dead);
  }
  get eliteInterval() {
    if (this.usesElitePacing && this.time >= STAGES[this.stage].minutes * 30)
      return ELITE_PACING.lateInterval;
    return this.isFinalTrial
      ? 60
      : (60 * STAGES[this.stage].minutes) / (STAGES[this.stage].minutes + 2);
  }
  private get usesElitePacing() {
    return !this.tribulation && this.stage >= 2 && this.stage <= 5;
  }
  // 绘制沿用当前战斗已结算的境界，不重复推算修为。
  get realmIndex() {
    return Math.floor(this.realm / 3);
  }
  get lifespan() {
    return REALM_LIFESPANS[Math.floor(this.realm / 3)] + this.save.lifespanBonus;
  }
  get expired() {
    return this.save.age >= this.lifespan;
  }
  borrowLife() {
    const expired = this.expired;
    const years = extendLifespan(this.save);
    if (years && expired && this.state === 'lost') {
      this.player.hp = this.player.maxHp;
      this.player.invincible = 3;
      this.slowed = 0;
      this.immobilized = 0;
      this.sealed = 0;
      this.entangled = 0;
      this.corroded = 0;
      this.burning = { life: 0, damage: 0 };
      this.state = 'paused';
      this.announce(`向天借寿 · 寿元 +${years} 年`);
    }
    return years;
  }
  get isFinalTrial() {
    return this.stage === FINAL_TRIAL_STAGE && !this.tribulation;
  }
  /** 终关第七劫仙尊已登场：此后不再自然刷新小怪 */
  get sovereignArrived() {
    return this.isFinalTrial && this.trialBossesSpawned >= TRIAL_BOSS_STAGES.length;
  }
  get encounterName() {
    if (this.endless) return `劫海试剑 · 第 ${this.endlessRound} 轮`;
    return this.tribulation ? `天劫 · 第 ${this.tribulation} 劫` : STAGES[this.stage].name;
  }
  /** 背景所用的境：无尽模式每轮换下一境（轮间休息最后 sceneShift 秒即切到下一境），第 7 轮起停在万劫归墟 */
  get sceneStage() {
    if (!this.endless) return this.stage;
    const upcoming =
      this.endlessPhase === 'rest' &&
      this.endlessNext === 'kings' &&
      this.endlessWave > 0 &&
      this.time >= this.endlessNextAt - ENDLESS.sceneShift;
    return Math.min(this.endlessRound - 1 + (upcoming ? 1 : 0), FINAL_TRIAL_STAGE);
  }
  get tribulationVulnerable() {
    return this.tribulation > 0 && this.tribulationStep === 0 && this.time > 1.2;
  }
  get tribulationRadius() {
    return 460;
  }
  static createTribulation(save: SaveData, source: Game | null) {
    const g = new Game(
      save,
      source?.stage ?? save.unlocked,
      0,
      Math.random,
      source?.path ?? save.path,
    );
    g.tribulation = save.tribulations + 1;
    g.altar = null;
    if (source) {
      g.spiritRoot = source.spiritRoot;
      g.rootElements = [...source.rootElements];
      g.weapons = source.weapons.map((w) => ({ ...w, timer: 0 }));
      g.passives = { ...source.passives };
      g.level = source.level;
    } else {
      g.weapons[0].level = 6;
      g.weapons[0].evolved = true;
    }
    g.baseHp = spiritRootInfo(g.spiritRoot).baseHp + realmBonuses(g.realm).hp;
    g.player.hp = g.player.maxHp = g.#maximumHealth();
    g.player.y = 240;
    g.bossSpawned = true;
    const boss = g.spawnEnemy(10, false, true, { x: 0, y: 0 }, 6);
    boss.hp = boss.maxHp = tribulationRules(g.tribulation).hp * realmDamageMultiplier(23);
    boss.radius = 65;
    boss.speed = 0;
    boss.damage = g.player.maxHp * tribulationRules(g.tribulation).damage;
    g.announce(`第 ${g.tribulation} 次天劫 · 先避雷，再攻核心`);
    return g;
  }
  static createEndless(save: SaveData, loadout: EndlessLoadout, random = Math.random) {
    const g = new Game(structuredClone(save), FINAL_TRIAL_STAGE, 0, random);
    g.endless = true;
    g.altar = null;
    g.level = MAX_RUN_LEVEL;
    g.xp = 0;
    g.weapons = loadout.weapons.map((id) => ({
      id: id as WeaponKind,
      level: MAX_WEAPON_LEVEL,
      evolved: false,
      timer: 0,
    }));
    g.passives = {};
    if (g.save.mortal.member) g.passives[g.save.mortal.member.id] = MAX_PASSIVE_LEVEL;
    for (const id of loadout.passives) g.passives[id] = MAX_PASSIVE_LEVEL;
    for (const w of g.weapons) if (g.canEvolve(w.id)) w.evolved = true;
    g.player.maxHp = g.#maximumHealth();
    g.player.hp = g.player.maxHp;
    const start = Math.max(1, Math.floor(loadout.start ?? 1));
    g.endlessRound = start;
    g.endlessStart = start;
    g.endlessWave = 0;
    g.endlessNext = 'kings';
    g.endlessPhase = 'rest';
    g.endlessNextAt = 1;
    g.endlessSceneAnnounced = false;
    g.nextTrialBossAt = Number.POSITIVE_INFINITY; // 无尽模式不走终关的定时妖王预告
    g.announce(`劫海试剑 · 第 ${start} 轮`);
    return g;
  }
  get remaining() {
    return Math.max(0, this.stageDuration - this.time);
  }
  get stageDuration() {
    return STAGES[this.stage].minutes * 60;
  }
  private get combatProgress() {
    return Math.min(
      1,
      this.time / (this.isFinalTrial ? TRIAL_PRESSURE_SECONDS : this.stageDuration),
    );
  }
  // 气血低于三成时返回 0–1 的危急程度，越接近 1 越危险；其余情况为 0。
  get lowHealth() {
    const ratio = this.player.hp / this.player.maxHp;
    return this.player.hp > 0 && ratio < 0.3 ? 1 - ratio / 0.3 : 0;
  }
  private get eliteDamage() {
    return this.medicine.eliteDamage * (ownsCurio(this.save, 'thunder-bamboo') ? 1.15 : 1);
  }
  get stats() {
    // 只在本次求值内复用纯函数结果；不跨帧缓存，保留原公式运算顺序。
    const root = spiritRootInfo(this.spiritRoot);
    const soulWood = soulWoodMultiplier(this.save);
    const spirit = this.passivePower('spirit');
    const forbidden = this.passivePower('forbidden');
    const frenzy = this.passivePower('frenzy');
    const crit = this.passivePower('crit');
    const curse = this.passivePower('curse');
    const magnet = this.passivePower('magnet');
    const duration = this.passivePower('duration');
    const devour = this.passivePower('devour');
    return {
      damage:
        (1 + realmBonuses(this.realm).damage) *
        (1 +
          this.passivePower('power') * 0.12 +
          spirit * 0.04 +
          this.passivePower('blood') * 0.18 +
          forbidden * 0.08 +
          (this.path === 'demonic' ? 0.12 : 0)) *
        (1 - (this.passives.abyss || 0) * 0.02 * this.medicine.drawback) *
        (1 +
          (powerTrainingEffect(this.save.training.power) * root.powerPerLevel * soulWood) / 100) *
        (1 + this.save.tribulations * 0.02) *
        (1 + this.save.retreatBonus.power / 100) *
        realmDamageMultiplier(this.realm) *
        this.medicine.damage,
      cooldown:
        Math.max(
          0.3,
          1 -
            this.passivePower('haste') * 0.07 -
            frenzy * (this.player.hp < this.player.maxHp / 2 ? 0.1 : 0.08) +
            (this.passives.soul || 0) * 0.01 * this.medicine.drawback,
        ) * this.medicine.cooldown,
      area:
        (1 + this.passivePower('area') * 0.12 + this.passivePower('abyss') * 0.16) *
        this.medicine.area,
      duration: (1 + duration * 0.18 + devour * 0.2) * this.medicine.duration,
      speed:
        root.baseSpeed *
        (1 +
          trainingEffect(this.save.training.speed) * 0.02 * soulWood +
          crit * 0.03 +
          (this.player.hp < this.player.maxHp / 2 ? frenzy * 0.04 : 0)) *
        (1 + this.save.retreatBonus.speed / 100) *
        (1 - (this.passives.bone || 0) * 0.01 * this.medicine.drawback) *
        (this.slowed > 0 ? 1 - 0.25 * this.medicine.drawback : 1) *
        this.medicine.speed *
        (this.windThunderActive ? 1.2 : ownsCurio(this.save, 'wind-wings') ? 1.15 : 1) *
        ((this.altar?.slowUntil ?? 0) > this.time ? 0.75 : 1),
      crit: Math.min(0.85, root.baseCrit + crit * 0.07 + curse * 0.08 + this.medicine.crit),
      criticalDamage: 1.8 + curse * 0.12,
      armor:
        Math.max(
          0.3,
          1 -
            this.passivePower('guard') * 0.06 +
            (this.passives.blood || 0) * 0.03 * this.medicine.drawback +
            (this.passives.curse || 0) * 0.015 * this.medicine.drawback +
            (this.passives.forbidden || 0) * 0.015 * this.medicine.drawback,
        ) *
        this.medicine.armor *
        (ownsCurio(this.save, 'jade-ruyi') ? 0.9 : 1),
      magnet:
        85 *
        (1 + magnet * 0.28) *
        this.medicine.magnet *
        (ownsCurio(this.save, 'spirit-spring') ? 1.25 : 1) *
        (this.#activeCombo('fan') ? 1.4 : 1),
      xp:
        ((1 + spirit * 0.15 + magnet * 0.08 + this.passivePower('soul') * 0.1 + forbidden * 0.18) /
          DIFFICULTIES[this.difficulty].amount) *
        0.9 *
        root.rate *
        this.medicine.xp *
        (ownsCurio(this.save, 'spirit-spring') ? 1.15 : 1),
      regen:
        (root.baseRegen *
          (ownsCurio(this.save, 'sacred-fragment') ? 1.3 : 1) *
          this.medicine.regen *
          realmHealthMultiplier(this.realm) +
          duration * this.player.maxHp * 0.001) *
        (this.path === 'orthodox' ? 1.2 : 1) *
        (1 - (this.passives.devour || 0) * 0.04 * this.medicine.drawback),
      eliteDamage: this.eliteDamage,
      killHeal: devour * this.player.maxHp * 0.0005,
    };
  }
  announce(message: string) {
    this.notice = message;
    this.noticeTime = 3;
  }
  get pendingSovereignRecoveryNotice() {
    return this.sovereignRecoveryPending ? SOVEREIGN_RECOVERY_NOTICE : null;
  }
  acknowledgeSovereignRecoveryNotice() {
    this.sovereignRecoveryPending = false;
  }
  private recordRunAchievements() {
    if (this.endless) return;
    if (this.level >= MAX_RUN_LEVEL)
      recordChronicle(this.save, '百炼归真', '一场历练中修至一百级。', 'level-100');
    if (
      this.weapons.length === MAX_WEAPONS &&
      new Set(this.weapons.map((weapon) => weapon.id)).size === MAX_WEAPONS &&
      this.weapons.every((weapon) => weapon.evolved && weapon.level === MAX_WEAPON_LEVEL)
    )
      recordChronicle(this.save, '六仙同御', '单局六件法宝同时觉醒为仙器。', 'six-immortals');
  }
  private creditCultivation(showRealmEffect = true) {
    if (this.tribulation) return;
    if (this.kills === 0 && this.level === 1) return;
    const earned = cultivationReward(this);
    const delta = earned - this.creditedCultivation;
    if (delta <= 0) return;
    gainCultivation(this.save, delta, this.spiritRoot);
    syncTribulationClock(this.save);
    this.creditedCultivation = earned;
    const realm = realmInfo(this.save.cultivation, this.save.completed.includes(FINAL_TRIAL_STAGE));
    if (realm.step > this.realm) {
      const hp = realmBonuses(realm.step).hp - realmBonuses(this.realm).hp;
      const major = realm.index > Math.floor(this.realm / 3);
      this.realm = realm.step;
      this.baseHp += hp;
      const increase = this.#maximumHealth() - this.player.maxHp;
      this.player.maxHp = this.#maximumHealth();
      if (this.player.hp > 0) this.heal(increase);
      this.announce(`${major ? '大境界突破' : '境界突破'} · ${realm.name} · 气血与法宝威力提升`);
      if (major) this.effects = this.effects.filter((e) => e.kind !== 'realm-breakthrough');
      if (major && realm.index <= 7 && showRealmEffect) {
        // 瞬时表现不入存档；同一帧多次跨境界只保留最后一次。
        this.effects.push({
          x: this.player.x,
          y: this.player.y,
          life: REALM_BREAKTHROUGH_DURATION,
          maxLife: REALM_BREAKTHROUGH_DURATION,
          radius: 95,
          color: REALM_BREAKTHROUGH_COLORS[realm.index],
          kind: 'realm-breakthrough',
          realmIndex: realm.index,
        });
      } else this.#effect(this.player.x, this.player.y, 1.2, 85, '#ebd99c', 'pulse');
      this.onEvent('breakthrough');
    }
  }
  snapshot() {
    const bossVolleys = [
      ...new Set(this.shots.flatMap((b) => (b.bossAttack ? [b.bossAttack.volley] : []))),
    ];
    return {
      playerTrail: this.playerTrail.map((p) => ({ ...p })),
      spiritRoot: this.spiritRoot,
      rootElements: [...this.rootElements],
      startedImmortal: this.startedImmortal,
      version: 2,
      realmScaling: 3,
      altar: this.altar ? { ...this.altar } : null,
      altarHealthScale: this.altarHealthScale,
      cacheChallenge: this.cacheChallenge
        ? { ...this.cacheChallenge, guardians: [...this.cacheChallenge.guardians] }
        : null,
      nextEnemySlowAt: this.nextEnemySlowAt,
      nextEnemyBindAt: this.nextEnemyBindAt,
      nextEnemySealAt: this.nextEnemySealAt,
      nextEnemyEntangleAt: this.nextEnemyEntangleAt,
      lateEliteWaves: this.lateEliteWaves,
      stage: this.stage,
      stageDuration: this.stageDuration,
      difficulty: this.difficulty,
      path: this.path,
      state: this.state,
      time: this.time,
      elapsedYears: this.elapsedYears,
      loot: {
        artifacts: [...this.loot.artifacts],
        medicines: { ...this.loot.medicines },
        curios: { ...this.loot.curios },
        complete: this.loot.complete,
      },
      level: this.level,
      xp: this.xp,
      kills: this.kills,
      creditedCultivation: this.creditedCultivation,
      combatCultivation: this.combatCultivation,
      iron: this.iron,
      rerolls: this.rerolls,
      player: { ...this.player },
      weapons: this.weapons.map((w) => ({ ...w })),
      passives: { ...this.passives },
      enemies: this.enemies
        .filter((e) => !e.dead || !e.bossSummon)
        .map((e) => ({
          ...e,
          ...(e.bossSkillQueue ? { bossSkillQueue: [...e.bossSkillQueue] } : {}),
          ...(e.judgements ? { judgements: [...e.judgements] } : {}),
          ...(e.bossSummon ? { bossSummon: { ...e.bossSummon } } : {}),
        })),
      bossVolleys: bossVolleys.map((v) => ({ weapon: v.weapon, hitBosses: [...v.hitBosses] })),
      awakenWaves: this.awakenWaves.map((wave) => ({ ...wave, hit: [...wave.hit] })),
      shots: this.shots.map(({ bossAttack, ...s }) => ({
        ...s,
        hit: [...s.hit],
        ...(s.bossMotion ? { bossMotion: cloneBossMotion(s.bossMotion) } : {}),
        ...(bossAttack
          ? {
              bossAttack: {
                volley: bossVolleys.indexOf(bossAttack.volley),
                multipliers: { ...bossAttack.multipliers },
              },
            }
          : {}),
      })),
      zones: this.zones.filter((z) => z.kind !== 'boss-sweep').map((z) => ({ ...z })),
      pickups: this.pickups.map((p) => ({ ...p })),
      choices: this.choices.map((c) => ({ ...c })),
      bossSpawned: this.bossSpawned,
      trialBossesDefeated: this.trialBossesDefeated,
      trialBossesSpawned: this.trialBossesSpawned,
      nextTrialBossAt: this.nextTrialBossAt,
      trialBossBlocked: this.trialBossBlocked,
      ...(this.sovereignRecoveryAnnounced ? { sovereignRecoveryAnnounced: true } : {}),
      ...(this.sovereignRecoveryPending ? { sovereignRecoveryPending: true } : {}),
      nextElite: this.nextElite,
      damageDealt: this.damageDealt,
      damageBySource: { ...this.damageBySource },
      fatalHit: this.fatalHit ? { ...this.fatalHit } : null,
      damageTaken: { ...this.damageTaken },
      bossCultivation: this.bossCultivation,
      revivesUsed: this.revivesUsed,
      tribulation: this.tribulation,
      tribulationStep: this.tribulationStep,
      tribulationNextAt: this.tribulationNextAt,
      tribulationOpeningDamage: this.tribulationOpeningDamage,
      spawnBudget: this.spawnBudget,
      serial: this.serial,
      slowed: this.slowed,
      immobilized: this.immobilized,
      sealed: this.sealed,
      entangled: this.entangled,
      corroded: this.corroded,
      burning: { ...this.burning },
      nextEnemySkillAt: this.nextEnemySkillAt,
      nextMedicinePulse: this.nextMedicinePulse,
      medicineHpFactor: this.medicine.hp,
    };
  }
  static restore(
    save: SaveData,
    raw: unknown,
    altarRandom: () => number = defaultAltarRandom,
  ): Game | null {
    try {
      const s = validateRunSnapshot(save, raw);
      if (!s) return null;
      // 恢复只读取已经抽定的祭坛，不重新抽取出现时刻。
      const g = new Game(save, s.stage, s.difficulty, Math.random, s.path ?? 'dual', () => 0);
      g.altarRandom = altarRandom;
      g.altar = s.altar ? { ...s.altar } : null;
      g.altarHealthScale = s.altarHealthScale ?? 1;
      g.trialBossBlocked = s.trialBossBlocked;
      g.cacheChallenge = s.cacheChallenge
        ? { ...s.cacheChallenge, guardians: [...s.cacheChallenge.guardians] }
        : null;
      g.lateEliteWaves = s.lateEliteWaves;
      g.elapsedYears = s.elapsedYears;
      g.loot = s.loot
        ? {
            artifacts: [...s.loot.artifacts],
            medicines: { ...s.loot.medicines },
            curios: { ...s.loot.curios },
            complete: s.loot.complete,
          }
        : { artifacts: [], medicines: {}, curios: {}, complete: false };
      g.startedImmortal = s.startedImmortal ?? false;
      g.tribulation = s.tribulation ?? 0;
      g.tribulationStep = s.tribulationStep ?? 0;
      g.tribulationNextAt = s.tribulationNextAt ?? 1.2;
      g.tribulationOpeningDamage = s.tribulationOpeningDamage ?? 0;
      g.spiritRoot = s.spiritRoot ?? 'heaven';
      g.baseHp = spiritRootInfo(g.spiritRoot).baseHp + realmBonuses(g.realm).hp;
      g.rootElements = rootElementsFor(g.spiritRoot, s.rootElements ?? save.rootElements, () => 0);
      g.time = s.time;
      g.awakenWaves = (s.awakenWaves ?? []).map((wave) => ({ ...wave, hit: [...wave.hit] }));
      g.sovereignRecoveryAnnounced = s.sovereignRecoveryAnnounced ?? false;
      g.sovereignRecoveryPending = s.sovereignRecoveryPending ?? false;
      if (g.sovereignRecoveryPending) {
        g.sovereignRecoveryAnnounced = true;
      }
      g.playerTrail = (s.playerTrail ?? []).map((p) => ({ ...p }));
      g.nextEnemySlowAt = s.nextEnemySlowAt ?? 0;
      g.nextEnemyBindAt = s.nextEnemyBindAt ?? 0;
      g.nextEnemySealAt = s.nextEnemySealAt ?? 0;
      g.nextEnemyEntangleAt = s.nextEnemyEntangleAt ?? 0;
      g.level = Math.min(MAX_RUN_LEVEL, s.level);
      g.xp = g.level === MAX_RUN_LEVEL ? 0 : s.xp;
      g.kills = s.kills;
      g.creditedCultivation = s.creditedCultivation ?? 0;
      g.combatCultivation = s.combatCultivation ?? 0;
      g.iron = s.iron;
      g.rerolls = s.rerolls;
      g.player = { ...s.player, moving: false };
      g.slowed = s.slowed ?? 0;
      g.immobilized = s.immobilized ?? 0;
      g.sealed = s.sealed ?? 0;
      g.entangled = s.entangled ?? 0;
      g.corroded = s.corroded ?? 0;
      if (g.entangled > 0) g.#shownAilments.add('entangle');
      if (g.corroded > 0) g.#shownAilments.add('corrode');
      g.burning = { ...(s.burning ?? { life: 0, damage: 0 }) };
      if (
        s.nextMedicinePulse !== undefined &&
        (!Number.isFinite(s.nextMedicinePulse) || s.nextMedicinePulse < 0)
      )
        return null;
      g.nextMedicinePulse = s.nextMedicinePulse ?? 0;
      g.nextEnemySkillAt = s.nextEnemySkillAt ?? 0;
      g.weapons = s.weapons.map((w) => ({ ...w }));
      // 提示不入快照；续局已有的组合视为已经提示，不重复打断战斗。
      for (const w of g.weapons) if (g.#activeCombo(w.id)) g.#shownCombos.add(w.id);
      if (g.windThunderActive) g.#shownCombos.add('wind-thunder');
      // 佛光冷却不入快照；恢复不赠送一次即时护盾。
      g.#buddhaCooldown = g.#activeCombo('beads') ? 12 : 0;
      g.passives = { ...s.passives };
      const maxHp = g.#maximumHealth();
      if (
        s.medicineHpFactor !== undefined &&
        (!Number.isFinite(s.medicineHpFactor) || s.medicineHpFactor <= 0)
      )
        return null;
      // 快照之后精研、功法或境界变化会重新计算上限；保留已损失气血，不重复回血。
      const growth = g.#maximumHealth(s.medicineHpFactor) - s.player.maxHp;
      g.player.maxHp = maxHp;
      g.player.hp = Math.max(
        1,
        Math.min(maxHp, g.player.hp + (g.corroded > 0 ? Math.min(0, growth) : growth)),
      );
      // 幽影开火计时不另加存档字段，续局直接散去尚未开火的幻影。
      g.enemies = s.enemies
        .filter((e) => e.illusionOf === undefined)
        .map((e) => ({
          ...e,
          // 旧天劫快照可能保存了被游龙尺推出阵心的核心。
          ...(g.tribulation && e.boss ? { x: 0, y: 0 } : {}),
          ...(g.isFinalTrial && e.boss && e.bossStage === FINAL_TRIAL_STAGE
            ? { lastHurtAt: e.lastHurtAt ?? g.time }
            : {}),
          ...(e.bossSkillQueue ? { bossSkillQueue: [...e.bossSkillQueue] } : {}),
          ...(e.judgements ? { judgements: [...e.judgements] } : {}),
          ...(e.bossSummon ? { bossSummon: { ...e.bossSummon } } : {}),
        }));
      for (const e of g.enemies) {
        const round = e.bossSummon?.round;
        if (
          e.bossSummon?.kind === 'wolf' &&
          round !== undefined &&
          round > BOSS_MECHANICS.wolfFlank + BOSS_MECHANICS.wolfWindup + BOSS_MECHANICS.wolfDash
        )
          e.bossSummon.round = BOSS_MECHANICS.wolfFlank;
      }
      for (const e of g.enemies)
        if (e.boss) {
          const count = bossSkills(e.bossStage ?? s.stage, g.isFinalTrial).length;
          if (e.skillStep !== undefined && e.skillStep >= count) e.skillStep = 0;
          if (e.bossSkillQueue)
            e.bossSkillQueue = e.bossSkillQueue.filter(
              (skill) => skill < count && skill !== e.skillStep,
            );
        }
      for (const e of g.enemies) if (e.boss && !e.dead && e.charge > 0.7) g.bossChargeWarning(e);
      const bossVolleys = (s.bossVolleys ?? []).map((v) => ({
        weapon: v.weapon,
        hitBosses: [...v.hitBosses],
      }));
      g.shots = s.shots
        .filter((b) => {
          const m = b.bossMotion;
          return (
            m?.kind !== 'memory' ||
            (validMemoryWarmup(m.warmup) && validMemoryShape(m.path, m.locked))
          );
        })
        .map(({ bossAttack, ...b }) => ({
          ...b,
          hit: new Set(b.hit),
          ...(b.bossMotion ? { bossMotion: cloneBossMotion(b.bossMotion) } : {}),
          ...(bossAttack
            ? {
                bossAttack: {
                  volley: bossVolleys[bossAttack.volley],
                  multipliers: { ...bossAttack.multipliers },
                },
              }
            : {}),
        }));
      g.zones = s.zones
        .filter((z) => !(z.hostile && z.kind.startsWith('boss-') && z.endX !== undefined))
        .map((z) => ({ ...z }));
      g.pickups = s.pickups
        .filter((p) => !g.isFinalTrial || p.kind !== 'heal')
        .map((p) => ({ ...p }));
      g.choices = s.choices.map((c) => ({ ...c }));
      g.bossSpawned = s.bossSpawned;
      g.trialBossesDefeated = Math.min(s.trialBossesDefeated ?? 0, TRIAL_BOSS_STAGES.length);
      if (
        !Number.isInteger(s.trialBossesSpawned) ||
        s.trialBossesSpawned < g.trialBossesDefeated ||
        s.trialBossesSpawned > TRIAL_BOSS_STAGES.length
      )
        return null;
      g.trialBossesSpawned = s.trialBossesSpawned;
      const scheduled = TRIAL_BOSS_TIMES[g.trialBossesSpawned] ?? g.stageDuration;
      // 清除旧的累积顺延；仅保留刚登场后尚未走完的三秒最小间隔。
      let next = s.nextTrialBossAt;
      if (g.isFinalTrial) {
        const previous = TRIAL_BOSS_TIMES[g.trialBossesSpawned - 1];
        const oldInterval = scheduled - previous;
        const oldArrival = next - oldInterval;
        if (
          g.trialBossesSpawned >= TRIAL_BOSS_CAP + 1 &&
          next > scheduled &&
          oldInterval > TRIAL_BOSS_MIN_INTERVAL &&
          oldArrival <= s.time &&
          s.time - oldArrival < TRIAL_BOSS_MIN_INTERVAL
        )
          next = oldArrival + TRIAL_BOSS_MIN_INTERVAL;
        else if (next <= s.time || next > s.time + TRIAL_BOSS_MIN_INTERVAL) next = scheduled;
      }
      g.nextTrialBossAt = Math.max(scheduled, next);
      g.nextElite = s.nextElite;
      g.damageDealt = s.damageDealt;
      if (s.damageBySource !== undefined) {
        if (!s.damageBySource || typeof s.damageBySource !== 'object') return null;
        for (const [id, amount] of Object.entries(s.damageBySource)) {
          if (
            !(
              TREASURES.some((t) => t.id === id) ||
              id === 'bone' ||
              id === 'other' ||
              id === 'altar'
            ) ||
            !Number.isFinite(amount) ||
            amount < 0
          )
            return null;
          g.damageBySource[id] = amount;
        }
        const sourceDamage = Object.values(g.damageBySource).reduce((sum, n) => sum + n, 0);
        // 总伤害逐次累加，分项先各自累加再求和；后期大数会有不同的浮点舍入误差。
        const damageTolerance = Math.max(0.01, g.damageDealt * 1e-9);
        if (!Number.isFinite(sourceDamage) || sourceDamage - g.damageDealt > damageTolerance)
          return null;
      }
      if (s.fatalHit) g.fatalHit = { source: s.fatalHit.source, damage: s.fatalHit.damage };
      if (s.damageTaken) g.damageTaken = { ...s.damageTaken };
      if (
        s.bossCultivation !== undefined &&
        (!Number.isFinite(s.bossCultivation) || s.bossCultivation < 0)
      )
        return null;
      g.bossCultivation = s.bossCultivation ?? 0;
      if (
        s.revivesUsed !== undefined &&
        (!Number.isInteger(s.revivesUsed) || s.revivesUsed < 0 || s.revivesUsed > MAX_REVIVES)
      )
        return null;
      g.revivesUsed = s.revivesUsed ?? 0;
      g.spawnBudget = s.spawnBudget;
      g.serial = s.serial;
      g.state = s.state === 'upgrade' && s.level <= MAX_RUN_LEVEL ? 'upgrade' : 'paused';
      if (s.level > MAX_RUN_LEVEL) g.choices = [];
      if (
        g.state === 'upgrade' &&
        g.choices.some((choice) => choice.type === 'evolve' && !g.canEvolve(choice.id))
      )
        g.choices = g.makeChoices();
      if (g.state === 'upgrade' && !g.choices.length) return null;
      if (g.state === 'upgrade' && g.choices.length === 1) {
        g.choose(0);
        g.state = 'paused';
      }
      if (s.state === 'lost') {
        g.state = 'lost';
        g.player.hp = 0;
      }
      g.announce('重续仙缘 · 上次历练已恢复');
      g.creditCultivation(false);
      g.recordRunAchievements();
      if (!g.tribulation)
        for (const enemy of g.enemies)
          if (!enemy.dead && !enemy.bossSummon && enemy.illusionOf === undefined)
            recordBestiarySeen(
              g.save.bestiary,
              enemy.boss ? (enemy.bossStage ?? g.stage) : enemy.type,
              enemy.boss,
            );
      return g;
    } catch {
      return null;
    }
  }
  pause() {
    if (this.state === 'playing') {
      this.state = 'paused';
      this.input = { x: 0, y: 0 };
    }
  }
  resume() {
    if (this.state === 'paused' && this.altar?.phase !== 'prompt') this.state = 'playing';
  }
  update(dt: number) {
    if (this.state !== 'playing' || dt <= 0) return;
    dt = Math.min(dt, 0.05);
    this.#guardedBosses = new Set(
      this.enemies.filter((e) => e.boss && this.#rootGuarded(e)).map((e) => e.id),
    );
    const ageBefore = this.save.age;
    this.time += dt;
    if (!this.tribulation && !this.endless) {
      this.save.age += (dt * STAGE_YEARS_PER_MINUTE[this.stage]) / 60;
      if (tribulationDue(this.save)) {
        this.save.age = this.save.nextTribulationAge;
        if (this.elapsedYears !== undefined)
          this.elapsedYears += Math.max(0, this.save.age - ageBefore);
        // 此帧只推进了战斗时钟，尚未执行移动/招式；新计时保留中断前的剩余时间。
        for (const e of this.enemies) {
          if (e.judgements) e.judgements = e.judgements.map((at) => at + dt);
          if (e.gravityUntil !== undefined) e.gravityUntil += dt;
        }
        this.pause();
        return;
      }
    }
    if (!this.endless && this.save.age >= this.lifespan - 1e-9) {
      this.save.age = this.lifespan;
      if (this.elapsedYears !== undefined)
        this.elapsedYears += Math.max(0, this.save.age - ageBefore);
      this.player.hp = 0;
      this.state = 'lost';
      this.clearSovereignSkills();
      this.onEvent('lose');
      return;
    }
    if (this.elapsedYears !== undefined)
      this.elapsedYears += Math.max(0, this.save.age - ageBefore);
    if (this.save.age >= this.medicine.expiresAt) {
      this.medicine = medicineEffects(this.save.medicine, this.save.age);
      this.player.maxHp = this.#maximumHealth();
      this.player.hp = Math.min(this.player.hp, this.player.maxHp);
    }
    if (this.medicine.frost && this.time >= this.nextMedicinePulse) {
      this.nextMedicinePulse = this.time + 8;
      for (const enemy of this.enemies)
        if (!enemy.dead && distance(enemy, this.player) <= 180)
          enemy.slow = Math.max(enemy.slow, 2);
      this.#effect(this.player.x, this.player.y, 0.6, 180, '#b8e5ef', 'impact');
    }
    const progress = this.combatProgress;
    this.#buddhaCooldown = this.#activeCombo('beads') ? Math.max(0, this.#buddhaCooldown - dt) : 0;
    this.noticeTime -= dt;
    this.slowed = Math.max(0, this.slowed - dt);
    this.immobilized = Math.max(0, this.immobilized - dt);
    this.sealed = Math.max(0, this.sealed - dt);
    this.entangled = Math.max(0, this.entangled - dt);
    this.corroded = Math.max(0, this.corroded - dt, (this.altar?.damageUntil ?? 0) - this.time);
    const p = this.player,
      stats = this.stats;
    p.invincible = Math.max(0, p.invincible - dt);
    this.heal(stats.regen * dt);
    this.#updateAltarEffects(dt);
    if (this.burning.life > 0) {
      const elapsed = Math.min(dt, this.burning.life);
      const damage = this.burning.damage * (elapsed / this.burning.life);
      this.burning.damage -= damage;
      this.burning.life = Math.max(0, this.burning.life - elapsed);
      const before = p.hp;
      const blocked = this.#blockComboDamage(damage);
      if (!blocked) p.hp = Math.max(0, p.hp - damage);
      this.#preserveAltarLife();
      if (!blocked) {
        const lost = Math.max(0, before - Math.max(0, p.hp));
        this.#recordDamageTaken('持续 · 灼烧余烬', lost, damage);
      }
      if (p.hp === 0) {
        this.state = 'lost';
        this.clearSovereignSkills();
        this.onEvent('lose');
        return;
      }
    }
    const length = Math.hypot(this.input.x, this.input.y);
    p.moving = length > 0.05 && this.immobilized <= 0;
    if (p.moving) {
      p.x += (this.input.x / Math.max(1, length)) * stats.speed * dt;
      p.y += (this.input.y / Math.max(1, length)) * stats.speed * dt;
      if (Math.abs(this.input.x) > 0.05) p.facing = this.input.x > 0 ? 1 : -1;
    }
    this.updateSovereignSkills(dt);
    if (
      (this.stage === 4 || this.isFinalTrial) &&
      (!this.playerTrail.length ||
        this.time - this.playerTrail.at(-1)!.time >= BOSS_MECHANICS.trailStep)
    ) {
      this.playerTrail.push({ x: p.x, y: p.y, time: this.time });
      if (this.playerTrail.length > BOSS_MECHANICS.trailLimit) this.playerTrail.shift();
    }
    if (this.tribulation) {
      const radius = Math.hypot(p.x, p.y);
      if (radius > this.tribulationRadius - 15) {
        p.x *= (this.tribulationRadius - 15) / radius;
        p.y *= (this.tribulationRadius - 15) / radius;
      }
      if (this.boss) this.boss.flash = Math.max(0, this.boss.flash - dt);
      this.updateTribulation();
    } else if (this.endless) {
      this.updateEndless();
    } else {
      if (this.sovereignArrived) this.spawnBudget = 0;
      else
        this.spawnBudget +=
          dt *
          (this.isFinalTrial
            ? 1 + 8 * progress ** 1.3
            : 0.85 +
              this.stage * 0.12 +
              (STAGES[this.stage].minutes * 60 * 0.017 + this.stage * 0.18 + 0.45) *
                progress ** 1.3) *
          DIFFICULTIES[this.difficulty].amount *
          (this.isFinalTrial ? (this.boss ? 0.7 : 1) : (this.bossSpawned ? 0.32 : 1) * 1.25);
      while (this.spawnBudget >= 1) {
        this.spawnBudget--;
        if (this.enemies.length < (this.isFinalTrial ? 210 : 240)) this.spawnEnemy();
      }
      this.updateEliteWave();
      if (this.isFinalTrial) {
        this.updateTrialBosses();
      } else if (!this.bossSpawned && this.remaining === 0) {
        this.bossSpawned = true;
        this.bossArrival(this.spawnEnemy(10, false, true));
        this.announce(`${STAGES[this.stage].boss}降临 · 小心红色预警`);
        this.onEvent('boss');
      }
    }
    if (this.windThunderActive && !this.#shownCombos.has('wind-thunder')) {
      this.#shownCombos.add('wind-thunder');
      this.#pendingComboNotices.push('风雷相生 · 身法更疾');
    }
    for (const w of this.weapons) {
      const combo = this.#activeCombo(w.id);
      if (combo && !this.#shownCombos.has(w.id)) {
        this.#shownCombos.add(w.id);
        this.#pendingComboNotices.push(combo.notice);
      }
      w.timer -= dt;
      if (this.sealed > 0) w.timer = Math.max(0, w.timer);
      else if (w.timer <= 0) {
        this.cast(w);
        w.timer = treasure(w.id).cooldown * stats.cooldown * (w.evolved ? EVOLVED_COOLDOWN : 1);
      }
    }
    if (!this.tribulation) this.updateEnemies(dt);
    this.updateAwakenWaves();
    this.updateShots(dt);
    this.updateZones(dt);
    this.updateCacheChallenge();
    this.updatePickups(dt);
    this.#updateAltar(dt);
    this.#anchorHearts();
    for (const e of this.effects) {
      e.life -= dt;
      if (e.kind === 'text') e.y -= dt * 28;
    }
    this.effects = this.effects.filter((e) => e.life > 0);
    this.enemies = this.enemies.filter((e) => !e.dead);
    if (this.player.hp <= 0) {
      this.player.hp = 0;
      this.state = 'lost';
      this.clearSovereignSkills();
      this.onEvent('lose');
    }
    if (this.state === 'playing' && this.level < MAX_RUN_LEVEL && this.xp >= xpNeeded(this.level)) {
      this.xp -= xpNeeded(this.level);
      this.level++;
      if (this.level === MAX_RUN_LEVEL) this.xp = 0;
      this.recordRunAchievements();
      this.creditCultivation();
      this.state = 'upgrade';
      this.choices = this.makeChoices();
      if (this.choices.length === 1) this.choose(0);
      else {
        this.onEvent('upgrade');
        this.input = { x: 0, y: 0 };
      }
    }
    if (this.#pendingAilmentNotices.length) {
      // 首次状态提示在本帧拾取等提示之后显示；升级、结算仍优先。
      if (this.state === 'playing') this.announce(this.#pendingAilmentNotices.join('　'));
      this.#pendingAilmentNotices.length = 0;
    }
    if (this.state === 'playing' && this.noticeTime <= 0 && this.#pendingComboNotices.length)
      this.announce(this.#pendingComboNotices.shift()!);
  }
  private updateTribulation() {
    const boss = this.boss;
    if (!boss) return;
    if (distance(this.player, boss) < boss.radius + 13)
      this.hurtPlayer(boss.damage, false, false, contactDamageSource(boss, this));
    if (this.time < this.tribulationNextAt) return;
    const power = this.tribulation - 1;
    const rules = tribulationRules(this.tribulation);
    const warning = rules.warning;
    const step = this.tribulationStep;
    const aim = Math.atan2(this.player.y - boss.y, this.player.x - boss.x);
    const speed = 190 + Math.min(6, power) * 25;
    const shoot = (angle: number, velocity = speed) => {
      this.hostileShot(boss, Math.cos(angle), Math.sin(angle), velocity, boss.damage * 0.85);
      const shot = this.shots[this.shots.length - 1];
      shot.color = '#d2b5ff';
      shot.radius = 8;
      shot.life = 3.8;
    };
    const fan = (angle: number, count: number, spread: number) => {
      for (let i = 0; i < count; i++) shoot(angle + (i / (count - 1) - 0.5) * spread);
    };
    const strike = (x: number, y: number, radius: number, delay = warning) =>
      this.zone(x, y, radius, 0.5, boss.damage, '#d2b5ff', 'blast', delay, true);
    const ring = (radius: number, count: number, gap: number, size: number, delay = warning) => {
      for (let i = 0; i < count; i++) {
        if (gap >= 0 && (i - gap + count) % count < 3) continue;
        const angle = (i / count) * TAU;
        strike(Math.cos(angle) * radius, Math.sin(angle) * radius, size, delay);
      }
    };
    if (step === 0) {
      this.announce('天劫 · 追身三雷与雷弹 · 侧移离开标记');
      fan(aim, 3 + Math.min(4, power), 0.7);
      for (let i = 0; i < 3; i++)
        strike(
          this.player.x + this.input.x * 65 * i,
          this.player.y + this.input.y * 65 * i,
          50 + Math.min(15, power * 2),
          warning + i * 0.4,
        );
    } else if (step === 1) {
      this.announce('天劫 · 缺月雷环 · 寻找缺口');
      const count = Math.min(24, 14 + power);
      const gap = Math.floor(this.random() * count);
      for (let i = 0; i < count; i++) {
        if ((i - gap + count) % count >= 3) shoot((i / count) * TAU, speed * 0.85);
      }
      for (let wave = 0; wave < 3; wave++)
        ring(120 + wave * 120, count, gap, 38, warning + wave * 0.3);
      if (this.tribulation >= 3) strike(this.player.x, this.player.y, 55);
    } else if (step === 2) {
      this.announce('天劫 · 横贯雷柱与交叉弹幕 · 穿过空隙');
      for (let i = 0; i < 4; i++) fan((i * TAU) / 4 + this.time * 0.17, 3, 0.32);
      const vertical = Math.floor(this.time / 10) % 2 === 0;
      const gap = Math.floor(this.random() * 7) - 3;
      for (let i = -6; i <= 6; i++) {
        if (i === gap || i === gap + 1) continue;
        strike(vertical ? 0 : i * 70, vertical ? i * 70 : 0, 38);
        if (this.tribulation >= 5) strike(vertical ? i * 70 : 0, vertical ? 0 : i * 70, 38);
      }
    } else if (step === 3) {
      this.announce('天劫 · 雷界收束与散射 · 返回内圈');
      fan(aim, 5 + Math.min(6, power), Math.PI * 1.2);
      ring(365, 24, -1, 68);
      if (this.tribulation >= 4) strike(this.player.x, this.player.y, 55);
    } else {
      this.zones = this.zones.filter((zone) => !zone.hostile);
      this.shots = this.shots.filter((s) => s.kind !== 'hostile');
      this.tribulationOpeningDamage = 0;
      this.announce('天劫核心显露 · 御器反击');
      this.tribulationStep = 0;
      this.tribulationNextAt = this.time + rules.opening;
      return;
    }
    this.tribulationStep++;
    this.tribulationNextAt = this.time + rules.interval;
  }
  private bossArrival(enemy: Enemy) {
    this.effects.push({
      x: enemy.x,
      y: enemy.y,
      life: BOSS_ENTRANCE_DURATION,
      maxLife: BOSS_ENTRANCE_DURATION,
      radius: enemy.radius,
      color: STAGES[enemy.bossStage ?? this.stage].color,
      kind: 'boss-entrance',
      bossStage: enemy.bossStage ?? this.stage,
    });
  }
  private updateEliteWave() {
    if (this.isFinalTrial || this.bossSpawned) return;
    const duration = STAGES[this.stage].minutes * 60;
    const late = this.time >= duration * 0.5;
    if (this.usesElitePacing) {
      if (late && !this.lateEliteWaves) {
        this.nextElite = Math.min(this.nextElite, duration * 0.5);
        this.lateEliteWaves = true;
      }
      if (this.time >= duration - ELITE_PACING.bossLead) return;
    }
    if (this.time < this.nextElite) return;
    if (
      (this.usesElitePacing || this.cacheChallenge?.phase === 'active') &&
      countMatching(
        this.enemies,
        (e) => e.elite && !e.boss && !e.dead && e.bossSummon?.kind !== 'heart',
      ) +
        (late ? 2 : 1) >
        ELITE_PACING.maxAlive
    ) {
      // 满额时只延后一秒再尝试，不积攒波次等清场后一口气补齐。
      this.nextElite = this.time + 1;
      return;
    }
    const available = enemyRoster(this.stage, this.time);
    const armored = available.filter((type) => ['tank', 'shield'].includes(ENEMIES[type].behavior));
    let first = armored.at(-1) ?? available.at(-1);
    let second = available.at(-1);
    if (this.usesElitePacing && late) {
      first =
        available
          .filter((type) => CHARGE_SKILLS.includes(this.enemyTactics(type).eliteSkill!))
          .at(-1) ?? first;
      second =
        available
          .filter((type) =>
            ['ranged', 'volley', 'nova', 'soul', 'firebolt', 'frostbolt', 'gapring'].includes(
              this.enemyTactics(type).eliteSkill ?? '',
            ),
          )
          .at(-1) ?? second;
    }
    this.spawnEnemy(first, true);
    if (late) this.spawnEnemy(second, true);
    this.nextElite += this.eliteInterval;
    if (this.usesElitePacing && this.nextElite <= this.time)
      this.nextElite = this.time + this.eliteInterval;
    this.announce('精英现身 · 击败可得炼器宝匣');
  }
  private updateTrialBosses() {
    if (this.trialBossesSpawned >= TRIAL_BOSS_STAGES.length) return;
    const alive = countMatching(this.enemies, (e) => e.boss && !e.dead);
    if (alive >= TRIAL_BOSS_CAP) {
      if (this.time >= this.nextTrialBossAt) this.trialBossBlocked = true;
      return;
    }
    this.trialBossBlocked = false;
    if (this.time < this.nextTrialBossAt) return;
    const bossStage = TRIAL_BOSS_STAGES[this.trialBossesSpawned];
    this.bossSpawned = true;
    this.bossArrival(this.spawnEnemy(10, false, true, undefined, bossStage));
    this.trialBossesSpawned++;
    this.nextTrialBossAt = Math.max(
      TRIAL_BOSS_TIMES[this.trialBossesSpawned] ?? this.stageDuration,
      this.time + TRIAL_BOSS_MIN_INTERVAL,
    );
    this.announce(`第 ${this.trialBossesSpawned} / 7 劫 · ${STAGES[bossStage].boss}降临`);
    this.onEvent('boss');
  }
  private updateEndless() {
    if (this.endlessPhase === 'rest') {
      if (
        this.endlessNext === 'kings' &&
        this.endlessWave > 0 &&
        !this.endlessSceneAnnounced &&
        this.time >= this.endlessNextAt - ENDLESS.sceneShift
      ) {
        this.endlessSceneAnnounced = true;
        const to = Math.min(this.endlessRound, FINAL_TRIAL_STAGE);
        if (to !== Math.min(this.endlessRound - 1, FINAL_TRIAL_STAGE))
          this.announce(`踏入 · ${STAGES[to].name}`);
      }
      if (this.time < this.endlessNextAt) return;
      if (this.endlessNext === 'sovereign') this.spawnEndlessSovereign();
      else this.spawnEndlessKings();
      return;
    }
    if (this.endlessPhase === 'kings') {
      if (!this.enemies.some((e) => e.boss && !e.dead)) {
        this.endlessPhase = 'rest';
        this.endlessNext = 'sovereign';
        this.endlessNextAt = this.time + ENDLESS.roundDelay;
      }
      return;
    }
    if (!this.enemies.some((e) => e.boss && !e.dead)) {
      // 每轮打完直接回满，不受治疗增减效果影响。
      this.player.hp = this.player.maxHp;
      this.endlessPhase = 'rest';
      this.endlessNext = 'kings';
      this.endlessNextAt = this.time + ENDLESS.roundDelay;
      this.announce(`第 ${this.endlessRound} 轮已破 · 劫海再起`);
    }
  }
  private spawnEndlessKings() {
    this.endlessSceneAnnounced = false;
    this.endlessWave++;
    if (this.endlessWave > 1) this.endlessRound++;
    const round = this.endlessRound;
    const hpFactor = ENDLESS.hpGrowth ** (round - 1);
    const damageFactor = ENDLESS.damageGrowth ** (round - 1);
    // 六王气血与伤害统一按太虚劫灵的终关数值，不再随各自阶位递增。
    const base = enemyCombatStats(
      this.stage,
      this.difficulty,
      this.time,
      10,
      false,
      true,
      ENDLESS.kingStatStage,
      0,
    );
    const stages = TRIAL_BOSS_STAGES.slice(0, 6);
    stages.forEach((bossStage, i) => {
      const angle = (i / stages.length) * TAU;
      const enemy = this.spawnEnemy(
        10,
        false,
        true,
        {
          x: this.player.x + Math.cos(angle) * (this.viewport.width / 2 + 70),
          y: this.player.y + Math.sin(angle) * (this.viewport.height / 2 + 70),
        },
        bossStage,
      );
      enemy.hp = enemy.maxHp = base.hp * ENDLESS.kingHpScale * hpFactor;
      enemy.damage = base.damage * damageFactor;
      this.bossArrival(enemy);
    });
    this.endlessPhase = 'kings';
    const scene = STAGES[Math.min(round - 1, FINAL_TRIAL_STAGE)].name;
    this.announce(`第 ${round} 轮 · ${scene} · 六王齐至`);
    this.onEvent('boss');
  }
  private spawnEndlessSovereign() {
    const round = this.endlessRound;
    const enemy = this.spawnEnemy(10, false, true, undefined, FINAL_TRIAL_STAGE);
    enemy.hp = enemy.maxHp =
      enemy.maxHp * ENDLESS.sovereignHpScale * ENDLESS.hpGrowth ** (round - 1);
    enemy.damage *= ENDLESS.damageGrowth ** (round - 1);
    this.bossArrival(enemy);
    this.endlessPhase = 'sovereign';
    this.announce(`第 ${round} 轮 · 九天执劫仙尊降临`);
    this.onEvent('boss');
  }
  spawnEnemy(
    type?: number,
    elite = false,
    boss = false,
    at?: Point,
    bossStage = this.isFinalTrial ? TRIAL_BOSS_STAGES[this.trialBossesDefeated] : this.stage,
    recordEncounter = true,
  ) {
    if (this.isFinalTrial && !boss) elite = true;
    const available = enemyRoster(this.stage, this.time);
    if (type === undefined) {
      const pool =
        available.length > 3
          ? this.random() < 0.65
            ? available.slice(-3)
            : available.slice(0, -3)
          : available;
      type = pool[Math.floor(this.random() * pool.length)];
    }
    const template = ENEMIES[type],
      angle = this.random() * TAU;
    const combat = enemyCombatStats(
      this.stage,
      this.difficulty,
      this.time,
      type,
      elite,
      boss,
      bossStage,
      this.tribulation,
    );
    const eliteScaling = elite && !boss ? STAGE_COMBAT_SCALING[this.stage].elite : undefined;
    const progress = this.combatProgress;
    const enemy: Enemy = {
      id: ++this.serial,
      type,
      x: at?.x ?? this.player.x + Math.cos(angle) * (this.viewport.width / 2 + 70),
      y: at?.y ?? this.player.y + Math.sin(angle) * (this.viewport.height / 2 + 70),
      hp: combat.hp,
      maxHp: combat.hp,
      ...(this.isFinalTrial && boss && bossStage === FINAL_TRIAL_STAGE
        ? { lastHurtAt: this.time }
        : {}),
      radius: boss
        ? bossStage === FINAL_TRIAL_STAGE
          ? 62
          : 48
        : template.radius * (elite ? 1.55 : 1),
      speed: boss
        ? (70 + this.stage * 4) *
          (this.tribulation ? 1 : this.stage === 4 ? 1.15 : this.stage === 5 ? 1.2 : 1) *
          (this.tribulation ? 1 : 1.3)
        : (this.isFinalTrial
            ? Math.max(95 + progress * 35, template.speed * (1.05 + progress * 0.3))
            : template.speed) *
          (1 + progress * 0.3) *
          (elite ? 1.21 : 1) *
          (eliteScaling?.speed ?? 1),
      damage: combat.damage,
      elite,
      boss,
      bossStage: boss ? bossStage : undefined,
      pursuitCooldown: boss ? 2.5 : undefined,
      cooldown: boss
        ? !this.tribulation && !this.isFinalTrial && [1, 5].includes(this.stage)
          ? 1
          : 2.5
        : 1 + this.random() * 3,
      slow: 0,
      flash: 0,
      charge: 0,
      dx: 0,
      dy: 0,
      dead: false,
    };
    if (boss && !this.tribulation) {
      const [next, ...queue] = this.shuffleBossSkills(bossStage);
      enemy.skillStep = next;
      enemy.bossSkillQueue = queue;
    }
    this.enemies.push(enemy);
    if (!this.tribulation && recordEncounter)
      recordBestiarySeen(this.save.bestiary, boss ? bossStage : type, boss);
    return enemy;
  }
  private enemyTactics(type: number) {
    return regionalEnemyTactics(this.stage, type, ENEMY_TACTICS[type], ENEMIES[type].behavior);
  }
  usesRegionalSkill(e: Enemy) {
    return (
      e.illusionOf !== undefined || this.stage < FINAL_TRIAL_STAGE || ENEMY_TACTICS[e.type].regional
    );
  }
  private updateEnemies(dt: number) {
    const p = this.player;
    const progress = this.combatProgress;
    for (const e of this.enemies) {
      if (e.dead) continue;
      if (!e.boss && (e.frozenUntil ?? 0) > this.time) {
        e.flash = Math.max(0, e.flash - dt);
        // 冻结暂停技能与扑击轮次，不延长召唤狼原有的六息寿命。
        if (
          e.bossSummon &&
          !this.enemies.some((owner) => owner.id === e.summonedBy && !owner.dead)
        ) {
          e.dead = true;
          continue;
        }
        if (e.bossSummon?.kind === 'wolf') {
          e.bossSummon.age += dt;
          if (
            (e.bossSummon.slot === undefined && e.bossSummon.age > BOSS_MECHANICS.wolfLife) ||
            !this.enemies.some((owner) => owner.id === e.summonedBy && !owner.dead)
          )
            e.dead = true;
        }
        continue;
      }
      if (
        this.isFinalTrial &&
        e.boss &&
        e.bossStage === FINAL_TRIAL_STAGE &&
        e.hp > 0 &&
        e.hp < e.maxHp &&
        this.time - (e.lastHurtAt ?? this.time) >=
          (e.hp < e.maxHp / 2 ? SOVEREIGN_ENRAGED_RECOVERY_DELAY : SOVEREIGN_RECOVERY_DELAY)
      ) {
        const hp = e.hp;
        e.hp = Math.min(e.maxHp, e.hp + e.maxHp * 0.01 * dt);
        if (e.hp > hp && !this.sovereignRecoveryAnnounced) {
          this.sovereignRecoveryAnnounced = true;
          this.sovereignRecoveryPending = true;
        }
      }
      if (e.bossSummon) {
        this.updateBossSummon(e, dt);
        continue;
      }
      if (e.illusionOf !== undefined) {
        e.flash = Math.max(0, e.flash - dt);
        e.cooldown -= dt;
        e.windup = Math.max(0, e.cooldown);
        const owner = this.enemies.find((owner) => owner.id === e.illusionOf && !owner.dead);
        if (!owner) e.dead = true;
        else if (e.cooldown <= 0) {
          for (let i = 0; i < 8; i++) {
            const angle = (i / 8) * TAU;
            const shot = this.hostileShot(
              e,
              Math.cos(angle),
              Math.sin(angle),
              170,
              owner.damage * 0.35,
            );
            shot.enemySkill = 'soul';
            shot.color = owner.bossStage === FINAL_TRIAL_STAGE ? SOVEREIGN_GOLD : '#baa2d0';
          }
          e.dead = true;
        }
        continue;
      }
      e.slow -= dt;
      e.flash -= dt;
      e.cooldown -= dt;
      let d = distance(e, p),
        nx = (p.x - e.x) / (d || 1),
        ny = (p.y - e.y) / (d || 1);
      const baseBehavior = ENEMIES[e.type].behavior;
      const behavior =
        this.isFinalTrial && enemyWave(this.stage, this.time) >= 1 && baseBehavior === 'chase'
          ? 'dash'
          : baseBehavior;
      if (e.boss) {
        e.pursuitCooldown = (e.pursuitCooldown ?? 2.5) - dt;
        // 归墟引力后的连招先于距离追袭，否则追袭会重新拉长出招冷却。
        if (d > 330 && e.charge <= 0 && e.pursuitCooldown <= 0 && !e.gravityFollowup) {
          const stage = e.bossStage ?? this.stage;
          if (stage === 3 || stage === 4) {
            e.pursuitCooldown = bossPursuitCooldown(e.hp < e.maxHp / 2);
            e.cooldown = Math.max(e.cooldown, 1.8 * 0.85 * (e.hp < e.maxHp / 2 ? 0.85 : 1));
            this.castBossPursuit(e, nx, ny);
            this.announce(`${STAGES[stage].boss} · ${bossPursuitSkill(stage)}`);
            d = distance(e, p);
            nx = (p.x - e.x) / (d || 1);
            ny = (p.y - e.y) / (d || 1);
          } else {
            this.startBossCharge(e, nx, ny);
            this.announce(`${STAGES[stage].boss} · 裂空追袭`);
          }
        }
      }
      const charging = e.charge > 0;
      let soulContact = false;
      const winding = !e.boss && this.usesRegionalSkill(e) && (e.windup ?? 0) > 0;
      if (winding) {
        e.windup = Math.max(0, e.windup! - dt);
        if (e.windup === 0 && e.pendingSkill) {
          this.fireEnemyVolley(e, e.pendingSkill);
          e.pendingSkill = undefined;
        }
      } else if (e.charge > 0) {
        const before = e.charge;
        e.charge = Math.max(0, e.charge - dt);
        if (e.boss) {
          const movement = (Math.min(0.7, before) - Math.min(0.7, e.charge)) * 820;
          e.x += e.dx * movement;
          e.y += e.dy * movement;
        } else if (this.usesRegionalSkill(e)) {
          const movement = (Math.min(0.55, before) - Math.min(0.55, e.charge)) * 380;
          e.x += e.dx * movement;
          e.y += e.dy * movement;
          const tactics = this.enemyTactics(e.type);
          const skill = e.elite ? tactics.eliteSkill : tactics.skill;
          soulContact = movement > 0 && skill === 'soulcharge';
          if (e.charge === 0 && skill === 'miasmacharge')
            this.addRegionalFields(e, regionalEnemyFields(e, skill, e.dx, e.dy)!);
        } else if (e.charge < 0.55) {
          e.x += e.dx * 380 * dt;
          e.y += e.dy * 380 * dt;
        }
        if (e.charge === 0 && e.chargeFollowup) {
          e.chargeFollowup = false;
          const nextDistance = distance(e, p) || 1;
          this.startBossCharge(e, (p.x - e.x) / nextDistance, (p.y - e.y) / nextDistance);
        }
      } else {
        const localCaster = ['roots', 'frost', 'miasma', 'storm'].includes(
          this.enemyTactics(e.type).skill ?? '',
        );
        const move =
          ['ranged', 'volley', 'nova', 'summon'].includes(behavior) &&
          d < (localCaster ? 160 : 240) &&
          !e.boss
            ? d < (localCaster ? 110 : 160)
              ? -0.4
              : 0
            : 1;
        const speed = e.speed * (e.slow > 0 ? 0.35 : 1) * move;
        if (
          !e.boss &&
          this.usesRegionalSkill(e) &&
          this.enemyTactics(e.type).flank &&
          d > 100 &&
          d < 420
        ) {
          // 狼与剑卒分左右绕行，接近后收拢；不会额外提高移动速度。
          const side = e.id % 2 ? 0.65 : -0.65;
          const norm = Math.hypot(1, side);
          e.x += ((nx - ny * side) / norm) * speed * dt;
          e.y += ((ny + nx * side) / norm) * speed * dt;
        } else {
          e.x += nx * speed * dt;
          e.y += ny * speed * dt;
        }
      }
      if (e.boss && !charging && e.cooldown <= 0) {
        this.castBossSkill(e, nx, ny);
      } else if (!e.boss && this.usesRegionalSkill(e)) {
        if (!charging && !winding && e.cooldown <= 0 && this.time >= this.nextEnemySkillAt)
          this.castEnemySkill(e, d, nx, ny);
      } else if (!e.boss && e.cooldown <= 0) {
        e.cooldown = this.isFinalTrial
          ? 4.2 - progress * 2.1 + this.random() * 1.2
          : 4 - progress * 1.3 + this.random() * 2;
        if (behavior === 'ranged' && d < ENEMY_CAST_RANGE)
          this.hostileShot(
            e,
            nx,
            ny,
            this.isFinalTrial ? 150 + progress * 55 : 145 + progress * 30,
            e.damage,
          );
        if (behavior === 'volley' && d < ENEMY_CAST_RANGE) {
          const angle = Math.atan2(ny, nx);
          for (const offset of [-0.24, 0, 0.24])
            this.hostileShot(
              e,
              Math.cos(angle + offset),
              Math.sin(angle + offset),
              140 + progress * (this.isFinalTrial ? 45 : 30),
              e.damage * 0.8,
            );
        }
        if (behavior === 'nova' && d < ENEMY_CAST_RANGE) {
          for (let i = 0; i < 8; i++) {
            const angle = (i / 8) * TAU + this.time * 0.15;
            this.hostileShot(
              e,
              Math.cos(angle),
              Math.sin(angle),
              105 + progress * (this.isFinalTrial ? 45 : 25),
              e.damage * 0.7,
            );
          }
        }
        if (behavior === 'dash' && d < (this.isFinalTrial ? 460 : 330)) {
          e.charge = 1.25;
          e.dx = nx;
          e.dy = ny;
          this.#effect(
            e.x,
            e.y,
            0.75,
            10,
            '#e9af85',
            'line',
            undefined,
            e.x + nx * 180,
            e.y + ny * 180,
          );
        }
        if (behavior === 'summon' && this.enemies.length < (this.isFinalTrial ? 208 : 230)) {
          this.spawnEnemy(STAGE_ENEMIES[this.stage][0], false, false, {
            x: e.x + 35,
            y: e.y,
          });
          this.spawnEnemy(STAGE_ENEMIES[this.stage][0], false, false, {
            x: e.x - 35,
            y: e.y,
          });
        }
        if (this.isFinalTrial && behavior === 'tank' && d < ENEMY_FIELD_REACH)
          this.enemyField(e, nx * 80, ny * 80, 70, 0.5, e.damage, '#ef8a7a', 'blast', 1.1);
        if (behavior === 'poison' && d < ENEMY_FIELD_REACH)
          this.enemyField(e, nx * 80, ny * 80, 45, 3, e.damage * 0.7, '#adbe73', 'poison', 1);
      }
      if (behavior === 'explode' && !e.boss && d < 60 && !e.dead) {
        e.dead = true;
        this.enemyDeath(e);
        this.enemyField(e, 0, 0, 66, 0.3, e.damage * 1.4, '#ee9b76', 'blast', 0.85);
      }
      d = distance(e, p);
      if (d < e.radius + 13 && !e.dead) {
        if (soulContact && !this.buddhaShieldReady) this.enemySeal();
        this.hurtPlayer(e.damage, false, false, contactDamageSource(e, this));
      }
      if (
        d > Math.max(this.viewport.width, this.viewport.height) * 1.5 &&
        !e.boss &&
        !e.cacheGuardian
      ) {
        const a = this.random() * TAU;
        e.x = p.x + Math.cos(a) * (this.viewport.width / 2 + 60);
        e.y = p.y + Math.sin(a) * (this.viewport.height / 2 + 60);
      }
    }
  }
  private bossChargeWarning(e: Enemy) {
    this.#effect(
      e.x,
      e.y,
      e.charge - 0.7,
      e.radius + 13,
      '#f2a174',
      'line',
      undefined,
      e.x + e.dx * 574,
      e.y + e.dy * 574,
    );
  }
  private castEnemySkill(e: Enemy, distance: number, nx: number, ny: number) {
    const tactics = this.enemyTactics(e.type);
    const skill = e.elite ? tactics.eliteSkill : tactics.skill;
    if (
      !skill ||
      distance > ENEMY_CAST_RANGE ||
      (['roots', 'frost', 'miasma', 'storm', 'firepath'].includes(skill) &&
        distance > ENEMY_FIELD_REACH) ||
      (skill === 'stomp' && distance > 180) ||
      (CHARGE_SKILLS.includes(skill) && distance > 360)
    )
      return;
    const projectile = [
      'ranged',
      'volley',
      'nova',
      'soul',
      'firebolt',
      'frostbolt',
      'gapring',
    ].includes(skill);
    const circles = [
      'roots',
      'firepath',
      'frost',
      'miasma',
      'storm',
      'stomp',
      'thundercharge',
      'frostcharge',
      'miasmacharge',
    ].includes(skill);
    // 前六境技能共享弹幕与地面区域预算；妖王独立施法，避免小怪挤满画面。
    if (projectile && countMatching(this.shots, (b) => b.kind === 'hostile') >= 60) return;
    if (circles && countMatching(this.zones, (z) => z.hostile) > 9) return;
    if (
      skill === 'summon' &&
      countMatching(this.enemies, (v) => !v.dead && v.summonedBy !== undefined) >= 12
    )
      return;
    e.cooldown = (e.elite ? 5.5 : 4.5) + this.random() * 2;
    this.nextEnemySkillAt = this.time + 0.18;
    e.dx = nx;
    e.dy = ny;
    if (CHARGE_SKILLS.includes(skill)) {
      e.charge = 1.25 + (!this.isFinalTrial && this.stage === 2 ? (e.id % 2) * 0.3 : 0);
      if ((skill === 'firecharge' || skill === 'frostcharge') && !this.isFinalTrial) {
        this.addRegionalFields(e, regionalEnemyFields(e, skill, nx, ny)!);
      } else if (skill === 'firecharge')
        for (let i = 0; i < (e.elite ? 3 : 2); i++)
          this.enemyField(
            e,
            nx * i * 65,
            ny * i * 65,
            32,
            2.4,
            e.damage * 0.45,
            '#ef9c6c',
            'enemy-firepath',
            0.9 + i * 0.18,
          );
      if (skill === 'thundercharge' && distance <= ENEMY_FIELD_REACH)
        this.addRegionalFields(e, regionalEnemyFields(e, skill, nx, ny)!);
      return;
    }
    if (projectile) {
      e.windup = 0.65;
      e.pendingSkill = skill;
      return;
    }
    if (skill === 'summon') {
      const count = Math.min(
        e.elite ? 3 : 2,
        240 - this.enemies.length,
        12 - countMatching(this.enemies, (v) => !v.dead && v.summonedBy !== undefined),
      );
      const pool = enemyRoster(this.stage, this.time).slice(0, 2);
      for (let i = 0; i < count; i++) {
        const a = (i / count) * TAU;
        const summoned = this.spawnEnemy(pool[i % pool.length], false, false, {
          x: e.x + Math.cos(a) * 40,
          y: e.y + Math.sin(a) * 40,
        });
        summoned.summonedBy = e.id;
        if (e.cacheGuardian) summoned.cacheGuardian = true;
      }
      this.#effect(e.x, e.y, 0.7, 60, '#c8b9df', 'pulse');
      e.windup = 0.7;
      return;
    }
    e.windup = 0.9;
    if (!this.isFinalTrial) {
      const fields = regionalEnemyFields(e, skill, nx, ny);
      if (fields) {
        this.addRegionalFields(e, fields);
        return;
      }
    }
    const p = { x: e.x + nx * 80, y: e.y + ny * 80 };
    const circle = (
      x: number,
      y: number,
      radius: number,
      life: number,
      color: string,
      delay = 0.9,
    ) =>
      this.enemyField(
        e,
        x - e.x,
        y - e.y,
        radius,
        life,
        e.damage * (skill === 'stomp' ? 0.8 : 0.65),
        color,
        `enemy-${skill}`,
        delay,
      );
    if (skill === 'stomp') {
      circle(e.x, e.y, 92, 0.25, '#e9bf85');
      if (e.elite) circle(e.x + nx * 115, e.y + ny * 115, 92, 0.25, '#e9bf85', 1.4);
    } else if (skill === 'firepath') {
      const count = e.elite ? 3 : 2;
      for (let i = 0; i < count; i++) {
        const along = (i - (count - 1) / 2) * 75;
        circle(p.x + nx * along, p.y + ny * along, 42, 2.5, '#ef9c6c');
      }
    } else if (skill === 'storm') {
      circle(p.x, p.y, 52, 0.25, '#e9d391');
      if (e.elite)
        for (const side of [-1, 1])
          circle(
            p.x - ny * side * 95,
            p.y + nx * side * 95,
            48,
            0.25,
            '#e9d391',
            side < 0 ? 1.2 : 1.5,
          );
    } else {
      const color = skill === 'frost' ? '#a8e1f4' : skill === 'roots' ? '#a2dba4' : '#bdcc79';
      for (const side of e.elite ? [-45, 45] : [0])
        circle(
          p.x - ny * side,
          p.y + nx * side,
          skill === 'miasma' ? 54 : 48,
          skill === 'miasma' ? 3.2 : 1.6,
          color,
        );
    }
  }
  private fireEnemyVolley(e: Enemy, skill: EnemySkill) {
    // 蓄力后仍向已锁定方向出弹，玩家远离后不会继续隔屏追射。
    if (e.dead || distance(e, this.player) > ENEMY_CAST_RANGE) return;
    const count =
      skill === 'gapring'
        ? e.elite
          ? 12
          : 10
        : skill === 'firebolt'
          ? e.elite
            ? 2
            : 1
          : skill === 'frostbolt'
            ? e.elite
              ? 3
              : 1
            : skill === 'nova'
              ? e.elite
                ? 10
                : 8
              : skill === 'volley'
                ? e.elite
                  ? 5
                  : 3
                : skill === 'soul'
                  ? e.elite
                    ? 4
                    : 2
                  : 1;
    const available = 64 - countMatching(this.shots, (b) => b.kind === 'hostile');
    const angle = Math.atan2(e.dy, e.dx);
    for (let i = 0; i < Math.min(count, available); i++) {
      if (skill === 'gapring' && (i === 2 || i === 3)) continue;
      if (skill === 'soul') {
        const side = (i - (count - 1) / 2) * 65;
        const from = { x: e.x - e.dy * side, y: e.y + e.dx * side };
        const dx = e.dx * 300 + e.dy * side,
          dy = e.dy * 300 - e.dx * side;
        const length = Math.hypot(dx, dy);
        this.hostileShot(from, dx / length, dy / length, 165, e.damage * 0.8).enemySkill = 'soul';
      } else {
        const a = ['nova', 'gapring'].includes(skill)
          ? angle + (i / count) * TAU
          : angle + (i - (count - 1) / 2) * 0.24;
        const shot = this.hostileShot(
          e,
          Math.cos(a),
          Math.sin(a),
          ['nova', 'gapring'].includes(skill) ? 120 : skill === 'firebolt' ? 140 : 165,
          e.damage * 0.8,
        );
        if (skill === 'firebolt' || skill === 'frostbolt') {
          shot.enemySkill = skill;
          shot.color = skill === 'firebolt' ? '#ffad63' : '#9ce5ff';
          shot.radius = skill === 'firebolt' ? 9 : 7;
        }
      }
    }
  }
  private startBossCharge(e: Enemy, nx: number, ny: number, warning = 0.85) {
    e.charge = warning * 0.5 + 0.7;
    e.dx = nx;
    e.dy = ny;
    e.pursuitCooldown = bossPursuitCooldown(e.hp < e.maxHp / 2);
    e.cooldown = Math.max(e.cooldown, e.charge + 0.5);
    this.bossChargeWarning(e);
  }
  private shuffleBossSkills(stage: number, previous?: number) {
    const order = bossSkills(stage, this.isFinalTrial).map((_, skill) => skill);
    for (let i = order.length - 1; i > 0; i--) {
      const j = Math.floor(this.random() * (i + 1));
      [order[i], order[j]] = [order[j], order[i]];
    }
    // 每轮覆盖全部招式，轮次交界也不连续重复同一招。
    if (order[0] === previous) {
      const j = 1 + Math.floor(this.random() * (order.length - 1));
      [order[0], order[j]] = [order[j], order[0]];
    }
    return order;
  }
  private castBossSkill(e: Enemy, nx: number, ny: number) {
    const stage = e.bossStage ?? this.stage;
    const enraged = e.hp < e.maxHp / 2;
    const followup = e.gravityFollowup === true;
    let phase = -1;
    if (followup) {
      delete e.gravityFollowup;
    } else {
      const selected = e.skillStep ?? 0;
      phase = stage === FINAL_TRIAL_STAGE && selected === 8 && !enraged ? 6 : selected;
      // 旧妖王保留已排定的下一招，再将本轮其余招式打乱。
      const remaining =
        e.bossSkillQueue ?? this.shuffleBossSkills(stage).filter((skill) => skill !== selected);
      const [next, ...queue] = remaining.length
        ? remaining
        : this.shuffleBossSkills(stage, selected);
      e.skillStep = next;
      e.bossSkillQueue = queue;
    }
    e.cooldown =
      bossSkillCooldown(stage, this.isFinalTrial, enraged) *
      (this.isFinalTrial || this.tribulation
        ? 1
        : DIFFICULTIES[this.difficulty].bossCooldown[stage]);
    if (this.endless)
      e.cooldown *= Math.max(
        ENDLESS.cooldownFloor,
        ENDLESS.cooldownGrowth ** (this.endlessRound - 1),
      );
    const p = { x: this.player.x, y: this.player.y };
    const angle = Math.atan2(ny, nx);
    const shotSpeed = this.tribulation
      ? 1
      : this.isFinalTrial
        ? stage === FINAL_TRIAL_STAGE
          ? BOSS_MECHANICS.sovereignShotSpeed
          : 1
        : DIFFICULTIES[this.difficulty].bossShotSpeed[stage];
    const fan = (count: number, spread: number, speed: number, center = angle) => {
      const shots: Shot[] = [];
      for (let i = 0; i < count; i++) {
        const a = center + (i / Math.max(1, count - 1) - 0.5) * spread;
        shots.push(
          this.hostileShot(e, Math.cos(a), Math.sin(a), speed * shotSpeed, e.damage * 0.75),
        );
      }
      return shots;
    };
    const ring = (count: number, speed: number) =>
      fan(count, (TAU * (count - 1)) / count, speed, this.time * 0.25);
    const swordTide = (enragedCast = enraged) => fan(enragedCast ? 15 : 11, Math.PI * 1.2, 230);
    const kinds = ['roots', 'flame', 'frost', 'miasma', 'soul', 'rift', 'thunder'];
    const blast = (x: number, y: number, radius: number, life = 0.5, delay = 1.0) =>
      this.zone(
        x,
        y,
        radius,
        life,
        e.damage,
        STAGES[stage].color,
        `boss-${kinds[stage]}`,
        delay,
        true,
      );
    const ringZones = (count: number, radius: number, size: number, life = 0.5, stagger = 0) => {
      for (let i = 0; i < count; i++) {
        const a = (i / count) * TAU;
        blast(
          p.x + Math.cos(a) * radius,
          p.y + Math.sin(a) * radius,
          size,
          life,
          1.0 + (i % 2) * stagger,
        );
      }
    };
    const summons = (count: number) => {
      const pool =
        stage === FINAL_TRIAL_STAGE ? [24, 25] : enemyRoster(stage, STAGES[stage].minutes * 60);
      const spawned: Enemy[] = [];
      for (let i = 0; i < count && this.enemies.length < (this.isFinalTrial ? 210 : 240); i++) {
        const enemy = this.spawnEnemy(pool[Math.floor(this.random() * pool.length)], true, false, {
          x: e.x + Math.cos((i / count) * TAU) * 90,
          y: e.y + Math.sin((i / count) * TAU) * 90,
        });
        enemy.summonedBy = e.id;
        spawned.push(enemy);
      }
      return spawned;
    };
    if (followup) {
      // 连招由半血后的引力排定，施法间的回血不改变这一组剑招。
      swordTide(true);
      this.#zhuxianSword(e, true);
      this.announce('九天执劫仙尊 · 天罡剑潮 · 诛仙一剑');
      return;
    }
    if (stage === FINAL_TRIAL_STAGE && phase >= 6) {
      if (phase === 6) {
        const borrowed = Math.floor(this.random() * 6);
        const shots = this.shots.length,
          zones = this.zones.length,
          enemies = this.enemies.length;
        try {
          e.bossStage = borrowed;
          if (borrowed === 4) this.#castShadowShift(e, nx, ny);
          else if (borrowed === 5) this.#castCelestialSweep(e, p);
          else this.castBossMechanic(e, nx, ny);
        } finally {
          e.bossStage = FINAL_TRIAL_STAGE;
        }
        for (const shot of this.shots.slice(shots)) shot.color = SOVEREIGN_GOLD;
        for (const zone of this.zones.slice(zones)) zone.color = SOVEREIGN_GOLD;
        for (const child of this.enemies.slice(enemies))
          if (child.bossSummon) child.bossSummon.color = SOVEREIGN_GOLD;
        this.announce(
          `${STAGES[stage].boss} · 万劫归一 · ${bossSkills(borrowed, false)[borrowed >= 4 ? 4 : 3]}`,
        );
      } else if (phase === 7) {
        this.#sovereignJudgement(e);
        this.announce('九天执劫仙尊 · 天劫审判 · 雷落');
      } else if (phase === 8) {
        e.gravityUntil = this.time + 2;
        this.gravityRing(e);
        e.gravityFollowup = true;
        this.announce('九天执劫仙尊 · 归墟引力 · 逆着引力走出去');
      } else {
        this.#zhuxianSword(e);
        this.announce('九天执劫仙尊 · 诛仙一剑');
      }
      return;
    }
    this.announce(`${STAGES[stage].boss} · ${bossSkills(stage, this.isFinalTrial)[phase]}`);
    if (stage === 2 && phase === 4) {
      this.startBossCharge(e, nx, ny);
      e.chargeFollowup = true;
      return;
    }
    if (stage === 4 && phase === 4) {
      this.#castShadowShift(e, nx, ny);
      return;
    }
    if (stage === 5 && phase === 4) {
      this.#castCelestialSweep(e, p);
      return;
    }
    if (stage === 5 && phase === 5) {
      for (let i = 0; i < 3; i++) {
        const x = p.x + nx * (260 + i * 140),
          y = p.y + ny * (260 + i * 140);
        const gap = (this.random() - 0.5) * 440;
        for (const [from, to] of [
          [-320, gap - 65],
          [gap + 65, 320],
        ]) {
          this.zone(
            x - ny * from,
            y + nx * from,
            16,
            4,
            e.damage * 0.6,
            STAGES[5].color,
            'enemy-thunderpath',
            0.8,
            true,
          );
          Object.assign(this.zones.at(-1)!, {
            endX: x - ny * to,
            endY: y + nx * to,
            vx: -nx * 90,
            vy: -ny * 90,
          });
        }
      }
      this.announce('太虚劫灵 · 雷网横移 · 寻缺口穿过');
      return;
    }
    if (stage < 6 && phase === 3) {
      this.castBossMechanic(e, nx, ny);
      return;
    }
    switch (stage) {
      case 0:
        if (phase === 0) ringZones(6, 130, 42, 2, 0.3);
        else if (phase === 1) fan(7, 1.15, 170);
        else summons(3);
        break;
      case 1:
        if (phase === 0) {
          fan(9, 1.5, 200);
          fan(8, 1.5 * (7 / 8), 145);
        } else if (phase === 1)
          for (let i = -2; i <= 2; i++)
            blast(p.x - ny * i * 85, p.y + nx * i * 85, 50, 3, 1.0 + Math.abs(i) * 0.18);
        else {
          ring(20, 180);
          // 慢环错开半个弹距，落在快环两发之间，避免同轨重叠。
          fan(20, (TAU * 19) / 20, 130, this.time * 0.25 + TAU / 40);
        }
        break;
      case 2:
        if (phase === 0) {
          this.startBossCharge(e, nx, ny);
        } else if (phase === 1) {
          // 快慢三层冰牙，施法时锁定方向，玩家侧移后不再追踪。
          fan(3, 0.5, 240);
          fan(2, 0.22, 180);
          fan(2, 0.38, 130);
        } else ringZones(8, 145, 46, 2, 0.4);
        break;
      case 3: {
        const pools = () => {
          blast(p.x, p.y, 62, 5);
          for (const x of [-100, 100])
            for (const y of [-75, 75]) blast(p.x + x, p.y + y, 62, 5, 1.25);
        };
        const arrows = () => {
          const shots = fan(5, 0.75, this.tribulation ? 160 : 190);
          if (!this.tribulation)
            for (const shot of shots) {
              shot.miasmaArrow = true;
              shot.miasmaDamage = e.damage;
            }
        };
        const together = enraged && !this.tribulation;
        if (phase === 0) {
          pools();
          if (together) arrows();
        } else if (phase === 1) {
          arrows();
          if (together) pools();
        } else {
          const guards = summons(4);
          if (!this.tribulation) for (const guard of guards) guard.deathMiasma = e.damage;
        }
        break;
      }
      case 4:
        if (phase === 0) summons(6);
        else if (phase === 1) ring(20, 200);
        else {
          ringZones(6, 165, 52, 2);
          blast(p.x, p.y, 60, 0.5, 1.6);
        }
        break;
      case 5:
        if (phase === 0) {
          for (let i = -2; i <= 2; i++) {
            blast(p.x + i * 105, p.y, 48);
            if (i !== 0) blast(p.x, p.y + i * 105, 48, 0.5, 1.45);
          }
        } else if (phase === 1) ring(22, 175);
        else ringZones(5, 95, 70, 0.5, 0.4);
        break;
      case FINAL_TRIAL_STAGE:
        if (phase === 0) ring(enraged ? 32 : 24, 185);
        else if (phase === 1)
          for (let i = -2; i <= 2; i++)
            blast(p.x + i * 105, p.y + (i % 2) * 65, 88, 0.5, 1.0 + Math.abs(i) * 0.22);
        else if (phase === 2) {
          ringZones(8, 180, 60, 0.5, 0.45);
          blast(p.x, p.y, 80, 0.5, 1.8);
        } else if (phase === 3) {
          swordTide();
        } else if (phase === 4) {
          this.#heavenlySoldiers(e);
        } else {
          this.startBossCharge(e, nx, ny, 1);
          blast(e.x, e.y, 85);
        }
        break;
    }
  }
  #castShadowShift(e: Enemy, nx: number, ny: number) {
    for (const side of [-150, 0, 300]) {
      if (this.enemies.length >= (this.isFinalTrial ? 210 : 240)) break;
      const illusion = this.spawnEnemy(
        58,
        false,
        false,
        {
          x: e.x - ny * side,
          y: e.y + nx * side,
        },
        undefined,
        false,
      );
      illusion.illusionOf = e.id;
      illusion.radius = e.radius;
      illusion.hp = illusion.maxHp = Math.max(1, Math.round(e.maxHp * 0.03));
      illusion.damage = illusion.speed = 0;
      illusion.elite = false;
      illusion.cooldown = illusion.windup = 0.8;
      illusion.pendingSkill = 'soul';
    }
    this.#effect(e.x, e.y, 0.8, 55, '#baa2d0', 'pulse');
    e.x -= ny * 150;
    e.y += nx * 150;
  }
  #castCelestialSweep(e: Enemy, p: Point) {
    const center = { x: e.x, y: e.y };
    const start = Math.atan2(p.y - e.y, p.x - e.x) + ((this.random() < 0.5 ? 1 : -1) * Math.PI) / 2;
    const speed = ((this.random() < 0.5 ? 1 : -1) * Math.PI) / 3;
    for (let i = 0; i < 2; i++) {
      const angle = start + i * Math.PI;
      this.zone(center.x, center.y, 16, 3, e.damage, STAGES[5].color, 'boss-sweep', 1, true);
      Object.assign(this.zones.at(-1)!, {
        spinCenter: { ...center },
        spinAngle: angle,
        spinStart: angle,
        spinSpeed: speed,
        spinInner: 75,
        spinOuter: 900,
      });
      rotateZone(this.zones.at(-1)!);
    }
    this.announce('太虚劫灵 · 周天星轨 · 看箭头，随轨而行');
  }

  #zhuxianSword(e: Enemy, enraged = e.hp < e.maxHp / 2) {
    const d = distance(e, this.player) || 1;
    const direction =
      d > 1 ? { x: (this.player.x - e.x) / d, y: (this.player.y - e.y) / d } : { x: 1, y: 0 };
    const shot = this.hostileShot(
      e,
      direction.x,
      direction.y,
      0,
      e.damage * BOSS_MECHANICS.swordDamage,
    );
    const launchAt = enraged ? BOSS_MECHANICS.swordWarmupEnraged : BOSS_MECHANICS.swordWarmup;
    shot.bossMotion = { kind: 'sword', direction, launchAt };
    shot.life = launchAt + BOSS_MECHANICS.swordFlight;
    shot.radius = 9;
    shot.color = SOVEREIGN_GOLD;
    const { x, y, vx, vy } = bossShotPose(shot);
    Object.assign(shot, { x, y, vx, vy });
  }

  #heavenlySoldiers(e: Enemy) {
    const rules = BOSS_MECHANICS;
    const taken = new Set(
      this.enemies
        .filter((c) => !c.dead && c.summonedBy === e.id && c.bossSummon?.slot !== undefined)
        .map((c) => c.bossSummon!.slot!),
    );
    const base = Math.atan2(this.player.y - e.y, this.player.x - e.x);
    for (let slot = 0; slot < rules.soldierCount; slot++) {
      if (taken.has(slot) || this.enemies.length >= 210) continue;
      const a = base + (slot / rules.soldierCount) * TAU;
      const child = this.spawnEnemy(
        24,
        true,
        false,
        {
          x: this.player.x + Math.cos(a) * (rules.soldierRing + 120),
          y: this.player.y + Math.sin(a) * (rules.soldierRing + 120),
        },
        undefined,
        false,
      );
      child.summonedBy = e.id;
      child.bossSummon = { kind: 'wolf', age: 0, side: 1, round: 0, slot, color: SOVEREIGN_GOLD };
      child.hp = child.maxHp = e.maxHp * rules.soldierHp;
      child.damage = e.damage * rules.soldierDamage;
      child.speed = Math.max(child.speed, 210);
      child.radius = 26;
      child.cooldown = 99;
      this.#effect(child.x, child.y, 0.5, child.radius, SOVEREIGN_GOLD, 'pulse');
    }
  }
  get gravityBoss() {
    return this.isFinalTrial && this.state !== 'won' && this.state !== 'lost'
      ? this.enemies.find(
          (e) =>
            !e.dead && e.hp > 0 && e.boss && e.bossStage === 6 && (e.gravityUntil ?? 0) > this.time,
        )
      : undefined;
  }
  #sovereignJudgement(e: Enemy) {
    for (let i = 0; i < 3; i++)
      this.zone(
        this.player.x + this.input.x * 65 * i,
        this.player.y + this.input.y * 65 * i,
        60,
        0.5,
        e.damage * 1.2,
        '#d2b5ff',
        'boss-judgement',
        0.8 + i * 0.4,
        true,
      );
  }
  private gravityRing(e: Enemy) {
    for (let i = 0; i < 24; i++) {
      const angle = this.time * 0.25 + (i / 23 - 0.5) * ((TAU * 23) / 24);
      this.hostileShot(e, Math.cos(angle), Math.sin(angle), 170, e.damage * 0.75);
    }
  }
  private clearSovereignSkills() {
    for (const e of this.enemies) {
      delete e.judgements;
      delete e.gravityUntil;
      delete e.gravityFollowup;
    }
  }
  private updateSovereignSkills(dt: number) {
    if (!this.isFinalTrial) return;
    for (const e of this.enemies) {
      if (!e.boss || e.bossStage !== 6) continue;
      if (e.dead || e.hp <= 0) {
        delete e.judgements;
        delete e.gravityUntil;
        delete e.gravityFollowup;
        continue;
      }
      if (e.gravityUntil !== undefined) {
        const before = this.time - dt;
        const active = Math.min(dt, Math.max(0, e.gravityUntil - before));
        const d = distance(e, this.player);
        if (this.immobilized <= 0 && d > 0 && active > 0) {
          const pull = Math.min(d, 90 * active);
          this.player.x += ((e.x - this.player.x) / d) * pull;
          this.player.y += ((e.y - this.player.y) / d) * pull;
          this.player.moving = true;
        }
        // 由保存的战斗时刻推导跨过第1秒，续局不会重复或漏发第二环。
        if (before < e.gravityUntil - 1 && this.time >= e.gravityUntil - 1) this.gravityRing(e);
        if (this.time >= e.gravityUntil) delete e.gravityUntil;
      }
      if (e.judgements) {
        for (const at of e.judgements) if (this.time >= at) this.#sovereignJudgement(e);
        e.judgements = e.judgements.filter((at) => at > this.time);
        if (!e.judgements.length) delete e.judgements;
      }
    }
  }
  private castBossPursuit(e: Enemy, nx: number, ny: number) {
    if ((e.bossStage ?? this.stage) === 3) {
      const native = !this.tribulation;
      const speed = native ? BOSS_MECHANICS.nativePursuitMiasmaSpeed : 32;
      this.zone(
        e.x + nx * 165,
        e.y + ny * 165,
        native ? 70 : 58,
        native ? BOSS_MECHANICS.nativeMiasmaLife : 6,
        e.damage * 0.8,
        STAGES[3].color,
        'boss-miasma',
        1.2,
        true,
      );
      const z = this.zones.at(-1)!;
      Object.assign(z, { vx: nx * speed, vy: ny * speed });
      if (native) z.settle = true;
    } else {
      this.#effect(e.x, e.y, 0.7, e.radius, STAGES[4].color, 'pulse');
      e.x = this.player.x - nx * 260;
      e.y = this.player.y - ny * 260;
      const guards = this.enemies.filter(
        (c) => !c.dead && c.summonedBy === e.id && !c.bossSummon && c.illusionOf === undefined,
      );
      guards.forEach((guard, i) => {
        this.#effect(guard.x, guard.y, 0.5, guard.radius, STAGES[4].color, 'pulse');
        const a = (i / guards.length) * TAU;
        guard.x = e.x + Math.cos(a) * 90;
        guard.y = e.y + Math.sin(a) * 90;
        this.#effect(guard.x, guard.y, 0.5, guard.radius, STAGES[4].color, 'pulse');
      });
    }
  }
  private castBossMechanic(e: Enemy, nx: number, ny: number) {
    const stage = e.bossStage ?? this.stage,
      rules = BOSS_MECHANICS;
    if (stage === 0 || stage === 2) {
      const kind = stage === 0 ? 'heart' : 'wolf';
      const limit = stage === 0 ? rules.heartLimit : rules.wolfLimit;
      const alive = countMatching(
        this.enemies,
        (c) =>
          !c.dead &&
          c.bossSummon?.kind === kind &&
          c.summonedBy === e.id &&
          // 仙尊天兵复用 wolf 状态机，但不是双狼合猎召唤物，不占狼的数量上限。
          (kind !== 'wolf' || c.bossSummon.slot === undefined),
      );
      for (let i = alive; i < limit && this.enemies.length < (this.isFinalTrial ? 210 : 240); i++) {
        const side = i % 2 ? -1 : 1;
        const angle =
          stage === 0 ? (i / limit) * TAU + Math.atan2(ny, nx) : Math.atan2(ny, nx) + side * 1.15;
        const center = stage === 0 ? this.player : e;
        const child = this.spawnEnemy(
          stage === 0 ? 10 : 41,
          stage === 0 || stage === 2,
          false,
          {
            x: center.x + Math.cos(angle) * 145,
            y: center.y + Math.sin(angle) * 145,
          },
          undefined,
          false,
        );
        child.summonedBy = e.id;
        child.bossSummon = { kind, age: 0, side, ...(kind === 'wolf' ? { round: 0 } : {}) };
        if (stage === 2) child.hp = child.maxHp = Math.max(child.maxHp, e.maxHp * 0.08);
        child.radius = stage === 0 ? 20 : 23;
        child.damage = stage === 0 ? 0 : Math.max(child.damage, e.damage * 0.65);
        child.speed = stage === 0 ? 0 : Math.max(child.speed, 210);
        child.dx = nx;
        child.dy = ny;
        child.cooldown = 99;
        if (stage === 0) {
          this.zone(
            child.x,
            child.y,
            58,
            rules.heartLife - rules.heartGrow,
            e.damage * 0.55,
            STAGES[0].color,
            'boss-roots',
            rules.heartGrow,
            true,
          );
          this.zones.at(-1)!.sourceId = child.id;
        }
      }
    } else if (stage === 1) {
      const count = Math.min(
        9,
        18 - countMatching(this.shots, (b) => b.bossMotion?.kind === 'return'),
      );
      for (let i = 0; i < count; i++) {
        const a = Math.atan2(ny, nx) + (i / Math.max(1, count - 1) - 0.5) * 1.2;
        const speed = !this.tribulation ? rules.nativeReturnSpeed : rules.returnSpeed;
        const shot = this.hostileShot(e, Math.cos(a), Math.sin(a), speed, e.damage * 0.6);
        shot.bossMotion = { kind: 'return', velocity: { x: shot.vx, y: shot.vy } };
        shot.life = rules.returnWarmup + 2 * bossReturnOut(shot) + rules.returnRest;
        shot.radius = 10;
      }
    } else if (stage === 3) {
      // 原生与终关一致；天劫事件保持原参数。
      const native = !this.tribulation;
      const speed = native ? rules.nativeMiasmaSpeed : 24;
      for (const side of [-105, 0, 105]) {
        this.zone(
          this.player.x + nx * (side ? 60 : 0) - ny * side,
          this.player.y + ny * (side ? 60 : 0) + nx * side,
          native ? 75 : 62,
          native ? rules.nativeMiasmaLife : 6,
          e.damage,
          STAGES[3].color,
          'boss-miasma',
          1.2 + (side ? 0.25 : 0),
          true,
        );
        const z = this.zones.at(-1)!;
        z.vx = -ny * Math.sign(side || 1) * speed;
        z.vy = nx * Math.sign(side || 1) * speed;
        if (native) z.settle = true;
      }
    } else if (stage === 4) {
      const count = Math.min(
        5,
        10 - countMatching(this.shots, (b) => b.bossMotion?.kind === 'memory'),
      );
      if (count <= 0) return;
      const trail = this.playerTrail.map((p) => ({ x: p.x, y: p.y }));
      // 足迹不足 2 点时，以冥主到修士连线上的点代替。
      const source =
        trail.length >= 2
          ? trail
          : [
              { x: e.x, y: e.y },
              { x: this.player.x, y: this.player.y },
            ];
      for (let i = 0; i < count; i++) {
        // 从最旧足迹起，均匀取 5 个点（不含最新一点）。
        const t = (i / 5) * (source.length - 1);
        const a = source[Math.floor(t)],
          z = source[Math.min(source.length - 1, Math.floor(t) + 1)];
        const f = t - Math.floor(t);
        const spawn = { x: a.x + (z.x - a.x) * f, y: a.y + (z.y - a.y) * f };
        const shot = this.hostileShot(e, nx, ny, rules.memorySpeed, e.damage * 0.6);
        shot.x = spawn.x;
        shot.y = spawn.y;
        shot.origin = { ...spawn };
        shot.bossMotion = {
          kind: 'memory',
          path: [{ ...spawn }, { ...spawn }],
          warmup: rules.memoryWarmup + i * rules.memoryStagger,
        };
        shot.life = shot.bossMotion.warmup + 10;
        shot.radius = 10;
      }
    } else if (stage === 5) {
      const count = 5;
      if (countMatching(this.shots, (b) => b.bossMotion?.kind === 'star') >= 10) return;
      for (let i = 0; i < count; i++) {
        const shot = this.hostileShot(e, 1, 0, 220, e.damage * 0.85);
        shot.bossMotion = {
          kind: 'star',
          center: { x: e.x, y: e.y },
          angle: (i / count) * TAU,
          launchAt: 1.3 + i * 0.35,
        };
        shot.life = shot.bossMotion.launchAt + 1.8;
        shot.radius = 12;
        const { x, y, vx, vy } = bossShotPose(shot);
        Object.assign(shot, { x, y, vx, vy });
      }
    }
  }
  private updateBossSummon(e: Enemy, dt: number) {
    const state = e.bossSummon!;
    const chargeSpan = BOSS_MECHANICS.wolfWindup + BOSS_MECHANICS.wolfDash;
    const before = state.round ?? state.age % (BOSS_MECHANICS.wolfFlank + chargeSpan);
    state.age += dt;
    e.flash = Math.max(0, e.flash - dt);
    const owner = this.enemies.find((b) => b.id === e.summonedBy && !b.dead);
    if (
      !owner ||
      (state.kind === 'heart'
        ? state.age > BOSS_MECHANICS.heartLife
        : state.slot === undefined && state.age > BOSS_MECHANICS.wolfLife)
    ) {
      e.dead = true;
      return;
    }
    if (state.kind === 'heart') {
      this.#anchorHeart(e);
      return;
    }
    state.round = before + dt;
    if (state.round < BOSS_MECHANICS.wolfFlank) {
      const angle = Math.atan2(this.player.y - owner.y, this.player.x - owner.x);
      const [tx, ty] =
        state.slot !== undefined
          ? [
              this.player.x +
                Math.cos(angle + (state.slot / BOSS_MECHANICS.soldierCount) * TAU) *
                  BOSS_MECHANICS.soldierRing,
              this.player.y +
                Math.sin(angle + (state.slot / BOSS_MECHANICS.soldierCount) * TAU) *
                  BOSS_MECHANICS.soldierRing,
            ]
          : [
              this.player.x - Math.sin(angle) * state.side * 145,
              this.player.y + Math.cos(angle) * state.side * 145,
            ];
      const d = Math.hypot(tx - e.x, ty - e.y) || 1,
        travel = Math.min(d, e.speed * dt);
      e.x += ((tx - e.x) / d) * travel;
      e.y += ((ty - e.y) / d) * travel;
    } else {
      const previous = chargeSpan - Math.max(0, before - BOSS_MECHANICS.wolfFlank);
      e.charge = Math.max(0, chargeSpan - (state.round - BOSS_MECHANICS.wolfFlank));
      if (e.charge < 1e-9) e.charge = 0;
      // 双狼蓄力期间每帧追瞄；天兵只在进入蓄力的第一帧瞄准一次，之后方向固定。
      if (
        state.slot !== undefined
          ? before <= BOSS_MECHANICS.wolfFlank
          : previous > BOSS_MECHANICS.wolfDash
      ) {
        const d = distance(e, this.player) || 1;
        e.dx = (this.player.x - e.x) / d;
        e.dy = (this.player.y - e.y) / d;
      }
      const travel =
        (Math.min(BOSS_MECHANICS.wolfDash, previous) -
          Math.min(BOSS_MECHANICS.wolfDash, e.charge)) *
        380;
      e.x += e.dx * travel;
      e.y += e.dy * travel;
      if (e.charge <= BOSS_MECHANICS.wolfDash && distance(e, this.player) < e.radius + 13)
        this.hurtPlayer(e.damage, false, false, contactDamageSource(e, this));
      if (e.charge === 0) state.round = 0;
    }
  }
  #anchorHeart(e: Enemy) {
    // 木心扎根于藤圈中心，不受击退与牵引影响。
    const root = this.zones.find((z) => z.sourceId === e.id);
    if (!root) return;
    e.x = root.x;
    e.y = root.y;
  }
  #anchorHearts() {
    for (const e of this.enemies)
      if (!e.dead && e.bossSummon?.kind === 'heart') this.#anchorHeart(e);
  }
  #nearest(at: Point, excluded = new Set<number>(), range = 950) {
    let result: Enemy | undefined,
      nearest = range * range;
    for (const e of this.enemies) {
      const d = distanceSquared(e, at);
      if (!e.dead && !excluded.has(e.id) && d < nearest) {
        nearest = d;
        result = e;
      }
    }
    return result;
  }
  get windThunderActive() {
    return (
      ownsCurio(this.save, 'wind-wings') &&
      windThunderCombo(
        this.save,
        this.weapons.map((w) => w.id),
      )
    );
  }
  /** 人物脚下减速标签所需：妖物迟滞、冰封反噬是否生效，以及合计减速百分比（取整） */
  get slowStatus() {
    const enemy = this.slowed > 0;
    const altar = (this.altar?.slowUntil ?? 0) > this.time;
    const factor = (enemy ? 1 - 0.25 * this.medicine.drawback : 1) * (altar ? 0.75 : 1);
    return { enemy, altar, percent: Math.round((1 - factor) * 100) };
  }
  get buddhaShieldReady() {
    return !!this.#activeCombo('beads') && this.#buddhaCooldown <= 0;
  }
  #blockComboDamage(damage: number) {
    if (damage <= 0 || !this.buddhaShieldReady) return false;
    this.#buddhaCooldown = 12;
    this.player.invincible = 0.8;
    this.#effect(this.player.x, this.player.y, 0.35, 42, '#ead79c', 'pulse');
    this.#effect(this.player.x, this.player.y - 22, 0.65, 0, '#ead79c', 'text', '佛光');
    return true;
  }
  #activeCombo(id: string) {
    return this.weapons.some((w) => w.id === id) ? curioCombo(this.save, id) : undefined;
  }
  #comboDamage(id: string) {
    return (id === 'sword' || id === 'talisman') && this.#activeCombo(id)
      ? id === 'sword'
        ? 1.2
        : 1.15
      : 1;
  }
  weaponHitDamage(w: Weapon, includeCombo = true) {
    const t = treasure(w.id);
    return (
      t.damage *
      weaponDamageMultiplier(w.id, w.level) *
      this.stats.damage *
      (1 + forgeDamageBonus(this.save.forge[w.id] || 0)) *
      (w.evolved ? EVOLVED_DAMAGE : 1) *
      (w.id === 'skull' ? 1 + this.passivePower('bone') * 0.08 : 1) *
      (1 + weaponRootBonus(this.spiritRoot, this.rootElements, t)) *
      (includeCombo ? this.#comboDamage(w.id) : 1)
    );
  }
  private awaken(w: Weapon) {
    const t = treasure(w.id),
      p = this.player;
    // 觉醒特效不受特效数量上限约束，后期满屏特效时也必须显示。
    this.effects.push({
      x: p.x,
      y: p.y,
      life: 1.6,
      maxLife: 1.6,
      radius: AWAKENING_BURST.radius,
      color: t.color,
      kind: 'awaken',
      element: t.element,
    });
    this.onEvent('evolve');
    // 觉醒一击随冲击环扩散结算，伤害按觉醒时的数值锁定。
    this.awakenWaves.push({
      weapon: w.id,
      start: this.time,
      damage: this.weaponHitDamage(w, false) * AWAKENING_BURST.hits,
      hit: [],
    });
  }
  private updateAwakenWaves() {
    if (!this.awakenWaves.length) return;
    for (const wave of this.awakenWaves) {
      const t = this.time - wave.start;
      const r = AWAKENING_BURST.radius * Math.min(1, t / AWAKENING_BURST.waveSeconds);
      for (const e of this.enemies) {
        if (e.dead || wave.hit.includes(e.id)) continue;
        if (distance(e, this.player) > r + e.radius) continue;
        wave.hit.push(e.id);
        const bossCap =
          (e.maxHp * AWAKENING_BURST.bossShare) /
          (this.eliteDamage * this.#comboDamage(wave.weapon));
        this.hitEnemy(e, e.boss ? Math.min(wave.damage, bossCap) : wave.damage, false, wave.weapon);
      }
    }
    this.awakenWaves = this.awakenWaves.filter(
      (wave) => this.time - wave.start < AWAKENING_BURST.waveSeconds,
    );
  }
  private cast(w: Weapon) {
    const t = treasure(w.id),
      p = this.player,
      s = this.stats,
      target = this.#nearest(p);
    const count = 1 + Math.floor(w.level / 2) + (w.evolved ? 3 : 0);
    // 弹丸保存基础伤害，命中时判断组合，售出奇物立即影响在途攻击。
    const dmg = this.weaponHitDamage(w, false);
    const a = target ? Math.atan2(target.y - p.y, target.x - p.x) : this.time;
    const radius = (95 + w.level * 7) * s.area;
    const volley: BossAttack['volley'] | undefined =
      w.evolved && !this.tribulation && BOSS_FOLLOWUP[w.id] !== undefined
        ? { weapon: w.id, hitBosses: [] }
        : undefined;
    const attack = (): BossAttack | undefined => (volley ? { volley, multipliers: {} } : undefined);
    const launch = (angle: number, from: Point = p, options: Partial<Shot> = {}) => {
      const crit = this.random() < s.crit;
      this.shots.push({
        x: from.x,
        y: from.y,
        vx: Math.cos(angle) * 360,
        vy: Math.sin(angle) * 360,
        life: 2.2 * s.duration,
        radius: 9 * s.area,
        damage: dmg * (crit ? s.criticalDamage : 1),
        color: t.color,
        kind: w.id,
        pierce: 1,
        hit: new Set(),
        origin: { x: from.x, y: from.y },
        age: 0,
        bounce: 0,
        crit,
        ...(volley ? { bossAttack: attack() } : {}),
        ...options,
      });
    };
    if (w.id === 'umbrella') {
      let blocked = 0;
      for (const b of this.shots) {
        // 弹幕可消解；带 bossMotion 的妖王特殊轨迹招式（回焰、魂影、星位）不可消解。
        if (b.kind === 'hostile' && !b.bossMotion && b.life > 0 && distance(b, p) < radius * 1.6) {
          b.life = 0;
          blocked++;
        }
      }
      this.areaDamage(p, radius * 1.6, dmg, 'pulse', w.id);
      this.#effect(p.x, p.y, 0.7, radius * 1.6, t.color, 'umbrella');
      for (let i = 0; i < Math.min(blocked, 8); i++)
        launch(a + (i - (Math.min(blocked, 8) - 1) / 2) * 0.2, p, { pierce: 3 });
      return;
    }
    if (w.id === 'cauldron') {
      this.zone(p.x, p.y, radius * (w.evolved ? 1.5 : 1.15), 3 * s.duration, dmg, t.color, w.id);
      return;
    }
    if (w.id === 'orbit') {
      for (let i = 0; i < count + 1; i++) {
        const angle = this.time * 1.5 + (i / (count + 1)) * TAU;
        this.areaDamage(
          { x: p.x + Math.cos(angle) * radius, y: p.y + Math.sin(angle) * radius },
          32 * s.area,
          dmg,
          'orbit',
          'orbit',
          attack(),
        );
      }
      return;
    }
    if (w.id === 'pulse' || w.id === 'ice') {
      this.#effect(p.x, p.y, 0.75, radius * 1.5, t.color, w.id === 'pulse' ? 'bell' : w.id);
      this.areaDamage(p, radius * 1.5, dmg, w.id);
      return;
    }
    if (!target) return;
    if (w.id === 'qin') {
      for (let i = 0; i < count + 2; i++)
        launch(a + (i - (count + 1) / 2) * 0.23, p, {
          vx: Math.cos(a + (i - (count + 1) / 2) * 0.23) * 230,
          vy: Math.sin(a + (i - (count + 1) / 2) * 0.23) * 230,
          radius: 17 * s.area,
          pierce: 3 + w.level,
        });
      return;
    }
    if (w.id === 'brush') {
      const combo = !!this.#activeCombo('brush');
      for (let i = 1; i <= 3 + (w.evolved ? 2 : 0) + Number(combo); i++)
        this.zone(
          p.x + Math.cos(a) * i * 85,
          p.y + Math.sin(a) * i * 85,
          68 * s.area,
          0.3,
          dmg,
          combo ? '#bfe6cf' : t.color,
          w.id,
          i * 0.18,
        );
      return;
    }
    if (w.id === 'pagoda') {
      this.zone(
        p.x + Math.cos(a) * 65,
        p.y + Math.sin(a) * 65,
        (210 + w.level * 15) * s.area,
        4.5 * s.duration,
        dmg,
        t.color,
        w.id,
      );
      return;
    }
    if (w.id === 'banner') {
      for (let i = 0; i < 3 + (w.evolved ? 2 : 0); i++) {
        const angle = a + (i * TAU) / (w.evolved ? 5 : 3);
        this.zone(
          p.x + Math.cos(angle) * radius,
          p.y + Math.sin(angle) * radius,
          75 * s.area,
          2.5 * s.duration,
          dmg,
          t.color,
          w.id,
          i * 0.18,
        );
      }
      return;
    }
    if (w.id === 'flute' || w.id === 'nail') {
      for (let i = 0; i < count + (w.id === 'nail' ? 1 : 0); i++) {
        const angle = a + (i - (count - 1) / 2) * 0.2;
        const speed = w.id === 'nail' ? 530 : 260;
        launch(angle, p, {
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed,
          life: (w.id === 'nail' ? 1.3 : 3.5) * s.duration,
          radius: (w.id === 'nail' ? 5 : 12) * s.area,
        });
      }
      return;
    }
    if (w.id === 'beads' || w.id === 'skull') {
      for (let i = 0; i < count + 1; i++) {
        const angle = this.time + (i * TAU) / (count + 1);
        const from = { x: p.x + Math.cos(angle) * 65, y: p.y + Math.sin(angle) * 65 };
        const aim = Math.atan2(target.y - from.y, target.x - from.x);
        launch(aim, from, {
          vx: Math.cos(aim) * 210,
          vy: Math.sin(aim) * 210,
          bounce: w.id === 'beads' ? 2 + w.level : 0,
          pierce: w.id === 'skull' ? 3 : 1,
          radius: (w.id === 'skull' ? 15 : 8) * s.area,
          life: 4 * s.duration,
        });
      }
      return;
    }
    if (w.id === 'compass') {
      const rays = w.evolved ? 8 : 4;
      for (let i = 0; i < rays; i++) {
        const angle = a + (i * TAU) / rays;
        this.beam(
          p,
          { x: p.x + Math.cos(angle) * 420 * s.area, y: p.y + Math.sin(angle) * 420 * s.area },
          18 * s.area,
          dmg,
          t.color,
          w.id,
          false,
          attack(),
        );
      }
      return;
    }
    if (w.id === 'spear') {
      launch(a, p, {
        vx: Math.cos(a) * 720,
        vy: Math.sin(a) * 720,
        pierce: 8 + w.level,
        radius: 12 * s.area,
      });
      return;
    }
    if (w.id === 'scythe') {
      const crit = this.random() < s.crit;
      const reach = radius * 1.8;
      this.#effect(
        p.x,
        p.y,
        0.55,
        reach,
        t.color,
        'cleave',
        undefined,
        p.x + Math.cos(a),
        p.y + Math.sin(a),
      );
      for (const e of this.enemies) {
        const d = distance(e, p);
        const dot = ((e.x - p.x) * Math.cos(a) + (e.y - p.y) * Math.sin(a)) / (d || 1);
        if (d < reach + e.radius && (w.evolved || dot > -0.15))
          this.hitEnemy(
            e,
            dmg * (crit ? s.criticalDamage : 1) * (e.hp / e.maxHp < 0.3 ? 2 : 1),
            crit,
            w.id,
          );
      }
      return;
    }
    if (w.id === 'coffin') {
      const r = (w.evolved ? 115 : 85) * s.area;
      this.zone(target.x, target.y, r, 0.3, dmg, t.color, w.id, 0.85);
      this.zone(target.x, target.y, r, 3 * s.duration, dmg * 0.15, t.color, 'grave', 1.1);
      return;
    }
    if (w.id === 'whip') {
      this.beam(
        p,
        { x: p.x + Math.cos(a) * 330 * s.area, y: p.y + Math.sin(a) * 330 * s.area },
        (w.evolved ? 42 : 27) * s.area,
        dmg,
        t.color,
        w.id,
        true,
      );
      return;
    }
    if (w.id === 'bloodpool') {
      this.zone(
        target.x,
        target.y,
        (w.evolved ? 140 : 100) * s.area,
        3.5 * s.duration,
        dmg,
        t.color,
        w.id,
      );
      return;
    }
    if (w.id === 'nest' || w.id === 'sand') {
      for (let i = 0; i < count + 2; i++) {
        const angle = i * 2.4 + this.time;
        const spread = i === 0 ? 0 : 45 + i * 16;
        this.zone(
          target.x + Math.cos(angle) * spread,
          target.y + Math.sin(angle) * spread,
          (w.id === 'nest' ? 58 : 68) * s.area,
          0.3,
          dmg,
          t.color,
          w.id,
          (w.id === 'nest' ? 0.7 : 0.3) + i * 0.14,
        );
      }
      return;
    }
    if (w.id === 'shard') {
      for (let i = 0; i < count; i++) launch(a + (i - (count - 1) / 2) * 0.14, p, { bounce: -1 });
      return;
    }
    if (w.id === 'axe') {
      this.zone(
        p.x + Math.cos(a) * 110,
        p.y + Math.sin(a) * 110,
        radius * (w.evolved ? 1.8 : 1.35),
        0.3,
        dmg,
        t.color,
        w.id,
        0.35,
      );
      return;
    }
    if (['poison', 'vortex', 'meteor'].includes(w.id)) {
      this.zone(
        target.x,
        target.y,
        (w.id === 'meteor' ? 75 : 90) *
          s.area *
          (w.evolved ? 1.45 : 1) *
          (w.id === 'vortex' && this.#activeCombo('vortex') ? 1.25 : 1),
        (w.id === 'meteor' ? 0.25 : 3.5) * s.duration,
        dmg,
        t.color,
        w.id,
        w.id === 'meteor' ? 0.55 : 0.1,
      );
      return;
    }
    if (w.id === 'lightning') {
      const selected = [...this.enemies]
        .filter((e) => !e.dead && distance(e, p) < 650)
        .sort((a, b) => distance(a, p) - distance(b, p))
        .slice(0, count);
      for (const e of selected) {
        this.#effect(e.x, e.y, 0.45, 60, t.color, 'lightning');
        this.areaDamage(e, 65 * s.area, dmg, 'lightning', 'lightning', attack());
      }
      this.onEvent('lightning');
      return;
    }
    if (w.id === 'chain') {
      let current = target,
        from: Point = p;
      const hit = new Set<number>();
      for (let i = 0; i < count + 2; i++) {
        hit.add(current.id);
        this.#effect(from.x, from.y, 0.4, 5, t.color, 'chain', undefined, current.x, current.y);
        this.hitEnemy(current, dmg, false, w.id);
        current.slow = 2;
        from = current;
        const next = this.#nearest(current, hit, 190 * s.area);
        if (!next) break;
        current = next;
      }
      return;
    }
    const number = w.id === 'talisman' ? count + 3 : w.id === 'fan' ? count + 2 : count;
    for (let i = 0; i < number; i++) {
      const angle =
        w.id === 'talisman'
          ? (i / number) * TAU + this.time
          : a + (i - (number - 1) / 2) * (w.id === 'fan' ? 0.24 : 0.11);
      const speed = w.id === 'arrow' ? 630 : w.id === 'blade' ? 280 : 380;
      const crit = this.random() < s.crit + (w.id === 'arrow' ? 0.18 : 0);
      this.shots.push({
        x: p.x,
        y: p.y - 8,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        life: 2.2 * s.duration,
        radius: (w.id === 'dragon' ? 18 : 9) * s.area,
        damage: dmg * (crit ? s.criticalDamage : 1),
        color: t.color,
        kind: w.id,
        pierce: ['sword', 'fan', 'blade', 'dragon'].includes(w.id)
          ? 2 + w.level
          : w.id === 'talisman'
            ? 2 + (this.#activeCombo('talisman') ? 1 : 0)
            : 1,
        hit: new Set(),
        origin: { x: p.x, y: p.y },
        age: 0,
        bounce: w.id === 'pearl' ? count + 2 : 0,
        crit,
        ...(volley ? { bossAttack: attack() } : {}),
      });
    }
    this.onEvent('cast');
  }
  hostileShotDamage(shot: Shot) {
    return shot.damage * (shot.bossStage === 3 ? this.medicine.poison : 1);
  }
  private updateShots(dt: number) {
    for (const b of this.shots) {
      b.life -= dt;
      b.age += dt;
      if (['flute', 'nail', 'skull'].includes(b.kind)) {
        const target = this.#nearest(b, b.hit, 600);
        if (target) {
          const d = distance(b, target) || 1;
          const speed = Math.hypot(b.vx, b.vy);
          const turn = Math.min(1, dt * (b.kind === 'nail' ? 7 : 3));
          const x = b.vx * (1 - turn) + ((target.x - b.x) / d) * speed * turn;
          const y = b.vy * (1 - turn) + ((target.y - b.y) / d) * speed * turn;
          const norm = Math.hypot(x, y) || 1;
          b.vx = (x / norm) * speed;
          b.vy = (y / norm) * speed;
        }
      }
      if (b.kind === 'qin') b.radius += dt * 8;
      if (b.kind === 'blade' && b.age > 0.7) {
        const d = distance(b, this.player) || 1;
        b.vx = ((this.player.x - b.x) / d) * 330;
        b.vy = ((this.player.y - b.y) / d) * 330;
        if (d < 15) b.life = 0;
      }
      if (b.kind === 'dragon') {
        const angle = Math.sin(b.age * 9) * dt * 2;
        const vx = b.vx;
        b.vx = vx * Math.cos(angle) - b.vy * Math.sin(angle);
        b.vy = vx * Math.sin(angle) + b.vy * Math.cos(angle);
      }
      if (!b.bossMotion && b.kind === 'hostile' && b.bossStage === 4) {
        // 幽魂先盘旋再沿切线飞出，不持续追踪角色。
        const turn = Math.max(0, Math.min(dt, 1.2 - (b.age - dt))) * 0.55;
        const vx = b.vx;
        b.vx = vx * Math.cos(turn) - b.vy * Math.sin(turn);
        b.vy = vx * Math.sin(turn) + b.vy * Math.cos(turn);
      }
      const memory = b.bossMotion;
      if (memory?.kind === 'memory' && !memory.locked && b.age >= memory.warmup) {
        const from = memory.path[0];
        const d = distance(from, this.player) || 1;
        const ux = (this.player.x - from.x) / d,
          uy = (this.player.y - from.y) / d;
        memory.path = [
          from,
          { x: this.player.x, y: this.player.y },
          {
            x: this.player.x + ux * BOSS_MECHANICS.memoryOvershoot,
            y: this.player.y + uy * BOSS_MECHANICS.memoryOvershoot,
          },
        ];
        memory.locked = true;
        b.life = b.age + (d + BOSS_MECHANICS.memoryOvershoot) / BOSS_MECHANICS.memorySpeed;
      }
      if (b.bossMotion) {
        const { x, y, vx, vy } = bossShotPose(b);
        Object.assign(b, { x, y, vx, vy });
      } else {
        b.x += b.vx * dt;
        b.y += b.vy * dt;
      }
      if (b.life <= 0) continue;
      if (b.kind === 'hostile') {
        if (b.bossMotion && !bossShotPose(b).active) continue;
        const sword = b.bossMotion?.kind === 'sword';
        const hit = sword
          ? segmentDistance(this.player, bossShotPose(b, Math.max(0, b.age - dt)), b) <
            b.radius + 12
          : distance(b, this.player) < b.radius + 12;
        if (hit) {
          const effect =
            b.bossStage === FINAL_TRIAL_STAGE ? Math.floor(this.random() * 6) : b.bossStage;
          if (!this.buddhaShieldReady) {
            if (effect === 0) this.enemyEntangle();
            if (b.enemySkill === 'frostbolt' || effect === 2) this.enemySlow();
            if (b.enemySkill === 'soul' || effect === 4) this.enemySeal();
            if (effect === 5 && (b.bossStage === FINAL_TRIAL_STAGE || !this.tribulation))
              this.enemyBind();
          }
          this.hurtPlayer(
            this.hostileShotDamage(b),
            effect === 1 || (!this.isFinalTrial && this.stage === 1 && b.enemySkill === 'firebolt'),
            b.bossStage === 3 || (b.bossStage === FINAL_TRIAL_STAGE && effect === 3),
            shotDamageSource(b, this),
          );
          b.life = 0;
        } else if (b.miasmaArrow && !this.tribulation && distance(b, b.origin) >= 500) {
          this.zone(b.x, b.y, 47, 5, b.miasmaDamage!, STAGES[3].color, 'boss-miasma', 0.3, true);
          b.life = 0;
        }
        continue;
      }
      if (b.life <= 0) continue;
      if (b.kind === 'talisman') {
        b.pierce = 2 + (this.#activeCombo('talisman') ? 1 : 0) - b.hit.size;
        if (b.pierce <= 0) {
          b.life = 0;
          continue;
        }
      }
      for (const e of this.enemies) {
        if (e.dead || b.hit.has(e.id) || distanceSquared(b, e) > (b.radius + e.radius) ** 2)
          continue;
        b.hit.add(e.id);
        this.hitEnemy(e, b.damage, b.crit, b.kind, b.bossAttack);
        if (b.kind === 'talisman' && this.#activeCombo('talisman') && this.effects.length < 100)
          this.#effect(e.x, e.y, 0.32, 5, '#b9ead4', 'combo-soul');
        if (b.kind === 'sword' && this.#activeCombo('sword'))
          this.#effect(e.x, e.y, 0.45, 60, treasure('sword').color, 'lightning');
        b.pierce--;
        if (b.kind === 'shard' && b.bounce === -1) {
          b.bounce = 0;
          for (const offset of [-0.65, 0.65]) {
            const angle = Math.atan2(b.vy, b.vx) + offset;
            this.shots.push({
              ...b,
              vx: Math.cos(angle) * 380,
              vy: Math.sin(angle) * 380,
              life: 1.4 * this.stats.duration,
              pierce: 3,
              hit: new Set(b.hit),
              damage: b.damage * 0.6,
              radius: b.radius * 0.75,
              origin: { x: b.x, y: b.y },
              ...(b.bossAttack
                ? { bossAttack: { volley: b.bossAttack.volley, multipliers: {} } }
                : {}),
            });
          }
        }
        if (b.kind === 'fire') {
          const radius = 62 * this.stats.area;
          this.areaDamage(b, radius, b.damage * 0.65, 'fire', 'fire', b.bossAttack);
          this.#effect(b.x, b.y, 0.45, radius, b.color, 'impact');
        }
        if (
          b.kind === 'dragon' &&
          !this.tribulation &&
          (e.boss || (e.frozenUntil ?? 0) <= this.time)
        ) {
          const d = distance(e, this.player) || 1;
          e.x += ((e.x - this.player.x) / d) * 25;
          e.y += ((e.y - this.player.y) / d) * 25;
        }
        if (b.bounce > 0) {
          const next = this.#nearest(b, b.hit, 300);
          if (next) {
            const d = distance(next, b) || 1;
            b.vx = ((next.x - b.x) / d) * 450;
            b.vy = ((next.y - b.y) / d) * 450;
            b.bounce--;
            b.pierce = 1;
            break;
          }
        }
        if (b.pierce <= 0) {
          b.life = 0;
          break;
        }
      }
    }
    this.shots = this.shots.filter((b) => b.life > 0);
  }
  private updateZones(dt: number) {
    const settleZones: { x: number; y: number; radius: number; damage: number; color: string }[] =
      [];
    for (const z of this.zones) {
      if (z.sourceId !== undefined && !this.enemies.some((e) => e.id === z.sourceId && !e.dead)) {
        z.life = 0;
        continue;
      }
      if (z.kind === 'brush') {
        const combo = !!this.#activeCombo('brush');
        if (!combo && (z.castDelay ?? 0) > (z.castEvolved ? 5 : 3) * 0.18) {
          z.life = 0;
          continue;
        }
        z.color = combo ? '#bfe6cf' : treasure('brush').color;
      }
      if (z.delay > 0) {
        z.delay -= dt;
        continue;
      }
      if (z.vx !== undefined) {
        z.x += z.vx * dt;
        z.y += z.vy! * dt;
        if (z.endX !== undefined) {
          z.endX += z.vx * dt;
          z.endY! += z.vy! * dt;
        }
      }
      rotateZone(z, dt);
      z.life -= dt;
      z.tick -= dt;
      if (z.settle && z.life <= 0) {
        settleZones.push({
          x: z.x,
          y: z.y,
          radius: z.radius,
          damage: z.damage,
          color: z.color,
        });
        continue;
      }
      if (z.kind === 'boss-sweep') {
        z.hitCooldown = Math.max(0, (z.hitCooldown ?? 0) - dt);
        // 线段圆帽与角色碰撞余量不得侵入贴身安全区。
        if (
          z.life > 0 &&
          z.hitCooldown <= 0 &&
          Math.hypot(this.player.x - z.spinCenter!.x, this.player.y - z.spinCenter!.y) >=
            z.spinInner! &&
          hazardDistance(z, this.player) < z.radius + 8
        ) {
          this.hurtPlayer(z.damage, false, false, zoneDamageSource(z, this));
          z.hitCooldown = 0.6;
        }
        continue;
      }
      if (
        z.hostile &&
        z.life > 0 &&
        (slowingHazard(z) || bindingHazard(z) || entanglingHazard(z)) &&
        this.player.invincible <= 0 &&
        !(z.damage > 0 && this.buddhaShieldReady) &&
        hazardDistance(z, this.player) < z.radius + 8
      )
        bindingHazard(z)
          ? this.enemyBind()
          : entanglingHazard(z)
            ? this.enemyEntangle()
            : this.enemySlow();
      if (z.kind === 'vortex') {
        const pull = this.#activeCombo('vortex') ? 75 : 60;
        for (const e of this.enemies) {
          const d = distance(e, z);
          if (d < z.radius && d > 10 && !e.boss && (e.frozenUntil ?? 0) <= this.time) {
            e.x += ((z.x - e.x) / d) * pull * dt;
            e.y += ((z.y - e.y) / d) * pull * dt;
          }
        }
      }
      if (z.tick <= 0) {
        z.tick = 0.5;
        if (z.hostile) {
          if (
            (((this.tribulation || this.altar?.kind === 'thunder') && z.kind === 'blast') ||
              z.kind === 'boss-judgement') &&
            z.life > 0
          )
            this.#effect(z.x, z.y, 0.45, z.radius, z.color, 'lightning');
          if (z.life > 0 && hazardDistance(z, this.player) < z.radius + 8) {
            const poison = poisonousHazard(z);
            const groundEffect =
              this.player.invincible <= 0 && !this.buddhaShieldReady
                ? this.#bossGroundEffect(z)
                : null;
            if (groundEffect !== null) this.#applyBossEffect(groundEffect);
            this.hurtPlayer(
              z.damage * (poison ? this.medicine.poison : 1),
              (this.stage === 1 && z.kind === 'enemy-firepath') || groundEffect === 1,
              poison || groundEffect === 3,
              zoneDamageSource(z, this),
            );
          }
        } else if (z.kind === 'pagoda') {
          const weapon = this.weapons.find((w) => w.id === 'pagoda');
          const count = weapon && (weapon.level >= 3 || weapon.evolved) ? 3 : 2;
          const hit = new Set<number>();
          for (let i = 0; i < count; i++) {
            const target = this.#nearest(z, hit, z.radius);
            if (!target) break;
            hit.add(target.id);
            this.#effect(z.x, z.y, 0.3, 4, z.color, 'tower-ray', undefined, target.x, target.y);
            this.hitEnemy(target, z.damage * (i === 0 ? 1 : 0.35), false, z.kind);
          }
        } else {
          const hits = this.enemies.some(
            (e) =>
              !e.dead &&
              e.illusionOf === undefined &&
              e.bossSummon?.kind !== 'heart' &&
              distance(e, z) < z.radius + e.radius,
          );
          this.areaDamage(z, z.radius, z.damage, z.kind);
          if (hits && (z.kind === 'cauldron' || z.kind === 'bloodpool'))
            this.heal(
              this.player.maxHp *
                (z.kind === 'cauldron' ? 0.0015 : this.#activeCombo('bloodpool') ? 0.002 : 0.001),
            );
        }
      }
    }
    for (const s of settleZones)
      this.zone(
        s.x,
        s.y,
        s.radius,
        BOSS_MECHANICS.miasmaSettleLife,
        s.damage,
        s.color,
        'boss-miasma',
        BOSS_MECHANICS.miasmaSettleDelay,
        true,
      );
    this.zones = this.zones.filter((z) => z.life > 0);
  }
  private updatePickups(dt: number) {
    if (this.entangled > 0) return;
    const p = this.player,
      s = this.stats;
    for (const item of this.pickups) {
      if (this.corroded > 0 && item.kind === 'heal') continue;
      const d = distance(item, p);
      if (d < s.magnet || item.pull) {
        item.pull = true;
        const step = Math.min(d, (360 + (d > 300 ? 500 : 0)) * dt);
        item.x += ((p.x - item.x) / (d || 1)) * step;
        item.y += ((p.y - item.y) / (d || 1)) * step;
      }
      if (distance(item, p) < 20) {
        if (item.kind === 'xp') {
          if (this.level < MAX_RUN_LEVEL) this.xp += item.value * s.xp;
          this.onEvent('pickup');
        }
        if (item.kind === 'heal' && !this.isFinalTrial) {
          this.heal(p.maxHp * 0.3);
          this.#float(p, '+气血', '#b4e4aa');
          this.onEvent('heal');
        }
        if (item.kind === 'iron') {
          this.iron += item.value;
          this.#float(p, '+玄铁', '#ded1b0');
          this.onEvent('iron');
        }
        if (item.kind === 'magnet') {
          for (const gem of this.pickups) if (gem.kind === 'xp') gem.pull = true;
          this.announce('聚灵石 · 灵气归一');
          this.onEvent('magnet');
        }
        if (item.kind === 'chest') {
          this.iron += 2;
          if (!this.isFinalTrial) this.heal(this.player.maxHp * 0.05);
          const candidates = this.weapons.filter((w) => w.level < MAX_WEAPON_LEVEL);
          if (candidates.length) {
            const w = candidates[Math.floor(this.random() * candidates.length)];
            w.level++;
            this.announce(
              `炼器宝匣 · ${treasureDisplayName(this.save, w.id)}升至${w.level}重 · 玄铁 +2`,
            );
          } else {
            this.iron += 2;
            this.announce(`炼器宝匣 · 玄铁 +4${this.isFinalTrial ? '' : ' · 气血回复'}`);
          }
          this.onEvent('chest');
        }
        item.value = 0;
      }
    }
    this.pickups = this.pickups.filter((i) => i.value > 0);
    if (this.pickups.length > 550) {
      const gems = this.pickups.filter((i) => i.kind === 'xp');
      const target = gems[0];
      if (target) {
        for (const gem of gems.slice(1, 150)) {
          target.value += gem.value;
          gem.value = 0;
        }
        this.pickups = this.pickups.filter((i) => i.value > 0);
      }
    }
  }
  private hostileShot(from: Point, nx: number, ny: number, speed: number, damage: number) {
    const bossStage =
      !this.tribulation && (from as Enemy).boss
        ? ((from as Enemy).bossStage ?? this.stage)
        : undefined;
    const shot: Shot = {
      x: from.x,
      y: from.y,
      vx: nx * speed,
      vy: ny * speed,
      life: this.tribulation || (from as Enemy).boss ? 6 : 400 / speed,
      radius: 7,
      damage,
      color: '#f0a5ab',
      kind: 'hostile',
      pierce: 1,
      hit: new Set(),
      origin: { x: from.x, y: from.y },
      age: 0,
      bounce: 0,
      crit: false,
      ...(bossStage !== undefined ? { bossStage, color: STAGES[bossStage].color } : {}),
    };
    this.shots.push(shot);
    return shot;
  }
  // 清灵散（毒伤倍率 < 1 即服用中）使受控时长减半。
  #ctl(kind: 'slow' | 'bind' | 'seal' | 'entangle' | 'corrode') {
    return ENEMY_CONTROL[kind] * (this.medicine.poison < 1 ? 0.5 : 1);
  }
  private enemySlow() {
    if (this.player.invincible > 0 || this.slowed > 0 || this.time < this.nextEnemySlowAt) return;
    this.slowed = this.#ctl('slow');
    this.nextEnemySlowAt = this.time + ENEMY_CONTROL.protection;
  }
  private enemyBind() {
    if (this.player.invincible > 0 || this.immobilized > 0 || this.time < this.nextEnemyBindAt)
      return;
    this.immobilized = this.#ctl('bind');
    this.nextEnemyBindAt = this.time + ENEMY_CONTROL.protection;
  }
  private enemySeal() {
    if (this.player.invincible > 0 || this.sealed > 0 || this.time < this.nextEnemySealAt) return;
    this.sealed = this.#ctl('seal');
    this.nextEnemySealAt = this.time + ENEMY_CONTROL.protection;
  }
  private enemyEntangle() {
    if (this.player.invincible > 0 || this.entangled > 0 || this.time < this.nextEnemyEntangleAt)
      return;
    this.entangled = this.#ctl('entangle');
    this.nextEnemyEntangleAt = this.time + this.entangled + ENEMY_CONTROL.protection;
    this.#ailmentNotice('entangle', '藤缠 · 暂难拾取');
  }
  private enemyCorrode() {
    this.corroded = Math.max(this.#ctl('corrode'), (this.altar?.damageUntil ?? 0) - this.time);
    this.#ailmentNotice('corrode', '蚀体 · 无法回复');
  }
  #ailmentNotice(kind: string, message: string) {
    if (this.#shownAilments.has(kind)) return;
    this.#shownAilments.add(kind);
    this.#pendingAilmentNotices.push(message);
    this.announce(message);
  }
  private addRegionalFields(e: Enemy, fields: RegionalField[]) {
    for (const { damageScale, ...field } of fields) {
      if (
        !(e.boss && this.isFinalTrial) &&
        countMatching(this.zones, (z) => z.hostile && z.life > 0) >= (e.boss ? 14 : 10)
      )
        break;
      this.zones.push({
        ...field,
        color: e.boss ? STAGES[e.bossStage ?? this.stage].color : field.color,
        damage: e.damage * damageScale,
        tick: 0,
        maxLife: field.life,
      });
    }
  }
  private enemyField(
    e: Enemy,
    dx: number,
    dy: number,
    radius: number,
    life: number,
    damage: number,
    color: string,
    kind: string,
    delay = 0.9,
  ) {
    if (!e.boss && countMatching(this.zones, (z) => z.hostile) >= 10) return;
    const reach = ENEMY_FIELD_REACH - radius;
    const scale = Math.min(1, Math.max(0, reach) / (Math.hypot(dx, dy) || 1));
    this.zone(
      e.x + dx * scale,
      e.y + dy * scale,
      radius,
      life,
      damage,
      color,
      kind,
      Math.max(0.85, delay),
      true,
    );
  }
  private enemyDeath(e: Enemy, killedByPlayer = false) {
    delete e.judgements;
    delete e.gravityUntil;
    delete e.gravityFollowup;
    if (this.endless && e.boss)
      for (const child of this.enemies) if (child.summonedBy === e.id) child.dead = true;
    if (e.boss)
      for (const child of this.enemies)
        if (child.bossSummon && child.summonedBy === e.id) child.dead = true;
    if (e.bossStage === 4 || e.illusionOf !== undefined) {
      const dissolved = new Set([e.id]);
      let found = true;
      while (found) {
        found = false;
        for (const child of this.enemies) {
          if (dissolved.has(child.id)) continue;
          if (
            (child.summonedBy !== undefined && dissolved.has(child.summonedBy)) ||
            (child.illusionOf !== undefined && dissolved.has(child.illusionOf))
          ) {
            child.dead = true;
            dissolved.add(child.id);
            found = true;
          }
        }
      }
    }
    if (e.boss || e.bossSummon) return;
    const tactics = ENEMY_TACTICS[e.type];
    if (tactics.deathMiasma && !(killedByPlayer && e.deathMiasma !== undefined))
      this.enemyField(e, 0, 0, 50, 2.4, e.damage * 0.35, '#bdcc79', 'enemy-miasma');
    if (tactics.boundSummons)
      for (const child of this.enemies) if (child.summonedBy === e.id) child.dead = true;
  }
  get altarCostYears() {
    const limit = lifespanInfo(this.save).limit;
    return Number.isFinite(limit) ? Math.round(limit * 2) / 10 : 0;
  }
  get canAcceptAltar() {
    return (
      this.state === 'paused' &&
      this.altar?.phase === 'prompt' &&
      !this.save.autoplay &&
      !this.tribulation &&
      !this.bossSpawned &&
      this.player.hp > 0 &&
      !this.expired &&
      (this.altar.kind !== 'wood' ||
        this.save.age + this.altarCostYears < lifespanInfo(this.save).limit)
    );
  }
  acceptAltar() {
    const a = this.altar;
    if (!a || !this.canAcceptAltar) return false;
    a.phase = 'accepted';
    const until = (seconds: number) => Math.min(this.stageDuration, this.time + seconds);
    const altarColor = STAGES[this.stage].color;
    this.#effect(a.x, a.y, 0.4, 45, altarColor, 'altar-collapse');
    this.#effect(this.player.x, this.player.y, 0.5, 220, altarColor, 'altar-pulse');
    switch (a.kind) {
      case 'wood':
        this.save.age += this.altarCostYears;
        if (this.elapsedYears !== undefined) this.elapsedYears += this.altarCostYears;
        this.heal(this.player.maxHp);
        a.regenUntil = until(20);
        break;
      case 'fire':
        this.player.hp = Math.max(1, this.player.hp - Math.floor(this.player.hp * 0.3));
        this.#effect(this.player.x, this.player.y, 0.6, 700, '#f08a4b', 'altar-firewave');
        for (const e of [...this.enemies])
          if (!e.dead && !e.boss) {
            if (this.effects.length < 200) this.#effect(e.x, e.y, 0.35, 22, '#f08a4b', 'impact');
            this.hitEnemy(
              e,
              e.maxHp * (e.elite || e.bossSummon?.kind === 'heart' ? 0.15 : 0.5),
              false,
              'altar',
            );
          }
        break;
      case 'ice':
        for (const e of this.enemies) if (!e.dead && !e.boss) e.frozenUntil = until(8);
        a.slowUntil = until(20);
        break;
      case 'poison':
        a.damageUntil = until(30);
        this.corroded = Math.max(this.corroded, a.damageUntil - this.time);
        break;
      case 'soul':
        a.deathUntil = until(30);
        this.altarHealthScale = 0.8;
        this.player.maxHp = Math.max(1, this.#maximumHealth());
        this.player.hp = Math.min(this.player.hp, this.player.maxHp);
        break;
      case 'thunder':
        a.thunderUntil = until(30);
        a.nextThunderAt = this.time + 2;
        a.nextBacklashAt = this.time + 6;
        break;
    }
    this.announce(`${ALTARS[this.stage].name} · 已献祭`);
    this.resume();
    this.onEvent('altar');
    return true;
  }
  leaveAltar() {
    if (this.state !== 'paused' || this.altar?.phase !== 'prompt') return;
    this.altar.phase = 'offered';
    this.altar.left = false;
    this.resume();
    this.onEvent('altar');
  }
  #preserveAltarLife() {
    if (this.player.hp <= 0 && (this.altar?.deathUntil ?? 0) > this.time && !this.expired) {
      this.player.hp = 1;
      if (this.time - this.altarSavedAt >= 0.6)
        this.#effect(this.player.x, this.player.y - 58, 0.9, 0, STAGES[4].color, 'text', '借命');
      this.altarSavedAt = this.time;
    }
  }
  #updateAltarEffects(dt: number) {
    const a = this.altar;
    if (!a || a.phase !== 'accepted') return;
    const healingTime = Math.min(dt, Math.max(0, a.regenUntil - (this.time - dt)));
    if (healingTime > 0) this.heal(this.player.maxHp * 0.02 * healingTime);
    if (a.kind !== 'thunder') return;
    while (a.nextThunderAt <= Math.min(this.time, a.thunderUntil) + 1e-8) {
      a.nextThunderAt += 2;
      const targets = this.enemies.filter(
        (e) => !e.dead && !e.boss && distance(e, this.player) <= 600,
      );
      const starter = this.weapons[0];
      const damage = this.weaponHitDamage(starter) * 5;
      for (let i = 0; i < 3 && targets.length; i++) {
        const [e] = targets.splice(Math.floor(this.altarRandom() * targets.length), 1);
        this.#effect(e.x, e.y, 0.35, 30, STAGES[5].color, 'lightning');
        this.hitEnemy(e, damage, false, 'altar');
      }
    }
    while (a.nextBacklashAt <= Math.min(this.time, a.thunderUntil) + 1e-8) {
      a.nextBacklashAt += 6;
      // 不让最后一道预警越过妖王登场；其余落雷的伤害/预警保持一致。
      const life = Math.min(0.15, this.stageDuration - this.time - 1);
      if (life > 0)
        this.zone(
          this.player.x,
          this.player.y,
          60,
          life,
          this.player.maxHp * 0.15,
          STAGES[5].color,
          'blast',
          1,
          true,
        );
    }
  }
  #updateAltar(dt: number) {
    const a = this.altar;
    if (
      !a ||
      this.tribulation ||
      this.isFinalTrial ||
      this.state !== 'playing' ||
      this.player.hp <= 0
    )
      return;
    const latest = this.stageDuration - 60;
    if (a.phase === 'pending' && this.time >= a.spawnAt) {
      if (this.bossSpawned || (this.time > latest + 1e-8 && this.time - dt > a.spawnAt + 1e-8))
        a.phase = 'gone';
      else if (!['offered', 'active'].includes(this.cacheChallenge?.phase ?? '')) {
        const angle = this.altarRandom() * TAU;
        const radius = 300 + this.altarRandom() * 150;
        a.x = this.player.x + Math.cos(angle) * radius;
        a.y = this.player.y + Math.sin(angle) * radius;
        a.expiresAt = Math.min(this.time, latest) + 30;
        a.phase = 'offered';
        this.announce(`${STAGES[this.stage].name} · ${ALTARS[this.stage].name} 现世`);
        this.onEvent('altar');
      }
    }
    if (a.phase !== 'offered') return;
    if (this.time >= a.expiresAt || this.bossSpawned) {
      a.phase = 'gone';
      this.announce(`${ALTARS[this.stage].name}隐去`);
      this.onEvent('altar');
      return;
    }
    const nearby = distance(a, this.player) <= 70;
    if (!nearby) a.left = true;
    else if (a.left) {
      a.left = false;
      if (!this.save.autoplay) {
        a.phase = 'prompt';
        this.pause();
        this.onEvent('altar');
      }
    }
  }
  get cacheNearby() {
    const c = this.cacheChallenge;
    return (
      !!c &&
      c.phase === 'offered' &&
      this.time < c.deadline &&
      distance(c, this.player) <= CACHE_CHALLENGE.approach
    );
  }
  get cacheApproachProgress() {
    return this.cacheNearby && this.cacheApproachStartedAt !== null
      ? Math.min(
          1,
          Math.max(0, this.time - this.cacheApproachStartedAt) / CACHE_CHALLENGE.holdSeconds,
        )
      : 0;
  }
  beginCacheChallenge() {
    const c = this.cacheChallenge;
    if (
      this.state !== 'playing' ||
      this.player.hp <= 0 ||
      !this.cacheNearby ||
      !c ||
      countMatching(
        this.enemies,
        (e) => !e.dead && e.elite && !e.boss && e.bossSummon?.kind !== 'heart',
      ) > 2
    )
      return false;
    c.phase = 'active';
    this.cacheApproachStartedAt = null;
    c.deadline = Math.min(
      this.time + CACHE_CHALLENGE.fightSeconds,
      STAGES[this.stage].minutes * 60 - 12,
    );
    const d = distance(c, this.player) || 1;
    const nx = distance(c, this.player) > 1 ? (c.x - this.player.x) / d : 1;
    const ny = distance(c, this.player) > 1 ? (c.y - this.player.y) / d : 0;
    c.guardians = REGION_ENCOUNTERS[this.stage].guardians.map((type, i) => {
      const side = i ? 90 : -90;
      const e = this.spawnEnemy(type, true, false, {
        x: c.x + nx * 110 - ny * side,
        y: c.y + ny * 110 + nx * side,
      });
      e.hp = e.maxHp *= 0.7;
      e.cacheGuardian = true;
      return e.id;
    });
    this.nextElite = Math.max(this.nextElite, this.time + 12);
    this.announce(`${REGION_ENCOUNTERS[this.stage].name} · 击败两名守匣精英`);
    this.onEvent('cache');
    return true;
  }
  private updateCacheChallenge() {
    if (this.tribulation || this.isFinalTrial || this.state !== 'playing' || this.player.hp <= 0)
      return;
    const duration = STAGES[this.stage].minutes * 60;
    if (
      !this.cacheChallenge &&
      this.time >= duration * CACHE_CHALLENGE.offerAt &&
      this.time < duration * CACHE_CHALLENGE.offerAt + CACHE_CHALLENGE.offerSeconds &&
      !this.bossSpawned
    ) {
      const norm = Math.hypot(this.input.x, this.input.y);
      this.cacheChallenge = {
        x: this.player.x + (norm ? this.input.x / norm : 1) * 280,
        y: this.player.y + (norm ? this.input.y / norm : 0) * 280,
        phase: 'offered',
        deadline: Math.min(this.time + CACHE_CHALLENGE.offerSeconds, duration - 60),
        guardians: [],
      };
      this.announce('守匣灵阵出现 · 入阵停留片刻即可开阵');
      this.onEvent('cache');
    }
    const c = this.cacheChallenge;
    if (!c || !['offered', 'active'].includes(c.phase)) return;
    if (this.time >= c.deadline) {
      c.phase = 'expired';
      this.cacheApproachStartedAt = null;
      for (const e of this.enemies) if (e.cacheGuardian) e.dead = true;
      this.announce('守匣灵阵散去 · 继续历练');
      this.onEvent('cache');
    } else if (c.phase === 'offered') {
      if (
        !this.cacheNearby ||
        countMatching(
          this.enemies,
          (e) => !e.dead && e.elite && !e.boss && e.bossSummon?.kind !== 'heart',
        ) > 2
      )
        this.cacheApproachStartedAt = null;
      else {
        this.cacheApproachStartedAt ??= this.time;
        if (this.cacheApproachProgress >= 1) this.beginCacheChallenge();
      }
    } else if (
      c.phase === 'active' &&
      c.guardians.every((id) => !this.enemies.some((e) => e.id === id && !e.dead))
    ) {
      c.phase = 'cleared';
      for (const e of this.enemies) if (e.cacheGuardian) e.dead = true;
      this.pickups.push({ x: c.x, y: c.y, kind: 'chest', value: 1, pull: false });
      this.announce('守匣挑战完成 · 炼器宝匣已解封');
      this.onEvent('cache');
    }
  }
  private zone(
    x: number,
    y: number,
    radius: number,
    life: number,
    damage: number,
    color: string,
    kind: string,
    delay = 0,
    hostile = false,
  ) {
    this.zones.push({
      x,
      y,
      radius,
      life,
      maxLife: life,
      damage,
      tick: 0,
      color,
      kind,
      delay,
      hostile,
      castDelay: delay,
      ...(!hostile
        ? {
            castAngle: Math.atan2(y - this.player.y, x - this.player.x),
            castEvolved: this.weapons.some(
              (w) => w.id === (kind === 'grave' ? 'coffin' : kind) && w.evolved,
            ),
          }
        : {}),
    });
  }
  private areaDamage(
    at: Point,
    radius: number,
    damage: number,
    kind: string,
    source = kind === 'grave' ? 'coffin' : kind,
    attack?: BossAttack,
  ) {
    for (const e of this.enemies) {
      if (e.dead || distanceSquared(at, e) > (radius + e.radius) ** 2) continue;
      this.hitEnemy(e, damage, false, source, attack);
      if (['ice', 'banner', 'nest'].includes(kind)) e.slow = 2.5 * this.stats.duration;
      if ((kind === 'pulse' || kind === 'axe') && !e.boss && (e.frozenUntil ?? 0) <= this.time) {
        const d = distance(e, at) || 1;
        e.x += ((e.x - at.x) / d) * 70;
        e.y += ((e.y - at.y) / d) * 70;
      }
    }
  }
  private beam(
    from: Point,
    to: Point,
    width: number,
    damage: number,
    color: string,
    source: WeaponKind,
    pull = false,
    attack?: BossAttack,
  ) {
    this.#effect(
      from.x,
      from.y,
      0.45,
      width,
      color,
      source === 'whip' ? 'whip' : source === 'compass' ? 'starline' : 'line',
      undefined,
      to.x,
      to.y,
    );
    const dx = to.x - from.x,
      dy = to.y - from.y;
    const lengthSquared = dx * dx + dy * dy || 1;
    for (const e of this.enemies) {
      const t = Math.max(
        0,
        Math.min(1, ((e.x - from.x) * dx + (e.y - from.y) * dy) / lengthSquared),
      );
      if (distance(e, { x: from.x + dx * t, y: from.y + dy * t }) > width + e.radius) continue;
      this.hitEnemy(e, damage, false, source, attack);
      if (pull && !e.boss && (e.frozenUntil ?? 0) <= this.time) {
        const d = distance(e, from) || 1;
        // 保留牵引，但在双方碰撞半径之外留出走位余地；近身怪不再向内拉。
        const pullDistance = Math.min(40, Math.max(0, d - e.radius - 13 - 40));
        e.x += ((from.x - e.x) / d) * pullDistance;
        e.y += ((from.y - e.y) / d) * pullDistance;
        e.slow = 1.5;
      }
    }
  }
  #rootGuarded(e: Enemy) {
    return bossGuardedByHearts(this.enemies, e.id);
  }
  hitEnemy(e: Enemy, damage: number, crit = false, source = 'other', attack?: BossAttack) {
    if (e.dead || (source === 'altar' && e.boss)) return;
    if (source !== 'altar') damage *= this.#comboDamage(source);
    if (e.boss && this.#guardedBosses.has(e.id)) damage *= 1 - BOSS_MECHANICS.heartGuard;
    if (!e.boss) {
      if ((this.altar?.damageUntil ?? 0) > this.time) damage *= 1.4;
      if ((e.frozenUntil ?? 0) > this.time) damage *= 1.3;
    }
    if (e.illusionOf !== undefined) {
      if (damage > 0) {
        e.hp = Math.max(0, e.hp - damage);
        e.flash = 0.12;
        if (this.effects.length < 100) {
          const text = `${formatNumber(Math.ceil(damage))}${crit ? '!' : ''}`;
          this.#float(e, text, crit ? '#f8db88' : '#e5edce');
        }
        if (e.hp <= 0) e.dead = true;
      }
      return;
    }
    if (e.boss && !this.tribulation && attack) {
      let multiplier = attack.multipliers[e.id];
      if (multiplier === undefined) {
        multiplier = attack.volley.hitBosses.includes(e.id)
          ? BOSS_FOLLOWUP[attack.volley.weapon]!
          : 1;
        attack.multipliers[e.id] = multiplier;
        if (multiplier === 1) attack.volley.hitBosses.push(e.id);
      }
      // 同一火球的直击与爆炸共用系数，不改弹丸本身伤害，以免削弱周围小怪群伤。
      damage *= multiplier;
    }
    if (source !== 'altar' && (e.elite || e.boss)) damage *= this.eliteDamage;
    if (this.tribulation) {
      if (!this.tribulationVulnerable) return;
      damage = Math.min(
        damage,
        Math.max(
          0,
          e.maxHp * tribulationRules(this.tribulation).openingDamage -
            this.tribulationOpeningDamage,
        ),
      );
      if (!damage) return;
      this.tribulationOpeningDamage += damage;
    }
    if (this.passives.abyss) e.slow = Math.max(e.slow, this.passivePower('abyss') * 0.15);
    if (source !== 'altar' && !e.boss && ENEMIES[e.type].behavior === 'shield' && e.cooldown > 1.5)
      damage *= 0.45;
    const actual = Math.min(e.hp, damage);
    if (actual > 0) e.lastHurtAt = this.time;
    e.hp -= damage;
    e.flash = 0.12;
    this.damageDealt += actual;
    this.damageBySource[source] = (this.damageBySource[source] || 0) + actual;
    if (this.effects.length < 100) {
      const text = `${formatNumber(Math.ceil(damage))}${crit ? '!' : ''}`;
      const color = crit ? '#f8db88' : '#e5edce';
      // 祭坛漂字固定落点，既有攻击仍沿用原来的战斗随机偏移。
      if (source === 'altar') this.#effect(e.x, e.y - 22, 0.65, 0, color, 'text', text);
      else this.#float(e, text, color);
    }
    if (e.hp <= 0) {
      e.dead = true;
      this.enemyDeath(e, true);
      if (e.deathMiasma !== undefined)
        this.zone(
          e.x,
          e.y,
          40,
          BOSS_MECHANICS.miasmaSettleLife,
          e.deathMiasma,
          STAGES[3].color,
          'boss-miasma',
          BOSS_MECHANICS.miasmaSettleDelay,
          true,
        );
      if (e.cacheGuardian || e.bossSummon?.kind === 'heart') {
        if (e.bossSummon?.kind === 'heart')
          this.#float({ x: e.x, y: e.y - 24 }, '木心碎', '#d1e7a5');
        return;
      }
      this.kills++;
      if (this.endless) {
        if (e.boss) this.endlessBosses++;
        return;
      }
      if (this.tribulation) {
        this.state = this.player.hp > 0 ? 'won' : 'lost';
        this.onEvent(this.state === 'won' ? 'win' : 'lose');
        return;
      }
      if (e.elite) this.onEvent('elite');
      const xp = e.boss
        ? Math.max(
            1200 + this.stage * 600,
            ...STAGE_ENEMIES[this.stage].map(
              (type) => Math.round(ENEMIES[type].xp * (1 + this.stage * 0.16) * 8) * 30,
            ),
          )
        : Math.round(
            ENEMIES[e.type].xp *
              (1 + this.stage * 0.16) *
              (e.elite ? 8 : 1) *
              // 天兵按实力给经验：同类精英的 soldierXp 倍。
              (e.bossSummon?.kind === 'wolf' && e.bossSummon.slot !== undefined
                ? BOSS_MECHANICS.soldierXp
                : 1),
          );
      // 基础击杀收益保留，额外修为按地域与怪物强度结算。
      const rate = cultivationRate(this.stage);
      // 终关全员精英属于战斗强度：永久修为按普通倍率，局内灵气仍按精英给。
      const cultivationElite = e.elite && !this.isFinalTrial ? 4 : 1;
      const bossReward = e.boss
        ? bossCultivationReward(this.stage, e.bossStage ?? this.stage) *
          this.medicine.bossCultivation
        : 0;
      this.bossCultivation +=
        bossReward * DIFFICULTIES[this.difficulty].reward * spiritRootInfo(this.spiritRoot).rate;
      this.combatCultivation += e.boss
        ? bossReward
        : Math.max(
            0,
            (ENEMIES[e.type].xp / 3) * 0.7 * (1 + this.stage * 0.6) * cultivationElite - 0.7,
          ) * rate;
      if (!e.boss)
        this.combatCultivation +=
          Math.max(
            0.7,
            (ENEMIES[e.type].xp / 3) * 0.7 * (1 + this.stage * 0.6) * cultivationElite,
          ) *
          (this.medicine.cultivation - 1) *
          rate;
      const lastBoss =
        !this.isFinalTrial || this.trialBossesDefeated === TRIAL_BOSS_STAGES.length - 1;
      const medicineBefore = e.boss ? { ...this.save.medicine.bag } : null;
      const loot = e.boss
        ? medicineLoot(
            this.save.medicine,
            this.stage,
            lastBoss && this.player.hp > 0 && !this.save.completed.includes(this.stage),
            this.isFinalTrial && e.bossStage === FINAL_TRIAL_STAGE,
            this.random,
          )
        : [];
      if (loot.length && e.boss) {
        recordChronicle(this.save, '妖王丹缘', loot.join('、'));
        for (const [id, count] of Object.entries(this.save.medicine.bag)) {
          const received = count - (medicineBefore?.[id] ?? 0);
          if (received > 0) this.loot.medicines[id] = (this.loot.medicines[id] ?? 0) + received;
        }
      }
      this.creditCultivation();
      this.heal(this.stats.killHeal);
      let collected: string[] = [];
      if (e.boss) {
        // 最后一击随即结算，妖王灵气直接吸收，避免奖励留在已结束的战场。
        if (this.level < MAX_RUN_LEVEL) this.xp += xp * this.stats.xp;
        while (
          (!this.isFinalTrial || this.trialBossesDefeated === TRIAL_BOSS_STAGES.length - 1) &&
          this.level < MAX_RUN_LEVEL &&
          this.xp >= xpNeeded(this.level)
        ) {
          this.xp -= xpNeeded(this.level);
          this.level++;
        }
        if (this.level === MAX_RUN_LEVEL) this.xp = 0;
        this.recordRunAchievements();
        this.creditCultivation();
        collected = dropArtifacts(this.save, this.random);
        this.loot.artifacts.push(...collected);
        const curio = bossCurio(
          this.save,
          this.stage,
          this.trialBossesDefeated,
          lastBoss,
          this.player.hp > 0,
          this.loot.curios,
        );
        if (curio) this.loot.curios[curio] = 1;
      } else if (this.level < MAX_RUN_LEVEL)
        this.pickups.push({
          x: e.x,
          y: e.y,
          kind: 'xp',
          value: xp,
          pull:
            !!this.passives.soul &&
            distance(e, this.player) <=
              (110 + this.passives.soul * 50) * (1 + masteryBonus(this.save, 'soul')),
        });
      // 普通召唤者的原掉落保留；妖王已离场时，其仍存活的召唤物也不能补出宝匣。
      const summoner =
        e.summonedBy === undefined
          ? undefined
          : this.enemies.find((owner) => owner.id === e.summonedBy);
      const bossSummoned = e.summonedBy !== undefined && (!summoner || summoner.boss);
      if (
        !bossSummoned &&
        ((e.elite && (!this.isFinalTrial || this.random() < 0.06)) || (e.boss && this.isFinalTrial))
      )
        this.pickups.push({ x: e.x + 14, y: e.y, kind: 'chest', value: 1, pull: false });
      else if (!e.boss) {
        const r = this.random();
        const kind = r < 0.005 ? 'heal' : r < 0.01 ? 'magnet' : r < 0.027 ? 'iron' : null;
        if (kind && !(this.isFinalTrial && kind === 'heal'))
          this.pickups.push({ x: e.x + 10, y: e.y, kind, value: 1, pull: false });
      }
      if (e.boss) {
        if (this.isFinalTrial) {
          this.trialBossesDefeated = Math.min(
            this.trialBossesDefeated + 1,
            TRIAL_BOSS_STAGES.length,
          );
          this.announce(
            this.trialBossesDefeated === TRIAL_BOSS_STAGES.length
              ? '七劫尽破 · 成仙瓶颈解除'
              : `已破 ${this.trialBossesDefeated} / 7 劫 · 妖王灵气入体 · 遗宝收入藏器阁`,
          );
        }
        if (
          this.player.hp > 0 &&
          (!this.isFinalTrial || this.trialBossesDefeated === TRIAL_BOSS_STAGES.length)
        ) {
          this.state = 'won';
          this.clearSovereignSkills();
          this.onEvent('win');
        }
        this.onEvent('loot', collected);
      }
    }
  }
  revive() {
    if (this.endless) return false;
    if (this.state !== 'lost' || this.revivesUsed >= MAX_REVIVES || this.expired) return false;
    this.revivesUsed++;
    this.fatalHit = null;
    this.slowed = 0;
    this.immobilized = 0;
    this.sealed = 0;
    this.entangled = 0;
    this.corroded = 0;
    this.burning = { life: 0, damage: 0 };
    this.player.hp = this.player.maxHp;
    this.player.invincible = 3;
    const cleared = this.isFinalTrial
      ? this.trialBossesDefeated === TRIAL_BOSS_STAGES.length
      : this.bossSpawned && !this.boss;
    this.state = cleared ? 'won' : 'playing';
    this.announce('重燃道心 · 满血复活 · 三息护体');
    return true;
  }
  /** 妖王地面阵对应的弹幕效果编号（0 藤缠 1 灼烧 2 减速 3 蚀体 4 封宝 5 定身），无则 null */
  #bossGroundEffect(z: Zone): number | null {
    if (this.tribulation) return null; // 独立天劫保持旧王原参数
    switch (z.kind) {
      case 'boss-flame':
        return 1;
      case 'boss-soul':
        return 4;
      case 'boss-rift':
        return 5;
      case 'boss-thunder':
      case 'boss-judgement':
        return Math.floor(this.random() * 6);
      default:
        return null; // 藤缠、减速、蚀体沿用现有判定，不重复施加
    }
  }
  /** 与弹幕命中相同的效果施加 */
  #applyBossEffect(effect: number) {
    if (effect === 0) this.enemyEntangle();
    else if (effect === 2) this.enemySlow();
    else if (effect === 4) this.enemySeal();
    else if (effect === 5) this.enemyBind();
    // 1 灼烧、3 蚀体经由 hurtPlayer 的 burn / poison 参数施加
  }
  // amount 记实际扣血，用于累计承伤；fatalDamage 记这一击护甲后的真实伤害，用于致命回顾。
  #recordDamageTaken(source: string, amount: number, fatalDamage = amount) {
    if (amount <= 0) return;
    this.damageTaken[source] = (this.damageTaken[source] || 0) + amount;
    if (this.player.hp <= 0) this.fatalHit = { source, damage: fatalDamage };
  }
  hurtPlayer(damage: number, burn = false, poison = false, source = '未知伤害') {
    if (this.player.invincible > 0 || this.state !== 'playing') return;
    const total = damage * this.stats.armor;
    if (this.#blockComboDamage(total)) return;
    const burning = burn && this.burning.life <= 0 ? total * 0.2 : 0;
    if (burning > 0) this.burning = { life: ENEMY_CONTROL.burn, damage: burning };
    const before = this.player.hp;
    this.player.hp -= total;
    this.#preserveAltarLife();
    this.#recordDamageTaken(source, Math.max(0, before - Math.max(0, this.player.hp)), total);
    if (this.player.hp <= 0) this.clearSovereignSkills();
    this.player.invincible = 0.8;
    if (poison && total > 0) this.enemyCorrode();
    if (this.passives.bone && this.player.hp > 0) {
      this.areaDamage(
        this.player,
        115 * this.stats.area,
        (this.player.maxHp / realmHealthMultiplier(this.realm)) *
          this.passivePower('bone') *
          0.12 *
          this.stats.damage,
        'bone',
      );
      this.#effect(this.player.x, this.player.y, 0.4, 115 * this.stats.area, '#dbcfb9', 'bone');
    }
    this.#effect(this.player.x, this.player.y, 0.35, 35, '#f3a69b', 'pulse');
    this.onEvent('hurt');
  }
  private heal(amount: number) {
    if (this.player.hp > 0 && this.corroded <= 0 && (this.altar?.damageUntil ?? 0) <= this.time)
      this.player.hp = Math.min(this.player.maxHp, this.player.hp + amount);
  }
  #effect(
    x: number,
    y: number,
    life: number,
    radius: number,
    color: string,
    kind: string,
    text?: string,
    x2?: number,
    y2?: number,
  ) {
    if (this.effects.length < 250)
      this.effects.push({ x, y, life, maxLife: life, radius, color, kind, text, x2, y2 });
  }
  #float(at: Point, text: string, color: string) {
    this.#effect(at.x + (this.random() - 0.5) * 16, at.y - 22, 0.65, 0, color, 'text', text);
  }
  evolutionRequirements(id: string) {
    const t = treasure(id);
    return evolutionPassives(t, this.path);
  }
  private canEvolve(id: string) {
    const item = TREASURES.find((treasure) => treasure.id === id);
    const owned = this.weapons.find((weapon) => weapon.id === id);
    return (
      !!item &&
      !!owned &&
      owned.level === MAX_WEAPON_LEVEL &&
      !owned.evolved &&
      this.evolutionRequirements(id).some(
        (passiveId) => (this.passives[passiveId] || 0) >= MAX_PASSIVE_LEVEL,
      )
    );
  }
  makeChoices(exclude: Choice[] = []): Choice[] {
    const pool: Choice[] = [];
    for (const t of TREASURES) {
      const owned = this.weapons.find((w) => w.id === t.id);
      if (this.canEvolve(t.id)) pool.push({ type: 'evolve', id: t.id, level: 7 });
      else if (owned && owned.level < MAX_WEAPON_LEVEL)
        pool.push({ type: 'weapon', id: t.id, level: owned.level + 1 });
      else if (!owned && allowsSchool(this.path, t.school) && this.weapons.length < MAX_WEAPONS)
        pool.push({ type: 'weapon', id: t.id, level: 1 });
    }
    for (const p of PASSIVES) {
      if (!allowsSchool(this.path, p.school)) continue;
      const current = this.passives[p.id] || 0;
      if (
        (current > 0 || Object.keys(this.passives).length < MAX_PASSIVES) &&
        current < MAX_PASSIVE_LEVEL
      )
        pool.push({ type: 'passive', id: p.id, level: current + 1 });
    }
    const result: Choice[] = [];
    const pick = (c: Choice) => {
      result.push(c);
      pool.splice(pool.indexOf(c), 1);
    };
    const evolution = pool.find((c) => c.type === 'evolve');
    if (evolution) pick(evolution);
    const owned = pool.filter((c) => c.type === 'weapon' && c.level > 1);
    if (!evolution && owned.length && this.random() < 0.75)
      pick(owned[Math.floor(this.random() * owned.length)]);
    const resonance = pool.filter(
      (c) =>
        c.type === 'passive' &&
        this.weapons.some(
          (w) => !w.evolved && w.level >= 3 && this.evolutionRequirements(w.id).includes(c.id),
        ),
    );
    if (resonance.length && this.random() < 0.6)
      pick(resonance[Math.floor(this.random() * resonance.length)]);
    while (result.length < 3 && pool.length) {
      const fresh = pool.filter((c) => !exclude.some((e) => e.id === c.id && e.type === c.type));
      const source = fresh.length ? fresh : pool;
      pick(source[Math.floor(this.random() * source.length)]);
    }
    if (result.length < 3) result.push({ type: 'heal', id: 'heal', level: 1 });
    return result;
  }
  reroll() {
    if (this.state !== 'upgrade' || this.rerolls <= 0) return false;
    this.rerolls--;
    this.choices = this.makeChoices(this.choices);
    return true;
  }
  choose(index: number) {
    if (this.state !== 'upgrade') return false;
    const c = this.choices[index];
    if (!c) return false;
    let awakened: Weapon | undefined;
    if (c.type === 'weapon') {
      const w = this.weapons.find((w) => w.id === c.id);
      if (w) w.level = c.level;
      else this.weapons.push({ id: c.id as WeaponKind, level: 1, evolved: false, timer: 0 });
    }
    if (c.type === 'evolve') {
      if (!this.canEvolve(c.id)) return false;
      awakened = this.weapons.find((w) => w.id === c.id)!;
      awakened.evolved = true;
      this.announce(`仙器觉醒 · ${treasure(c.id).evolution}`);
      this.recordRunAchievements();
    }
    if (c.type === 'passive') {
      this.passives[c.id] = c.level;
      if (c.id === 'guard' || c.id === 'bone' || c.id === 'frenzy') {
        const oldMax = this.player.maxHp;
        const increase = this.#maximumHealth() - this.player.maxHp;
        this.player.maxHp = this.#maximumHealth();
        if (increase >= 0) this.heal(increase);
        else this.player.hp *= this.player.maxHp / oldMax;
      }
    }
    if (c.type === 'heal') {
      this.heal(this.player.maxHp * (this.isFinalTrial ? 0.15 : 0.4));
      this.iron++;
    }
    this.state = 'playing';
    this.choices = [];
    // 觉醒冲击波在后续战斗帧结算，可能击杀最后的妖王，因此仍须先恢复战斗状态。
    if (awakened) this.awaken(awakened);
    else this.onEvent('select');
    return true;
  }
}
