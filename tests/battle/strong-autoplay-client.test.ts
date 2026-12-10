import test from 'node:test';
import assert from 'node:assert/strict';
import {
  StrongAutoplayClient,
  STRONG_AI_UNLOCK_KEY,
  strongAutoplayClient,
} from '../../src/battle/strong-autoplay-client.ts';
import { Game } from '../../src/battle/game.ts';
import { autoplayChoice, autoplayInput } from '../../src/battle/autoplay.ts';
import { freshSave, readSave, SAVE_SCHEMA } from '../../src/core/progress.ts';
import { exportSave, importSave } from '../../src/core/save-transfer.ts';
import { settingsContent } from '../../src/ui/settings-ui.ts';
import { validAutoplayBuild } from '../../src/battle/autoplay-build.ts';

function harness() {
  const stored = new Map<string, string>();
  let loads = 0,
    prepares = 0,
    resets = 0,
    fail = false;
  const module = {
    async ensureStrongAutoplayLoaded() {
      prepares++;
      if (fail) throw new Error('offline');
    },
    isStrongAutoplayReady: () => !fail,
    resetStrongAutoplayState() {
      resets++;
    },
    strongAutoplayInput: () => ({ x: -1, y: 0 }),
    strongAutoplayChoice: () => ({ index: 1, reroll: false }),
  };
  const client = new StrongAutoplayClient(
    async () => {
      loads++;
      return module;
    },
    () => ({
      getItem: (key) => stored.get(key) ?? null,
      setItem: (key, value) => {
        stored.set(key, value);
      },
    }),
  );
  const save = freshSave('dual', ['wood', 'water'], 'dual', () => 0.5);
  save.autoplay = true;
  save.autoplayBuild.mode = 'strong';
  const game = new Game(save, 0, 0, () => 0.5);
  game.choices = [
    { type: 'weapon', id: 'sword', level: 2 },
    { type: 'passive', id: 'guard', level: 1 },
  ];
  return {
    client,
    stored,
    module,
    game,
    setFail(value: boolean) {
      fail = value;
    },
    counts: () => ({ loads, prepares, resets }),
  };
}

test('源码默认关闭：导入超强档保留设置但不显示入口、代理不发请求', () => {
  assert.equal(strongAutoplayClient, null);
  const save = freshSave();
  save.autoplayBuild = { mode: 'strong', targets: ['ice', 'skull', '', '', '', ''] };
  assert.ok(validAutoplayBuild(save.autoplayBuild));
  const imported = importSave(exportSave(save)).save;
  assert.deepEqual(imported.autoplayBuild, save.autoplayBuild);
  const html = settingsContent(imported);
  assert.doesNotMatch(html, /value="strong"|data-strong-help|strong-ai-unlock|weights-v1/);
  assert.match(html, /value="default" selected/);
  const game = new Game(imported, 0, 0, () => 0.5);
  game.choices = game.makeChoices();
  const choice = autoplayChoice(game),
    input = autoplayInput(game);
  game.save.autoplayBuild.mode = 'default';
  assert.deepEqual(autoplayChoice(game), choice);
  assert.deepEqual(autoplayInput(game), input);
});

test('schema51升级到52保留普通策略与进度，同版本strong档完整往返', () => {
  assert.equal(SAVE_SCHEMA, 52);
  const save = freshSave();
  save.cultivation = 3210;
  save.autoplayBuild.mode = 'survival';
  const old = readSave(JSON.stringify({ ...save, schema: 51 }));
  assert.equal(old.status, 'ok');
  assert.equal(old.save.schema, 52);
  assert.equal(old.save.cultivation, 3210);
  assert.deepEqual(old.save.autoplayBuild, save.autoplayBuild);
  save.autoplayBuild.mode = 'strong';
  const canonical = readSave(JSON.stringify(save)).save;
  const roundtrip = importSave(exportSave(canonical));
  assert.deepEqual(roundtrip.save.autoplayBuild, save.autoplayBuild);
  assert.deepEqual(
    JSON.parse(exportSave(roundtrip.save)).save,
    JSON.parse(exportSave(canonical)).save,
  );
});

test('未解锁无懒加载；完成设备保存才预载，一次加载复用，策略/手动切换立即退回', async () => {
  const h = harness();
  assert.equal(await h.client.preload(), false);
  assert.equal(h.client.input(h.game), null);
  assert.equal(h.counts().loads, 0);
  h.client.unlock();
  assert.equal(h.stored.get(STRONG_AI_UNLOCK_KEY), '1');
  await Promise.all([h.client.preload(), h.client.preload()]);
  assert.equal(h.counts().loads, 1);
  assert.equal(h.counts().prepares, 1);
  assert.deepEqual(h.client.input(h.game), { x: -1, y: 0 });
  assert.deepEqual(h.client.choice(h.game), { index: 1, reroll: false });
  h.game.save.autoplayBuild.mode = 'default';
  assert.equal(h.client.input(h.game), null);
  assert.equal(h.client.choice(h.game), null);
  h.game.save.autoplayBuild.mode = 'strong';
  h.game.save.autoplay = false;
  assert.equal(h.client.input(h.game), null);
  h.client.reset();
  assert.equal(h.counts().resets, 2);
});

test('离线加载失败不在战斗每帧重试；显式重试成功且设备解锁保留', async () => {
  const h = harness();
  h.client.unlock();
  h.setFail(true);
  assert.equal(await h.client.preload(), false);
  for (let i = 0; i < 20; i++) {
    assert.equal(h.client.input(h.game), null);
    assert.equal(h.client.choice(h.game), null);
  }
  assert.equal(h.counts().prepares, 1);
  assert.equal(h.client.unlocked, true);
  h.setFail(false);
  assert.equal(await h.client.preload(true), true);
  assert.equal(h.counts().prepares, 2);
});

test('无尽克隆存档的旧开关不盖过实时控制状态，走位与选技统一使用当前策略', async () => {
  const h = harness();
  h.game.save.autoplay = false;
  const endless = Game.createEndless(
    h.game.save,
    { weapons: [h.game.save.starter], passives: [] },
    () => 0.5,
  );
  endless.choices = h.game.choices;
  h.client.unlock();
  await h.client.preload();
  h.game.save.autoplay = true;
  assert.deepEqual(h.client.input(endless, h.game.save), { x: -1, y: 0 });
  assert.deepEqual(h.client.choice(endless, h.game.save), { index: 1, reroll: false });
  assert.equal(endless.save.autoplay, false);
  h.game.save.autoplayBuild.mode = 'default';
  assert.equal(h.client.input(endless, h.game.save), null);
  assert.equal(h.client.choice(endless, h.game.save), null);
});

test('损坏推理输出、异常和非法动作回退，不消耗重悟或改动存档', async () => {
  const h = harness();
  h.client.unlock();
  await h.client.preload();
  const before = JSON.stringify(h.game.save);
  h.module.strongAutoplayInput = () => ({ x: NaN, y: Infinity });
  assert.equal(h.client.input(h.game), null);
  h.module.strongAutoplayInput = () => {
    throw new Error('bad');
  };
  assert.equal(h.client.input(h.game), null);
  h.module.strongAutoplayChoice = () => ({ index: 3, reroll: false });
  assert.equal(h.client.choice(h.game), null);
  h.game.rerolls = 0;
  h.module.strongAutoplayChoice = () => ({ index: 0, reroll: true });
  assert.equal(h.client.choice(h.game), null);
  assert.equal(JSON.stringify(h.game.save), before);
});

test('设备存储拒绝时不假装永久解锁', () => {
  const client = new StrongAutoplayClient(
    async () => {
      throw new Error('must-not-load');
    },
    () => ({
      getItem: () => null,
      setItem: () => {
        throw new Error('denied');
      },
    }),
  );
  assert.throws(() => client.unlock(), /denied/);
  assert.equal(client.unlocked, false);
});
