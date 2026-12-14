import test from 'node:test';
import assert from 'node:assert/strict';
import { FINAL_TRIAL_STAGE } from '../../src/core/data.ts';
import { freshSave } from '../../src/core/progress.ts';
import { STRONG_AI_UNLOCK_KEY } from '../../src/battle/strong-autoplay-client.ts';
import {
  MACRO_JOURNAL_KEY,
  MacroAiClient,
  macroAiClient,
} from '../../src/macro/macro-ai-client.ts';
import type { MacroRecommendationResult } from '../../src/macro/neural-macro.ts';
import {
  lobbyView,
  macroHeaderButton,
  macroHostingBar,
  syncLobbyMacroHosting,
} from '../../src/ui/lobby-ui.ts';

function harness() {
  const stored = new Map<string, string>();
  let loads = 0;
  let ensures = 0;
  let failLoad = false;
  let watchCallbacks:
    | Parameters<
        NonNullable<ConstructorParameters<typeof MacroAiClient>[0]>['watch'] &
          ((...args: any[]) => any)
      >[0]
    | null = null;

  const client = new MacroAiClient({
    load: async () => {
      loads++;
      const mod = await import('../../src/macro/neural-macro.ts');
      return {
        ...mod,
        ensureMacroAiLoaded: async () => {
          ensures++;
          if (failLoad) throw new Error('network');
        },
        isMacroAiReady: () => !failLoad,
        recommendMacroActions: (
          _save,
          _cycle,
          topK = 3,
          hasPendingRun = false,
        ): MacroRecommendationResult =>
          hasPendingRun
            ? { blocked: true, blocker: 'pending-run', reason: 'pending', items: [] }
            : {
                blocked: false,
                items: [
                  {
                    action: 9,
                    title: '锻骨炼体',
                    detail: '提升基础气血',
                    category: 'growth',
                    isFight: false,
                    logit: 2,
                    prob: 0.7,
                  },
                  {
                    action: 0,
                    title: '迎战青岚竹海',
                    detail: '进入第一境',
                    category: 'fight',
                    isFight: true,
                    logit: 1,
                    prob: 0.3,
                  },
                ].slice(0, topK),
              },
        prepareMacroExecution: (save, action, cycle) => ({
          ok: true,
          isFight: false,
          nextSave: structuredClone(save),
          nextCycle: { ...cycle, prepOps: cycle.prepOps + 1 },
          summary: {
            action,
            title: '锻骨炼体',
            detail: '提升基础气血',
            category: 'growth',
            isFight: false,
          },
        }),
      };
    },
    storage: () => ({
      getItem: (key) => stored.get(key) ?? null,
      setItem: (key, value) => {
        stored.set(key, value);
      },
    }),
    watch: (opts) => {
      watchCallbacks = opts;
    },
  });

  return {
    client,
    stored,
    counts: () => ({ loads, ensures }),
    setFailLoad: (v: boolean) => {
      failLoad = v;
    },
    triggerWatched: () => {
      let claimed = false;
      watchCallbacks?.onWatched(() => {
        claimed = true;
      });
      return () => claimed;
    },
  };
}

test('默认未开启构建 macroAiClient 为 null', () => {
  assert.equal(macroAiClient, null);
});

test('MacroAiClient 共用设备解锁、加载失败可重试、托管与历史上限 6 条', async () => {
  const h = harness();
  assert.equal(h.client.unlocked, false);
  assert.equal(await h.client.preload(), false);
  assert.equal(h.counts().loads, 0);

  let refreshed = 0;
  let unlockedCb = 0;
  h.client.startWatch({
    active: () => true,
    host: () => null,
    refresh: () => {
      refreshed++;
    },
    onUnlocked: () => {
      unlockedCb++;
    },
  });
  assert.equal(h.client.unlockStatus, 'watching');
  const wasClaimed = h.triggerWatched();
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(h.stored.get(STRONG_AI_UNLOCK_KEY), '1');
  assert.equal(h.client.unlocked, true);
  assert.equal(wasClaimed(), true);
  assert.equal(unlockedCb, 1);
  assert.equal(h.client.state, 'ready');
  assert.equal(h.client.unlockStatus, 'idle');
  assert.ok(refreshed >= 2);

  const save = freshSave();
  const rec = h.client.recommend(save, 3, false);
  assert.equal(rec?.blocked, false);
  assert.equal(h.client.panelView(save, false).recommendation, rec);
  h.client.invalidateRecommendation();
  assert.notEqual(h.client.recommend(save, 3, false), rec);

  const token1 = h.client.startHosting();
  assert.equal(h.client.hosting, true);
  assert.equal(h.client.stopHosting('暂停测试'), true);
  assert.equal(h.client.hosting, false);
  assert.equal(h.client.stopReason, '暂停测试');
  assert.ok(h.client.hostToken > token1);

  for (let i = 0; i < 8; i++) {
    h.client.commitStep({
      action: i,
      title: `步骤${i}`,
      detail: '',
      category: 'growth',
      isFight: false,
    });
  }
  assert.equal(h.client.history.length, 6);
  assert.equal(h.client.history[0].title, '步骤7');

  h.client.recordBattleFinished(2, false);
  h.client.recordBattleFinished(2, true);
  h.client.resetSession();
  assert.equal(h.client.history.length, 0);
});

test('存储写入失败显示 unlock-error 且加载失败保留解锁并可重载', async () => {
  const client = new MacroAiClient({
    load: async () => import('../../src/macro/neural-macro.ts'),
    storage: () => ({
      getItem: () => null,
      setItem: () => {
        throw new Error('storage-denied');
      },
    }),
    watch: (opts) => opts.onWatched(() => {}),
  });
  client.startWatch({ active: () => true, host: () => null, refresh: () => {} });
  assert.equal(client.unlockStatus, 'unlock-error');
  assert.equal(client.unlocked, false);

  const h = harness();
  h.setFailLoad(true);
  h.client.unlock();
  await h.client.activateWeights(
    () => true,
    () => {},
  );
  assert.equal(h.client.state, 'error');
  assert.equal(h.client.panelView(freshSave(), false).unlockStatus, 'load-error');
  assert.equal(h.client.unlocked, true);

  h.setFailLoad(false);
  h.client.retryUnlockAction({ active: () => true, refresh: () => {} });
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(h.client.state, 'ready');
  assert.equal(h.client.unlockStatus, 'idle');
});

test('macro-reload 使用 preload(true) 可从 load-error 恢复并同步重置 unlockStatus', async () => {
  const h = harness();
  h.setFailLoad(true);
  h.client.unlock();
  await h.client.activateWeights(
    () => true,
    () => {},
  );
  assert.equal(h.client.state, 'error');
  assert.equal(h.client.unlockStatus, 'load-error');
  assert.equal(h.client.panelView(freshSave(), false).unlockStatus, 'load-error');

  h.setFailLoad(false);
  const reloading = h.client.preload(true);
  assert.equal(h.client.state, 'loading');
  assert.equal(h.client.unlockStatus, 'loading');
  assert.equal(h.client.panelView(freshSave(), false).unlockStatus, 'loading');

  assert.equal(await reloading, true);
  assert.equal(h.client.state, 'ready');
  assert.equal(h.client.unlockStatus, 'idle');
  const view = h.client.panelView(freshSave(), false);
  assert.equal(view.unlockStatus, 'idle');
  assert.ok(view.recommendation && view.recommendation.items.length > 0);
});

test('closeUnlockWatch 与外部已解锁同步可清除残留的 unlock-error', () => {
  let denyWrite = true;
  const stored = new Map<string, string>();
  const client = new MacroAiClient({
    load: async () => import('../../src/macro/neural-macro.ts'),
    storage: () => ({
      getItem: (k) => stored.get(k) ?? null,
      setItem: (k, v) => {
        if (denyWrite) throw new Error('storage-denied');
        stored.set(k, v);
      },
    }),
    watch: (opts) => opts.onWatched(() => {}),
  });

  client.startWatch({ active: () => true, host: () => null, refresh: () => {} });
  assert.equal(client.unlockStatus, 'unlock-error');
  client.closeUnlockWatch();
  assert.equal(client.unlockStatus, 'idle');

  client.startWatch({ active: () => true, host: () => null, refresh: () => {} });
  assert.equal(client.unlockStatus, 'unlock-error');
  stored.set(STRONG_AI_UNLOCK_KEY, '1');
  denyWrite = false;
  assert.equal(client.panelView(freshSave(), false).unlockStatus, 'idle');
});

test('lobbyBannerView 在终关通关、落幕和待轮回时隐藏', () => {
  const client = new MacroAiClient({ load: async () => import('../../src/macro/neural-macro.ts') });
  const base = freshSave();
  assert.equal(client.lobbyBannerView(base).visible, false);

  const ended = structuredClone(base);
  ended.journeyEnded = true;
  assert.equal(client.lobbyBannerView(ended).visible, false);

  const farewell = structuredClone(base);
  farewell.pendingReincarnation = 'lifespan';
  assert.equal(client.lobbyBannerView(farewell).visible, false);

  const won = structuredClone(base);
  won.completed.push(FINAL_TRIAL_STAGE);
  assert.equal(client.lobbyBannerView(won).visible, false);
});

test('macroHeaderButton / macroHostingBar 与 resetSession 清空独立 AI 行动记录', () => {
  const { client, stored } = harness();
  stored.set(MACRO_JOURNAL_KEY, JSON.stringify({ life: '1:2', entries: [] }));
  assert.equal(client.readJournal(), JSON.stringify({ life: '1:2', entries: [] }));
  client.resetSession();
  assert.equal(client.readJournal(), '');

  const idleHtml = lobbyView(
    freshSave(),
    0,
    0,
    false,
    { available: false, active: false },
    null,
    true,
    true,
    false,
    { visible: true, hosting: false, extreme: false, steps: 0, statusText: '' },
  );
  assert.match(idleHtml, /class="round-button macro-header-button" data-action="macro-ai"/);
  assert.doesNotMatch(idleHtml, /macro-host-bar|macro-ai-entry/);

  assert.equal(
    macroHeaderButton({
      visible: false,
      hosting: true,
      extreme: false,
      steps: 1,
      statusText: 'x',
    }),
    '',
  );
  assert.equal(
    macroHostingBar({
      visible: true,
      hosting: false,
      extreme: false,
      steps: 0,
      statusText: '',
    }),
    '',
  );

  const hostHtml = lobbyView(
    freshSave(),
    0,
    0,
    false,
    { available: false, active: false },
    null,
    true,
    true,
    false,
    { visible: true, hosting: true, extreme: true, steps: 3, statusText: '第 3 步 · 炼体' },
  );
  assert.match(hostHtml, /macro-header-button is-hosting/);
  assert.match(hostHtml, /macro-host-bar/);
  assert.match(hostHtml, /仙途托管中/);
  assert.match(hostHtml, /第 3 步 · 炼体/);
  assert.match(hostHtml, /data-action="macro-host-stop"/);

  const classes = new Set(['round-button', 'macro-header-button', 'is-hosting']);
  const attrs = new Map<string, string>([
    ['aria-label', '问道参谋 · 仙途托管中'],
    ['title', '仙途托管中 · 点击查看或暂停'],
  ]);
  let barRemoved = false;
  const buttonStub = {
    classList: {
      toggle: (name: string, force?: boolean) => {
        if (force) classes.add(name);
        else classes.delete(name);
        return classes.has(name);
      },
    },
    setAttribute: (name: string, value: string) => attrs.set(name, value),
  };
  const barStub = {
    remove: () => {
      barRemoved = true;
    },
  };
  const rootStub = {
    querySelectorAll: (selector: string) =>
      selector === '.macro-header-button'
        ? [buttonStub]
        : selector === '.macro-host-bar'
          ? barRemoved
            ? []
            : [barStub]
          : [],
  } as unknown as ParentNode;

  syncLobbyMacroHosting(rootStub, false);
  assert.equal(classes.has('is-hosting'), false);
  assert.equal(attrs.get('aria-label'), '问道参谋');
  assert.equal(attrs.get('title'), '问道参谋 · 宏观策略与托管');
  assert.equal(barRemoved, true);
});
