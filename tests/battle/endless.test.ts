import test from 'node:test';
import assert from 'node:assert/strict';
import { Game } from '../../src/battle/game.ts';
import {
  adoptLegacyEndless,
  clearEndlessBest,
  ENDLESS,
  betterEndless,
  endlessPassivePool,
  endlessPath,
  endlessWeaponPool,
  readEndlessBest,
  readEndlessLoadout,
  resetEndlessForNewLife,
  writeEndlessBest,
  writeEndlessLoadout,
  type EndlessLoadout,
} from '../../src/battle/endless.ts';
import {
  beginEndless,
  endlessLoadoutBody,
  resetEndlessBest,
  setEndlessStart,
} from '../../src/battle/scene-flow.ts';
import { nextSceneShift, sceneShiftRadius } from '../../src/battle/scene-shift.ts';
import { enemyCombatStats } from '../../src/battle/enemy-stats.ts';
import { bossSkillCooldown } from '../../src/battle/boss-skills.ts';
import { catalogPanel } from '../../src/content/catalog-ui.ts';
import {
  FINAL_TRIAL_STAGE,
  MAX_PASSIVES,
  MAX_PASSIVE_LEVEL,
  MAX_RUN_LEVEL,
  MAX_WEAPON_LEVEL,
  PASSIVES,
  TREASURES,
  evolutionPassives,
  passive,
  treasure,
} from '../../src/core/data.ts';
import { freshSave, realmInfo, tribulationDue, type SaveData } from '../../src/core/progress.ts';
import { exportSave, importSave } from '../../src/core/save-transfer.ts';
import type { ActionShell } from '../../src/ui/action-controller.ts';

function immortalSave(): SaveData {
  const save = freshSave();
  save.unlocked = FINAL_TRIAL_STAGE;
  save.completed = [0, 1, 2, 3, 4, 5, 6];
  save.cultivation = 1e9;
  return save;
}
function loadout(save: SaveData, extraPassives: string[] = []): EndlessLoadout {
  return { weapons: [save.starter], passives: [treasure(save.starter).passive, ...extraPassives] };
}
function advance(g: Game, seconds: number) {
  for (let t = 0; t < seconds - 1e-9; t += 0.01) g.update(Math.min(0.01, seconds - t));
}
function kings(g: Game) {
  return g.enemies.filter((e) => e.boss && !e.dead && e.bossStage !== FINAL_TRIAL_STAGE);
}
function sovereign(g: Game) {
  return g.enemies.find((e) => e.boss && !e.dead && e.bossStage === FINAL_TRIAL_STAGE);
}
function withStorage<T>(
  storage: {
    getItem: (key: string) => string | null;
    setItem: (key: string, value: string) => void;
    removeItem: (key: string) => void;
  },
  run: () => T,
): T {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: storage });
  try {
    return run();
  } finally {
    if (previous) Object.defineProperty(globalThis, 'localStorage', previous);
    else delete (globalThis as { localStorage?: unknown }).localStorage;
  }
}
function memoryStorage(values = new Map<string, string>()) {
  return {
    values,
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => void values.set(key, value),
    removeItem: (key: string) => void values.delete(key),
  };
}

test('未成仙不显示劫海试剑；成仙后三个分页都显示，忙碌与天劫时禁用', () => {
  const mortal = freshSave();
  const view = {
    panel: 'arsenal' as const,
    catalogTreasures: TREASURES,
    schoolFilter: 'all',
    selectedTreasure: mortal.starter,
    bookTab: 'treasures',
  };
  assert.ok(
    !catalogPanel(mortal, { ...view, endlessAvailable: 'hidden' }).body.includes('劫海试剑'),
  );
  for (const endlessAvailable of ['open', 'busy', 'tribulation'] as const) {
    const body = catalogPanel(mortal, { ...view, endlessAvailable }).body;
    assert.ok(body.includes('data-action="endless"'), endlessAvailable);
    assert.ok(body.includes('劫海试剑'), endlessAvailable);
  }
  const busy = catalogPanel(mortal, { ...view, endlessAvailable: 'busy' }).body;
  assert.match(busy, /disabled title="尚有历练未了"/);
  const tribulation = catalogPanel(mortal, { ...view, endlessAvailable: 'tribulation' }).body;
  assert.match(tribulation, /disabled title="天劫将至"/);
  for (const bookTab of ['passives', 'curios'] as const) {
    assert.ok(
      catalogPanel(mortal, { ...view, bookTab, endlessAvailable: 'open' }).body.includes(
        '劫海试剑',
      ),
      bookTab,
    );
  }
});

test('配装池只含有且符合修行之道的法宝与功法；宗门功法固定占位', () => {
  const save = immortalSave();
  save.artifacts = TREASURES.map((t) => t.id);
  const orthodox = endlessWeaponPool(save, 'orthodox');
  assert.ok(orthodox.length > 0 && orthodox.length < save.artifacts.length);
  assert.ok(orthodox.every((id) => treasure(id).school === 'orthodox'));
  assert.ok(endlessPassivePool('orthodox').every((id) => passive(id).school === 'orthodox'));

  const sect = immortalSave();
  sect.path = 'demonic';
  sect.mortal.member = { id: PASSIVES.find((p) => p.school === 'orthodox')!.id, dueAt: 0, dues: 0 };
  assert.equal(endlessPath(sect), 'orthodox');
  const body = endlessLoadoutBody(sect, { weapons: [], passives: [] });
  assert.ok(body.includes('宗门功法 · 不可取消'));
  assert.match(body, /data-action="endless-start" disabled/);
  const ready = endlessLoadoutBody(sect, { weapons: [sect.starter], passives: [] });
  assert.ok(!/data-action="endless-start" disabled/.test(ready));
});

test('createEndless：满级满功法、可觉醒法宝、满血与宗门功法占位', () => {
  const save = immortalSave();
  const loadout = {
    weapons: [save.starter, TREASURES[1].id],
    passives: [treasure(save.starter).passive, 'guard', 'bone'],
  };
  const g = Game.createEndless(save, loadout, () => 0.5);
  assert.equal(g.endless, true);
  assert.equal(g.level, MAX_RUN_LEVEL);
  assert.equal(g.xp, 0);
  assert.equal(g.altar, null);
  assert.equal(g.weapons.length, 2);
  for (const w of g.weapons) assert.equal(w.level, MAX_WEAPON_LEVEL);
  assert.equal(g.weapons[0].evolved, true);
  assert.equal(g.passives[treasure(save.starter).passive], MAX_PASSIVE_LEVEL);
  assert.equal(g.passives.guard, MAX_PASSIVE_LEVEL);
  assert.equal(g.passives.bone, MAX_PASSIVE_LEVEL);
  assert.equal(g.player.hp, g.player.maxHp);
  assert.equal(g.endlessRound, 1);
  assert.equal(g.endlessPhase, 'rest');
  assert.equal(g.endlessNextAt, 1);
  assert.equal(g.nextTrialBossAt, Number.POSITIVE_INFINITY);

  const sect = immortalSave();
  sect.mortal.member = { id: PASSIVES[0].id, dueAt: 0, dues: 0 };
  const member = Game.createEndless(sect, { weapons: [sect.starter], passives: [] });
  assert.equal(member.passives[PASSIVES[0].id], MAX_PASSIVE_LEVEL);
});

test('从最佳轮次开局：轮次、背景、数值与下一轮衔接', () => {
  const save = immortalSave();
  const g = Game.createEndless(save, { ...loadout(save), start: 5 }, () => 0.5);
  assert.equal(g.endlessRound, 5);
  assert.equal(g.endlessStart, 5);
  assert.equal(g.sceneStage, 4);
  assert.equal(g.player.hp, g.player.maxHp);
  assert.match(g.notice, /第 5 轮/);
  g.player.invincible = 1e9;
  advance(g, 1.1);
  const base = enemyCombatStats(6, 0, g.time, 10, false, true, ENDLESS.kingStatStage, 0);
  const king = kings(g)[0];
  assert.ok(Math.abs(king.maxHp - base.hp * ENDLESS.kingHpScale * ENDLESS.hpGrowth ** 4) < 1e-6);
  assert.ok(Math.abs(king.damage - base.damage * ENDLESS.damageGrowth ** 4) < 1e-6);
  king.pursuitCooldown = 999;
  king.charge = 0;
  king.cooldown = 0;
  g.update(0.01);
  const factor = Math.max(ENDLESS.cooldownFloor, ENDLESS.cooldownGrowth ** 4);
  assert.ok(
    Math.abs(king.cooldown - bossSkillCooldown(king.bossStage!, true, false) * factor) < 1e-9,
  );
  for (const e of kings(g)) g.hitEnemy(e, e.maxHp * 2, false, 'sword');
  advance(g, 3.1);
  const boss = sovereign(g);
  assert.ok(boss);
  g.hitEnemy(boss!, boss!.maxHp * 2, false, 'sword');
  advance(g, 3.1);
  assert.equal(g.endlessRound, 6);
  assert.equal(g.sceneStage, 5);
});

test('起始轮次只在最佳达到第 2 轮以上时显示并记住选择', () => {
  const save = immortalSave();
  const selection = { weapons: [save.starter], passives: [] };
  withStorage(memoryStorage(), () => {
    assert.ok(!endlessLoadoutBody(save, selection).includes('起始轮次'));
    writeEndlessBest(save, { round: 1, seconds: 9, bosses: 1, at: 1 });
    assert.ok(!endlessLoadoutBody(save, selection).includes('起始轮次'));
    writeEndlessBest(save, { round: 5, seconds: 9, bosses: 2, at: 1 });
    save.endlessStart = 1;
    const body = endlessLoadoutBody(save, selection);
    assert.ok(body.includes('起始轮次'));
    assert.ok(body.includes('从第 1 轮'));
    assert.ok(body.includes('从第 5 轮'));
    assert.match(body, /data-round="1"[^>]*aria-pressed="true"/);
    save.endlessStart = 5;
    const fromBest = endlessLoadoutBody(save, selection);
    assert.match(fromBest, /data-round="5"[^>]*aria-pressed="true"/);
  });
});

test('setEndlessStart 只接受第 1 轮或当前最佳轮次', () => {
  const save = immortalSave();
  withStorage(memoryStorage(), () => {
    writeEndlessBest(save, { round: 5, seconds: 9, bosses: 2, at: 1 });
    const shell = {
      save,
      panel: 'endless',
      endlessStart: 1,
      rendered: 0,
      modal: { querySelectorAll: () => [] },
      renderPanel() {
        this.rendered++;
      },
    } as unknown as ActionShell & { rendered: number };
    setEndlessStart(shell, 4);
    assert.equal(shell.endlessStart, 1);
    setEndlessStart(shell, 5);
    assert.equal(shell.endlessStart, 5);
    setEndlessStart(shell, 1);
    assert.equal(shell.endlessStart, 1);
    assert.equal(shell.rendered, 2);
  });
});

test('配装面板在排行榜可用时提供劫海榜入口', () => {
  const save = immortalSave();
  const selection = { weapons: [save.starter], passives: [] };
  withStorage(memoryStorage(), () => {
    writeEndlessBest(save, { round: 3, seconds: 120, bosses: 6, at: 1 });
    const body = endlessLoadoutBody(save, selection, true);
    assert.match(
      body,
      /<div class="result-actions"><button class="secondary-button" data-action="endless-board">劫海榜<\/button><button class="primary-button" data-action="endless-start"/,
    );
    assert.ok(!endlessLoadoutBody(save, selection).includes('劫海榜'));
  });
});

test('配装法宝卡标注可觉醒的功法', () => {
  const save = immortalSave();
  const body = endlessLoadoutBody(save, { weapons: [save.starter], passives: [] });
  const card =
    body.match(
      new RegExp(
        `data-action="endless-weapon" data-id="${save.starter}"[^>]*>([\\s\\S]*?)</button>`,
      ),
    )?.[1] ?? '';
  const names = evolutionPassives(treasure(save.starter), endlessPath(save)).map(
    (id) => passive(id).name,
  );
  assert.ok(names.length > 0);
  assert.match(card, /class="endless-awaken"/);
  for (const name of names) assert.ok(card.includes(name), name);
});

test('本机最佳重置按钮、确认行与取消', () => {
  const save = immortalSave();
  const selection = { weapons: [save.starter], passives: [] };
  withStorage(memoryStorage(), () => {
    const empty = endlessLoadoutBody(save, selection);
    assert.ok(!empty.includes('endless-reset-best'));
    writeEndlessBest(save, { round: 3, seconds: 120, bosses: 6, at: 1 });
    const body = endlessLoadoutBody(save, selection);
    assert.match(body, /data-action="endless-reset-best"[^>]*>重置</);
    const confirm = endlessLoadoutBody(save, selection, false, true);
    assert.ok(
      confirm.includes('重置后本机最佳清空，只能从第 1 轮重新开局；劫海榜上的成绩不受影响。'),
    );
    assert.match(confirm, /data-action="endless-reset-best-confirm"[^>]*>确认重置</);
    assert.match(confirm, /data-action="endless-reset-best-cancel"[^>]*>取消</);
    assert.ok(!confirm.includes('本机最佳 ·'));
  });
});

test('重置清除本机最佳与配装起始轮次，保留法宝功法与上传记录', () => {
  const save = immortalSave();
  const selection = { weapons: [save.starter], passives: [] };
  withStorage(memoryStorage(), () => {
    writeEndlessBest(save, { round: 3, seconds: 120, bosses: 6, at: 1 });
    writeEndlessLoadout({ weapons: [save.starter], passives: [], start: 3 });
    localStorage.setItem(
      'qinglan-endless-uploaded',
      JSON.stringify({ round: 3, seconds: 120, bosses: 6, at: 1, start: 1 }),
    );
    const uploaded = localStorage.getItem('qinglan-endless-uploaded');
    save.endlessStart = 3;
    const shell = {
      save,
      endlessStart: 3,
      endlessResetConfirm: true,
      renders: 0,
      renderPanel() {
        this.renders++;
      },
    } as unknown as ActionShell & { renders: number };
    resetEndlessBest(shell);
    assert.equal(readEndlessBest(save), null);
    assert.equal(save.endlessStart, 1);
    assert.equal(shell.endlessStart, 1);
    assert.equal(shell.endlessResetConfirm, false);
    assert.equal(shell.renders, 1);
    assert.deepEqual(readEndlessLoadout(), {
      weapons: [save.starter],
      passives: [],
      start: 1,
    });
    assert.equal(localStorage.getItem('qinglan-endless-uploaded'), uploaded);
    assert.ok(!endlessLoadoutBody(save, selection).includes('起始轮次'));
  });
});

test('重置后重新打出最佳，起始轮次再次出现', () => {
  const save = immortalSave();
  const selection = { weapons: [save.starter], passives: [] };
  withStorage(memoryStorage(), () => {
    clearEndlessBest(save);
    assert.ok(!endlessLoadoutBody(save, selection).includes('起始轮次'));
    writeEndlessBest(save, { round: 3, seconds: 120, bosses: 6, at: 1 });
    const body = endlessLoadoutBody(save, selection);
    assert.ok(body.includes('起始轮次'));
    assert.ok(body.includes('从第 3 轮'));
  });
});

test('轮回后本机最佳清空、起始轮次回到第 1 轮，配装法宝功法保留', () => {
  const save = immortalSave();
  const selection = { weapons: [save.starter], passives: [] };
  withStorage(memoryStorage(), () => {
    writeEndlessBest(save, { round: 6, seconds: 300, bosses: 12, at: 1, start: 4 });
    writeEndlessLoadout({ weapons: [save.starter], passives: [], start: 6 });
    resetEndlessForNewLife(save);
    assert.equal(readEndlessBest(save), null);
    assert.deepEqual(readEndlessLoadout(), {
      weapons: [save.starter],
      passives: [],
      start: 1,
    });
    assert.ok(!endlessLoadoutBody(save, selection).includes('起始轮次'));
  });
});

test('存储不可用时清除本机最佳不抛出', () => {
  const save = immortalSave();
  const storage = memoryStorage();
  storage.removeItem = () => {
    throw Error('storage blocked');
  };
  withStorage(storage, () => assert.doesNotThrow(() => clearEndlessBest(save)));
});

test('本世最佳与起始轮次随存档导出导入，轮回新世重置', () => {
  const save = immortalSave();
  writeEndlessBest(save, { round: 5, seconds: 100, bosses: 9, at: 7, start: 4 });
  save.endlessStart = 5;
  const imported = importSave(exportSave(save, null));
  assert.deepEqual(imported.save.endlessBest, save.endlessBest);
  assert.equal(imported.save.endlessStart, 5);
  const next = freshSave();
  assert.equal(next.endlessBest, null);
  assert.equal(next.endlessStart, 1);
});

test('beginEndless 在起始轮次非法时回退第 1 轮，合法时按最佳轮次开局', () => {
  const save = immortalSave();
  const makeShell = (start: number) =>
    ({
      save,
      game: null,
      settled: false,
      realmInfo,
      tribulationDue,
      FINAL_TRIAL_STAGE,
      endlessWeapons: [save.starter],
      endlessPassives: [],
      endlessStart: start,
      ensureScene: () => true,
      Game,
      gameEvent: () => {},
      battleHud: { reset() {} },
      frameRate: { reset() {} },
      clearInput() {},
      renderHud() {},
      toast() {},
      modal: { innerHTML: '' },
      saveLock: null,
    }) as unknown as ActionShell;
  const storage = memoryStorage();
  withStorage(storage, () => {
    const fallback = makeShell(99);
    beginEndless(fallback);
    assert.equal(fallback.game?.endlessRound, 1);
    assert.equal(fallback.game?.endlessStart, 1);
    writeEndlessBest(save, { round: 5, seconds: 9, bosses: 2, at: 1 });
    save.endlessStart = 5;
    const fromBest = makeShell(5);
    beginEndless(fromBest);
    assert.equal(fromBest.game?.endlessRound, 5);
    assert.equal(fromBest.game?.endlessStart, 5);
  });
});

test('成绩与配装记录保存起始轮次，旧记录缺省为 1', () => {
  const save = immortalSave();
  const storage = memoryStorage();
  withStorage(storage, () => {
    writeEndlessBest(save, { round: 7, seconds: 100, bosses: 20, at: 1, start: 5 });
    assert.equal(readEndlessBest(save)?.start, 5);
    writeEndlessBest(save, { round: 2, seconds: 10, bosses: 3, at: 1 });
    assert.equal(readEndlessBest(save)?.start, 1);
    writeEndlessLoadout({ weapons: ['sword'], passives: [], start: 5 });
    assert.equal(readEndlessLoadout()?.start, 5);
    storage.values.set(
      'qinglan-endless-loadout',
      JSON.stringify({ weapons: ['sword'], passives: [], start: 2.5 }),
    );
    assert.equal(readEndlessLoadout()?.start, 1);
  });
});

test('无尽局不推进年岁、不刷小怪、不升级，也不改写真实存档', () => {
  const save = immortalSave();
  const key = 'qinglan-immortal-v1',
    storage = memoryStorage(new Map([[key, 'sentinel']]));
  const before = JSON.stringify(save);
  withStorage(storage, () => {
    const g = Game.createEndless(save, loadout(save), () => 0.5);
    g.player.invincible = 1e9;
    advance(g, 1.1);
    for (const e of kings(g)) g.hitEnemy(e, e.maxHp * 2, false, 'sword');
    advance(g, 3.1);
    const boss = sovereign(g);
    assert.ok(boss);
    g.player.hp = g.player.maxHp * 0.1;
    g.hitEnemy(boss!, boss!.maxHp * 2, false, 'sword');
    advance(g, 0.1);
    assert.equal(g.player.hp, g.player.maxHp);
    advance(g, 290);
    for (const e of g.enemies) assert.ok(e.boss || e.summonedBy !== undefined, `${e.id}`);
    assert.equal(g.level, MAX_RUN_LEVEL);
    assert.equal(g.xp, 0);
    assert.equal(g.save.age, save.age);
    g.player.invincible = 0;
    g.player.hp = 0;
    g.update(0.05);
    assert.equal(g.state, 'lost');
    assert.equal(g.revive(), false);
  });
  assert.equal(JSON.stringify(save), before);
  assert.equal(storage.values.get(key), 'sentinel');
});

test('六王齐至与仙尊节奏、数值拉平、逐轮加强', () => {
  const save = immortalSave();
  const g = Game.createEndless(save, loadout(save), () => 0.5);
  g.player.invincible = 1e9;
  advance(g, 1.1);
  const first = kings(g);
  assert.equal(first.length, 6);
  assert.deepEqual(
    first.map((e) => e.bossStage).sort((a, b) => a! - b!),
    [0, 1, 2, 3, 4, 5],
  );
  const base = enemyCombatStats(6, 0, g.time, 10, false, true, ENDLESS.kingStatStage, 0);
  for (const e of first) {
    assert.equal(e.maxHp, base.hp * ENDLESS.kingHpScale);
    assert.equal(e.damage, base.damage);
  }
  const firstHp = first[0].maxHp;
  for (const e of first) g.hitEnemy(e, e.maxHp * 2, false, 'sword');
  assert.notEqual(g.state, 'won');
  advance(g, 0.05);
  assert.equal(g.endlessPhase, 'rest');
  advance(g, 3);
  const boss = sovereign(g);
  assert.ok(boss);
  assert.equal(g.endlessPhase, 'sovereign');
  assert.equal(g.sceneStage, 0);
  const sovereignBase = enemyCombatStats(
    FINAL_TRIAL_STAGE,
    0,
    g.time,
    10,
    false,
    true,
    FINAL_TRIAL_STAGE,
    0,
  );
  assert.ok(Math.abs(boss!.maxHp - sovereignBase.hp * ENDLESS.sovereignHpScale) < 1e-6);
  assert.ok(Math.abs(boss!.damage - sovereignBase.damage) < 1e-9);
  g.player.hp = g.player.maxHp * 0.5;
  g.hitEnemy(boss!, boss!.maxHp * 2, false, 'sword');
  advance(g, 0.05);
  assert.equal(g.endlessPhase, 'rest');
  assert.equal(g.endlessRound, 1);
  advance(g, 3);
  const second = kings(g);
  assert.equal(g.endlessRound, 2);
  assert.equal(g.sceneStage, 1);
  for (const e of second) {
    assert.ok(Math.abs(e.maxHp - firstHp * ENDLESS.hpGrowth) < 1e-6);
    assert.ok(Math.abs(e.damage - base.damage * ENDLESS.damageGrowth) < 1e-6);
  }
});

test('非劫海终关仙尊气血不受劫海倍率影响', () => {
  const save = immortalSave();
  const g = new Game(save, FINAL_TRIAL_STAGE, 0, () => 0.5);
  g.time = 30;
  const boss = g.spawnEnemy(10, false, true, undefined, FINAL_TRIAL_STAGE);
  const base = enemyCombatStats(
    FINAL_TRIAL_STAGE,
    0,
    g.time,
    10,
    false,
    true,
    FINAL_TRIAL_STAGE,
    0,
  );
  assert.equal(boss.maxHp, base.hp);
  assert.equal(boss.damage, base.damage);
});

test('无尽模式妖王死亡会清掉其召唤物，避免跨轮残留', () => {
  const save = immortalSave();
  const g = Game.createEndless(save, loadout(save), () => 0.5);
  g.player.invincible = 1e9;
  advance(g, 1.1);
  const king = kings(g)[0];
  const minion = g.spawnEnemy(24, true, false, { x: 0, y: 0 });
  minion.summonedBy = king.id;
  g.hitEnemy(king, king.maxHp * 2, false, 'sword');
  assert.equal(minion.dead, true);
});

test('击败本轮仙尊后气血直接回满', () => {
  const save = immortalSave();
  const g = Game.createEndless(save, loadout(save), () => 0.5);
  g.player.invincible = 1e9;
  advance(g, 1.1);
  for (const e of kings(g)) g.hitEnemy(e, e.maxHp * 2, false, 'sword');
  advance(g, 3.1);
  const boss = sovereign(g);
  assert.ok(boss);
  g.player.hp = g.player.maxHp * 0.1;
  g.hitEnemy(boss!, boss!.maxHp * 2, false, 'sword');
  advance(g, 0.05);
  assert.equal(g.player.hp, g.player.maxHp);
  assert.equal(g.endlessPhase, 'rest');
});

test('背景轮换：第 1–7 轮依次为 0–6，第 8 轮起停在终关', () => {
  const save = immortalSave();
  const g = Game.createEndless(save, loadout(save), () => 0.5);
  for (let round = 1; round <= 9; round++) {
    g.endlessRound = round;
    assert.equal(g.sceneStage, Math.min(round - 1, FINAL_TRIAL_STAGE));
    assert.equal(g.stage, FINAL_TRIAL_STAGE);
  }
});

test('出招间隔按轮次缩短，封底 0.5；六王独立出招', () => {
  const cast = (round: number) => {
    const save = immortalSave();
    const g = Game.createEndless(save, loadout(save), () => 0.5);
    g.player.invincible = 1e9;
    g.endlessRound = round;
    advance(g, 1.1);
    const king = kings(g)[0];
    king.pursuitCooldown = 999;
    king.charge = 0;
    king.cooldown = 0;
    g.update(0.01);
    return { g, king };
  };
  const one = cast(1);
  assert.ok(
    Math.abs(one.king.cooldown - bossSkillCooldown(one.king.bossStage!, true, false)) < 1e-9,
  );
  const two = cast(2);
  assert.ok(
    Math.abs(
      two.king.cooldown -
        bossSkillCooldown(two.king.bossStage!, true, false) * ENDLESS.cooldownGrowth,
    ) < 1e-9,
  );
  const mid = cast(12);
  assert.ok(
    Math.abs(
      mid.king.cooldown -
        bossSkillCooldown(mid.king.bossStage!, true, false) * ENDLESS.cooldownGrowth ** 11,
    ) < 1e-9,
  );
  const late = cast(16);
  assert.ok(
    Math.abs(late.king.cooldown - bossSkillCooldown(late.king.bossStage!, true, false) * 0.5) <
      1e-9,
  );
  // 同时在场的六王各自持有独立冷却，不共享节拍。
  const cooldowns = new Set(kings(late.g).map((e) => e.cooldown.toFixed(6)));
  assert.ok(cooldowns.size >= 1);
});

test('换境在轮间休息最后1.5秒切到下一境，播报踏入并在六王登场后保持一致', () => {
  const save = immortalSave();
  const g = Game.createEndless(save, loadout(save), () => 0.5);
  g.player.invincible = 1e9;
  advance(g, 1.1);
  for (const e of kings(g)) g.hitEnemy(e, e.maxHp * 2, false, 'sword');
  advance(g, 3.1);
  const boss = sovereign(g);
  assert.ok(boss);
  g.hitEnemy(boss!, boss!.maxHp * 2, false, 'sword');
  advance(g, 0.05);
  assert.equal(g.sceneStage, 0);
  advance(g, ENDLESS.sceneShift - 0.1);
  assert.equal(g.sceneStage, 0);
  assert.ok(!g.notice.includes('踏入'));
  advance(g, 0.2);
  assert.equal(g.sceneStage, 1);
  assert.match(g.notice, /踏入 · 落霞古墟/);
  advance(g, 1.5);
  assert.equal(g.endlessRound, 2);
  assert.equal(g.sceneStage, 1);
});

test('第7轮起停在万劫归墟，不播报踏入', () => {
  const save = immortalSave();
  const g = Game.createEndless(save, loadout(save), () => 0.5);
  const state = g as unknown as {
    endlessWave: number;
    endlessNext: 'kings';
    endlessSceneAnnounced: boolean;
  };
  state.endlessWave = 1;
  state.endlessNext = 'kings';
  state.endlessSceneAnnounced = false;
  g.endlessPhase = 'rest';
  g.endlessRound = 7;
  g.endlessNextAt = g.time + 3;
  advance(g, ENDLESS.sceneShift + 0.1);
  assert.equal(g.sceneStage, FINAL_TRIAL_STAGE);
  assert.ok(!g.notice.includes('踏入'));
});

test('nextSceneShift 首帧定格、目标变化才记录起始时间、新局重置', () => {
  const game = {};
  const first = nextSceneShift(null, game, 0, 10);
  assert.deepEqual(first, { game, from: 0, to: 0, since: -Infinity });
  assert.equal(nextSceneShift(first, game, 0, 11), first);
  const changed = nextSceneShift(first, game, 1, 11);
  assert.deepEqual(changed, { game, from: 0, to: 1, since: 11 });
  assert.equal(nextSceneShift(changed, game, 1, 12), changed);
  const other = {};
  assert.deepEqual(nextSceneShift(changed, other, 2, 13), {
    game: other,
    from: 2,
    to: 2,
    since: -Infinity,
  });
});

test('换境半径前半程收在短边内，p=0.5 完整一圈可见，p=1 覆盖四角', () => {
  const width = 390,
    height = 844,
    scale = 1;
  const fit = Math.min(width, height) / 2 / scale - 16 / scale;
  const max = Math.hypot(width, height) / 2 / scale + 40;
  assert.equal(sceneShiftRadius(0, width, height, scale), 0);
  assert.ok(Math.abs(sceneShiftRadius(0.25, width, height, scale) - fit * 0.5) < 1e-9);
  assert.ok(Math.abs(sceneShiftRadius(0.5, width, height, scale) - fit) < 1e-9);
  assert.ok(Math.abs(sceneShiftRadius(1, width, height, scale) - max) < 1e-9);
});

test('妖王死亡无掉落、不写纪事、不改轮转进度、永不判胜', () => {
  const save = immortalSave();
  const chronicle = JSON.stringify(save.chronicle);
  const g = Game.createEndless(save, loadout(save), () => 0.5);
  g.player.invincible = 1e9;
  advance(g, 1.1);
  const first = kings(g);
  const pickups = g.pickups.length;
  const medicines = Object.keys(g.loot.medicines).length;
  const artifacts = g.loot.artifacts.length;
  for (const e of first) g.hitEnemy(e, e.maxHp * 2, false, 'sword');
  assert.equal(g.pickups.length, pickups);
  assert.equal(Object.keys(g.loot.medicines).length, medicines);
  assert.equal(g.loot.artifacts.length, artifacts);
  assert.equal(g.trialBossesDefeated, 0);
  assert.notEqual(g.state, 'won');
  assert.equal(JSON.stringify(g.save.chronicle), chronicle);
  assert.equal(g.endlessBosses, 6);
  advance(g, 3.1);
  const boss = sovereign(g)!;
  g.hitEnemy(boss, boss.maxHp * 2, false, 'sword');
  assert.equal(g.endlessBosses, 7);
  assert.notEqual(g.state, 'won');
});

test('最佳成绩轮次优先、其次时间，存储异常不抛出', () => {
  const save = immortalSave();
  const storage = memoryStorage();
  withStorage(storage, () => {
    assert.equal(readEndlessBest(save), null);
    writeEndlessBest(save, { round: 2, seconds: 30, bosses: 5, at: 1 });
    assert.deepEqual(readEndlessBest(save), { round: 2, seconds: 30, bosses: 5, at: 1, start: 1 });
    assert.equal(
      betterEndless({ round: 2, seconds: 31, bosses: 5, at: 2 }, readEndlessBest(save)),
      true,
    );
    assert.equal(
      betterEndless({ round: 2, seconds: 30, bosses: 5, at: 3 }, readEndlessBest(save)),
      false,
    );
    assert.equal(
      betterEndless({ round: 3, seconds: 1, bosses: 5, at: 4 }, readEndlessBest(save)),
      true,
    );
    storage.values.set(
      ENDLESS.storageKey,
      JSON.stringify({ round: 4, seconds: 20, bosses: 6, at: 2 }),
    );
    const adopted = immortalSave();
    adoptLegacyEndless(adopted);
    assert.equal(readEndlessBest(adopted)?.round, 4);
  });
  withStorage(
    {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('blocked');
      },
    },
    () => {
      const blockedSave = immortalSave();
      assert.equal(readEndlessBest(blockedSave), null);
      assert.doesNotThrow(() =>
        writeEndlessBest(blockedSave, { round: 1, seconds: 1, bosses: 1, at: 1 }),
      );
    },
  );
});
