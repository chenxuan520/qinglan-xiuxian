import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { restoreMacroWeights } from '../../../scripts/assets/restore-ai-weights.ts';

function sha256(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
}

function makeTempDir(): string {
  return mkdtempSync(join(tmpdir(), 'qinglan-macro-restore-'));
}

test('restoreMacroWeights 缺地址时明确失败并提示宏观环境变量', async () => {
  const dir = makeTempDir();
  try {
    await assert.rejects(
      restoreMacroWeights(dir, { bytes: 8, sha256: '00'.repeat(32) }),
      /QINGLAN_MACRO_AI_WEIGHTS_URL.*QINGLAN_MACRO_AI_WEIGHTS_FILE/,
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('restoreMacroWeights 从本地文件与下载链接原子写入并校验大小和 SHA-256', async () => {
  const dir = makeTempDir();
  const payload = Buffer.from('QLMC-macro-test-bytes');
  const sourceFile = join(dir, 'src-macro.bin');
  writeFileSync(sourceFile, payload);
  try {
    const dest = await restoreMacroWeights(dir, {
      file: sourceFile,
      bytes: payload.length,
      sha256: sha256(payload),
    });
    assert.equal(dest, join(dir, 'ai', 'macro-v1.bin'));
    assert.deepEqual(readFileSync(dest), payload);
    assert.deepEqual(readdirSync(join(dir, 'ai')), ['macro-v1.bin']);

    const updated = Buffer.from('QLMC-macro-updated!');
    await restoreMacroWeights(
      dir,
      {
        url: 'https://example.invalid/macro-v1.bin',
        bytes: updated.length,
        sha256: sha256(updated),
      },
      async () => new Response(updated, { status: 200 }),
    );
    assert.deepEqual(readFileSync(dest), updated);

    await assert.rejects(
      restoreMacroWeights(
        dir,
        {
          url: 'https://example.invalid/macro-v1.bin',
          bytes: updated.length,
          sha256: 'ff'.repeat(32),
        },
        async () => new Response(updated, { status: 200 }),
      ),
      /SHA-256/,
    );
    assert.deepEqual(readFileSync(dest), updated);

    await assert.rejects(
      restoreMacroWeights(
        dir,
        {
          url: 'https://example.invalid/macro-v1.bin',
          bytes: updated.length,
          sha256: sha256(updated),
        },
        async () => new Response(updated, { status: 503 }),
      ),
      /HTTP 503/,
    );
    assert.deepEqual(readFileSync(dest), updated);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
