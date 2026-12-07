import { BOSS_MECHANICS, SOVEREIGN_GOLD, bossReturnOut, bossShotPose } from './boss-mechanics.ts';
import { bossPursuitCooldown, bossSkillCooldown, bossSkills } from './boss-skills.ts';
import { DIFFICULTIES, FINAL_TRIAL_STAGE, STAGES, TAU, enemyRoster } from '../core/data.ts';
import { ENDLESS } from './endless.ts';
import { contactDamageSource } from './damage-source.ts';
import { rotateZone } from './regional-hazards.ts';
import type { Game } from './game.ts';
import type { Enemy, Point, Shot } from './game-types.ts';

type BossCombatHost = Pick<
  Game,
  | 'announce'
  | 'difficulty'
  | 'endless'
  | 'endlessRound'
  | 'enemies'
  | 'hurtPlayer'
  | 'immobilized'
  | 'input'
  | 'isFinalTrial'
  | 'player'
  | 'playerTrail'
  | 'random'
  | 'shots'
  | 'spawnEnemy'
  | 'stage'
  | 'time'
  | 'tribulation'
  | 'zones'
>;

export interface BossCombatOps {
  effect(
    x: number,
    y: number,
    life: number,
    radius: number,
    color: string,
    kind: string,
    text?: string,
    x2?: number,
    y2?: number,
  ): void;
  zone(
    x: number,
    y: number,
    radius: number,
    life: number,
    damage: number,
    color: string,
    kind: string,
    delay?: number,
    hostile?: boolean,
  ): void;
  hostileShot(from: Point, nx: number, ny: number, speed: number, damage: number): Shot;
  bossChargeWarning(enemy: Enemy): void;
  castBossMechanic(enemy: Enemy, nx: number, ny: number): void;
}

const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
function countMatching<T>(items: T[], matches: (item: T) => boolean) {
  let count = 0;
  for (const item of items) if (matches(item)) count++;
  return count;
}

export function startBossCharge(
  ops: BossCombatOps,
  e: Enemy,
  nx: number,
  ny: number,
  warning = 0.85,
) {
  e.charge = warning * 0.5 + 0.7;
  e.dx = nx;
  e.dy = ny;
  e.pursuitCooldown = bossPursuitCooldown(e.hp < e.maxHp / 2);
  e.cooldown = Math.max(e.cooldown, e.charge + 0.5);
  ops.bossChargeWarning(e);
}

export function shuffleBossSkills(host: BossCombatHost, stage: number, previous?: number) {
  const order = bossSkills(stage, host.isFinalTrial).map((_, skill) => skill);
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(host.random() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  // 每轮覆盖全部招式，轮次交界也不连续重复同一招。
  if (order[0] === previous) {
    const j = 1 + Math.floor(host.random() * (order.length - 1));
    [order[0], order[j]] = [order[j], order[0]];
  }
  return order;
}

export function castBossSkill(
  host: BossCombatHost,
  ops: BossCombatOps,
  e: Enemy,
  nx: number,
  ny: number,
) {
  const stage = e.bossStage ?? host.stage;
  const enraged = e.hp < e.maxHp / 2;
  const followup = e.gravityFollowup === true;
  const sovereignFollowup = !followup ? e.sovereignFollowup : undefined;
  let phase = -1;
  if (followup) {
    delete e.gravityFollowup;
  } else if (sovereignFollowup) {
    delete e.sovereignFollowup;
  } else {
    const selected = e.skillStep ?? 0;
    phase = stage === FINAL_TRIAL_STAGE && selected === 8 && !enraged ? 6 : selected;
    // 旧妖王保留已排定的下一招，再将本轮其余招式打乱。
    const remaining =
      e.bossSkillQueue ?? shuffleBossSkills(host, stage).filter((skill) => skill !== selected);
    const [next, ...queue] = remaining.length
      ? remaining
      : shuffleBossSkills(host, stage, selected);
    e.skillStep = next;
    e.bossSkillQueue = queue;
  }
  e.cooldown =
    bossSkillCooldown(stage, host.isFinalTrial, enraged) *
    (host.isFinalTrial || host.tribulation ? 1 : DIFFICULTIES[host.difficulty].bossCooldown[stage]);
  if (host.endless)
    e.cooldown *= Math.max(
      ENDLESS.cooldownFloor,
      ENDLESS.cooldownGrowth ** (host.endlessRound - 1),
    );
  const p = { x: host.player.x, y: host.player.y };
  const angle = Math.atan2(ny, nx);
  const shotSpeed = host.tribulation
    ? 1
    : host.isFinalTrial
      ? stage === FINAL_TRIAL_STAGE
        ? BOSS_MECHANICS.sovereignShotSpeed
        : 1
      : DIFFICULTIES[host.difficulty].bossShotSpeed[stage];
  const fan = (count: number, spread: number, speed: number, center = angle) => {
    const shots: Shot[] = [];
    for (let i = 0; i < count; i++) {
      const a = center + (i / Math.max(1, count - 1) - 0.5) * spread;
      shots.push(ops.hostileShot(e, Math.cos(a), Math.sin(a), speed * shotSpeed, e.damage * 0.75));
    }
    return shots;
  };
  const ring = (count: number, speed: number) =>
    fan(count, (TAU * (count - 1)) / count, speed, host.time * 0.25);
  const swordTide = (enragedCast = enraged) => fan(enragedCast ? 15 : 11, Math.PI * 1.2, 230);
  const kinds = ['roots', 'flame', 'frost', 'miasma', 'soul', 'rift', 'thunder'];
  const blast = (x: number, y: number, radius: number, life = 0.5, delay = 1.0) =>
    ops.zone(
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
    for (let i = 0; i < count && host.enemies.length < (host.isFinalTrial ? 210 : 240); i++) {
      const enemy = host.spawnEnemy(pool[Math.floor(host.random() * pool.length)], true, false, {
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
    zhuxianSword(host, ops, e, true);
    host.announce('九天执劫仙尊 · 天罡剑潮 · 诛仙一剑');
    return;
  }
  if (sovereignFollowup === 'judgement') {
    sovereignJudgement(host, ops, e);
    host.announce('九天执劫仙尊 · 金阙天兵 · 天刑落劫');
    return;
  }
  if (sovereignFollowup === 'sword') {
    // 冲撞后折锋诛仙采用常态预警（0.4s），留足二次横移反应窗口。
    zhuxianSword(host, ops, e, false);
    host.announce('九天执劫仙尊 · 踏云雷袭 · 折锋诛仙');
    return;
  }
  if (stage === FINAL_TRIAL_STAGE && phase >= 6) {
    if (phase === 6) {
      const borrowed = Math.floor(host.random() * 6);
      const shots = host.shots.length,
        zones = host.zones.length,
        enemies = host.enemies.length;
      try {
        e.bossStage = borrowed;
        if (borrowed === 4) castShadowShift(host, ops, e, nx, ny);
        else if (borrowed === 5) castCelestialSweep(host, ops, e, p);
        else ops.castBossMechanic(e, nx, ny);
      } finally {
        e.bossStage = FINAL_TRIAL_STAGE;
      }
      for (const shot of host.shots.slice(shots)) shot.color = SOVEREIGN_GOLD;
      for (const zone of host.zones.slice(zones)) zone.color = SOVEREIGN_GOLD;
      for (const child of host.enemies.slice(enemies))
        if (child.bossSummon) child.bossSummon.color = SOVEREIGN_GOLD;
      host.announce(
        `${STAGES[stage].boss} · 万劫归一 · ${bossSkills(borrowed, false)[borrowed >= 4 ? 4 : 3]}`,
      );
    } else if (phase === 7) {
      sovereignJudgement(host, ops, e);
      host.announce('九天执劫仙尊 · 天劫审判 · 雷落');
    } else if (phase === 8) {
      e.gravityUntil = host.time + 2;
      gravityRing(host, ops, e);
      e.gravityFollowup = true;
      host.announce('九天执劫仙尊 · 归墟引力 · 逆着引力走出去');
    } else {
      zhuxianSword(host, ops, e);
      host.announce('九天执劫仙尊 · 诛仙一剑');
    }
    return;
  }
  host.announce(`${STAGES[stage].boss} · ${bossSkills(stage, host.isFinalTrial)[phase]}`);
  if (stage === 2 && phase === 4) {
    startBossCharge(ops, e, nx, ny);
    e.chargeFollowup = true;
    return;
  }
  if (stage === 4 && phase === 4) {
    castShadowShift(host, ops, e, nx, ny);
    return;
  }
  if (stage === 5 && phase === 4) {
    castCelestialSweep(host, ops, e, p);
    return;
  }
  if (stage === 5 && phase === 5) {
    for (let i = 0; i < 3; i++) {
      const x = p.x + nx * (260 + i * 140),
        y = p.y + ny * (260 + i * 140);
      const gap = (host.random() - 0.5) * 440;
      for (const [from, to] of [
        [-320, gap - 65],
        [gap + 65, 320],
      ]) {
        ops.zone(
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
        Object.assign(host.zones.at(-1)!, {
          endX: x - ny * to,
          endY: y + nx * to,
          vx: -nx * 90,
          vy: -ny * 90,
        });
      }
    }
    host.announce('太虚劫灵 · 雷网横移 · 寻缺口穿过');
    return;
  }
  if (stage < 6 && phase === 3) {
    ops.castBossMechanic(e, nx, ny);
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
        fan(20, (TAU * 19) / 20, 130, host.time * 0.25 + TAU / 40);
      }
      break;
    case 2:
      if (phase === 0) {
        startBossCharge(ops, e, nx, ny);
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
        const shots = fan(5, 0.75, host.tribulation ? 160 : 190);
        if (!host.tribulation)
          for (const shot of shots) {
            shot.miasmaArrow = true;
            shot.miasmaDamage = e.damage;
          }
      };
      const together = enraged && !host.tribulation;
      if (phase === 0) {
        pools();
        if (together) arrows();
      } else if (phase === 1) {
        arrows();
        if (together) pools();
      } else {
        const guards = summons(4);
        if (!host.tribulation) for (const guard of guards) guard.deathMiasma = e.damage;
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
        heavenlySoldiers(host, ops, e);
        if (enraged) e.sovereignFollowup = 'judgement';
      } else {
        startBossCharge(ops, e, nx, ny, 1);
        blast(e.x, e.y, 85);
        if (enraged) e.sovereignFollowup = 'sword';
      }
      break;
  }
}

export function castShadowShift(
  host: BossCombatHost,
  ops: BossCombatOps,
  e: Enemy,
  nx: number,
  ny: number,
) {
  for (const side of [-150, 0, 300]) {
    if (host.enemies.length >= (host.isFinalTrial ? 210 : 240)) break;
    const illusion = host.spawnEnemy(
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
  ops.effect(e.x, e.y, 0.8, 55, '#baa2d0', 'pulse');
  e.x -= ny * 150;
  e.y += nx * 150;
}

export function castCelestialSweep(host: BossCombatHost, ops: BossCombatOps, e: Enemy, p: Point) {
  const center = { x: e.x, y: e.y };
  const start = Math.atan2(p.y - e.y, p.x - e.x) + ((host.random() < 0.5 ? 1 : -1) * Math.PI) / 2;
  const speed = ((host.random() < 0.5 ? 1 : -1) * Math.PI) / 3;
  for (let i = 0; i < 2; i++) {
    const angle = start + i * Math.PI;
    ops.zone(center.x, center.y, 16, 3, e.damage, STAGES[5].color, 'boss-sweep', 1, true);
    Object.assign(host.zones.at(-1)!, {
      spinCenter: { ...center },
      spinAngle: angle,
      spinStart: angle,
      spinSpeed: speed,
      spinInner: 75,
      spinOuter: 900,
    });
    rotateZone(host.zones.at(-1)!);
  }
  host.announce('太虚劫灵 · 周天星轨 · 看箭头，随轨而行');
}

export function zhuxianSword(
  host: BossCombatHost,
  ops: BossCombatOps,
  e: Enemy,
  enraged = e.hp < e.maxHp / 2,
) {
  const d = distance(e, host.player) || 1;
  const direction =
    d > 1 ? { x: (host.player.x - e.x) / d, y: (host.player.y - e.y) / d } : { x: 1, y: 0 };
  const shot = ops.hostileShot(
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

export function heavenlySoldiers(host: BossCombatHost, ops: BossCombatOps, e: Enemy) {
  const rules = BOSS_MECHANICS;
  const taken = new Set(
    host.enemies
      .filter((c) => !c.dead && c.summonedBy === e.id && c.bossSummon?.slot !== undefined)
      .map((c) => c.bossSummon!.slot!),
  );
  const base = Math.atan2(host.player.y - e.y, host.player.x - e.x);
  for (let slot = 0; slot < rules.soldierCount; slot++) {
    if (taken.has(slot) || host.enemies.length >= 210) continue;
    const a = base + (slot / rules.soldierCount) * TAU;
    const child = host.spawnEnemy(
      24,
      true,
      false,
      {
        x: host.player.x + Math.cos(a) * (rules.soldierRing + 120),
        y: host.player.y + Math.sin(a) * (rules.soldierRing + 120),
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
    ops.effect(child.x, child.y, 0.5, child.radius, SOVEREIGN_GOLD, 'pulse');
  }
}

export function sovereignJudgement(host: BossCombatHost, ops: BossCombatOps, e: Enemy) {
  for (let i = 0; i < 3; i++)
    ops.zone(
      host.player.x + host.input.x * 65 * i,
      host.player.y + host.input.y * 65 * i,
      60,
      0.5,
      e.damage * 1.2,
      '#d2b5ff',
      'boss-judgement',
      0.8 + i * 0.4,
      true,
    );
}

export function gravityRing(host: BossCombatHost, ops: BossCombatOps, e: Enemy) {
  for (let i = 0; i < 24; i++) {
    const angle = host.time * 0.25 + (i / 23 - 0.5) * ((TAU * 23) / 24);
    ops.hostileShot(e, Math.cos(angle), Math.sin(angle), 170, e.damage * 0.75);
  }
}

export function clearSovereignSkills(host: BossCombatHost) {
  for (const e of host.enemies) {
    delete e.judgements;
    delete e.gravityUntil;
    delete e.gravityFollowup;
    delete e.sovereignFollowup;
  }
}

export function updateSovereignSkills(host: BossCombatHost, ops: BossCombatOps, dt: number) {
  if (!host.isFinalTrial) return;
  for (const e of host.enemies) {
    if (!e.boss || e.bossStage !== 6) continue;
    if (e.dead || e.hp <= 0) {
      delete e.judgements;
      delete e.gravityUntil;
      delete e.gravityFollowup;
      delete e.sovereignFollowup;
      continue;
    }
    if (e.gravityUntil !== undefined) {
      const before = host.time - dt;
      const active = Math.min(dt, Math.max(0, e.gravityUntil - before));
      const d = distance(e, host.player);
      if (host.immobilized <= 0 && d > 0 && active > 0) {
        const pull = Math.min(d, 90 * active);
        host.player.x += ((e.x - host.player.x) / d) * pull;
        host.player.y += ((e.y - host.player.y) / d) * pull;
        host.player.moving = true;
      }
      // 由保存的战斗时刻推导跨过第1秒，续局不会重复或漏发第二环。
      if (before < e.gravityUntil - 1 && host.time >= e.gravityUntil - 1) gravityRing(host, ops, e);
      if (host.time >= e.gravityUntil) delete e.gravityUntil;
    }
    if (e.judgements) {
      for (const at of e.judgements) if (host.time >= at) sovereignJudgement(host, ops, e);
      e.judgements = e.judgements.filter((at) => at > host.time);
      if (!e.judgements.length) delete e.judgements;
    }
  }
}

export function castBossPursuit(
  host: BossCombatHost,
  ops: BossCombatOps,
  e: Enemy,
  nx: number,
  ny: number,
) {
  if ((e.bossStage ?? host.stage) === 3) {
    const native = !host.tribulation;
    const speed = native ? BOSS_MECHANICS.nativePursuitMiasmaSpeed : 32;
    ops.zone(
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
    const z = host.zones.at(-1)!;
    Object.assign(z, { vx: nx * speed, vy: ny * speed });
    if (native) z.settle = true;
  } else {
    ops.effect(e.x, e.y, 0.7, e.radius, STAGES[4].color, 'pulse');
    e.x = host.player.x - nx * 260;
    e.y = host.player.y - ny * 260;
    const guards = host.enemies.filter(
      (c) => !c.dead && c.summonedBy === e.id && !c.bossSummon && c.illusionOf === undefined,
    );
    guards.forEach((guard, i) => {
      ops.effect(guard.x, guard.y, 0.5, guard.radius, STAGES[4].color, 'pulse');
      const a = (i / guards.length) * TAU;
      guard.x = e.x + Math.cos(a) * 90;
      guard.y = e.y + Math.sin(a) * 90;
      ops.effect(guard.x, guard.y, 0.5, guard.radius, STAGES[4].color, 'pulse');
    });
  }
}

export function castBossMechanic(
  host: BossCombatHost,
  ops: BossCombatOps,
  e: Enemy,
  nx: number,
  ny: number,
) {
  const stage = e.bossStage ?? host.stage,
    rules = BOSS_MECHANICS;
  if (stage === 0 || stage === 2) {
    const kind = stage === 0 ? 'heart' : 'wolf';
    const limit = stage === 0 ? rules.heartLimit : rules.wolfLimit;
    const alive = countMatching(
      host.enemies,
      (c) =>
        !c.dead &&
        c.bossSummon?.kind === kind &&
        c.summonedBy === e.id &&
        // 仙尊天兵复用 wolf 状态机，但不是双狼合猎召唤物，不占狼的数量上限。
        (kind !== 'wolf' || c.bossSummon.slot === undefined),
    );
    for (let i = alive; i < limit && host.enemies.length < (host.isFinalTrial ? 210 : 240); i++) {
      const side = i % 2 ? -1 : 1;
      const angle =
        stage === 0 ? (i / limit) * TAU + Math.atan2(ny, nx) : Math.atan2(ny, nx) + side * 1.15;
      const center = stage === 0 ? host.player : e;
      const child = host.spawnEnemy(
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
        ops.zone(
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
        host.zones.at(-1)!.sourceId = child.id;
      }
    }
  } else if (stage === 1) {
    const count = Math.min(
      9,
      18 - countMatching(host.shots, (b) => b.bossMotion?.kind === 'return'),
    );
    for (let i = 0; i < count; i++) {
      const a = Math.atan2(ny, nx) + (i / Math.max(1, count - 1) - 0.5) * 1.2;
      const speed = !host.tribulation ? rules.nativeReturnSpeed : rules.returnSpeed;
      const shot = ops.hostileShot(e, Math.cos(a), Math.sin(a), speed, e.damage * 0.6);
      shot.bossMotion = { kind: 'return', velocity: { x: shot.vx, y: shot.vy } };
      shot.life = rules.returnWarmup + 2 * bossReturnOut(shot) + rules.returnRest;
      shot.radius = 10;
    }
  } else if (stage === 3) {
    // 原生与终关一致；天劫事件保持原参数。
    const native = !host.tribulation;
    const speed = native ? rules.nativeMiasmaSpeed : 24;
    for (const side of [-105, 0, 105]) {
      ops.zone(
        host.player.x + nx * (side ? 60 : 0) - ny * side,
        host.player.y + ny * (side ? 60 : 0) + nx * side,
        native ? 75 : 62,
        native ? rules.nativeMiasmaLife : 6,
        e.damage,
        STAGES[3].color,
        'boss-miasma',
        1.2 + (side ? 0.25 : 0),
        true,
      );
      const z = host.zones.at(-1)!;
      z.vx = -ny * Math.sign(side || 1) * speed;
      z.vy = nx * Math.sign(side || 1) * speed;
      if (native) z.settle = true;
    }
  } else if (stage === 4) {
    const count = Math.min(
      5,
      10 - countMatching(host.shots, (b) => b.bossMotion?.kind === 'memory'),
    );
    if (count <= 0) return;
    const trail = host.playerTrail.map((p) => ({ x: p.x, y: p.y }));
    // 足迹不足 2 点时，以冥主到修士连线上的点代替。
    const source =
      trail.length >= 2
        ? trail
        : [
            { x: e.x, y: e.y },
            { x: host.player.x, y: host.player.y },
          ];
    for (let i = 0; i < count; i++) {
      // 从最旧足迹起，均匀取 5 个点（不含最新一点）。
      const t = (i / 5) * (source.length - 1);
      const a = source[Math.floor(t)],
        z = source[Math.min(source.length - 1, Math.floor(t) + 1)];
      const f = t - Math.floor(t);
      const spawn = { x: a.x + (z.x - a.x) * f, y: a.y + (z.y - a.y) * f };
      const shot = ops.hostileShot(e, nx, ny, rules.memorySpeed, e.damage * 0.6);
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
    if (countMatching(host.shots, (b) => b.bossMotion?.kind === 'star') >= 10) return;
    for (let i = 0; i < count; i++) {
      const shot = ops.hostileShot(e, 1, 0, 220, e.damage * 0.85);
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

export function updateBossSummon(host: BossCombatHost, e: Enemy, dt: number) {
  const state = e.bossSummon!;
  const chargeSpan = BOSS_MECHANICS.wolfWindup + BOSS_MECHANICS.wolfDash;
  const before = state.round ?? state.age % (BOSS_MECHANICS.wolfFlank + chargeSpan);
  state.age += dt;
  e.flash = Math.max(0, e.flash - dt);
  const owner = host.enemies.find((b) => b.id === e.summonedBy && !b.dead);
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
    anchorHeart(host, e);
    return;
  }
  state.round = before + dt;
  if (state.round < BOSS_MECHANICS.wolfFlank) {
    const angle = Math.atan2(host.player.y - owner.y, host.player.x - owner.x);
    const [tx, ty] =
      state.slot !== undefined
        ? [
            host.player.x +
              Math.cos(angle + (state.slot / BOSS_MECHANICS.soldierCount) * TAU) *
                BOSS_MECHANICS.soldierRing,
            host.player.y +
              Math.sin(angle + (state.slot / BOSS_MECHANICS.soldierCount) * TAU) *
                BOSS_MECHANICS.soldierRing,
          ]
        : [
            host.player.x - Math.sin(angle) * state.side * 145,
            host.player.y + Math.cos(angle) * state.side * 145,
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
      const d = distance(e, host.player) || 1;
      e.dx = (host.player.x - e.x) / d;
      e.dy = (host.player.y - e.y) / d;
    }
    const travel =
      (Math.min(BOSS_MECHANICS.wolfDash, previous) - Math.min(BOSS_MECHANICS.wolfDash, e.charge)) *
      380;
    e.x += e.dx * travel;
    e.y += e.dy * travel;
    if (e.charge <= BOSS_MECHANICS.wolfDash && distance(e, host.player) < e.radius + 13)
      host.hurtPlayer(e.damage, false, false, contactDamageSource(e, host));
    if (e.charge === 0) state.round = 0;
  }
}

export function anchorHeart(host: BossCombatHost, e: Enemy) {
  // 木心扎根于藤圈中心，不受击退与牵引影响。
  const root = host.zones.find((z) => z.sourceId === e.id);
  if (!root) return;
  e.x = root.x;
  e.y = root.y;
}

export function anchorHearts(host: BossCombatHost) {
  for (const e of host.enemies) if (!e.dead && e.bossSummon?.kind === 'heart') anchorHeart(host, e);
}
