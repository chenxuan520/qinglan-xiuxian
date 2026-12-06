import test from 'node:test';
import assert from 'node:assert/strict';
import { autoplayChoice, choiceScore } from '../../src/battle/autoplay.ts';
import type { Choice, Game } from '../../src/battle/game.ts';
import { TREASURES } from '../../src/core/data.ts';

interface WeaponStub {
  id: string;
  level: number;
  evolved?: boolean;
}
interface StubOptions {
  weapons?: WeaponStub[];
  passives?: Record<string, number>;
  requirements?: Record<string, string[]>;
  forge?: Record<string, number>;
  choices?: Choice[];
  build?: { mode: string; targets: string[] };
}
function stub({
  weapons = [{ id: 'sword', level: 5 }],
  passives = {},
  requirements = { sword: ['haste'], ice: ['area'] },
  forge = {},
  choices = [],
  build = { mode: 'default', targets: [] },
}: StubOptions = {}) {
  return {
    weapons: weapons.map((w) => ({ level: 6, evolved: false, ...w })),
    passives,
    player: { hp: 100, maxHp: 100 },
    evolutionRequirements: (id: string) => requirements[id] ?? [],
    choices,
    rerolls: 0,
    path: 'dual',
    time: 0,
    stageDuration: 100,
    stage: 0,
    tribulation: 0,
    save: { autoplayBuild: build, forge },
  } as unknown as Game;
}
const weapon = (id: string, level = 1): Choice => ({ type: 'weapon', id, level });
const passive = (id: string, level = 1): Choice => ({ type: 'passive', id, level });

test('零炼器时法宝与功法评分与改前一致', () => {
  const allZero = Object.fromEntries(TREASURES.map((t) => [t.id, 0]));
  const choices: Choice[] = [
    weapon('sword'),
    weapon('ice', 2),
    weapon('umbrella', 6),
    passive('area'),
    passive('haste', 2),
  ];
  for (const choice of choices) {
    assert.equal(
      choiceScore(choice, stub({ forge: allZero })),
      choiceScore(choice, stub()),
      `${choice.type}:${choice.id}`,
    );
  }
  assert.equal(choiceScore(weapon('sword'), stub()), 18);
});

test('高阶炼器非 favored 法宝反超零炼器 favored 法宝', () => {
  for (const forgeLevel of [9, 10]) {
    const g = stub({ forge: { ice: forgeLevel } });
    for (const level of [1, 2]) {
      assert.ok(
        choiceScore(weapon('ice', level), g) > choiceScore(weapon('sword', level), g),
        `${forgeLevel} 阶 ice / ${level} 级`,
      );
    }
  }
});

test('10 阶炼器法宝不压过觉醒、保命与已持法宝的觉醒前置功法', () => {
  const g = stub({
    weapons: [
      { id: 'ice', level: 6 },
      { id: 'sword', level: 5 },
    ],
    requirements: { ice: ['area'], sword: ['haste'] },
    forge: { ice: 10 },
  });
  const prerequisite = choiceScore(passive('area'), g);
  assert.ok(prerequisite >= 55);
  for (const level of [1, 2, 6]) {
    const score = choiceScore(weapon('ice', level), g);
    assert.ok(score < 100, `evolve: ${level}/${score}`);
    assert.ok(score < 120, `heal: ${level}/${score}`);
    assert.ok(score < prerequisite, `prerequisite: ${level}/${score}/${prerequisite}`);
  }
});

test('两件已持法宝同时刷出配套时，优先高阶炼器法宝的配套功法', () => {
  const g = stub({
    weapons: [
      { id: 'ice', level: 6 },
      { id: 'sword', level: 6 },
    ],
    requirements: { ice: ['area'], sword: ['haste'] },
    forge: { ice: 10 },
    choices: [passive('area'), passive('haste')],
  });
  assert.ok(choiceScore(g.choices[0], g) > choiceScore(g.choices[1], g));
  assert.equal(autoplayChoice(g)!.index, 0);
});

test('全满补位时非目标 10 阶法宝不越过 custom/native 指定法宝', () => {
  for (const build of [
    { mode: 'custom', targets: ['sword', ''] },
    { mode: 'native', targets: ['', ''] },
  ] as const) {
    const target = build.mode === 'custom' ? 'sword' : 'lightning';
    const options = {
      weapons: [
        { id: 'lightning', level: 6 },
        { id: 'fire', level: 6 },
      ],
      requirements: { ice: ['area'], sword: ['haste'], lightning: ['power'], fire: ['blood'] },
      forge: { ice: 10 },
      build,
      choices: [weapon(target, 6), weapon('ice')],
    };
    const g = stub(options);
    const noForge = stub({ ...options, forge: {} });
    assert.equal(choiceScore(weapon('ice'), g), choiceScore(weapon('ice'), noForge));
    assert.ok(choiceScore(weapon('ice'), g) < 95);
    assert.equal(autoplayChoice(g)!.index, 0, build.mode);
  }
});

test('不越权覆盖 custom 指定路线；dead 低阶新法宝不享受炼器加分', () => {
  const custom = stub({
    weapons: [
      { id: 'sword', level: 5 },
      { id: 'ice', level: 6 },
    ],
    forge: { ice: 10 },
    build: { mode: 'custom', targets: ['sword', ''] },
    choices: [weapon('sword'), weapon('ice')],
  });
  assert.equal(autoplayChoice(custom)!.index, 0);

  const requirements = { sword: ['haste'], ice: ['area'] };
  const passives = { power: 1, guard: 1, blood: 1, abyss: 1 };
  const noForge = stub({ weapons: [{ id: 'sword', level: 5 }], passives, requirements });
  const blocked = stub({
    weapons: [{ id: 'sword', level: 5 }],
    passives,
    requirements,
    forge: { ice: 5 },
  });
  assert.equal(choiceScore(weapon('ice'), blocked), choiceScore(weapon('ice'), noForge));
  const forged = stub({
    weapons: [{ id: 'sword', level: 5 }],
    passives,
    requirements,
    forge: { ice: 6 },
  });
  assert.ok(choiceScore(weapon('ice'), forged) > choiceScore(weapon('ice'), noForge));
});
