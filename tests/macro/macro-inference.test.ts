import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { freshSave, realmCost } from '../../src/core/progress.ts';
import { FINAL_TRIAL_STAGE } from '../../src/core/data.ts';
import { SECTS } from '../../src/town/mortal-data.ts';
import {
  ACT_TRAIN_BASE,
  MACRO_NUM_ACTIONS,
  createMacroCycleState,
  describeMacroAction,
} from '../../src/macro/macro-actions.ts';
import { MACRO_ACTOR_COUNT, createMacroActor } from '../../src/macro/macro-actor.ts';
import {
  createMacroAiInstance,
  dispatchMacroPanelAction,
  renderMacroAdvisorBody,
  runMacroHostStep,
  type MacroFlowClient,
  type MacroHostShell,
  type MacroPanelView,
} from '../../src/macro/neural-macro.ts';
import { decodeMacroWeights } from '../../src/macro/macro-weights.ts';

function synthWeights(seedOffset = 0) {
  return Float32Array.from(
    { length: MACRO_ACTOR_COUNT },
    (_, i) => Math.sin((i + seedOffset) * 1.13) * 0.04,
  );
}

test('宏观推荐只返回合法动作、概率和不超过 1 且不篡改输入存档与周期状态', () => {
  const ai = createMacroAiInstance({
    normal: synthWeights(0),
    extreme: synthWeights(7),
  });
  const save = freshSave('dual', ['metal', 'water'], 'dual', () => 0.5);
  save.stones = 600;
  save.iron = 120;
  const cycle = createMacroCycleState();
  const saveSnap = JSON.stringify(save);
  const cycleSnap = JSON.stringify(cycle);

  const rec = ai.recommend(save, cycle, 3, false);
  assert.equal(rec.blocked, false);
  assert.ok(rec.items.length >= 1 && rec.items.length <= 3);
  let probSum = 0;
  for (let i = 0; i < rec.items.length; i++) {
    const item = rec.items[i];
    assert.ok(item.action >= 0 && item.action < MACRO_NUM_ACTIONS);
    assert.ok(item.title.length > 0 && item.detail.length > 0);
    assert.ok(Number.isFinite(item.logit) && item.prob > 0 && item.prob <= 1);
    if (i > 0) assert.ok(item.logit <= rec.items[i - 1].logit + 1e-12);
    probSum += item.prob;
  }
  assert.ok(probSum <= 1 + 1e-6);
  assert.equal(JSON.stringify(save), saveSnap);
  assert.equal(JSON.stringify(cycle), cycleSnap);

  const prep = ai.prepare(save, ACT_TRAIN_BASE, cycle, () => 0.5);
  assert.equal(prep.ok, true);
  assert.equal(prep.isFight, false);
  if (prep.ok && !prep.isFight) {
    assert.ok(prep.nextSave.training.vitality > save.training.vitality);
    assert.equal(prep.nextCycle.prepOps, 1);
  }
  assert.equal(JSON.stringify(save), saveSnap);
  assert.equal(JSON.stringify(cycle), cycleSnap);

  const fight = ai.prepare(save, 0, cycle, () => 0.5);
  assert.deepEqual(fight.ok && fight.isFight ? { s: fight.stage, d: fight.difficulty } : null, {
    s: 0,
    d: 0,
  });
  assert.equal(ai.prepare(save, 999, cycle).ok, false);
});

test('普通与一命极限自动切换各自权重，且正确识别全部阻断状态', () => {
  const ai = createMacroAiInstance({
    normal: synthWeights(0),
    extreme: synthWeights(19),
  });
  const normalSave = freshSave('heaven', ['fire'], 'orthodox', () => 0.5);
  normalSave.stones = 500;
  const extremeSave = freshSave('heaven', ['fire'], 'orthodox', () => 0.5);
  extremeSave.stones = 500;
  extremeSave.lifeMode = 'extreme';

  const cycle = createMacroCycleState();
  const encN = ai.encode(normalSave, cycle);
  const encE = ai.encode(extremeSave, cycle);
  const lN = Array.from(ai.forwardLogits(normalSave, encN.obs, encN.mask));
  const lE = Array.from(ai.forwardLogits(extremeSave, encE.obs, encE.mask));
  assert.notDeepEqual(lN, lE);

  assert.equal(ai.recommend(normalSave, cycle, 3, true).blocked, true);

  const ended = structuredClone(normalSave);
  ended.journeyEnded = true;
  assert.equal((ai.recommend(ended, cycle, 3, false) as { blocker?: string }).blocker, 'ended');

  const farewell = structuredClone(normalSave);
  farewell.pendingReincarnation = 'lifespan';
  assert.equal(
    (ai.recommend(farewell, cycle, 3, false) as { blocker?: string }).blocker,
    'farewell',
  );

  const act = structuredClone(normalSave);
  act.mortal.activity = { kind: 'escort', remaining: 1, total: 2, sect: null };
  assert.equal((ai.recommend(act, cycle, 3, false) as { blocker?: string }).blocker, 'activity');

  const dues = structuredClone(normalSave);
  dues.cultivation = realmCost(0);
  dues.mortal.years = 100;
  dues.mortal.member = { id: SECTS[0].id, dues: 50, dueAt: 50 };
  assert.equal((ai.recommend(dues, cycle, 3, false) as { blocker?: string }).blocker, 'sect-dues');

  const trib = structuredClone(normalSave);
  trib.cultivation = Array.from({ length: 22 }, (_, i) => realmCost(i)).reduce((a, b) => a + b, 0);
  trib.nextTribulationAge = 500;
  trib.age = 500;
  assert.equal(
    (ai.recommend(trib, cycle, 3, false) as { blocker?: string }).blocker,
    'tribulation',
  );

  const expired = structuredClone(normalSave);
  expired.age = 999;
  assert.equal(
    (ai.recommend(expired, cycle, 3, false) as { blocker?: string }).blocker,
    'lifespan',
  );

  for (const blocked of [ended, farewell, act, dues, trib, expired]) {
    assert.deepEqual(
      ai.prepare(blocked, 0, cycle, () => 0.5),
      { ok: false, isFight: false },
    );
    assert.deepEqual(
      ai.prepare(blocked, ACT_TRAIN_BASE, cycle, () => 0.5),
      {
        ok: false,
        isFight: false,
      },
    );
  }
});

test('startRun 未真正入场或加载时不提交托管步数与记录，且在托管时自动停止', () => {
  const ai = createMacroAiInstance({
    normal: synthWeights(0),
    extreme: synthWeights(7),
  });
  const createShellAndClient = (onStartRun: (shell: MacroHostShell) => void) => {
    const save = freshSave('heaven', ['fire'], 'orthodox', () => 0.5);
    const cycle = createMacroCycleState();
    const history: Array<{ title: string; isFight: boolean }> = [];
    const stoppedReasons: string[] = [];
    let hosting = true;
    let sceneLoading = false;
    let startRunCalls = 0;
    let client!: MacroFlowClient;
    const shell: MacroHostShell = {
      get save() {
        return save;
      },
      pendingRun: null,
      game: null,
      assetsReady: true,
      get sceneLoading() {
        return sceneLoading;
      },
      saveLock: null,
      inMortalWorld: false,
      panel: '',
      modal: {} as HTMLElement,
      difficulty: 0,
      selectedStage: 0,
      selectedTreasure: save.starter,
      clearModalPanel: () => {},
      writeSave: () => {},
      syncHumanStories: () => {},
      renderLobby: () => {},
      renderMacroAiPanel: () => {},
      renderLifespanEnd: () => {},
      renderTribulationPending: () => {},
      renderSectDues: () => {},
      showMarketAmbush: () => {},
      beginTribulation: () => {},
      startRun: () => {
        startRunCalls++;
        onStartRun(shell);
      },
      mobileDisplayEnter: () => {},
      toast: () => {},
      stopMacroHosting: (reason = '') => {
        const was = hosting;
        hosting = false;
        if (reason) stoppedReasons.push(reason);
        return was;
      },
      scheduleMacroLobbyStep: () => {},
      preloadBattleStrongAi: () => {},
      resetBattleStrongAi: () => {},
    };
    client = {
      state: 'ready',
      unlocked: true,
      get hosting() {
        return hosting;
      },
      hostingSteps: 0,
      hostToken: 1,
      saveError: '',
      recommend: () => ({
        blocked: false,
        items: [
          {
            action: 0,
            title: '迎战青岚竹海',
            detail: '进入第一境',
            category: 'fight',
            isFight: true,
            logit: 2,
            prob: 1,
          },
        ],
      }),
      prepare: (s, action, rand) => ai.prepare(s, action, cycle, rand),
      commitStep: (summary) => {
        history.unshift({ title: summary.title, isFight: summary.isFight });
      },
      invalidateRecommendation: () => {},
      startHosting: () => 1,
      startWatch: () => {},
      retryUnlockAction: () => {},
    };
    return {
      client,
      shell,
      history,
      stoppedReasons,
      startRunCalls: () => startRunCalls,
      setHosting: (v: boolean) => {
        hosting = v;
      },
      setSceneLoading: (v: boolean) => {
        sceneLoading = v;
      },
    };
  };

  // 1) dispatchMacroPanelAction('macro-exec', '0') when startRun does not enter battle/sceneLoading
  const manual = createShellAndClient(() => {});
  manual.setHosting(false);
  assert.equal(dispatchMacroPanelAction(manual.client, manual.shell, 'macro-exec', '0'), true);
  assert.equal(manual.startRunCalls(), 1);
  assert.equal(manual.client.hostingSteps, 0);
  assert.equal(manual.history.length, 0);

  // 2) runMacroHostStep when startRun does not enter battle/sceneLoading stops hosting without committing
  const hostedFail = createShellAndClient(() => {});
  runMacroHostStep(hostedFail.client, hostedFail.shell, 1);
  assert.equal(hostedFail.startRunCalls(), 1);
  assert.equal(hostedFail.client.hostingSteps, 0);
  assert.equal(hostedFail.history.length, 0);
  assert.equal(hostedFail.client.hosting, false);
  assert.deepEqual(hostedFail.stoppedReasons, ['未能开启本场历练，已暂停仙途托管']);

  // 3) runMacroHostStep commits step when startRun transitions into sceneLoading
  const hostedLoading = createShellAndClient(() => hostedLoading.setSceneLoading(true));
  runMacroHostStep(hostedLoading.client, hostedLoading.shell, 1);
  assert.equal(hostedLoading.startRunCalls(), 1);
  assert.equal(hostedLoading.client.hostingSteps, 1);
  assert.equal(hostedLoading.history.length, 1);
});

test('非法权重维度与动作描述覆盖、顾问面板渲染完整', () => {
  assert.throws(() => createMacroActor(new Float32Array(10)));
  const save = freshSave('dual', ['wood', 'water'], 'dual', () => 0.5);
  for (let a = 0; a < MACRO_NUM_ACTIONS; a++) {
    const desc = describeMacroAction(save, a);
    assert.ok(desc.title.length > 0 && desc.detail.length > 0);
  }
  const view: MacroPanelView = {
    save,
    unlocked: false,
    hasPendingRun: false,
    clientState: 'idle',
    unlockStatus: 'idle',
    seconds: 15,
    hosting: false,
    hostingSteps: 0,
    stopReason: '',
    saveError: '',
    history: [],
    recommendation: null,
  };
  const lockedHtml = renderMacroAdvisorBody(view);
  assert.match(lockedHtml, /data-action="macro-unlock"/);
  assert.match(lockedHtml, /24\.2% → 80\.6%/);

  const ai = createMacroAiInstance({ normal: synthWeights(1), extreme: synthWeights(2) });
  const rec = ai.recommend(save, createMacroCycleState(), 3, false);
  const readyHtml = renderMacroAdvisorBody({
    ...view,
    unlocked: true,
    clientState: 'ready',
    recommendation: rec,
    hosting: true,
    hostingSteps: 4,
    history: [{ title: '淬体炼气', isFight: false }],
  });
  assert.match(readyHtml, /data-action="macro-exec"/);
  assert.match(readyHtml, /data-action="macro-host-stop"/);
  assert.match(readyHtml, /AI 行动记录/);

  const clearedSave = structuredClone(save);
  clearedSave.completed.push(FINAL_TRIAL_STAGE);
  const clearedHtml = renderMacroAdvisorBody({
    ...view,
    save: clearedSave,
    unlocked: true,
    clientState: 'ready',
    recommendation: rec,
  });
  assert.match(clearedHtml, /data-action="macro-host-start" disabled/);

  const nowrapHtml = renderMacroAdvisorBody({
    ...view,
    unlocked: true,
    clientState: 'ready',
    recommendation: {
      blocked: false,
      items: [
        {
          action: 0,
          title: '奇物寻访',
          detail: '耗 500 灵石 · 10 年（成率 20%）<x>',
          category: 'market',
          isFight: false,
          logit: 1,
          prob: 0.7,
        },
        {
          action: 1,
          title: '法宝寻访',
          detail: '耗 600 灵石 · 成率 25%',
          category: 'market',
          isFight: false,
          logit: 0.5,
          prob: 0.3,
        },
      ],
    },
  });
  assert.match(nowrapHtml, /<span class="macro-nowrap">（成率 20%）<\/span>&lt;x&gt;/);
  assert.match(nowrapHtml, /<span class="macro-nowrap">成率 25%<\/span>/);
});

const realBin = 'artifacts/ai-train/ai-macro-v1.bin';
test(
  '若存在真实权重，可在真实存档上执行完整推荐与筹备推演',
  {
    skip: !existsSync(realBin) && '未导出 ai-macro-v1.bin',
  },
  async () => {
    const buf = readFileSync(realBin);
    const weights = await decodeMacroWeights(
      buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength),
    );
    const ai = createMacroAiInstance(weights);
    const save = freshSave('five', ['metal', 'wood', 'water', 'fire', 'earth'], 'dual', () => 0.5);
    save.stones = 250;
    save.iron = 40;
    const rec = ai.recommend(save, createMacroCycleState(), 3, false);
    assert.equal(rec.blocked, false);
    assert.ok(rec.items.length >= 1);
    const step = ai.prepare(save, rec.items[0].action, createMacroCycleState(), () => 0.5);
    assert.equal(step.ok, true);
  },
);
