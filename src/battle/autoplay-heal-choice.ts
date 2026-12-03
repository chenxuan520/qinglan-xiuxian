import { MAX_RUN_LEVEL } from '../core/data.ts';
import type { Game } from './game.ts';
import type { Pickup } from './game-types.ts';
import { hazardDistance } from './regional-hazards.ts';

export function deferPreviouslySeenHeal(g: Game, item: Pickup) {
  return (
    item.kind === 'heal' &&
    item.autoplayDeferred === true &&
    g.player.hp > g.player.maxHp * 0.7 &&
    !g.tribulation &&
    !g.endless &&
    !g.isFinalTrial &&
    !g.bossSpawned
  );
}
export function alternativeToFullHeal(
  g: Game,
  nearest: Pickup | undefined,
  distSquared: number,
  stats: Game['stats'],
) {
  if (
    nearest?.kind !== 'heal' ||
    g.player.hp < g.player.maxHp ||
    g.tribulation ||
    g.endless ||
    g.isFinalTrial ||
    g.bossSpawned ||
    g.level >= MAX_RUN_LEVEL
  )
    return;
  const p = g.player;
  const dist = (item: { x: number; y: number }) => Math.hypot(item.x - p.x, item.y - p.y);
  const radius = Math.min(
    Math.sqrt(distSquared) + stats.speed * 0.35,
    stats.magnet + stats.speed * 0.75,
  );
  let best: Pickup | undefined,
    bestD = radius;
  for (const item of g.pickups) {
    if (item.pull || item.kind !== 'xp') continue;
    const d = dist(item);
    if (d <= bestD) {
      best = item;
      bestD = d;
    }
  }
  if (
    !best ||
    g.enemies.some(
      (e) =>
        !e.dead &&
        dist(e) <
          e.radius +
            13 +
            (stats.speed +
              (e.charge > 0 || (e.windup ?? 0) > 0
                ? Math.max(e.speed, e.boss ? 820 : 380)
                : e.speed)) *
              0.75,
    ) ||
    g.shots.some(
      (b) =>
        b.kind === 'hostile' &&
        dist(b) < b.radius + 12 + (stats.speed + Math.hypot(b.vx, b.vy)) * 0.75,
    ) ||
    g.zones.some(
      (z) =>
        z.hostile &&
        z.life > 0 &&
        hazardDistance(z, p) <
          z.radius + 13 + (stats.speed + Math.hypot(z.vx || 0, z.vy || 0)) * 0.75,
    )
  )
    return;
  nearest.autoplayDeferred = true;
  return best;
}
