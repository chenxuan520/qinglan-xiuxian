import { FINAL_TRIAL_STAGE, pathInfo } from '../core/data.ts';
import { isExtremeLife, savedDifficulty } from '../core/life-mode.ts';
import { formatNumber } from '../core/number-format.ts';
import { lifespanInfo, realmInfo, tribulationDue, type SaveData } from '../core/progress.ts';
import type { Game } from '../battle/game.ts';
import { sectDues, sectDuesPending, settleSectDues } from '../town/mortal.ts';
import {
  computeMacroLegalMask,
  createMacroCycleState,
  describeMacroAction,
  executeMacroPrepAction,
  MACRO_NUM_ACTIONS,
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

  const historyHtml = view.history.length
    ? `<div class="macro-history"><strong>最近推演记录</strong><ul>${view.history
        .map(
          (h) =>
            `<li><span class="${h.isFight ? 'is-fight' : ''}">${escapeHtml(h.title)}</span></li>`,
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
}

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
    client.commitStep(step.summary);
    return true;
  }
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
  if (fromHosting) client.hostingSteps++;
  client.commitStep(step.summary, step.nextCycle);
  shell.renderLobby();
  if (lifespanInfo(shell.save).remaining <= 0) {
    shell.stopMacroHosting('寿元已尽，已暂停仙途托管', false);
    shell.renderLifespanEnd();
  } else if (tribulationDue(shell.save)) {
    if (fromHosting) shell.scheduleMacroLobbyStep(850);
    else shell.renderTribulationPending();
  } else if (sectDuesPending(shell.save)) {
    if (fromHosting) shell.scheduleMacroLobbyStep(600);
    else shell.renderSectDues();
  } else if (shell.panel === 'macro-ai') {
    shell.renderMacroAiPanel();
    if (fromHosting) shell.scheduleMacroLobbyStep(850);
    else shell.toast(`已执行：${step.summary.title}`);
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
    client.hostingSteps++;
    client.commitStep({
      action: -1,
      title: decline ? '灵石不足 · 退离宗门' : `补缴宗门供奉（${due} 灵石）`,
      detail: '',
      category: 'mortal',
      isFight: false,
    });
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
