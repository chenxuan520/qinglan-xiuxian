import { STRONG_AI_ENABLED } from '../core/build-mode.ts';
import { ModuleSource, retryModule } from '../core/module-source.ts';
import type { Game } from './game.ts';

export const STRONG_AI_UNLOCK_KEY = 'qinglan-strong-ai-unlocked-v1';
type StrongModule = Pick<
  typeof import('./neural-autoplay.ts'),
  | 'ensureStrongAutoplayLoaded'
  | 'isStrongAutoplayReady'
  | 'resetStrongAutoplayState'
  | 'strongAutoplayInput'
  | 'strongAutoplayChoice'
>;
type AutoplaySettings = Pick<Game['save'], 'autoplay' | 'autoplayBuild'>;

// 入口只持有加载状态；观测编码与前向推理均留在按需模块。
export class StrongAutoplayClient {
  private module: StrongModule | null = null;
  private pending: Promise<boolean> | null = null;
  private readonly load: () => Promise<StrongModule>;
  private readonly storage: () => Pick<Storage, 'getItem' | 'setItem'>;
  state: 'idle' | 'loading' | 'ready' | 'error' = 'idle';

  constructor(
    load: () => Promise<StrongModule>,
    storage: () => Pick<Storage, 'getItem' | 'setItem'> = () => localStorage,
  ) {
    this.load = load;
    this.storage = storage;
  }

  get unlocked() {
    try {
      return this.storage().getItem(STRONG_AI_UNLOCK_KEY) === '1';
    } catch {
      return false;
    }
  }

  unlock() {
    this.storage().setItem(STRONG_AI_UNLOCK_KEY, '1');
    if (!this.unlocked) throw new Error('unlock-not-saved');
  }

  preload(retry = false): Promise<boolean> {
    if (!this.unlocked) return Promise.resolve(false);
    if (this.pending) return this.pending;
    if (this.state === 'ready') return Promise.resolve(true);
    if (this.state === 'error' && !retry) return Promise.resolve(false);
    this.state = 'loading';
    this.pending = Promise.resolve()
      .then(() => this.module ?? this.load())
      .then(async (module) => {
        this.module = module;
        await module.ensureStrongAutoplayLoaded();
        if (!module.isStrongAutoplayReady()) throw new Error('not-ready');
        module.resetStrongAutoplayState();
        this.state = 'ready';
        return true;
      })
      .catch(() => {
        this.state = 'error';
        return false;
      })
      .finally(() => {
        this.pending = null;
      });
    return this.pending;
  }

  reset() {
    this.module?.resetStrongAutoplayState();
  }

  private active(settings: AutoplaySettings) {
    if (!settings.autoplay || settings.autoplayBuild.mode !== 'strong' || !this.unlocked)
      return false;
    if (this.state === 'idle') void this.preload();
    return this.state === 'ready';
  }

  input(game: Game, settings: AutoplaySettings = game.save) {
    if (!this.active(settings)) return null;
    try {
      const input = this.module!.strongAutoplayInput(game);
      if (input && Number.isFinite(input.x) && Number.isFinite(input.y)) return input;
    } catch {
      // 临时推理异常不能阻断战斗。
    }
    this.reset();
    return null;
  }

  choice(game: Game, settings: AutoplaySettings = game.save) {
    if (!this.active(settings)) return null;
    try {
      const choice = this.module!.strongAutoplayChoice(game);
      if (
        choice &&
        (choice.reroll
          ? game.rerolls > 0
          : Number.isInteger(choice.index) &&
            choice.index >= 0 &&
            choice.index < game.choices.length)
      )
        return choice;
    } catch {
      // 继续使用普通规则选技。
    }
    return null;
  }
}

const source = STRONG_AI_ENABLED
  ? new ModuleSource<StrongModule>((attempt) =>
      attempt === 0
        ? import('./neural-autoplay.ts')
        : retryModule('neural-autoplay', 'strong-ai', attempt),
    )
  : null;
export const strongAutoplayClient = source ? new StrongAutoplayClient(() => source.load()) : null;
