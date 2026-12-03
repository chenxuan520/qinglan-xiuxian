import { medicineEffects } from '../items/medicine-data.ts';
import {
  STAGE_YEARS_PER_MINUTE,
  MAX_RUN_LEVEL,
  MAX_WEAPONS,
  MAX_WEAPON_LEVEL,
  xpNeeded,
} from '../core/data.ts';
import type { Game, Point } from './game.ts';
import type { Pickup } from './game-types.ts';
import { hazardDistance } from './regional-hazards.ts';

function arrival(g: Game, item: Pickup, direction: Point, speed: number, magnet: number) {
  let x = item.x,
    y = item.y,
    pulled = item.pull;
  for (let frame = 1; frame <= 4; frame++) {
    const px = g.player.x + (direction.x * speed * frame) / 30,
      py = g.player.y + (direction.y * speed * frame) / 30;
    const dx = px - x,
      dy = py - y,
      d = Math.hypot(dx, dy);
    if (pulled || d < magnet) {
      pulled = true;
      const step = Math.min(d, (d > 300 ? 860 : 360) / 30);
      x += (dx / (d || 1)) * step;
      y += (dy / (d || 1)) * step;
    }
    if (Math.hypot(x - px, y - py) < 20) return frame;
  }
  return Infinity;
}

export function waitForIncomingLevel(g: Game, dir: Point) {
  const p = g.player;
  if (
    g.bossSpawned ||
    g.tribulation ||
    g.isFinalTrial ||
    g.endless ||
    g.immobilized > 0 ||
    g.entangled > 0 ||
    p.hp < p.maxHp ||
    g.slowed > 0 ||
    g.windThunderActive ||
    (g.altar?.slowUntil ?? 0) > g.time ||
    g.level >= MAX_RUN_LEVEL ||
    g.weapons.length >= MAX_WEAPONS ||
    g.weapons.some((w) => w.level < MAX_WEAPON_LEVEL) ||
    !g.pickups.some((i) => i.kind === 'chest')
  )
    return false;
  const ageAfterWindow = g.save.age + ((4 / 30) * STAGE_YEARS_PER_MINUTE[g.stage]) / 60;
  if (
    medicineEffects(g.save.medicine, g.save.age).expiresAt <= ageAfterWindow ||
    g.lifespan <= ageAfterWindow ||
    (g.save.nextTribulationAge > 0 && g.save.nextTribulationAge <= ageAfterWindow)
  )
    return false;
  const stats = g.stats;
  const near = (i: Point) => Math.hypot(i.x - p.x, i.y - p.y);
  // 四帧内能碰到玩家的物品必须在这段可达距离中。
  const reach = 20 + ((860 + stats.speed) * 4) / 30;
  const chests = g.pickups.filter((i) => i.kind === 'chest' && near(i) < reach);
  const gems = g.pickups.filter((i) => i.kind === 'xp' && near(i) < reach);
  if (
    !chests.length ||
    !gems.length ||
    g.xp + gems.reduce((sum, i) => sum + (i.pull ? i.value * stats.xp : 0), 0) < xpNeeded(g.level)
  )
    return false;
  if (
    g.enemies.some(
      (e) => !e.dead && near(e) < e.radius + 13 + (stats.speed + Math.max(820, e.speed)) * 0.2,
    ) ||
    g.shots.some(
      (b) =>
        b.kind === 'hostile' &&
        near(b) < b.radius + 12 + (stats.speed + Math.hypot(b.vx, b.vy)) * 0.25,
    ) ||
    g.zones.some(
      (z) =>
        z.hostile &&
        z.life > 0 &&
        hazardDistance(z, p) <
          z.radius + 13 + (stats.speed + Math.hypot(z.vx || 0, z.vy || 0)) * 0.25,
    )
  )
    return false;
  function order(direction: Point) {
    const chest = Math.min(
      ...chests.map((i) => arrival(g, i, direction, stats.speed, stats.magnet)),
    );
    const arrivals = gems.map((i) => arrival(g, i, direction, stats.speed, stats.magnet));
    let xp = g.xp;
    for (let f = 1; f <= 4; f++) {
      for (let i = 0; i < gems.length; i++) if (arrivals[i] === f) xp += gems[i].value * stats.xp;
      if (xp >= xpNeeded(g.level)) return { chest, level: f };
    }
    return { chest, level: Infinity };
  }
  const walk = order(dir);
  if (!Number.isFinite(walk.chest) || walk.level < walk.chest) return false;
  const still = order({ x: 0, y: 0 });
  return still.level < still.chest;
}
