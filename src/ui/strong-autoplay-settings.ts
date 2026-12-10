import { AD_SECONDS, getAdProvider, watchAdPlacement } from '../ads/ads.ts';
import type { StrongAutoplayClient } from '../battle/strong-autoplay-client.ts';
import type { SaveData } from '../core/progress.ts';

export interface StrongAutoplaySettingsView {
  preview: boolean;
  unlocked: boolean;
  status: 'idle' | 'watching' | 'loading' | 'load-error' | 'save-error' | 'unlock-error';
  seconds: number;
}

interface SettingsDeps {
  save: SaveData;
  client: StrongAutoplayClient;
  active(): boolean;
  host(): HTMLElement | null;
  writeSave(next: SaveData): void;
  refresh(focusId?: string): void;
  closeHelp?(): void;
  watch?: typeof watchAdPlacement;
}

// 预览属于本次设置面板；设备解锁与存档策略分别持久化。
export class StrongAutoplaySettings {
  private preview = false;
  private status: StrongAutoplaySettingsView['status'] = 'idle';
  private seconds = AD_SECONDS;
  private revision = 0;
  private timer: ReturnType<typeof setInterval> | undefined;
  private adHost: HTMLElement | null = null;
  private watched = false;
  private claimReport: (() => void) | undefined;
  private readonly deps: SettingsDeps;

  constructor(deps: SettingsDeps) {
    this.deps = deps;
  }

  get view(): StrongAutoplaySettingsView {
    return {
      preview: this.preview,
      unlocked: this.deps.client.unlocked,
      status:
        this.status === 'idle' && this.deps.client.state === 'error' ? 'load-error' : this.status,
      seconds: this.seconds,
    };
  }

  close() {
    this.deps.closeHelp?.();
    this.revision++;
    clearInterval(this.timer);
    this.timer = undefined;
    this.adHost = null;
    this.preview = false;
    this.status = 'idle';
    this.watched = false;
    this.claimReport = undefined;
  }

  mounted() {
    // 声音等设置重绘期间关闭旧播放，不能留一个永远结束不了的观看态。
    if (this.status === 'watching' && this.adHost && !this.adHost.isConnected) {
      this.close();
      this.preview = true;
      this.deps.refresh();
      return true;
    }
    return false;
  }

  handleAction(action: string, id?: string) {
    if (!this.deps.active()) return false;
    if (action === 'autoplay-build') {
      this.close();
      if (id !== 'strong') return false;
      this.preview = true;
      this.deps.refresh('autoplay-build-mode');
      if (this.deps.client.unlocked) void this.activate();
      return true;
    }
    if (action === 'strong-ai-unlock') {
      if (this.preview || this.deps.save.autoplayBuild.mode === 'strong') this.watch();
      return true;
    }
    if (action === 'strong-ai-retry') {
      if (this.preview || this.deps.save.autoplayBuild.mode === 'strong') {
        if (this.watched && !this.deps.client.unlocked) this.completeWatch();
        else if (this.deps.client.unlocked) void this.activate();
      }
      return true;
    }
    if (action === 'close' || action === 'home') this.close();
    return false;
  }

  private alive(revision: number) {
    return revision === this.revision && this.deps.active();
  }

  private async activate() {
    if (this.status === 'loading' || !this.deps.client.unlocked) return;
    const revision = ++this.revision;
    this.status = 'loading';
    this.deps.refresh();
    const loaded = await this.deps.client.preload(true);
    if (!this.alive(revision)) return;
    if (!loaded) {
      this.status = 'load-error';
      this.deps.refresh();
      return;
    }
    const next = structuredClone(this.deps.save);
    next.autoplayBuild.mode = 'strong';
    try {
      this.deps.writeSave(next);
    } catch {
      this.status = 'save-error';
      this.deps.refresh();
      return;
    }
    this.deps.save.autoplayBuild = next.autoplayBuild;
    this.deps.client.reset();
    this.preview = false;
    this.status = 'idle';
    this.deps.refresh('autoplay-build-mode');
  }

  private completeWatch(onClaim?: () => void) {
    clearInterval(this.timer);
    this.timer = undefined;
    this.watched = true;
    if (onClaim) this.claimReport = onClaim;
    this.adHost = null;
    try {
      this.deps.client.unlock();
    } catch {
      this.status = 'unlock-error';
      this.deps.refresh();
      return;
    }
    // 设备奖励不计入本世 adUsage；统计失败不能撤销已保存的解锁。
    const report = this.claimReport;
    this.claimReport = undefined;
    try {
      report?.();
    } catch {}
    this.status = 'idle';
    void this.activate();
  }

  private watch() {
    if (this.status === 'watching' || this.status === 'loading') return;
    if (this.deps.client.unlocked) {
      void this.activate();
      return;
    }
    const revision = ++this.revision;
    this.seconds = AD_SECONDS;
    this.status = 'watching';
    this.deps.refresh();
    const host = this.deps.host()?.querySelector<HTMLElement>('[data-strong-ad-host]') ?? null;
    this.adHost = host;
    const alive = () =>
      this.alive(revision) && this.status === 'watching' && (!host || host.isConnected);
    const progress = (seconds: number) => {
      this.seconds = Math.max(0, Math.ceil(seconds));
      const label = this.deps.host()?.querySelector('[data-strong-countdown]');
      if (label) label.textContent = `观看中 · ${this.seconds} 秒`;
    };
    (this.deps.watch ?? watchAdPlacement)({
      provider: getAdProvider(),
      placement: 'strong-ai',
      host: host ?? undefined,
      alive,
      onProgress: progress,
      onWatched: (onClaim) => {
        if (alive()) this.completeWatch(onClaim);
      },
      onFallback: () => {
        if (!alive()) return;
        if (host) host.textContent = '激励广告暂未就绪，倒计时结束后同样解锁。';
        const end = Date.now() + AD_SECONDS * 1000;
        progress(AD_SECONDS);
        this.timer = setInterval(() => {
          if (!alive()) {
            clearInterval(this.timer);
            return;
          }
          progress((end - Date.now()) / 1000);
          if (Date.now() >= end) this.completeWatch();
        }, 200);
      },
    });
  }
}

export function strongAutoplayUnlockContent(view: StrongAutoplaySettingsView) {
  let body: string;
  if (view.status === 'watching') {
    body = `<div data-strong-ad-host></div><p data-strong-countdown role="status">观看中 · ${view.seconds} 秒</p>`;
  } else if (view.status === 'loading') {
    body = '<p role="status">正在准备超强策略…</p>';
  } else if (view.status === 'unlock-error' || view.status === 'save-error') {
    body = `<p role="status">${view.status === 'unlock-error' ? '解锁尚未保存，请允许浏览器存储后重试。' : '策略尚未保存，请重试。'}</p><button class="secondary-button" data-action="strong-ai-retry">重试保存</button>`;
  } else if (!view.unlocked) {
    body =
      '<p>观看一次激励广告，即可在本设备永久解锁「超强」自动策略。</p><button class="primary-button" data-action="strong-ai-unlock">观看广告永久解锁</button><small>本设备生效，清理浏览器数据后需重新解锁。</small>';
  } else if (view.status === 'load-error') {
    body =
      '<p role="status">加载失败，当前仍使用普通策略。</p><button class="secondary-button" data-action="strong-ai-retry">加载失败，点击重试</button>';
  } else {
    body = '<p>已在本设备永久解锁。</p>';
  }
  return `<section class="strong-ai-unlock" aria-label="超强策略解锁">${body}</section>`;
}
