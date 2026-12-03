// 只预测普通追击怪在下一次自动输入前的贴身碰撞。
import { ENEMIES, MAX_RUN_LEVEL } from '../core/data.ts';
import type { Game, Point } from './game.ts';
import type { Pickup } from './game-types.ts';
import { hazardDistance } from './regional-hazards.ts';

const turns = [Math.PI / 8, Math.PI / 4].map((a) => [Math.cos(a), Math.sin(a)]);
export function skirt(
  g: Game,
  goal: Pickup | undefined,
  dir: Point,
  stats: Game['stats'],
  onUse: () => void,
): Point {
  if (
    g.stage < 4 ||
    g.stage > 5 ||
    g.bossSpawned ||
    g.tribulation ||
    g.endless ||
    !goal ||
    goal.pull ||
    g.immobilized > 0 ||
    g.entangled > 0 ||
    g.buddhaShieldReady ||
    g.awakenWaves.length > 0 ||
    g.player.invincible > 4 / 30
  )
    return dir;
  if (
    goal.kind !== 'xp' &&
    goal.kind !== 'magnet' &&
    !(goal.kind === 'heal' && g.player.hp / g.player.maxHp <= 0.7 && g.corroded <= 0)
  )
    return dir;
  if (g.level >= MAX_RUN_LEVEL && (goal.kind === 'xp' || goal.kind === 'magnet')) return dir;
  const p = g.player,
    dx = goal.x - p.x,
    dy = goal.y - p.y,
    d = Math.hypot(dx, dy),
    speed = stats.speed;
  if (d <= stats.magnet || d > stats.magnet + speed * 0.75) return dir;
  const toward = (x: number, y: number) => (x * dx + y * dy) / d;
  const forward = toward(dir.x, dir.y);
  if (forward <= 0.35) return dir;
  const threats: { x: number; y: number; r: number; speed: number; slow: number }[] = [];
  for (const e of g.enemies) {
    if (
      e.dead ||
      e.illusionOf !== undefined ||
      e.bossSummon?.kind === 'heart' ||
      (e.frozenUntil ?? 0) > g.time + 4 / 30
    )
      continue;
    const x = e.x - p.x,
      y = e.y - p.y,
      r = e.radius + 13;
    if (x * x + y * y > (r + (speed + e.speed) * 0.24 + 3) ** 2) continue;
    if (
      e.boss ||
      e.bossSummon ||
      (e.frozenUntil ?? 0) > g.time ||
      e.charge > 0 ||
      (e.windup ?? 0) > 0 ||
      ENEMIES[e.type].behavior !== 'chase'
    )
      return dir;
    threats.push({ x, y, r, speed: e.speed, slow: e.slow });
  }
  if (!threats.length) return dir;
  if (
    g.weapons.some((w) => w.timer <= 4 / 30) ||
    g.zones.some((z) => !z.hostile && z.damage > 0 && z.life > 0) ||
    g.shots.some(
      (b) =>
        b.kind !== 'hostile' &&
        Math.hypot(b.x - p.x, b.y - p.y) < b.radius + 150 + (Math.hypot(b.vx, b.vy) * 4) / 30,
    )
  )
    return dir;
  if (
    g.shots.some(
      (b) =>
        b.kind === 'hostile' &&
        Math.hypot(b.x - p.x, b.y - p.y) < b.radius + 13 + (speed + Math.hypot(b.vx, b.vy)) * 0.32,
    ) ||
    g.zones.some(
      (z) =>
        z.hostile &&
        z.life > 0 &&
        hazardDistance(z, p) < z.radius + 13 + (speed + Math.hypot(z.vx || 0, z.vy || 0)) * 0.32,
    )
  )
    return dir;
  function clearance(x: number, y: number) {
    let min = Infinity;
    for (const t of threats) {
      let ex = t.x,
        ey = t.y;
      for (let i = 1; i <= 4; i++) {
        const px = (x * speed * i) / 30,
          py = (y * speed * i) / 30,
          ax = px - ex,
          ay = py - ey,
          len = Math.hypot(ax, ay) || 1;
        const move = (t.speed * (t.slow > i / 30 ? 0.35 : 1)) / 30;
        ex += (ax / len) * move;
        ey += (ay / len) * move;
        if (p.invincible <= i / 30) min = Math.min(min, Math.hypot(ex - px, ey - py) - t.r);
      }
    }
    return min;
  }
  if (clearance(dir.x, dir.y) >= 0) return dir;
  for (const [cos, sin] of turns) {
    let best: Point | undefined,
      bestGain = -Infinity;
    for (const sign of [-1, 1]) {
      const x = dir.x * cos - dir.y * sign * sin,
        y = dir.y * cos + dir.x * sign * sin,
        gain = toward(x, y);
      if (gain < forward * 0.5 || gain <= bestGain || clearance(x, y) < 2) continue;
      best = { x, y };
      bestGain = gain;
    }
    if (best) {
      onUse();
      return best;
    }
  }
  return dir;
}
