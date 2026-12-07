import test from 'node:test';
import assert from 'node:assert/strict';
import { Game } from '../../src/battle/game.ts';
import type { Zone } from '../../src/battle/game-types.ts';
import { validateRunSnapshot } from '../../src/battle/game-validation.ts';
import { zoneDamageSource } from '../../src/battle/damage-source.ts';
import { freshSave } from '../../src/core/progress.ts';
import { TreasureTrial } from '../../src/items/treasure-trial.ts';
import { damageTakenReport, fatalHitLine } from '../../src/ui/common-ui.ts';
import { deathModal, settlementModal } from '../../src/ui/lobby-ui.ts';

function game() {
  const save = freshSave('heaven', ['metal'], 'dual', () => 0.5);
  Object.assign(save, { unlocked: 6, completed: [0, 1, 2, 3, 4, 5], cultivation: 119940 });
  const g = new Game(save, 0, 0, () => 0.5);
  g.spawnBudget = -10000;
  g.nextElite = 99999;
  g.weapons[0].timer = 99999;
  g.player.hp = 1;
  g.player.invincible = 0;
  return g;
}

test('诛仙一剑致命时记录来源与实际掉血', () => {
  const g = game();
  g.player.hp = 15;
  const boss = g.spawnEnemy(10, false, true, { x: 100, y: 0 }, 6);
  const shot = g.hostileShot(boss, 1, 0, 0, 18000);
  Object.assign(shot, {
    origin: { x: -10, y: 0 },
    age: 10 / 1500,
    bossMotion: { kind: 'sword', direction: { x: 1, y: 0 }, launchAt: 0 },
  });
  g.updateShots(0);
  assert.ok(g.player.hp <= 0);
  assert.ok(g.fatalHit);
  assert.match(g.fatalHit!.source, /诛仙一剑/);
  assert.equal(g.fatalHit!.damage, 18000 * g.stats.armor);
  assert.equal(g.damageTaken[g.fatalHit!.source], 15);
});

test('地面毒瘴致命时记录区域来源', () => {
  const g = game();
  g.zones.push({
    x: g.player.x,
    y: g.player.y,
    radius: 40,
    life: 1,
    maxLife: 1,
    damage: 18000,
    tick: 0,
    color: '#fff',
    kind: 'enemy-miasma',
    delay: 0,
    hostile: true,
  });
  g.update(0.1);
  assert.ok(g.fatalHit);
  assert.equal(g.fatalHit!.source, '区域 · 毒瘴');
  assert.equal(g.fatalHit!.damage, 18000 * (g.medicine.poison ?? 1) * g.stats.armor);
  assert.ok(g.damageTaken['区域 · 毒瘴'] < 10);
});

test('灼烧持续伤害归零时记录灼烧来源', () => {
  const g = game();
  g.burning = { life: 0.05, damage: 18000 };
  g.update(0.05);
  assert.ok(g.fatalHit);
  assert.equal(g.fatalHit!.source, '持续 · 灼烧余烬');
  assert.equal(g.fatalHit!.damage, 18000);
  assert.ok(g.damageTaken['持续 · 灼烧余烬'] < 10);
});

test('借命保住 1 血时不记致命一击但计入承伤，复活清空致命来源并保留承伤', () => {
  const g = game();
  g.altar = {
    kind: 'soul',
    x: 0,
    y: 0,
    spawnAt: 0,
    expiresAt: 999,
    phase: 'accepted',
    left: false,
    regenUntil: 0,
    slowUntil: 0,
    damageUntil: 0,
    deathUntil: g.time + 10,
    thunderUntil: 0,
    nextThunderAt: 0,
    nextBacklashAt: 0,
  };
  g.player.hp = 100;
  g.hurtPlayer(150, false, false, '借命测试');
  assert.equal(g.fatalHit, null);
  assert.equal(g.damageTaken['借命测试'], Math.min(150 * g.stats.armor, 99));
  assert.ok(g.player.hp > 0);

  g.altar = null;
  g.player.invincible = 0;
  g.player.hp = 1;
  g.hurtPlayer(1e9, false, false, '致命测试');
  const taken = { ...g.damageTaken };
  assert.ok(g.fatalHit);
  assert.equal(g.fatalHit!.damage, 1e9 * g.stats.armor);
  assert.equal(g.damageTaken['致命测试'], 1);
  g.state = 'lost';
  assert.equal(g.revive(), true);
  assert.equal(g.fatalHit, null);
  assert.deepEqual(g.damageTaken, taken);
});

test('旧快照缺少致命与承伤字段时安全回退，新快照可往返', () => {
  const g = game();
  g.damageTaken = { '妖物 · 近身': 12 };
  g.fatalHit = { source: '妖物 · 近身', damage: 3 };
  const raw = JSON.parse(JSON.stringify(g.snapshot()));
  const restored = Game.restore(g.save, raw)!;
  assert.deepEqual(restored.fatalHit, g.fatalHit);
  assert.deepEqual(restored.damageTaken, g.damageTaken);

  delete raw.fatalHit;
  delete raw.damageTaken;
  assert.ok(validateRunSnapshot(g.save, raw));
  const old = Game.restore(g.save, raw)!;
  assert.equal(old.fatalHit, null);
  assert.deepEqual(old.damageTaken, {});

  const bad = JSON.parse(JSON.stringify(g.snapshot()));
  bad.fatalHit = { source: '', damage: 1 };
  assert.equal(validateRunSnapshot(g.save, bad), null);
  bad.fatalHit = null;
  bad.damageTaken = { 来源: -1 };
  assert.equal(validateRunSnapshot(g.save, bad), null);
});

test('Boss 地场、雷径与毒雾来源细分，星轨固定归属太虚劫灵', () => {
  const g = { stage: 6, tribulation: 0 };
  const z = (kind: string) => ({ kind }) as Zone;
  assert.match(zoneDamageSource(z('boss-flame'), g), /赤炎狐王.*烈焰路/);
  assert.match(zoneDamageSource(z('boss-miasma'), g), /玄甲毒君.*毒瘴/);
  assert.match(zoneDamageSource(z('boss-soul'), g), /九幽冥主.*冥域术法/);
  assert.match(zoneDamageSource(z('boss-rift'), g), /太虚劫灵.*裂隙术法/);
  assert.match(zoneDamageSource(z('boss-thunder'), g), /九天执劫仙尊.*雷域/);
  assert.match(zoneDamageSource(z('boss-sweep'), g), /太虚劫灵.*星轨扫射/);
  assert.equal(zoneDamageSource(z('enemy-thunderpath'), g), '区域 · 雷域');
  assert.equal(zoneDamageSource(z('poison'), g), '区域 · 毒雾');
});

test('法宝试演致命后不残留致命来源，但保留承伤', () => {
  const trial = new TreasureTrial('sword');
  const g = trial.game;
  g.hurtPlayer(1e9, false, false, '试演来源');
  assert.equal(g.fatalHit, null);
  assert.ok(g.damageTaken['试演来源'] > 0);
});

test('UI 展示致命来源与承伤构成', () => {
  const g = game();
  g.damageTaken = { '妖物 · 近身': 120, '区域 · 毒瘴': 30 };
  g.fatalHit = { source: '仙尊 · 诛仙一剑', damage: 42 };
  assert.equal(damageTakenReport(game()), '');
  const report = damageTakenReport(g);
  assert.match(report, /本局承伤构成/);
  assert.match(report, /妖物 · 近身/);
  assert.match(report, /80\.0%/);
  assert.match(fatalHitLine(g), /致命一击/);
  assert.match(fatalHitLine(g), /诛仙一剑/);
  assert.match(deathModal(g), /仙尊 · 诛仙一剑/);

  g.state = 'lost';
  const modal = settlementModal(
    g.save,
    g,
    { stones: 0, iron: 0, cultivation: 0, cultivationRemaining: 0, ascensionCultivation: 0 },
    '炼气一层',
  );
  assert.match(modal, /仙尊 · 诛仙一剑/);
  assert.match(modal, /本局承伤构成/);

  const escaped = game();
  escaped.fatalHit = { source: '<script>', damage: 1 };
  escaped.damageTaken = { '<script>': 1 };
  assert.match(fatalHitLine(escaped), /&lt;script&gt;/);
  assert.match(damageTakenReport(escaped), /&lt;script&gt;/);
  escaped.state = 'won';
  const won = settlementModal(
    escaped.save,
    escaped,
    { stones: 0, iron: 0, cultivation: 0, cultivationRemaining: 0, ascensionCultivation: 0 },
    '炼气一层',
  );
  assert.ok(!won.includes('致命一击'));
});
