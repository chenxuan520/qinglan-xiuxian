import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { Game } from '../../src/battle/game.ts';
import { preparationAdvice } from '../../src/battle/preparation-advice.ts';
import { DIFFICULTIES, FINAL_TRIAL_STAGE, STAGES } from '../../src/core/data.ts';
import { freshSave, realmCost, TRIBULATION_INTERVAL } from '../../src/core/progress.ts';
import { SECTS } from '../../src/town/mortal-data.ts';
import { MacroAiClient } from '../../src/macro/macro-ai-client.ts';
import { createMacroCycleState } from '../../src/macro/macro-actions.ts';
import { decodeMacroWeights } from '../../src/macro/macro-weights.ts';
import {
  canShowMacroDefeatAdvice,
  createMacroAiInstance,
  formatMacroDefeatAdvice,
  renderMacroDefeatAdvice,
  type MacroRecommendation,
  type MacroRecommendationResult,
} from '../../src/macro/neural-macro.ts';
import { settlementModal } from '../../src/ui/lobby-ui.ts';

function makeItem(overrides: Partial<MacroRecommendation> = {}): MacroRecommendation {
  return {
    action: 9,
    title: '炼体 · 淬体 → 1 阶',
    detail: '耗 30 灵石 · 1 年',
    category: 'growth',
    isFight: false,
    logit: 2,
    prob: 0.72,
    ...overrides,
  };
}

function makeRewards() {
  return {
    stones: 20,
    iron: 2,
    cultivation: 100,
    cultivationRemaining: 0,
    ascensionCultivation: 0,
  };
}

test('formatMacroDefeatAdvice 覆盖筹备、同境再战、回刷与升级四类推荐文案及备选门槛', () => {
  const save = freshSave('dual', ['metal', 'fire'], 'dual', () => 0.5);
  const saveSnap = JSON.stringify(save);

  // 1. 行前筹备 + 高概率备选（prob >= 0.08，使用 · 分隔避免双括号嵌套）
  const prepHtml = formatMacroDefeatAdvice(
    {
      blocked: false,
      items: [
        makeItem(),
        makeItem({
          action: 200,
          title: '坊市寻宝 · <赤霄>',
          detail: '耗 500 灵石（成率 55%）"测试"',
          category: 'market',
          prob: 0.19,
        }),
      ],
    },
    save,
    1,
    0,
  );
  assert.match(prepHtml, /class="preparation-advice macro-defeat-advice"/);
  assert.doesNotMatch(prepHtml, /panel-note/);
  assert.match(prepHtml, /问道参谋建议/);
  assert.match(prepHtml, /置信 72%/);
  assert.match(prepHtml, /炼体 · 淬体 → 1 阶/);
  assert.match(prepHtml, /class="macro-defeat-alt"/);
  assert.match(
    prepHtml,
    /备选：坊市寻宝 · &lt;赤霄&gt; · 耗 500 灵石<span class="macro-nowrap">（成率 55%）<\/span>&quot;测试&quot;/,
  );
  assert.match(prepHtml, /一键执行/);
  assert.doesNotMatch(prepHtml, /广告/);

  // 2. 低概率备选不渲染（prob < 0.08）
  const lowAltHtml = formatMacroDefeatAdvice(
    {
      blocked: false,
      items: [makeItem(), makeItem({ title: '次要选项', prob: 0.07 })],
    },
    save,
    0,
    0,
  );
  assert.doesNotMatch(lowAltHtml, /macro-defeat-alt/);

  // 3. 同境同难度战斗推荐
  const sameFightHtml = formatMacroDefeatAdvice(
    {
      blocked: false,
      items: [
        makeItem({
          action: 1,
          title: `出战 · ${STAGES[1].name}（初入仙途）`,
          detail: '推荐第2境历练',
          category: 'fight',
          isFight: true,
          stage: 1,
          difficulty: 0,
          prob: 0.65,
        }),
      ],
    },
    save,
    1,
    0,
  );
  assert.match(sameFightHtml, new RegExp(`可直接再战 · ${STAGES[1].name}（初入仙途）`));
  assert.match(sameFightHtml, /再入仙途/);

  // 4. 低境 / 低难度回刷推荐
  const stepDownHtml = formatMacroDefeatAdvice(
    {
      blocked: false,
      items: [
        makeItem({
          action: 0,
          title: `出战 · ${STAGES[0].name}（初入仙途）`,
          detail: '推荐第1境历练',
          category: 'fight',
          isFight: true,
          stage: 0,
          difficulty: 0,
          prob: 0.81,
        }),
      ],
    },
    save,
    2,
    1,
  );
  assert.match(stepDownHtml, new RegExp(`建议改战 · ${STAGES[0].name}（初入仙途）`));
  assert.match(stepDownHtml, /稳步积累灵石、玄铁与修为/);

  // 5. 高境 / 高难度挑战推荐保留原详情
  const stepUpHtml = formatMacroDefeatAdvice(
    {
      blocked: false,
      items: [
        makeItem({
          action: 2,
          title: `出战 · ${STAGES[2].name}（天劫）`,
          detail: '推荐第3境历练 · 妖王「霜獠妖王」',
          category: 'fight',
          isFight: true,
          stage: 2,
          difficulty: 1,
          prob: 0.58,
        }),
      ],
    },
    save,
    1,
    0,
  );
  assert.match(stepUpHtml, new RegExp(`建议改战 · ${STAGES[2].name}（${DIFFICULTIES[1].name}）`));
  assert.match(stepUpHtml, /推荐第3境历练 · 妖王「霜獠妖王」/);

  assert.equal(JSON.stringify(save), saveSnap);
});

test('canShowMacroDefeatAdvice 与 formatMacroDefeatAdvice 在终局、成仙及待办阻断时返回空字符串', () => {
  const base = freshSave('dual', ['metal', 'fire'], 'dual', () => 0.5);
  const okRec: MacroRecommendationResult = { blocked: false, items: [makeItem()] };
  assert.equal(canShowMacroDefeatAdvice(base), true);
  assert.ok(formatMacroDefeatAdvice(okRec, base, 0, 0).length > 0);
  assert.equal(
    formatMacroDefeatAdvice(
      { blocked: true, blocker: 'none', reason: '无动作', items: [] },
      base,
      0,
      0,
    ),
    '',
  );

  const blockers: Array<(s: ReturnType<typeof freshSave>) => void> = [
    (s) => s.completed.push(FINAL_TRIAL_STAGE),
    (s) => {
      s.journeyEnded = true;
    },
    (s) => {
      s.pendingReincarnation = 'lifespan';
    },
    (s) => {
      s.tribulationReturn = { stage: 0 } as typeof s.tribulationReturn;
    },
    (s) => {
      s.mortal.marketSocial = {
        ambush: {
          enemyId: 'bandit',
          enemyName: '劫修',
          stage: 0,
          cultivation: 10,
          rewardStones: 10,
        },
      } as typeof s.mortal.marketSocial;
    },
    (s) => {
      s.cultivation = realmCost(0);
      s.mortal.years = 100;
      s.mortal.member = { id: SECTS[0].id, dues: 50, dueAt: 50 };
    },
    (s) => {
      s.cultivation = Array.from({ length: 22 }, (_, i) => realmCost(i)).reduce((a, b) => a + b, 0);
      s.tribulations = 0;
      s.age = 15 + TRIBULATION_INTERVAL;
      s.nextTribulationAge = s.age;
    },
    (s) => {
      s.mortal.activity = { kind: 'escort', remaining: 1, total: 2, sect: null };
    },
    (s) => {
      s.age = 1000;
    },
  ];

  for (const apply of blockers) {
    const blocked = structuredClone(base);
    apply(blocked);
    assert.equal(canShowMacroDefeatAdvice(blocked), false);
    assert.equal(formatMacroDefeatAdvice(okRec, blocked, 0, 0), '');
  }
});

test('MacroAiClient.defeatAdvice 未解锁跳过加载，冷启动回调填充，ready 后同步输出且不污染 Top-3 缓存', async () => {
  const stored = new Map<string, string>();
  let loads = 0;
  let ensures = 0;
  let failLoad = false;
  const fakeItems: MacroRecommendation[] = [
    makeItem({ title: '推荐1', prob: 0.6 }),
    makeItem({ title: '推荐2', prob: 0.25 }),
    makeItem({ title: '推荐3', prob: 0.15 }),
  ];

  const client = new MacroAiClient({
    load: async () => {
      loads++;
      const mod = await import('../../src/macro/neural-macro.ts');
      return {
        ...mod,
        ensureMacroAiLoaded: async () => {
          ensures++;
          if (failLoad) throw new Error('network-error');
        },
        isMacroAiReady: () => !failLoad,
        recommendMacroActions: (_save, _cycle, topK = 3) => ({
          blocked: false,
          items: fakeItems.slice(0, topK),
        }),
        renderMacroDefeatAdvice: (save, _cycle, stage, difficulty) =>
          mod.formatMacroDefeatAdvice(
            { blocked: false, items: fakeItems.slice(0, 2) },
            save,
            stage,
            difficulty,
          ),
      };
    },
    storage: () => ({
      getItem: (k) => stored.get(k) ?? null,
      setItem: (k, v) => {
        stored.set(k, v);
      },
    }),
  });

  const save = freshSave();
  const callbacks: string[] = [];
  assert.equal(client.defeatAdvice(save, 0, 0), '');
  assert.equal(
    client.defeatAdvice(save, 0, 0, (html) => callbacks.push(html)),
    '',
  );
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(loads, 0);
  assert.equal(callbacks.length, 0);

  // 加载失败时不抛错，也不触发回调
  client.unlock();
  failLoad = true;
  assert.equal(
    client.defeatAdvice(save, 0, 0, (html) => callbacks.push(html)),
    '',
  );
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(client.state, 'error');
  assert.equal(loads, 1);
  assert.equal(ensures, 1);
  assert.equal(callbacks.length, 0);

  // 重置为可成功加载状态，测试冷启动预载回调 + 不污染 cachedRec（仍返回 Top-3）
  failLoad = false;
  client.state = 'idle';
  assert.equal(
    client.defeatAdvice(save, 0, 0, (html) => callbacks.push(html)),
    '',
  );
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(client.state, 'ready');
  assert.equal(callbacks.length, 1);
  assert.match(callbacks[0], /推荐1/);
  assert.match(callbacks[0], /推荐2/);

  const panel = client.panelView(save, false);
  assert.equal(panel.recommendation?.blocked, false);
  assert.equal(panel.recommendation?.items.length, 3);

  // ready 后同步返回且不再重复触发异步回调
  const syncHtml = client.defeatAdvice(save, 0, 0, (html) => callbacks.push(html));
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(syncHtml, callbacks[0]);
  assert.equal(callbacks.length, 1);

  // renderMacroDefeatAdvice 在未初始化或推演异常时兜底返回空串
  assert.equal(renderMacroDefeatAdvice(save, createMacroCycleState(), 0, 0), '');
  assert.equal(
    renderMacroDefeatAdvice(save, createMacroCycleState(), 0, 0, () => {
      throw new Error('boom');
    }),
    '',
  );
});

test('settlementModal 战败使用外部参谋建议，未传或胜利结算时维持原规则/隐藏契约', () => {
  const save = freshSave('dual', ['metal', 'fire'], 'dual', () => 0.5);
  save.stones = 10000;
  save.iron = 1000;
  const game = new Game(save, 0, 0, () => 0.5);
  const rewards = makeRewards();

  // 战败 + 传入宏观建议
  game.state = 'lost';
  const aiAdvice = formatMacroDefeatAdvice({ blocked: false, items: [makeItem()] }, save, 0, 0);
  const aiModal = settlementModal(save, game, rewards, '凡人', false, aiAdvice);
  assert.match(aiModal, /data-defeat-advice/);
  assert.match(aiModal, /macro-defeat-advice/);
  assert.match(aiModal, /问道参谋建议/);
  assert.doesNotMatch(aiModal, /行前可备/);

  // 战败 + 未传或空串回退规则「行前可备」
  const fallbackModal = settlementModal(save, game, rewards, '凡人', false, '');
  assert.match(fallbackModal, /data-defeat-advice/);
  assert.match(fallbackModal, /preparation-advice/);
  assert.match(fallbackModal, /行前可备/);
  assert.ok(fallbackModal.includes(preparationAdvice(save)!.text));
  assert.doesNotMatch(fallbackModal, /macro-defeat-advice/);

  // 胜利即使传了 defeatAdvice 也不展示
  game.state = 'won';
  const wonModal = settlementModal(save, game, rewards, '凡人', false, aiAdvice);
  assert.doesNotMatch(wonModal, /data-defeat-advice|macro-defeat-advice|行前可备/);
});

const realBin = 'artifacts/ai-train/ai-macro-v1.bin';
test(
  '真实宏观权重可在普通与极限战败后生成合法参谋建议且不改输入状态',
  {
    skip: !existsSync(realBin) && '未导出 ai-macro-v1.bin',
  },
  async () => {
    const buf = readFileSync(realBin);
    const weights = await decodeMacroWeights(
      buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength),
    );
    const ai = createMacroAiInstance(weights);

    for (const mode of ['normal', 'extreme'] as const) {
      const save = freshSave('dual', ['metal', 'fire'], 'dual', () => 0.5, mode);
      save.stones = 320;
      save.iron = 40;
      const cycle = createMacroCycleState();
      cycle.lastBattleWon = false;
      cycle.lastBattleStage = 1;
      cycle.consecutiveFails = 2;
      const before = JSON.stringify({ save, cycle });

      const rec = ai.recommend(save, cycle, 2, false);
      const html = formatMacroDefeatAdvice(rec, save, 1, mode === 'extreme' ? 1 : 0);
      assert.match(html, /class="preparation-advice macro-defeat-advice"/);
      assert.match(html, /问道参谋建议/);
      assert.doesNotMatch(html, /广告/);
      assert.equal(JSON.stringify({ save, cycle }), before);
    }
  },
);
