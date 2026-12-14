import { DIFFICULTIES, FINAL_TRIAL_STAGE, pathInfo, STAGES, treasure } from '../core/data.ts';
import { isExtremeLife, savedDifficulty } from '../core/life-mode.ts';
import { formatNumber } from '../core/number-format.ts';
import { lifespanInfo, realmInfo, tribulationDue, type SaveData } from '../core/progress.ts';
import type { Game } from '../battle/game.ts';
import type { Chronicle } from '../content/chronicle.ts';
import { medicineInfo } from '../items/medicine-data.ts';
import { AUCTION_HALLS } from '../market/auction-data.ts';
import { auctionItemName } from '../market/auction-items.ts';
import { sectDues, sectDuesPending, settleSectDues } from '../town/mortal.ts';
import {
  ACT_AUCTION_BUY_BASE,
  ACT_AUCTION_HALL_BASE,
  ACT_AUCTION_SELL_BEST,
  ACT_IRON_BASE,
  ACT_MED_COMMON_BASE,
  ACT_MED_SPECIAL,
  ACT_PATH_BASE,
  ACT_STARTER_BASE,
  MACRO_MED_COUNT,
  MACRO_NUM_ACTIONS,
  MACRO_WEAPON_COUNT,
  computeMacroLegalMask,
  createMacroCycleState,
  describeMacroAction,
  executeMacroPrepAction,
  resetCycleAfterBattle,
  resolveFightAction,
  type MacroActionSummary,
  type MacroCycleState,
} from './macro-actions.ts';
import { createMacroActor } from './macro-actor.ts';
import { encodeMacroObservation, MACRO_OBS_DIM } from './macro-observation.ts';
import { loadMacroWeights, type MacroWeights } from './macro-weights.ts';

export {
  createMacroCycleState,
  resetCycleAfterBattle,
  type MacroActionSummary,
  type MacroCycleState,
};

export interface MacroRecommendation extends MacroActionSummary {
  prob: number;
  logit: number;
}

export type MacroRecommendationResult =
  | {
      blocked: true;
      blocker:
        | 'pending-run'
        | 'ended'
        | 'farewell'
        | 'ambush'
        | 'sect-dues'
        | 'tribulation'
        | 'activity'
        | 'lifespan'
        | 'none';
      reason: string;
      items: [];
    }
  | {
      blocked: false;
      items: MacroRecommendation[];
    };

export type MacroPreparedStep =
  | { ok: false; isFight: false }
  | { ok: true; isFight: true; stage: number; difficulty: number; summary: MacroActionSummary }
  | {
      ok: true;
      isFight: false;
      nextSave: SaveData;
      nextCycle: MacroCycleState;
      summary: MacroActionSummary;
    };

export interface MacroHistoryEntry {
  title: string;
  isFight: boolean;
}

export interface MacroPanelView {
  save: SaveData;
  unlocked: boolean;
  hasPendingRun: boolean;
  clientState: 'idle' | 'loading' | 'ready' | 'error';
  unlockStatus: 'idle' | 'watching' | 'loading' | 'load-error' | 'unlock-error';
  seconds: number;
  hosting: boolean;
  hostingSteps: number;
  stopReason: string;
  saveError: string;
  history: readonly MacroHistoryEntry[];
  storage?: MacroJournalStorage;
  recommendation: MacroRecommendationResult | null;
}

const escapeHtml = (value: string) =>
  value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const CATEGORY_LABELS: Record<MacroActionSummary['category'], string> = {
  fight: '秘境出战',
  growth: '根基器法',
  item: '丹药调理',
  mortal: '人间宗门',
  market: '坊市商贸',
};

export function createMacroAiInstance(weights: MacroWeights) {
  const normalActor = createMacroActor(weights.normal);
  const extremeActor = createMacroActor(weights.extreme);
  const obsBuf = new Float32Array(MACRO_OBS_DIM);
  const maskBuf = new Uint8Array(MACRO_NUM_ACTIONS);

  return {
    encode(save: SaveData, cycle: MacroCycleState) {
      const simSave = structuredClone(save);
      const simCycle = structuredClone(cycle);
      computeMacroLegalMask(simSave, simCycle, maskBuf);
      encodeMacroObservation(simSave, simCycle, maskBuf, obsBuf);
      return { obs: new Float32Array(obsBuf), mask: new Uint8Array(maskBuf) };
    },
    forwardLogits(save: SaveData, obs: Float32Array, mask: Uint8Array): Float64Array {
      return isExtremeLife(save) ? extremeActor(obs, mask) : normalActor(obs, mask);
    },
    recommend(
      save: SaveData,
      cycle: MacroCycleState,
      topK = 3,
      hasPendingRun = false,
    ): MacroRecommendationResult {
      if (hasPendingRun) {
        return {
          blocked: true,
          blocker: 'pending-run',
          reason: '当前有未完成的历练对局，请先继续上次历练再推演下一步。',
          items: [],
        };
      }
      if (save.journeyEnded) {
        return { blocked: true, blocker: 'ended', reason: '此世已圆满落幕。', items: [] };
      }
      if (save.pendingReincarnation) {
        return {
          blocked: true,
          blocker: 'farewell',
          reason: '此世已了结，等待转世重开。',
          items: [],
        };
      }
      if (save.mortal.marketSocial?.ambush) {
        return {
          blocked: true,
          blocker: 'ambush',
          reason: '坊外劫修拦截在即，需先脱身。',
          items: [],
        };
      }
      if (sectDuesPending(save)) {
        return {
          blocked: true,
          blocker: 'sect-dues',
          reason: '宗门供奉已到期，请先补缴或退出宗门。',
          items: [],
        };
      }
      if (tribulationDue(save)) {
        return {
          blocked: true,
          blocker: 'tribulation',
          reason: '大乘天劫已至，需先迎战渡劫。',
          items: [],
        };
      }
      if (save.mortal.activity) {
        return {
          blocked: true,
          blocker: 'activity',
          reason: '尚有人间事务未结，请先回到原界面完成。',
          items: [],
        };
      }
      if (lifespanInfo(save).remaining <= 0) {
        return { blocked: true, blocker: 'lifespan', reason: '寿元已尽。', items: [] };
      }

      const simSave = structuredClone(save);
      const simCycle = structuredClone(cycle);
      computeMacroLegalMask(simSave, simCycle, maskBuf);
      encodeMacroObservation(simSave, simCycle, maskBuf, obsBuf);
      const logits = isExtremeLife(simSave)
        ? extremeActor(obsBuf, maskBuf)
        : normalActor(obsBuf, maskBuf);

      let maxLogit = -Infinity;
      const legal: { action: number; logit: number }[] = [];
      for (let a = 0; a < MACRO_NUM_ACTIONS; a++) {
        if (maskBuf[a] !== 1) continue;
        const l = logits[a];
        if (l > maxLogit) maxLogit = l;
        legal.push({ action: a, logit: l });
      }
      if (!legal.length) {
        return { blocked: true, blocker: 'none', reason: '当前暂无可执行动作。', items: [] };
      }
      let sumExp = 0;
      for (const item of legal) sumExp += Math.exp(item.logit - maxLogit);
      const invSum = sumExp > 0 ? 1 / sumExp : 1;
      legal.sort((a, b) => b.logit - a.logit || a.action - b.action);

      const count = Math.max(1, Math.min(topK, legal.length));
      const items: MacroRecommendation[] = [];
      for (let i = 0; i < count; i++) {
        const entry = legal[i];
        const summary = describeMacroAction(simSave, entry.action);
        items.push({
          ...summary,
          logit: entry.logit,
          prob: Math.exp(entry.logit - maxLogit) * invSum,
        });
      }
      return { blocked: false, items };
    },
    prepare(
      save: SaveData,
      action: number,
      cycle: MacroCycleState,
      rand: () => number = Math.random,
    ): MacroPreparedStep {
      if (
        !Number.isInteger(action) ||
        action < 0 ||
        action >= MACRO_NUM_ACTIONS ||
        save.journeyEnded ||
        save.pendingReincarnation ||
        save.mortal.marketSocial?.ambush ||
        sectDuesPending(save) ||
        tribulationDue(save) ||
        save.mortal.activity ||
        lifespanInfo(save).remaining <= 0
      ) {
        return { ok: false, isFight: false };
      }
      if (action <= 8) {
        const simSave = structuredClone(save);
        const simCycle = structuredClone(cycle);
        computeMacroLegalMask(simSave, simCycle, maskBuf);
        if (maskBuf[action] !== 1) return { ok: false, isFight: false };
        const target = resolveFightAction(save, action);
        if (!target) return { ok: false, isFight: false };
        return {
          ok: true,
          isFight: true,
          stage: target.stage,
          difficulty: target.difficulty,
          summary: describeMacroAction(save, action),
        };
      }
      const nextSave = structuredClone(save);
      const nextCycle = structuredClone(cycle);
      computeMacroLegalMask(nextSave, nextCycle, maskBuf);
      if (maskBuf[action] !== 1) return { ok: false, isFight: false };
      const summary = describeMacroAction(nextSave, action);
      const res = executeMacroPrepAction(nextSave, action, nextCycle, rand);
      if (!res.ok || res.isFight) return { ok: false, isFight: false };
      return { ok: true, isFight: false, nextSave, nextCycle, summary };
    },
  };
}

let singleton: ReturnType<typeof createMacroAiInstance> | undefined;
let loading: Promise<void> | undefined;

export function ensureMacroAiLoaded(): Promise<void> {
  if (singleton) return Promise.resolve();
  if (!loading) {
    loading = loadMacroWeights()
      .then((weights) => {
        singleton = createMacroAiInstance(weights);
      })
      .finally(() => {
        loading = undefined;
      });
  }
  return loading;
}

export function isMacroAiReady(): boolean {
  return singleton !== undefined;
}

export function recommendMacroActions(
  save: SaveData,
  cycle: MacroCycleState,
  topK = 3,
  hasPendingRun = false,
): MacroRecommendationResult {
  if (!singleton) throw new Error('macro-ai-not-loaded');
  return singleton.recommend(save, cycle, topK, hasPendingRun);
}

export function prepareMacroExecution(
  save: SaveData,
  action: number,
  cycle: MacroCycleState,
  rand: () => number = Math.random,
): MacroPreparedStep {
  if (!singleton) throw new Error('macro-ai-not-loaded');
  return singleton.prepare(save, action, cycle, rand);
}

function renderStatusFacts(save: SaveData) {
  const trialCleared = save.completed.includes(FINAL_TRIAL_STAGE);
  const realm = realmInfo(save.cultivation, trialCleared);
  const life = lifespanInfo(save);
  const extreme = isExtremeLife(save);
  const clearedNormal = [0, 1, 2, 3, 4, 5].filter((s) => save.completed.includes(s)).length;
  const ageText = life.age < 1000000 ? life.age.toFixed(1) : formatNumber(life.age);
  const limitText = Number.isFinite(life.limit) ? `${life.limit}` : '∞';
  return `<div class="macro-facts">
    <span class="macro-mode-tag ${extreme ? 'is-extreme' : ''}">${extreme ? '极限一命权重' : '普通发育权重'}</span>
    <span>${escapeHtml(realm.name)}</span>
    <span>${escapeHtml(pathInfo(save.path).name)}</span>
    <span>${ageText}/${limitText} 岁</span>
    <span>${formatNumber(save.stones)} 灵石 · ${formatNumber(save.iron)} 玄铁</span>
    <span>已破 ${clearedNormal}/6 境${trialCleared ? ' · 七劫已破' : ''}</span>
  </div>`;
}

function formatMacroRichText(text: string): string {
  return escapeHtml(text).replace(
    /（成率\s+\d+%）|成率\s+\d+%/g,
    (match) => `<span class="macro-nowrap">${match}</span>`,
  );
}

function renderMacroUnlockSection(view: MacroPanelView) {
  let body: string;
  if (view.unlockStatus === 'watching') {
    body = `<div data-macro-ad-host></div><p data-macro-countdown role="status">观看中 · ${view.seconds} 秒</p>`;
  } else if (view.unlockStatus === 'loading' || view.clientState === 'loading') {
    body = '<p role="status">正在加载问道参谋与战斗超强策略权重…</p>';
  } else if (view.unlockStatus === 'unlock-error') {
    body =
      '<p role="status">解锁尚未保存，请允许浏览器存储后重试。</p><button class="secondary-button" data-action="macro-retry">重试保存</button>';
  } else if (!view.unlocked) {
    body = `<p>观看一次激励广告，即可在本设备永久解锁全部超强策略（与设置中的「超强策略」通用），包含：</p>
      <ul>
        <li><b>问道参谋</b>：结合当前资质、寿元、宗门、丹药与坊市行情，单步推演最优决策并可一键照做</li>
        <li><b>仙途托管</b>：纯零广告全自动循环发育、配药、出战与结算，直到七劫破关或随时手动暂停</li>
        <li><b>252 生涯零广告实测</b>：普通模式终关破关率 <b>24.2% → 80.6%</b>（五灵根 <b>97.2%</b>），一命极限 <b>0.8% → 67.5%</b></li>
      </ul>
      <button class="primary-button" data-action="macro-unlock">观看广告永久解锁</button>
      <small>本设备生效，与「超强策略」共用资格，清理浏览器数据后需重新解锁；实测对比来自固定开局，不保证每局通关。</small>`;
  } else {
    body =
      '<p role="status">策略权重加载失败，请检查网络后重试。</p><button class="secondary-button" data-action="macro-reload">重新加载权重</button>';
  }
  return `<section class="strong-ai-unlock macro-unlock" aria-label="宏观 AI 解锁与加载">${body}</section>`;
}

export function canShowMacroDefeatAdvice(save: SaveData): boolean {
  return !(
    save.tribulationReturn ||
    save.journeyEnded ||
    save.pendingReincarnation ||
    save.completed.includes(FINAL_TRIAL_STAGE) ||
    save.mortal.marketSocial?.ambush ||
    sectDuesPending(save) ||
    tribulationDue(save) ||
    save.mortal.activity ||
    lifespanInfo(save).remaining <= 0
  );
}

export function formatMacroDefeatAdvice(
  rec: MacroRecommendationResult,
  save: SaveData,
  stage: number,
  difficulty: number,
): string {
  if (!canShowMacroDefeatAdvice(save) || rec.blocked || !rec.items.length) return '';
  const top1 = rec.items[0];
  const top2 = rec.items[1];
  const pct = `${(top1.prob * 100).toFixed(0)}%`;
  let title = top1.title;
  let detail = top1.detail;
  let foot = '返回首页后可在「问道参谋」一键执行，也可直接再入仙途。';

  if (top1.isFight && top1.stage === stage && top1.difficulty === difficulty) {
    const st = STAGES[stage]?.name ?? '当前秘境';
    const diff = DIFFICULTIES[difficulty]?.name ?? '';
    title = diff ? `可直接再战 · ${st}（${diff}）` : `可直接再战 · ${st}`;
    detail = '当前资粮与备战已可继续挑战此境，可直接点下方「再入仙途」再战一局。';
    foot = '若想另寻筹备，也可返回首页打开「问道参谋」查看备选。';
  } else if (top1.isFight && top1.stage !== undefined && top1.difficulty !== undefined) {
    const st = STAGES[top1.stage]?.name ?? top1.title;
    const diff = DIFFICULTIES[top1.difficulty]?.name ?? '';
    title = diff ? `建议改战 · ${st}（${diff}）` : `建议改战 · ${st}`;
    const stepDown = top1.stage < stage || (top1.stage === stage && top1.difficulty < difficulty);
    detail = stepDown ? '建议先回此境稳步积累灵石、玄铁与修为，备足后再回来突破。' : top1.detail;
    foot = '返回首页后可在「问道参谋」一键照此出战，也可自行调整秘境与难度。';
  }

  const altHtml =
    top2 && top2.prob >= 0.08
      ? `<p class="macro-defeat-alt">备选：${escapeHtml(top2.title)}${
          !top2.isFight && top2.detail ? ` · ${formatMacroRichText(top2.detail)}` : ''
        }</p>`
      : '';

  return `<div class="preparation-advice macro-defeat-advice" aria-label="问道参谋建议"><div class="macro-defeat-head"><strong>问道参谋建议</strong><span class="macro-defeat-meta"><span class="macro-badge">${CATEGORY_LABELS[top1.category]}</span><span class="macro-prob">置信 ${pct}</span></span></div><p class="macro-defeat-title">${escapeHtml(title)}</p><p class="macro-defeat-detail">${formatMacroRichText(detail)}</p>${altHtml}<small class="macro-defeat-foot">${foot}</small></div>`;
}

export function renderMacroDefeatAdvice(
  save: SaveData,
  cycle: MacroCycleState,
  stage: number,
  difficulty: number,
  recommendFn: typeof recommendMacroActions = recommendMacroActions,
): string {
  if (!canShowMacroDefeatAdvice(save)) return '';
  try {
    return formatMacroDefeatAdvice(recommendFn(save, cycle, 2, false), save, stage, difficulty);
  } catch {
    return '';
  }
}

export const MAX_MACRO_JOURNAL = 40;

export interface MacroJournalStorage {
  readJournal: () => string | null;
  writeJournal: (raw: string) => void;
}

export interface MacroJournalEntry {
  source: '托管' | '参谋';
  title: string;
  detail: string;
  age: number;
  isFight: boolean;
}

const ACHIEVEMENT_CHRONICLE_TITLES = new Set([
  '万古独尊',
  '炉火纯青',
  '三元归一',
  '万宝归藏',
  '奇珍有缘',
  '丹成造化',
  '一脉真传',
  '码头垂钓',
  '百炼归真',
  '六仙同御',
  '五劫不灭',
  '生死证道',
  '七劫登仙',
  '三道皆证',
  '逆天改命',
  '凡骨登仙',
  '渡劫待成仙',
]);

type ChronicleEntry = Chronicle['entries'][number];

function countPrepended<T>(
  before: readonly T[],
  after: readonly T[],
  same: (a: T, b: T) => boolean,
): number {
  const n = after.length;
  if (!before.length) return n;
  for (let k = 0; k <= n; k++) {
    const overlap = n - k;
    if (overlap === 0) return k;
    if (overlap > before.length) continue;
    let match = true;
    for (let i = 0; i < overlap; i++) {
      if (!same(after[k + i], before[i])) {
        match = false;
        break;
      }
    }
    if (match) return k;
  }
  return n;
}

const sameChronicleEntry = (a: ChronicleEntry, b: ChronicleEntry) =>
  a.age === b.age && a.title === b.title && a.detail === b.detail;

const macroLifeId = (save: SaveData) => `${save.curios.seed}:${save.medicine.recipeSeed}`;

export function readMacroJournal(
  storage: MacroJournalStorage | undefined,
  save: SaveData,
): MacroJournalEntry[] {
  if (!storage) return [];
  try {
    const raw = storage.readJournal();
    if (!raw) return [];
    const parsed = JSON.parse(raw) as { life?: unknown; entries?: unknown };
    if (!parsed || parsed.life !== macroLifeId(save) || !Array.isArray(parsed.entries)) return [];
    const out: MacroJournalEntry[] = [];
    for (const item of parsed.entries) {
      if (!item || typeof item !== 'object') continue;
      const e = item as Partial<MacroJournalEntry>;
      if (
        (e.source === '托管' || e.source === '参谋') &&
        typeof e.title === 'string' &&
        typeof e.detail === 'string' &&
        typeof e.age === 'number' &&
        Number.isFinite(e.age)
      ) {
        out.push({
          source: e.source,
          title: e.title,
          detail: e.detail,
          age: e.age,
          isFight: !!e.isFight,
        });
        if (out.length >= MAX_MACRO_JOURNAL) break;
      }
    }
    return out;
  } catch {
    return [];
  }
}

export function appendMacroJournal(
  storage: MacroJournalStorage | undefined,
  save: SaveData,
  entries: readonly MacroJournalEntry[],
): void {
  if (!storage || !entries.length) return;
  const merged = [...entries, ...readMacroJournal(storage, save)].slice(0, MAX_MACRO_JOURNAL);
  try {
    storage.writeJournal(JSON.stringify({ life: macroLifeId(save), entries: merged }));
  } catch {
    // 存储写满或不可用时不中断对局与托管流程。
  }
}

function formatChronicleAge(age: number | null | undefined): string {
  return age == null
    ? ''
    : `${age.toLocaleString('zh-CN', { maximumFractionDigits: 1, useGrouping: false })} 岁`;
}

function extractMacroJournal(view: MacroPanelView) {
  const persisted = readMacroJournal(view.storage, view.save);
  if (persisted.length) {
    return persisted.map((e) => ({
      source: e.source,
      title: e.title,
      detail: e.detail,
      ageText: formatChronicleAge(e.age),
      isFight: e.isFight,
    }));
  }
  return view.history.map((h) => ({
    source: '推演' as const,
    title: h.title,
    detail: '',
    ageText: '',
    isFight: h.isFight,
  }));
}

/** 为 AI 实际执行的筹备动作提炼独立 AI 行动记录（不向「仙途履历」与「人间见闻」追加条目）。 */
export function recordMacroPrepJournal(
  beforeSave: SaveData,
  nextSave: SaveData,
  action: number,
  summary: MacroActionSummary,
  fromHosting: boolean,
): { outcome: string; entries: MacroJournalEntry[] } {
  const source: '托管' | '参谋' = fromHosting ? '托管' : '参谋';
  const isMedShop = action >= ACT_MED_COMMON_BASE && action < ACT_MED_COMMON_BASE + MACRO_MED_COUNT;
  const addedCount = countPrepended(
    beforeSave.chronicle.entries,
    nextSave.chronicle.entries,
    sameChronicleEntry,
  );
  const adjustDetail = (entry: ChronicleEntry): string => {
    if (entry.title !== '丹药入体') return entry.detail;
    if (isMedShop && nextSave.stones < beforeSave.stones) {
      return `自药铺花 ${beforeSave.stones - nextSave.stones} 灵石购入，${entry.detail}`;
    }
    if (action === ACT_MED_SPECIAL) {
      const droppedId = Object.entries(beforeSave.medicine.active).find(
        ([id, end]) => end > beforeSave.age && !(id in nextSave.medicine.active),
      )?.[0];
      if (droppedId) {
        return `散去「${medicineInfo(droppedId)?.name ?? droppedId}」药效后，${entry.detail}`;
      }
    }
    return entry.detail;
  };
  const nativeEntries: MacroJournalEntry[] = [];
  for (let i = 0; i < addedCount; i++) {
    const entry = nextSave.chronicle.entries[i];
    if (ACHIEVEMENT_CHRONICLE_TITLES.has(entry.title)) continue;
    nativeEntries.push({
      source,
      title: entry.title,
      detail: adjustDetail(entry).slice(0, 400),
      age: entry.age ?? nextSave.age,
      isFight: false,
    });
  }
  const isAuctionTrade =
    (action >= ACT_AUCTION_BUY_BASE && action < ACT_AUCTION_BUY_BASE + 8) ||
    action === ACT_AUCTION_SELL_BEST;
  if (isAuctionTrade) {
    const auctionEntry = nativeEntries.find((e) => e.title === '坊市拍卖');
    if (auctionEntry) {
      return { outcome: auctionEntry.detail, entries: nativeEntries };
    }
  } else if (nativeEntries.length > 0) {
    const primary =
      (isMedShop || action === ACT_MED_SPECIAL
        ? nativeEntries.find((e) => e.title === '丹药入体')
        : undefined) ?? nativeEntries[0];
    return { outcome: primary.detail, entries: nativeEntries };
  }

  let title = fromHosting ? '仙途托管' : '问道参谋';
  let text = '';

  if (action >= ACT_STARTER_BASE && action < ACT_STARTER_BASE + MACRO_WEAPON_COUNT) {
    title = '易换本命';
    text = `将本命法宝由「${treasure(beforeSave.starter).name}」切换为「${treasure(nextSave.starter).name}」。`;
  } else if (action >= ACT_PATH_BASE && action < ACT_PATH_BASE + 3) {
    title = '转修路线';
    const starterNote =
      nextSave.starter !== beforeSave.starter
        ? `，本命同步调整为「${treasure(nextSave.starter).name}」`
        : '';
    text = `由${pathInfo(beforeSave.path).name}转修${pathInfo(nextSave.path).name}${starterNote}。`;
  } else if (action >= ACT_IRON_BASE && action < ACT_IRON_BASE + 4) {
    title = '玄铁交易';
    const dIron = nextSave.iron - beforeSave.iron;
    const dStones = nextSave.stones - beforeSave.stones;
    text =
      dIron > 0
        ? `在青岚镇玄铁市购入 ${dIron} 枚玄铁，花费 ${-dStones} 灵石。`
        : `在青岚镇玄铁市售出 ${-dIron} 枚玄铁，换得 ${dStones} 灵石。`;
  } else if (
    action >= ACT_AUCTION_HALL_BASE &&
    action < ACT_AUCTION_HALL_BASE + AUCTION_HALLS.length
  ) {
    title = '坊市拍卖';
    const hallName = AUCTION_HALLS[nextSave.mortal.auction?.hall ?? 0]?.name ?? '拍卖会场';
    const fee = beforeSave.stones - nextSave.stones;
    text =
      fee > 0 ? `花费 ${fee} 灵石取得${hallName}入场资格并入席。` : `切换至宗门坊市${hallName}。`;
  } else if (isAuctionTrade) {
    title = '坊市拍卖';
    const receipt = nextSave.mortal.auction?.history[0];
    if (receipt?.outcome === 'lost') {
      text = `在坊市竞拍「${auctionItemName(receipt)}」落拍（成交价 ${receipt.price} 灵石），未扣灵石，耗 0.5 年。`;
    } else if (receipt?.outcome === 'unsold') {
      text = `在坊市寄售「${auctionItemName(receipt)}」流拍，物品已保留，耗 0.5 年。`;
    } else {
      text = `${summary.title}。`;
    }
  } else {
    text = `${summary.title}${summary.detail ? `（${summary.detail}）` : ''}。`;
  }

  return {
    outcome: text,
    entries: [
      { source, title, detail: text.slice(0, 400), age: nextSave.age, isFight: false },
      ...nativeEntries,
    ],
  };
}

export function renderMacroAdvisorBody(view: MacroPanelView): string {
  const facts = renderStatusFacts(view.save);
  const notices: string[] = [];
  if (view.saveError) {
    notices.push(`<p class="macro-notice is-warn" role="status">${escapeHtml(view.saveError)}</p>`);
  }
  if (view.stopReason) {
    notices.push(`<p class="macro-notice" role="status">${escapeHtml(view.stopReason)}</p>`);
  }

  if (!view.unlocked || view.unlockStatus !== 'idle' || view.clientState !== 'ready') {
    return `<div class="macro-panel">${facts}${notices.join('')}${renderMacroUnlockSection(view)}</div>`;
  }

  const trialCleared = view.save.completed.includes(FINAL_TRIAL_STAGE);
  let advisorCard: string;
  const rec = view.recommendation;
  if (!rec || rec.blocked) {
    const reason = rec?.reason ?? '暂未就绪，请点击重新推演。';
    const extraBtn =
      rec?.blocker === 'pending-run'
        ? '<button class="primary-button" data-action="restore">继续上次历练</button>'
        : '';
    advisorCard = `<section class="macro-card" aria-label="问道参谋">
      <div class="macro-card-head"><h3>问道参谋</h3><button class="secondary-button" data-action="macro-refresh">刷新状态</button></div>
      <p class="panel-note">${escapeHtml(reason)}</p>
      ${extraBtn ? `<div class="macro-card-actions">${extraBtn}</div>` : ''}
    </section>`;
  } else {
    const top1 = rec.items[0];
    const alts = rec.items.slice(1);
    const pct = `${(top1.prob * 100).toFixed(0)}%`;
    advisorCard = `<section class="macro-card macro-primary-card" aria-label="问道参谋推荐">
      <div class="macro-card-head">
        <div><span class="macro-badge">${CATEGORY_LABELS[top1.category]}</span> <span class="macro-prob">置信 ${pct}</span></div>
        <button class="secondary-button" data-action="macro-refresh" ${view.hosting ? 'disabled' : ''}>重新推演</button>
      </div>
      <h3>${escapeHtml(top1.title)}</h3>
      <p>${formatMacroRichText(top1.detail)}</p>
      <div class="macro-card-actions">
        <button class="primary-button" data-action="macro-exec" data-id="${top1.action}" ${view.hosting ? 'disabled' : ''}>${top1.isFight ? '照此出战' : '照此执行'}</button>
      </div>
      ${
        alts.length
          ? `<details class="disclosure macro-alts"><summary>查看其他备选（${alts.length} 项）</summary><div class="macro-alt-list">${alts
              .map(
                (item) => `<div class="macro-alt-item">
                  <div><strong>${escapeHtml(item.title)}</strong><small>${CATEGORY_LABELS[item.category]} · ${(item.prob * 100).toFixed(0)}% · ${formatMacroRichText(item.detail)}</small></div>
                  <button class="secondary-button" data-action="macro-exec" data-id="${item.action}" ${view.hosting ? 'disabled' : ''}>执行</button>
                </div>`,
              )
              .join('')}</div></details>`
          : ''
      }
    </section>`;
  }

  const hostDisabled = view.hasPendingRun || trialCleared;
  const hostActionButton = view.hosting
    ? `<button class="secondary-button" data-action="macro-host-stop">暂停仙途托管（已推演 ${view.hostingSteps} 步）</button>`
    : `<button class="primary-button" data-action="macro-host-start" ${hostDisabled ? 'disabled' : ''}>开启全自动仙途托管</button>`;

  const hostHint = view.hasPendingRun
    ? '当前有未完成历练，请先继续或结算后再开启托管。'
    : trialCleared
      ? '本世已七劫破关，无需继续托管。'
      : '开启后将按步自动发育并切换「超强策略」零广告出战与结算；会自主花费灵石、玄铁、消耗年岁及切换宗门/路线，刷新或点击「暂停托管」随时取回控制权。';

  const journal = extractMacroJournal(view);
  const historyHtml = journal.length
    ? `<div class="macro-history"><div class="macro-history-head"><strong>AI 行动记录（近 ${journal.length} 条）</strong><button class="secondary-button" data-action="chronicle" ${view.hosting ? 'disabled' : ''}>查看仙途履历 →</button></div><ul class="macro-history-list">${journal
        .map(
          (item) =>
            `<li><div class="macro-history-meta"><span class="macro-history-tag ${item.source === '托管' ? 'is-hosting' : ''}">${item.source}</span><strong class="${item.isFight ? 'is-fight' : ''}">${escapeHtml(item.title)}</strong>${item.ageText ? `<time>${escapeHtml(item.ageText)}</time>` : ''}</div>${item.detail ? `<p>${escapeHtml(item.detail)}</p>` : ''}</li>`,
        )
        .join('')}</ul></div>`
    : '';

  return `<div class="macro-panel">${facts}${notices.join('')}${advisorCard}<section class="macro-card macro-host-card" aria-label="仙途托管"><div class="macro-card-head"><h3>仙途托管 · 全自动闭环</h3><span class="macro-host-state ${view.hosting ? 'is-active' : ''}">${view.hosting ? '托管运行中' : '未开启'}</span></div><p class="panel-note">${hostHint}</p><div class="macro-card-actions">${hostActionButton}</div>${historyHtml}</section></div>`;
}

export interface MacroHostShell {
  readonly save: SaveData;
  readonly pendingRun: Game | null;
  readonly game: Game | null;
  readonly assetsReady: boolean;
  readonly sceneLoading: boolean;
  readonly saveLock: unknown;
  readonly inMortalWorld: boolean;
  readonly panel: string;
  readonly modal: HTMLElement;
  difficulty: number;
  selectedStage: number;
  selectedTreasure: string;
  clearModalPanel: () => void;
  writeSave: (next: SaveData, run: Game | null) => void;
  syncHumanStories: (save: SaveData) => void;
  renderLobby: () => void;
  renderMacroAiPanel: () => void;
  renderLifespanEnd: () => void;
  renderTribulationPending: () => void;
  renderSectDues: () => void;
  showMarketAmbush: () => void;
  beginTribulation: () => void;
  startRun: () => void;
  mobileDisplayEnter: () => void;
  toast: (msg: string) => void;
  stopMacroHosting: (reason?: string, rerender?: boolean) => boolean;
  scheduleMacroLobbyStep: (delayMs?: number) => void;
  preloadBattleStrongAi: (retry?: boolean) => void;
  resetBattleStrongAi: () => void;
}

export interface MacroFlowClient {
  readonly state: 'idle' | 'loading' | 'ready' | 'error';
  readonly unlocked: boolean;
  readonly hosting: boolean;
  hostingSteps: number;
  readonly hostToken: number;
  saveError: string;
  recommend: (
    save: SaveData,
    topK?: number,
    hasPendingRun?: boolean,
  ) => MacroRecommendationResult | null;
  prepare: (save: SaveData, action: number, rand?: () => number) => MacroPreparedStep;
  commitStep: (summary: MacroActionSummary, nextCycle?: MacroCycleState) => void;
  invalidateRecommendation: () => void;
  startHosting: () => number;
  startWatch: (opts: {
    active: () => boolean;
    host: () => HTMLElement | null;
    refresh: () => void;
    onUnlocked?: () => void;
  }) => void;
  retryUnlockAction: (opts: {
    active: () => boolean;
    refresh: () => void;
    onUnlocked?: () => void;
  }) => void;
  readJournal?: () => string | null;
  writeJournal?: (raw: string) => void;
}

const clientJournalStorage = (client: MacroFlowClient): MacroJournalStorage | undefined =>
  client.readJournal && client.writeJournal
    ? { readJournal: () => client.readJournal!(), writeJournal: (raw) => client.writeJournal!(raw) }
    : undefined;

function executeMacroStep(
  client: MacroFlowClient,
  shell: MacroHostShell,
  action: number,
  fromHosting: boolean,
): boolean {
  if (shell.game || shell.saveLock || shell.pendingRun) return false;
  const step = client.prepare(shell.save, action, Math.random);
  if (!step.ok) {
    client.invalidateRecommendation();
    if (fromHosting) shell.stopMacroHosting('当前动作已不可执行，已暂停仙途托管', true);
    else {
      shell.renderMacroAiPanel();
      shell.toast('该动作当前已不可执行，已重新推演');
    }
    return false;
  }
  if (step.isFight) {
    if (!shell.assetsReady) {
      if (fromHosting) {
        shell.scheduleMacroLobbyStep(500);
        return true;
      }
      shell.toast('秘境资源正在凝聚，请稍候再试');
      return false;
    }
    const draft = structuredClone(shell.save);
    draft.difficulty = step.difficulty;
    if (fromHosting) {
      draft.autoplay = true;
      draft.autoplayBuild = { ...draft.autoplayBuild, mode: 'strong' };
    }
    try {
      shell.writeSave(draft, shell.pendingRun);
    } catch {
      client.saveError = '存档写入失败，未能开战，请释放空间后重试';
      if (fromHosting) shell.stopMacroHosting('存档写入失败，已暂停仙途托管', true);
      else if (shell.panel === 'macro-ai') shell.renderMacroAiPanel();
      return false;
    }
    Object.assign(shell.save, draft);
    shell.difficulty = step.difficulty;
    shell.selectedStage = step.stage;
    shell.clearModalPanel();
    if (!fromHosting && shell.selectedStage <= shell.save.unlocked && !tribulationDue(shell.save))
      shell.mobileDisplayEnter();
    shell.startRun();
    if (!shell.game && !shell.sceneLoading) {
      if (fromHosting) shell.stopMacroHosting('未能开启本场历练，已暂停仙途托管', true);
      return false;
    }
    if (fromHosting) {
      client.hostingSteps++;
      shell.preloadBattleStrongAi();
    }
    const st = STAGES[step.stage]?.name ?? '秘境';
    const diff = DIFFICULTIES[step.difficulty]?.name ?? '';
    appendMacroJournal(clientJournalStorage(client), shell.save, [
      {
        source: fromHosting ? '托管' : '参谋',
        title: '秘境出战',
        detail: `前往${st}${diff ? `（${diff}）` : ''}历练${fromHosting ? '，已自动开启超强策略' : ''}。`,
        age: shell.save.age,
        isFight: true,
      },
    ]);
    if (fromHosting) shell.toast(`仙途托管：出战 ${st}${diff ? `（${diff}）` : ''}`);
    client.commitStep(step.summary);
    return true;
  }
  const journal = recordMacroPrepJournal(
    shell.save,
    step.nextSave,
    action,
    step.summary,
    fromHosting,
  );
  shell.syncHumanStories(step.nextSave);
  try {
    shell.writeSave(step.nextSave, shell.pendingRun);
  } catch {
    client.saveError = '存档写入失败，本次操作未生效，请重试';
    if (fromHosting) shell.stopMacroHosting('存档写入失败，已暂停仙途托管', true);
    else if (shell.panel === 'macro-ai') shell.renderMacroAiPanel();
    return false;
  }
  Object.assign(shell.save, step.nextSave);
  shell.selectedTreasure = shell.save.starter;
  shell.difficulty = savedDifficulty(shell.save);
  appendMacroJournal(clientJournalStorage(client), shell.save, journal.entries);
  if (fromHosting) client.hostingSteps++;
  client.commitStep(step.summary, step.nextCycle);
  shell.renderLobby();
  const briefOutcome =
    journal.outcome.length > 42 ? `${journal.outcome.slice(0, 41)}…` : journal.outcome;
  if (lifespanInfo(shell.save).remaining <= 0) {
    shell.stopMacroHosting('寿元已尽，已暂停仙途托管', false);
    shell.renderLifespanEnd();
  } else {
    if (fromHosting) shell.toast(`仙途托管：${briefOutcome}`);
    if (tribulationDue(shell.save)) {
      if (fromHosting) shell.scheduleMacroLobbyStep(850);
      else shell.renderTribulationPending();
    } else if (sectDuesPending(shell.save)) {
      if (fromHosting) shell.scheduleMacroLobbyStep(600);
      else shell.renderSectDues();
    } else if (shell.panel === 'macro-ai') {
      shell.renderMacroAiPanel();
      if (fromHosting) shell.scheduleMacroLobbyStep(850);
      else shell.toast(`已执行：${briefOutcome}`);
    }
  }
  return true;
}

export function runMacroHostStep(
  client: MacroFlowClient,
  shell: MacroHostShell,
  token: number,
): void {
  if (
    !client.hosting ||
    client.hostToken !== token ||
    shell.game ||
    shell.inMortalWorld ||
    shell.saveLock ||
    shell.pendingRun ||
    (shell.panel && shell.panel !== 'macro-ai')
  )
    return;
  if (shell.save.completed.includes(FINAL_TRIAL_STAGE)) {
    shell.stopMacroHosting('七劫已破，仙途圆满！', true);
    return;
  }
  if (shell.save.journeyEnded || shell.save.pendingReincarnation) {
    shell.stopMacroHosting('此世已止，已暂停仙途托管', true);
    return;
  }
  if (lifespanInfo(shell.save).remaining <= 0) {
    shell.stopMacroHosting('寿元已尽，已暂停仙途托管', false);
    shell.renderLifespanEnd();
    return;
  }
  if (shell.save.mortal.marketSocial?.ambush) {
    shell.stopMacroHosting('遭遇坊外劫修，已暂停仙途托管', false);
    shell.showMarketAmbush();
    return;
  }
  if (shell.save.mortal.activity) {
    shell.stopMacroHosting('尚有人间事务未结，已暂停仙途托管', true);
    return;
  }
  if (tribulationDue(shell.save)) {
    if (!shell.assetsReady) {
      shell.scheduleMacroLobbyStep(500);
      return;
    }
    shell.clearModalPanel();
    appendMacroJournal(clientJournalStorage(client), shell.save, [
      {
        source: '托管',
        title: '大乘天劫',
        detail: '大乘天劫已至，自动迎战渡劫。',
        age: shell.save.age,
        isFight: true,
      },
    ]);
    shell.toast('仙途托管：大乘天劫已至，自动迎战渡劫');
    shell.beginTribulation();
    return;
  }
  if (sectDuesPending(shell.save)) {
    const next = structuredClone(shell.save);
    const due = Math.min(next.mortal.member?.dues ?? 0, sectDues(next).stones);
    const decline = next.stones < due;
    settleSectDues(next, decline, Math.random);
    try {
      shell.writeSave(next, shell.pendingRun);
    } catch {
      shell.stopMacroHosting('存档写入失败，已暂停仙途托管', true);
      return;
    }
    Object.assign(shell.save, next);
    shell.selectedTreasure = shell.save.starter;
    appendMacroJournal(clientJournalStorage(client), shell.save, [
      {
        source: '托管',
        title: decline ? '退离宗门' : '宗门供奉',
        detail: decline
          ? `灵石不足 ${due}，已暂离宗门（精研保留，加成暂停）。`
          : `自动补缴宗门供奉 ${due} 灵石。`,
        age: shell.save.age,
        isFight: false,
      },
    ]);
    client.hostingSteps++;
    client.commitStep({
      action: -1,
      title: decline ? '灵石不足 · 退离宗门' : `补缴宗门供奉（${due} 灵石）`,
      detail: '',
      category: 'mortal',
      isFight: false,
    });
    shell.toast(
      decline ? '仙途托管：灵石不足，已暂离宗门' : `仙途托管：已补缴宗门供奉 ${due} 灵石`,
    );
    shell.renderLobby();
    if (shell.panel === 'macro-ai') {
      shell.renderMacroAiPanel();
      shell.scheduleMacroLobbyStep(850);
    }
    return;
  }
  const rec = client.recommend(shell.save, 1, !!shell.pendingRun);
  if (!rec || rec.blocked || !rec.items.length) {
    shell.stopMacroHosting(
      (rec?.blocked ? rec.reason : '') || '当前暂无可执行动作，已暂停仙途托管',
      true,
    );
    return;
  }
  executeMacroStep(client, shell, rec.items[0].action, true);
}

export function dispatchMacroPanelAction(
  client: MacroFlowClient,
  shell: MacroHostShell,
  action: string,
  id?: string,
): boolean {
  if (shell.game || shell.saveLock) return false;
  if (action === 'macro-unlock') {
    client.startWatch({
      active: () => shell.panel === 'macro-ai' && !shell.game && !shell.saveLock,
      host: () => shell.modal,
      refresh: shell.renderMacroAiPanel,
      onUnlocked: () => {
        shell.preloadBattleStrongAi();
        shell.renderLobby();
      },
    });
    return true;
  }
  if (action === 'macro-retry') {
    client.retryUnlockAction({
      active: () => shell.panel === 'macro-ai' && !shell.game && !shell.saveLock,
      refresh: shell.renderMacroAiPanel,
      onUnlocked: () => {
        shell.preloadBattleStrongAi();
        shell.renderLobby();
      },
    });
    return true;
  }
  if (action === 'macro-refresh') {
    client.saveError = '';
    client.invalidateRecommendation();
    shell.renderMacroAiPanel();
    return true;
  }
  if (action === 'macro-exec') {
    if (client.hosting) return true;
    executeMacroStep(client, shell, Number(id), false);
    return true;
  }
  if (action === 'macro-host-start') {
    if (
      shell.pendingRun ||
      shell.save.completed.includes(FINAL_TRIAL_STAGE) ||
      shell.save.journeyEnded ||
      shell.save.pendingReincarnation ||
      client.state !== 'ready'
    )
      return true;
    const draft = structuredClone(shell.save);
    draft.autoplay = true;
    draft.autoplayBuild = { ...draft.autoplayBuild, mode: 'strong' };
    try {
      shell.writeSave(draft, shell.pendingRun);
    } catch {
      client.saveError = '未能保存自动策略设置，请重试';
      shell.renderMacroAiPanel();
      return true;
    }
    shell.save.autoplay = true;
    shell.save.autoplayBuild = draft.autoplayBuild;
    shell.resetBattleStrongAi();
    shell.preloadBattleStrongAi(true);
    client.startHosting();
    shell.clearModalPanel();
    shell.renderLobby();
    shell.toast('仙途托管已开启 · 首页「暂停托管」或局内暂停/切手动可接管');
    shell.scheduleMacroLobbyStep(600);
    return true;
  }
  return false;
}
