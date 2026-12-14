import test from 'node:test';
import assert from 'node:assert/strict';
import { MAX_FORGE_LEVEL, TREASURES } from '../../src/core/data.ts';
import { SAVE_SCHEMA, freshSave, readSave, realmCost } from '../../src/core/progress.ts';
import { validChronicle } from '../../src/content/chronicle.ts';
import {
  ACT_AUCTION_BUY_BASE,
  ACT_AUCTION_HALL_BASE,
  ACT_AUCTION_SELL_BEST,
  ACT_FORGE_BASE,
  ACT_IRON_BASE,
  ACT_MED_COMMON_BASE,
  ACT_MED_SPECIAL,
  ACT_PATH_BASE,
  ACT_SEEK_ART_BASE,
  ACT_SEEK_CURIO_BASE,
  ACT_STARTER_BASE,
  COMMON_MEDICINES,
  bestSpecialMedicine,
  createMacroCycleState,
  describeMacroAction,
  executeMacroPrepAction,
  syncMacroMarketAndShop,
} from '../../src/macro/macro-actions.ts';
import {
  MAX_MACRO_JOURNAL,
  appendMacroJournal,
  createMacroAiInstance,
  dispatchMacroPanelAction,
  readMacroJournal,
  recordMacroPrepJournal,
  renderMacroAdvisorBody,
  runMacroHostStep,
  type MacroFlowClient,
  type MacroHostShell,
  type MacroJournalStorage,
} from '../../src/macro/neural-macro.ts';
import { MACRO_ACTOR_COUNT } from '../../src/macro/macro-actor.ts';
import { SECTS, validMortal } from '../../src/town/mortal-data.ts';
import { refreshMedicineShop } from '../../src/items/medicine-data.ts';
import { auctionFee } from '../../src/market/auction.ts';
import { auctionLots, buyAuction, sellAuction } from '../../src/market/auction-trade.ts';

function memoryStorage(initial = ''): MacroJournalStorage & { raw: () => string } {
  let value = initial;
  return {
    readJournal: () => value || null,
    writeJournal: (raw: string) => {
      value = raw;
    },
    raw: () => value,
  };
}

function runPrepWithJournal(
  save: ReturnType<typeof freshSave>,
  action: number,
  fromHosting: boolean,
  storage: MacroJournalStorage,
  cycle = createMacroCycleState(),
) {
  const before = structuredClone(save);
  const res = executeMacroPrepAction(save, action, cycle, () => 0.5);
  assert.equal(res.ok, true);
  assert.equal(res.isFight, false);
  const journal = recordMacroPrepJournal(
    before,
    save,
    action,
    describeMacroAction(before, action),
    fromHosting,
  );
  assert.ok(journal.outcome.length > 0);
  assert.ok(journal.entries.length > 0);
  appendMacroJournal(storage, save, journal.entries);
  assert.equal(validChronicle(save.chronicle, save.age), true);
  assert.equal(validMortal(save.mortal, save.age), true);
  return { before, outcome: journal.outcome, entries: journal.entries };
}

test('五类静默筹备动作写入独立 AI 行动记录而不刷屏原此世年表与人间见闻', () => {
  const save = freshSave('dual', ['metal', 'fire'], 'dual', () => 0.5);
  save.cultivation = realmCost(0);
  save.stones = 20000;
  save.iron = 50;
  const storage = memoryStorage();
  const cycle = createMacroCycleState();
  const initialChronicleLen = save.chronicle.entries.length;
  const initialEventLen = save.mortal.events.length;
  const altIdx = TREASURES.findIndex((t) => t.id !== save.starter && save.artifacts.includes(t.id));
  assert.ok(altIdx >= 0);

  // 1. 易换本命（问道参谋）
  runPrepWithJournal(save, ACT_STARTER_BASE + altIdx, false, storage, cycle);
  assert.equal(save.chronicle.entries.length, initialChronicleLen);
  assert.equal(save.mortal.events.length, initialEventLen);
  let logs = readMacroJournal(storage, save);
  assert.equal(logs[0].source, '参谋');
  assert.equal(logs[0].title, '易换本命');
  assert.match(logs[0].detail, /^将本命法宝由/);

  // 2. 转修路线（含本命随动调整）
  runPrepWithJournal(save, ACT_PATH_BASE + 1, true, storage, cycle);
  assert.equal(save.chronicle.entries.length, initialChronicleLen);
  logs = readMacroJournal(storage, save);
  assert.equal(logs[0].source, '托管');
  assert.equal(logs[0].title, '转修路线');
  assert.match(logs[0].detail, /转修魔道/);

  // 3. 玄铁买入 & 卖出：仅进 AI 行动记录，不挤占 6 条人间见闻
  runPrepWithJournal(save, ACT_IRON_BASE + 1, true, storage, cycle);
  assert.equal(save.chronicle.entries.length, initialChronicleLen);
  assert.equal(save.mortal.events.length, initialEventLen);
  logs = readMacroJournal(storage, save);
  assert.equal(logs[0].title, '玄铁交易');
  assert.match(logs[0].detail, /^在青岚镇玄铁市购入 10 枚玄铁/);

  runPrepWithJournal(save, ACT_IRON_BASE + 2, false, storage, cycle);
  logs = readMacroJournal(storage, save);
  assert.match(logs[0].detail, /^在青岚镇玄铁市售出 1 枚玄铁/);

  // 4. 拍卖会场付费入席 & 免费切场
  syncMacroMarketAndShop(save);
  save.mortal.auction!.hall = 0;
  runPrepWithJournal(save, ACT_AUCTION_HALL_BASE + 1, true, storage, cycle);
  assert.equal(save.chronicle.entries.length, initialChronicleLen);
  assert.equal(save.mortal.events.length, initialEventLen);
  logs = readMacroJournal(storage, save);
  assert.equal(logs[0].title, '坊市拍卖');
  assert.match(logs[0].detail, /^花费 3000 灵石取得地字场/);

  cycle.auctionHallSwitched = false;
  runPrepWithJournal(save, ACT_AUCTION_HALL_BASE + 0, false, storage, cycle);
  logs = readMacroJournal(storage, save);
  assert.match(logs[0].detail, /^切换至宗门坊市人字场/);

  // 5. 拍卖竞拍落拍('lost')与寄售流拍('unsold')
  const lots = auctionLots(save);
  assert.ok(lots.length > 0);
  let sawLost = false;
  for (const lot of lots) {
    const beforeOutbid = structuredClone(save);
    buyAuction(
      save,
      lot.index,
      lot.start + auctionFee(lot.start),
      save.mortal.sectMarket!.visit,
      false,
    );
    const rec = save.mortal.auction!.history[0];
    if (rec?.outcome === 'lost') {
      const j = recordMacroPrepJournal(
        beforeOutbid,
        save,
        ACT_AUCTION_BUY_BASE + lot.index,
        describeMacroAction(beforeOutbid, ACT_AUCTION_BUY_BASE + lot.index),
        true,
      );
      appendMacroJournal(storage, save, j.entries);
      assert.equal(save.chronicle.entries.length, initialChronicleLen);
      assert.equal(save.mortal.events.length, initialEventLen);
      logs = readMacroJournal(storage, save);
      assert.match(logs[0].detail, /^在坊市竞拍.*落拍/);
      sawLost = true;
      break;
    }
  }
  assert.equal(sawLost, true);

  const extraArtifact = TREASURES.find(
    (t) => t.id !== save.starter && save.artifacts.includes(t.id),
  );
  assert.ok(extraArtifact);
  save.forge[extraArtifact.id] = 1;
  const beforeUnsold = structuredClone(save);
  sellAuction(
    save,
    { kind: 'artifact', id: extraArtifact.id, quantity: 1, forgeLevel: 1 },
    999999999,
    save.mortal.sectMarket!.visit,
    false,
  );
  assert.equal(save.mortal.auction!.history[0].outcome, 'unsold');
  const uj = recordMacroPrepJournal(
    beforeUnsold,
    save,
    ACT_AUCTION_SELL_BEST,
    describeMacroAction(beforeUnsold, ACT_AUCTION_SELL_BEST),
    false,
  );
  appendMacroJournal(storage, save, uj.entries);
  assert.equal(save.chronicle.entries.length, initialChronicleLen);
  assert.equal(save.mortal.events.length, initialEventLen);
  logs = readMacroJournal(storage, save);
  assert.match(logs[0].detail, /^在坊市寄售.*流拍/);
});

test('原生年表成就与自然见闻保持纯净原样，独立 AI 记录保留灵石与散药明细', () => {
  // 1. 炼器至 10 阶：此世年表保持原生「炉火纯青」与「炼器有成」无前缀，AI 记录取「炼器有成」
  const forgeSave = freshSave('heaven', ['metal'], 'orthodox', () => 0.5);
  forgeSave.stones = 50000;
  forgeSave.iron = 5000;
  forgeSave.forge[forgeSave.starter] = MAX_FORGE_LEVEL - 1;
  const starterIdx = TREASURES.findIndex((t) => t.id === forgeSave.starter);
  const forgeStorage = memoryStorage();
  runPrepWithJournal(forgeSave, ACT_FORGE_BASE + starterIdx, true, forgeStorage);
  assert.equal(forgeSave.chronicle.entries[0].title, '炉火纯青');
  assert.equal(forgeSave.chronicle.entries[0].detail, '首次将法宝炼至十阶。');
  assert.equal(forgeSave.chronicle.entries[1].title, '炼器有成');
  assert.doesNotMatch(forgeSave.chronicle.entries[1].detail, /^【仙途托管】/);
  const forgeLogs = readMacroJournal(forgeStorage, forgeSave);
  assert.equal(forgeLogs.length, 1);
  assert.equal(forgeLogs[0].title, '炼器有成');
  assert.match(forgeLogs[0].detail, /炼器至 10 阶。$/);

  // 2. 药铺购服凡品：年表维持原样，AI 记录补充灵石消耗
  const medSave = freshSave('dual', ['metal', 'fire'], 'dual', () => 0.5);
  medSave.stones = 500;
  refreshMedicineShop(medSave.medicine, medSave.age, () => 0.5);
  const shopId = medSave.medicine.shop!.ids[0];
  const medIdx = COMMON_MEDICINES.findIndex((m) => m.id === shopId);
  assert.ok(medIdx >= 0);
  medSave.medicine.bag[shopId] = 0;
  const medStorage = memoryStorage();
  runPrepWithJournal(medSave, ACT_MED_COMMON_BASE + medIdx, false, medStorage);
  assert.equal(medSave.chronicle.entries[0].title, '丹药入体');
  assert.doesNotMatch(medSave.chronicle.entries[0].detail, /^【问道参谋】/);
  assert.doesNotMatch(medSave.chronicle.entries[0].detail, /^自药铺花/);
  assert.match(readMacroJournal(medStorage, medSave)[0].detail, /^自药铺花 \d+ 灵石购入，/);

  // 3. ACT_MED_SPECIAL 满槽散药替换：AI 记录标注被散去丹药名
  const specSave = freshSave('dual', ['metal', 'fire'], 'dual', () => 0.5);
  specSave.medicine.active = { huanglong: 50, jinsui: 60, yangjing: 70 };
  specSave.medicine.bag.dulong = 1;
  assert.equal(bestSpecialMedicine(specSave), 'dulong');
  const specStorage = memoryStorage();
  runPrepWithJournal(specSave, ACT_MED_SPECIAL, true, specStorage);
  assert.match(readMacroJournal(specStorage, specSave)[0].detail, /^散去「黄龙丹」药效后，/);

  // 4. 坊市法宝寻访：不向 mortal.events 追加寻访条，仅写入独立 AI 记录
  const seekSave = freshSave('dual', ['metal', 'fire'], 'dual', () => 0.5);
  seekSave.cultivation = realmCost(0) + realmCost(1) + realmCost(2);
  seekSave.stones = 10000;
  syncMacroMarketAndShop(seekSave);
  const missingIdx = TREASURES.findIndex((t) => !seekSave.artifacts.includes(t.id));
  assert.ok(missingIdx >= 0);
  const seekStorage = memoryStorage();
  runPrepWithJournal(seekSave, ACT_SEEK_ART_BASE + missingIdx, true, seekStorage);
  assert.equal(seekSave.chronicle.entries[0].title, '指名寻访');
  assert.doesNotMatch(seekSave.chronicle.entries[0].detail, /^【仙途托管】/);
  assert.equal(seekSave.mortal.events.length, 0);
  assert.equal(readMacroJournal(seekStorage, seekSave)[0].title, '指名寻访');
});

test('独立 AI 行动记录 40 条上限、坏数据兜底与不同本世隔离', () => {
  const save = freshSave('dual', ['metal', 'fire'], 'dual', () => 0.5);
  const storage = memoryStorage();
  for (let i = 0; i < MAX_MACRO_JOURNAL + 5; i++) {
    appendMacroJournal(storage, save, [
      {
        source: i % 2 === 0 ? '托管' : '参谋',
        title: `动作${i}`,
        detail: `明细${i}`,
        age: 20 + i,
        isFight: false,
      },
    ]);
  }
  const list = readMacroJournal(storage, save);
  assert.equal(list.length, MAX_MACRO_JOURNAL);
  assert.equal(list[0].title, `动作${MAX_MACRO_JOURNAL + 4}`);
  assert.equal(list.at(-1)!.title, '动作5');

  // 导出导入同一世保留 seed，继续读取同世 AI 记录；新世轮回 seed 变化自动隔离
  const rt = readSave(JSON.stringify(save));
  assert.equal(rt.status, 'ok');
  assert.equal(rt.save.schema, SAVE_SCHEMA);
  assert.equal(readMacroJournal(storage, rt.save).length, MAX_MACRO_JOURNAL);

  const nextLife = freshSave('heaven', ['water'], 'orthodox', () => 0.25);
  nextLife.curios.seed = (save.curios.seed + 12345) >>> 0;
  assert.deepEqual(readMacroJournal(storage, nextLife), []);

  assert.deepEqual(readMacroJournal(memoryStorage('{bad-json'), save), []);
});

test('出战成功后写独立 AI 行动记录而不污染此世年表；startRun 失败不记录；托管供奉不加年表前缀', () => {
  const weights = Float32Array.from({ length: MACRO_ACTOR_COUNT }, () => 0.01);
  const ai = createMacroAiInstance({ normal: weights, extreme: weights });

  function makeEnv(startOk: boolean, hostingInit: boolean) {
    const save = freshSave('heaven', ['fire'], 'orthodox', () => 0.5);
    save.stones = 500;
    const cycle = createMacroCycleState();
    const toasts: string[] = [];
    const storage = memoryStorage();
    let writes = 0;
    let hosting = hostingInit;
    const shell: MacroHostShell = {
      get save() {
        return save;
      },
      pendingRun: null,
      game: null,
      assetsReady: true,
      sceneLoading: false,
      saveLock: null,
      inMortalWorld: false,
      panel: 'macro-ai',
      modal: {} as HTMLElement,
      difficulty: 0,
      selectedStage: 0,
      selectedTreasure: save.starter,
      clearModalPanel: () => {},
      writeSave: () => {
        writes++;
      },
      syncHumanStories: () => {},
      renderLobby: () => {},
      renderMacroAiPanel: () => {},
      renderLifespanEnd: () => {},
      renderTribulationPending: () => {},
      renderSectDues: () => {},
      showMarketAmbush: () => {},
      beginTribulation: () => {},
      startRun: () => {
        if (startOk) (shell as { sceneLoading: boolean }).sceneLoading = true;
      },
      mobileDisplayEnter: () => {},
      toast: (m) => toasts.push(m),
      stopMacroHosting: () => {
        hosting = false;
        return true;
      },
      scheduleMacroLobbyStep: () => {},
      preloadBattleStrongAi: () => {},
      resetBattleStrongAi: () => {},
    };
    const client: MacroFlowClient = {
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
            title: '出战 · 青岚竹海（初入仙途）',
            detail: '推荐第1境历练',
            category: 'fight',
            isFight: true,
            stage: 0,
            difficulty: 0,
            logit: 1,
            prob: 1,
          },
        ],
      }),
      prepare: (s, a, r) => ai.prepare(s, a, cycle, r),
      commitStep: () => {},
      invalidateRecommendation: () => {},
      startHosting: () => 1,
      startWatch: () => {},
      retryUnlockAction: () => {},
      readJournal: storage.readJournal,
      writeJournal: storage.writeJournal,
    };
    return { save, shell, client, toasts, storage, getWrites: () => writes };
  }

  // startRun 失败时不写独立 AI 记录也不写年表
  const failEnv = makeEnv(false, false);
  const beforeLen = failEnv.save.chronicle.entries.length;
  dispatchMacroPanelAction(failEnv.client, failEnv.shell, 'macro-exec', '0');
  assert.equal(failEnv.save.chronicle.entries.length, beforeLen);
  assert.equal(readMacroJournal(failEnv.storage, failEnv.save).length, 0);

  // startRun 成功（手动参谋点击）：写入独立 AI 记录且不污染 chronicle，writeSave 仅 1 次
  const okManual = makeEnv(true, false);
  const manualInitLen = okManual.save.chronicle.entries.length;
  dispatchMacroPanelAction(okManual.client, okManual.shell, 'macro-exec', '0');
  assert.equal(okManual.save.chronicle.entries.length, manualInitLen);
  const manualLogs = readMacroJournal(okManual.storage, okManual.save);
  assert.equal(manualLogs[0].source, '参谋');
  assert.equal(manualLogs[0].title, '秘境出战');
  assert.equal(manualLogs[0].isFight, true);
  assert.equal(manualLogs[0].detail, '前往青岚竹海（初入仙途）历练。');
  assert.equal(okManual.getWrites(), 1);

  // runMacroHostStep 自动出战：写入独立 AI 记录并 toast
  const okHost = makeEnv(true, true);
  const hostInitLen = okHost.save.chronicle.entries.length;
  runMacroHostStep(okHost.client, okHost.shell, 1);
  assert.equal(okHost.save.chronicle.entries.length, hostInitLen);
  const hostLogs = readMacroJournal(okHost.storage, okHost.save);
  assert.equal(hostLogs[0].source, '托管');
  assert.equal(hostLogs[0].detail, '前往青岚竹海（初入仙途）历练，已自动开启超强策略。');
  assert.ok(okHost.toasts.some((t) => t.startsWith('仙途托管：出战 青岚竹海')));

  // runMacroHostStep 补缴宗门供奉：原生年表/见闻保持无标签，AI 记录写入宗门供奉与 toast
  const duesEnv = makeEnv(true, true);
  duesEnv.save.cultivation = realmCost(0);
  duesEnv.save.mortal.years = 100;
  duesEnv.save.mortal.member = { id: SECTS[0].id, dues: 50, dueAt: 50 };
  runMacroHostStep(duesEnv.client, duesEnv.shell, 1);
  assert.doesNotMatch(duesEnv.save.chronicle.entries[0].detail, /^【仙途托管】/);
  assert.doesNotMatch(duesEnv.save.mortal.events[0], /【仙途托管】/);
  const duesLogs = readMacroJournal(duesEnv.storage, duesEnv.save);
  assert.equal(duesLogs[0].source, '托管');
  assert.equal(duesLogs[0].title, '宗门供奉');
  assert.match(duesLogs[0].detail, /50 灵石/);
  assert.ok(duesEnv.toasts.some((t) => t.includes('已补缴宗门供奉 50 灵石')));
});

test('renderMacroAdvisorBody 展示独立持久化 AI 行动记录（近 40 条），不受 chronicle 污染', () => {
  const save = freshSave('dual', ['metal', 'fire'], 'dual', () => 0.5);
  save.chronicle.entries = [{ age: 15, title: '青岚启程', detail: '普通年表项' }];
  const storage = memoryStorage();
  for (let i = MAX_MACRO_JOURNAL - 1; i >= 0; i--) {
    appendMacroJournal(storage, save, [
      {
        source: i % 2 === 0 ? '托管' : '参谋',
        title: i === 0 ? '秘境出战' : `行动${i}`,
        detail: `<详情${i}>`,
        age: 20 + i,
        isFight: i === 0,
      },
    ]);
  }

  const html = renderMacroAdvisorBody({
    save,
    unlocked: true,
    hasPendingRun: false,
    clientState: 'ready',
    unlockStatus: 'idle',
    seconds: 15,
    hosting: false,
    hostingSteps: 0,
    stopReason: '',
    saveError: '',
    history: [],
    storage,
    recommendation: {
      blocked: false,
      items: [
        {
          action: 9,
          title: '炼体 · 淬体 → 1 阶',
          detail: '耗 30 灵石 · 1 年',
          category: 'growth',
          isFight: false,
          logit: 1,
          prob: 0.9,
        },
      ],
    },
  });

  assert.match(html, /AI 行动记录（近 40 条）/);
  assert.match(html, /data-action="chronicle"/);
  assert.doesNotMatch(html, /data-action="chronicle" disabled/);
  assert.match(html, /class="macro-history-tag is-hosting">托管/);
  assert.match(html, /class="macro-history-tag ">参谋/);
  assert.match(html, /&lt;详情0&gt;/);
  assert.match(html, /&lt;详情39&gt;/);
  assert.doesNotMatch(html, /普通年表项/);

  // 托管运行时查看仙途履历按钮置灰禁用
  const hostingHtml = renderMacroAdvisorBody({
    save,
    unlocked: true,
    hasPendingRun: false,
    clientState: 'ready',
    unlockStatus: 'idle',
    seconds: 15,
    hosting: true,
    hostingSteps: 3,
    stopReason: '',
    saveError: '',
    history: [],
    storage,
    recommendation: {
      blocked: false,
      items: [
        {
          action: 9,
          title: '炼体 · 淬体 → 1 阶',
          detail: '耗 30 灵石 · 1 年',
          category: 'growth',
          isFight: false,
          logit: 1,
          prob: 0.9,
        },
      ],
    },
  });
  assert.match(hostingHtml, /data-action="chronicle" disabled/);
});

test('并发触发宗门供奉扣费时，AI 行动记录同时捕获拍卖/寻访与供奉且不向人间见闻追加多余条', () => {
  const storage = memoryStorage();

  // 1. 拍卖落拍('lost') 并发触发半年期供奉结算
  const lostSave = freshSave('dual', ['metal', 'fire'], 'dual', () => 0.5);
  lostSave.cultivation = realmCost(0) + realmCost(1) + realmCost(2);
  lostSave.stones = 50000;
  syncMacroMarketAndShop(lostSave);
  lostSave.mortal.member = {
    id: SECTS[0].id,
    dues: 50,
    dueAt: lostSave.mortal.years + 0.25,
  };
  let foundLost = false;
  for (const lot of auctionLots(lostSave)) {
    const beforeOutbid = structuredClone(lostSave);
    const cand = structuredClone(lostSave);
    const ok = buyAuction(
      cand,
      lot.index,
      lot.start + auctionFee(lot.start),
      cand.mortal.sectMarket!.visit,
      false,
    );
    const rec = cand.mortal.auction!.history[0];
    if (ok && rec?.outcome === 'lost') {
      const j = recordMacroPrepJournal(
        beforeOutbid,
        cand,
        ACT_AUCTION_BUY_BASE + lot.index,
        describeMacroAction(beforeOutbid, ACT_AUCTION_BUY_BASE + lot.index),
        true,
      );
      appendMacroJournal(storage, cand, j.entries);
      assert.match(j.outcome, /^在坊市竞拍「.*」落拍/);
      assert.equal(j.entries[0].title, '坊市拍卖');
      assert.equal(j.entries[1].title, '人间行迹');
      assert.match(j.entries[1].detail, /^已缴供奉 50 灵石/);
      const logs = readMacroJournal(storage, cand);
      assert.equal(logs[0].title, '坊市拍卖');
      assert.equal(logs[1].title, '人间行迹');
      assert.equal(cand.chronicle.entries[0].title, '人间行迹');
      assert.equal(readSave(JSON.stringify(cand)).status, 'ok');
      foundLost = true;
      break;
    }
  }
  assert.ok(foundLost);

  // 2. 拍卖寄售流拍('unsold') 并发触发半年期供奉结算
  const unsoldSave = freshSave('dual', ['metal', 'fire'], 'dual', () => 0.5);
  unsoldSave.cultivation = realmCost(0) + realmCost(1) + realmCost(2);
  unsoldSave.stones = 50000;
  const extraArtifact = TREASURES.find(
    (t) => !unsoldSave.artifacts.includes(t.id) && t.id !== unsoldSave.starter,
  )!;
  unsoldSave.artifacts.push(extraArtifact.id);
  unsoldSave.forge[extraArtifact.id] = 1;
  syncMacroMarketAndShop(unsoldSave);
  unsoldSave.mortal.member = {
    id: SECTS[0].id,
    dues: 50,
    dueAt: unsoldSave.mortal.years + 0.25,
  };
  const beforeUnsold = structuredClone(unsoldSave);
  assert.ok(
    sellAuction(
      unsoldSave,
      { kind: 'artifact', id: extraArtifact.id, quantity: 1, forgeLevel: 1 },
      999999999,
      unsoldSave.mortal.sectMarket!.visit,
      false,
    ),
  );
  assert.equal(unsoldSave.mortal.auction!.history[0].outcome, 'unsold');
  const uj = recordMacroPrepJournal(
    beforeUnsold,
    unsoldSave,
    ACT_AUCTION_SELL_BEST,
    describeMacroAction(beforeUnsold, ACT_AUCTION_SELL_BEST),
    false,
  );
  assert.match(uj.outcome, /^在坊市寄售「.*」流拍/);
  assert.equal(uj.entries[0].title, '坊市拍卖');
  assert.equal(uj.entries[1].title, '人间行迹');
  assert.equal(readSave(JSON.stringify(unsoldSave)).status, 'ok');

  // 3. ACT_SEEK_ART_BASE (1 年) 与 ACT_SEEK_CURIO_BASE (10 年) 跨越供奉：AI 记录含两项且不额外改 mortal.events
  const seekArtSave = freshSave('dual', ['metal', 'fire'], 'dual', () => 0.5);
  seekArtSave.cultivation = realmCost(0) + realmCost(1) + realmCost(2);
  seekArtSave.stones = 50000;
  syncMacroMarketAndShop(seekArtSave);
  seekArtSave.mortal.member = {
    id: SECTS[0].id,
    dues: 50,
    dueAt: seekArtSave.mortal.years + 0.5,
  };
  const missingIdx = TREASURES.findIndex((t) => !seekArtSave.artifacts.includes(t.id));
  assert.ok(missingIdx >= 0);
  const artRes = runPrepWithJournal(seekArtSave, ACT_SEEK_ART_BASE + missingIdx, true, storage);
  assert.match(artRes.outcome, /^寻访/);
  assert.equal(artRes.entries[0].title, '指名寻访');
  assert.equal(artRes.entries[1].title, '人间行迹');
  assert.equal(seekArtSave.mortal.events.length, 1);
  assert.match(seekArtSave.mortal.events[0], /已缴供奉 50 灵石/);

  const seekCurioSave = freshSave('dual', ['metal', 'fire'], 'dual', () => 0.5);
  seekCurioSave.cultivation = realmCost(0) + realmCost(1) + realmCost(2);
  seekCurioSave.stones = 100000;
  syncMacroMarketAndShop(seekCurioSave);
  seekCurioSave.mortal.member = {
    id: SECTS[0].id,
    dues: 50,
    dueAt: seekCurioSave.mortal.years + 5,
  };
  const curioRes = runPrepWithJournal(seekCurioSave, ACT_SEEK_CURIO_BASE + 0, false, storage);
  assert.match(curioRes.outcome, /养魂木/);
  assert.equal(curioRes.entries[0].title, '寻古问缘');
  assert.equal(curioRes.entries[1].title, '人间行迹');
  assert.equal(seekCurioSave.mortal.events.length, 1);
});
