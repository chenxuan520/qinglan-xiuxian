import { STRONG_AI_WEIGHTS } from './strong-ai-weights.ts';

export interface StrongWeights {
  readonly movement: Readonly<Float32Array>;
  readonly choice: Readonly<Float32Array>;
}

/** 校验完整响应后，两个 Actor 都直接引用同一个二进制缓冲区。 */
export async function decodeStrongWeights(buffer: ArrayBuffer): Promise<StrongWeights> {
  const spec = STRONG_AI_WEIGHTS;
  if (buffer.byteLength !== spec.bytes) throw new Error('策略文件长度不符');
  const header = new DataView(buffer);
  if (
    header.getUint32(0, false) !== 0x514c4149 ||
    header.getUint32(4, true) !== spec.version ||
    header.getUint32(8, true) !== spec.step1Count ||
    header.getUint32(12, true) !== spec.step2Count
  ) {
    throw new Error('策略文件格式不符');
  }
  const digest = await globalThis.crypto.subtle.digest('SHA-256', buffer);
  const hash = Array.from(new Uint8Array(digest), (v) => v.toString(16).padStart(2, '0')).join('');
  if (hash !== spec.sha256) throw new Error('策略文件校验失败');
  if (new Uint8Array(new Uint16Array([1]).buffer)[0] !== 1) {
    throw new Error('当前设备不支持策略文件格式');
  }
  const movement = new Float32Array(buffer, 16, spec.step1Count);
  const choice = new Float32Array(buffer, 16 + spec.step1Count * 4, spec.step2Count);
  if (!movement.every(Number.isFinite) || !choice.every(Number.isFinite)) {
    throw new Error('策略文件含无效权重');
  }
  return { movement, choice };
}

async function fetchWeights(): Promise<{ buffer: ArrayBuffer; weights: StrongWeights }> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      controller.abort();
      reject(new Error('策略下载超时，请重试'));
    }, 15_000);
  });
  try {
    return await Promise.race([
      (async () => {
        const response = await fetch(STRONG_AI_WEIGHTS.url, {
          signal: controller.signal,
          cache: 'no-store',
        });
        if (!response.ok) throw new Error('策略下载失败，请重试');
        const buffer = await response.arrayBuffer();
        return { buffer, weights: await decodeStrongWeights(buffer) };
      })(),
      timeout,
    ]);
  } finally {
    clearTimeout(timer);
  }
}

async function removeOldCaches(): Promise<void> {
  try {
    for (const name of await caches.keys()) {
      if (name.startsWith('qinglan-strong-ai-') && name !== STRONG_AI_WEIGHTS.cacheName) {
        await caches.delete(name);
      }
    }
  } catch {
    // 缓存不可用不影响本次内存中的策略。
  }
}

export async function loadStrongWeights(): Promise<StrongWeights> {
  const spec = STRONG_AI_WEIGHTS;
  let cache: Cache | undefined;
  try {
    cache = await caches.open(spec.cacheName);
    const cached = await cache.match(spec.url);
    if (cached) {
      try {
        const weights = await decodeStrongWeights(await cached.arrayBuffer());
        await removeOldCaches();
        return weights;
      } catch {
        await cache.delete(spec.url);
      }
    }
  } catch {
    // 拒绝访问或损坏缓存时仍可通过网络恢复。
  }
  const { buffer, weights } = await fetchWeights();
  if (cache) {
    // 完成这次写入后再结束加载，清缓存操作才能等待它并一次清干净。
    await cache.put(spec.url, new Response(buffer)).catch(() => {});
  }
  await removeOldCaches();
  return weights;
}
