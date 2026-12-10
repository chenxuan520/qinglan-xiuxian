import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { STRONG_AI_WEIGHTS } from '../../src/battle/strong-ai-weights.ts';

const CHECKPOINTS = [
  { path: 'artifacts/ai-train/step1-movement-best.json', count: 61683 },
  { path: 'artifacts/ai-train/choice/step2-choice-best.json', count: 82291 },
] as const;

function actorBytes(checkpoint: unknown, index: number, actorCount: number): Buffer {
  const { path, count } = CHECKPOINTS[index];
  const data = checkpoint as { paramCount?: unknown; weights?: unknown } | null;
  if (data?.paramCount !== count || !Array.isArray(data.weights) || data.weights.length !== count)
    throw new Error(`${path} 权重长度不符：需要 ${count} 项`);

  const contents = Buffer.alloc(count * 4);
  for (let i = 0; i < count; i++) {
    const value = data.weights[i];
    if (typeof value !== 'number' || !Number.isFinite(value))
      throw new Error(`${path} 权重 ${i} 不是有限数值`);
    contents.writeFloatLE(value, i * 4);
    // 必须对照原始 JSON 数值，不能先 fround 再比较，否则会掩盖有损转换。
    if (!Object.is(contents.readFloatLE(i * 4), value))
      throw new Error(`${path} 权重 ${i} 无法无损转换为 Float32`);
  }
  return contents.subarray(0, actorCount * 4);
}

export function encodeGameWeights(step1: unknown, step2: unknown): Buffer {
  const header = Buffer.alloc(16);
  header.write('QLAI', 0, 'ascii');
  header.writeUInt32LE(STRONG_AI_WEIGHTS.version, 4);
  header.writeUInt32LE(STRONG_AI_WEIGHTS.step1Count, 8);
  header.writeUInt32LE(STRONG_AI_WEIGHTS.step2Count, 12);
  const contents = Buffer.concat([
    header,
    actorBytes(step1, 0, STRONG_AI_WEIGHTS.step1Count),
    actorBytes(step2, 1, STRONG_AI_WEIGHTS.step2Count),
  ]);
  if (contents.length !== STRONG_AI_WEIGHTS.bytes) throw new Error('导出权重大小不符');
  return contents;
}

export async function exportGameWeights(): Promise<string> {
  const [step1, step2] = await Promise.all(
    CHECKPOINTS.map(async ({ path }) => JSON.parse(await readFile(path, 'utf8'))),
  );
  const contents = encodeGameWeights(step1, step2);
  const sha256 = createHash('sha256').update(contents).digest('hex');
  if (sha256 !== STRONG_AI_WEIGHTS.sha256) throw new Error(`导出权重 SHA-256 不符：${sha256}`);
  const destination = resolve('artifacts/ai-train/ai-weights-v1.bin');
  await mkdir(dirname(destination), { recursive: true });
  await writeFile(destination, contents);
  console.log(`已导出超强策略权重：${destination}（${contents.length} 字节）\nSHA-256：${sha256}`);
  return destination;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    await exportGameWeights();
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
