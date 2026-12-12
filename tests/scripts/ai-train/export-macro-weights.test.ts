import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { MACRO_AI_WEIGHTS as spec } from '../../../src/macro/macro-ai-weights.ts';
import { encodeMacroWeights } from '../../../scripts/ai-train/export-macro-weights.ts';

function sampleCheckpoint(paramCount: number, seedOffset = 0) {
  return {
    paramCount,
    weights: Array.from({ length: paramCount }, (_, i) =>
      Math.fround(Math.sin((i + seedOffset) * 0.7)),
    ),
  };
}

test('宏观权重导出裁去 Critic，保留无损 Float32 Actor 与 QLMC 头', () => {
  const normal = sampleCheckpoint(86694, 0);
  const extreme = sampleCheckpoint(86694, 13);
  const buffer = encodeMacroWeights(normal, extreme);

  assert.equal(buffer.length, spec.bytes);
  assert.equal(buffer.toString('ascii', 0, 4), 'QLMC');
  assert.equal(buffer.readUInt32LE(4), spec.version);
  assert.equal(buffer.readUInt32LE(8), spec.normalCount);
  assert.equal(buffer.readUInt32LE(12), spec.extremeCount);

  for (let i = 0; i < spec.normalCount; i++) {
    assert.ok(Object.is(buffer.readFloatLE(16 + i * 4), normal.weights[i]));
  }
  const extremeOff = 16 + spec.normalCount * 4;
  for (let i = 0; i < spec.extremeCount; i++) {
    assert.ok(Object.is(buffer.readFloatLE(extremeOff + i * 4), extreme.weights[i]));
  }
});

test('宏观权重导出拒绝错误长度、非有限数及无法无损 Float32 的数值', () => {
  const normal = sampleCheckpoint(86694, 1);
  const extreme = sampleCheckpoint(86694, 2);

  assert.throws(
    () => encodeMacroWeights({ paramCount: 86694, weights: normal.weights.slice(0, 10) }, extreme),
    /权重长度不符/,
  );

  const nonFinite = structuredClone(normal);
  nonFinite.weights[5] = Infinity;
  assert.throws(() => encodeMacroWeights(nonFinite, extreme), /不是有限数值/);

  const lossy = structuredClone(extreme);
  lossy.weights[10] = 0.1; // 0.1 IEEE-754 double !== Math.fround(0.1)
  assert.throws(() => encodeMacroWeights(normal, lossy), /无法无损转换为 Float32/);
});

test(
  '若本地冻结检查点与导出二进制均存在，则字节和 SHA-256 完全吻合',
  {
    skip:
      !(
        existsSync('artifacts/ai-train/macro/step3-macro-best.json') &&
        existsSync('artifacts/ai-train/macro/step3-macro-extreme-best.json') &&
        existsSync('artifacts/ai-train/ai-macro-v1.bin')
      ) && '缺少本地冻结检查点或 ai-macro-v1.bin',
  },
  () => {
    const normal = JSON.parse(
      readFileSync('artifacts/ai-train/macro/step3-macro-best.json', 'utf8'),
    );
    const extreme = JSON.parse(
      readFileSync('artifacts/ai-train/macro/step3-macro-extreme-best.json', 'utf8'),
    );
    const encoded = encodeMacroWeights(normal, extreme);
    const actualSha = createHash('sha256').update(encoded).digest('hex');
    assert.equal(actualSha, spec.sha256);
    assert.deepEqual(readFileSync('artifacts/ai-train/ai-macro-v1.bin'), encoded);
  },
);
