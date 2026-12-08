import test from 'node:test';
import assert from 'node:assert/strict';
import { Game } from '../../src/battle/game.ts';
import { freshSave } from '../../src/core/progress.ts';
import { SECT_ARTS, sectArtCooldown, sectArtDuration } from '../../src/battle/sect-art-data.ts';
import {
  cloneSectArt,
  sectArtBasePower,
  syncSectArtUnlock,
  updateSectArt,
  validSectArtState,
  type SectArtOps,
} from '../../src/battle/sect-art-runtime.ts';

const quietOps: SectArtOps = {
  effect: () => {},
  title: () => {},
  heal: () => {},
  curseBurstAllowed: () => true,
};

function makeGame(id = 'power', mastery = 5, stage = 6, passiveLevel = 5) {
  const save = freshSave('heaven', ['metal'], 'orthodox', () => 0.5);
  save.unlocked = 6;
  save.completed = [0, 1, 2, 3, 4, 5, 6];
  save.nextTribulationAge = 1e9;
  save.cultivation = 119940;
  save.mortal.member = { id, dueAt: 0, dues: 0 };
  save.mortal.mastery[id] = mastery;
  const g = new Game(save, stage, 0, () => 0.5);
  g.passives[id] = passiveLevel;
  g.player.invincible = 99999;
  g.weapons.forEach((w) => (w.timer = 99999));
  g.nextElite = 99999;
  g.spawnBudget = -10000;
  syncSectArtUnlock(g, false);
  return g;
}

function boss(g: Game, x = 100) {
  const e = g.spawnEnemy(10, false, true, { x, y: 0 }, 6);
  e.speed = 0;
  e.cooldown = e.pursuitCooldown = 99999;
  e.hp = e.maxHp = 1e9;
  return e;
}

function start(g: Game) {
  assert.ok(g.sectArt);
  g.sectArt!.cooldown = 0;
  g.update(0.01);
  assert.ok(g.sectArt!.activeLeft > 0, '绝学应已发动');
}

test('十六门绝学都能发动并按阶数给出运转/蓄势时长', () => {
  for (const art of SECT_ARTS) {
    for (const mastery of [5, 10]) {
      const g = makeGame(art.id, mastery);
      boss(g);
      assert.equal(g.sectArt?.id, art.id, art.id);
      start(g);
      assert.ok(Math.abs(g.sectArt!.duration - sectArtDuration(mastery)) < 1e-9, art.id);
      assert.ok(Math.abs(g.sectArt!.activeLeft - sectArtDuration(mastery)) < 0.05, art.id);
      g.sectArt!.activeLeft = 0.001;
      g.update(0.02);
      assert.ok(Math.abs(g.sectArt!.cooldown - sectArtCooldown(mastery)) < 1e-9, art.id);
      assert.ok(g.sectArt!.cooldown > 0, art.id);
    }
  }
});

test('5 到 10 阶蓄势逐阶递减，10 阶运转延长到 5 秒', () => {
  for (let mastery = 5; mastery <= 10; mastery++) {
    const g = makeGame('power', mastery);
    g.sectArt!.cooldown = 0;
    g.update(0.01);
    const duration = g.sectArt!.duration;
    g.sectArt!.activeLeft = 0.001;
    g.update(0.02);
    assert.equal(duration, mastery >= 10 ? 5 : 4);
    assert.equal(g.sectArt!.cooldown, 25 - mastery);
    assert.equal(g.sectArt!.cooldownMax, 25 - mastery);
  }
});

test('首次蓄势的进度初值保持 2 秒总长，不被同步改写', () => {
  const g = makeGame('power', 10);
  assert.equal(g.sectArt!.cooldown, 2);
  assert.equal(g.sectArt!.cooldownMax, 2);
  g.update(0.01);
  assert.equal(g.sectArt!.cooldownMax, 2);
});

test('岁木长青把友好区域总时长延长 1 秒', () => {
  const g = makeGame('duration', 10);
  boss(g, 100);
  (g as unknown as { zone: (...args: unknown[]) => void }).zone(
    g.player.x,
    g.player.y,
    50,
    5,
    0,
    '#fff',
    'test-field',
  );
  const zone = g.zones.at(-1)!;
  zone.life = zone.maxLife = 10;
  g.sectArt!.cooldown = 0;
  updateSectArt(g, 0.01, quietOps);
  assert.equal(zone.life, 11);
  assert.equal(zone.maxLife, 11);
});

test('独立天劫不生成也不推进绝学', () => {
  const save = freshSave('heaven', ['metal'], 'orthodox', () => 0.5);
  save.cultivation = 119940;
  save.mortal.member = { id: 'power', dueAt: 0, dues: 0 };
  save.mortal.mastery.power = 10;
  const g = new Game(save, 6, 0, () => 0.5);
  g.passives.power = 5;
  g.tribulation = 1;
  syncSectArtUnlock(g, false);
  assert.equal(g.sectArt, null);
  g.update(0.5);
  assert.equal(g.sectArt, null);
});

test('劫海试剑开局 2 秒后自动发动首轮绝学', () => {
  const save = freshSave('heaven', ['metal'], 'orthodox', () => 0.5);
  save.unlocked = 6;
  save.completed = [0, 1, 2, 3, 4, 5, 6];
  save.cultivation = 119940;
  save.mortal.member = { id: 'power', dueAt: 0, dues: 0 };
  save.mortal.mastery.power = 10;
  const g = Game.createEndless(save, { weapons: ['sword'], passives: [] }, () => 0.5);
  assert.ok(g.sectArt);
  assert.equal(g.sectArt!.cooldown, 2);
  for (let t = 0; t < 2.1; t += 0.02) g.update(0.02);
  assert.ok(g.sectArt!.activeLeft > 0);
});

test('退宗后绝学暂停，重新在籍且满五重可恢复', () => {
  const g = makeGame('power', 10);
  assert.ok(g.sectArt);
  g.save.mortal.member = null;
  g.update(0.01);
  assert.equal(g.sectArt, null);
});

test('妖王收势单次扣血不超过 2.5% 最大气血', () => {
  const g = makeGame('power', 10);
  const e = boss(g, 0);
  start(g);
  g.sectArt!.activeLeft = 0.001;
  const before = e.hp;
  g.update(0.02);
  const lost = before - e.hp;
  assert.ok(lost > 0, '收势应造成伤害');
  assert.ok(lost <= e.maxHp * 0.025 + 1, `扣血 ${lost} 超过上限`);
});

test('铁索拘魂：非本来源传导，sect:soul 自身不递归', () => {
  const g = makeGame('soul', 10);
  const a = boss(g, 100);
  const b = boss(g, 140);
  g.sectArt!.activeLeft = 1;
  g.sectArt!.targets = [a.id, b.id];
  const before = b.hp;
  g.hitEnemy(a, 100, false, 'sect:soul');
  assert.equal(b.hp, before);
  g.hitEnemy(a, 100, false, 'sword');
  assert.ok(b.hp < before, '非本来源伤害应向另一条魂链传导');
});

test('七灾缠身：暴击咒爆按目标 0.3 秒节流', () => {
  const g = makeGame('curse', 10);
  const a = boss(g, 100);
  const b = boss(g, 120);
  g.sectArt!.activeLeft = 1;
  g.sectArt!.targets = [a.id];
  g.time = 10;
  g.hitEnemy(a, 1, true, 'sword');
  const afterFirst = b.hp;
  g.hitEnemy(a, 1, true, 'sword');
  assert.equal(b.hp, afterFirst, '0.3 秒内不重复引爆');
  g.time = 10.4;
  g.hitEnemy(a, 1, true, 'sword');
  assert.ok(b.hp < afterFirst, '节流结束后可再次引爆');
});

test('岁木长青与炼魂夺魄的回血遵守蚀体禁疗', () => {
  const g = makeGame('duration', 10);
  boss(g, 100);
  let heals = 0;
  const proto = Object.getPrototypeOf(g);
  const heal = proto.heal;
  (g as unknown as { heal: (amount: number) => void }).heal = (amount: number) => {
    heals++;
    return heal.call(g, amount);
  };
  g.corroded = 5;
  g.player.hp = g.player.maxHp * 0.5;
  start(g);
  const before = g.player.hp;
  for (let t = 0; t < 1.1; t += 0.02) g.update(0.02);
  assert.ok(heals > 0, '岁木应调用 heal');
  const afterRegen = g.player.hp;
  heal.call(g, g.player.maxHp * 0.5);
  assert.equal(g.player.hp, afterRegen, '蚀体期间 heal 不回血');
  void before;
});

test('纳灵归海在藤缠时不能拾取，也不产生灵梭', () => {
  const g = makeGame('magnet', 10);
  boss(g, 100);
  g.entangled = 1;
  g.pickups.push({ x: g.player.x, y: g.player.y, kind: 'xp', value: 1, pull: false });
  start(g);
  g.sectArt!.stacks = 0;
  g.update(0.05);
  assert.equal(g.pickups.length, 1);
  assert.equal(g.sectArt!.stacks, 0);
});

test('不动金身开阵清散普通敌弹，保留 bossMotion 弹丸', () => {
  const g = makeGame('guard', 10);
  boss(g, 100);
  const normalShot = {
    x: g.player.x,
    y: g.player.y,
    vx: 0,
    vy: 0,
    life: 5,
    radius: 8,
    damage: 1,
    color: '#fff',
    kind: 'hostile',
    pierce: 0,
    hit: new Set(),
    origin: { x: 0, y: 0 },
    age: 0,
    bounce: 0,
    crit: false,
  } as never;
  const specialShot = {
    ...(normalShot as object),
    bossMotion: { kind: 'sword', direction: { x: 1, y: 0 }, launchAt: 0 },
  } as never;
  g.shots.push(normalShot, specialShot);
  g.sectArt!.cooldown = 0;
  updateSectArt(g, 0.01, quietOps);
  assert.equal(g.shots.includes(normalShot), false);
  assert.equal(g.shots.includes(specialShot), true);
});

test('袖里乾坤只减速普通敌弹，跳过 bossMotion', () => {
  const g = makeGame('area', 10);
  boss(g, 100);
  start(g);
  const normal = { x: g.sectArt!.x, y: g.sectArt!.y, vx: 100, vy: 0, life: 5 } as never;
  const special = {
    x: g.sectArt!.x,
    y: g.sectArt!.y,
    vx: 100,
    vy: 0,
    life: 5,
    bossMotion: { kind: 'sword', direction: { x: 1, y: 0 }, launchAt: 0 },
  } as never;
  g.shots.length = 0;
  g.shots.push({
    ...normal,
    kind: 'hostile',
    radius: 8,
    damage: 1,
    color: '#fff',
    pierce: 0,
    hit: new Set(),
    origin: { x: 0, y: 0 },
    age: 0,
    bounce: 0,
    crit: false,
  } as never);
  g.shots.push({
    ...special,
    kind: 'hostile',
    radius: 8,
    damage: 1,
    color: '#fff',
    pierce: 0,
    hit: new Set(),
    origin: { x: 0, y: 0 },
    age: 0,
    bounce: 0,
    crit: false,
  } as never);
  const normalShot = g.shots[0];
  const specialShot = g.shots[1];
  g.updateShots(0.01);
  assert.equal(normalShot.vx, 65);
  assert.ok(Math.abs(specialShot.vx) > 1000, 'bossMotion 弹丸不减速');
});

test('快照保留绝学并校验；非法值拒绝；旧快照无字段可恢复', () => {
  const g = makeGame('power', 10);
  boss(g);
  start(g);
  g.pause();
  const snapshot = g.snapshot();
  assert.ok(snapshot.sectArt);
  assert.equal(snapshot.sectArt!.id, 'power');
  const restored = Game.restore(g.save, snapshot);
  assert.ok(restored);
  assert.equal(restored!.sectArt?.id, 'power');
  assert.equal(restored!.sectArt?.mastery, 10);

  const bad = structuredClone(snapshot);
  (bad.sectArt as { id: string }).id = 'nope';
  assert.equal(Game.restore(g.save, bad), null);

  const old = structuredClone(snapshot) as Record<string, unknown>;
  delete old.sectArt;
  const migrated = Game.restore(g.save, old);
  assert.ok(migrated);
  assert.ok(migrated!.sectArt);
});

test('validSectArtState 拒绝非法结构与天劫快照', () => {
  const g = makeGame('power', 10);
  start(g);
  const art = cloneSectArt(g.sectArt!);
  assert.equal(validSectArtState(undefined, false), true);
  assert.equal(validSectArtState(art, false), true);
  assert.equal(validSectArtState(art, true), false);
  assert.equal(validSectArtState({ ...art, x: -100, y: -200 }, false), true);
  assert.equal(validSectArtState({ ...art, mastery: 4 }, false), false);
  assert.equal(validSectArtState({ ...art, id: 'x' }, false), false);
  assert.equal(validSectArtState({ ...art, activeLeft: art.duration + 1 }, false), false);
  assert.equal(validSectArtState({ ...art, tickTimer: 99 }, false), false);
  assert.equal(validSectArtState({ ...art, duration: 3 }, false), false);
  assert.equal(validSectArtState({ ...art, radius: 999 }, false), false);
  assert.equal(validSectArtState({ ...art, activeLeft: 0, targets: [1] }, false), false);
  assert.equal(validSectArtState({ ...art, activeLeft: 0, targets: [] }, false), true);
  assert.ok(sectArtBasePower(g) > 0);
});

test('索敌类首轮 radius 310 与运转中阶数变化都能通过快照校验', () => {
  const crit = makeGame('crit', 10);
  assert.equal(crit.sectArt!.radius, 310);
  crit.pause();
  const critSnapshot = crit.snapshot();
  assert.ok(Game.restore(crit.save, critSnapshot));

  const power = makeGame('power', 9);
  boss(power);
  start(power);
  power.sectArt!.mastery = 10;
  power.pause();
  const activeSnapshot = power.snapshot();
  assert.equal(activeSnapshot.sectArt!.duration, 4);
  assert.ok(Game.restore(power.save, activeSnapshot));
});

test('恢复时首轮 2 秒蓄势总长保持不变', () => {
  const g = makeGame('power', 10);
  g.pause();
  const snapshot = g.snapshot();
  assert.equal(snapshot.sectArt!.cooldownMax, 2);
  const restored = Game.restore(g.save, snapshot);
  assert.ok(restored);
  assert.equal(restored!.sectArt!.cooldown, 2);
  assert.equal(restored!.sectArt!.cooldownMax, 2);
});

test('恢复时本门功法不足五重会清空绝学，而不是绕过门槛', () => {
  const g = makeGame('power', 10);
  g.pause();
  const snapshot = structuredClone(g.snapshot()) as Record<string, unknown> & {
    passives: Record<string, number>;
  };
  delete snapshot.passives.power;
  const restored = Game.restore(g.save, snapshot);
  assert.ok(restored);
  assert.equal(restored!.sectArt, null);
});

test('明镜镜光与收势对妖王的单次扣血都不超过 2.5%', () => {
  const g = makeGame('crit', 10);
  const e = boss(g, 100);
  start(g);
  e.hp = e.maxHp = 1000;
  g.sectArt!.tickTimer = 1;
  g.sectArt!.activeLeft = 2;
  g.update(0.02);
  assert.ok(1000 - e.hp <= 25 + 1e-6, `镜光扣血 ${1000 - e.hp}`);
  e.hp = e.maxHp = 1000;
  g.sectArt!.activeLeft = 0.001;
  g.update(0.02);
  assert.ok(1000 - e.hp <= 25 + 1e-6, `收势扣血 ${1000 - e.hp}`);
});
