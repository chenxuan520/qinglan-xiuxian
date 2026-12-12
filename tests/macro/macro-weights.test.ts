import test from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { MACRO_AI_WEIGHTS as spec } from '../../src/macro/macro-ai-weights.ts';
import { decodeMacroWeights, loadMacroWeights } from '../../src/macro/macro-weights.ts';

function fixture(): ArrayBuffer {
  const buffer = new ArrayBuffer(spec.bytes);
  const header = new DataView(buffer);
  header.setUint32(0, 0x514c4d43, false);
  header.setUint32(4, spec.version, true);
  header.setUint32(8, spec.normalCount, true);
  header.setUint32(12, spec.extremeCount, true);
  return buffer;
}

function acceptedDigest(t: TestContext) {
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
    keys: async () => ['qinglan-macro-ai-v0', spec.cacheName, 'unrelated-cache'],
    delete: async (name: string) => {
      deleted.push(name);
      return true;
    },
  });
  return { cache, entries, deleted };
}

test('宏观权重解码拒绝长度、magic、版本、两段 count 和真实 SHA 不符', async () => {
  await assert.rejects(decodeMacroWeights(new ArrayBuffer(spec.bytes - 1)), /长度/);
  for (const offset of [0, 4, 8, 12]) {
    const buffer = fixture();
    new DataView(buffer).setUint32(offset, 99, true);
    await assert.rejects(decodeMacroWeights(buffer), /格式/);
  }
  await assert.rejects(decodeMacroWeights(fixture()), /校验/);
});

test('校验后的普通与极限 Float32 视图零拷贝，非有限权重被拒绝', async (t) => {
  acceptedDigest(t);
  const buffer = fixture();
  const weights = await decodeMacroWeights(buffer);
  assert.equal(weights.normal.buffer, buffer);
  assert.equal(weights.extreme.buffer, buffer);
  assert.equal(weights.normal.byteOffset, 16);
  assert.equal(weights.extreme.byteOffset, 16 + spec.normalCount * 4);
  assert.equal(weights.normal.length, spec.normalCount);
  assert.equal(weights.extreme.length, spec.extremeCount);

  const badNormal = fixture();
  new DataView(badNormal).setFloat32(16, Infinity, true);
  await assert.rejects(decodeMacroWeights(badNormal), /无效权重/);

  const badExtreme = fixture();
  new DataView(badExtreme).setFloat32(16 + spec.normalCount * 4, Number.NaN, true);
  await assert.rejects(decodeMacroWeights(badExtreme), /无效权重/);
});

test('有效缓存优先，不请求网络，成功只清理旧宏观权重缓存', async (t) => {
  acceptedDigest(t);
  const { deleted } = fakeCaches(t, fixture());
  const network = t.mock.method(globalThis, 'fetch', async () => assert.fail('命中缓存不应联网'));
  await loadMacroWeights();
  assert.equal(network.mock.callCount(), 0);
  assert.deepEqual(deleted, ['qinglan-macro-ai-v0']);
});

test('损坏缓存被删除后联网恢复；缓存写入拒绝不影响加载', async (t) => {
  acceptedDigest(t);
  const { cache, deleted } = fakeCaches(t, new ArrayBuffer(4));
  t.mock.method(cache, 'put', async () => {
    throw new Error('quota');
  });
  const network = t.mock.method(globalThis, 'fetch', async () => new Response(fixture()));
  const weights = await loadMacroWeights();
  assert.equal(network.mock.callCount(), 1);
  assert.deepEqual(deleted, [spec.url, 'qinglan-macro-ai-v0']);
  assert.equal(weights.normal.length, spec.normalCount);
  assert.equal(weights.extreme.length, spec.extremeCount);
});

const realBin = 'artifacts/ai-train/ai-macro-v1.bin';
test(
  '若本地存在导出的 ai-macro-v1.bin，可直接通过真实 SHA-256 校验与解码',
  {
    skip: !existsSync(realBin) && '未导出 ai-macro-v1.bin',
  },
  async () => {
    const bytes = readFileSync(realBin);
    const weights = await decodeMacroWeights(
      bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
    );
    assert.equal(weights.normal.length, spec.normalCount);
    assert.equal(weights.extreme.length, spec.extremeCount);
  },
);
