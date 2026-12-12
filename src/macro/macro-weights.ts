import { MACRO_AI_WEIGHTS } from './macro-ai-weights.ts';

export interface MacroWeights {
  readonly normal: Readonly<Float32Array>;
  readonly extreme: Readonly<Float32Array>;
}

/** 校验完整响应后，普通与一命极限两个宏观 Actor 直接引用同一二进制缓冲区。 */
export async function decodeMacroWeights(buffer: ArrayBuffer): Promise<MacroWeights> {
  const spec = MACRO_AI_WEIGHTS;
  if (buffer.byteLength !== spec.bytes) throw new Error('宏观策略文件长度不符');
  const header = new DataView(buffer);
  if (
    header.getUint32(0, false) !== 0x514c4d43 ||
    header.getUint32(4, true) !== spec.version ||
    header.getUint32(8, true) !== spec.normalCount ||
    header.getUint32(12, true) !== spec.extremeCount
  ) {
    throw new Error('宏观策略文件格式不符');
  }
  const digest = await globalThis.crypto.subtle.digest('SHA-256', buffer);
  const hash = Array.from(new Uint8Array(digest), (v) => v.toString(16).padStart(2, '0')).join('');
  if (hash !== spec.sha256) throw new Error('宏观策略文件校验失败');
  if (new Uint8Array(new Uint16Array([1]).buffer)[0] !== 1) {
    throw new Error('当前设备不支持宏观策略文件格式');
  }
  const normal = new Float32Array(buffer, 16, spec.normalCount);
  const extreme = new Float32Array(buffer, 16 + spec.normalCount * 4, spec.extremeCount);
  if (!normal.every(Number.isFinite) || !extreme.every(Number.isFinite)) {
    throw new Error('宏观策略文件含无效权重');
  }
  return { normal, extreme };
}

async function fetchMacroWeights(): Promise<{ buffer: ArrayBuffer; weights: MacroWeights }> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      controller.abort();
      reject(new Error('宏观策略下载超时，请重试'));
    }, 15_000);
  });
  try {
    return await Promise.race([
      (async () => {
        const response = await fetch(MACRO_AI_WEIGHTS.url, {
          signal: controller.signal,
          cache: 'no-store',
        });
        if (!response.ok) throw new Error('宏观策略下载失败，请重试');
        const buffer = await response.arrayBuffer();
        return { buffer, weights: await decodeMacroWeights(buffer) };
      })(),
      timeout,
    ]);
  } finally {
    clearTimeout(timer);
  }
}

async function removeOldMacroCaches(): Promise<void> {
  try {
    for (const name of await caches.keys()) {
      if (name.startsWith('qinglan-macro-ai-') && name !== MACRO_AI_WEIGHTS.cacheName) {
        await caches.delete(name);
      }
    }
  } catch {
    // 缓存不可用不影响本次内存中的策略。
  }
}

export async function loadMacroWeights(): Promise<MacroWeights> {
  const spec = MACRO_AI_WEIGHTS;
  let cache: Cache | undefined;
  try {
    cache = await caches.open(spec.cacheName);
    const cached = await cache.match(spec.url);
    if (cached) {
      try {
        const weights = await decodeMacroWeights(await cached.arrayBuffer());
        await removeOldMacroCaches();
        return weights;
      } catch {
        await cache.delete(spec.url);
      }
    }
  } catch {
    // 拒绝访问或损坏缓存时仍可通过网络恢复。
  }
  const { buffer, weights } = await fetchMacroWeights();
  if (cache) {
    // 完成这次写入后再结束加载，清缓存操作才能等待它并一次清干净。
    await cache.put(spec.url, new Response(buffer)).catch(() => {});
  }
  await removeOldMacroCaches();
  return weights;
}
