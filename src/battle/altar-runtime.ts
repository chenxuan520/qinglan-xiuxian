import { ALTARS } from './altars.ts';
import { STAGES, TAU } from '../core/data.ts';
import { lifespanInfo } from '../core/progress.ts';
import type { Game } from './game.ts';
import type { Enemy, Point, Weapon } from './game-types.ts';

type AltarHost = Pick<
  Game,
  | 'save'
  | 'state'
  | 'stage'
  | 'stageDuration'
  | 'time'
  | 'player'
  | 'enemies'
  | 'effects'
  | 'weapons'
  | 'altar'
  | 'cacheChallenge'
  | 'tribulation'
  | 'isFinalTrial'
  | 'bossSpawned'
  | 'expired'
  | 'elapsedYears'
  | 'corroded'
  | 'altarHealthScale'
  | 'altarSavedAt'
>;

export interface AltarOps {
  random(): number;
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
  heal(amount: number): void;
  hitEnemy(enemy: Enemy, damage: number, crit: boolean, source: string): void;
  weaponHitDamage(weapon: Weapon, includeCombo?: boolean): number;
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
  pause(): void;
  resume(): void;
  announce(message: string): void;
  onEvent(name: string): void;
  maxHealth(): number;
}

const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

export function altarCostYears(host: AltarHost): number {
  const limit = lifespanInfo(host.save).limit;
  return Number.isFinite(limit) ? Math.round(limit * 2) / 10 : 0;
}

export function canAcceptAltar(host: AltarHost): boolean {
  return (
    host.state === 'paused' &&
    host.altar?.phase === 'prompt' &&
    !host.save.autoplay &&
    !host.tribulation &&
    !host.bossSpawned &&
    host.player.hp > 0 &&
    !host.expired &&
    (host.altar.kind !== 'wood' ||
      host.save.age + altarCostYears(host) < lifespanInfo(host.save).limit)
  );
}

export function acceptAltar(host: AltarHost, ops: AltarOps): boolean {
  const a = host.altar;
  if (!a || !canAcceptAltar(host)) return false;
  a.phase = 'accepted';
  const until = (seconds: number) => Math.min(host.stageDuration, host.time + seconds);
  const altarColor = STAGES[host.stage].color;
  ops.effect(a.x, a.y, 0.4, 45, altarColor, 'altar-collapse');
  ops.effect(host.player.x, host.player.y, 0.5, 220, altarColor, 'altar-pulse');
  switch (a.kind) {
    case 'wood':
      host.save.age += altarCostYears(host);
      if (host.elapsedYears !== undefined) host.elapsedYears += altarCostYears(host);
      ops.heal(host.player.maxHp);
      a.regenUntil = until(20);
      break;
    case 'fire':
      host.player.hp = Math.max(1, host.player.hp - Math.floor(host.player.hp * 0.3));
      ops.effect(host.player.x, host.player.y, 0.6, 700, '#f08a4b', 'altar-firewave');
      for (const e of [...host.enemies])
        if (!e.dead && !e.boss) {
          if (host.effects.length < 200) ops.effect(e.x, e.y, 0.35, 22, '#f08a4b', 'impact');
          ops.hitEnemy(
            e,
            e.maxHp * (e.elite || e.bossSummon?.kind === 'heart' ? 0.15 : 0.5),
            false,
            'altar',
          );
        }
      break;
    case 'ice':
      for (const e of host.enemies) if (!e.dead && !e.boss) e.frozenUntil = until(8);
      a.slowUntil = until(20);
      break;
    case 'poison':
      a.damageUntil = until(30);
      host.corroded = Math.max(host.corroded, a.damageUntil - host.time);
      break;
    case 'soul':
      a.deathUntil = until(30);
      host.altarHealthScale = 0.8;
      host.player.maxHp = Math.max(1, ops.maxHealth());
      host.player.hp = Math.min(host.player.hp, host.player.maxHp);
      break;
    case 'thunder':
      a.thunderUntil = until(30);
      a.nextThunderAt = host.time + 2;
      a.nextBacklashAt = host.time + 6;
      break;
  }
  ops.announce(`${ALTARS[host.stage].name} · 已献祭`);
  ops.resume();
  ops.onEvent('altar');
  return true;
}

export function leaveAltar(host: AltarHost, ops: AltarOps): void {
  if (host.state !== 'paused' || host.altar?.phase !== 'prompt') return;
  host.altar.phase = 'offered';
  host.altar.left = false;
  ops.resume();
  ops.onEvent('altar');
}

export function preserveAltarLife(host: AltarHost, ops: AltarOps): void {
  if (host.player.hp <= 0 && (host.altar?.deathUntil ?? 0) > host.time && !host.expired) {
    host.player.hp = 1;
    if (host.time - host.altarSavedAt >= 0.6)
      ops.effect(host.player.x, host.player.y - 58, 0.9, 0, STAGES[4].color, 'text', '借命');
    host.altarSavedAt = host.time;
  }
}

export function updateAltarEffects(host: AltarHost, ops: AltarOps, dt: number): void {
  const a = host.altar;
  if (!a || a.phase !== 'accepted') return;
  const healingTime = Math.min(dt, Math.max(0, a.regenUntil - (host.time - dt)));
  if (healingTime > 0) ops.heal(host.player.maxHp * 0.02 * healingTime);
  if (a.kind !== 'thunder') return;
  while (a.nextThunderAt <= Math.min(host.time, a.thunderUntil) + 1e-8) {
    a.nextThunderAt += 2;
    const targets = host.enemies.filter(
      (e) => !e.dead && !e.boss && distance(e, host.player) <= 600,
    );
    const starter = host.weapons[0];
    const damage = ops.weaponHitDamage(starter) * 5;
    for (let i = 0; i < 3 && targets.length; i++) {
      const [e] = targets.splice(Math.floor(ops.random() * targets.length), 1);
      ops.effect(e.x, e.y, 0.35, 30, STAGES[5].color, 'lightning');
      ops.hitEnemy(e, damage, false, 'altar');
    }
  }
  while (a.nextBacklashAt <= Math.min(host.time, a.thunderUntil) + 1e-8) {
    a.nextBacklashAt += 6;
    // 不让最后一道预警越过妖王登场；其余落雷的伤害/预警保持一致。
    const life = Math.min(0.15, host.stageDuration - host.time - 1);
    if (life > 0)
      ops.zone(
        host.player.x,
        host.player.y,
        60,
        life,
        host.player.maxHp * 0.15,
        STAGES[5].color,
        'blast',
        1,
        true,
      );
  }
}

export function updateAltar(host: AltarHost, ops: AltarOps, dt: number): void {
  const a = host.altar;
  if (
    !a ||
    host.tribulation ||
    host.isFinalTrial ||
    host.state !== 'playing' ||
    host.player.hp <= 0
  )
    return;
  const latest = host.stageDuration - 60;
  if (a.phase === 'pending' && host.time >= a.spawnAt) {
    if (host.bossSpawned || (host.time > latest + 1e-8 && host.time - dt > a.spawnAt + 1e-8))
      a.phase = 'gone';
    else if (!['offered', 'active'].includes(host.cacheChallenge?.phase ?? '')) {
      const angle = ops.random() * TAU;
      const radius = 300 + ops.random() * 150;
      a.x = host.player.x + Math.cos(angle) * radius;
      a.y = host.player.y + Math.sin(angle) * radius;
      a.expiresAt = Math.min(host.time, latest) + 30;
      a.phase = 'offered';
      ops.announce(`${STAGES[host.stage].name} · ${ALTARS[host.stage].name} 现世`);
      ops.onEvent('altar');
    }
  }
  if (a.phase !== 'offered') return;
  if (host.time >= a.expiresAt || host.bossSpawned) {
    a.phase = 'gone';
    ops.announce(`${ALTARS[host.stage].name}隐去`);
    ops.onEvent('altar');
    return;
  }
  const nearby = distance(a, host.player) <= 70;
  if (!nearby) a.left = true;
  else if (a.left) {
    a.left = false;
    if (!host.save.autoplay) {
      a.phase = 'prompt';
      ops.pause();
      ops.onEvent('altar');
    }
  }
}
