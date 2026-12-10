import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { defaultAdPlatformSettings } from '../../src/ads/ad-platform-contract.ts';

const migration = readFileSync(
  new URL('../../workers/house-ads/migrations/0006_strong_ai_placement.sql', import.meta.url),
  'utf8',
);

test('部署只给既有有效投放补超强位置，原素材/权重/顺序不变；重复执行不覆盖人工取消', () => {
  const db = new DatabaseSync(':memory:');
  try {
    for (const file of ['0001_ad_config.sql', '0003_ad_platform.sql'])
      db.exec(
        readFileSync(
          new URL('../../workers/house-ads/migrations/' + file, import.meta.url),
          'utf8',
        ),
      );
    const ad = {
      id: 'live',
      name: '现有创意',
      enabled: true,
      imageUrl: 'https://example.test/desktop.webp',
      mobileImageUrl: 'https://example.test/mobile.webp',
      targetUrl: 'https://example.test/game',
      placements: ['revive', 'reward-root'],
      desktopWeight: 3,
      mobileWeight: 7,
    };
    const campaigns = [
      ad,
      { ...ad, id: 'disabled', enabled: false },
      { ...ad, id: 'zero', desktopWeight: 0, mobileWeight: 0 },
      { ...ad, id: 'mobile', desktopWeight: 0, mobileWeight: 2 },
      { ...ad, id: 'existing', placements: ['revive', 'strong-ai'] },
      {
        id: 'legacy',
        name: '旧单权重',
        enabled: true,
        weight: 2,
        imageUrl: ad.imageUrl,
        targetUrl: ad.targetUrl,
        placements: ['lifespan'],
      },
    ];
    db.prepare('UPDATE ad_config SET campaigns = ?, revision = 7 WHERE id = 1').run(
      JSON.stringify(campaigns),
    );
    const read = () => db.prepare('SELECT * FROM ad_config WHERE id = 1').get()!;
    const before = read();
    db.exec(migration);
    const after = read();
    assert.equal(after.revision, 8);
    const actual = JSON.parse(after.campaigns as string);
    assert.deepEqual(
      actual,
      campaigns.map((c, i) =>
        [0, 3, 5].includes(i) ? { ...c, placements: [...c.placements, 'strong-ai'] } : c,
      ),
    );
    const settings = JSON.parse(before.settings as string);
    settings.adsense.placements['strong-ai'] = 'qinglan-strong-ai';
    assert.deepEqual(JSON.parse(after.settings as string), settings);
    db.exec(migration);
    assert.deepEqual(read(), after, '重跑幂等且不增加revision');
    actual[0].placements = ['revive'];
    db.prepare('UPDATE ad_config SET campaigns = ?, revision = 9 WHERE id = 1').run(
      JSON.stringify(actual),
    );
    const edited = read();
    db.exec(migration);
    assert.deepEqual(read(), edited, '用户取消后不能被下一次部署重开');
  } finally {
    db.close();
  }
});

test('空投放升级后仍为空，已有五位自定义配置不被覆盖；Worker先升级再迁移', () => {
  const db = new DatabaseSync(':memory:');
  try {
    for (const file of ['0001_ad_config.sql', '0003_ad_platform.sql'])
      db.exec(
        readFileSync(
          new URL('../../workers/house-ads/migrations/' + file, import.meta.url),
          'utf8',
        ),
      );
    db.exec(migration);
    assert.equal(db.prepare('SELECT campaigns FROM ad_config').get()!.campaigns, '[]');
    const settings = defaultAdPlatformSettings();
    settings.adsense.placements['strong-ai'] = 'owner-slot';
    db.prepare('UPDATE ad_config SET settings = ?').run(JSON.stringify(settings));
    const before = db.prepare('SELECT * FROM ad_config').get();
    db.exec(migration);
    assert.deepEqual(db.prepare('SELECT * FROM ad_config').get(), before);
    const scripts = JSON.parse(
      readFileSync(new URL('../../package.json', import.meta.url), 'utf8'),
    ).scripts;
    assert.match(
      scripts['deploy:house-ads'],
      /wrangler deploy[^&]+&& wrangler d1 execute DB --remote[^&]+--command "\$\(cat workers\/house-ads\/migrations\/0006_strong_ai_placement\.sql\)"$/,
    );
    assert.doesNotMatch(scripts['deploy:house-ads'], /--file/);
  } finally {
    db.close();
  }
});
