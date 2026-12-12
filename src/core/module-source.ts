import { resourceFailed } from '../services/update-check.ts';

// Vite默认哈希为8字符；限定后缀，避免guide误选guide-content或guide-ask。
export function lazyModulePath(resources: { path?: unknown }[], name: string) {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return resources.find(
    (resource) =>
      typeof resource.path === 'string' &&
      new RegExp('^assets/' + escaped + '-[\\w-]{8}\\.js$').test(resource.path),
  )?.path;
}

// 同一加载共享请求；失败后保留重试资格，并通知页面核验是否已有新版。
export class ModuleSource<T> {
  current: T | null = null;
  private pending: Promise<T> | null = null;
  private attempts = 0;
  private fetchModule: (attempt: number) => Promise<T>;
  constructor(fetchModule: (attempt: number) => Promise<T>) {
    this.fetchModule = fetchModule;
  }
  load() {
    if (this.current) return Promise.resolve(this.current);
    this.pending ??= Promise.resolve()
      .then(() => this.fetchModule(this.attempts++))
      .then(
        (module) => {
          this.current = module;
          this.pending = null;
          return module;
        },
        (error) => {
          this.pending = null;
          resourceFailed(true);
          throw error;
        },
      );
    return this.pending;
  }
}

// 失败后仍只重试当前构建，避免混用新部署模块；片段绕过浏览器的失败模块缓存。
export async function retryModule<T>(name: string, prefix: string, attempt: number): Promise<T> {
  const base = new URL(import.meta.env.BASE_URL, location.href);
  let path = `src/${name}.ts`;
  if (import.meta.env.DEV) {
    const paths = new Map([
      ['ads-house', 'src/ads/ads-house.ts'],
      ['ads-platform', 'src/ads/ads-platform.ts'],
      ['battle-art', 'src/battle/battle-art.ts'],
      ['chronicle-content', 'src/content/chronicle-content.ts'],
      ['endless-board-entry', 'src/leaderboard/endless-board-entry.ts'],
      ['guide', 'src/guide/guide.ts'],
      ['guide-ask', 'src/guide/guide-ask.ts'],
      ['interface-tour', 'src/ui/interface-tour.ts'],
      ['leaderboard-feature', 'src/leaderboard/leaderboard-feature.ts'],
      ['market-ambush-flow', 'src/market/market-ambush-flow.ts'],
      ['market-event-ui', 'src/market/market-event-ui.ts'],
      ['npc-chat', 'src/town/npc-chat.ts'],
      ['neural-autoplay', 'src/battle/neural-autoplay.ts'],
      ['neural-macro', 'src/macro/neural-macro.ts'],
      ['orientation', 'src/battle/orientation.ts'],
      ['town-scene', 'src/town/town-scene.ts'],
      ['treasure-trial-ui', 'src/items/treasure-trial-ui.ts'],
    ]);
    path = paths.get(name) ?? path;
  }
  if (!import.meta.env.DEV) {
    const response = await fetch(new URL(`offline-manifest-${__QINGLAN_BUILD_ID__}.json`, base));
    if (!response.ok) throw Error(`${prefix}-manifest-unavailable`);
    const manifest = await response.json();
    if (manifest.build !== __QINGLAN_BUILD_ID__ || !Array.isArray(manifest.resources))
      throw Error(`${prefix}-manifest-invalid`);
    const entry = lazyModulePath(manifest.resources, name);
    if (!entry) throw Error(`${prefix}-module-missing`);
    path = String(entry);
  }
  const url = new URL(path, base);
  url.hash = `${prefix}-retry-${attempt}`;
  return import(/* @vite-ignore */ url.href);
}
