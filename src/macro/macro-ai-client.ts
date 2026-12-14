import { AD_SECONDS, getAdProvider, watchAdPlacement } from '../ads/ads.ts';
import { STRONG_AI_UNLOCK_KEY } from '../battle/strong-autoplay-client.ts';
import { FINAL_TRIAL_STAGE } from '../core/data.ts';
import { STRONG_AI_ENABLED } from '../core/build-mode.ts';
import { isExtremeLife } from '../core/life-mode.ts';
import { ModuleSource, retryModule } from '../core/module-source.ts';
import type { SaveData } from '../core/progress.ts';
import type { MacroLobbyView } from '../ui/lobby-ui.ts';
import type {
  MacroActionSummary,
  MacroCycleState,
  MacroHistoryEntry,
  MacroHostShell,
  MacroJournalStorage,
  MacroPanelView,
  MacroPreparedStep,
  MacroRecommendationResult,
} from './neural-macro.ts';

export const MACRO_JOURNAL_KEY = 'qinglan-macro-journal-v1';

type MacroModule = typeof import('./neural-macro.ts');

export interface MacroClientDeps {
  load?: () => Promise<MacroModule>;
  storage?: () => Pick<Storage, 'getItem' | 'setItem'>;
  watch?: typeof watchAdPlacement;
}

function defaultCycleState(): MacroCycleState {
  return {
    prepOps: 0,
    starterSwitched: false,
    sectChanged: false,
    pathSwitched: false,
    boughtIron: false,
    soldIron: false,
    auctionHallSwitched: false,
    lastBattleWon: false,
    lastBattleStage: 0,
    consecutiveFails: 0,
  };
}

// 入口只保留加载状态、设备 unlock 交互与托管状态；编码/推理/掩码全在按需模块 neural-macro 中执行。
export class MacroAiClient {
  private module: MacroModule | null = null;
  private modulePending: Promise<MacroModule | null> | null = null;
  private pending: Promise<boolean> | null = null;
  private readonly loadFn: () => Promise<MacroModule>;
  private readonly storageFn: () => Pick<Storage, 'getItem' | 'setItem'>;
  private readonly watchFn: typeof watchAdPlacement;

  state: 'idle' | 'loading' | 'ready' | 'error' = 'idle';
  moduleFailed = false;

  unlockStatus: 'idle' | 'watching' | 'loading' | 'load-error' | 'unlock-error' = 'idle';
  seconds = AD_SECONDS;
  private unlockRevision = 0;
  private adTimer: ReturnType<typeof setInterval> | undefined;
  private adHost: HTMLElement | null = null;
  private watched = false;
  private claimReport: (() => void) | undefined;

  private cycle: MacroCycleState = defaultCycleState();
  private cachedRec: MacroRecommendationResult | null = null;
  hosting = false;
  hostingSteps = 0;
  hostToken = 0;
  stopReason = '';
  saveError = '';
  history: MacroHistoryEntry[] = [];

  constructor(deps: MacroClientDeps = {}) {
    this.loadFn = deps.load ?? (() => import('./neural-macro.ts'));
    this.storageFn = deps.storage ?? (() => localStorage);
    this.watchFn = deps.watch ?? watchAdPlacement;
  }

  get unlocked(): boolean {
    try {
      return this.storageFn().getItem(STRONG_AI_UNLOCK_KEY) === '1';
    } catch {
      return false;
    }
  }

  unlock(): void {
    this.storageFn().setItem(STRONG_AI_UNLOCK_KEY, '1');
    if (!this.unlocked) throw new Error('unlock-not-saved');
  }

  async ensureModule(retry = false): Promise<MacroModule | null> {
    if (this.module) return this.module;
    if (this.modulePending) return this.modulePending;
    if (this.moduleFailed && !retry) return null;
    this.moduleFailed = false;
    this.modulePending = Promise.resolve()
      .then(() => this.loadFn())
      .then((mod) => {
        this.module = mod;
        return mod;
      })
      .catch(() => {
        this.moduleFailed = true;
        return null;
      })
      .finally(() => {
        this.modulePending = null;
      });
    return this.modulePending;
  }

  preload(retry = false): Promise<boolean> {
    if (!this.unlocked) return Promise.resolve(false);
    if (this.pending) return this.pending;
    if (this.state === 'ready') {
      if (this.unlockStatus === 'load-error' || this.unlockStatus === 'unlock-error') {
        this.unlockStatus = 'idle';
      }
      return Promise.resolve(true);
    }
    if (this.state === 'error' && !retry) return Promise.resolve(false);
    const trackUnlockLoad =
      this.unlockStatus === 'load-error' || this.unlockStatus === 'unlock-error';
    this.state = 'loading';
    if (trackUnlockLoad) this.unlockStatus = 'loading';
    this.pending = Promise.resolve()
      .then(() => this.ensureModule(retry))
      .then(async (mod) => {
        if (!mod) throw new Error('module-unavailable');
        await mod.ensureMacroAiLoaded();
        if (!mod.isMacroAiReady()) throw new Error('not-ready');
        this.state = 'ready';
        if (
          this.unlockStatus === 'loading' ||
          this.unlockStatus === 'load-error' ||
          this.unlockStatus === 'unlock-error'
        ) {
          this.unlockStatus = 'idle';
        }
        return true;
      })
      .catch(() => {
        this.state = 'error';
        if (this.unlockStatus === 'loading') this.unlockStatus = 'load-error';
        return false;
      })
      .finally(() => {
        this.pending = null;
      });
    return this.pending;
  }

  invalidateRecommendation(): void {
    this.cachedRec = null;
  }

  readJournal(): string | null {
    try {
      return this.storageFn().getItem(MACRO_JOURNAL_KEY);
    } catch {
      return null;
    }
  }

  writeJournal(raw: string): void {
    try {
      this.storageFn().setItem(MACRO_JOURNAL_KEY, raw);
    } catch {}
  }

  resetSession(): void {
    this.cycle = this.module ? this.module.createMacroCycleState() : defaultCycleState();
    this.cachedRec = null;
    this.history = [];
    this.saveError = '';
    this.writeJournal('');
  }

  recordBattleFinished(stage: number, won: boolean): void {
    if (this.module) this.module.resetCycleAfterBattle(this.cycle, stage, won);
    else {
      this.cycle.prepOps = 0;
      this.cycle.starterSwitched = false;
      this.cycle.sectChanged = false;
      this.cycle.pathSwitched = false;
      this.cycle.boughtIron = false;
      this.cycle.soldIron = false;
      this.cycle.auctionHallSwitched = false;
      this.cycle.lastBattleWon = won;
      this.cycle.lastBattleStage = stage;
      this.cycle.consecutiveFails = won ? 0 : this.cycle.consecutiveFails + 1;
    }
    this.cachedRec = null;
  }

  recommend(save: SaveData, topK = 3, hasPendingRun = false): MacroRecommendationResult | null {
    if (this.state !== 'ready' || !this.module) return null;
    this.cachedRec = this.module.recommendMacroActions(save, this.cycle, topK, hasPendingRun);
    return this.cachedRec;
  }

  prepare(save: SaveData, action: number, rand: () => number = Math.random): MacroPreparedStep {
    if (this.state !== 'ready' || !this.module) return { ok: false, isFight: false };
    return this.module.prepareMacroExecution(save, action, this.cycle, rand);
  }

  commitStep(summary: MacroActionSummary, nextCycle?: MacroCycleState): void {
    if (nextCycle) this.cycle = nextCycle;
    this.cachedRec = null;
    this.saveError = '';
    this.history = [{ title: summary.title, isFight: summary.isFight }, ...this.history].slice(
      0,
      6,
    );
  }

  startHosting(): number {
    this.hosting = true;
    this.hostingSteps = 0;
    this.stopReason = '';
    this.saveError = '';
    this.cachedRec = null;
    return ++this.hostToken;
  }

  stopHosting(reason = ''): boolean {
    if (!this.hosting && !reason) return false;
    const wasHosting = this.hosting;
    this.hosting = false;
    this.hostToken++;
    if (reason) this.stopReason = reason;
    return wasHosting;
  }

  lobbyBannerView(save: SaveData): MacroLobbyView {
    if (
      !STRONG_AI_ENABLED ||
      save.journeyEnded ||
      save.pendingReincarnation ||
      save.completed.includes(FINAL_TRIAL_STAGE)
    ) {
      return { visible: false, hosting: false, extreme: false, steps: 0, statusText: '' };
    }
    const last = this.history[0]?.title ?? '';
    return {
      visible: true,
      hosting: this.hosting,
      extreme: isExtremeLife(save),
      steps: this.hostingSteps,
      statusText: this.hosting
        ? last
          ? `第 ${this.hostingSteps} 步 · ${last}`
          : '正在推演下一步…'
        : '',
    };
  }

  closeUnlockWatch(): void {
    this.unlockRevision++;
    clearInterval(this.adTimer);
    this.adTimer = undefined;
    this.adHost = null;
    if (this.unlockStatus === 'watching' || this.unlockStatus === 'unlock-error') {
      this.unlockStatus = 'idle';
    }
  }

  mountedInPanel(): boolean {
    if (this.unlockStatus === 'watching' && this.adHost && !this.adHost.isConnected) {
      this.closeUnlockWatch();
      return true;
    }
    return false;
  }

  startWatch(opts: {
    active: () => boolean;
    host: () => HTMLElement | null;
    refresh: () => void;
    onUnlocked?: () => void;
  }): void {
    if (this.unlockStatus === 'watching' || this.unlockStatus === 'loading') return;
    if (this.unlocked) {
      void this.activateWeights(opts.active, opts.refresh);
      return;
    }
    const rev = ++this.unlockRevision;
    this.seconds = AD_SECONDS;
    this.unlockStatus = 'watching';
    opts.refresh();
    const host = opts.host()?.querySelector<HTMLElement>('[data-macro-ad-host]') ?? null;
    this.adHost = host;
    const alive = () =>
      rev === this.unlockRevision &&
      opts.active() &&
      this.unlockStatus === 'watching' &&
      (!host || host.isConnected);
    const progress = (seconds: number) => {
      this.seconds = Math.max(0, Math.ceil(seconds));
      const label = opts.host()?.querySelector('[data-macro-countdown]');
      if (label) label.textContent = `观看中 · ${this.seconds} 秒`;
    };
    this.watchFn({
      provider: getAdProvider(),
      placement: 'strong-ai',
      host: host ?? undefined,
      alive,
      onProgress: progress,
      onWatched: (onClaim) => {
        if (alive()) this.completeWatch(opts.active, opts.refresh, onClaim, opts.onUnlocked);
      },
      onFallback: () => {
        if (!alive()) return;
        if (host) host.textContent = '激励广告暂未就绪，倒计时结束后同样解锁。';
        const end = Date.now() + AD_SECONDS * 1000;
        progress(AD_SECONDS);
        this.adTimer = setInterval(() => {
          if (!alive()) {
            clearInterval(this.adTimer);
            return;
          }
          progress((end - Date.now()) / 1000);
          if (Date.now() >= end)
            this.completeWatch(opts.active, opts.refresh, undefined, opts.onUnlocked);
        }, 200);
      },
    });
  }

  completeWatch(
    active: () => boolean,
    refresh: () => void,
    onClaim?: () => void,
    onUnlocked?: () => void,
  ): void {
    clearInterval(this.adTimer);
    this.adTimer = undefined;
    this.watched = true;
    if (onClaim) this.claimReport = onClaim;
    this.adHost = null;
    try {
      this.unlock();
    } catch {
      this.unlockStatus = 'unlock-error';
      if (active()) refresh();
      return;
    }
    const report = this.claimReport;
    this.claimReport = undefined;
    try {
      report?.();
    } catch {}
    onUnlocked?.();
    void this.activateWeights(active, refresh);
  }

  async activateWeights(active: () => boolean, refresh: () => void): Promise<void> {
    if (!this.unlocked) return;
    const rev = ++this.unlockRevision;
    this.unlockStatus = 'loading';
    if (active()) refresh();
    const ok = await this.preload(true);
    if (rev !== this.unlockRevision) return;
    this.unlockStatus = ok ? 'idle' : 'load-error';
    if (active()) refresh();
  }

  retryUnlockAction(opts: {
    active: () => boolean;
    refresh: () => void;
    onUnlocked?: () => void;
  }): void {
    if (this.watched && !this.unlocked) {
      this.completeWatch(opts.active, opts.refresh, undefined, opts.onUnlocked);
    } else if (this.unlocked) {
      void this.activateWeights(opts.active, opts.refresh);
    }
  }

  panelView(save: SaveData, hasPendingRun: boolean): MacroPanelView {
    const rawUnlockStatus =
      this.unlocked && this.unlockStatus === 'unlock-error' ? 'idle' : this.unlockStatus;
    const unlockStatus =
      rawUnlockStatus === 'idle' && this.state === 'error' ? 'load-error' : rawUnlockStatus;
    const recommendation =
      this.unlocked && unlockStatus === 'idle' && this.state === 'ready'
        ? (this.cachedRec ?? this.recommend(save, 3, hasPendingRun))
        : null;
    return {
      save,
      unlocked: this.unlocked,
      hasPendingRun,
      clientState: this.state,
      unlockStatus,
      seconds: this.seconds,
      hosting: this.hosting,
      hostingSteps: this.hostingSteps,
      stopReason: this.stopReason,
      saveError: this.saveError,
      history: this.history,
      storage: this as MacroJournalStorage,
      recommendation,
    };
  }

  renderPanelBody(save: SaveData, hasPendingRun: boolean): string | null {
    if (!this.module) return null;
    return this.module.renderMacroAdvisorBody(this.panelView(save, hasPendingRun));
  }

  defeatAdvice(
    save: SaveData,
    stage: number,
    difficulty: number,
    onReady?: (html: string) => void,
  ): string {
    if (!this.unlocked) return '';
    if (this.state === 'ready' && this.module)
      return this.module.renderMacroDefeatAdvice(save, this.cycle, stage, difficulty);
    if (onReady)
      void this.preload(false).then((ok) => {
        if (ok && this.module)
          onReady(this.module.renderMacroDefeatAdvice(save, this.cycle, stage, difficulty));
      });
    return '';
  }

  runLoadedHostStep(shell: MacroHostShell, token: number): void {
    this.module?.runMacroHostStep(this, shell, token);
  }

  dispatchLoadedAction(shell: MacroHostShell, action: string, id?: string): boolean {
    return this.module?.dispatchMacroPanelAction(this, shell, action, id) ?? false;
  }
}

const source = STRONG_AI_ENABLED
  ? new ModuleSource<MacroModule>((attempt) =>
      attempt === 0
        ? import('./neural-macro.ts')
        : retryModule('neural-macro', 'macro-ai', attempt),
    )
  : null;
export const macroAiClient = source ? new MacroAiClient({ load: () => source.load() }) : null;
