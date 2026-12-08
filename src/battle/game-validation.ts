import { validAltarState } from './altars.ts';
import { BOSS_MECHANICS, SOVEREIGN_GOLD, validBossMotion } from './boss-mechanics.ts';
import { bossSkills } from './boss-skills.ts';
import { isCurio, acquiredCurio } from '../items/curio-data.ts';
import type { Game } from './game.ts';
import type { SaveData } from '../core/progress.ts';
import { cultivationReward, tribulationDue } from '../core/progress.ts';
import {
  DIFFICULTIES,
  ELEMENTS,
  ENEMIES,
  FINAL_TRIAL_STAGE,
  MAX_PASSIVES,
  MAX_WEAPONS,
  PASSIVES,
  SPIRIT_ROOTS,
  STAGES,
  TREASURES,
  TRIAL_BOSS_STAGES,
  TRIAL_BOSS_TIMES,
  allowsSchool,
  isCultivationPath,
  passive,
  spiritRootInfo,
} from '../core/data.ts';
import { BOSS_FOLLOWUP } from './boss-followup.ts';
import { ENEMY_CONTROL } from './regional-hazards.ts';
import { medicineInfo } from '../items/medicine-data.ts';
import { validSectArtState } from './sect-art-runtime.ts';

// 当前招式池同时用于原生秘境与终关快照校验。
const savedBossSkillCount = (stage: number, finalTrial: boolean) =>
  bossSkills(stage, finalTrial).length;

// 校验原始对局结构；恢复气血、升级选项与修为入账仍由 Game.restore 完成。
export function validateRunSnapshot(
  save: SaveData,
  raw: unknown,
): ReturnType<Game['snapshot']> | null {
  const numbers = (value: unknown, fields: string[]) =>
    !!value &&
    typeof value === 'object' &&
    fields.every((key) => Number.isFinite((value as Record<string, unknown>)[key]));
  try {
    const s = raw as ReturnType<Game['snapshot']>;
    if (!s || s.version !== 2 || !['playing', 'paused', 'upgrade', 'lost'].includes(s.state))
      return null;
    if (s.realmScaling !== 3) return null;
    if (!validSectArtState(s.sectArt, !!s.tribulation)) return null;
    if (
      s.stageDuration !== undefined &&
      (!Number.isFinite(s.stageDuration) || s.stageDuration <= 0)
    )
      return null;
    if (s.path !== undefined && !isCultivationPath(s.path)) return null;
    // 终关毒君/冥主的追击招式已移出技能轮转，旧快照里越界的索引就地迁移。
    if (Array.isArray(s.enemies))
      for (const e of s.enemies) {
        if (!e || typeof e !== 'object' || !e.boss) continue;
        if (e.bossStage !== 3 && e.bossStage !== 4) continue;
        const count = savedBossSkillCount(e.bossStage, true);
        if (e.skillStep !== undefined && Number.isInteger(e.skillStep) && e.skillStep >= count) {
          e.skillStep = 0;
          if (Array.isArray(e.bossSkillQueue))
            e.bossSkillQueue = e.bossSkillQueue.filter((skill) => skill !== 0);
        }
        if (Array.isArray(e.bossSkillQueue))
          e.bossSkillQueue = e.bossSkillQueue.filter(
            (skill) => !Number.isInteger(skill) || skill < count,
          );
      }
    if (s.tribulation !== undefined && (!Number.isSafeInteger(s.tribulation) || s.tribulation < 0))
      return null;
    if (
      s.tribulation &&
      (!tribulationDue(save) ||
        s.tribulation !== save.tribulations + 1 ||
        !Number.isInteger(s.tribulationStep) ||
        s.tribulationStep < 0 ||
        s.tribulationStep > 4 ||
        !Number.isFinite(s.tribulationNextAt) ||
        s.tribulationNextAt < 0 ||
        !Number.isFinite(s.tribulationOpeningDamage) ||
        s.tribulationOpeningDamage < 0 ||
        !Array.isArray(s.enemies) ||
        s.enemies.length !== 1 ||
        !s.enemies[0].boss)
    )
      return null;
    if (s.spiritRoot !== undefined && !SPIRIT_ROOTS.some((root) => root.id === s.spiritRoot))
      return null;
    if (
      s.rootElements !== undefined &&
      (!Array.isArray(s.rootElements) ||
        s.rootElements.length !== spiritRootInfo(s.spiritRoot ?? 'heaven').count ||
        new Set(s.rootElements).size !== s.rootElements.length ||
        !s.rootElements.every((id) => ELEMENTS.some((e) => e.id === id)))
    )
      return null;
    if (
      s.stage === FINAL_TRIAL_STAGE &&
      (!Number.isInteger(s.trialBossesDefeated) ||
        s.trialBossesDefeated < 0 ||
        s.trialBossesDefeated > TRIAL_BOSS_STAGES.length ||
        (s.trialBossesDefeated === TRIAL_BOSS_STAGES.length && s.state !== 'lost') ||
        !Number.isFinite(s.nextTrialBossAt) ||
        s.nextTrialBossAt < TRIAL_BOSS_TIMES[0])
    )
      return null;
    if (
      !numbers(s, [
        'stage',
        'difficulty',
        'time',
        'level',
        'xp',
        'kills',
        'iron',
        'rerolls',
        'nextElite',
        'damageDealt',
        'spawnBudget',
        'serial',
      ])
    )
      return null;
    if (s.fatalHit !== undefined && s.fatalHit !== null) {
      // 可选快照字段：旧快照缺省回退为 null/{}。
      if (
        typeof s.fatalHit !== 'object' ||
        typeof s.fatalHit.source !== 'string' ||
        !s.fatalHit.source ||
        !Number.isFinite(s.fatalHit.damage) ||
        s.fatalHit.damage < 0
      )
        return null;
    }
    if (s.damageTaken !== undefined) {
      if (!s.damageTaken || typeof s.damageTaken !== 'object' || Array.isArray(s.damageTaken))
        return null;
      for (const [source, amount] of Object.entries(s.damageTaken))
        if (!source || !Number.isFinite(amount) || amount < 0) return null;
    }
    if (
      !Number.isInteger(s.stage) ||
      s.stage < 0 ||
      s.stage > save.unlocked ||
      !DIFFICULTIES[s.difficulty] ||
      s.time < 0 ||
      s.level < 1 ||
      s.rerolls < 0 ||
      s.rerolls > 3
    )
      return null;
    if (
      s.altar != null &&
      (s.tribulation ||
        s.stage >= FINAL_TRIAL_STAGE ||
        !validAltarState(s.altar, s.stage, STAGES[s.stage].minutes * 60, s.time))
    )
      return null;
    if (s.altar?.phase === 'prompt' && s.state !== 'paused') return null;
    if (s.altarHealthScale !== undefined && ![1, 0.8].includes(s.altarHealthScale)) return null;
    if (s.altarHealthScale === 0.8 && (s.altar?.kind !== 'soul' || s.altar.phase !== 'accepted'))
      return null;
    if (typeof s.trialBossBlocked !== 'boolean') return null;
    for (const key of ['sovereignRecoveryAnnounced', 'sovereignRecoveryPending'] as const)
      if (s[key] !== undefined && typeof s[key] !== 'boolean') return null;
    if (
      s.nextEnemySlowAt !== undefined &&
      (!Number.isFinite(s.nextEnemySlowAt) || s.nextEnemySlowAt < 0)
    )
      return null;
    if (
      s.playerTrail !== undefined &&
      (!Array.isArray(s.playerTrail) ||
        s.playerTrail.length > BOSS_MECHANICS.trailLimit ||
        !s.playerTrail.every(
          (p, i) =>
            numbers(p, ['x', 'y', 'time']) &&
            p.time >= 0 &&
            p.time <= s.time &&
            (i === 0 || p.time > s.playerTrail[i - 1].time),
        ))
    )
      return null;
    const altarCorrosion =
      s.altar?.kind === 'poison' && s.altar.phase === 'accepted'
        ? Math.max(0, s.altar.damageUntil - s.time)
        : 0;
    for (const [duration, limit] of [
      ['immobilized', ENEMY_CONTROL.bind],
      ['sealed', ENEMY_CONTROL.seal],
      ['entangled', ENEMY_CONTROL.entangle],
      ['corroded', ENEMY_CONTROL.corrode],
    ] as const)
      if (
        s[duration] !== undefined &&
        (!Number.isFinite(s[duration]) ||
          s[duration] < 0 ||
          s[duration] > (duration === 'corroded' ? Math.max(limit, altarCorrosion + 1e-8) : limit))
      )
        return null;
    for (const key of ['nextEnemyBindAt', 'nextEnemySealAt', 'nextEnemyEntangleAt'] as const)
      if (s[key] !== undefined && (!Number.isFinite(s[key]) || s[key] < 0)) return null;
    if (s.cacheChallenge != null) {
      const c = s.cacheChallenge;
      if (
        s.stage >= FINAL_TRIAL_STAGE ||
        s.tribulation ||
        !numbers(c, ['x', 'y', 'deadline']) ||
        c.deadline < 0 ||
        !['offered', 'active', 'cleared', 'expired'].includes(c.phase) ||
        !Array.isArray(c.guardians) ||
        c.guardians.length > 2 ||
        new Set(c.guardians).size !== c.guardians.length ||
        !c.guardians.every((id) => Number.isSafeInteger(id) && id > 0) ||
        (c.phase === 'offered' && c.guardians.length !== 0) ||
        (['active', 'cleared'].includes(c.phase) && c.guardians.length !== 2)
      )
        return null;
    }
    if (typeof s.lateEliteWaves !== 'boolean') return null;
    if (
      s.burning !== undefined &&
      (!numbers(s.burning, ['life', 'damage']) ||
        s.burning.life < 0 ||
        s.burning.life > ENEMY_CONTROL.burn ||
        s.burning.damage < 0 ||
        (s.burning.life === 0 && s.burning.damage !== 0) ||
        (s.burning.life > 0 &&
          ((s.stage !== 1 && s.stage !== FINAL_TRIAL_STAGE) || !!s.tribulation)))
    )
      return null;
    if (
      s.combatCultivation !== undefined &&
      (!Number.isFinite(s.combatCultivation) || s.combatCultivation < 0)
    )
      return null;
    if (
      s.creditedCultivation !== undefined &&
      (!Number.isInteger(s.creditedCultivation) ||
        s.creditedCultivation < 0 ||
        s.creditedCultivation >
          Math.min(
            save.cultivation,
            cultivationReward({ ...s, spiritRoot: s.spiritRoot ?? 'heaven' }),
          ))
    )
      return null;
    if (
      !numbers(s.player, ['x', 'y', 'hp', 'maxHp', 'invincible', 'facing']) ||
      (s.state === 'lost' ? s.player.hp !== 0 : s.player.hp <= 0) ||
      s.player.maxHp < s.player.hp
    )
      return null;
    if (
      (s.slowed !== undefined &&
        (!Number.isFinite(s.slowed) || s.slowed < 0 || s.slowed > ENEMY_CONTROL.slow)) ||
      (s.nextEnemySkillAt !== undefined &&
        (!Number.isFinite(s.nextEnemySkillAt) || s.nextEnemySkillAt < 0))
    )
      return null;
    if (
      !Array.isArray(s.weapons) ||
      !s.weapons.length ||
      s.weapons.length > MAX_WEAPONS ||
      !s.weapons.every(
        (w) =>
          TREASURES.some((t) => t.id === w.id) &&
          Number.isInteger(w.level) &&
          w.level >= 1 &&
          w.level <= 6 &&
          Number.isFinite(w.timer) &&
          typeof w.evolved === 'boolean',
      )
    )
      return null;
    if (
      !s.passives ||
      typeof s.passives !== 'object' ||
      Object.keys(s.passives).length > MAX_PASSIVES ||
      !Object.entries(s.passives).every(
        ([id, level]) =>
          PASSIVES.some((p) => p.id === id) &&
          allowsSchool(s.path ?? 'dual', passive(id).school) &&
          Number.isInteger(level) &&
          level >= 1 &&
          level <= 5,
      )
    )
      return null;
    if (
      !Array.isArray(s.enemies) ||
      s.enemies.length > 300 ||
      !s.enemies.every(
        (e) =>
          numbers(e, [
            'id',
            'type',
            'x',
            'y',
            'hp',
            'maxHp',
            'radius',
            'speed',
            'damage',
            'cooldown',
            'slow',
            'flash',
            'charge',
            'dx',
            'dy',
          ]) &&
          ENEMIES[e.type] &&
          (e.lastHurtAt === undefined || Number.isFinite(e.lastHurtAt)) &&
          (e.frozenUntil === undefined ||
            (!e.boss &&
              Number.isFinite(e.frozenUntil) &&
              e.frozenUntil >= 0 &&
              e.frozenUntil <= s.time + 8 + 1e-8)) &&
          (e.bossSummon === undefined ||
            (!!e.bossSummon &&
              !e.boss &&
              !s.tribulation &&
              ['heart', 'wolf'].includes(e.bossSummon.kind) &&
              (e.bossSummon.color === undefined || e.bossSummon.color === SOVEREIGN_GOLD) &&
              Number.isFinite(e.bossSummon.age) &&
              e.bossSummon.age >= 0 &&
              (e.bossSummon.slot !== undefined ||
                e.bossSummon.age <=
                  (e.bossSummon.kind === 'wolf'
                    ? BOSS_MECHANICS.wolfLife
                    : BOSS_MECHANICS.heartLife)) &&
              (e.bossSummon.round === undefined ||
                (e.bossSummon.kind === 'wolf' &&
                  Number.isFinite(e.bossSummon.round) &&
                  e.bossSummon.round >= 0 &&
                  // 旧蓄势为 1.4 秒，schema 46 的合法 round 可达 2.6；恢复时归一到新蓄力起点。
                  e.bossSummon.round <= 2.6)) &&
              (e.bossSummon.slot === undefined ||
                (e.bossSummon.kind === 'wolf' &&
                  Number.isInteger(e.bossSummon.slot) &&
                  e.bossSummon.slot >= 0 &&
                  e.bossSummon.slot < BOSS_MECHANICS.soldierCount)) &&
              [-1, 1].includes(e.bossSummon.side) &&
              Number.isSafeInteger(e.summonedBy) &&
              e.summonedBy! > 0)) &&
          (e.chargeFollowup === undefined ||
            (typeof e.chargeFollowup === 'boolean' &&
              e.boss &&
              (e.bossStage ?? s.stage) === 2 &&
              !s.tribulation &&
              (s.stage === 2 || s.stage === FINAL_TRIAL_STAGE))) &&
          (e.illusionOf === undefined ||
            (Number.isSafeInteger(e.illusionOf) &&
              e.illusionOf > 0 &&
              !e.boss &&
              !s.tribulation &&
              (s.stage === 4 || s.stage === FINAL_TRIAL_STAGE) &&
              e.damage === 0 &&
              e.speed === 0)) &&
          (e.windup === undefined ||
            (Number.isFinite(e.windup) && e.windup >= 0 && e.windup <= 1.2)) &&
          (e.pendingSkill === undefined ||
            ['ranged', 'volley', 'nova', 'soul', 'firebolt', 'frostbolt', 'gapring'].includes(
              e.pendingSkill,
            )) &&
          (e.cacheGuardian === undefined || typeof e.cacheGuardian === 'boolean') &&
          (e.deathMiasma === undefined || (Number.isFinite(e.deathMiasma) && e.deathMiasma > 0)) &&
          (e.summonedBy === undefined ||
            (Number.isSafeInteger(e.summonedBy) && e.summonedBy > 0)) &&
          (e.pursuitCooldown === undefined || Number.isFinite(e.pursuitCooldown)) &&
          (e.bossStage === undefined ||
            (Number.isInteger(e.bossStage) &&
              e.bossStage >= 0 &&
              e.bossStage <= FINAL_TRIAL_STAGE)) &&
          (e.skillStep === undefined ||
            (e.boss &&
              Number.isInteger(e.skillStep) &&
              e.skillStep >= 0 &&
              e.skillStep <
                savedBossSkillCount(e.bossStage ?? s.stage, s.stage === FINAL_TRIAL_STAGE))) &&
          (e.bossSkillQueue === undefined ||
            (e.boss &&
              !s.tribulation &&
              e.skillStep !== undefined &&
              Array.isArray(e.bossSkillQueue) &&
              e.bossSkillQueue.length <
                savedBossSkillCount(e.bossStage ?? s.stage, s.stage === FINAL_TRIAL_STAGE) &&
              new Set(e.bossSkillQueue).size === e.bossSkillQueue.length &&
              e.bossSkillQueue.every(
                (skill) =>
                  Number.isInteger(skill) &&
                  skill >= 0 &&
                  skill <
                    savedBossSkillCount(e.bossStage ?? s.stage, s.stage === FINAL_TRIAL_STAGE) &&
                  skill !== e.skillStep,
              ))),
      )
    )
      return null;
    for (const e of s.enemies) {
      if (
        e.judgements === undefined &&
        e.gravityUntil === undefined &&
        e.gravityFollowup === undefined &&
        e.sovereignFollowup === undefined
      )
        continue;
      if (
        s.stage !== FINAL_TRIAL_STAGE ||
        s.tribulation ||
        !e.boss ||
        e.bossStage !== 6 ||
        e.dead ||
        e.hp <= 0 ||
        s.state === 'lost'
      )
        return null;
      if (
        e.gravityFollowup !== undefined &&
        (e.gravityFollowup !== true ||
          e.charge > 0 ||
          e.gravityUntil === undefined ||
          e.gravityUntil <= s.time + Math.max(0, e.cooldown) + BOSS_MECHANICS.swordWarmupEnraged)
      )
        return null;
      if (
        e.sovereignFollowup !== undefined &&
        e.sovereignFollowup !== 'judgement' &&
        e.sovereignFollowup !== 'sword'
      )
        return null;
      if (
        e.judgements !== undefined &&
        (!Array.isArray(e.judgements) ||
          !e.judgements.length ||
          e.judgements.length > 6 ||
          !e.judgements.every(
            (at, i) =>
              Number.isFinite(at) &&
              at >= s.time &&
              at <= s.time + 3 + 1e-8 &&
              (i === 0 || at >= e.judgements![i - 1]),
          ))
      )
        return null;
      if (
        e.gravityUntil !== undefined &&
        (!Number.isFinite(e.gravityUntil) ||
          e.gravityUntil < s.time ||
          e.gravityUntil > s.time + 2 + 1e-8)
      )
        return null;
    }
    const cache = s.cacheChallenge;
    if (
      s.enemies.some(
        (e) =>
          e.cacheGuardian &&
          (!cache ||
            cache.phase === 'offered' ||
            (!cache.guardians.includes(e.id) && !cache.guardians.includes(e.summonedBy ?? -1)) ||
            (['cleared', 'expired'].includes(cache.phase) && !e.dead)),
      )
    )
      return null;
    if (
      cache?.guardians.some((id) =>
        s.enemies.some((e) => e.id === id && (!e.cacheGuardian || !e.elite || e.boss)),
      )
    )
      return null;
    if (
      !Array.isArray(s.shots) ||
      s.shots.length > 1500 ||
      !s.shots.every(
        (b) =>
          numbers(b, [
            'x',
            'y',
            'vx',
            'vy',
            'life',
            'radius',
            'damage',
            'age',
            'pierce',
            'bounce',
          ]) &&
          (b.bossMotion === undefined ||
            (b.kind === 'hostile' &&
              !s.tribulation &&
              validBossMotion(b.bossMotion, b.bossStage))) &&
          (b.enemySkill === undefined ||
            ['firebolt', 'frostbolt', 'soul'].includes(b.enemySkill)) &&
          (((b.miasmaArrow === undefined || b.miasmaArrow === false) &&
            b.miasmaDamage === undefined) ||
            (b.miasmaArrow === true &&
              b.kind === 'hostile' &&
              b.bossStage === 3 &&
              !s.tribulation &&
              b.bossMotion === undefined &&
              b.enemySkill === undefined &&
              Number.isFinite(b.miasmaDamage) &&
              b.miasmaDamage! >= 0 &&
              numbers(b.origin, ['x', 'y']))) &&
          (b.bossStage === undefined ||
            (b.kind === 'hostile' &&
              Number.isInteger(b.bossStage) &&
              b.bossStage >= 0 &&
              b.bossStage < STAGES.length)) &&
          typeof b.color === 'string' &&
          Array.isArray(b.hit) &&
          (b.kind === 'hostile' || TREASURES.some((t) => t.id === b.kind)),
      )
    )
      return null;
    if (
      s.bossVolleys !== undefined &&
      (!Array.isArray(s.bossVolleys) ||
        s.bossVolleys.length > s.shots.length ||
        !s.bossVolleys.every(
          (v) =>
            v &&
            typeof v === 'object' &&
            !Array.isArray(v) &&
            Object.hasOwn(BOSS_FOLLOWUP, v.weapon) &&
            Array.isArray(v.hitBosses) &&
            v.hitBosses.length <= 500 &&
            new Set(v.hitBosses).size === v.hitBosses.length &&
            v.hitBosses.every((id) => Number.isSafeInteger(id) && id > 0),
        ))
    )
      return null;
    if (
      s.awakenWaves !== undefined &&
      (!Array.isArray(s.awakenWaves) ||
        s.awakenWaves.length > MAX_WEAPONS ||
        !s.awakenWaves.every(
          (wave) =>
            wave &&
            typeof wave === 'object' &&
            !Array.isArray(wave) &&
            TREASURES.some((t) => t.id === wave.weapon) &&
            Number.isFinite(wave.start) &&
            wave.start <= s.time &&
            Number.isFinite(wave.damage) &&
            wave.damage >= 0 &&
            Array.isArray(wave.hit) &&
            wave.hit.length <= 500 &&
            new Set(wave.hit).size === wave.hit.length &&
            wave.hit.every((id) => Number.isSafeInteger(id) && id > 0),
        ))
    )
      return null;
    for (const b of s.shots) {
      const attack = b.bossAttack;
      if (attack === undefined) continue;
      if (
        !attack ||
        typeof attack !== 'object' ||
        Array.isArray(attack) ||
        !Number.isSafeInteger(attack.volley) ||
        attack.volley < 0
      )
        return null;
      const volley = s.bossVolleys?.[attack.volley];
      if (
        !volley ||
        volley.weapon !== b.kind ||
        !attack.multipliers ||
        typeof attack.multipliers !== 'object' ||
        Array.isArray(attack.multipliers) ||
        !Object.entries(attack.multipliers).every(
          ([id, multiplier]) =>
            String(Number(id)) === id &&
            volley.hitBosses.includes(Number(id)) &&
            (multiplier === 1 || multiplier === BOSS_FOLLOWUP[volley.weapon]),
        )
      )
        return null;
    }
    const regionalZone = (kind: string) =>
      s.stage < FINAL_TRIAL_STAGE ||
      (!s.tribulation &&
        [
          'boss-roots',
          'boss-flame',
          'boss-frost',
          'boss-miasma',
          'boss-soul',
          'boss-rift',
          'enemy-thunderpath',
        ].includes(kind));
    if (
      !Array.isArray(s.zones) ||
      s.zones.length > 500 ||
      !s.zones.every(
        (z) =>
          numbers(z, ['x', 'y', 'radius', 'life', 'maxLife', 'damage', 'tick', 'delay']) &&
          typeof z.color === 'string' &&
          typeof z.kind === 'string' &&
          typeof z.hostile === 'boolean' &&
          z.radius > 0 &&
          ((z.endX === undefined && z.endY === undefined) ||
            (z.hostile === true &&
              regionalZone(z.kind) &&
              Number.isFinite(z.endX) &&
              Number.isFinite(z.endY) &&
              Math.hypot(z.endX! - z.x, z.endY! - z.y) <= 600)) &&
          ((z.vx === undefined && z.vy === undefined) ||
            (z.hostile === true &&
              regionalZone(z.kind) &&
              Number.isFinite(z.vx) &&
              Number.isFinite(z.vy) &&
              Math.hypot(z.vx!, z.vy!) <=
                ([3, 6].includes(s.stage) && !s.tribulation && z.kind === 'boss-miasma'
                  ? BOSS_MECHANICS.nativePursuitMiasmaSpeed + 1e-8
                  : !s.tribulation && s.stage >= 5 && z.kind === 'enemy-thunderpath'
                    ? 90 + 1e-8
                    : 40))) &&
          (z.sourceId === undefined ||
            (z.hostile === true &&
              regionalZone(z.kind) &&
              Number.isSafeInteger(z.sourceId) &&
              z.sourceId > 0)) &&
          (z.castDelay === undefined || (Number.isFinite(z.castDelay) && z.castDelay >= 0)) &&
          (z.castAngle === undefined ||
            (Number.isFinite(z.castAngle) && Math.abs(z.castAngle) <= Math.PI)) &&
          (z.castEvolved === undefined || typeof z.castEvolved === 'boolean') &&
          (z.settle === undefined ||
            (z.settle === true && z.hostile === true && z.kind === 'boss-miasma')),
      )
    )
      return null;
    if (
      !Array.isArray(s.pickups) ||
      // 每次有效击杀最多两件掉落，守匣最多额外一件；旧上限会拒绝合法终关续局。
      s.pickups.length > Math.max(800, s.kills * 2 + 1) ||
      !s.pickups.every(
        (p) =>
          numbers(p, ['x', 'y', 'value']) &&
          ['xp', 'heal', 'magnet', 'iron', 'chest'].includes(p.kind),
      )
    )
      return null;
    if (
      !Array.isArray(s.choices) ||
      s.choices.length > 3 ||
      !s.choices.every(
        (c) =>
          c.type === 'heal' ||
          ((c.type === 'weapon' || c.type === 'evolve') && TREASURES.some((t) => t.id === c.id)) ||
          (c.type === 'passive' &&
            PASSIVES.some((p) => p.id === c.id && allowsSchool(s.path ?? 'dual', p.school))),
      )
    )
      return null;
    if (s.startedImmortal !== undefined && typeof s.startedImmortal !== 'boolean') return null;
    if (s.elapsedYears !== undefined && (!Number.isFinite(s.elapsedYears) || s.elapsedYears < 0))
      return null;
    if (
      s.loot !== undefined &&
      (!s.loot ||
        typeof s.loot !== 'object' ||
        Array.isArray(s.loot) ||
        typeof s.loot.complete !== 'boolean' ||
        !Array.isArray(s.loot.artifacts) ||
        s.loot.artifacts.length > TREASURES.length ||
        new Set(s.loot.artifacts).size !== s.loot.artifacts.length ||
        !s.loot.artifacts.every((id) => TREASURES.some((t) => t.id === id)) ||
        (s.loot.curios !== undefined &&
          (!s.loot.curios ||
            typeof s.loot.curios !== 'object' ||
            Array.isArray(s.loot.curios) ||
            !Object.entries(s.loot.curios).every(
              ([id, count]) => isCurio(id) && count === 1 && !acquiredCurio(save, id),
            ))) ||
        !s.loot.medicines ||
        typeof s.loot.medicines !== 'object' ||
        Array.isArray(s.loot.medicines) ||
        !Object.entries(s.loot.medicines).every(
          ([id, count]) => medicineInfo(id) && Number.isSafeInteger(count) && count > 0,
        ))
    )
      return null;
    return s;
  } catch {
    return null;
  }
}
