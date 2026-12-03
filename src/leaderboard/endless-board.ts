import { betterEndless, type EndlessRecord } from '../battle/endless.ts';
import {
  LeaderboardClient,
  LeaderboardError,
  type LeaderboardClientOptions,
} from './leaderboard-client.ts';
import {
  normalizeLeaderboardName,
  ENDLESS_BOARD_LIMIT,
  ENDLESS_BOARD_PATH,
} from './leaderboard-contract.ts';
import { readLeaderboardProfile } from './leaderboard-profile.ts';

export const ENDLESS_UPLOADED_KEY = 'qinglan-endless-uploaded';

export interface EndlessBoardEntry {
  name: string;
  round: number;
  seconds: number;
  bosses: number;
  start: number;
  updatedAt: string;
}
export interface EndlessBoard {
  version: 1;
  limit: 100;
  entries: EndlessBoardEntry[];
  self?: EndlessBoardEntry | null;
}
export interface EndlessSubmitResult {
  version: 1;
  status: 'saved' | 'unchanged';
  entry: EndlessBoardEntry;
  ahead: number;
}

const record = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value);
const safe = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value);
export function isEndlessBoardEntry(value: unknown): value is EndlessBoardEntry {
  if (!record(value)) return false;
  const name = normalizeLeaderboardName(value.name);
  return (
    !!name &&
    name.name === value.name &&
    safe(value.round) &&
    value.round >= 1 &&
    value.round <= 1000 &&
    safe(value.seconds) &&
    value.seconds >= 0 &&
    value.seconds <= 360000 &&
    safe(value.bosses) &&
    value.bosses >= 0 &&
    safe(value.start) &&
    value.start >= 1 &&
    value.start <= value.round &&
    typeof value.updatedAt === 'string' &&
    Number.isFinite(Date.parse(value.updatedAt))
  );
}
export function isEndlessBoard(value: unknown): value is EndlessBoard {
  if (
    !record(value) ||
    value.version !== 1 ||
    value.limit !== ENDLESS_BOARD_LIMIT ||
    !Array.isArray(value.entries) ||
    value.entries.length > ENDLESS_BOARD_LIMIT ||
    !value.entries.every(isEndlessBoardEntry) ||
    (Object.hasOwn(value, 'self') && value.self !== null && !isEndlessBoardEntry(value.self))
  )
    return false;
  const names = value.entries.map((entry) => normalizeLeaderboardName(entry.name)!.key);
  return (
    new Set(names).size === names.length &&
    value.entries.every(
      (entry, i, entries) =>
        !i ||
        entries[i - 1].round > entry.round ||
        (entries[i - 1].round === entry.round && entries[i - 1].seconds >= entry.seconds),
    )
  );
}
export function isEndlessSubmitResult(value: unknown): value is EndlessSubmitResult {
  return (
    record(value) &&
    value.version === 1 &&
    ['saved', 'unchanged'].includes(String(value.status)) &&
    isEndlessBoardEntry(value.entry) &&
    safe(value.ahead) &&
    value.ahead >= 0
  );
}

export function hasEndlessName(): boolean {
  return readLeaderboardProfile() !== null;
}

export type EndlessUploadPlan = 'tampered' | 'unnamed' | 'upload' | 'skip';
export function endlessUploadPlan(options: {
  tampered: boolean;
  named: boolean;
  record: EndlessRecord;
  uploaded: EndlessRecord | null;
}): EndlessUploadPlan {
  if (options.tampered) return 'tampered';
  if (!options.named) return 'unnamed';
  const candidate = { ...options.record, seconds: Math.floor(options.record.seconds) };
  return betterEndless(candidate, options.uploaded) ? 'upload' : 'skip';
}

export async function readEndlessBoard(
  signal = new AbortController().signal,
  options: LeaderboardClientOptions = {},
): Promise<EndlessBoard> {
  const value = await new LeaderboardClient(options).request(signal, undefined, ENDLESS_BOARD_PATH);
  if (!isEndlessBoard(value)) throw new LeaderboardError('unavailable');
  return value;
}

export async function submitEndlessRecord(
  record: Pick<EndlessRecord, 'round' | 'seconds' | 'bosses' | 'start'>,
  signal = new AbortController().signal,
  options: LeaderboardClientOptions = {},
): Promise<EndlessSubmitResult> {
  const body = JSON.stringify({
    version: 1,
    record: {
      round: record.round,
      seconds: Math.floor(record.seconds),
      bosses: record.bosses,
      start: record.start ?? 1,
    },
  });
  const value = await new LeaderboardClient(options).request(signal, body, ENDLESS_BOARD_PATH);
  if (!isEndlessSubmitResult(value)) throw new LeaderboardError('unavailable');
  return value;
}

type StorageAccess = () => Pick<Storage, 'getItem' | 'setItem'>;

export function readEndlessUploaded(
  storage: StorageAccess = () => localStorage,
): EndlessRecord | null {
  try {
    const value: unknown = JSON.parse(storage().getItem(ENDLESS_UPLOADED_KEY) ?? 'null');
    if (!record(value)) return null;
    const { round, seconds, bosses, at, start } = value;
    if (!safe(round) || round < 1) return null;
    if (typeof seconds !== 'number' || !Number.isFinite(seconds) || seconds < 0) return null;
    if (!safe(bosses) || bosses < 0) return null;
    return {
      round,
      seconds,
      bosses,
      at: typeof at === 'number' && Number.isFinite(at) ? at : 0,
      start: safe(start) && start >= 1 ? start : 1,
    };
  } catch {
    return null;
  }
}

export function rememberEndlessUploaded(
  record: EndlessRecord,
  storage: StorageAccess = () => localStorage,
) {
  try {
    const candidate = { ...record, seconds: Math.floor(record.seconds) };
    const prior = readEndlessUploaded(storage);
    if (!betterEndless(candidate, prior)) return;
    storage().setItem(ENDLESS_UPLOADED_KEY, JSON.stringify(candidate));
  } catch {
    // 记不住已确认上传只影响下次是否重传，不影响本局结算。
  }
}
