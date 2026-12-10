import test from 'node:test';
import assert from 'node:assert/strict';
import {
  defaultAdPlatformSettings,
  readAdPlatformSettings,
  validAdPlatformSettings,
} from '../../src/ads/ad-platform-contract.ts';
import { HOUSE_AD_PLACEMENTS, isHouseAdPlacement } from '../../src/ads/house-ad-contract.ts';
import { configuredAdProvider, warmAdPlatform } from '../../src/ads/ads-platform.ts';
import { requestHouseAd } from '../../src/ads/ads-house.ts';
import { clearPreparedAds, takePreparedAd } from '../../src/ads/ad-preload-cache.ts';
import { validAdLoadDiagnostic } from '../../src/ads/ad-load-contract.ts';
import { AdLoadTrace } from '../../src/ads/ad-load-diagnostics.ts';
import { houseAdsOpenApi, AD_API_GUIDE } from '../../workers/house-ads/api.ts';
import { ADMIN_SCRIPT } from '../../workers/house-ads/admin.ts';
import { adWorker, adStore, adEnv, adSessionFixture, exampleAd } from '../helpers/house-ads.ts';

function legacySettings() {
  const settings = defaultAdPlatformSettings();
  const { 'strong-ai': _, ...placements } = settings.adsense.placements;
  return {
    ...settings,
    adsense: {
      client: 'ca-pub-1234567890123456',
      testMode: true,
      placements: { ...placements, revive: 'owner-revive' },
    },
  };
}

test('第五广告位统一白名单与管理契约，旧四位只在读取时补新名称且不改输入', () => {
  assert.deepEqual(HOUSE_AD_PLACEMENTS, [
    'revive',
    'reward-root',
    'reward-supplies',
    'lifespan',
    'strong-ai',
  ]);
  assert.equal(isHouseAdPlacement('strong-ai'), true);
  assert.equal(isHouseAdPlacement('strong'), false);
  const old = legacySettings(),
    before = structuredClone(old);
  const settings = readAdPlatformSettings(old)!;
  assert.deepEqual(settings, {
    ...old,
    adsense: {
      ...old.adsense,
      placements: { ...old.adsense.placements, 'strong-ai': 'qinglan-strong-ai' },
    },
  });
  assert.deepEqual(old, before);
  assert.equal(validAdPlatformSettings(old), false, '写入仍要求完整五位');
  settings.adsense.placements['strong-ai'] = 'owner-strong-ai';
  assert.equal(
    readAdPlatformSettings(settings)!.adsense.placements['strong-ai'],
    'owner-strong-ai',
  );
  const schema = houseAdsOpenApi('https://example.test').components.schemas.Settings;
  assert.deepEqual(schema.properties.adsense.properties.placements.required, [
    ...HOUSE_AD_PLACEMENTS,
  ]);
  assert.match(AD_API_GUIDE, /strong-ai（超强自动策略）/);
  assert.match(ADMIN_SCRIPT, /\['strong-ai','超强自动策略'\]/);
});

test('旧配置归一化不掩盖缺少历史广告位、未知字段和显式无效的新名称', () => {
  const old = legacySettings();
  const invalid: unknown[] = [
    null,
    { ...old, extra: true },
    { ...old, provider: 'unknown' },
    { ...old, adsense: { ...old.adsense, extra: true } },
    { ...old, adsense: { ...old.adsense, client: 'pub-invalid' } },
    { ...old, adsense: { ...old.adsense, testMode: 'on' } },
    {
      ...old,
      adsense: { ...old.adsense, placements: { ...old.adsense.placements, unknown: 'name' } },
    },
  ];
  for (const key of Object.keys(old.adsense.placements)) {
    const placements: Record<string, string> = { ...old.adsense.placements };
    delete placements[key];
    invalid.push({ ...old, adsense: { ...old.adsense, placements } });
  }
  for (const name of ['', null, undefined, 7, '<script>', 'x'.repeat(81)])
    invalid.push({
      ...old,
      adsense: { ...old.adsense, placements: { ...old.adsense.placements, 'strong-ai': name } },
    });
  for (const value of invalid) assert.equal(readAdPlatformSettings(value), null);
});

test('Worker读旧D1四位不失效、不改revision或投放；显式保存第五位后投放与指标可用', async (t) => {
  const store = adStore(),
    env = adEnv(store),
    session = await adSessionFixture(store);
  t.after(() => store.close());
  const cookie = await session.token(),
    old = legacySettings();
  await store.db
    .prepare('UPDATE ad_config SET campaigns = ?, settings = ? WHERE id = 1')
    .bind(JSON.stringify([exampleAd]), JSON.stringify(old))
    .run();
  const before = structuredClone(store.value());
  const request = (path: string, body?: unknown) =>
    adWorker.fetch(
      new Request(env.ADMIN_ORIGIN + path, {
        method: body === undefined ? 'GET' : 'PUT',
        headers: { Origin: env.ADMIN_ORIGIN, Cookie: cookie, 'Content-Type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body),
      }),
      env,
    );
  const response = await request('/ads/admin/config');
  assert.equal(response.status, 200);
  const current = (await response.json()) as any;
  assert.deepEqual(current.settings, readAdPlatformSettings(old));
  assert.deepEqual(current.campaigns, [exampleAd]);
  for (const placement of HOUSE_AD_PLACEMENTS) {
    const config = await request('/api/reward-content/config?placement=' + placement);
    assert.equal(config.status, 200);
    assert.deepEqual(await config.json(), { settings: current.settings });
    const delivery = await request('/api/reward-content/creative?placement=' + placement);
    assert.equal(delivery.status, 200);
    const body = (await delivery.json()) as any;
    assert.equal(body.ad?.id ?? null, placement === 'strong-ai' ? null : exampleAd.id);
  }
  assert.equal((await request('/ads/admin/stats')).status, 200);
  const preload = (await (
    await request('/api/reward-content/preload?device=desktop')
  ).json()) as any;
  assert.equal(preload.ads['strong-ai'], null);
  assert.deepEqual({ ...store.value() }, before, '只读补值不改D1');
  assert.equal((await request('/ads/admin/config', { ...current, settings: old })).status, 400);
  assert.deepEqual({ ...store.value() }, before);
  current.settings.adsense.placements['strong-ai'] = 'managed-strong-ai';
  current.campaigns[0].placements.push('strong-ai');
  const saved = await request('/ads/admin/config', current);
  assert.equal(saved.status, 200);
  assert.equal(((await saved.json()) as any).revision, 1);
  assert.equal(
    JSON.parse(store.value()!.settings as string).adsense.placements['strong-ai'],
    'managed-strong-ai',
  );
  const delivered = (await (
    await request('/api/reward-content/creative?placement=strong-ai')
  ).json()) as any;
  assert.equal(delivered.ad.id, exampleAd.id);
  const receipt = await store.db
    .prepare('SELECT placement FROM ad_receipts WHERE id = ?')
    .bind(delivered.receipt)
    .first();
  assert.equal(receipt!.placement, 'strong-ai');
  const metric = await store.db
    .prepare("SELECT requests FROM ad_daily_metrics WHERE placement = 'strong-ai'")
    .first();
  assert.equal(metric!.requests, 1);
  assert.equal((await request('/api/reward-content/creative?placement=strong')).status, 400);
  assert.equal((await request('/api/reward-content/config?placement=strong')).status, 400);
});

test('客户端读取旧平台配置为第五位保留Google参数，自营无库存仍走原回退标记', async () => {
  for (const provider of ['house', 'adsense', 'placeholder'] as const) {
    const settings = { ...legacySettings(), provider },
      trace = new AdLoadTrace();
    const selected = await configuredAdProvider(
      'strong-ai',
      new AbortController().signal,
      async (url) => {
        assert.equal(new URL(String(url)).searchParams.get('placement'), 'strong-ai');
        return Response.json({ settings });
      },
      trace,
    );
    assert.equal(selected?.name ?? null, provider === 'placeholder' ? null : provider);
    if (selected) assert.equal(selected.placementName('strong-ai'), 'qinglan-strong-ai');
    assert.equal(trace.empty, provider === 'placeholder');
  }
  const trace = new AdLoadTrace();
  assert.equal(
    await requestHouseAd(
      'strong-ai',
      new AbortController().signal,
      async (url) => {
        assert.equal(new URL(String(url)).searchParams.get('placement'), 'strong-ai');
        return Response.json({ ad: null });
      },
      'desktop',
      trace,
    ),
    null,
  );
  assert.equal(trace.empty, true);
});

test('旧平台配置仍可预热第五广告位，Worker继续最多下发4张预热图片', async (t) => {
  const store = adStore(),
    env = adEnv(store);
  t.after(() => {
    store.close();
    clearPreparedAds();
  });
  await store.db
    .prepare('UPDATE ad_config SET campaigns = ? WHERE id = 1')
    .bind(
      JSON.stringify(
        HOUSE_AD_PLACEMENTS.map((placement) => ({
          ...exampleAd,
          id: placement,
          placements: [placement],
          imageUrl: 'https://example.test/' + placement + '.webp',
        })),
      ),
    )
    .run();
  const response = await adWorker.fetch(
    new Request(env.ADMIN_ORIGIN + '/api/reward-content/preload?device=desktop'),
    env,
  );
  assert.equal(response.status, 200);
  const body = (await response.json()) as any;
  assert.equal(Object.keys(body.ads).length, 5);
  assert.equal(body.ads['strong-ai'].id, 'strong-ai');
  assert.equal(body.images.length, 4);
  assert.equal((await store.db.prepare('SELECT count(*) AS n FROM ad_receipts').first())!.n, 0);
  const imageDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'Image');
  t.after(() => {
    if (imageDescriptor) Object.defineProperty(globalThis, 'Image', imageDescriptor);
    else delete (globalThis as any).Image;
  });
  Object.defineProperty(globalThis, 'Image', {
    configurable: true,
    value: class {
      naturalWidth = 100;
      onload?: () => void;
      set src(_value: string) {
        queueMicrotask(() => this.onload?.());
      }
    },
  });
  const calls: string[] = [];
  t.mock.method(globalThis, 'fetch', async (url) => {
    calls.push(new URL(String(url)).pathname);
    return Response.json(
      calls.length === 1
        ? { settings: legacySettings() }
        : { images: [exampleAd.imageUrl], ads: { 'strong-ai': exampleAd } },
    );
  });
  await warmAdPlatform(new AbortController().signal);
  assert.deepEqual(calls, ['/api/reward-content/config', '/api/reward-content/preload']);
  assert.equal(takePreparedAd('strong-ai', 'desktop')?.id, exampleAd.id);
});

test('第五广告位故障诊断可聚合，额外字段与未知位置仍拒绝', async (t) => {
  const store = adStore(),
    env = adEnv(store);
  t.after(() => store.close());
  const diagnostic = {
    version: 'v1.0.0',
    placement: 'strong-ai',
    device: 'desktop',
    browser: 'chromium',
    stage: 'sdk',
    code: 'unavailable',
    status: 0,
    elapsed: 3000,
  };
  assert.equal(validAdLoadDiagnostic(diagnostic), true);
  assert.equal(validAdLoadDiagnostic({ ...diagnostic, placement: 'strong' }), false);
  assert.equal(validAdLoadDiagnostic({ ...diagnostic, extra: true }), false);
  const response = await adWorker.fetch(
    new Request(env.ADMIN_ORIGIN + '/api/client-status', {
      method: 'POST',
      headers: { Origin: env.ADMIN_ORIGIN, 'Content-Type': 'application/json' },
      body: JSON.stringify(diagnostic),
    }),
    env,
  );
  assert.equal(response.status, 204);
  const row = await store.db.prepare('SELECT placement, count FROM ad_load_diagnostics').first();
  assert.equal(row!.placement, 'strong-ai');
  assert.equal(row!.count, 1);
});
