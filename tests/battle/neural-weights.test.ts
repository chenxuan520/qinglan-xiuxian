import test from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { STRONG_AI_WEIGHTS as spec } from '../../src/battle/strong-ai-weights.ts';
import { decodeStrongWeights, loadStrongWeights } from '../../src/battle/neural-weights.ts';

function fixture(): ArrayBuffer {
  const buffer = new ArrayBuffer(spec.bytes);
  const header = new DataView(buffer);
  header.setUint32(0, 0x514c4149, false);
  header.setUint32(4, spec.version, true);
  header.setUint32(8, spec.step1Count, true);
  header.setUint32(12, spec.step2Count, true);
  return buffer;
}

function acceptedDigest(t: TestContext) {
  // 仅为独立于私有冻结资产的缓存/单例测试注入摘要；下面另用真实 SHA 拒绝错误数据。
  t.mock.method(
    crypto.subtle,
    'digest',
    async () => Uint8Array.from(Buffer.from(spec.sha256, 'hex')).buffer,
  );
}

function setCaches(t: TestContext, value: unknown) {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'caches');
  Object.defineProperty(globalThis, 'caches', { configurable: true, value });
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, 'caches', previous);
    else Reflect.deleteProperty(globalThis, 'caches');
  });
}

function fakeCaches(t: TestContext, initial?: ArrayBuffer) {
  const entries = new Map<string, Response>();
  if (initial) entries.set(spec.url, new Response(initial));
  const deleted: string[] = [];
  const cache = {
    match: async (key: string) => entries.get(key)?.clone(),
    put: async (key: string, value: Response) => {
      entries.set(key, value.clone());
    },
    delete: async (key: string) => {
      deleted.push(key);
      return entries.delete(key);
    },
  };
  setCaches(t, {
    open: async (name: string) => {
      assert.equal(name, spec.cacheName);
      return cache;
    },
    keys: async () => ['qinglan-strong-ai-v0', spec.cacheName, 'unrelated-cache'],
    delete: async (name: string) => {
      deleted.push(name);
      return true;
    },
  });
  return { cache, entries, deleted };
}

test('固定格式拒绝长度、magic、版本、两段 count 和真实 SHA 不符', async () => {
  await assert.rejects(decodeStrongWeights(new ArrayBuffer(spec.bytes - 1)), /长度/);
  for (const offset of [0, 4, 8, 12]) {
    const buffer = fixture();
    new DataView(buffer).setUint32(offset, 99, true);
    await assert.rejects(decodeStrongWeights(buffer), /格式/);
  }
  await assert.rejects(decodeStrongWeights(fixture()), /校验/);
});

test('校验后的两个 Float32 视图零拷贝，非有限权重仍被拒绝', async (t) => {
  acceptedDigest(t);
  const buffer = fixture();
  const weights = await decodeStrongWeights(buffer);
  assert.equal(weights.movement.buffer, buffer);
  assert.equal(weights.choice.buffer, buffer);
  assert.equal(weights.movement.byteOffset, 16);
  assert.equal(weights.choice.byteOffset, 16 + spec.step1Count * 4);
  assert.equal(weights.movement.length, spec.step1Count);
  assert.equal(weights.choice.length, spec.step2Count);
  new DataView(buffer).setFloat32(16, Infinity, true);
  await assert.rejects(decodeStrongWeights(buffer), /无效权重/);
});

test('有效缓存优先，不请求网络，成功只清理旧策略缓存', async (t) => {
  acceptedDigest(t);
  const { deleted } = fakeCaches(t, fixture());
  const network = t.mock.method(globalThis, 'fetch', async () => assert.fail('命中缓存不应联网'));
  await loadStrongWeights();
  assert.equal(network.mock.callCount(), 0);
  assert.deepEqual(deleted, ['qinglan-strong-ai-v0']);
});

test('损坏缓存被删除后联网恢复；缓存写入拒绝不影响加载', async (t) => {
  acceptedDigest(t);
  const { cache, deleted } = fakeCaches(t, new ArrayBuffer(4));
  t.mock.method(cache, 'put', async () => {
    throw new Error('QuotaExceededError');
  });
  const network = t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    assert.equal(url, '/ai/weights-v1.bin');
    assert.equal(init.cache, 'no-store');
    assert.ok(init.signal instanceof AbortSignal);
    return new Response(fixture());
  });
  const result = await loadStrongWeights();
  assert.equal(result.movement.length, spec.step1Count);
  assert.equal(network.mock.callCount(), 1);
  assert.deepEqual(deleted, [spec.url, 'qinglan-strong-ai-v0']);
});

test('缓存摘要不符时删除并重下，成功写入的缓存可供下一次加载', async (t) => {
  const { entries, deleted } = fakeCaches(t, fixture());
  let hashes = 0;
  t.mock.method(crypto.subtle, 'digest', async () => {
    hashes++;
    return hashes === 1
      ? new ArrayBuffer(32)
      : Uint8Array.from(Buffer.from(spec.sha256, 'hex')).buffer;
  });
  const network = t.mock.method(globalThis, 'fetch', async () => new Response(fixture()));
  await loadStrongWeights();
  assert.ok(entries.has(spec.url));
  assert.equal(deleted[0], spec.url);
  await loadStrongWeights();
  assert.equal(network.mock.callCount(), 1);
  assert.equal(hashes, 3);
});

test('缓存权限拒绝仍可下载，HTTP 与校验失败明确 reject', async (t) => {
  acceptedDigest(t);
  setCaches(t, {
    open: async () => {
      throw new Error('SecurityError');
    },
    keys: async () => [],
  });
  const network = t.mock.method(
    globalThis,
    'fetch',
    async () => new Response(null, { status: 503 }),
  );
  await assert.rejects(loadStrongWeights(), /下载失败/);
  network.mock.mockImplementation(async () => new Response(new ArrayBuffer(5)));
  await assert.rejects(loadStrongWeights(), /长度/);
  network.mock.mockImplementation(async () => new Response(fixture()));
  assert.equal((await loadStrongWeights()).choice.length, spec.step2Count);
});

test('网络或响应体挂起时 15 秒中止并 reject', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  fakeCaches(t);
  let signal: AbortSignal | undefined;
  let started!: () => void;
  const fetchStarted = new Promise<void>((resolve) => {
    started = resolve;
  });
  t.mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit) => {
    signal = init.signal as AbortSignal;
    started();
    // 头已返回，响应体永远不完成，超时仍需覆盖整个读取阶段。
    return { ok: true, arrayBuffer: () => new Promise(() => {}) };
  });
  const pending = loadStrongWeights();
  const rejected = assert.rejects(pending, /超时/);
  await fetchStarted;
  t.mock.timers.tick(15_000);
  await rejected;
  assert.equal(signal?.aborted, true);
});

test('单例合并并发加载、失败后可重试，导入不发请求且未就绪返回 null', async (t) => {
  acceptedDigest(t);
  fakeCaches(t);
  const network = t.mock.method(globalThis, 'fetch', async () => {
    throw new Error('offline');
  });
  const moduleUrl = new URL('../../src/battle/neural-autoplay.ts', import.meta.url);
  moduleUrl.search = '?loader-test';
  const api = await import(moduleUrl.href);
  assert.equal(network.mock.callCount(), 0);
  assert.equal(api.isStrongAutoplayReady(), false);
  assert.equal(api.strongAutoplayInput({}), null);
  assert.equal(api.strongAutoplayChoice({}), null);
  api.resetStrongAutoplayState();
  const first = api.ensureStrongAutoplayLoaded();
  assert.equal(api.ensureStrongAutoplayLoaded(), first);
  await assert.rejects(first, /offline/);
  assert.equal(api.isStrongAutoplayReady(), false);
  network.mock.mockImplementation(async () => new Response(fixture()));
  await api.ensureStrongAutoplayLoaded();
  assert.equal(api.isStrongAutoplayReady(), true);
  assert.equal(network.mock.callCount(), 2);
  await api.ensureStrongAutoplayLoaded();
  assert.equal(network.mock.callCount(), 2);
});

const binaryPath = new URL('../../artifacts/ai-train/ai-weights-v1.bin', import.meta.url);
test(
  '本地冻结二进制使用真实 SHA 校验通过',
  {
    skip: !existsSync(binaryPath) && '私有本地冻结二进制缺失；格式、故障与推理测试仍独立执行',
  },
  async () => {
    const bytes = readFileSync(binaryPath);
    const result = await decodeStrongWeights(
      bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
    );
    assert.equal(result.movement.length, spec.step1Count);
    assert.equal(result.choice.length, spec.step2Count);
  },
);
