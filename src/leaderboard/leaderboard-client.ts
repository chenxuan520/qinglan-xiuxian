import { rememberLeaderboardProfile } from './leaderboard-profile.ts';
import { createFactsSeal } from './leaderboard-integrity.ts';
import {
  isMirrorOrigin,
  leaderboardApiBase,
  leaderboardAvailable,
} from './leaderboard-availability.ts';
import {
  LEADERBOARD_MAX_BYTES,
  LEADERBOARD_VERSION,
  isLeaderboardBoard,
  isLeaderboardResult,
  normalizeLeaderboardName,
  type LeaderboardBoard,
  type LeaderboardFacts,
  type LeaderboardResult,
} from './leaderboard-contract.ts';

export type LeaderboardErrorCode =
  | 'invalid-input'
  | 'name-taken'
  | 'rate-limited'
  | 'not-qualified'
  | 'unavailable'
  | 'identity-required'
  | 'blocked'
  | 'unnamed'
  | 'timeout'
  | 'cancelled';
export class LeaderboardError extends Error {
  readonly code: LeaderboardErrorCode;
  constructor(code: LeaderboardErrorCode) {
    super(code);
    this.code = code;
  }
}
export interface LeaderboardClientOptions {
  origin?: string;
  fetcher?: typeof fetch;
  storage?: () => Pick<Storage, 'getItem' | 'setItem'>;
  timeoutMs?: number;
  enabled?(): boolean;
}
const RESPONSE_LIMIT = 65536;
const OWNER_TOKEN_KEY = 'qinglan-rank-owner-v1';
const OWNER_TOKEN_HEADER = 'X-Qinglan-Rank-Owner';
const OWNER_TOKEN_PATTERN = /^[a-f0-9]{64}$/;
const errors: readonly string[] = [
  'invalid-input',
  'name-taken',
  'rate-limited',
  'not-qualified',
  'unavailable',
  'identity-required',
  'blocked',
  'unnamed',
];
async function readResponse(response: Response, signal: AbortSignal): Promise<unknown> {
  const length = response.headers.get('Content-Length');
  if (
    (length && /^\d+$/.test(length) && Number(length) > RESPONSE_LIMIT) ||
    !response.headers.get('Content-Type')?.toLowerCase().includes('application/json')
  ) {
    void response.body?.cancel().catch(() => {});
    throw new LeaderboardError('unavailable');
  }
  if (response.body?.getReader && typeof TextDecoder === 'function') {
    const reader = response.body.getReader();
    const abort = () => void reader.cancel().catch(() => {});
    signal.addEventListener('abort', abort, { once: true });
    if (signal.aborted) abort();
    const chunks: Uint8Array[] = [];
    let size = 0;
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (signal.aborted) throw new LeaderboardError('cancelled');
        if (done) break;
        size += value.byteLength;
        if (size > RESPONSE_LIMIT) throw new LeaderboardError('unavailable');
        chunks.push(value);
      }
    } catch (error) {
      void reader.cancel().catch(() => {});
      throw error;
    } finally {
      signal.removeEventListener('abort', abort);
      reader.releaseLock();
    }
    const bytes = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  }
  const text = await response.text();
  if (new Blob([text]).size > RESPONSE_LIMIT) throw new LeaderboardError('unavailable');
  return JSON.parse(text);
}

export class LeaderboardClient {
  private readonly options: LeaderboardClientOptions;
  constructor(options: LeaderboardClientOptions = {}) {
    this.options = options;
  }
  available() {
    return leaderboardAvailable(this.options.origin) && this.options.enabled?.() !== false;
  }
  async read(signal: AbortSignal): Promise<LeaderboardBoard> {
    const value = await this.request(signal);
    if (!isLeaderboardBoard(value)) throw new LeaderboardError('unavailable');
    if (value.self) rememberLeaderboardProfile(value.self);
    return value;
  }
  async submit(
    name: string,
    facts: LeaderboardFacts,
    signal: AbortSignal,
  ): Promise<LeaderboardResult> {
    const normalized = normalizeLeaderboardName(name);
    if (!normalized) throw new LeaderboardError('invalid-input');
    if (signal.aborted) throw new LeaderboardError('cancelled');
    if (!this.available()) throw new LeaderboardError('unavailable');
    let body: string;
    try {
      const snapshot = structuredClone(facts);
      const seal = createFactsSeal(snapshot);
      if (signal.aborted || !this.available()) throw new LeaderboardError('cancelled');
      body = JSON.stringify({
        version: LEADERBOARD_VERSION,
        name: normalized.name,
        facts: snapshot,
        seal,
      });
      if (new Blob([body]).size > LEADERBOARD_MAX_BYTES) throw Error('too-large');
    } catch (error) {
      if (error instanceof LeaderboardError) throw error;
      throw new LeaderboardError('invalid-input');
    }
    const value = await this.request(signal, body);
    if (!isLeaderboardResult(value)) throw new LeaderboardError('unavailable');
    return value;
  }
  async request(signal: AbortSignal, body?: string, path = '/api/leaderboard'): Promise<unknown> {
    if (signal.aborted) throw new LeaderboardError('cancelled');
    if (!this.available() || (typeof navigator !== 'undefined' && navigator.onLine === false))
      throw new LeaderboardError('unavailable');
    const controller = new AbortController();
    let rejectCancelled: (error: LeaderboardError) => void = () => {};
    const cancelled = new Promise<never>((_resolve, reject) => {
      rejectCancelled = reject;
    });
    const abort = () => {
      controller.abort();
      rejectCancelled(new LeaderboardError('cancelled'));
    };
    signal.addEventListener('abort', abort, { once: true });
    const timer = setTimeout(() => {
      controller.abort();
      rejectCancelled(new LeaderboardError('timeout'));
    }, this.options.timeoutMs ?? 8000);
    const origin = this.options.origin ?? (typeof location === 'undefined' ? '' : location.origin);
    const apiBase = leaderboardApiBase(origin);
    const crossOrigin = apiBase !== '';
    const storage = this.options.storage ?? (() => localStorage);
    const work = async () => {
      // 身份Cookie/令牌握手只有一次重发机会，整个操作共用同一个超时预算。
      for (let attempt = 0; attempt < 2; attempt++) {
        if (controller.signal.aborted || !this.available()) throw new LeaderboardError('cancelled');
        const requestHeaders: Record<string, string> = {};
        if (body !== undefined) requestHeaders['Content-Type'] = 'application/json';
        if (crossOrigin) {
          try {
            const token = storage().getItem(OWNER_TOKEN_KEY);
            if (token && OWNER_TOKEN_PATTERN.test(token))
              requestHeaders[OWNER_TOKEN_HEADER] = token;
          } catch {
            /* 本机存储不可用时仍尝试匿名读榜或触发 428 说明。 */
          }
        }
        const requestInit: RequestInit = {
          method: body === undefined ? 'GET' : 'POST',
          ...(Object.keys(requestHeaders).length ? { headers: requestHeaders } : {}),
          ...(body === undefined ? {} : { body }),
          credentials: crossOrigin ? 'omit' : 'same-origin',
          cache: 'no-store',
          redirect: 'error',
          signal: controller.signal,
        };
        const response = await (this.options.fetcher ?? fetch)(
          `${apiBase}${body === undefined ? path + '?self=1' : path}`,
          requestInit,
        );
        const value = await readResponse(response, controller.signal);
        if (response.ok) return value;
        const code =
          value &&
          typeof value === 'object' &&
          'error' in value &&
          errors.includes(String(value.error))
            ? (value.error as LeaderboardErrorCode)
            : 'unavailable';
        if (
          body !== undefined &&
          response.status === 428 &&
          code === 'identity-required' &&
          !attempt
        ) {
          if (!crossOrigin) continue;
          const nextToken =
            value &&
            typeof value === 'object' &&
            'ownerToken' in value &&
            typeof value.ownerToken === 'string' &&
            OWNER_TOKEN_PATTERN.test(value.ownerToken)
              ? value.ownerToken
              : null;
          if (!nextToken) throw new LeaderboardError('identity-required');
          try {
            storage().setItem(OWNER_TOKEN_KEY, nextToken);
          } catch {
            throw new LeaderboardError('identity-required');
          }
          continue;
        }
        throw new LeaderboardError(code);
      }
      throw new LeaderboardError('identity-required');
    };
    try {
      const result = await Promise.race([work(), cancelled]);
      if (signal.aborted || controller.signal.aborted || !this.available())
        throw new LeaderboardError('cancelled');
      return result;
    } catch (error) {
      throw error instanceof LeaderboardError ? error : new LeaderboardError('unavailable');
    } finally {
      clearTimeout(timer);
      signal.removeEventListener('abort', abort);
    }
  }
}

export function fetchLeaderboardBoard(
  signal = new AbortController().signal,
  options: LeaderboardClientOptions = {},
) {
  return new LeaderboardClient(options).read(signal);
}
export function canSubmitLeaderboardScore(board: LeaderboardBoard, score: number) {
  return (
    Number.isSafeInteger(score) &&
    score >= 0 &&
    (board.entries.length < board.limit || score > board.minimumScore)
  );
}
export function leaderboardErrorMessage(
  error: unknown,
  writing = false,
  origin = typeof location === 'undefined' ? '' : location.origin,
) {
  const code = error instanceof LeaderboardError ? error.code : 'unavailable';
  if (code === 'invalid-input') return '请检查姓名后重试。';
  if (code === 'name-taken') return '这个名字已有人留名，请换一个。';
  if (code === 'rate-limited') return '请求过于频繁，请稍后再试。';
  if (code === 'not-qualified') return '道果尚未进入前百，可待修行有成后再留名。';
  if (code === 'identity-required')
    return isMirrorOrigin(origin)
      ? '暂时无法确认署名，请允许本站本地存储后重试。'
      : '暂时无法确认署名，请允许本站 Cookie 后重试。';
  if (code === 'blocked') return '该署名暂时无法提交排名。';
  if (code === 'unnamed') return '留名万魂幡后，劫海成绩将自动上榜。';
  if (code === 'timeout') return '请求超时，请重试。';
  return writing ? '此次留名尚未确认，请重试。' : '榜单暂不可用，请重试。';
}
