import { FINAL_TRIAL_STAGE, MAX_PASSIVE_LEVEL } from '../core/data.ts';
import { realmInfo, type SaveData } from '../core/progress.ts';
import { effectiveMasteryLevel } from '../town/mortal.ts';
import type { Enemy, Point, Shot, Zone } from './game-types.ts';
import {
  SECT_ARTS,
  SECT_ART_BLOOD_HALF_WIDTH,
  SECT_ART_BLOOD_LENGTH,
  SECT_ART_BONE_COUNTER_RADIUS,
  SECT_ART_BOSS_CAP,
  SECT_ART_CURSE_CHAIN_RADIUS,
  SECT_ART_FORBIDDEN_CROSS_HALF_WIDTH,
  SECT_ART_FORBIDDEN_CROSS_LENGTH,
  SECT_ART_FORBIDDEN_HALF_WIDTH,
  SECT_ART_FORBIDDEN_LENGTH,
  SECT_ART_GROUND_OFFSET_MAX,
  SECT_ART_GROUND_SEARCH_RANGE,
  SECT_ART_GUARD_FINISH_RADIUS,
  SECT_ART_INITIAL_COOLDOWN,
  SECT_ART_MAGNET_STRIKE_RANGE,
  SECT_ART_PERFECT_MASTERY,
  SECT_ART_SNAPSHOT_MAX_RADIUS,
  SECT_ART_SPIRIT_CHAIN_RANGE,
  SECT_ART_SPLASH_RADIUS,
  SECT_ART_TARGET_RADIUS,
  SECT_ART_UNLOCK_MASTERY,
  sectArtCooldown,
  sectArtDuration,
  sectArtInfo,
} from './sect-art-data.ts';

export interface SectArtState {
  id: string;
  mastery: number;
  cooldown: number;
  cooldownMax: number;
  activeLeft: number;
  duration: number;
  x: number;
  y: number;
  radius: number;
  tickTimer: number;
  step: number;
  targets: number[];
  stacks: number;
  shield: number;
  shieldMax: number;
  countered: boolean;
  angle: number;
}

export interface SectArtHost {
  save: SaveData;
  player: { x: number; y: number; hp: number; maxHp: number };
  enemies: Enemy[];
  shots: Shot[];
  zones: Zone[];
  passives: Record<string, number>;
  time: number;
  tribulation: number;
  random(): number;
  sectArt: SectArtState | null;
  stats: { damage: number; eliteDamage: number; criticalDamage: number };
  onEvent(name: string): void;
  announce(message: string): void;
  hitEnemy(e: Enemy, damage: number, crit: boolean, source: string): void;
}

export interface SectArtOps {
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
  title(text: string, color: string): void;
  heal(amount: number): void;
  curseBurstAllowed(id: number, time: number): boolean;
}

const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
const BASE_TICK = 0.5;

function pointSegmentDistance(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x,
    dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  const t = len2 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2)) : 0;
  return Math.hypot(p.x - (a.x + dx * t), p.y - (a.y + dy * t));
}

function powerLowHpMultiplier(e: Enemy): number {
  return e.hp / e.maxHp < 0.4 ? 1.35 : 1;
}

function frenzyMultiplier(host: SectArtHost): number {
  return 1 + Math.min(0.45, Math.max(0, 1 - host.player.hp / host.player.maxHp) * 0.6);
}

export function cloneSectArt(art: SectArtState): SectArtState {
  return { ...art, targets: [...art.targets] };
}

export function sectArtRealm(host: SectArtHost): number {
  return realmInfo(host.save.cultivation, host.save.completed.includes(FINAL_TRIAL_STAGE)).step;
}

export function sectArtBasePower(host: SectArtHost): number {
  return (22 + sectArtRealm(host) * 1.2) * host.stats.damage;
}

export function sectArtBossCapped(host: SectArtHost, e: Enemy, damage: number): number {
  if (!e.boss) return damage;
  return Math.min(damage, (e.maxHp * SECT_ART_BOSS_CAP) / Math.max(1, host.stats.eliteDamage));
}

export function syncSectArtUnlock(host: SectArtHost, announce = false): void {
  if (host.tribulation > 0) {
    host.sectArt = null;
    return;
  }
  const member = host.save.mortal.member;
  if (!member) {
    host.sectArt = null;
    return;
  }
  const mastery = effectiveMasteryLevel(host.save, member.id);
  const passiveLevel = host.passives[member.id] || 0;
  if (mastery < SECT_ART_UNLOCK_MASTERY || passiveLevel < MAX_PASSIVE_LEVEL) {
    host.sectArt = null;
    return;
  }
  const art = host.sectArt;
  if (art && art.id === member.id) {
    // 精研阶数只影响下一轮蓄势与外观；不改写当前蓄势总时长，避免首轮进度跳变。
    art.mastery = mastery;
    return;
  }
  const def = sectArtInfo(member.id);
  if (!def) {
    host.sectArt = null;
    return;
  }
  host.sectArt = {
    id: def.id,
    mastery,
    cooldown: SECT_ART_INITIAL_COOLDOWN,
    cooldownMax: SECT_ART_INITIAL_COOLDOWN,
    activeLeft: 0,
    duration: sectArtDuration(mastery),
    x: host.player.x,
    y: host.player.y,
    radius: def.radius,
    tickTimer: 0,
    step: 0,
    targets: [],
    stacks: 0,
    shield: 0,
    shieldMax: 0,
    countered: false,
    angle: 0,
  };
  if (announce) host.announce(`功法大成 · ${def.name}`);
}

function living(host: SectArtHost): Enemy[] {
  return host.enemies.filter((e) => !e.dead && e.hp > 0);
}

function within(e: Enemy, at: Point, range: number): boolean {
  return distance(e, at) <= range;
}

function nearest(host: SectArtHost, at: Point, range: number, exclude = new Set<number>()) {
  let best: Enemy | undefined;
  let bestD = range;
  for (const e of living(host)) {
    if (exclude.has(e.id) || e.illusionOf !== undefined) continue;
    const d = distance(e, at);
    if (d < bestD) {
      bestD = d;
      best = e;
    }
  }
  return best;
}

function nearestStrong(host: SectArtHost, at: Point, range: number): Enemy | undefined {
  const strong = living(host)
    .filter((e) => e.illusionOf === undefined && (e.boss || e.elite))
    .sort((a, b) => distance(a, at) - distance(b, at))[0];
  if (strong && distance(strong, at) <= range) return strong;
  return nearest(host, at, range);
}

function nearestByDistance(host: SectArtHost, at: Point, count: number, range = Infinity): Enemy[] {
  return living(host)
    .filter((e) => e.illusionOf === undefined && distance(e, at) <= range)
    .sort((a, b) => distance(a, at) - distance(b, at))
    .slice(0, count);
}

function highestHp(host: SectArtHost, at: Point, range: number): Enemy | undefined {
  let best: Enemy | undefined;
  for (const e of living(host)) {
    if (e.illusionOf !== undefined || distance(e, at) > range) continue;
    if (!best || e.hp > best.hp) best = e;
  }
  return best;
}

function strongTargets(host: SectArtHost, at: Point, range: number, count: number): Enemy[] {
  return living(host)
    .filter((e) => e.illusionOf === undefined && distance(e, at) <= range)
    .sort((a, b) => {
      const rank = (e: Enemy) => (e.boss ? 0 : e.elite ? 1 : 2);
      const byRank = rank(a) - rank(b);
      if (byRank) return byRank;
      return distance(a, at) - distance(b, at);
    })
    .slice(0, count);
}

function targetsAlive(host: SectArtHost, art: SectArtState): Enemy[] {
  return art.targets
    .map((id) => host.enemies.find((e) => e.id === id && !e.dead && e.hp > 0))
    .filter((e): e is Enemy => !!e);
}

function hit(host: SectArtHost, e: Enemy, damage: number, crit: boolean, art: SectArtState) {
  const scaled = crit && art.id === 'crit' ? damage * host.stats.criticalDamage : damage;
  host.hitEnemy(e, sectArtBossCapped(host, e, scaled), crit, `sect:${art.id}`);
}

function areaHit(
  host: SectArtHost,
  at: Point,
  range: number,
  damage: number,
  art: SectArtState,
  exclude?: Set<number>,
) {
  for (const e of living(host))
    if (!exclude?.has(e.id) && within(e, at, range + e.radius)) hit(host, e, damage, false, art);
}

function placeArt(host: SectArtHost, art: SectArtState): void {
  const def = sectArtInfo(art.id)!;
  art.radius = def.radius;
  if (def.placement === 'ground') {
    // 落点取玩家指向最近强敌的中点，且距玩家偏移不超过 140px，保证大阵同时包住玩家与目标。
    const target = nearestStrong(host, host.player, SECT_ART_GROUND_SEARCH_RANGE);
    if (target) {
      const dx = target.x - host.player.x;
      const dy = target.y - host.player.y;
      const d = Math.hypot(dx, dy) || 1;
      const offset = Math.min(SECT_ART_GROUND_OFFSET_MAX, d / 2);
      art.x = host.player.x + (dx / d) * offset;
      art.y = host.player.y + (dy / d) * offset;
    } else {
      art.x = host.player.x;
      art.y = host.player.y;
    }
  } else {
    art.x = host.player.x;
    art.y = host.player.y;
  }
}

function startArt(host: SectArtHost, ops: SectArtOps): void {
  const art = host.sectArt!;
  const def = sectArtInfo(art.id)!;
  art.duration = sectArtDuration(art.mastery);
  art.activeLeft = art.duration;
  art.tickTimer = 0;
  art.step = 0;
  art.targets = [];
  art.stacks = 0;
  art.countered = false;
  art.shield = 0;
  art.shieldMax = 0;
  art.angle = 0;
  placeArt(host, art);
  if (def.placement === 'aura') {
    art.x = host.player.x;
    art.y = host.player.y;
  }
  if (art.id === 'crit' || art.id === 'curse') {
    art.targets = strongTargets(
      host,
      host.player,
      SECT_ART_TARGET_RADIUS,
      art.id === 'curse' ? 8 : 3,
    ).map((e) => e.id);
  }
  if (art.id === 'soul')
    art.targets = strongTargets(host, host.player, SECT_ART_TARGET_RADIUS, 3).map((e) => e.id);
  if (art.id === 'guard') {
    art.shield = host.player.maxHp * 0.08;
    art.shieldMax = art.shield;
    host.shots = host.shots.filter(
      (b) => !(b.kind === 'hostile' && !b.bossMotion && distance(b, host.player) <= art.radius),
    );
    for (const e of living(host))
      if (!e.boss && distance(e, host.player) <= art.radius + e.radius) {
        const d = distance(e, host.player) || 1;
        e.x += ((e.x - host.player.x) / d) * 26;
        e.y += ((e.y - host.player.y) / d) * 26;
      }
  }
  if (art.id === 'duration') {
    for (const z of host.zones)
      if (!z.hostile && z.life > 0) {
        z.life += 1;
        z.maxLife = Math.max(z.maxLife, z.life);
      }
  }
  if (art.id === 'haste' || art.id === 'frenzy' || art.id === 'forbidden' || art.id === 'power') {
    // 运转类没有开场爆发，仅给出阵。
  }
  ops.effect(art.x, art.y, 0.45, art.radius, def.color, 'sect-opening');
  ops.title(def.name, def.color);
  host.onEvent('sectArt');
}

function launchShuttle(
  host: SectArtHost,
  art: SectArtState,
  ops: SectArtOps,
  ignoreCap = false,
): boolean {
  if (!ignoreCap && art.stacks >= 14) return false;
  const target = nearest(host, host.player, SECT_ART_MAGNET_STRIKE_RANGE);
  if (!target) return false;
  art.stacks++;
  ops.effect(
    host.player.x,
    host.player.y,
    0.18,
    0,
    art.id === 'magnet' ? '#bfe6d2' : '#e8d69c',
    'sect-shuttle',
    undefined,
    target.x,
    target.y,
  );
  hit(host, target, sectArtBasePower(host) * 0.65, false, art);
  return true;
}

function tickArt(host: SectArtHost, art: SectArtState, ops: SectArtOps): void {
  const base = sectArtBasePower(host);
  const def = sectArtInfo(art.id)!;
  switch (art.id) {
    case 'power':
      for (const e of living(host))
        if (within(e, art, art.radius + e.radius))
          hit(host, e, base * 0.45 * powerLowHpMultiplier(e), false, art);
      break;
    case 'haste': {
      const pool = living(host).filter(
        (e) => e.illusionOf === undefined && distance(e, host.player) <= SECT_ART_TARGET_RADIUS,
      );
      const target = pool.length ? pool[Math.floor(host.random() * pool.length)] : undefined;
      if (target) {
        hit(host, target, base * 0.75, false, art);
        areaHit(host, target, SECT_ART_SPLASH_RADIUS, base * 0.75, art, new Set([target.id]));
        ops.effect(target.x, target.y, 0.4, SECT_ART_SPLASH_RADIUS, def.color, 'sect-starbeam');
      }
      break;
    }
    case 'area':
      for (const e of living(host))
        if (!e.boss && within(e, art, art.radius + e.radius)) {
          const d = distance(e, art) || 1;
          e.x += ((art.x - e.x) / d) * 55 * BASE_TICK;
          e.y += ((art.y - e.y) / d) * 55 * BASE_TICK;
        }
      areaHit(host, art, art.radius, base * 0.4, art);
      break;
    case 'duration':
      ops.heal(host.player.maxHp * 0.0035);
      areaHit(host, art, art.radius, base * 0.3, art);
      for (const e of living(host))
        if (within(e, art, art.radius + e.radius)) e.slow = Math.max(e.slow, 0.6);
      break;
    case 'crit':
      for (const e of targetsAlive(host, art)) {
        ops.effect(
          host.player.x,
          host.player.y,
          0.18,
          0,
          def.color,
          'sect-mirror',
          undefined,
          e.x,
          e.y,
        );
        hit(host, e, base * 0.85, true, art);
      }
      break;
    case 'magnet':
      launchShuttle(host, art, ops);
      break;
    case 'spirit': {
      const target = nearestStrong(host, host.player, SECT_ART_TARGET_RADIUS);
      if (target) {
        hit(host, target, base * 0.85, false, art);
        ops.effect(target.x, target.y, 0.4, SECT_ART_SPLASH_RADIUS, def.color, 'sect-thunder');
        const chain = living(host)
          .filter(
            (e) =>
              e.id !== target.id &&
              e.illusionOf === undefined &&
              distance(e, target) <= SECT_ART_SPIRIT_CHAIN_RANGE,
          )
          .sort((a, b) => distance(a, target) - distance(b, target))
          .slice(0, 2);
        for (const e of chain) {
          hit(host, e, base * 0.55, false, art);
          ops.effect(target.x, target.y, 0.35, 0, def.color, 'sect-chain', undefined, e.x, e.y);
        }
      }
      break;
    }
    case 'blood':
      areaHit(host, art, art.radius, base * 0.38, art);
      break;
    case 'frenzy':
      areaHit(host, art, art.radius, base * 0.42 * frenzyMultiplier(host), art);
      break;
    case 'abyss':
      for (const e of living(host))
        if (within(e, art, art.radius + e.radius)) {
          const mult = e.slow > 0 ? 1.15 : 1;
          hit(host, e, base * 0.42 * mult, false, art);
          e.slow = Math.max(e.slow, 1.6);
        }
      break;
    case 'bone': {
      const targets = nearestByDistance(host, host.player, 3, 620);
      for (const e of targets) {
        hit(host, e, base * 0.55, false, art);
        ops.effect(
          host.player.x,
          host.player.y,
          0.2,
          0,
          def.color,
          'sect-spear',
          undefined,
          e.x,
          e.y,
        );
      }
      break;
    }
    case 'devour': {
      let healed = 0;
      let stacked = false;
      for (const e of living(host))
        if (within(e, art, art.radius + e.radius)) {
          const before = e.hp;
          hit(host, e, base * 0.45, false, art);
          healed += Math.max(0, before - Math.max(0, e.hp));
          if (e.boss || e.elite) stacked = true;
        }
      if (healed > 0) ops.heal(Math.min(host.player.maxHp * 0.0035, healed * 0.05));
      if (stacked) art.stacks = Math.min(12, art.stacks + 1);
      break;
    }
    case 'soul':
      for (const e of targetsAlive(host, art)) e.slow = Math.max(e.slow, 0.6);
      break;
    case 'forbidden': {
      const target = nearestStrong(host, host.player, SECT_ART_FORBIDDEN_LENGTH);
      if (target) {
        const angle = Math.atan2(target.y - host.player.y, target.x - host.player.x);
        const end = {
          x: host.player.x + Math.cos(angle) * SECT_ART_FORBIDDEN_LENGTH,
          y: host.player.y + Math.sin(angle) * SECT_ART_FORBIDDEN_LENGTH,
        };
        for (const e of living(host))
          if (pointSegmentDistance(e, host.player, end) <= SECT_ART_FORBIDDEN_HALF_WIDTH + e.radius)
            hit(host, e, base * 0.85, false, art);
        ops.effect(
          host.player.x,
          host.player.y,
          0.35,
          SECT_ART_FORBIDDEN_HALF_WIDTH,
          def.color,
          'sect-arc',
          undefined,
          end.x,
          end.y,
        );
      }
      break;
    }
    case 'guard':
      break;
  }
}

function finishArt(host: SectArtHost, art: SectArtState, ops: SectArtOps): void {
  const base = sectArtBasePower(host);
  const def = sectArtInfo(art.id)!;
  switch (art.id) {
    case 'power':
      for (const e of living(host))
        if (within(e, art, art.radius + e.radius))
          hit(host, e, base * 2.6 * powerLowHpMultiplier(e), false, art);
      ops.effect(art.x, art.y, 0.5, art.radius, def.color, 'sect-finisher', art.id);
      break;
    case 'haste':
      for (const e of nearestByDistance(host, host.player, 3, SECT_ART_TARGET_RADIUS)) {
        hit(host, e, base * 1.6, false, art);
        ops.effect(e.x, e.y, 0.4, SECT_ART_SPLASH_RADIUS, def.color, 'sect-starbeam');
      }
      break;
    case 'area': {
      areaHit(host, art, art.radius, base * 2.2, art);
      for (const e of living(host))
        if (!e.boss && within(e, art, art.radius + e.radius)) {
          const d = distance(e, art) || 1;
          e.x += ((e.x - art.x) / d) * 30;
          e.y += ((e.y - art.y) / d) * 30;
        }
      ops.effect(art.x, art.y, 0.45, art.radius, def.color, 'sect-finisher', art.id);
      break;
    }
    case 'guard':
      areaHit(host, host.player, SECT_ART_GUARD_FINISH_RADIUS, base * 2.0, art);
      ops.effect(
        host.player.x,
        host.player.y,
        0.5,
        SECT_ART_GUARD_FINISH_RADIUS,
        def.color,
        'sect-finisher',
        art.id,
      );
      break;
    case 'duration':
      areaHit(host, art, art.radius, base * 1.4, art);
      ops.effect(host.player.x, host.player.y, 0.5, art.radius, def.color, 'sect-finisher', art.id);
      break;
    case 'crit':
      for (const e of targetsAlive(host, art)) {
        ops.effect(
          host.player.x,
          host.player.y,
          0.3,
          0,
          def.color,
          'sect-mirror',
          undefined,
          e.x,
          e.y,
        );
        hit(host, e, base * 1.8, true, art);
      }
      break;
    case 'magnet': {
      const targets = nearestByDistance(host, host.player, 6, SECT_ART_MAGNET_STRIKE_RANGE);
      for (const e of targets) {
        ops.effect(
          host.player.x,
          host.player.y,
          0.2,
          0,
          def.color,
          'sect-shuttle',
          undefined,
          e.x,
          e.y,
        );
        hit(host, e, base * 0.85, false, art);
      }
      break;
    }
    case 'spirit': {
      const targets = strongTargets(host, host.player, SECT_ART_TARGET_RADIUS, 3);
      if (targets.length === 3) {
        for (const e of targets) {
          const dmg = e.boss
            ? Math.min(base, (e.maxHp * SECT_ART_BOSS_CAP) / Math.max(1, host.stats.eliteDamage))
            : base;
          host.hitEnemy(e, dmg, false, `sect:${art.id}`);
          ops.effect(e.x, e.y, 0.4, SECT_ART_SPLASH_RADIUS, def.color, 'sect-thunder');
        }
      } else {
        const primary = highestHp(host, host.player, SECT_ART_TARGET_RADIUS) ?? targets[0];
        if (!primary) break;
        const plan: { e: Enemy; offset: number }[] = targets.map((e) => ({ e, offset: 0 }));
        const extra = 3 - targets.length;
        const offsets = extra === 2 ? [-36, 36] : [36];
        for (let i = 0; i < extra; i++) plan.push({ e: primary, offset: offsets[i] });
        const perBoss = new Map<number, number>();
        for (const h of plan) perBoss.set(h.e.id, (perBoss.get(h.e.id) ?? 0) + 1);
        for (const h of plan) {
          const dmg = h.e.boss
            ? Math.min(
                base,
                (h.e.maxHp * SECT_ART_BOSS_CAP) /
                  perBoss.get(h.e.id)! /
                  Math.max(1, host.stats.eliteDamage),
              )
            : base;
          host.hitEnemy(h.e, dmg, false, `sect:${art.id}`);
          ops.effect(
            h.e.x + h.offset,
            h.e.y,
            0.4,
            SECT_ART_SPLASH_RADIUS,
            def.color,
            'sect-thunder',
          );
        }
      }
      break;
    }
    case 'blood': {
      const target =
        strongTargets(host, host.player, SECT_ART_BLOOD_LENGTH, 1)[0] ??
        nearest(host, host.player, SECT_ART_BLOOD_LENGTH);
      if (target) {
        art.angle = Math.atan2(target.y - host.player.y, target.x - host.player.x);
        const dir = { x: Math.cos(art.angle), y: Math.sin(art.angle) };
        const end = {
          x: host.player.x + dir.x * SECT_ART_BLOOD_LENGTH,
          y: host.player.y + dir.y * SECT_ART_BLOOD_LENGTH,
        };
        for (const e of living(host)) {
          const t = Math.max(
            0,
            Math.min(
              SECT_ART_BLOOD_LENGTH,
              (e.x - host.player.x) * dir.x + (e.y - host.player.y) * dir.y,
            ),
          );
          const closest = { x: host.player.x + dir.x * t, y: host.player.y + dir.y * t };
          if (distance(e, closest) <= SECT_ART_BLOOD_HALF_WIDTH + e.radius)
            hit(host, e, base * 2.0 * (1 + art.stacks * 0.03), false, art);
        }
        ops.effect(
          host.player.x,
          host.player.y,
          0.45,
          SECT_ART_BLOOD_HALF_WIDTH,
          def.color,
          'sect-slash',
          undefined,
          end.x,
          end.y,
        );
      }
      break;
    }
    case 'frenzy':
      areaHit(host, art, art.radius, base * 1.8 * frenzyMultiplier(host), art);
      ops.effect(host.player.x, host.player.y, 0.5, art.radius, def.color, 'sect-finisher', art.id);
      break;
    case 'abyss':
      for (const e of living(host))
        if (within(e, art, art.radius + e.radius)) {
          const mult = e.slow > 0 ? 1.15 : 1;
          hit(host, e, base * 2.2 * mult, false, art);
          if (e.boss) e.slow = Math.max(e.slow, 2.0);
          else e.frozenUntil = Math.max(e.frozenUntil ?? 0, host.time + 1.5);
        }
      ops.effect(art.x, art.y, 0.5, art.radius, def.color, 'sect-finisher', art.id);
      break;
    case 'bone':
      if (!art.countered) {
        for (const e of strongTargets(host, host.player, 620, 8)) {
          hit(host, e, base * 0.55, false, art);
          ops.effect(
            host.player.x,
            host.player.y,
            0.2,
            0,
            def.color,
            'sect-spear',
            undefined,
            e.x,
            e.y,
          );
        }
        ops.effect(
          host.player.x,
          host.player.y,
          0.5,
          SECT_ART_BONE_COUNTER_RADIUS,
          def.color,
          'sect-finisher',
          art.id,
        );
      }
      break;
    case 'devour':
      areaHit(host, art, art.radius, base * 1.8 * (1 + art.stacks * 0.05), art);
      ops.effect(art.x, art.y, 0.5, art.radius, def.color, 'sect-finisher', art.id);
      break;
    case 'curse':
      for (const e of targetsAlive(host, art)) {
        hit(host, e, base * 1.6, false, art);
        ops.effect(e.x, e.y, 0.45, SECT_ART_CURSE_CHAIN_RADIUS, def.color, 'sect-finisher', art.id);
      }
      break;
    case 'soul':
      for (const e of targetsAlive(host, art)) {
        hit(host, e, base * 1.8, false, art);
        ops.effect(e.x, e.y, 0.45, e.radius + 24, def.color, 'sect-finisher', art.id);
      }
      break;
    case 'forbidden': {
      const target = highestHp(host, host.player, SECT_ART_FORBIDDEN_LENGTH);
      const center = target ? { x: target.x, y: target.y } : { x: host.player.x, y: host.player.y };
      const half = SECT_ART_FORBIDDEN_CROSS_LENGTH / 2;
      const horizontal = [
        { x: center.x - half, y: center.y },
        { x: center.x + half, y: center.y },
      ] as const;
      const vertical = [
        { x: center.x, y: center.y - half },
        { x: center.x, y: center.y + half },
      ] as const;
      const struck = new Set<number>();
      for (const e of living(host)) {
        if (struck.has(e.id)) continue;
        const near =
          pointSegmentDistance(e, horizontal[0], horizontal[1]) <=
            SECT_ART_FORBIDDEN_CROSS_HALF_WIDTH + e.radius ||
          pointSegmentDistance(e, vertical[0], vertical[1]) <=
            SECT_ART_FORBIDDEN_CROSS_HALF_WIDTH + e.radius;
        if (!near) continue;
        struck.add(e.id);
        hit(host, e, base * 2.2, false, art);
      }
      ops.effect(center.x, center.y, 0.5, half, def.color, 'sect-finisher', art.id);
      break;
    }
  }
}

export function updateSectArt(host: SectArtHost, dt: number, ops: SectArtOps): void {
  if (host.tribulation > 0) return;
  syncSectArtUnlock(host, false);
  const art = host.sectArt;
  if (!art) return;
  const def = sectArtInfo(art.id)!;
  if (art.activeLeft > 0) {
    art.activeLeft = Math.max(0, art.activeLeft - dt);
    if (def.placement === 'aura') {
      art.x = host.player.x;
      art.y = host.player.y;
    }
    if (
      art.targets.length === 0 &&
      (art.id === 'crit' || art.id === 'curse' || art.id === 'soul')
    ) {
      art.targets = strongTargets(
        host,
        host.player,
        SECT_ART_TARGET_RADIUS,
        art.id === 'curse' ? 8 : 3,
      ).map((e) => e.id);
    }
    art.tickTimer += dt;
    const interval = tickInterval(art);
    while (art.tickTimer >= interval && art.activeLeft > 0) {
      art.tickTimer -= interval;
      tickArt(host, art, ops);
    }
    if (art.activeLeft <= 0) {
      finishArt(host, art, ops);
      art.countered = false;
      art.targets = [];
      art.stacks = 0;
      art.shield = 0;
      art.angle = 0;
      art.cooldown = art.cooldownMax = sectArtCooldown(art.mastery);
    }
    return;
  }
  art.cooldown = Math.max(0, art.cooldown - dt);
  if (art.cooldown <= 0) startArt(host, ops);
}

function tickInterval(art: SectArtState): number {
  switch (art.id) {
    case 'power':
    case 'area':
    case 'abyss':
    case 'devour':
      return 0.5;
    case 'haste':
      return 0.65;
    case 'duration':
      return 0.5;
    case 'crit':
      return 1.0;
    case 'magnet':
      return 0.8;
    case 'spirit':
      return 0.8;
    case 'blood':
      return 0.65;
    case 'frenzy':
      return 0.45;
    case 'bone':
      return 0.7;
    case 'soul':
      return 0.5;
    case 'forbidden':
      return 0.9;
    default:
      return 0.5;
  }
}

export function sectArtStatModifiers(
  art: SectArtState | null,
  hpRatio: number,
  atMaxLevel = false,
) {
  const result = { damage: 1, cooldown: 1, speed: 1, xp: 1, armor: 1 };
  if (!art || art.activeLeft <= 0) return result;
  if (art.id === 'haste') result.cooldown = 0.85;
  if (art.id === 'frenzy') result.speed = 1.2;
  if (art.id === 'spirit') {
    if (atMaxLevel) result.damage = 1.08;
    else result.xp = 1.2;
  }
  if (art.id === 'forbidden') {
    result.damage = 1.12;
    if (hpRatio < 0.45) result.armor = 0.82;
  }
  return result;
}

export function sectArtCritChance(art: SectArtState | null, enemyId: number): number {
  if (!art || art.id !== 'crit' || !art.targets.includes(enemyId)) return 0;
  return 0.15;
}

export function sectArtEnemyDamageBonus(art: SectArtState | null, enemyId: number): number {
  if (!art || !art.targets.includes(enemyId)) return 1;
  if (art.id === 'curse') return 1.1;
  return 1;
}

export function onSectArtAfterEnemyHit(
  host: SectArtHost,
  enemy: Enemy,
  actualDamage: number,
  crit: boolean,
  source: string,
  ops: SectArtOps,
): void {
  const art = host.sectArt;
  if (!art || art.activeLeft <= 0) return;
  if (art.id === 'blood' && source !== 'altar' && source !== 'sect:blood')
    art.stacks = Math.min(20, art.stacks + 1);
  if (art.id === 'soul' && art.targets.includes(enemy.id) && source !== 'sect:soul') {
    const base = actualDamage * 0.12;
    for (const other of targetsAlive(host, art))
      if (other.id !== enemy.id) host.hitEnemy(other, base, false, 'sect:soul');
  }
  if (
    art.id === 'curse' &&
    crit &&
    art.targets.includes(enemy.id) &&
    ops.curseBurstAllowed(enemy.id, host.time)
  ) {
    const base = sectArtBasePower(host) * 0.65;
    for (const e of living(host))
      if (e.id !== enemy.id && distance(e, enemy) <= SECT_ART_CURSE_CHAIN_RADIUS + e.radius)
        host.hitEnemy(e, base, false, 'sect:curse');
    ops.effect(
      enemy.x,
      enemy.y,
      0.35,
      SECT_ART_CURSE_CHAIN_RADIUS,
      sectArtInfo(art.id)!.color,
      'sect-finisher',
      art.id,
    );
  }
}

export function onSectArtEnemyKill(host: SectArtHost, _enemy: Enemy): void {
  const art = host.sectArt;
  if (!art || art.activeLeft <= 0) return;
  if (art.id === 'blood') art.stacks = Math.min(20, art.stacks + 2);
  if (art.id === 'devour' && distance(_enemy, art) <= art.radius + _enemy.radius)
    art.stacks = Math.min(12, art.stacks + 2);
}

export function onSectArtPickup(host: SectArtHost, ops: SectArtOps): void {
  const art = host.sectArt;
  if (!art || art.activeLeft <= 0 || art.id !== 'magnet') return;
  launchShuttle(host, art, ops);
}

export function onSectArtPlayerHurt(
  host: SectArtHost,
  damage: number,
  ops: SectArtOps,
): { remainingDamage: number; absorbed: number } {
  const art = host.sectArt;
  if (!art || art.activeLeft <= 0) return { remainingDamage: damage, absorbed: 0 };
  if (art.id === 'guard' && art.shield > 0) {
    const absorbed = Math.min(art.shield, damage);
    art.shield -= absorbed;
    if (art.shield <= 0) {
      art.activeLeft = 0;
      finishArt(host, art, ops);
      art.targets = [];
      art.stacks = 0;
      art.angle = 0;
      art.cooldown = art.cooldownMax = sectArtCooldown(art.mastery);
    }
    return { remainingDamage: damage - absorbed, absorbed };
  }
  if (art.id === 'bone' && !art.countered && host.player.hp > damage) {
    art.countered = true;
    const base = sectArtBasePower(host);
    for (const e of living(host))
      if (distance(e, host.player) <= SECT_ART_BONE_COUNTER_RADIUS + e.radius)
        hit(host, e, base * 2.2, false, art);
    ops.effect(
      host.player.x,
      host.player.y,
      0.5,
      SECT_ART_BONE_COUNTER_RADIUS,
      sectArtInfo(art.id)!.color,
      'sect-finisher',
      art.id,
    );
  }
  return { remainingDamage: damage, absorbed: 0 };
}

export function validSectArtState(value: unknown, tribulation: boolean): boolean {
  if (value === undefined) return true;
  if (tribulation || !value || typeof value !== 'object') return false;
  const art = value as Partial<SectArtState>;
  if (typeof art.id !== 'string' || !SECT_ARTS.some((def) => def.id === art.id)) return false;
  const finite = (v: unknown) => typeof v === 'number' && Number.isFinite(v);
  const num = (v: unknown) => finite(v) && (v as number) >= 0;
  if (
    !Number.isInteger(art.mastery) ||
    (art.mastery as number) < SECT_ART_UNLOCK_MASTERY ||
    (art.mastery as number) > SECT_ART_PERFECT_MASTERY
  )
    return false;
  if (
    !num(art.cooldown) ||
    !num(art.cooldownMax) ||
    !num(art.activeLeft) ||
    !num(art.duration) ||
    !finite(art.x) ||
    !finite(art.y) ||
    !num(art.radius) ||
    !num(art.tickTimer) ||
    !num(art.step) ||
    !num(art.stacks) ||
    !num(art.shield) ||
    !num(art.shieldMax) ||
    typeof art.countered !== 'boolean'
  )
    return false;
  if (!Array.isArray(art.targets) || art.targets.length > 64) return false;
  if (!art.targets.every((id) => Number.isInteger(id) && (id as number) >= 0)) return false;
  if ((art.activeLeft as number) <= 0 && art.targets.length) return false;
  if (art.activeLeft! > art.duration!) return false;
  if (art.duration !== 4 && art.duration !== 5) return false;
  if ((art.radius as number) <= 0 || (art.radius as number) > SECT_ART_SNAPSHOT_MAX_RADIUS)
    return false;
  if ((art.cooldown as number) > 25 || (art.cooldownMax as number) > 25) return false;
  if ((art.tickTimer as number) > 2) return false;
  if ((art.shield as number) > (art.shieldMax as number)) return false;
  if ((art.shieldMax as number) > 1e7) return false;
  if ((art.stacks as number) > 64) return false;
  if ((art.step as number) > 64) return false;
  if (!finite(art.angle) || Math.abs(art.angle as number) > Math.PI * 2 + 0.1) return false;
  return true;
}
