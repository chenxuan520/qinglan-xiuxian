import { BOSS_MECHANICS, bossShotPose } from './boss-mechanics.ts';
import {
  MAX_PASSIVES,
  MAX_WEAPONS,
  MAX_RUN_LEVEL,
  xpNeeded,
  MAX_WEAPON_LEVEL,
  MAX_PASSIVE_LEVEL,
  TAU,
} from '../core/data.ts';
import type { Choice, Game, Point } from './game.ts';
import {
  hazardDistance,
  regionalExposure,
  prepareRegionalExposure,
  regionalHazard,
  entanglingHazard,
} from './regional-hazards.ts';
import { buildChoiceScore, usesDefaultBuild } from './autoplay-build.ts';

const favored = [
  'sword',
  'lightning',
  'dragon',
  'fire',
  'skull',
  'pagoda',
  'cauldron',
  'umbrella',
  'scythe',
  'shard',
  'nail',
  'bloodpool',
];
/** 尚未觉醒、且配套功法一个都没学的已持法宝 */
function uncoveredWeapons(g: Game) {
  return g.weapons.filter(
    (w) => !w.evolved && !g.evolutionRequirements(w.id).some((p) => g.passives[p]),
  );
}
/** 剩余功法格 */
export function freePassiveSlots(g: Game) {
  return MAX_PASSIVES - Object.keys(g.passives).length;
}
/** 覆盖数：学这个功法能让几件「未覆盖」的已持法宝具备觉醒条件 */
export function passiveCoverage(g: Game, passiveId: string) {
  return uncoveredWeapons(g).filter((w) => g.evolutionRequirements(w.id).includes(passiveId))
    .length;
}
/** 只剩最后 1 格时预定的功法：覆盖数最高者；同分取靠前法宝的配套，无则 null */
export function reservedPassive(g: Game): string | null {
  if (freePassiveSlots(g) !== 1) return null;
  let best: string | null = null;
  let bestCount = 0;
  for (const w of uncoveredWeapons(g))
    for (const p of g.evolutionRequirements(w.id)) {
      const count = passiveCoverage(g, p);
      if (count > bestCount) {
        best = p;
        bestCount = count;
      }
    }
  return best;
}
/** 某件法宝本局的觉醒前景 */
export function awakenOutlook(g: Game, weaponId: string): 'sure' | 'open' | 'dead' {
  const required = g.evolutionRequirements(weaponId);
  if (required.some((p) => g.passives[p])) return 'sure';
  if (!required.length) return 'dead';
  const free = freePassiveSlots(g);
  if (free >= 2) return 'open';
  if (free === 1) {
    const reserved = reservedPassive(g);
    if (reserved === null) return 'open';
    return required.includes(reserved) ? 'sure' : 'dead';
  }
  return 'dead';
}
export function choiceScore(c: Choice, g: Game) {
  if (c.type === 'evolve') return 100;
  if (c.type === 'heal') {
    const hp = g.player.hp / g.player.maxHp;
    return hp < 0.3 ? 120 : hp < 0.5 ? 30 : -10;
  }
  if (
    c.type === 'passive' &&
    g.player.hp < g.player.maxHp * 0.3 &&
    ['guard', 'bone', 'duration', 'devour'].includes(c.id)
  )
    return 95;
  if (c.type === 'weapon') {
    const outlook = awakenOutlook(g, c.id);
    // 只扣「本局觉醒不了」的法宝；给「已能觉醒」加分会让 AI 过早铺开新法宝、
    // 拖慢主力升重，840 条门禁双灵根实测由 39.2% 降到 29.2%，故不加分。
    const awakenBonus = outlook === 'dead' ? (c.level === 1 ? -8 : -6) : 0;
    return (
      (favored.includes(c.id) ? 15 : 10) +
      (c.level > 1 ? 8 : 2) +
      c.level +
      (c.level === 1 &&
      g.weapons.length < MAX_WEAPONS &&
      g.weapons.every((w) => w.level === MAX_WEAPON_LEVEL)
        ? 64
        : 0) +
      awakenBonus
    );
  }
  // 已持法宝优先从领悟起补满一套配方，不等待法宝六重。
  if (
    c.level >= 1 &&
    c.level <= MAX_PASSIVE_LEVEL &&
    (g.passives[c.id] || 0) === c.level - 1 &&
    g.weapons.some((w) => {
      const required = g.evolutionRequirements(w.id);
      return (
        !w.evolved &&
        required.includes(c.id) &&
        !required.some((id) => (g.passives[id] || 0) >= MAX_PASSIVE_LEVEL) &&
        !required.some(
          (id) => id !== c.id && (g.passives[id] || 0) >= Math.max(1, g.passives[c.id] || 0),
        )
      );
    })
  ) {
    let s = 50 + c.level * 5;
    if (c.level === 1) {
      const k = passiveCoverage(g, c.id);
      s += (freePassiveSlots(g) === 1 ? 10 : 3) * Math.max(0, k - 1);
    }
    return s;
  }
  const needed = g.weapons.some((w) => g.evolutionRequirements(w.id).includes(c.id) && !w.evolved);
  const score =
    (needed ? 16 : 0) +
    (g.player.hp < g.player.maxHp * 0.5 && ['guard', 'bone', 'duration', 'devour'].includes(c.id)
      ? 10
      : 0) +
    (['power', 'haste', 'guard', 'area', 'blood', 'devour', 'bone', 'abyss'].includes(c.id)
      ? 4
      : 0) +
    (c.level <= 3 ? 5 : 0);
  // 功法只能靠升级修习；已学功法优先升重，法宝仍可由宝匣提升。
  if (g.passives[c.id]) return Math.max(32, score + 12);
  if (freePassiveSlots(g) === 1 && uncoveredWeapons(g).length && passiveCoverage(g, c.id) === 0)
    return score - 20;
  return score;
}
function steer(direction: Point, follow: Point, weight = 1) {
  const x = direction.x + follow.x * weight,
    y = direction.y + follow.y * weight,
    length = Math.hypot(x, y);
  return length > 1e-8 ? { x: x / length, y: y / length } : follow;
}
const sweepFollowing = new WeakSet<Game['zones'][number]>();
function sweepTarget(g: Game) {
  const first = g.zones.find((z) => z.kind === 'boss-sweep' && z.life > 0 && z.spinCenter);
  const second =
    first &&
    g.zones.find(
      (z) =>
        z !== first &&
        z.kind === 'boss-sweep' &&
        z.spinCenter?.x === first.spinCenter!.x &&
        z.spinCenter?.y === first.spinCenter!.y &&
        z.delay === first.delay &&
        z.life === first.life,
    );
  if (!first || !second) return;
  const center = first.spinCenter!,
    dir = Math.sign(first.spinSpeed!);
  const sx = g.player.x - center.x,
    sy = g.player.y - center.y;
  const distance = Math.hypot(sx, sy) || 1;
  const outer = first.spinOuter! + first.radius + 8;
  if (outer - distance < distance - first.spinInner!) {
    const radius = outer + g.stats.speed * 0.24;
    return { x: center.x + (sx / distance) * radius, y: center.y + (sy / distance) * radius };
  }
  if (distance < 120) {
    const inward = Math.max(0, (distance - 80) / 80);
    const tangent = first.delay > 0 ? 0 : dir;
    return {
      x: g.player.x - (sx * inward + sy * tangent) / distance,
      y: g.player.y + (sx * tangent - sy * inward) / distance,
    };
  }
  const theta = Math.atan2(g.player.y - center.y, g.player.x - center.x);
  const ahead = (angle: number) => ((((theta - angle) * dir) % TAU) + TAU) % TAU;
  const back = ahead(first.spinAngle!) < ahead(second.spinAngle!) ? second : first;
  const start = back.spinStart ?? back.spinAngle!,
    offset = Math.PI / 12;
  const point = (angle: number) => ({
    x: center.x + Math.cos(angle) * 160,
    y: center.y + Math.sin(angle) * 160,
  });
  const angle =
    (back.spinAngle! - start) * dir > offset
      ? back.spinAngle! - dir * offset
      : start + dir * offset;
  let target = point(angle);
  if (Math.hypot(target.x - g.player.x, target.y - g.player.y) <= 30) sweepFollowing.add(first);
  if (sweepFollowing.has(first)) target = point(back.spinAngle! - dir * offset);
  return target;
}
export function autoplayInput(g: Game) {
  const direction = autoplayDirection(g);
  if (g.immobilized > 0) return direction;
  const boss = g.gravityBoss;
  if (!boss) return direction;
  const distance = Math.hypot(g.player.x - boss.x, g.player.y - boss.y);
  const away = distance
    ? { x: (g.player.x - boss.x) / distance, y: (g.player.y - boss.y) / distance }
    : { x: 1, y: 0 };
  const outward = steer(direction, away);
  if (g.player.invincible > 0 || g.buddhaShieldReady) return outward;
  const sword = g.shots.find((b) => b.bossMotion?.kind === 'sword' && b.life > 0);
  if (!sword) return outward;
  const stats = g.stats;
  // 已有走位会综合地面危险；附近有即将生效的危险区时保留原路线。
  if (
    g.zones.some(
      (z) =>
        z.hostile &&
        z.life > 0 &&
        z.delay <= 0.3 &&
        hazardDistance(z, g.player) < z.radius + 8 + stats.speed * 0.3,
    )
  )
    return outward;
  const horizon = Math.min(0.095, boss.gravityUntil! - g.time);
  // 同时看剑锋与剑潮。把归墟引力加到玩家预期速度上，比较下一次走位前会不会挨打。
  function clearance(move: Point, seconds: number, fatalOnly: boolean) {
    const vx = move.x * stats.speed - 90 * away.x,
      vy = move.y * stats.speed - 90 * away.y;
    let minimum = Infinity;
    for (const shot of g.shots) {
      if (
        shot.kind !== 'hostile' ||
        shot.life <= 0 ||
        (shot.bossMotion && shot.bossMotion.kind !== 'sword')
      )
        continue;
      if (!shot.bossMotion && shot.bossStage === 4 && shot.age < 1.2) continue;
      const damage = g.hostileShotDamage(shot) * stats.armor;
      if (fatalOnly && damage < g.player.hp + stats.regen * seconds) continue;
      const motion = shot.bossMotion;
      const start = motion?.kind === 'sword' ? Math.max(0, motion.launchAt - shot.age) : 0;
      const end = Math.min(seconds, shot.life);
      if (start >= end) continue;
      const sx =
        motion?.kind === 'sword' ? motion.direction.x * BOSS_MECHANICS.swordSpeed : shot.vx;
      const sy =
        motion?.kind === 'sword' ? motion.direction.y * BOSS_MECHANICS.swordSpeed : shot.vy;
      const rx = g.player.x - shot.x + vx * start,
        ry = g.player.y - shot.y + vy * start;
      const dx = vx - sx,
        dy = vy - sy;
      const t = Math.max(0, Math.min(end - start, -(rx * dx + ry * dy) / (dx * dx + dy * dy || 1)));
      minimum = Math.min(minimum, Math.hypot(rx + dx * t, ry + dy * t) - shot.radius - 12);
    }
    return minimum;
  }
  if (clearance(outward, horizon, true) >= -1) return outward;
  const lateral = { x: -away.y, y: away.x };
  for (const alternative of [direction, lateral, { x: -lateral.x, y: -lateral.y }]) {
    if (clearance(alternative, Math.min(boss.gravityUntil! - g.time, 0.3), false) > 3)
      return alternative;
  }
  return outward;
}
// 已在飞来的灵气也算入本次升级，避免为多余的结晶绕路。
function nearbyLevelUpGem(
  g: Game,
  nearest: Game['pickups'][number],
  distanceSquared: number,
  stats: Game['stats'],
) {
  const threshold = xpNeeded(g.level);
  if (g.xp + nearest.value * stats.xp >= threshold) return nearest;
  const incoming = g.pickups.filter((item) => item.pull && item.kind === 'xp');
  // 先算预计先到账的近处结晶。倍率为小数时，逐颗入账的舍入顺序会影响临界等级。
  const distanceToPlayer = (point: Point) =>
    (point.x - g.player.x) ** 2 + (point.y - g.player.y) ** 2;
  incoming.sort((a, b) => distanceToPlayer(a) - distanceToPlayer(b));
  let expectedXp = g.xp;
  for (const gem of incoming) expectedXp += gem.value * stats.xp;
  if (expectedXp + nearest.value * stats.xp >= threshold) return nearest;

  const reach = Math.min(
    Math.sqrt(distanceSquared) + stats.speed * 0.35,
    stats.magnet + stats.speed * 0.75,
  );
  let best = nearest;
  let bestDistance = reach * reach;
  for (const item of g.pickups) {
    if (item.pull || item.kind !== 'xp' || expectedXp + item.value * stats.xp < threshold) continue;
    const d = distanceToPlayer(item);
    if (d <= bestDistance) {
      best = item;
      bestDistance = d;
    }
  }
  return best;
}
// 冥主被护卫围住时，绕向护卫较少的一侧，让法宝更容易瞄到本体。
const netherFlanks = new WeakMap<Game['enemies'][number], number>();

function flankNetherLord(g: Game, preferred: Point): Point {
  if (
    g.stage !== 4 ||
    g.tribulation ||
    g.endless ||
    !g.bossSpawned ||
    g.time < g.stageDuration * 2 ||
    g.enemies.length < 80
  )
    return preferred;
  const boss = g.boss;
  if (!boss || boss.hp < boss.maxHp * 0.9) return preferred;

  const p = g.player;
  if (p.hp < p.maxHp * 0.55 || boss.charge > 0) return preferred;
  const dx = p.x - boss.x,
    dy = p.y - boss.y,
    distance = Math.hypot(dx, dy);
  if (distance <= boss.radius + 13 + (g.stats.speed + boss.speed) * 0.24) return preferred;

  const step = g.stats.speed * 0.24;
  let crowdX = 0,
    crowdY = 0,
    density = 0,
    nearest = distance;
  for (const enemy of g.enemies) {
    if (enemy.dead || enemy === boss) continue;
    const separation = Math.hypot(enemy.x - p.x, enemy.y - p.y);
    // 近身敌人能在两个走位决策内触及时，先保留原有避让。
    if (
      enemy.illusionOf === undefined &&
      separation <= enemy.radius + 13 + step + enemy.speed * 0.24
    )
      return preferred;
    nearest = Math.min(nearest, separation);
    const ex = enemy.x - boss.x,
      ey = enemy.y - boss.y,
      offset = Math.hypot(ex, ey);
    if (offset >= 270) continue;
    const weight = 1 - offset / 270;
    crowdX += ex * weight;
    crowdY += ey * weight;
    density += weight;
  }
  const crowdLength = Math.hypot(crowdX, crowdY);
  if (nearest >= distance - 24 || density < 1.5 || crowdLength < 1) return preferred;
  const goalX = boss.x - (150 * crowdX) / crowdLength,
    goalY = boss.y - (150 * crowdY) / crowdLength;
  const ux = dx / distance,
    uy = dy / distance;
  const sx = goalX - boss.x,
    sy = goalY - boss.y,
    length = Math.hypot(sx, sy) || 1;
  if ((sx * ux + sy * uy) / length < 0.5) {
    // 对侧目标不能直穿妖王；正好在正反轴上时沿用刚才绕行的一侧。
    const cross = (ux * sy - uy * sx) / length;
    const side = Math.abs(cross) > 0.15 ? Math.sign(cross) : (netherFlanks.get(boss) ?? 1);
    netherFlanks.set(boss, side);
    const radial = Math.max(-1, Math.min(1, (150 - distance) / 60));
    const x = ux * radial - uy * side,
      y = uy * radial + ux * side;
    const norm = Math.hypot(x, y);
    return { x: x / norm, y: y / norm };
  }
  const x = goalX - p.x,
    y = goalY - p.y,
    remaining = Math.hypot(x, y);
  return remaining < 30 ? preferred : { x: x / remaining, y: y / remaining };
}

function autoplayDirection(g: Game) {
  if (g.immobilized > 0) return { x: 0, y: 0 };
  const p = g.player;
  const stats = g.stats;
  let dx = 0,
    dy = 0;
  let nearest: Game['pickups'][number] | undefined;
  let nearestDistance = Infinity;
  for (const item of g.pickups) {
    if (item.pull || g.entangled > 0 || (g.corroded > 0 && item.kind === 'heal')) continue;
    const d = (item.x - p.x) ** 2 + (item.y - p.y) ** 2;
    if (d < nearestDistance) {
      nearest = item;
      nearestDistance = d;
    }
  }
  if (
    g.stage < 2 &&
    !g.tribulation &&
    !g.bossSpawned &&
    nearest?.kind === 'xp' &&
    g.level < MAX_RUN_LEVEL
  )
    nearest = nearbyLevelUpGem(g, nearest, nearestDistance, stats);
  // 可见魂线指出控魂者；经验近在身边时先拾取，不为追主魂穿越整幅地图。
  const owner =
    g.stage === 4 && nearestDistance > 120 ** 2
      ? g.enemies.find(
          (e) =>
            !e.dead &&
            e.illusionOf === undefined &&
            Math.hypot(e.x - p.x, e.y - p.y) < 300 &&
            g.enemies.some((child) => !child.dead && child.summonedBy === e.id),
        )
      : undefined;
  const heart = g.enemies.find(
    (e) =>
      !e.dead &&
      e.bossSummon?.kind === 'heart' &&
      e.bossSummon.age < BOSS_MECHANICS.heartGrow - 0.4 &&
      Math.hypot(e.x - p.x, e.y - p.y) < 210,
  );
  const target =
    heart ??
    owner ??
    nearest ??
    (g.stage === 6 ? g.enemies[0] : g.enemies.find((e) => !e.dead && e.illusionOf === undefined));
  if (target) {
    const d = Math.hypot(target.x - p.x, target.y - p.y) || 1;
    dx += ((target.x - p.x) / d) * (nearest ? 1 : 0.7);
    dy += ((target.y - p.y) / d) * (nearest ? 1 : 0.7);
  } else {
    dx = Math.cos(g.time * 0.3);
    dy = Math.sin(g.time * 0.3);
  }
  for (const e of g.enemies) {
    if (e.bossSummon?.kind === 'heart' || e.illusionOf !== undefined || (g.stage < 6 && e.dead))
      continue;
    const d = Math.hypot(e.x - p.x, e.y - p.y) || 1;
    const radius = e.radius + (e.boss ? 135 : 100);
    if (d < radius) {
      const f = ((radius - d) / radius) * 2.4;
      dx -= ((e.x - p.x) / d) * f;
      dy -= ((e.y - p.y) / d) * f;
    }
  }
  for (const b of g.shots) {
    if (b.kind !== 'hostile') continue;
    const d = Math.hypot(b.x - p.x, b.y - p.y) || 1;
    if (d < 80) {
      dx -= ((b.x - p.x) / d) * 2;
      dy -= ((b.y - p.y) / d) * 2;
    }
  }
  // 天劫核心不可追贴：在收束雷环内侧持续绕行，给落雷与迎面雷弹留反应距离。
  const core = g.tribulation ? g.boss : undefined;
  // 核心显露且仍来得及撤离时给短程法宝反击距离，窗口结束前先退回。
  const coreDistance =
    core && g.tribulationVulnerable && g.tribulationNextAt - g.time > 50 / g.stats.speed + 0.12
      ? 170
      : 220;
  if (core) {
    const distance = Math.hypot(p.x - core.x, p.y - core.y);
    const nx = distance ? (p.x - core.x) / distance : 1;
    const ny = distance ? (p.y - core.y) / distance : 0;
    const radial = Math.max(-1, Math.min(1, (coreDistance - distance) / 50));
    dx = nx * radial - ny * 0.7;
    dy = ny * radial + nx * 0.7;
  }
  const norm = Math.hypot(dx, dy) || 1;
  let preferred = flankNetherLord(g, { x: dx / norm, y: dy / norm });
  const sweep = sweepTarget(g);
  if (sweep) {
    const sx = sweep.x - p.x,
      sy = sweep.y - p.y;
    const length = Math.hypot(sx, sy) || 1;
    preferred = { x: sx / length, y: sy / length };
  }
  const movingShots = g.shots.filter(
    (b) =>
      b.kind === 'hostile' &&
      b.bossMotion?.kind !== 'sword' &&
      Math.hypot(b.x - p.x, b.y - p.y) < 420,
  );
  // 诛仙一剑：从预警起按整条剑路计算，不受 420 像素范围限制。
  const swords = g.shots.filter(
    (b) => b.kind === 'hostile' && b.bossMotion?.kind === 'sword' && b.life > 0,
  );
  const charges = g.enemies.filter(
    (e) =>
      (e.boss || e.bossSummon?.kind === 'wolf' || g.usesRegionalSkill(e)) &&
      !e.dead &&
      e.charge > 0,
  );
  const speed = stats.speed;
  const zones = g.zones.filter(
    (z) =>
      z.hostile &&
      z.life > 0 &&
      (z.kind === 'boss-sweep'
        ? Math.hypot(p.x - z.spinCenter!.x, p.y - z.spinCenter!.y) < z.spinOuter! + speed * 1.6
        : hazardDistance(z, p) <
          z.radius + 8 + speed * 1.6 + Math.hypot(z.vx || 0, z.vy || 0) * 1.6),
  );
  if (!charges.length && !zones.length && !movingShots.length && !swords.length) return preferred;
  // 按剩余冲程计算整条危险带；预留两次120ms决策的移动距离，避免拾取目标把人拉回线内。
  const clearance = (e: (typeof charges)[number]) => e.radius + 13 + speed * 0.24;
  const distanceToPath = (x: number, y: number, e: (typeof charges)[number]) => {
    const along = Math.max(
      0,
      Math.min(
        Math.min(e.boss ? 0.7 : 0.55, e.charge) * (e.boss ? 820 : 380),
        (x - e.x) * e.dx + (y - e.y) * e.dy,
      ),
    );
    return Math.hypot(x - e.x - e.dx * along, y - e.y - e.dy * along);
  };
  if (
    !movingShots.length &&
    !swords.length &&
    !zones.length &&
    !charges.some((e) => distanceToPath(p.x, p.y, e) < clearance(e))
  )
    return preferred;
  let best = preferred;
  let bestScore = Infinity;
  const hazardExposure = zones.some((z) => z.kind === 'boss-sweep')
    ? prepareRegionalExposure(p, speed)
    : undefined;
  // 未来弹位与候选走位无关；本次决策只计算一次，不跨帧缓存。
  const shotSamples = new Map<
    Game['shots'][number],
    { weight: number; points: (Point & { seconds: number })[] }
  >();
  for (const b of movingShots) {
    if (!b.bossMotion && (b.bossStage !== 4 || b.age >= 1.2)) continue;
    const points: (Point & { seconds: number })[] = [];
    for (const seconds of [0.12, 0.24, 0.36, 0.6]) {
      if (b.life <= seconds) continue;
      if (b.bossMotion) {
        const point = bossShotPose(b, b.age + seconds);
        if (point.active) points.push({ seconds, x: point.x, y: point.y });
        continue;
      }
      // 按updateShots现有规则：冥主魂弹以每秒0.55弧度盘旋1.2秒，再沿切线飞出。
      const turnTime = Math.min(seconds, 1.2 - b.age),
        turnSpeed = 0.55,
        angle = turnSpeed * turnTime;
      const sin = Math.sin(angle),
        cos = Math.cos(angle);
      const vx = b.vx * cos - b.vy * sin,
        vy = b.vx * sin + b.vy * cos;
      points.push({
        seconds,
        x: b.x + (b.vx * sin - b.vy * (1 - cos)) / turnSpeed + vx * (seconds - turnTime),
        y: b.y + (b.vx * (1 - cos) + b.vy * sin) / turnSpeed + vy * (seconds - turnTime),
      });
    }
    shotSamples.set(b, { weight: b.bossMotion ? 2 : 4, points });
  }
  // 保留精确目标方向，避免安全的拾取路线被量化到16个方向；地面危险附近也比较等待。
  for (let i = 0; i < (zones.length ? 18 : 17); i++) {
    const x = i === 17 ? 0 : i === 16 ? preferred.x : Math.cos((i * Math.PI) / 8),
      y = i === 17 ? 0 : i === 16 ? preferred.y : Math.sin((i * Math.PI) / 8);
    // 天劫弹幕持续推进，不能把等待当作躲过最后一招的方案。
    if (core && i === 17) continue;
    let score = -(x * preferred.x + y * preferred.y) * 0.08;
    if (core) {
      const separation = Math.hypot(
        p.x + x * speed * 0.36 - core.x,
        p.y + y * speed * 0.36 - core.y,
      );
      score += Math.max(0, (coreDistance - 30 - separation) / 60) * 3;
      score += Math.max(0, (separation - 270) / 60) * 2;
    }
    let risk = 0;
    if (zones.length) {
      score -= (x * g.input.x + y * g.input.y) * 0.02;
      for (const z of zones) {
        if (regionalHazard(z)) {
          risk +=
            ((hazardExposure ? hazardExposure(z, x, y) : regionalExposure(z, p, x, y, speed)) /
              0.5) *
            ((z.damage / Math.max(1, p.hp)) * 4 +
              (z.kind.includes('thunder') || entanglingHazard(z) ? 0.12 : 0));
          continue;
        }
        const zx = p.x - z.x,
          zy = p.y - z.y,
          radius = z.radius + 8;
        let enter = 0,
          exit = Infinity;
        if (x || y) {
          const along = zx * x + zy * y;
          const crossing = radius * radius - zx * zx - zy * zy + along * along;
          if (crossing <= 0) continue;
          const half = Math.sqrt(crossing);
          enter = Math.max(0, (-along - half) / speed);
          exit = (-along + half) / speed;
        } else if (zx * zx + zy * zy >= radius * radius) continue;
        // 先确认穿圈区间内有未消散的伤害tick；保留一轮决策余量。
        const delay = Math.max(0, z.delay);
        const tick = Math.max(0, z.tick);
        const nextTick = tick + Math.max(0, Math.ceil((enter - 0.12 - delay - tick) / 0.5)) * 0.5;
        // 藤缠与寒霜在伤害间隔中仍有控制，不能当作无害残影。
        if (
          !['enemy-roots', 'enemy-frost', 'boss-roots', 'boss-frost'].includes(z.kind) &&
          (nextTick > z.life || delay + nextTick > exit + 0.12)
        )
          continue;
        const exposure = Math.max(
          0,
          Math.min(exit, delay + z.life) - Math.max(enter, Math.max(0, delay - 0.12)),
        );
        risk +=
          (exposure / 0.5) *
          ((z.damage / Math.max(1, p.hp)) * 4 + (entanglingHazard(z) ? 0.12 : 0));
      }
    }
    for (const e of g.enemies) {
      if (e.dead || e.illusionOf !== undefined) continue;
      const distance = Math.hypot(e.x - p.x, e.y - p.y) || 1;
      if (distance > e.radius + 13 + (speed + e.speed) * 0.36) continue;
      for (const seconds of [0.12, 0.24, 0.36]) {
        const approach = Math.min(distance, e.speed * seconds) / distance;
        const separation = Math.hypot(
          p.x + x * speed * seconds - e.x - (p.x - e.x) * approach,
          p.y + y * speed * seconds - e.y - (p.y - e.y) * approach,
        );
        risk +=
          Math.max(0, 1 - separation / (e.radius + 13 + speed * 0.12)) *
          (e.damage / Math.max(1, p.hp)) *
          4;
      }
    }
    // 无伤路线优先于拾取；所有方向都有风险时仍按累计损失选，而非停住。
    score += risk > 0 ? 1 + risk : 0;
    // 预测窗口短于受伤无敌期；普通弹取最危险的一次，避免密集弹幕压过地面危险。
    let ordinaryShotRisk = 0;
    for (const b of movingShots) {
      const samples = shotSamples.get(b);
      if (samples) {
        for (const at of samples.points) {
          const separation = Math.hypot(
            p.x + x * speed * at.seconds - at.x,
            p.y + y * speed * at.seconds - at.y,
          );
          const value =
            Math.max(0, 1 - separation / (b.radius + 12 + speed * 0.12)) * samples.weight;
          if (b.bossMotion) score += value;
          else ordinaryShotRisk = Math.max(ordinaryShotRisk, value);
        }
        continue;
      }
      if (!b.bossMotion) {
        const rx = b.x - p.x,
          ry = b.y - p.y,
          vx = b.vx - x * speed,
          vy = b.vy - y * speed;
        const closest = Math.max(
          0,
          Math.min(0.6, b.life, -(rx * vx + ry * vy) / (vx * vx + vy * vy || 1)),
        );
        const separation = Math.hypot(rx + vx * closest, ry + vy * closest);
        ordinaryShotRisk = Math.max(
          ordinaryShotRisk,
          Math.max(0, 1 - separation / (b.radius + 12 + speed * 0.12)) * 4,
        );
        continue;
      }
    }
    score += ordinaryShotRisk;
    for (const e of charges) {
      for (const seconds of [0.12, 0.24, 0.36]) {
        const distance = distanceToPath(p.x + x * speed * seconds, p.y + y * speed * seconds, e);
        score += Math.max(0, 1 - distance / clearance(e));
      }
    }
    for (const b of swords) {
      const motion = b.bossMotion;
      if (motion?.kind !== 'sword') continue;
      const length = BOSS_MECHANICS.swordSpeed * BOSS_MECHANICS.swordFlight;
      const reach = b.radius + 12 + speed * 0.12;
      for (const seconds of [0.12, 0.24, 0.36, 0.6, 0.9]) {
        const qx = p.x + x * speed * seconds,
          qy = p.y + y * speed * seconds;
        const rx = qx - b.origin.x,
          ry = qy - b.origin.y;
        const along = rx * motion.direction.x + ry * motion.direction.y;
        if (along < -reach || along > length + reach) continue;
        const side = Math.abs(rx * motion.direction.y - ry * motion.direction.x);
        if (side >= reach) continue;
        // 剑尖到达该投影点的时刻（相对现在）；已飞过则无害，尚未到达时站在剑路上仍危险。
        const arrive = motion.launchAt - b.age + Math.max(0, along) / BOSS_MECHANICS.swordSpeed;
        if (arrive < 0 || arrive < seconds - 0.12) continue;
        score += (1 - side / reach) * 6;
      }
    }
    if (score < bestScore) {
      bestScore = score;
      best = { x, y };
    }
  }
  return best;
}
const groupSlowWeapons = ['ice', 'banner', 'nest'];

// 冥府、太虚场上怪群密集。已有成形输出时，在法宝选项里补一件群体减速。
function controlCompanion(g: Game, choice: Choice) {
  if (
    (g.stage !== 4 && g.stage !== 5) ||
    g.tribulation ||
    choice.type !== 'weapon' ||
    !usesDefaultBuild(g) ||
    !g.weapons.some((w) => w.level >= 3) ||
    g.weapons.some((w) => groupSlowWeapons.includes(w.id))
  )
    return -1;
  return g.choices.findIndex(
    (c) =>
      c.type === 'weapon' &&
      c.level === 1 &&
      groupSlowWeapons.includes(c.id) &&
      awakenOutlook(g, c.id) !== 'dead',
  );
}
export function autoplayChoice(game: Game) {
  const ranked = game.choices
    .map((choice, index) => ({
      index,
      score: buildChoiceScore(choice, game, choiceScore(choice, game)),
    }))
    .sort((a, b) => b.score - a.score);
  if (!ranked.length) return null;
  const best = ranked[0];
  const reroll = best.score < 15 && game.rerolls > 0;
  const companion = reroll ? -1 : controlCompanion(game, game.choices[best.index]);
  return { index: companion < 0 ? best.index : companion, reroll };
}
