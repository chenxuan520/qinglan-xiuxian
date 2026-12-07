import { CACHE_CHALLENGE, REGION_ENCOUNTERS, STAGES } from '../core/data.ts';
import type { Game } from './game.ts';
import type { Enemy, Point } from './game-types.ts';

type CacheHost = Pick<
  Game,
  | 'state'
  | 'stage'
  | 'time'
  | 'player'
  | 'enemies'
  | 'cacheChallenge'
  | 'input'
  | 'tribulation'
  | 'isFinalTrial'
  | 'bossSpawned'
  | 'nextElite'
  | 'pickups'
>;

export interface CacheOps {
  spawnEnemy(type: number, elite: boolean, boss: boolean, at: Point): Enemy;
  announce(message: string): void;
  onEvent(name: string): void;
  getCacheApproachStartedAt(): number | null;
  setCacheApproachStartedAt(value: number | null): void;
  beginCacheChallenge(): boolean;
}

const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
function countMatching<T>(items: T[], matches: (item: T) => boolean) {
  let count = 0;
  for (const item of items) if (matches(item)) count++;
  return count;
}

export function cacheNearby(host: CacheHost): boolean {
  const c = host.cacheChallenge;
  return (
    !!c &&
    c.phase === 'offered' &&
    host.time < c.deadline &&
    distance(c, host.player) <= CACHE_CHALLENGE.approach
  );
}

export function cacheApproachProgress(host: CacheHost, ops: CacheOps): number {
  const startedAt = ops.getCacheApproachStartedAt();
  return cacheNearby(host) && startedAt !== null
    ? Math.min(1, Math.max(0, host.time - startedAt) / CACHE_CHALLENGE.holdSeconds)
    : 0;
}

export function beginCacheChallenge(host: CacheHost, ops: CacheOps): boolean {
  const c = host.cacheChallenge;
  if (
    host.state !== 'playing' ||
    host.player.hp <= 0 ||
    !cacheNearby(host) ||
    !c ||
    countMatching(
      host.enemies,
      (e) => !e.dead && e.elite && !e.boss && e.bossSummon?.kind !== 'heart',
    ) > 2
  )
    return false;
  c.phase = 'active';
  ops.setCacheApproachStartedAt(null);
  c.deadline = Math.min(
    host.time + CACHE_CHALLENGE.fightSeconds,
    STAGES[host.stage].minutes * 60 - 12,
  );
  const d = distance(c, host.player) || 1;
  const nx = distance(c, host.player) > 1 ? (c.x - host.player.x) / d : 1;
  const ny = distance(c, host.player) > 1 ? (c.y - host.player.y) / d : 0;
  c.guardians = REGION_ENCOUNTERS[host.stage].guardians.map((type, i) => {
    const side = i ? 90 : -90;
    const e = ops.spawnEnemy(type, true, false, {
      x: c.x + nx * 110 - ny * side,
      y: c.y + ny * 110 + nx * side,
    });
    e.hp = e.maxHp *= 0.7;
    e.cacheGuardian = true;
    return e.id;
  });
  host.nextElite = Math.max(host.nextElite, host.time + 12);
  ops.announce(`${REGION_ENCOUNTERS[host.stage].name} · 击败两名守匣精英`);
  ops.onEvent('cache');
  return true;
}

export function updateCacheChallenge(host: CacheHost, ops: CacheOps): void {
  if (host.tribulation || host.isFinalTrial || host.state !== 'playing' || host.player.hp <= 0)
    return;
  const duration = STAGES[host.stage].minutes * 60;
  if (
    !host.cacheChallenge &&
    host.time >= duration * CACHE_CHALLENGE.offerAt &&
    host.time < duration * CACHE_CHALLENGE.offerAt + CACHE_CHALLENGE.offerSeconds &&
    !host.bossSpawned
  ) {
    const norm = Math.hypot(host.input.x, host.input.y);
    host.cacheChallenge = {
      x: host.player.x + (norm ? host.input.x / norm : 1) * 280,
      y: host.player.y + (norm ? host.input.y / norm : 0) * 280,
      phase: 'offered',
      deadline: Math.min(host.time + CACHE_CHALLENGE.offerSeconds, duration - 60),
      guardians: [],
    };
    ops.announce('守匣灵阵出现 · 入阵停留片刻即可开阵');
    ops.onEvent('cache');
  }
  const c = host.cacheChallenge;
  if (!c || !['offered', 'active'].includes(c.phase)) return;
  if (host.time >= c.deadline) {
    c.phase = 'expired';
    ops.setCacheApproachStartedAt(null);
    for (const e of host.enemies) if (e.cacheGuardian) e.dead = true;
    ops.announce('守匣灵阵散去 · 继续历练');
    ops.onEvent('cache');
  } else if (c.phase === 'offered') {
    if (
      !cacheNearby(host) ||
      countMatching(
        host.enemies,
        (e) => !e.dead && e.elite && !e.boss && e.bossSummon?.kind !== 'heart',
      ) > 2
    )
      ops.setCacheApproachStartedAt(null);
    else {
      if (ops.getCacheApproachStartedAt() === null) ops.setCacheApproachStartedAt(host.time);
      if (cacheApproachProgress(host, ops) >= 1) ops.beginCacheChallenge();
    }
  } else if (
    c.phase === 'active' &&
    c.guardians.every((id) => !host.enemies.some((e) => e.id === id && !e.dead))
  ) {
    c.phase = 'cleared';
    for (const e of host.enemies) if (e.cacheGuardian) e.dead = true;
    host.pickups.push({ x: c.x, y: c.y, kind: 'chest', value: 1, pull: false });
    ops.announce('守匣挑战完成 · 炼器宝匣已解封');
    ops.onEvent('cache');
  }
}
