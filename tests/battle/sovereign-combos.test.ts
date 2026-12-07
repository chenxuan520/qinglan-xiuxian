import test from 'node:test';
import assert from 'node:assert/strict';
import { Game } from '../../src/battle/game.ts';
import { freshSave } from '../../src/core/progress.ts';
import { bossSkills } from '../../src/battle/boss-skills.ts';
import { BOSS_MECHANICS } from '../../src/battle/boss-mechanics.ts';
import { autoplayInput } from '../../src/battle/autoplay.ts';

function encounter() {
  const save = freshSave('heaven', ['metal'], 'dual', () => 0.5);
  save.unlocked = 6;
  save.completed = [0, 1, 2, 3, 4, 5];
  save.cultivation = 119940;
  const g = new Game(save, 6, 0, () => 0.5);
  g.time = 400;
  g.trialBossesSpawned = 7;
  g.trialBossesDefeated = 6;
  g.nextTrialBossAt = g.nextElite = 99999;
  g.bossSpawned = true;
  g.spawnBudget = -10000;
  g.weapons[0].timer = 99999;
  g.player.invincible = 99999;
  const e = g.spawnEnemy(10, false, true, { x: -300, y: 0 }, 6);
  e.speed = 0;
  e.cooldown = e.pursuitCooldown = 99999;
  return { g, e };
}

function cast(c: ReturnType<typeof encounter>, phase: number) {
  const { g, e } = c;
  e.skillStep = phase;
  e.bossSkillQueue = bossSkills(6, true)
    .map((_, i) => i)
    .filter((i) => i !== phase);
  g.castBossSkill(e, 1, 0);
  e.cooldown = e.pursuitCooldown = 99999;
}

test('满血施放 phase 4/5 不设置连续释放标记', () => {
  for (const phase of [4, 5]) {
    const c = encounter();
    c.e.hp = c.e.maxHp;
    cast(c, phase);
    assert.equal(c.e.sovereignFollowup, undefined, `phase ${phase}`);
  }
});

test('半血金阙天兵后接天刑落劫：消费标记、生成三圈且不推进队列', () => {
  const c = encounter();
  c.e.hp = c.e.maxHp * 0.4;
  cast(c, 4);
  assert.equal(c.e.sovereignFollowup, 'judgement');
  assert.equal(c.g.notice, `九天执劫仙尊 · ${bossSkills(6, true)[4]}`);
  const step = c.e.skillStep;
  const queue = c.e.bossSkillQueue;
  c.g.zones = [];
  c.g.castBossSkill(c.e, 1, 0);
  assert.equal(c.e.sovereignFollowup, undefined);
  assert.equal(c.g.notice, '九天执劫仙尊 · 金阙天兵 · 天刑落劫');
  assert.equal(c.g.zones.filter((z) => z.kind === 'boss-judgement').length, 3);
  assert.equal(c.e.skillStep, step);
  assert.equal(c.e.bossSkillQueue, queue);
});

test('半血踏云雷袭后接折锋诛仙：0.4s 常态预警且不推进队列', () => {
  const c = encounter();
  c.e.hp = c.e.maxHp * 0.4;
  cast(c, 5);
  assert.equal(c.e.sovereignFollowup, 'sword');
  const step = c.e.skillStep;
  const queue = c.e.bossSkillQueue;
  c.g.shots = [];
  c.g.castBossSkill(c.e, 1, 0);
  assert.equal(c.e.sovereignFollowup, undefined);
  assert.equal(c.g.notice, '九天执劫仙尊 · 踏云雷袭 · 折锋诛仙');
  const sword = c.g.shots.find((shot) => shot.bossMotion?.kind === 'sword');
  assert.ok(sword);
  assert.equal(sword!.bossMotion!.kind, 'sword');
  if (sword!.bossMotion?.kind === 'sword')
    assert.equal(sword!.bossMotion.launchAt, BOSS_MECHANICS.swordWarmup);
  assert.equal(c.e.skillStep, step);
  assert.equal(c.e.bossSkillQueue, queue);
});

test('快照保留连招标记并恢复续放，非法值拒绝，死亡后清除', () => {
  const c = encounter();
  c.e.hp = c.e.maxHp * 0.4;
  cast(c, 4);
  c.g.pause();
  const snapshot = c.g.snapshot();
  assert.equal(snapshot.enemies[0].sovereignFollowup, 'judgement');
  const restored = Game.restore(c.g.save, snapshot)!;
  assert.ok(restored);
  assert.equal(restored.boss!.sovereignFollowup, 'judgement');
  restored.resume();
  restored.boss!.cooldown = 0;
  restored.castBossSkill(restored.boss!, 1, 0);
  assert.equal(restored.notice, '九天执劫仙尊 · 金阙天兵 · 天刑落劫');

  const bad = structuredClone(snapshot);
  (bad.enemies[0] as { sovereignFollowup?: string }).sovereignFollowup = 'blade';
  assert.equal(Game.restore(c.g.save, bad), null);

  const boss = restored.boss!;
  boss.sovereignFollowup = 'sword';
  restored.clearSovereignSkills();
  assert.equal(boss.sovereignFollowup, undefined);
  boss.sovereignFollowup = 'judgement';
  boss.dead = true;
  restored.updateSovereignSkills(0.01);
  assert.equal(boss.sovereignFollowup, undefined);
});

test('boss-judgement 未引爆时关闭同向惯性项，走位与普通危险区不同', () => {
  const run = (kind: string) => {
    const save = freshSave('heaven', ['metal'], 'dual', () => 0.5);
    Object.assign(save, { unlocked: 6, completed: [0, 1, 2, 3, 4, 5], cultivation: 119940 });
    const g = new Game(save, 6, 0, () => 0.5);
    g.weapons[0].timer = 999;
    g.enemies = [];
    g.shots = [];
    g.zones = [];
    g.pickups = [{ x: 320, y: 0, kind: 'xp', value: 1, pull: false }];
    g.input = { x: 0, y: 1 };
    for (let i = 0; i < 3; i++)
      g.zones.push({
        x: 65 * i,
        y: 0,
        radius: 50,
        life: 0.5,
        maxLife: 0.5,
        damage: 10,
        tick: 0,
        color: '#d2b5ff',
        kind,
        delay: 0.8 + i * 0.4,
        castDelay: 0.8,
        hostile: true,
      });
    return autoplayInput(g);
  };
  assert.notDeepEqual(run('blast'), run('boss-judgement'));
});
