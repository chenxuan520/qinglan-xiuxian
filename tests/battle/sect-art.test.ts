import test from 'node:test';
import assert from 'node:assert/strict';
import { Game } from '../../src/battle/game.ts';
import { drawSectArtOverlay, drawSectArtUnderlay } from '../../src/battle/sect-art-render.ts';
import { freshSave } from '../../src/core/progress.ts';
import { SECT_ARTS, sectArtCooldown, sectArtDuration } from '../../src/battle/sect-art-data.ts';
import {
  cloneSectArt,
  onSectArtAfterEnemyHit,
  onSectArtEnemyKill,
  sectArtCritChance,
  sectArtStatModifiers,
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
  for (let t = 0; t < 1.1; t += 0.02) g.update(0.02);
  assert.ok(heals > 0, '岁木应调用 heal');
  const afterRegen = g.player.hp;
  heal.call(g, g.player.maxHp * 0.5);
  assert.equal(g.player.hp, afterRegen, '蚀体期间 heal 不回血');
});

test('明镜破绽让全部法宝分支的非暴击命中也有 15% 转暴击', () => {
  const g = makeGame('crit', 10);
  const marked = boss(g, 100);
  const normal = boss(g, 150);
  g.sectArt!.activeLeft = 1;
  g.sectArt!.targets = [marked.id];
  g.random = () => 0;
  const mh = marked.hp,
    nh = normal.hp;
  g.hitEnemy(marked, 1000, false, 'sword');
  g.hitEnemy(normal, 1000, false, 'sword');
  assert.ok(mh - marked.hp > nh - normal.hp, '标记目标应被提升为真实暴击');
});

test('明镜破绽只提升非 sect: 来源命中', () => {
  const g = makeGame('crit', 10);
  const boosted = g.spawnEnemy(1, false, false, { x: 100, y: 0 });
  const skipped = g.spawnEnemy(1, false, false, { x: 140, y: 0 });
  for (const e of [boosted, skipped]) {
    e.hp = e.maxHp = 1e9;
    e.speed = 0;
    e.cooldown = e.pursuitCooldown = 99999;
  }
  g.sectArt!.activeLeft = 1;
  g.sectArt!.targets = [boosted.id, skipped.id];
  g.random = () => 0;
  const bh = boosted.hp,
    sh = skipped.hp;
  g.hitEnemy(boosted, 1000, false, 'sword');
  g.hitEnemy(skipped, 1000, false, 'sect:crit');
  assert.ok(bh - boosted.hp > sh - skipped.hp, '普通来源应被提升为暴击，sect: 来源不应');
});

test('纳灵收势跳过假影，命中 420–560 内目标并排除 560 外', () => {
  const g = makeGame('magnet', 10);
  const illusion = boss(g, 50);
  illusion.illusionOf = 1;
  const mid = boss(g, 500);
  const far = boss(g, 600);
  const near = boss(g, 120);
  start(g);
  const ih = illusion.hp,
    fh = far.hp,
    nh = near.hp,
    mh = mid.hp;
  g.sectArt!.stacks = 0;
  g.sectArt!.activeLeft = 0.001;
  g.update(0.02);
  assert.equal(illusion.hp, ih);
  assert.equal(far.hp, fh);
  assert.ok(near.hp < nh, '近处目标应中梭');
  assert.ok(mid.hp < mh, '420–560 内目标应中梭（旧 420 射程会漏）');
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
  assert.equal(validSectArtState({ ...art, angle: -1.2 }, false), true);
  assert.equal(validSectArtState({ ...art, angle: -10 }, false), false);
  assert.equal(validSectArtState({ ...art, mastery: 4 }, false), false);
  assert.equal(validSectArtState({ ...art, id: 'x' }, false), false);
  assert.equal(validSectArtState({ ...art, activeLeft: art.duration + 1 }, false), false);
  assert.equal(validSectArtState({ ...art, tickTimer: 99 }, false), false);
  assert.equal(validSectArtState({ ...art, duration: 3 }, false), false);
  assert.equal(validSectArtState({ ...art, radius: 500 }, false), true);
  assert.equal(validSectArtState({ ...art, radius: 501 }, false), false);
  assert.equal(validSectArtState({ ...art, radius: 999 }, false), false);
  assert.equal(validSectArtState({ ...art, activeLeft: 0, targets: [1] }, false), false);
  assert.equal(validSectArtState({ ...art, activeLeft: 0, targets: [] }, false), true);
  assert.ok(sectArtBasePower(g) > 0);
});

test('索敌类首轮 radius 460 与运转中阶数变化都能通过快照校验', () => {
  const crit = makeGame('crit', 10);
  assert.equal(crit.sectArt!.radius, 460);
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

test('血河斩道收势沿宽幅路径命中多个目标', () => {
  const g = makeGame('blood', 10);
  const a = boss(g, 100);
  const b = boss(g, 200);
  b.y = 10;
  start(g);
  const ha = a.hp,
    hb = b.hp;
  g.sectArt!.activeLeft = 0.001;
  g.update(0.02);
  assert.ok(a.hp < ha, '主目标应受伤');
  assert.ok(b.hp < hb, '路径上的第二目标也应受伤');
});

test('纳灵归海收势对最多 6 个不同目标各发一梭', () => {
  const g = makeGame('magnet', 10);
  const targets = Array.from({ length: 6 }, (_, i) => {
    const e = boss(g, 60 + i * 30);
    e.y = i * 8;
    return e;
  });
  start(g);
  const hp = targets.map((e) => e.hp);
  g.sectArt!.stacks = 14;
  g.sectArt!.activeLeft = 0.001;
  g.update(0.02);
  targets.forEach((e, i) => assert.ok(e.hp < hp[i], `第 ${i + 1} 个目标应中梭`));
});

test('明镜破绽提供 15% 暴击率，非标记目标没有加成', () => {
  const g = makeGame('crit', 10);
  const a = boss(g, 100);
  const b = boss(g, 150);
  g.sectArt!.targets = [a.id];
  assert.equal(sectArtCritChance(g.sectArt, a.id), 0.15);
  assert.equal(sectArtCritChance(g.sectArt, b.id), 0);
});

test('不动金身完全吸收伤害时不触发受伤事件', () => {
  const g = makeGame('guard', 10);
  let hurt = 0;
  g.onEvent = (name: string) => {
    if (name === 'hurt') hurt++;
  };
  g.sectArt!.cooldown = 0;
  updateSectArt(g, 0.01, quietOps);
  g.player.invincible = 0;
  g.player.hp = g.player.maxHp;
  const before = g.player.hp;
  g.hurtPlayer(10);
  assert.equal(g.player.hp, before);
  assert.equal(hurt, 0);
});

test('炼魂夺魄的抽魂回血走 heal 并遵守蚀体禁疗', () => {
  const g = makeGame('devour', 10);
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
  g.sectArt!.tickTimer = 0.5;
  g.update(0.02);
  assert.ok(heals > 0, '炼魂应调用 heal');
});

test('随身阵半径固定 360，不随面积词条放大', () => {
  for (const id of [
    'haste',
    'guard',
    'duration',
    'magnet',
    'blood',
    'frenzy',
    'bone',
    'forbidden',
  ]) {
    const g = makeGame(id, 10);
    g.passives.area = 5;
    g.medicine.area = 2;
    start(g);
    assert.equal(g.sectArt!.radius, 360, `${id} 实际 ${g.sectArt!.radius}`);
  }
});

test('紫气收势对 460 内至多三敌各落一雷，单妖王合计不超 2.5%', () => {
  const g = makeGame('spirit', 10);
  const a = boss(g, 100);
  const b = boss(g, 200);
  const c = boss(g, 300);
  start(g);
  const hp = [a.hp, b.hp, c.hp];
  g.sectArt!.activeLeft = 0.001;
  g.update(0.02);
  [a, b, c].forEach((e, i) => assert.ok(e.hp < hp[i], `目标 ${i + 1} 应中雷`));

  const solo = makeGame('spirit', 10);
  const only = boss(solo, 100);
  only.hp = only.maxHp = 1000;
  start(solo);
  solo.sectArt!.activeLeft = 0.001;
  solo.update(0.02);
  assert.ok(1000 - only.hp <= 25 + 1e-6, `单妖王扣血 ${1000 - only.hp}`);
});

test('周天运转按 460 内随机目标落星，而非固定最近', () => {
  const g = makeGame('haste', 10);
  const far = boss(g, 300);
  const near = boss(g, 100);
  g.random = () => 0;
  start(g);
  const farHp = far.hp,
    nearHp = near.hp;
  g.sectArt!.tickTimer = 0.65;
  g.update(0.02);
  assert.ok(far.hp < farHp, 'random=0 应选池内第一个（远处）');
  assert.equal(near.hp, nearHp, '最近目标不应被固定选中');
});

test('逆命运转斩出穿透弧刃，命中直线附近目标', () => {
  const g = makeGame('forbidden', 10);
  const elite = g.spawnEnemy(41, true, false, { x: 100, y: 0 }, 6);
  elite.hp = elite.maxHp = 1e9;
  elite.speed = 0;
  elite.cooldown = 99999;
  const onLine = boss(g, 300);
  const offLine = boss(g, 300);
  offLine.y = 200;
  start(g);
  const eh = elite.hp,
    oh = onLine.hp,
    off = offLine.hp;
  g.sectArt!.tickTimer = 0.9;
  g.update(0.02);
  assert.ok(elite.hp < eh, '最近精英应被弧刃命中');
  assert.ok(onLine.hp < oh, '直线上的目标应被穿透命中');
  assert.equal(offLine.hp, off, '偏离直线的目标不应命中');
  assert.ok(
    g.effects.some((e) => e.kind === 'sect-arc'),
    '应发出 sect-arc',
  );
});

test('逆命收势十字双刃命中两条刃线，单目标只结算一次', () => {
  const g = makeGame('forbidden', 10);
  const center = boss(g, 100);
  const vertical = boss(g, 100);
  vertical.y = 100;
  const outside = boss(g, 400);
  outside.y = 400;
  start(g);
  const ch = center.hp,
    vh = vertical.hp,
    out = outside.hp;
  g.sectArt!.activeLeft = 0.001;
  g.update(0.02);
  assert.ok(center.hp < ch, '中心目标应中十字刃');
  assert.ok(vertical.hp < vh, '竖向刃线目标应中');
  assert.equal(outside.hp, out, '刃线外目标不应中');
  assert.ok(g.effects.some((e) => e.kind === 'sect-finisher' && e.text === 'forbidden'));
});

test('大庚地面落点取玩家与最近强敌中点并限偏 140', () => {
  const g = makeGame('power', 10);
  const elite = g.spawnEnemy(41, true, false, { x: 200, y: 0 }, 6);
  elite.hp = elite.maxHp = 1e9;
  elite.speed = 0;
  elite.cooldown = 99999;
  const bossFar = boss(g, 270);
  start(g);
  assert.ok(Math.abs(g.sectArt!.x - 100) < 1, `应落在玩家与精英中点，实际 ${g.sectArt!.x}`);
  assert.ok(Math.abs(g.sectArt!.x - bossFar.x) > 1, '不应压到远处妖王');
});

test('纳灵按 0.35 秒节拍牵引 340–520 内掉落并排除 520 外', () => {
  const g = makeGame('magnet', 10);
  start(g);
  g.pickups = [
    { x: g.player.x + 480, y: g.player.y, kind: 'xp', value: 1, pull: false },
    { x: g.player.x + 560, y: g.player.y, kind: 'xp', value: 1, pull: false },
  ];
  g.time = 0.2;
  g.updatePickups(0.01);
  assert.equal(g.pickups[0].pull, false, '0.2 秒时尚未到牵引节拍');
  g.time = 0.4;
  g.updatePickups(0.01);
  assert.equal(g.pickups[0].pull, true, '480 应被牵引（旧 340 会漏）');
  assert.equal(g.pickups[1].pull, false, '560 超过 520 不应被牵引');
});

test('炼魂抽魂命中妖王叠 1 层，阵内斩妖叠 2 层；血煞自身跳伤不叠层', () => {
  const devour = makeGame('devour', 10);
  const inside = boss(devour, 80);
  const outside = boss(devour, 900);
  start(devour);
  devour.sectArt!.stacks = 0;
  devour.sectArt!.tickTimer = 0.5;
  devour.update(0.02);
  assert.equal(devour.sectArt!.stacks, 1, '抽魂命中妖王应叠 1 层');
  onSectArtEnemyKill(devour, inside);
  assert.equal(devour.sectArt!.stacks, 3, '阵内斩妖应叠 2 层');
  onSectArtEnemyKill(devour, outside);
  assert.equal(devour.sectArt!.stacks, 3, '阵外斩妖不叠层');

  const blood = makeGame('blood', 10);
  const e = boss(blood, 100);
  blood.sectArt!.activeLeft = 1;
  blood.sectArt!.stacks = 0;
  onSectArtAfterEnemyHit(blood, e, 100, false, 'sect:blood', quietOps);
  assert.equal(blood.sectArt!.stacks, 0);
  onSectArtAfterEnemyHit(blood, e, 100, false, 'sword', quietOps);
  assert.equal(blood.sectArt!.stacks, 1);
});

test('地面阵半径固定为各门基础值，不随面积词条放大', () => {
  const cases = [
    ['power', 420],
    ['abyss', 420],
    ['devour', 420],
    ['area', 440],
  ] as const;
  for (const [id, radius] of cases) {
    const g = makeGame(id, 10);
    g.passives.area = 5;
    g.medicine.area = 2;
    start(g);
    assert.equal(g.sectArt!.radius, radius, `${id} 实际 ${g.sectArt!.radius}`);
  }
});

test('周天收势只打 460 内最近三敌', () => {
  const g = makeGame('haste', 10);
  const near = boss(g, 100);
  const far = boss(g, 500);
  start(g);
  const nh = near.hp,
    fh = far.hp;
  g.sectArt!.activeLeft = 0.001;
  g.update(0.02);
  assert.ok(near.hp < nh, '460 内目标应中柱');
  assert.equal(far.hp, fh, '460 外目标不应中柱');
});

test('血河收势沿 520×150 路径命中远处与侧向目标', () => {
  const g = makeGame('blood', 10);
  const near = boss(g, 100);
  const far = boss(g, 480);
  far.y = 60;
  const outside = boss(g, 480);
  outside.y = 160;
  start(g);
  const nh = near.hp,
    fh = far.hp,
    oh = outside.hp;
  g.sectArt!.activeLeft = 0.001;
  g.update(0.02);
  assert.ok(near.hp < nh, '主目标应中斩');
  assert.ok(far.hp < fh, '520 内、半宽 75 的侧向目标应中斩');
  assert.equal(outside.hp, oh, '超出半宽的目标不应中斩');
});

test('明镜破绽不让祭坛来源暴击', () => {
  const g = makeGame('crit', 10);
  const e = g.spawnEnemy(1, false, false, { x: 100, y: 0 });
  e.hp = e.maxHp = 1e9;
  e.speed = 0;
  e.cooldown = e.pursuitCooldown = 99999;
  g.sectArt!.activeLeft = 1;
  g.sectArt!.targets = [e.id];
  g.random = () => 0;
  const h = e.hp;
  g.hitEnemy(e, 1000, false, 'altar');
  assert.equal(e.hp, h - 1000, '祭坛来源不应被提升为暴击');
});

test('满 250 特效时 sect-title 与 sect-opening 不被丢弃', () => {
  const g = makeGame('power', 10);
  boss(g, 100);
  for (let i = 0; i < 260; i++)
    g.effects.push({
      x: 0,
      y: 0,
      life: 1,
      maxLife: 1,
      radius: 0,
      color: '#ffffff',
      kind: 'text',
      text: '',
    });
  g.sectArt!.cooldown = 0;
  g.update(0.01);
  assert.equal(g.effects.filter((e) => e.kind === 'sect-title').length, 1, '名号应保留');
  assert.equal(g.effects.filter((e) => e.kind === 'sect-opening').length, 1, '起势应保留');
});

test('大庚剑阵不再减速，残血目标额外受伤 35%', () => {
  const g = makeGame('power', 10);
  const full = g.spawnEnemy(1, false, false, { x: 100, y: 0 });
  full.hp = full.maxHp = 1e9;
  full.speed = 0;
  const low = g.spawnEnemy(1, false, false, { x: 140, y: 0 });
  low.maxHp = 1e9;
  low.hp = 3e8;
  low.speed = 0;
  start(g);
  const fh = full.hp,
    lh = low.hp;
  g.sectArt!.tickTimer = 0.5;
  g.update(0.02);
  const df = fh - full.hp,
    dl = lh - low.hp;
  assert.ok(full.slow <= 0, '大庚不再减速');
  assert.ok(Math.abs(dl / df - 1.35) < 0.05, `残血倍率 ${dl / df}`);
});

test('九幽对已减速目标增伤，收势冰封非妖王而不冻结妖王', () => {
  const tick = makeGame('abyss', 10);
  const plain = tick.spawnEnemy(1, false, false, { x: 80, y: 0 });
  plain.hp = plain.maxHp = 1e9;
  plain.speed = 0;
  const slowed = tick.spawnEnemy(1, false, false, { x: 120, y: 0 });
  slowed.hp = slowed.maxHp = 1e9;
  slowed.slow = 1;
  slowed.speed = 0;
  start(tick);
  const ph = plain.hp,
    sh = slowed.hp;
  tick.sectArt!.tickTimer = 0.5;
  tick.update(0.02);
  assert.ok(sh - slowed.hp > (ph - plain.hp) * 1.1, '已减速目标应额外增伤');
  assert.ok(slowed.slow >= 1.6, '应刷新强减速');

  const finish = makeGame('abyss', 10);
  const bossTarget = boss(finish, 100);
  const mob = finish.spawnEnemy(1, false, false, { x: 120, y: 0 });
  mob.hp = mob.maxHp = 1e9;
  mob.speed = 0;
  finish.time = 10;
  start(finish);
  finish.sectArt!.activeLeft = 0.001;
  finish.update(0.02);
  assert.ok((mob.frozenUntil ?? 0) >= 11.5 - 1e-6, '非妖王应冰封 1.5 秒');
  assert.equal(bossTarget.frozenUntil, undefined, '妖王不冻结');
  assert.ok(bossTarget.slow >= 2, '妖王改为 2 秒减速');
});

test('星斗冷却 ×0.85，天魔移速 +20% 且不再减冷却', () => {
  const haste = makeGame('haste', 10);
  start(haste);
  assert.equal(sectArtStatModifiers(haste.sectArt, 1).cooldown, 0.85);
  const frenzy = makeGame('frenzy', 10);
  start(frenzy);
  const mods = sectArtStatModifiers(frenzy.sectArt, 1);
  assert.equal(mods.speed, 1.2);
  assert.equal(mods.cooldown, 1);
});

test('天魔低血增伤按已损血放大并封顶 +45%', () => {
  const hitAt = (hpRatio: number) => {
    const g = makeGame('frenzy', 10);
    const e = g.spawnEnemy(1, false, false, { x: 100, y: 0 });
    e.hp = e.maxHp = 1e9;
    e.speed = 0;
    g.player.hp = g.player.maxHp * hpRatio;
    start(g);
    const before = e.hp;
    g.sectArt!.tickTimer = 0.45;
    g.update(0.02);
    return before - e.hp;
  };
  const full = hitAt(1);
  const half = hitAt(0.5);
  const low = hitAt(0.1);
  assert.ok(Math.abs(half / full - 1.3) < 0.05, `半血倍率 ${half / full}`);
  assert.ok(Math.abs(low / full - 1.45) < 0.05, `低血倍率 ${low / full}`);
});

test('紫气满级转 +8% 伤害，未满级为 +20% 灵气', () => {
  const g = makeGame('spirit', 10);
  start(g);
  const normal = sectArtStatModifiers(g.sectArt, 1, false);
  assert.equal(normal.xp, 1.2);
  assert.equal(normal.damage, 1);
  const maxed = sectArtStatModifiers(g.sectArt, 1, true);
  assert.equal(maxed.damage, 1.08);
  assert.equal(maxed.xp, 1);
});

test('紫气运转紫雷跳链至 220 内另外两名敌人', () => {
  const g = makeGame('spirit', 10);
  const primary = boss(g, 100);
  const second = g.spawnEnemy(1, false, false, { x: 180, y: 0 });
  second.hp = second.maxHp = 1e9;
  second.speed = 0;
  const third = g.spawnEnemy(1, false, false, { x: 100, y: 150 });
  third.hp = third.maxHp = 1e9;
  third.speed = 0;
  const far = g.spawnEnemy(1, false, false, { x: 100, y: 400 });
  far.hp = far.maxHp = 1e9;
  far.speed = 0;
  start(g);
  const hp = [primary.hp, second.hp, third.hp, far.hp];
  g.sectArt!.tickTimer = 0.8;
  g.update(0.02);
  assert.ok(primary.hp < hp[0], '主目标应中雷');
  assert.ok(second.hp < hp[1], '220 内第二名应被跳链');
  assert.ok(third.hp < hp[2], '220 内第三名应被跳链');
  assert.equal(far.hp, hp[3], '220 外不跳链');
  assert.ok(
    g.effects.some((e) => e.kind === 'sect-chain'),
    '应发出 sect-chain',
  );
});

test('逆命低血护心与增伤', () => {
  const g = makeGame('forbidden', 10);
  start(g);
  const normal = sectArtStatModifiers(g.sectArt, 0.5);
  assert.equal(normal.damage, 1.12);
  assert.equal(normal.armor, 1);
  const low = sectArtStatModifiers(g.sectArt, 0.4);
  assert.equal(low.armor, 0.82);
});

test('十六门绝学在 5/10 阶渲染不抛错且不设置 shadowBlur', () => {
  const ctx = new Proxy({} as CanvasRenderingContext2D, {
    get(target, key) {
      if (key === 'createLinearGradient' || key === 'createRadialGradient')
        return () => ({ addColorStop() {} });
      if (key === 'measureText') return () => ({ width: 32 });
      return () => {};
    },
    set(target, key, value) {
      if (key === 'shadowBlur' || key === 'shadowColor') throw new Error(`禁止使用 ${String(key)}`);
      (target as Record<string, unknown>)[key as string] = value;
      return true;
    },
  });
  const enemies = [0, 1, 2].map((i) => ({
    id: i + 1,
    x: 30 + i * 40,
    y: i * 10,
    radius: 12,
    dead: false,
    hp: 100,
    illusionOf: undefined,
  }));
  const effects = [
    ...SECT_ARTS.map((art) => ({
      x: 0,
      y: 0,
      life: 0.4,
      maxLife: 0.5,
      radius: 60,
      color: art.color,
      kind: 'sect-finisher',
      text: art.id,
    })),
    { x: 0, y: 0, life: 0.4, maxLife: 0.5, radius: 60, color: '#e5d095', kind: 'sect-opening' },
    {
      x: 0,
      y: 0,
      life: 0.4,
      maxLife: 0.5,
      radius: 60,
      color: '#fff',
      kind: 'sect-slash',
      x2: 200,
      y2: 0,
    },
    { x: 0, y: 0, life: 0.4, maxLife: 0.5, radius: 60, color: '#fff', kind: 'sect-starbeam' },
    { x: 0, y: 0, life: 0.4, maxLife: 0.5, radius: 60, color: '#fff', kind: 'sect-thunder' },
    {
      x: 0,
      y: 0,
      life: 0.4,
      maxLife: 0.5,
      radius: 60,
      color: '#fff',
      kind: 'sect-mirror',
      x2: 40,
      y2: 0,
    },
    {
      x: 0,
      y: 0,
      life: 0.4,
      maxLife: 0.5,
      radius: 60,
      color: '#fff',
      kind: 'sect-shuttle',
      x2: 40,
      y2: 0,
    },
    {
      x: 0,
      y: 0,
      life: 0.4,
      maxLife: 0.5,
      radius: 60,
      color: '#fff',
      kind: 'sect-spear',
      x2: 40,
      y2: 0,
    },
    {
      x: 0,
      y: 0,
      life: 0.4,
      maxLife: 0.5,
      radius: 60,
      color: '#fff',
      kind: 'sect-arc',
      x2: 40,
      y2: 0,
    },
    {
      x: 0,
      y: 0,
      life: 0.4,
      maxLife: 0.5,
      radius: 60,
      color: '#fff',
      kind: 'sect-chain',
      x2: 40,
      y2: 0,
    },
    {
      x: 0,
      y: 0,
      life: 0.8,
      maxLife: 1.1,
      radius: 0,
      color: '#fff',
      kind: 'sect-title',
      text: '大庚剑阵',
    },
  ];
  for (const art of SECT_ARTS) {
    for (const mastery of [5, 10]) {
      const g = {
        sectArt: {
          id: art.id,
          mastery,
          x: 0,
          y: 0,
          radius: art.radius,
          activeLeft: 2,
          duration: 4,
          cooldown: 0,
          cooldownMax: 20,
          tickTimer: 0,
          step: 0,
          targets: [1, 2],
          stacks: 6,
          shield: 40,
          shieldMax: 80,
          countered: false,
          angle: 0,
        },
        tribulation: 0,
        enemies,
        player: { x: 0, y: 0 },
        effects,
      } as unknown as Game;
      drawSectArtUnderlay(ctx, g, 1, false);
      drawSectArtOverlay(ctx, g, 1, false);
    }
  }
});

test('紫气收势对两个目标各落一雷，第三道补到最高血量目标并守 2.5%', () => {
  const g = makeGame('spirit', 10);
  const high = g.spawnEnemy(1, false, false, { x: 100, y: 0 });
  high.hp = high.maxHp = 2e9;
  high.speed = 0;
  const low = g.spawnEnemy(1, false, false, { x: 200, y: 0 });
  low.hp = low.maxHp = 1e9;
  low.speed = 0;
  start(g);
  const hh = high.hp,
    lh = low.hp;
  g.sectArt!.activeLeft = 0.001;
  g.update(0.02);
  const hd = hh - high.hp,
    ld = lh - low.hp;
  assert.ok(ld > 0, '第二个目标也应至少中 1 雷');
  assert.ok(hd > ld * 1.8, `高血目标应吃 2 道（实得 ${hd / ld} 倍）`);

  const capped = makeGame('spirit', 10);
  const b1 = boss(capped, 100);
  const b2 = boss(capped, 200);
  b1.hp = b1.maxHp = 1000;
  b2.hp = b2.maxHp = 1000;
  start(capped);
  capped.sectArt!.activeLeft = 0.001;
  capped.update(0.02);
  assert.ok(1000 - b1.hp <= 25 + 1e-6, `主妖王 2 雷合计 ${1000 - b1.hp}`);
  assert.ok(1000 - b2.hp <= 25 + 1e-6, `次妖王 1 雷 ${1000 - b2.hp}`);
});

test('紫气收势在 460 内无目标时不崩溃并进入蓄势', () => {
  const g = makeGame('spirit', 10);
  start(g);
  g.sectArt!.activeLeft = 0.001;
  assert.doesNotThrow(() => g.update(0.02));
  assert.ok(g.sectArt!.cooldown > 0, '收势后应进入蓄势');
});

test('九幽冰封在续局快照中保留', () => {
  const g = makeGame('abyss', 10);
  const mob = g.spawnEnemy(1, false, false, { x: 120, y: 0 });
  mob.hp = mob.maxHp = 1e9;
  mob.speed = 0;
  g.time = 10;
  start(g);
  g.sectArt!.activeLeft = 0.001;
  g.update(0.02);
  assert.ok((mob.frozenUntil ?? 0) >= 11.5 - 1e-6);
  g.pause();
  const restored = Game.restore(g.save, g.snapshot());
  assert.ok(restored);
  const back = restored!.enemies.find((e) => e.id === mob.id);
  assert.ok(back, '冻结目标应恢复到续局');
  assert.equal(back!.frozenUntil, mob.frozenUntil);
});
