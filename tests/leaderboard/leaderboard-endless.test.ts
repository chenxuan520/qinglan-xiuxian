import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import worker, { OWNER_COOKIE } from '../../workers/leaderboard/index.ts';
import { ENDLESS_BOARD_PATH as ENDLESS_PATH } from '../../src/leaderboard/leaderboard-contract.ts';
import { leaderboardStore } from '../helpers/leaderboard.ts';

const origin = 'https://xiuxian.011203.xyz';
const url = origin + ENDLESS_PATH;
const owner = 'a'.repeat(64);
const ownerHash = createHash('sha256').update(owner).digest('hex');
const cookie = `${OWNER_COOKIE}=${owner}`;
const now = '2026-12-03T00:00:00.000Z';

const record = (round = 3, seconds = 120, bosses = 6, start = 1) => ({
  version: 1,
  record: { round, seconds, bosses, start },
});
function request(
  body: unknown,
  options: { cookie?: string | null; headers?: Record<string, string> } = {},
) {
  return new Request(url, {
    method: 'POST',
    headers: {
      Origin: origin,
      'Content-Type': 'application/json',
      'CF-Connecting-IP': '192.0.2.20',
      ...(options.cookie === null ? {} : { Cookie: options.cookie ?? cookie }),
      ...options.headers,
    },
    body: JSON.stringify(body),
  });
}
function seedLeaderboard(
  store: ReturnType<typeof leaderboardStore>,
  name = '青岚客',
  hash = ownerHash,
  score = 100,
) {
  store.sqlite
    .prepare('INSERT INTO leaderboard VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .run(
      name.toLowerCase(),
      name,
      hash,
      score,
      '中品',
      '初窥门径',
      'normal',
      'immortal',
      'b'.repeat(64),
      now,
      now,
    );
}
function seedEndless(
  store: ReturnType<typeof leaderboardStore>,
  name: string,
  hash: string,
  round: number,
  seconds: number,
  bosses = 4,
  start = 1,
) {
  store.sqlite
    .prepare('INSERT INTO endless_board VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .run(hash, name.toLowerCase(), round, seconds, bosses, start, now, now);
}

test('无Cookie下发匿名身份；有Cookie但未留名万魂幡返回unnamed', async () => {
  const store = leaderboardStore();
  try {
    const anonymous = await worker.fetch(request(record(), { cookie: null }), store.env);
    assert.equal(anonymous.status, 428);
    assert.match(
      anonymous.headers.get('set-cookie') ?? '',
      /^__Host-qinglan-rank-owner=[a-f0-9]{64};/,
    );
    const unnamed = await worker.fetch(request(record()), store.env);
    assert.equal(unnamed.status, 409);
    const body = await unnamed.json();
    assert.equal(body.error, 'unnamed');
    assert.equal(body.message, '留名万魂幡后，劫海成绩将自动上榜。');
    assert.equal(store.endlessRows().length, 0);
  } finally {
    store.close();
  }
});

test('首次提交saved，更差成绩unchanged且不改数据，同轮更久则saved', async () => {
  const store = leaderboardStore();
  seedLeaderboard(store);
  try {
    const first = await worker.fetch(request(record(3, 120, 6)), store.env);
    assert.equal(first.status, 200);
    const saved = await first.json();
    assert.equal(saved.version, 1);
    assert.equal(saved.status, 'saved');
    assert.equal(saved.ahead, 0);
    assert.deepEqual(saved.entry, {
      name: '青岚客',
      round: 3,
      seconds: 120,
      bosses: 6,
      start: 1,
      updatedAt: saved.entry.updatedAt,
    });
    const rows = store.endlessRows() as Array<Record<string, unknown>>;
    assert.equal(rows.length, 1);
    assert.equal(rows[0].name_key, '青岚客');
    const snapshot = structuredClone({ ...store.endlessRows()[0] });

    const worse = await worker.fetch(request(record(2, 900, 7)), store.env);
    assert.equal(worse.status, 200);
    assert.equal((await worse.json()).status, 'unchanged');
    assert.deepEqual({ ...store.endlessRows()[0] }, snapshot);

    const slower = await worker.fetch(request(record(3, 150, 6)), store.env);
    assert.equal(slower.status, 200);
    assert.equal((await slower.json()).status, 'saved');
    assert.equal((store.endlessRows()[0] as { seconds: number }).seconds, 150);

    const exhausted = await worker.fetch(request(record(3, 150, 7, 2)), store.env);
    assert.equal(exhausted.status, 200);
    assert.equal((await exhausted.json()).status, 'unchanged');
    assert.equal((store.endlessRows()[0] as { seconds: number }).seconds, 150);
  } finally {
    store.close();
  }
});

test('名次按可见榜单轮次与时间计算，提交返回ahead', async () => {
  const store = leaderboardStore();
  seedLeaderboard(store);
  try {
    for (const [name, hash, round, seconds] of [
      ['甲', 'c'.repeat(64), 5, 100],
      ['乙', 'd'.repeat(64), 5, 200],
      ['丙', 'e'.repeat(64), 6, 50],
    ] as const) {
      seedLeaderboard(store, name, hash);
      seedEndless(store, name, hash, round, seconds);
    }
    const low = await (await worker.fetch(request(record(4, 300)), store.env)).json();
    assert.equal(low.status, 'saved');
    assert.equal(low.ahead, 3);
    const middle = await (await worker.fetch(request(record(5, 150)), store.env)).json();
    assert.equal(middle.status, 'saved');
    assert.equal(middle.ahead, 2);
    const top = await (await worker.fetch(request(record(5, 300)), store.env)).json();
    assert.equal(top.status, 'saved');
    assert.equal(top.ahead, 1);
  } finally {
    store.close();
  }
});

test('结构、范围、来源与限流校验不写库', async () => {
  const store = leaderboardStore();
  seedLeaderboard(store);
  try {
    const invalid: unknown[] = [
      { ...record(), extra: 1 },
      { version: 1, record: { ...record().record, extra: 1 } },
      { version: 1, record: { round: 3, seconds: 120, bosses: 6 } },
      record(3, 120, 6, 4),
      record(3, 120, 30),
      record(3, 10, 6, 2),
      record(3, 120.5, 6),
      record(3, 120, 6.5),
      record(0, 120, 0),
      { version: 2, record: record().record },
    ];
    for (const body of invalid) {
      const response = await worker.fetch(request(body), store.env);
      assert.equal(response.status, 400, JSON.stringify(body));
    }
    assert.equal(
      (
        await worker.fetch(
          request(record(), { headers: { Origin: 'https://evil.example' } }),
          store.env,
        )
      ).status,
      400,
    );
    assert.equal(
      (
        await worker.fetch(
          request(record(), { headers: { 'Content-Type': 'text/plain' } }),
          store.env,
        )
      ).status,
      400,
    );
    assert.equal(store.endlessRows().length, 0);
    store.limiter.allowed = false;
    assert.equal((await worker.fetch(request(record()), store.env)).status, 429);
  } finally {
    store.close();
  }
});

test('名字或身份被屏蔽时拒绝提交，公开榜单隐藏屏蔽与万魂幡已删除者', async () => {
  const store = leaderboardStore();
  seedLeaderboard(store);
  seedLeaderboard(store, '被屏蔽者', 'f'.repeat(64));
  seedEndless(store, '被屏蔽者', 'f'.repeat(64), 2, 50);
  try {
    store.sqlite
      .prepare('INSERT INTO leaderboard_blocks VALUES (?, ?, ?, ?)')
      .run('被屏蔽者', '被屏蔽者', 'f'.repeat(64), now);
    const board = await (await worker.fetch(new Request(url), store.env)).json();
    assert.equal(board.entries.length, 0);

    store.sqlite
      .prepare('INSERT INTO leaderboard_blocks VALUES (?, ?, ?, ?)')
      .run('其他名字', '其他名字', ownerHash, now);
    const blocked = await worker.fetch(request(record()), store.env);
    assert.equal(blocked.status, 403);
    assert.equal((await blocked.json()).error, 'blocked');

    store.sqlite.prepare('DELETE FROM leaderboard_blocks WHERE owner_hash=?').run(ownerHash);
    const saved = await worker.fetch(request(record()), store.env);
    assert.equal(saved.status, 200);
    store.sqlite
      .prepare('DELETE FROM leaderboard WHERE owner_hash=? AND name_key=?')
      .run(ownerHash, '青岚客');
    const afterDelete = await (await worker.fetch(new Request(url), store.env)).json();
    assert.equal(afterDelete.entries.length, 0);
  } finally {
    store.close();
  }
});

test('GET按轮次、时间、更新时间排序，最多100条，self附带本人且不缓存', async () => {
  const store = leaderboardStore();
  try {
    for (let i = 1; i <= 105; i++) {
      const name = `修士${i}`;
      const hash = i.toString(16).padStart(64, '0');
      seedLeaderboard(store, name, hash, i);
      seedEndless(store, name, hash, i, i);
    }
    seedLeaderboard(store, '本人', ownerHash, 0);
    seedEndless(store, '本人', ownerHash, 2, 2);
    const board = await (await worker.fetch(new Request(url), store.env)).json();
    assert.equal(board.version, 1);
    assert.equal(board.limit, 100);
    assert.equal(board.entries.length, 100);
    assert.equal(board.entries[0].round, 105);
    assert.equal(board.entries.at(-1).round, 6);
    assert.equal(Object.hasOwn(board, 'self'), false);

    const personal = await worker.fetch(
      new Request(url + '?self=1', { headers: { Cookie: cookie } }),
      store.env,
    );
    assert.equal(personal.status, 200);
    assert.equal(personal.headers.get('Cache-Control'), 'no-store');
    assert.equal(personal.headers.get('Vary'), 'Cookie');
    const own = await personal.json();
    assert.equal(own.self.name, '本人');
    assert.equal(own.self.round, 2);
    assert.equal((await worker.fetch(new Request(url + '?other=1'), store.env)).status, 404);
  } finally {
    store.close();
  }
});

test('公开GET写入30秒缓存，提交与管理端操作清除劫海缓存键', async () => {
  const store = leaderboardStore();
  seedLeaderboard(store);
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'caches');
  const cached = new Map<string, Response>();
  const deleted: string[] = [];
  const ctx = {
    waitUntil(promise: Promise<unknown>) {
      void promise;
    },
  };
  try {
    Object.defineProperty(globalThis, 'caches', {
      configurable: true,
      value: {
        default: {
          async match(request: Request) {
            return cached.get(request.url)?.clone();
          },
          async put(request: Request, response: Response) {
            cached.set(request.url, response);
          },
          async delete(request: Request) {
            deleted.push(request.url);
            cached.delete(request.url);
          },
        },
      },
    });
    const first = await worker.fetch(new Request(url), store.env, ctx);
    assert.equal(first.headers.get('Cache-Control'), 'public, max-age=30, s-maxage=30');
    assert.equal(cached.has(origin + ENDLESS_PATH), true);
    const saved = await worker.fetch(request(record()), store.env);
    assert.equal(saved.status, 200);
    assert.ok(deleted.includes(origin + ENDLESS_PATH));

    const authenticated = {
      ...store.env,
      ADMIN_AUTH: {
        async fetch() {
          return Response.json({ ok: true });
        },
      },
    };
    const row = store.sqlite
      .prepare('SELECT updated_at, score FROM leaderboard WHERE owner_hash=?')
      .get(ownerHash) as { updated_at: string; score: number };
    const beforeAdmin = deleted.length;
    const admin = await worker.fetch(
      new Request(origin + '/leaderboard/admin/moderate', {
        method: 'POST',
        headers: { Origin: origin, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: '青岚客',
          action: 'remove',
          expectedUpdatedAt: row.updated_at,
          expectedScore: row.score,
        }),
      }),
      authenticated,
    );
    assert.equal(admin.status, 200);
    assert.ok(deleted.slice(beforeAdmin).includes(origin + ENDLESS_PATH));
    assert.ok(deleted.slice(beforeAdmin).includes(origin + '/api/leaderboard'));
  } finally {
    if (previous) Object.defineProperty(globalThis, 'caches', previous);
    else Reflect.deleteProperty(globalThis, 'caches');
    store.close();
  }
});

test('镜像站劫海榜预检与无 Cookie 令牌提交复用同匿名身份且不污染公共缓存', async () => {
  const mirror = 'https://xiuxian.androidftp.top';
  const store = leaderboardStore();
  const env = { ...store.env, ALLOWED_ORIGINS: `${origin},${mirror}` };
  seedLeaderboard(store, '镜客', ownerHash, 2500);
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'caches');
  const cached = new Map<string, Response>();
  const ctx = {
    waitUntil(p: Promise<unknown>) {
      void p;
    },
  };
  try {
    Object.defineProperty(globalThis, 'caches', {
      configurable: true,
      value: {
        default: {
          async match(req: Request) {
            return cached.get(req.url)?.clone();
          },
          async put(req: Request, res: Response) {
            cached.set(req.url, res);
          },
          async delete(req: Request) {
            cached.delete(req.url);
          },
        },
      },
    });
    const opt = await worker.fetch(
      new Request(url, { method: 'OPTIONS', headers: { Origin: mirror } }),
      env,
    );
    assert.equal(opt.status, 204);
    assert.equal(opt.headers.get('Access-Control-Allow-Origin'), mirror);

    const noToken = await worker.fetch(
      request(record(), { cookie: null, headers: { Origin: mirror } }),
      env,
    );
    assert.equal(noToken.status, 428);
    assert.equal(noToken.headers.get('set-cookie'), null);
    assert.match((await noToken.json()).ownerToken, /^[a-f0-9]{64}$/);

    const saved = await worker.fetch(
      request(record(4, 150, 8, 1), {
        cookie: null,
        headers: { Origin: mirror, 'X-Qinglan-Rank-Owner': owner },
      }),
      env,
    );
    assert.equal(saved.status, 200);
    assert.equal(saved.headers.get('Access-Control-Allow-Origin'), mirror);
    assert.equal(store.endlessRows().length, 1);

    const mirrorGet = await worker.fetch(
      new Request(url, { headers: { Origin: mirror } }),
      env,
      ctx,
    );
    assert.equal(mirrorGet.status, 200);
    assert.equal(mirrorGet.headers.get('Access-Control-Allow-Origin'), mirror);
    assert.equal(cached.get(url)?.headers.get('Access-Control-Allow-Origin'), null);

    const selfPreflight = await worker.fetch(
      new Request(url + '?self=1', { method: 'OPTIONS', headers: { Origin: mirror } }),
      env,
    );
    assert.equal(selfPreflight.status, 204);
    assert.equal(selfPreflight.headers.get('Access-Control-Allow-Origin'), mirror);
    assert.match(
      selfPreflight.headers.get('Access-Control-Allow-Headers') ?? '',
      /X-Qinglan-Rank-Owner/i,
    );

    const badPreflightQuery = await worker.fetch(
      new Request(url + '?foo=1', { method: 'OPTIONS', headers: { Origin: mirror } }),
      env,
    );
    assert.equal(badPreflightQuery.status, 404);

    const selfGet = await worker.fetch(
      new Request(url + '?self=1', {
        headers: { Origin: mirror, 'X-Qinglan-Rank-Owner': owner },
      }),
      env,
    );
    assert.equal(selfGet.status, 200);
    assert.equal((await selfGet.json()).self?.name, '镜客');
  } finally {
    if (previous) Object.defineProperty(globalThis, 'caches', previous);
    else Reflect.deleteProperty(globalThis, 'caches');
    store.close();
  }
});
