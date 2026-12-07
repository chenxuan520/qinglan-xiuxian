import { realmBonuses, realmDamageMultiplier } from '../core/progress.ts';
import { spiritRootInfo, TAU, tribulationRules } from '../core/data.ts';
import { contactDamageSource } from './damage-source.ts';
import type { Game } from './game.ts';
import type { Enemy, Point, Shot } from './game-types.ts';

type TribulationHost = Pick<
  Game,
  | 'save'
  | 'stage'
  | 'difficulty'
  | 'player'
  | 'weapons'
  | 'passives'
  | 'level'
  | 'spiritRoot'
  | 'rootElements'
  | 'bossSpawned'
  | 'altar'
  | 'tribulation'
  | 'tribulationStep'
  | 'tribulationNextAt'
  | 'tribulationOpeningDamage'
  | 'time'
  | 'input'
  | 'shots'
  | 'zones'
  | 'enemies'
  | 'boss'
  | 'random'
  | 'hurtPlayer'
>;

export interface TribulationOps {
  realm(): number;
  maxHealth(): number;
  setBaseHp(value: number): void;
  spawnEnemy(type: number, elite: boolean, boss: boolean, at: Point, bossStage: number): Enemy;
  hostileShot(from: Point, nx: number, ny: number, speed: number, damage: number): Shot;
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
  announce(message: string): void;
}

const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

export function initTribulationState(
  host: TribulationHost,
  source: Game | null,
  ops: TribulationOps,
): void {
  host.tribulation = host.save.tribulations + 1;
  host.altar = null;
  if (source) {
    host.spiritRoot = source.spiritRoot;
    host.rootElements = [...source.rootElements];
    host.weapons = source.weapons.map((w) => ({ ...w, timer: 0 }));
    host.passives = { ...source.passives };
    host.level = source.level;
  } else {
    host.weapons[0].level = 6;
    host.weapons[0].evolved = true;
  }
  ops.setBaseHp(spiritRootInfo(host.spiritRoot).baseHp + realmBonuses(ops.realm()).hp);
  host.player.hp = host.player.maxHp = ops.maxHealth();
  host.player.y = 240;
  host.bossSpawned = true;
  const boss = ops.spawnEnemy(10, false, true, { x: 0, y: 0 }, 6);
  boss.hp = boss.maxHp = tribulationRules(host.tribulation).hp * realmDamageMultiplier(23);
  boss.radius = 65;
  boss.speed = 0;
  boss.damage = host.player.maxHp * tribulationRules(host.tribulation).damage;
  ops.announce(`第 ${host.tribulation} 次天劫 · 先避雷，再攻核心`);
}

export function updateTribulation(host: TribulationHost, ops: TribulationOps): void {
  const boss = host.boss;
  if (!boss) return;
  if (distance(host.player, boss) < boss.radius + 13)
    host.hurtPlayer(boss.damage, false, false, contactDamageSource(boss, host));
  if (host.time < host.tribulationNextAt) return;
  const power = host.tribulation - 1;
  const rules = tribulationRules(host.tribulation);
  const warning = rules.warning;
  const step = host.tribulationStep;
  const aim = Math.atan2(host.player.y - boss.y, host.player.x - boss.x);
  const speed = 190 + Math.min(6, power) * 25;
  const shoot = (angle: number, velocity = speed) => {
    ops.hostileShot(boss, Math.cos(angle), Math.sin(angle), velocity, boss.damage * 0.85);
    const shot = host.shots[host.shots.length - 1];
    shot.color = '#d2b5ff';
    shot.radius = 8;
    shot.life = 3.8;
  };
  const fan = (angle: number, count: number, spread: number) => {
    for (let i = 0; i < count; i++) shoot(angle + (i / (count - 1) - 0.5) * spread);
  };
  const strike = (x: number, y: number, radius: number, delay = warning) =>
    ops.zone(x, y, radius, 0.5, boss.damage, '#d2b5ff', 'blast', delay, true);
  const ring = (radius: number, count: number, gap: number, size: number, delay = warning) => {
    for (let i = 0; i < count; i++) {
      if (gap >= 0 && (i - gap + count) % count < 3) continue;
      const angle = (i / count) * TAU;
      strike(Math.cos(angle) * radius, Math.sin(angle) * radius, size, delay);
    }
  };
  if (step === 0) {
    ops.announce('天劫 · 追身三雷与雷弹 · 侧移离开标记');
    fan(aim, 3 + Math.min(4, power), 0.7);
    for (let i = 0; i < 3; i++)
      strike(
        host.player.x + host.input.x * 65 * i,
        host.player.y + host.input.y * 65 * i,
        50 + Math.min(15, power * 2),
        warning + i * 0.4,
      );
  } else if (step === 1) {
    ops.announce('天劫 · 缺月雷环 · 寻找缺口');
    const count = Math.min(24, 14 + power);
    const gap = Math.floor(host.random() * count);
    for (let i = 0; i < count; i++) {
      if ((i - gap + count) % count >= 3) shoot((i / count) * TAU, speed * 0.85);
    }
    for (let wave = 0; wave < 3; wave++)
      ring(120 + wave * 120, count, gap, 38, warning + wave * 0.3);
    if (host.tribulation >= 3) strike(host.player.x, host.player.y, 55);
  } else if (step === 2) {
    ops.announce('天劫 · 横贯雷柱与交叉弹幕 · 穿过空隙');
    for (let i = 0; i < 4; i++) fan((i * TAU) / 4 + host.time * 0.17, 3, 0.32);
    const vertical = Math.floor(host.time / 10) % 2 === 0;
    const gap = Math.floor(host.random() * 7) - 3;
    for (let i = -6; i <= 6; i++) {
      if (i === gap || i === gap + 1) continue;
      strike(vertical ? 0 : i * 70, vertical ? i * 70 : 0, 38);
      if (host.tribulation >= 5) strike(vertical ? i * 70 : 0, vertical ? 0 : i * 70, 38);
    }
  } else if (step === 3) {
    ops.announce('天劫 · 雷界收束与散射 · 返回内圈');
    fan(aim, 5 + Math.min(6, power), Math.PI * 1.2);
    ring(365, 24, -1, 68);
    if (host.tribulation >= 4) strike(host.player.x, host.player.y, 55);
  } else {
    host.zones = host.zones.filter((zone) => !zone.hostile);
    host.shots = host.shots.filter((s) => s.kind !== 'hostile');
    host.tribulationOpeningDamage = 0;
    ops.announce('天劫核心显露 · 御器反击');
    host.tribulationStep = 0;
    host.tribulationNextAt = host.time + rules.opening;
    return;
  }
  host.tribulationStep++;
  host.tribulationNextAt = host.time + rules.interval;
}
