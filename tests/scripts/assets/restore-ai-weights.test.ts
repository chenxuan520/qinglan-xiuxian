import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { restoreAiWeights } from '../../../scripts/assets/restore-ai-weights.ts';

const contents = Buffer.from('verified weights fixture');
const source = {
  url: 'https://weights.test/weights-v1.bin',
  bytes: contents.length,
  sha256: createHash('sha256').update(contents).digest('hex'),
};
const validDownload = async (url: string) => {
  assert.equal(url, source.url);
  return new Response(contents);
};

test('权重验证通过后原子替换 ai 文件，保留离线清单', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'qinglan-weights-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const ai = join(directory, 'ai');
  await mkdir(ai);
  await writeFile(join(directory, 'offline-manifest.json'), 'unchanged manifest');
  await writeFile(join(ai, 'weights-v1.bin'), 'old weights');
  const destination = await restoreAiWeights(directory, source, validDownload);
  assert.equal(destination, join(ai, 'weights-v1.bin'));
  assert.deepEqual(await readFile(destination), contents);
  assert.deepEqual(await readdir(ai), ['weights-v1.bin']);
  assert.equal(
    await readFile(join(directory, 'offline-manifest.json'), 'utf8'),
    'unchanged manifest',
  );
});

for (const [label, download, message] of [
  ['HTTP 失败', async () => new Response('unavailable', { status: 503 }), /HTTP 503/],
  ['分段响应', async () => new Response(contents, { status: 206 }), /HTTP 206/],
  ['长度错误', async () => new Response('truncated'), /大小不符/],
  ['SHA 错误', async () => new Response(Buffer.alloc(contents.length)), /SHA-256/],
  [
    '网络失败',
    async () => {
      throw new Error('network unavailable');
    },
    /network unavailable/,
  ],
  [
    '读取中断',
    async () =>
      new Response(
        new ReadableStream({
          start(controller) {
            controller.error(new Error('connection interrupted'));
          },
        }),
      ),
    /connection interrupted/,
  ],
] as const) {
  test(`权重${label}时保留已有文件且不留下临时文件`, async (t) => {
    const directory = await mkdtemp(join(tmpdir(), 'qinglan-weights-'));
    t.after(() => rm(directory, { recursive: true, force: true }));
    const ai = join(directory, 'ai');
    await mkdir(ai);
    await writeFile(join(ai, 'weights-v1.bin'), 'old weights');
    await assert.rejects(restoreAiWeights(directory, source, download), message);
    assert.equal(await readFile(join(ai, 'weights-v1.bin'), 'utf8'), 'old weights');
    assert.deepEqual(await readdir(ai), ['weights-v1.bin']);
  });
}

test('本地文件回退经过相同大小和 SHA 校验，配置 URL 时优先下载', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'qinglan-weights-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const file = join(directory, 'fixture.bin');
  await writeFile(file, contents);
  const local = { ...source, url: undefined, file };
  const destination = await restoreAiWeights(directory, local);
  assert.deepEqual(await readFile(destination), contents);
  await writeFile(file, Buffer.alloc(contents.length));
  await assert.rejects(restoreAiWeights(directory, local), /SHA-256/);
  await writeFile(file, 'truncated');
  await assert.rejects(restoreAiWeights(directory, local), /大小不符/);
  assert.deepEqual(await readFile(destination), contents);
  await restoreAiWeights(directory, { ...source, file }, validDownload);
});

test('未配置正式地址时明确报错，不猜测 Release URL', async () => {
  await assert.rejects(
    restoreAiWeights('unused-output', { ...source, url: undefined }),
    /正式 Release.*QINGLAN_AI_WEIGHTS_URL.*QINGLAN_AI_WEIGHTS_FILE/,
  );
});

test('原子替换失败时清除临时文件并保留原目标', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'qinglan-weights-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const ai = join(directory, 'ai');
  const destination = join(ai, 'weights-v1.bin');
  await mkdir(destination, { recursive: true });
  await writeFile(join(destination, 'sentinel'), 'keep');
  await assert.rejects(restoreAiWeights(directory, source, validDownload), /EISDIR/);
  assert.equal(await readFile(join(destination, 'sentinel'), 'utf8'), 'keep');
  assert.deepEqual(await readdir(ai), ['weights-v1.bin']);
});

test('真实 curl 跟随重定向，且只接受最终 HTTP 200', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'qinglan-weights-curl-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const server = createServer((request, response) => {
    if (request.url === '/redirect') {
      response.writeHead(302, { Location: '/weights' });
      response.end();
    } else {
      response.writeHead(request.url === '/partial' ? 206 : 200);
      response.end(contents);
    }
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise<void>((resolve) => server.close(() => resolve())));
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  const url = `http://127.0.0.1:${address.port}`;
  const destination = await restoreAiWeights(directory, { ...source, url: `${url}/redirect` });
  assert.deepEqual(await readFile(destination), contents);
  await assert.rejects(
    restoreAiWeights(directory, { ...source, url: `${url}/partial` }),
    /HTTP 206/,
  );
  assert.deepEqual(await readFile(destination), contents);
});
