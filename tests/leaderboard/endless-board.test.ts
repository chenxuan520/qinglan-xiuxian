import test from 'node:test';
import assert from 'node:assert/strict';
import {
  endlessUploadPlan,
  isEndlessBoard,
  isEndlessBoardEntry,
  isEndlessSubmitResult,
  readEndlessBoard,
  readEndlessUploaded,
  rememberEndlessUploaded,
  submitEndlessRecord,
} from '../../src/leaderboard/endless-board.ts';
import { LeaderboardError } from '../../src/leaderboard/leaderboard-client.ts';

const origin = 'http://localhost:5173';
const entry = {
  name: '青岚客',
  round: 3,
  seconds: 120,
  bosses: 6,
  start: 1,
  updatedAt: '2026-12-03T00:00:00.000Z',
};
const board = { version: 1, limit: 100, entries: [entry], self: entry };
const result = { version: 1, status: 'saved', entry, ahead: 2 };

test('提交发往劫海接口，秒数取整，428只重发一次', async () => {
  const urls: string[] = [];
  const bodies: unknown[] = [];
  let calls = 0;
  const signal = new AbortController().signal;
  const submitted = await submitEndlessRecord(
    { round: 3, seconds: 120.9, bosses: 6, start: 1 },
    signal,
    {
      origin,
      fetcher: async (url, init) => {
        urls.push(String(url));
        bodies.push(JSON.parse(String(init?.body)));
        calls++;
        return calls === 1
          ? Response.json({ error: 'identity-required' }, { status: 428 })
          : Response.json(result);
      },
    },
  );
  assert.deepEqual(submitted, result);
  assert.deepEqual(urls, ['/api/leaderboard/endless', '/api/leaderboard/endless']);
  assert.deepEqual(bodies[0], {
    version: 1,
    record: { round: 3, seconds: 120, bosses: 6, start: 1 },
  });
});

test('unnamed返回可识别的错误码；读榜使用self查询并校验结构', async () => {
  const signal = new AbortController().signal;
  await assert.rejects(
    submitEndlessRecord({ round: 2, seconds: 40, bosses: 2, start: 1 }, signal, {
      origin,
      fetcher: async () =>
        Response.json(
          { error: 'unnamed', message: '留名万魂幡后，劫海成绩将自动上榜。' },
          { status: 409 },
        ),
    }),
    (error) => error instanceof LeaderboardError && error.code === 'unnamed',
  );
  let requested = '';
  const read = await readEndlessBoard(signal, {
    origin,
    fetcher: async (url, init) => {
      requested = String(url);
      assert.equal(init?.method, 'GET');
      return Response.json(board);
    },
  });
  assert.equal(requested, '/api/leaderboard/endless?self=1');
  assert.deepEqual(read, board);
});

test('运行时校验拒绝越界、乱序、重名与非法署名', () => {
  assert.equal(isEndlessBoard(board), true);
  assert.equal(isEndlessSubmitResult(result), true);
  assert.equal(isEndlessBoardEntry({ ...entry, start: 4 }), false);
  assert.equal(isEndlessBoardEntry({ ...entry, round: 1001 }), false);
  assert.equal(isEndlessBoardEntry({ ...entry, seconds: -1 }), false);
  assert.equal(isEndlessBoardEntry({ ...entry, bosses: 1.5 }), false);
  assert.equal(isEndlessBoardEntry({ ...entry, name: '<坏>' }), false);
  assert.equal(isEndlessBoard({ ...board, limit: 50 }), false);
  assert.equal(
    isEndlessBoard({
      ...board,
      entries: [entry, { ...entry, name: '后人', round: 4 }],
    }),
    false,
  );
  assert.equal(
    isEndlessBoard({
      ...board,
      entries: [entry, { ...entry }],
    }),
    false,
  );
  assert.equal(isEndlessSubmitResult({ ...result, ahead: -1 }), false);
  assert.equal(isEndlessSubmitResult({ ...result, status: 'new' }), false);
});

test('上传计划按篡改、署名与已确认成绩判定', () => {
  const record = { round: 3, seconds: 120, bosses: 6, at: 1, start: 1 };
  assert.equal(
    endlessUploadPlan({ tampered: true, named: true, record, uploaded: null }),
    'tampered',
  );
  assert.equal(
    endlessUploadPlan({ tampered: false, named: false, record, uploaded: null }),
    'unnamed',
  );
  assert.equal(
    endlessUploadPlan({ tampered: false, named: true, record, uploaded: null }),
    'upload',
  );
  assert.equal(
    endlessUploadPlan({
      tampered: false,
      named: true,
      record,
      uploaded: { ...record, seconds: 120 },
    }),
    'skip',
  );
  assert.equal(
    endlessUploadPlan({ tampered: false, named: true, record, uploaded: { ...record, round: 4 } }),
    'skip',
  );
  assert.equal(
    endlessUploadPlan({
      tampered: false,
      named: true,
      record,
      uploaded: { ...record, seconds: 100 },
    }),
    'upload',
  );
  assert.equal(
    endlessUploadPlan({
      tampered: false,
      named: true,
      record: { ...record, seconds: 120.9 },
      uploaded: { ...record, seconds: 120 },
    }),
    'skip',
  );
});

test('已确认上传只保留更优成绩', () => {
  const values = new Map<string, string>();
  const storage = () => ({
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => void values.set(key, value),
  });
  assert.equal(readEndlessUploaded(storage), null);
  rememberEndlessUploaded({ round: 3, seconds: 120, bosses: 6, at: 1, start: 2 }, storage);
  assert.deepEqual(readEndlessUploaded(storage), {
    round: 3,
    seconds: 120,
    bosses: 6,
    at: 1,
    start: 2,
  });
  rememberEndlessUploaded({ round: 3, seconds: 100, bosses: 6, at: 2, start: 1 }, storage);
  assert.equal(readEndlessUploaded(storage)?.seconds, 120);
  rememberEndlessUploaded({ round: 2, seconds: 900, bosses: 7, at: 3, start: 1 }, storage);
  assert.equal(readEndlessUploaded(storage)?.round, 3);
  rememberEndlessUploaded({ round: 3, seconds: 180, bosses: 7, at: 4, start: 2 }, storage);
  assert.equal(readEndlessUploaded(storage)?.seconds, 180);
  rememberEndlessUploaded({ round: 5, seconds: 120.9, bosses: 8, at: 5, start: 1 }, storage);
  assert.equal(readEndlessUploaded(storage)?.seconds, 120);
  values.set('qinglan-endless-uploaded', '{"round":0,"seconds":1}');
  assert.equal(readEndlessUploaded(storage), null);
  assert.deepEqual([...values.keys()], ['qinglan-endless-uploaded']);
});
