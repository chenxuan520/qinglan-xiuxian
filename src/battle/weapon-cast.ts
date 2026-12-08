import { BOSS_FOLLOWUP } from './boss-followup.ts';
import { TAU, treasure, type WeaponKind } from '../core/data.ts';
import type { BossAttack, Enemy, Point, Shot, Weapon } from './game-types.ts';
import type { Game } from './game.ts';

type WeaponCastHost = Pick<
  Game,
  | 'player'
  | 'stats'
  | 'enemies'
  | 'shots'
  | 'time'
  | 'tribulation'
  | 'random'
  | 'onEvent'
  | 'weaponHitDamage'
  | 'hitEnemy'
  | 'sectArtCritChance'
>;

export interface WeaponCastOps {
  nearest(at: Point, excluded?: Set<number>, range?: number): Enemy | undefined;
  activeCombo(id: string): boolean;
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
  areaDamage(
    at: Point,
    radius: number,
    damage: number,
    kind: string,
    source?: string,
    attack?: BossAttack,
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
  beam(
    from: Point,
    to: Point,
    width: number,
    damage: number,
    color: string,
    source: WeaponKind,
    pull?: boolean,
    attack?: BossAttack,
  ): void;
}

const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

export function castWeapon(host: WeaponCastHost, w: Weapon, ops: WeaponCastOps): void {
  const t = treasure(w.id),
    p = host.player,
    s = host.stats,
    target = ops.nearest(p);
  const count = 1 + Math.floor(w.level / 2) + (w.evolved ? 3 : 0);
  // 弹丸保存基础伤害，命中时判断组合，售出奇物立即影响在途攻击。
  const dmg = host.weaponHitDamage(w, false);
  const a = target ? Math.atan2(target.y - p.y, target.x - p.x) : host.time;
  const radius = (95 + w.level * 7) * s.area;
  const volley: BossAttack['volley'] | undefined =
    w.evolved && !host.tribulation && BOSS_FOLLOWUP[w.id] !== undefined
      ? { weapon: w.id, hitBosses: [] }
      : undefined;
  const attack = (): BossAttack | undefined => (volley ? { volley, multipliers: {} } : undefined);
  const launch = (angle: number, from: Point = p, options: Partial<Shot> = {}) => {
    const crit =
      host.random() < Math.min(0.85, s.crit + (target ? host.sectArtCritChance(target) : 0));
    host.shots.push({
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
    for (const b of host.shots) {
      // 弹幕可消解；带 bossMotion 的妖王特殊轨迹招式（回焰、魂影、星位）不可消解。
      if (b.kind === 'hostile' && !b.bossMotion && b.life > 0 && distance(b, p) < radius * 1.6) {
        b.life = 0;
        blocked++;
      }
    }
    ops.areaDamage(p, radius * 1.6, dmg, 'pulse', w.id);
    ops.effect(p.x, p.y, 0.7, radius * 1.6, t.color, 'umbrella');
    for (let i = 0; i < Math.min(blocked, 8); i++)
      launch(a + (i - (Math.min(blocked, 8) - 1) / 2) * 0.2, p, { pierce: 3 });
    return;
  }
  if (w.id === 'cauldron') {
    ops.zone(p.x, p.y, radius * (w.evolved ? 1.5 : 1.15), 3 * s.duration, dmg, t.color, w.id);
    return;
  }
  if (w.id === 'orbit') {
    for (let i = 0; i < count + 1; i++) {
      const angle = host.time * 1.5 + (i / (count + 1)) * TAU;
      ops.areaDamage(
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
    ops.effect(p.x, p.y, 0.75, radius * 1.5, t.color, w.id === 'pulse' ? 'bell' : w.id);
    ops.areaDamage(p, radius * 1.5, dmg, w.id);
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
    const combo = !!ops.activeCombo('brush');
    for (let i = 1; i <= 3 + (w.evolved ? 2 : 0) + Number(combo); i++)
      ops.zone(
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
    ops.zone(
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
      ops.zone(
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
      const angle = host.time + (i * TAU) / (count + 1);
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
      ops.beam(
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
    const crit = host.random() < s.crit;
    const reach = radius * 1.8;
    ops.effect(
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
    for (const e of host.enemies) {
      const d = distance(e, p);
      const dot = ((e.x - p.x) * Math.cos(a) + (e.y - p.y) * Math.sin(a)) / (d || 1);
      if (d < reach + e.radius && (w.evolved || dot > -0.15))
        host.hitEnemy(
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
    ops.zone(target.x, target.y, r, 0.3, dmg, t.color, w.id, 0.85);
    ops.zone(target.x, target.y, r, 3 * s.duration, dmg * 0.15, t.color, 'grave', 1.1);
    return;
  }
  if (w.id === 'whip') {
    ops.beam(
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
    ops.zone(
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
      const angle = i * 2.4 + host.time;
      const spread = i === 0 ? 0 : 45 + i * 16;
      ops.zone(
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
    ops.zone(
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
    ops.zone(
      target.x,
      target.y,
      (w.id === 'meteor' ? 75 : 90) *
        s.area *
        (w.evolved ? 1.45 : 1) *
        (w.id === 'vortex' && ops.activeCombo('vortex') ? 1.25 : 1),
      (w.id === 'meteor' ? 0.25 : 3.5) * s.duration,
      dmg,
      t.color,
      w.id,
      w.id === 'meteor' ? 0.55 : 0.1,
    );
    return;
  }
  if (w.id === 'lightning') {
    const selected = [...host.enemies]
      .filter((e) => !e.dead && distance(e, p) < 650)
      .sort((a, b) => distance(a, p) - distance(b, p))
      .slice(0, count);
    for (const e of selected) {
      ops.effect(e.x, e.y, 0.45, 60, t.color, 'lightning');
      ops.areaDamage(e, 65 * s.area, dmg, 'lightning', 'lightning', attack());
    }
    host.onEvent('lightning');
    return;
  }
  if (w.id === 'chain') {
    let current = target,
      from: Point = p;
    const hit = new Set<number>();
    for (let i = 0; i < count + 2; i++) {
      hit.add(current.id);
      ops.effect(from.x, from.y, 0.4, 5, t.color, 'chain', undefined, current.x, current.y);
      host.hitEnemy(current, dmg, false, w.id);
      current.slow = 2;
      from = current;
      const next = ops.nearest(current, hit, 190 * s.area);
      if (!next) break;
      current = next;
    }
    return;
  }
  const number = w.id === 'talisman' ? count + 3 : w.id === 'fan' ? count + 2 : count;
  for (let i = 0; i < number; i++) {
    const angle =
      w.id === 'talisman'
        ? (i / number) * TAU + host.time
        : a + (i - (number - 1) / 2) * (w.id === 'fan' ? 0.24 : 0.11);
    const speed = w.id === 'arrow' ? 630 : w.id === 'blade' ? 280 : 380;
    const crit = host.random() < s.crit + (w.id === 'arrow' ? 0.18 : 0);
    host.shots.push({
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
          ? 2 + (ops.activeCombo('talisman') ? 1 : 0)
          : 1,
      hit: new Set(),
      origin: { x: p.x, y: p.y },
      age: 0,
      bounce: w.id === 'pearl' ? count + 2 : 0,
      crit,
      ...(volley ? { bossAttack: attack() } : {}),
    });
  }
  host.onEvent('cast');
}
