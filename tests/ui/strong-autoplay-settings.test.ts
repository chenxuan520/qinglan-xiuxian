import test from 'node:test';
import assert from 'node:assert/strict';
import {
  StrongAutoplaySettings,
  strongAutoplayUnlockContent,
} from '../../src/ui/strong-autoplay-settings.ts';
import {
  StrongAutoplayClient,
  STRONG_AI_UNLOCK_KEY,
} from '../../src/battle/strong-autoplay-client.ts';
import { freshSave } from '../../src/core/progress.ts';
import type { WatchPlacementOptions } from '../../src/ads/ads.ts';
import { dispatchAction } from '../../src/ui/action-controller.ts';

const flush = () => new Promise<void>((resolve) => setImmediate(resolve));
function harness() {
  const save = freshSave();
  save.autoplayBuild.mode = 'survival';
  const saved = new Map<string, string>();
  let writes = 0,
    active = true,
    failure = '',
    loads = 0,
    gate: Promise<void> | undefined;
  let watching: WatchPlacementOptions | undefined;
  const module = {
    async ensureStrongAutoplayLoaded() {
      loads++;
      await gate;
      if (failure === 'download') throw new Error('offline');
    },
    isStrongAutoplayReady: () => true,
    resetStrongAutoplayState() {},
    strongAutoplayInput: () => ({ x: 0, y: 0 }),
    strongAutoplayChoice: () => ({ index: 0, reroll: false }),
  };
  const client = new StrongAutoplayClient(
    async () => module,
    () => ({
      getItem: (key) => saved.get(key) ?? null,
      setItem(key, value) {
        if (failure === 'unlock') throw new Error('storage');
        saved.set(key, value);
      },
    }),
  );
  const settings = new StrongAutoplaySettings({
    save,
    client,
    active: () => active,
    host: () => null,
    writeSave(next) {
      if (failure === 'save') throw new Error('quota');
      assert.equal(save.autoplayBuild.mode, 'survival', '先落盘，再应用');
      assert.equal(next.autoplayBuild.mode, 'strong');
      writes++;
    },
    refresh() {},
    watch(options) {
      assert.equal(options.placement, 'strong-ai');
      watching = options;
    },
  });
  return {
    save,
    saved,
    client,
    settings,
    watching: () => watching!,
    writes: () => writes,
    loads: () => loads,
    fail: (value: string) => {
      failure = value;
    },
    active: (value: boolean) => {
      active = value;
    },
    gate: (value: Promise<void>) => {
      gate = value;
    },
  };
}

test('未解锁仅预览；关闭或切回其他策略均不写存档、不请求权重', () => {
  const h = harness();
  const before = JSON.stringify(h.save);
  assert.equal(h.settings.handleAction('autoplay-build', 'strong'), true);
  assert.equal(h.settings.view.preview, true);
  assert.match(strongAutoplayUnlockContent(h.settings.view), /观看广告永久解锁/);
  assert.equal(h.writes(), 0);
  assert.equal(h.loads(), 0);
  h.settings.handleAction('close');
  assert.equal(h.settings.view.preview, false);
  h.settings.handleAction('autoplay-build', 'strong');
  assert.equal(h.settings.handleAction('autoplay-build', 'native'), false);
  assert.equal(h.settings.view.preview, false);
  assert.equal(JSON.stringify(h.save), before);
});

test('观看完成只解锁设备；下载成功后才保存策略，adUsage不变，重复回调无效', async () => {
  const h = harness();
  const usage = structuredClone(h.save.adUsage);
  let release!: () => void;
  h.gate(
    new Promise<void>((resolve) => {
      release = resolve;
    }),
  );
  h.settings.handleAction('autoplay-build', 'strong');
  h.settings.handleAction('strong-ai-unlock');
  let claims = 0;
  h.watching().onWatched(() => claims++);
  h.watching().onWatched(() => claims++);
  assert.equal(h.saved.get(STRONG_AI_UNLOCK_KEY), '1');
  assert.equal(h.save.autoplayBuild.mode, 'survival');
  assert.equal(h.writes(), 0);
  assert.equal(claims, 1);
  release();
  await flush();
  assert.equal(h.save.autoplayBuild.mode, 'strong');
  assert.equal(h.writes(), 1);
  assert.deepEqual(h.save.adUsage, usage);
});

test('下载失败保留解锁并可重试，存档失败保留原策略后可重新保存', async () => {
  for (const failure of ['download', 'save']) {
    const h = harness();
    h.fail(failure);
    h.settings.handleAction('autoplay-build', 'strong');
    h.settings.handleAction('strong-ai-unlock');
    h.watching().onWatched();
    await flush();
    assert.equal(h.client.unlocked, true);
    assert.equal(h.save.autoplayBuild.mode, 'survival');
    assert.equal(h.settings.view.status, failure === 'download' ? 'load-error' : 'save-error');
    assert.match(strongAutoplayUnlockContent(h.settings.view), /重试/);
    h.fail('');
    h.settings.handleAction('strong-ai-retry');
    await flush();
    assert.equal(h.save.autoplayBuild.mode, 'strong');
    assert.equal(h.writes(), 1);
  }
});

test('设备写入失败可重试保存，不需要在同一面板重看广告', async () => {
  const h = harness();
  let claims = 0;
  h.fail('unlock');
  h.settings.handleAction('autoplay-build', 'strong');
  h.settings.handleAction('strong-ai-unlock');
  h.watching().onWatched(() => claims++);
  await flush();
  assert.equal(h.client.unlocked, false);
  assert.equal(h.loads(), 0);
  assert.equal(h.settings.view.status, 'unlock-error');
  assert.equal(claims, 0, '设备写入失败不能记录领取');
  h.fail('');
  h.settings.handleAction('strong-ai-retry');
  await flush();
  assert.equal(h.client.unlocked, true);
  assert.equal(h.writes(), 1);
  assert.equal(claims, 1, '成功重试仍需且只记录一次领取');
});

test('关闭、切策略、锁档后的迟到广告/下载结果不能误存或重开面板', async () => {
  for (const phase of ['ad', 'download'])
    for (const end of ['close', 'switch', 'lock']) {
      const h = harness();
      let release!: () => void;
      h.gate(
        new Promise<void>((resolve) => {
          release = resolve;
        }),
      );
      h.settings.handleAction('autoplay-build', 'strong');
      h.settings.handleAction('strong-ai-unlock');
      if (phase === 'download') h.watching().onWatched();
      if (end === 'close') h.settings.handleAction('close');
      else if (end === 'switch') h.settings.handleAction('autoplay-build', 'native');
      else h.active(false);
      if (phase === 'ad') h.watching().onWatched();
      release();
      await flush();
      assert.equal(h.writes(), 0, `${phase}/${end}`);
      assert.equal(h.save.autoplayBuild.mode, 'survival');
      assert.equal(h.client.unlocked, phase === 'download');
    }
});

test('无SDK/库存回退恰好五秒后解锁，提前关闭不发奖励', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval', 'Date'], now: 10000 });
  for (const cancel of [false, true]) {
    const h = harness();
    h.settings.handleAction('autoplay-build', 'strong');
    h.settings.handleAction('strong-ai-unlock');
    h.watching().onFallback('no-inventory', true);
    t.mock.timers.tick(4800);
    assert.equal(h.client.unlocked, false);
    if (cancel) h.settings.handleAction('close');
    t.mock.timers.tick(200);
    await flush();
    assert.equal(h.client.unlocked, !cancel);
    assert.equal(h.writes(), cancel ? 0 : 1);
  }
});

test('真实导入路由在打开文件框前取消预览与下载事务，迟到结果不保存策略', async () => {
  const h = harness();
  h.save.mortal.hometown!.stage = 'departed';
  let release!: () => void;
  h.gate(
    new Promise<void>((resolve) => {
      release = resolve;
    }),
  );
  h.settings.handleAction('autoplay-build', 'strong');
  h.settings.handleAction('strong-ai-unlock');
  h.watching().onWatched();
  let opened = 0,
    refreshed = 0;
  dispatchAction(
    {
      save: h.save,
      game: null,
      panel: 'settings',
      strongAutoplaySettings: h.settings,
      tribulationDue: () => false,
      refreshAutoplaySettings() {
        refreshed++;
      },
      document: {
        querySelector: () => ({
          click() {
            assert.equal(h.settings.view.preview, false, '打开文件框前就取消');
            opened++;
          },
        }),
      },
    } as any,
    'import-save',
  );
  assert.equal(opened, 1);
  assert.equal(refreshed, 1);
  release();
  await flush();
  assert.equal(h.client.unlocked, true);
  assert.equal(h.save.autoplayBuild.mode, 'survival');
  assert.equal(h.writes(), 0);
});
