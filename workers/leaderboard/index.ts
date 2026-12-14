import {
  createFactsSeal,
  FACTS_VERSION,
  validFactsSeal,
  verifyFactsSeal,
} from '../../src/leaderboard/leaderboard-integrity.ts';
import {
  ENDLESS_BOARD_LIMIT,
  ENDLESS_BOARD_PATH,
  LEADERBOARD_LIMIT,
  LEADERBOARD_MAX_BYTES,
  LEADERBOARD_VERSION,
  normalizeLeaderboardName,
  type LeaderboardEntry,
} from '../../src/leaderboard/leaderboard-contract.ts';
import { parseLeaderboardFacts, scoreLeaderboardFacts } from './score.ts';
import { leaderboardAdminApi } from './admin-api.ts';
import { leaderboardPage } from './page.ts';

export type LeaderboardWorkerEnv = Pick<LeaderboardEnv, 'DB' | 'SUBMIT_LIMITER'> &
  Partial<Pick<LeaderboardEnv, 'ADMIN_AUTH' | 'LEGACY_SEAL_UNTIL'>> & {
    ALLOWED_ORIGINS?: string;
  };
const ORIGIN = 'https://xiuxian.011203.xyz';
const PATH = '/api/leaderboard';
const ENDLESS_PATH = ENDLESS_BOARD_PATH;
const ENDLESS_LIMIT = ENDLESS_BOARD_LIMIT;
export const OWNER_COOKIE = '__Host-qinglan-rank-owner';
export const OWNER_HEADER = 'X-Qinglan-Rank-Owner';
const OWNER_PATTERN = /^[a-f0-9]{64}$/;
const PUBLIC_COLUMNS = 'display_name, score, grade, title, life_mode, ending, updated_at';
interface RankingRow {
  display_name: string;
  score: number;
  grade: string;
  title: string;
  life_mode: LeaderboardEntry['lifeMode'];
  ending: LeaderboardEntry['ending'];
  updated_at: string;
  owner_hash?: string;
  ahead?: number;
}
const entry = (row: RankingRow): LeaderboardEntry => ({
  name: row.display_name,
  score: row.score,
  grade: row.grade,
  title: row.title,
  lifeMode: row.life_mode,
  ending: row.ending,
  updatedAt: row.updated_at,
});
function json(body: unknown, status = 200, headers: Record<string, string> = {}) {
  return Response.json(body, {
    status,
    headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...headers },
  });
}
function error(code: string, message: string, status: number, headers?: Record<string, string>) {
  return json({ error: code, message }, status, headers);
}
async function digest(value: string) {
  return Array.from(
    new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))),
    (n) => n.toString(16).padStart(2, '0'),
  ).join('');
}
function ownerCookie(request: Request) {
  const values = (request.headers.get('Cookie') ?? '')
    .split(';')
    .map((part) => part.trim())
    .filter((part) => part.startsWith(OWNER_COOKIE + '='))
    .map((part) => part.slice(OWNER_COOKIE.length + 1));
  return values.length === 1 && OWNER_PATTERN.test(values[0]) ? values[0] : null;
}
function ownerHeader(request: Request) {
  const value = request.headers.get(OWNER_HEADER)?.trim() ?? '';
  return OWNER_PATTERN.test(value) ? value : null;
}
function requestOwner(request: Request, crossOrigin: boolean) {
  return crossOrigin ? ownerHeader(request) : ownerCookie(request);
}
function newOwnerToken() {
  return Array.from(crypto.getRandomValues(new Uint8Array(32)), (n) =>
    n.toString(16).padStart(2, '0'),
  ).join('');
}
function newOwnerCookie() {
  return `${OWNER_COOKIE}=${newOwnerToken()}; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=31536000`;
}
function allowedCrossOrigin(origin: string | null, env: LeaderboardWorkerEnv): string | null {
  if (!origin || origin === ORIGIN) return null;
  try {
    const url = new URL(origin);
    if (url.origin !== origin || url.protocol !== 'https:') return null;
  } catch {
    return null;
  }
  const allowed = (env.ALLOWED_ORIGINS ?? ORIGIN)
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
  return allowed.includes(origin) ? origin : null;
}
function corsHeaders(origin: string | null, env: LeaderboardWorkerEnv): Record<string, string> {
  const allowed = allowedCrossOrigin(origin, env);
  if (!allowed) return {};
  return {
    'Access-Control-Allow-Origin': allowed,
    Vary: 'Origin',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': `Content-Type, ${OWNER_HEADER}`,
    'Access-Control-Max-Age': '86400',
  };
}
function withCors(response: Response, cors: Record<string, string>): Response {
  const entries = Object.entries(cors);
  if (!entries.length) return response;
  const headers = new Headers(response.headers);
  const vary = new Set(
    (headers.get('Vary') ?? '')
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean),
  );
  for (const [key, value] of entries) {
    if (key.toLowerCase() === 'vary') {
      for (const item of value.split(',')) {
        const token = item.trim();
        if (token) vary.add(token);
      }
    } else {
      headers.set(key, value);
    }
  }
  if (vary.size) headers.set('Vary', [...vary].join(', '));
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}
function validSubmitOrigin(request: Request, env: LeaderboardWorkerEnv) {
  const origin = request.headers.get('Origin');
  const crossOrigin = Boolean(allowedCrossOrigin(origin, env));
  const ok =
    (origin === ORIGIN || crossOrigin) &&
    /^application\/json(?:\s*;|$)/i.test(request.headers.get('Content-Type') ?? '');
  return { ok, crossOrigin };
}
function identityRequiredResponse(crossOrigin: boolean) {
  if (crossOrigin) {
    return json(
      {
        error: 'identity-required',
        message: '正在准备匿名署名，请重试。',
        ownerToken: newOwnerToken(),
      },
      428,
    );
  }
  return error('identity-required', '正在准备匿名署名，请重试。', 428, {
    'Set-Cookie': newOwnerCookie(),
  });
}
async function boundedJson(request: Request): Promise<unknown> {
  const length = request.headers.get('Content-Length');
  if (length !== null && (!/^\d+$/.test(length) || Number(length) > LEADERBOARD_MAX_BYTES))
    throw Error('body-limit');
  if (!request.body) throw Error('empty-body');
  const reader = request.body.getReader(),
    decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: false });
  let bytes = 0,
    body = '';
  try {
    while (true) {
      const chunk = await reader.read();
      if (chunk.done) break;
      bytes += chunk.value.byteLength;
      if (bytes > LEADERBOARD_MAX_BYTES) {
        await reader.cancel();
        throw Error('body-limit');
      }
      body += decoder.decode(chunk.value, { stream: true });
    }
    body += decoder.decode();
    return JSON.parse(body);
  } catch (error) {
    await reader.cancel().catch(() => {});
    throw error;
  } finally {
    reader.releaseLock();
  }
}

interface EndlessEntry {
  name: string;
  round: number;
  seconds: number;
  bosses: number;
  start: number;
  updatedAt: string;
}
interface EndlessRow extends EndlessEntry {
  name_key?: string;
  owner_hash?: string;
}
interface EndlessRecord {
  round: number;
  seconds: number;
  bosses: number;
  start: number;
}
const ENDLESS_COLUMNS =
  'l.display_name AS name, e.round, e.seconds, e.bosses, e.start, e.updated_at AS updatedAt';
const endlessEntry = (row: EndlessRow): EndlessEntry => ({
  name: row.name,
  round: row.round,
  seconds: row.seconds,
  bosses: row.bosses,
  start: row.start,
  updatedAt: row.updatedAt,
});
function endlessRecord(value: unknown): EndlessRecord | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const fields = value as Record<string, unknown>;
  if (Object.keys(fields).length !== 2 || fields.version !== 1) return null;
  const raw = fields.record;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const item = raw as Record<string, unknown>;
  if (Object.keys(item).length !== 4) return null;
  const number = (v: unknown) => (typeof v === 'number' && Number.isSafeInteger(v) ? v : null);
  const round = number(item.round),
    seconds = number(item.seconds),
    bosses = number(item.bosses),
    start = number(item.start);
  if (round === null || seconds === null || bosses === null || start === null) return null;
  if (round < 1 || round > 1000 || start < 1 || start > round) return null;
  if (seconds < 0 || seconds > 360000) return null;
  if (bosses < 0 || bosses > (round - start + 1) * 7) return null;
  if (seconds < (round - start) * 20) return null;
  return { round, seconds, bosses, start };
}

async function endlessBoard(
  request: Request,
  env: LeaderboardWorkerEnv,
  ctx: Pick<ExecutionContext, 'waitUntil'> | undefined,
  personal: boolean,
  crossOrigin: boolean,
) {
  const cache = !personal && ctx && typeof caches !== 'undefined' ? caches.default : null;
  const cacheKey = new Request(ORIGIN + ENDLESS_PATH);
  if (cache) {
    try {
      const cached = await cache.match(cacheKey);
      if (cached) return cached;
    } catch {
      /* A cache outage must not make the public board unavailable. */
    }
  }
  const result = await env.DB.prepare(
    `SELECT ${ENDLESS_COLUMNS}
    FROM endless_board e JOIN leaderboard l ON l.name_key=e.name_key
    WHERE NOT EXISTS (SELECT 1 FROM leaderboard_blocks b WHERE b.name_key=e.name_key OR b.owner_hash=e.owner_hash)
    ORDER BY e.round DESC, e.seconds DESC, e.updated_at ASC LIMIT ?`,
  )
    .bind(ENDLESS_LIMIT)
    .all<EndlessRow>();
  if (!result.success) throw Error('database-result');
  const entries = result.results.map(endlessEntry);
  let self: EndlessEntry | null = null;
  const owner = personal ? requestOwner(request, crossOrigin) : null;
  if (owner) {
    const own = await env.DB.prepare(
      `SELECT ${ENDLESS_COLUMNS}
      FROM endless_board e JOIN leaderboard l ON l.name_key=e.name_key
      WHERE e.owner_hash=?
        AND NOT EXISTS (SELECT 1 FROM leaderboard_blocks b WHERE b.name_key=e.name_key OR b.owner_hash=e.owner_hash)
      LIMIT 1`,
    )
      .bind(await digest(owner))
      .all<EndlessRow>();
    if (!own.success) throw Error('database-result');
    if (own.results[0]) self = endlessEntry(own.results[0]);
  }
  const response = json(
    { version: 1, limit: ENDLESS_LIMIT, entries, ...(personal ? { self } : {}) },
    200,
    personal
      ? { 'Cache-Control': 'no-store', Vary: crossOrigin ? OWNER_HEADER : 'Cookie' }
      : { 'Cache-Control': 'public, max-age=30, s-maxage=30' },
  );
  if (cache && ctx) ctx.waitUntil(cache.put(cacheKey, response.clone()).catch(() => {}));
  return response;
}

async function submitEndless(request: Request, env: LeaderboardWorkerEnv) {
  const { ok, crossOrigin } = validSubmitOrigin(request, env);
  if (!ok) return error('invalid-input', '请从官网提交排名。', 400);
  // Cloudflare overwrites this header at its edge. Raw addresses are never stored or logged.
  const ip = request.headers.get('CF-Connecting-IP');
  if (!ip || !env.SUBMIT_LIMITER) return error('unavailable', '排名暂时不可用，请稍后再试。', 503);
  try {
    if (!(await env.SUBMIT_LIMITER.limit({ key: await digest(ip) })).success) {
      return error('rate-limited', '提交较频繁，请稍后再试。', 429, { 'Retry-After': '60' });
    }
  } catch {
    console.warn(JSON.stringify({ event: 'leaderboard-unavailable', stage: 'endless' }));
    return error('unavailable', '排名暂时不可用，请稍后再试。', 503);
  }
  let body: unknown;
  try {
    body = await boundedJson(request);
  } catch {
    return error('invalid-input', '排名资料格式不正确。', 400);
  }
  const record = endlessRecord(body);
  if (!record) return error('invalid-input', '排名资料格式不正确。', 400);
  const owner = requestOwner(request, crossOrigin);
  // Establish the browser capability before claiming a name. A lost first response cannot lock it.
  if (!owner) return identityRequiredResponse(crossOrigin);
  const ownerHash = await digest(owner);
  // 署名只复用该浏览器在万魂幡已有且分数最高的一行；没有留名就不上榜。
  const owned = await env.DB.prepare(
    `SELECT name_key FROM leaderboard WHERE owner_hash=?
    ORDER BY score DESC, updated_at ASC, name_key ASC LIMIT 1`,
  )
    .bind(ownerHash)
    .all<{ name_key: string }>();
  if (!owned.success) throw Error('database-result');
  const identity = owned.results[0];
  if (!identity) return error('unnamed', '留名万魂幡后，劫海成绩将自动上榜。', 409);
  const blocked = await env.DB.prepare(
    'SELECT 1 FROM leaderboard_blocks WHERE name_key=? OR owner_hash=? LIMIT 1',
  )
    .bind(identity.name_key, ownerHash)
    .all();
  if (!blocked.success) throw Error('database-result');
  if (blocked.results.length) return error('blocked', '暂时无法使用此署名提交排名。', 403);
  const now = new Date().toISOString();
  const saved = await env.DB.prepare(
    `INSERT INTO endless_board (owner_hash, name_key, round, seconds, bosses, start, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(owner_hash) DO UPDATE SET name_key=excluded.name_key, round=excluded.round,
      seconds=excluded.seconds, bosses=excluded.bosses, start=excluded.start, updated_at=excluded.updated_at
    WHERE excluded.round > endless_board.round
       OR (excluded.round = endless_board.round AND excluded.seconds > endless_board.seconds)
    RETURNING round`,
  )
    .bind(
      ownerHash,
      identity.name_key,
      record.round,
      record.seconds,
      record.bosses,
      record.start,
      now,
      now,
    )
    .all();
  if (!saved.success) throw Error('database-result');
  const current = await env.DB.prepare(
    `SELECT ${ENDLESS_COLUMNS}
    FROM endless_board e JOIN leaderboard l ON l.name_key=e.name_key WHERE e.owner_hash=? LIMIT 1`,
  )
    .bind(ownerHash)
    .all<EndlessRow>();
  if (!current.success || !current.results[0]) throw Error('database-result');
  const row = current.results[0];
  const ahead = await env.DB.prepare(
    `SELECT COUNT(*) AS ahead FROM endless_board e JOIN leaderboard l ON l.name_key=e.name_key
    WHERE (e.round > ? OR (e.round = ? AND e.seconds > ?)
      OR (e.round = ? AND e.seconds = ? AND e.updated_at < ?))
      AND NOT EXISTS (SELECT 1 FROM leaderboard_blocks b WHERE b.name_key=e.name_key OR b.owner_hash=e.owner_hash)`,
  )
    .bind(row.round, row.round, row.seconds, row.round, row.seconds, row.updatedAt)
    .all<{ ahead: number }>();
  if (!ahead.success) throw Error('database-result');
  if (typeof caches !== 'undefined')
    await caches.default.delete(new Request(ORIGIN + ENDLESS_PATH)).catch(() => {});
  return json({
    version: 1,
    status: saved.results.length ? 'saved' : 'unchanged',
    entry: endlessEntry(row),
    ahead: Number(ahead.results[0]?.ahead ?? 0),
  });
}

async function submit(request: Request, env: LeaderboardWorkerEnv) {
  const { ok, crossOrigin } = validSubmitOrigin(request, env);
  if (!ok) return error('invalid-input', '请从官网提交排名。', 400);
  // Cloudflare overwrites this header at its edge. Raw addresses are never stored or logged.
  const ip = request.headers.get('CF-Connecting-IP');
  if (!ip || !env.SUBMIT_LIMITER) return error('unavailable', '排名暂时不可用，请稍后再试。', 503);
  try {
    if (!(await env.SUBMIT_LIMITER.limit({ key: await digest(ip) })).success) {
      return error('rate-limited', '提交较频繁，请稍后再试。', 429, { 'Retry-After': '60' });
    }
  } catch {
    console.warn(JSON.stringify({ event: 'leaderboard-unavailable', stage: 'rate-limit' }));
    return error('unavailable', '排名暂时不可用，请稍后再试。', 503);
  }
  let body: unknown;
  try {
    body = await boundedJson(request);
  } catch {
    return error('invalid-input', '排名资料格式不正确。', 400);
  }
  if (!body || typeof body !== 'object' || Array.isArray(body))
    return error('invalid-input', '排名资料格式不正确。', 400);
  const fields = body as Record<string, unknown>;
  const name = normalizeLeaderboardName(fields.name);
  const hasSeal = Object.hasOwn(fields, 'seal');
  const transitionEnd = Date.parse(env.LEGACY_SEAL_UNTIL ?? '');
  const remaining = transitionEnd - Date.now();
  // 默认严格；固定部署窗口仅接受上一版合法摘要，到期自动收紧。
  const inTransition = remaining > 0 && remaining <= 3600000;
  const previous =
    inTransition && validFactsSeal(fields.seal) && fields.seal.v === FACTS_VERSION - 1;
  // 先限制事实的固定结构，避免对恶意深层JSON递归规范化。校验过程不读写数据库。
  const facts = parseLeaderboardFacts(fields.facts);
  if (!facts) return error('invalid-input', '排名资料格式不正确。', 400);
  const sealValid =
    hasSeal &&
    (previous
      ? createFactsSeal(fields.facts, FACTS_VERSION - 1).h === (fields.seal as { h: string }).h
      : verifyFactsSeal(fields.facts, fields.seal));
  if (
    Object.keys(fields).length !== 4 ||
    fields.version !== LEADERBOARD_VERSION ||
    !name ||
    !sealValid
  )
    return error('invalid-input', '排名资料格式不正确。', 400);
  const score = scoreLeaderboardFacts(facts);
  if (
    !Number.isSafeInteger(score.total) ||
    score.total < 0 ||
    !Number.isFinite(score.permanentPower)
  ) {
    return error('invalid-input', '排名资料超出有效范围。', 400);
  }
  const owner = requestOwner(request, crossOrigin);
  // Establish the browser capability before claiming a name. A lost first response cannot lock it.
  if (!owner) return identityRequiredResponse(crossOrigin);
  const ownerHash = await digest(owner),
    submissionHash = createFactsSeal(facts).h;
  const now = new Date().toISOString();
  const results = await env.DB.batch<RankingRow>([
    env.DB.prepare(
      `WITH owned AS (
        SELECT name_key, display_name FROM leaderboard WHERE owner_hash=?
        ORDER BY score DESC, updated_at ASC, name_key ASC LIMIT 1
      ), identity AS (
        SELECT COALESCE((SELECT name_key FROM owned), ?) AS name_key,
          COALESCE((SELECT display_name FROM owned), ?) AS display_name
      )
      INSERT INTO leaderboard
      (name_key, display_name, owner_hash, score, grade, title, life_mode, ending, submission_hash, created_at, updated_at)
      SELECT identity.name_key, identity.display_name, ?, ?, ?, ?, ?, ?, ?, ?, ?
      FROM identity WHERE (SELECT COUNT(*) FROM
        (SELECT 1 FROM leaderboard WHERE score>=? AND name_key<>identity.name_key LIMIT 100))<100
      AND NOT EXISTS (SELECT 1 FROM leaderboard_blocks WHERE name_key=identity.name_key OR owner_hash=?)
      ON CONFLICT(name_key) DO UPDATE SET display_name=excluded.display_name, score=excluded.score,
        grade=excluded.grade, title=excluded.title, life_mode=excluded.life_mode, ending=excluded.ending,
        submission_hash=excluded.submission_hash, updated_at=excluded.updated_at
      WHERE leaderboard.owner_hash=excluded.owner_hash AND excluded.score>leaderboard.score
      RETURNING ${PUBLIC_COLUMNS}`,
    ).bind(
      ownerHash,
      name.key,
      name.name,
      ownerHash,
      score.total,
      score.grade,
      score.tier,
      facts.lifeMode,
      facts.ending,
      submissionHash,
      now,
      now,
      score.total,
      ownerHash,
    ),
    env.DB.prepare(
      `SELECT ${PUBLIC_COLUMNS}, owner_hash,
      (SELECT COUNT(*) FROM leaderboard AS ahead WHERE ahead.score>current.score
        OR (ahead.score=current.score AND ahead.updated_at<current.updated_at)
        OR (ahead.score=current.score AND ahead.updated_at=current.updated_at AND ahead.name_key<current.name_key)) AS ahead
      FROM leaderboard AS current WHERE current.owner_hash=? OR current.name_key=?
      ORDER BY (current.owner_hash=?) DESC, current.score DESC, current.updated_at ASC, current.name_key ASC LIMIT 1`,
    ).bind(ownerHash, name.key, ownerHash),
  ]);
  if (results.some((result) => !result.success)) throw Error('database-result');
  const blocked = await env.DB.prepare(
    `SELECT 1 FROM leaderboard_blocks WHERE name_key=COALESCE(
      (SELECT name_key FROM leaderboard WHERE owner_hash=? ORDER BY score DESC, updated_at ASC, name_key ASC LIMIT 1), ?)
      OR owner_hash=? LIMIT 1`,
  )
    .bind(ownerHash, name.key, ownerHash)
    .all();
  if (!blocked.success) throw Error('database-result');
  if (blocked.results.length) return error('blocked', '暂时无法使用此署名提交排名。', 403);
  const row = results[1].results[0];
  if (!row) return error('not-qualified', '道果尚未进入前百，可待修行有成后再留名。', 409);
  if (row.owner_hash !== ownerHash)
    return error('name-taken', '这个姓名已有署名，请换一个姓名。', 409);
  if (row.ahead === undefined || row.ahead >= LEADERBOARD_LIMIT)
    return error('not-qualified', '道果尚未进入前百，可待修行有成后再留名。', 409);
  return json({
    version: LEADERBOARD_VERSION,
    status: results[0].results.length ? 'saved' : 'unchanged',
    entry: entry(row),
  });
}

export default {
  async fetch(
    request: Request,
    env: LeaderboardWorkerEnv,
    ctx?: Pick<ExecutionContext, 'waitUntil'>,
  ): Promise<Response> {
    const url = new URL(request.url);
    if (url.origin !== ORIGIN) return error('invalid-input', '接口不存在。', 404);
    const reqOrigin = request.headers.get('Origin');
    const cors = corsHeaders(reqOrigin, env);
    const crossOrigin = Object.keys(cors).length > 0;
    const preflight = () => {
      if (crossOrigin) return new Response(null, { status: 204, headers: cors });
      if (reqOrigin === ORIGIN)
        return new Response(null, { status: 204, headers: { Allow: 'GET, POST, OPTIONS' } });
      return error('invalid-input', '请从官网提交排名。', 403);
    };
    if (url.pathname === ENDLESS_PATH) {
      if (request.method === 'OPTIONS')
        return url.search && url.search !== '?self=1'
          ? withCors(error('invalid-input', '接口不存在。', 404), cors)
          : preflight();
      const personal = url.search === '?self=1';
      if (url.search && (!personal || request.method !== 'GET'))
        return withCors(error('invalid-input', '接口不存在。', 404), cors);
      if (request.method !== 'GET' && request.method !== 'POST')
        return withCors(
          error('invalid-input', '请求方式不支持。', 405, { Allow: 'GET, POST' }),
          cors,
        );
      try {
        const res =
          request.method === 'POST'
            ? await submitEndless(request, env)
            : await endlessBoard(request, env, ctx, personal, crossOrigin);
        return withCors(res, cors);
      } catch {
        console.warn(JSON.stringify({ event: 'leaderboard-unavailable', stage: 'endless' }));
        return withCors(error('unavailable', '排名暂时不可用，请稍后再试。', 503), cors);
      }
    }
    if (url.pathname === '/leaderboard' || url.pathname.startsWith('/leaderboard/')) {
      const admin = await leaderboardAdminApi(request, env);
      if (admin) {
        if (request.method === 'POST' && admin.ok && typeof caches !== 'undefined') {
          await caches.default.delete(new Request(ORIGIN + PATH)).catch(() => {});
          await caches.default.delete(new Request(ORIGIN + ENDLESS_PATH)).catch(() => {});
        }
        return admin;
      }
      return await leaderboardPage(request, env);
    }
    if (url.pathname === PATH && request.method === 'OPTIONS')
      return url.search && url.search !== '?self=1'
        ? withCors(error('invalid-input', '接口不存在。', 404), cors)
        : preflight();
    const personal = request.method === 'GET' && url.search === '?self=1';
    if (url.pathname !== PATH || (url.search && !personal))
      return withCors(error('invalid-input', '接口不存在。', 404), cors);
    if (request.method !== 'GET' && request.method !== 'POST')
      return withCors(
        error('invalid-input', '请求方式不支持。', 405, { Allow: 'GET, POST' }),
        cors,
      );
    try {
      if (request.method === 'POST') return withCors(await submit(request, env), cors);
      const cache = !personal && ctx && typeof caches !== 'undefined' ? caches.default : null;
      const cacheKey = new Request(ORIGIN + PATH);
      if (cache) {
        try {
          const cached = await cache.match(cacheKey);
          if (cached) return withCors(cached, cors);
        } catch {
          /* A cache outage must not make the public board unavailable. */
        }
      }
      const result = await env.DB.prepare(
        `SELECT ${PUBLIC_COLUMNS} FROM leaderboard ORDER BY score DESC, updated_at ASC, name_key ASC LIMIT ?`,
      )
        .bind(LEADERBOARD_LIMIT)
        .all<RankingRow>();
      if (!result.success) throw Error('database-result');
      const entries = result.results.map(entry);
      let self: LeaderboardEntry | null = null;
      const owner = personal ? requestOwner(request, crossOrigin) : null;
      if (owner) {
        const own = await env.DB.prepare(
          `SELECT ${PUBLIC_COLUMNS} FROM leaderboard WHERE owner_hash=?
          ORDER BY score DESC, updated_at ASC, name_key ASC LIMIT 1`,
        )
          .bind(await digest(owner))
          .all<RankingRow>();
        if (!own.success) throw Error('database-result');
        if (own.results[0]) self = entry(own.results[0]);
      }
      const response = json(
        {
          version: LEADERBOARD_VERSION,
          limit: LEADERBOARD_LIMIT,
          minimumScore: entries.length === LEADERBOARD_LIMIT ? entries.at(-1)!.score : 0,
          entries,
          ...(personal ? { self } : {}),
        },
        200,
        personal
          ? { 'Cache-Control': 'no-store', Vary: crossOrigin ? OWNER_HEADER : 'Cookie' }
          : { 'Cache-Control': 'public, max-age=30, s-maxage=30' },
      );
      if (cache && ctx) ctx.waitUntil(cache.put(cacheKey, response.clone()).catch(() => {}));
      return withCors(response, cors);
    } catch {
      // Fixed reason codes only: never record names, facts, raw IPs, capabilities, or DB exceptions.
      console.warn(
        JSON.stringify({ event: 'leaderboard-unavailable', stage: 'database-or-score' }),
      );
      return withCors(error('unavailable', '排名暂时不可用，请稍后再试。', 503), cors);
    }
  },
} satisfies ExportedHandler<LeaderboardWorkerEnv>;
