import test from 'node:test';
import assert from 'node:assert/strict';
import { watchAdPlacement } from '../../src/ads/ads.ts';
import { playHouseAd } from '../../src/ads/ads-house.ts';

test('超强设置面板真实自营播放覆盖整页，满五秒关闭后才回调，取消恢复原面板', async (t) => {
  class Element extends EventTarget {
    style = { cssText: '', visibility: '' };
    inert = false;
    isConnected = true;
    disabled = false;
    children: Element[] = [];
    attributes: Record<string, string> = {};
    className = '';
    complete = true;
    naturalWidth = 300;
    onload: (() => void) | null = null;
    onerror: (() => void) | null = null;
    append(...nodes: Element[]) {
      this.children.push(...nodes);
    }
    replaceChildren(...nodes: Element[]) {
      this.children = nodes;
    }
    setAttribute(name: string, value: string) {
      this.attributes[name] = value;
    }
    remove() {
      this.isConnected = false;
    }
    focus() {}
    closest(selector: string) {
      if (selector === '.result-panel') return null;
      if (selector === '.panel-shell') return panel;
      return selector === '#modal-root' ? root : null;
    }
    querySelector(selector: string) {
      return selector === '.panel-actions [data-action="close"]' ? cancel : null;
    }
    set src(_value: string) {
      queueMicrotask(() => this.onload?.());
    }
  }
  const panel = new Element(),
    root = new Element(),
    cancel = new Element(),
    host = new Element();
  const document = Object.assign(new EventTarget(), {
    visibilityState: 'visible',
    hasFocus: () => true,
    createElement: () => new Element(),
  });
  let intersect: (entries: { isIntersecting: boolean; intersectionRatio: number }[]) => void;
  let disconnected = 0,
    now = 0,
    watched = 0,
    started = 0;
  const globals = {
    document,
    window: new EventTarget(),
    navigator: { userAgent: 'Node fixture', onLine: true, connection: { saveData: true } },
    IntersectionObserver: class {
      constructor(callback: typeof intersect) {
        intersect = callback;
      }
      observe() {}
      disconnect() {
        disconnected++;
      }
    },
  };
  for (const [name, value] of Object.entries(globals)) {
    const old = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { configurable: true, value });
    t.after(() =>
      old ? Object.defineProperty(globalThis, name, old) : Reflect.deleteProperty(globalThis, name),
    );
  }
  t.mock.method(globalThis, 'fetch', async (url) => {
    assert.equal(new URL(String(url)).searchParams.get('placement'), 'strong-ai');
    return Response.json({
      ad: {
        id: 'fixture',
        name: '自营测试',
        imageUrl: 'https://example.test/image.webp',
        targetUrl: 'https://example.test/promo',
      },
    });
  });
  t.mock.method(performance, 'now', () => now);
  t.mock.timers.enable({ apis: ['setInterval', 'setTimeout'] });
  let playing!: Promise<void>;
  watchAdPlacement({
    placement: 'strong-ai',
    host: host as unknown as HTMLElement,
    alive: () => host.isConnected,
    provider: {
      name: 'real-house-fixture',
      ownsPlaybackClock: true,
      placementName: (p) => p,
      prepare: async () => true,
      play: (p, callbacks, context) => {
        playing = playHouseAd(
          p,
          {
            ...callbacks,
            onStarted() {
              started++;
              callbacks.onStarted?.();
            },
          },
          context!,
        );
      },
    },
    onWatched: () => watched++,
    onFallback: () => assert.fail('合法创意与设置面板不能回退占位'),
  });
  await new Promise<void>((resolve) => setImmediate(resolve));
  await playing;
  assert.equal(started, 1);
  const layer = root.children[0];
  assert.equal(layer.className, 'house-ad-overlay');
  assert.equal(layer.attributes['aria-modal'], 'true');
  assert.equal(panel.inert, true, '整个settings shell含关闭按钮均锁定');
  const close = layer.children[1];
  assert.equal(close.disabled, true);
  close.dispatchEvent(new Event('click'));
  assert.equal(watched, 0);
  intersect!([{ isIntersecting: true, intersectionRatio: 1 }]);
  for (let i = 0; i < 50; i++) {
    now += 100;
    t.mock.timers.tick(100);
  }
  assert.equal(close.disabled, false);
  assert.equal(watched, 0, '观看满五秒仍由玩家关闭广告');
  close.dispatchEvent(new Event('click'));
  assert.equal(watched, 1);
  close.dispatchEvent(new Event('click'));
  assert.equal(watched, 1);
  assert.equal(layer.isConnected, false);
  assert.equal(panel.inert, false);
  assert.equal(panel.style.visibility, '');
  assert.ok(disconnected > 0);

  // 外部取消必须释放整个设置面板，不能留下 inert/hidden 状态。
  const controller = new AbortController();
  await playHouseAd(
    'strong-ai',
    { onWatched: () => assert.fail('已取消'), onFailed: () => assert.fail('有效广告') },
    {
      host: host as unknown as HTMLElement,
      signal: controller.signal,
      onProgress() {},
    },
  );
  assert.equal(panel.inert, true);
  controller.abort();
  assert.equal(panel.inert, false);
  assert.equal(panel.style.visibility, '');
});
