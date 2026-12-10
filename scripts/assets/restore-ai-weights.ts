import { createHash, randomUUID } from 'node:crypto';
import { execFile } from 'node:child_process';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { STRONG_AI_WEIGHTS } from '../../src/battle/strong-ai-weights.ts';

interface AiWeightsSource {
  url?: string;
  file?: string;
  bytes: number;
  sha256: string;
}

// curl 沿用发布机的 HTTPS_PROXY；Node 22 原生 fetch 不会自动读取代理设置。
async function downloadWeights(url: string): Promise<Response> {
  const { stdout } = await promisify(execFile)(
    'curl',
    ['-sSL', '--max-time', '60', '--write-out', '\n%{http_code}', '--', url],
    { encoding: 'buffer', maxBuffer: STRONG_AI_WEIGHTS.bytes + 4096 },
  );
  return new Response(stdout.subarray(0, -4), {
    status: Number(stdout.subarray(-3).toString()),
  });
}

// 权重在构建、离线清单和体积校验完成后单独恢复；本地文件仅用于未配置 URL 时的测试。
export async function restoreAiWeights(
  outputDirectory = 'artifacts/cloudflare',
  source: AiWeightsSource = {
    url: process.env.QINGLAN_AI_WEIGHTS_URL,
    file: process.env.QINGLAN_AI_WEIGHTS_FILE,
    bytes: STRONG_AI_WEIGHTS.bytes,
    sha256: STRONG_AI_WEIGHTS.sha256,
  },
  download: (url: string) => Promise<Response> = downloadWeights,
): Promise<string> {
  let contents: Buffer;
  if (source.url) {
    const response = await download(source.url);
    if (response.status !== 200) throw new Error(`权重下载失败：HTTP ${response.status}`);
    contents = Buffer.from(await response.arrayBuffer());
  } else if (source.file) {
    contents = await readFile(source.file);
  } else {
    throw new Error(
      '尚未配置正式 Release 权重地址：请设置 QINGLAN_AI_WEIGHTS_URL；本地测试可设置 QINGLAN_AI_WEIGHTS_FILE',
    );
  }
  if (contents.byteLength !== source.bytes)
    throw new Error(`权重大小不符：${contents.byteLength} / ${source.bytes}`);
  if (createHash('sha256').update(contents).digest('hex') !== source.sha256)
    throw new Error('权重 SHA-256 校验失败');

  const directory = join(resolve(outputDirectory), 'ai');
  const destination = join(directory, 'weights-v1.bin');
  const temporary = join(directory, `.weights-v1-${randomUUID()}.tmp`);
  await mkdir(directory, { recursive: true });
  try {
    await writeFile(temporary, contents, { flag: 'wx' });
    await rename(temporary, destination);
  } finally {
    await rm(temporary, { force: true });
  }
  return destination;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const destination = await restoreAiWeights(process.argv[2]);
    console.log(`已恢复超强策略权重：${destination}（${STRONG_AI_WEIGHTS.bytes} 字节）`);
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
