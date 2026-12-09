import test from 'node:test';
import assert from 'node:assert/strict';
import { Game } from '../../src/battle/game.ts';
import { freshSave, type SaveData } from '../../src/core/progress.ts';
import {
  FINAL_TRIAL_STAGE,
  dualPassiveSynergy,
  type CultivationPath,
} from '../../src/core/data.ts';

function makeGame(path: CultivationPath, passives: Record<string, number> = {}) {
  const save = freshSave('heaven', ['metal'], path, () => 0.5);
  save.unlocked = FINAL_TRIAL_STAGE;
  save.completed = [0, 1, 2, 3, 4, 5, 6];
  save.cultivation = 1e9;
  const g = new Game(save, 0, 0, () => 0.5);
  g.passives = { ...passives };
  return g;
}

function immortalSave(path: CultivationPath = 'dual'): SaveData {
  const save = freshSave('heaven', ['metal'], path, () => 0.5);
  save.unlocked = FINAL_TRIAL_STAGE;
  save.completed = [0, 1, 2, 3, 4, 5, 6];
  save.cultivation = 1e9;
  return save;
}

function choosePassive(g: Game, id: string, level = 5) {
  g.state = 'upgrade';
  g.choices = [{ type: 'passive', id, level } as never];
  assert.equal(g.choose(0), true);
}

test('正魔互济只在兼修生效，按门数线性缩放并锁死负面下限', () => {
  for (const path of ['orthodox', 'demonic'] as const) {
    assert.deepEqual(dualPassiveSynergy(path, { power: 5, blood: 5 }), {
      orthodoxCount: 0,
      demonicCount: 0,
      orthodoxMultiplier: 1,
      demonicDrawbackScale: 1,
    });
  }
  const cases = [
    [{}, 0, 0, 1, 1],
    [{ power: 5, blood: 5 }, 1, 1, 1.15, 0.5],
    [{ power: 5, spirit: 5, blood: 5, forbidden: 5 }, 2, 2, 1.3, 0],
    [{ power: 5, spirit: 5, area: 5, haste: 5 }, 4, 0, 1, 0],
    [{ blood: 5, curse: 5, abyss: 5, soul: 5 }, 0, 4, 1.6, 1],
  ] as const;
  for (const [passives, o, d, mult, scale] of cases) {
    const r = dualPassiveSynergy('dual', passives);
    assert.equal(r.orthodoxCount, o);
    assert.equal(r.demonicCount, d);
    assert.ok(Math.abs(r.orthodoxMultiplier - mult) < 1e-12);
    assert.ok(Math.abs(r.demonicDrawbackScale - scale) < 1e-12);
  }
  assert.equal(dualPassiveSynergy('dual', { power: 0, blood: 5 }).orthodoxCount, 0);
  assert.equal(dualPassiveSynergy('dual', { nope: 5, power: 5 }).orthodoxCount, 1);
});

test('兼修下正道功法正向效果随魔功门数放大，魔功正向不放大', () => {
  const cases = [
    ['power', 'soul', (g: Game) => g.stats.damage],
    ['haste', 'blood', (g: Game) => -g.stats.cooldown],
    ['area', 'blood', (g: Game) => g.stats.area],
    ['guard', 'soul', (g: Game) => -g.stats.armor],
    ['duration', 'blood', (g: Game) => g.stats.duration],
    ['crit', 'blood', (g: Game) => g.stats.crit],
    ['magnet', 'blood', (g: Game) => g.stats.magnet],
    ['spirit', 'blood', (g: Game) => g.stats.xp],
  ] as const;
  for (const [id, demonic, read] of cases) {
    const zero = read(makeGame('dual', {}));
    const one = read(makeGame('dual', { [id]: 5 }));
    const two = read(makeGame('dual', { [id]: 5, [demonic]: 5 }));
    const inc1 = one - zero;
    const inc2 = two - zero;
    assert.ok(Math.abs(inc1) > 1e-9, `${id} 应有可测增量`);
    assert.ok(Math.abs(inc2 / inc1 - 1.15) < 1e-9, `${id} 倍率 ${inc2 / inc1}`);
  }
});

test('兼修下 8 门魔功负面随正功门数减半，两门起归零', () => {
  const cases = [
    ['abyss', 'damage', (g: Game) => g.stats.damage, 'lower', { duration: 5, magnet: 5 }],
    ['soul', 'cooldown', (g: Game) => g.stats.cooldown, 'higher', { duration: 5, area: 5 }],
    ['bone', 'speed', (g: Game) => g.stats.speed, 'lower', { duration: 5, magnet: 5 }],
    ['blood', 'armor', (g: Game) => g.stats.armor, 'higher', { duration: 5, magnet: 5 }],
    ['curse', 'armor', (g: Game) => g.stats.armor, 'higher', { duration: 5, magnet: 5 }],
    ['forbidden', 'armor', (g: Game) => g.stats.armor, 'higher', { duration: 5, magnet: 5 }],
    ['devour', 'regen', (g: Game) => g.stats.regen, 'lower', { power: 5, haste: 5 }],
  ] as const;
  for (const [id, , read, dir, orthodox] of cases) {
    const penalty = (extra: Record<string, number>) => {
      const base = makeGame('dual', extra);
      const withDemonic = makeGame('dual', { ...extra, [id]: 5 });
      return dir === 'lower' ? read(base) - read(withDemonic) : read(withDemonic) - read(base);
    };
    const keys = Object.keys(orthodox);
    const half = { [keys[0]!]: 5 };
    const p0 = penalty({});
    const p1 = penalty(half);
    const p2 = penalty(orthodox);
    assert.ok(p0 > 1e-9, `${id} 应有负面`);
    assert.ok(Math.abs(p1 / p0 - 0.5) < 1e-9, `${id} 一正倍率 ${p1 / p0}`);
    assert.ok(p2 <= 1e-9, `${id} 两正应归零 ${p2}`);
  }
});

test('天魔气血负面同样随正功减少', () => {
  const b0 = makeGame('dual', {});
  const f0 = makeGame('dual', {});
  choosePassive(f0, 'frenzy');
  const b1 = makeGame('dual', { power: 5 });
  const f1 = makeGame('dual', { power: 5 });
  choosePassive(f1, 'frenzy');
  const b2 = makeGame('dual', { power: 5, haste: 5 });
  const f2 = makeGame('dual', { power: 5, haste: 5 });
  choosePassive(f2, 'frenzy');
  const p0 = b0.player.maxHp - f0.player.maxHp;
  const p1 = b1.player.maxHp - f1.player.maxHp;
  const p2 = b2.player.maxHp - f2.player.maxHp;
  assert.ok(p0 > 0);
  assert.ok(Math.abs(p1 / p0 - 0.5) < 1e-9, `一正倍率 ${p1 / p0}`);
  assert.ok(Math.abs(p2) <= 1, `两正应归零 ${p2}`);
});

test('冰霜减速与丹药 drawback 不被正功减免', () => {
  const g = makeGame('dual', { power: 5, haste: 5 });
  const calm = makeGame('dual', { power: 5, haste: 5 });
  g.slowed = 1;
  assert.ok(Math.abs(g.stats.speed / calm.stats.speed - 0.75) < 1e-9, '冰霜仍 25% 减速');

  const base = makeGame('dual', {});
  const full = makeGame('dual', { blood: 5 });
  const half = makeGame('dual', { blood: 5 });
  half.medicine.drawback = 0.5;
  const fullPenalty = full.stats.armor - base.stats.armor;
  const halfPenalty = half.stats.armor - base.stats.armor;
  assert.ok(fullPenalty > 0);
  assert.ok(Math.abs(halfPenalty / fullPenalty - 0.5) < 1e-9);
});

test('choose 领悟正道功法时抬高受魔功放大的气血并回血，蚀体不回血', () => {
  const zero = makeGame('dual', {});
  const plain = makeGame('dual', {});
  choosePassive(plain, 'guard');
  const boosted = makeGame('dual', { blood: 5 });
  choosePassive(boosted, 'guard');
  const incPlain = plain.player.maxHp - zero.player.maxHp;
  const incBoosted = boosted.player.maxHp - zero.player.maxHp;
  assert.ok(incPlain > 0);
  assert.ok(Math.abs(incBoosted / incPlain - 1.15) < 1e-3, `guard 倍率 ${incBoosted / incPlain}`);
  assert.equal(plain.player.hp, plain.player.maxHp);

  const corroded = makeGame('dual', { blood: 5 });
  corroded.corroded = 5;
  corroded.player.hp = corroded.player.maxHp;
  const before = corroded.player.hp;
  choosePassive(corroded, 'guard');
  assert.equal(corroded.player.hp, before, '蚀体期间不回复气血');
});

test('兼修属性在续局、劫海与天劫中生效', () => {
  const g = makeGame('dual', { power: 5, blood: 5 });
  g.player.hp = 123;
  g.pause();
  const restored = Game.restore(g.save, g.snapshot());
  assert.ok(restored);
  assert.ok(Math.abs(restored!.stats.damage - g.stats.damage) < 1e-9);
  assert.equal(restored!.player.hp, 123);

  const endlessSave = immortalSave('dual');
  const endless = Game.createEndless(endlessSave, {
    weapons: [endlessSave.starter],
    passives: ['power', 'blood'],
  });
  const reference = makeGame('dual', { power: 5, blood: 5 });
  assert.equal(endless.path, 'dual');
  assert.equal(endless.passives.power, 5);
  assert.equal(endless.passives.blood, 5);
  assert.ok(Math.abs(endless.stats.damage - reference.stats.damage) < 1e-9);
  assert.equal(endless.player.hp, endless.player.maxHp);

  const source = makeGame('dual', { power: 5, blood: 5 });
  const tribulation = Game.createTribulation(source.save, source);
  assert.equal(tribulation.path, 'dual');
  assert.equal(tribulation.passives.power, 5);
  assert.equal(tribulation.passives.blood, 5);
  assert.ok(Math.abs(tribulation.stats.damage - source.stats.damage) < 1e-9);
});

test('加入正功不会放大魔功正向收益', () => {
  const blood = makeGame('dual', { blood: 5 });
  const bloodPlus = makeGame('dual', { blood: 5, duration: 5 });
  assert.ok(Math.abs(blood.stats.damage - bloodPlus.stats.damage) < 1e-9, '血煞增伤不放大');

  const curse = makeGame('dual', { curse: 5 });
  const cursePlus = makeGame('dual', { curse: 5, power: 5 });
  assert.ok(Math.abs(curse.stats.crit - cursePlus.stats.crit) < 1e-9, '厄运暴击不放大');
  assert.ok(
    Math.abs(curse.stats.criticalDamage - cursePlus.stats.criticalDamage) < 1e-9,
    '厄运暴伤不放大',
  );

  const abyss = makeGame('dual', { abyss: 5 });
  const abyssPlus = makeGame('dual', { abyss: 5, duration: 5 });
  assert.ok(Math.abs(abyss.stats.area - abyssPlus.stats.area) < 1e-9, '九幽范围不放大');

  const devour = makeGame('dual', { devour: 5 });
  const devourPlus = makeGame('dual', { devour: 5, power: 5 });
  assert.ok(
    Math.abs(devour.stats.killHeal - devourPlus.stats.killHeal) < 1e-9,
    '噬魂斩妖回血不放大',
  );

  const bone = makeGame('dual', {});
  choosePassive(bone, 'bone');
  const bonePlus = makeGame('dual', { power: 5 });
  choosePassive(bonePlus, 'bone');
  assert.equal(bone.player.maxHp, bonePlus.player.maxHp, '白骨气血不放大');
});

test('choose 领悟魔功或正功都会立即同步受协同影响的气血', () => {
  const guardOnly = makeGame('dual', {});
  choosePassive(guardOnly, 'guard');
  const guardMax = guardOnly.player.maxHp;
  choosePassive(guardOnly, 'blood');
  assert.ok(guardOnly.player.maxHp > guardMax, '已有守身时领悟血煞应抬高气血');
  assert.equal(guardOnly.player.hp, guardOnly.player.maxHp, '应回满新增气血');

  const base = makeGame('dual', {});
  const g = makeGame('dual', {});
  choosePassive(g, 'frenzy');
  const frenzyMax = g.player.maxHp;
  assert.ok(frenzyMax < base.player.maxHp, '天魔应扣气血');
  choosePassive(g, 'power');
  const oneOrthodox = g.player.maxHp;
  assert.ok(oneOrthodox > frenzyMax, '第一门正功应恢复一半扣除');
  choosePassive(g, 'haste');
  assert.equal(g.player.maxHp, base.player.maxHp, '第二门正功应完全免除天魔扣血');
});
