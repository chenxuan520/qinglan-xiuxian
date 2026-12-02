import assert from 'node:assert/strict';
import test from 'node:test';
import { autoplayInput } from '../../src/battle/autoplay.ts';
import { Game } from '../../src/battle/game.ts';
import { MAX_RUN_LEVEL, xpNeeded } from '../../src/core/data.ts';
import { freshSave } from '../../src/core/progress.ts';

function encounter(stage = 0) {
  const fixed = () => 0.5;
  const g = new Game(freshSave('heaven', ['metal'], 'dual', fixed), stage, 0, fixed);
  g.spawnBudget = -1000;
  g.xp = xpNeeded(g.level) - 4.5 * g.stats.xp;
  g.pickups = [
    { kind: 'xp', value: 1, pull: false, x: 100, y: 0 },
    { kind: 'xp', value: 5, pull: false, x: 0, y: 115 },
  ];
  return g;
}

test('前两境可为就近的一颗足量灵气绕路，实际吸取后升级', () => {
  for (const stage of [0, 1]) {
    const g = encounter(stage);
    const level = g.level;
    g.pickups.push({ kind: 'xp', value: 50, pull: false, x: -125, y: 0 });
    assert.deepEqual(autoplayInput(g), { x: 0, y: 1 });
    for (let frame = 0; frame < 60 && g.state === 'playing'; frame++) {
      if (frame % 4 === 0) g.input = autoplayInput(g);
      g.update(1 / 30);
    }
    assert.equal(g.level, level + 1);
    assert.equal(g.state, 'upgrade');
  }
});

test('判断升级缺口时计入飞来的灵气，只在一颗结晶能补齐时绕路', () => {
  const g = encounter();
  const incoming = { ...g.pickups[1], value: 2, pull: true };
  g.pickups.push(incoming);
  g.pickups[1].value = 3;
  assert.deepEqual(autoplayInput(g), { x: 0, y: 1 });
  incoming.value = 4;
  assert.deepEqual(autoplayInput(g), { x: 1, y: 0 });
  incoming.value = 0.5;
  assert.deepEqual(autoplayInput(g), { x: 1, y: 0 });
});

test('绕路同时受相对路程和吸取距离约束', () => {
  const g = encounter();
  const { speed, magnet } = g.stats;
  for (const nearest of [100, magnet + speed * 0.7]) {
    g.pickups[0].x = nearest;
    g.pickups[1].y = Math.min(nearest + speed * 0.35, magnet + speed * 0.75);
    assert.deepEqual(autoplayInput(g), { x: 0, y: 1 });
    g.pickups[1].y += 1;
    assert.deepEqual(autoplayInput(g), { x: 1, y: 0 });
  }
});

test('其他境、天劫、妖王登场后、满级及近旁有其他掉落时，沿用普通拾取方向', () => {
  const cases = [encounter(2), encounter(6), encounter(), encounter(1), encounter(), encounter()];
  cases[2].tribulation = 1;
  cases[3].bossSpawned = true;
  cases[4].level = MAX_RUN_LEVEL;
  cases[4].xp = xpNeeded(MAX_RUN_LEVEL) - 4.5 * cases[4].stats.xp;
  cases[5].pickups[0].kind = 'chest';
  for (const g of cases) assert.deepEqual(autoplayInput(g), { x: 1, y: 0 });
});

test('四灵根 18.4/20 按实际入账判断：最近一颗够就近取，否则绕去取足量的四点结晶', () => {
  for (const [near, far] of [
    [3, 4],
    [4, 5],
  ]) {
    const fixed = () => 0.5;
    const g = new Game(freshSave('quad', undefined, 'dual', fixed), 0, 0, fixed);
    g.spawnBudget = -1000;
    for (const value of [3, 3, 5, 5, 5, 5, 5, 5, 5, 5]) {
      g.pickups.push({ kind: 'xp', x: 0, y: 0, value, pull: false });
      g.update(1 / 30);
    }
    assert.equal(g.xp, 18.4);
    assert.equal(g.stats.xp, 0.4);
    g.pickups = [
      { kind: 'xp', x: 100, y: 0, value: near, pull: false },
      { kind: 'xp', x: 0, y: 115, value: far, pull: false },
    ];
    g.input = autoplayInput(g);
    assert.deepEqual(g.input, near === 4 ? { x: 1, y: 0 } : { x: 0, y: 1 });
    for (let frame = 0; frame < 30 && g.state === 'playing'; frame++) g.update(1 / 30);
    assert.equal(g.level, 2);
    assert.equal(g.state, 'upgrade');
    assert.equal(g.xp, 0);
  }
});

test('多颗结晶在途时按远近预计入账，掉落数组顺序不影响升级目标', () => {
  for (const reverse of [false, true]) {
    const fixed = () => 0.5;
    const g = new Game(freshSave('quad', undefined, 'dual', fixed), 0, 0, fixed);
    g.spawnBudget = -1000;
    for (const value of [3, 5, 5, 5, 5, 5]) {
      g.pickups.push({ kind: 'xp', x: 0, y: 0, value, pull: false });
      g.update(0.02);
    }
    assert.equal(g.xp, 11.2);
    g.pickups = [
      { kind: 'xp', x: 0, y: -80, value: 6, pull: false },
      { kind: 'xp', x: 0, y: 43, value: 8, pull: false },
    ];
    if (reverse) g.pickups.reverse();
    g.pickups.push(
      { kind: 'xp', x: 100, y: 0, value: 8, pull: false },
      { kind: 'xp', x: 0, y: 115, value: 10, pull: false },
    );
    g.update(0.02);
    assert.deepEqual(autoplayInput(g), { x: 0, y: 1 });
    for (let i = 0; i < 120 && g.state === 'playing'; i++) {
      if (i % 6 === 0) g.input = autoplayInput(g);
      g.update(0.02);
    }
    assert.equal(g.level, 2);
    assert.ok(g.xp > 0, '拾取十点结晶后升到二级并留有灵气');
  }
});
