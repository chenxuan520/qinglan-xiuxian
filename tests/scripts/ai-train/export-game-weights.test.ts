import assert from 'node:assert/strict';
import test from 'node:test';
import { encodeGameWeights } from '../../../scripts/ai-train/export-game-weights.ts';
import { STRONG_AI_WEIGHTS } from '../../../src/battle/strong-ai-weights.ts';

function checkpoints() {
  return [
    { paramCount: 61683, weights: Array(61683).fill(0) as number[] },
    { paramCount: 82291, weights: Array(82291).fill(0) as number[] },
  ] as const;
}

test('导出固定 QLAI v1 头和两个小端 Actor，裁去 Critic 且保留原值', () => {
  const [step1, step2] = checkpoints();
  step1.weights[0] = 1.5;
  step1.weights[44385] = -2.25;
  step1.weights[44386] = 99;
  step2.weights[0] = -0;
  step2.weights[56033] = 0.125;
  step2.weights[56034] = 88;
  const contents = encodeGameWeights(step1, step2);
  assert.equal(contents.length, 401696);
  assert.equal(contents.length, STRONG_AI_WEIGHTS.bytes);
  assert.equal(contents.subarray(0, 16).toString('hex'), '514c41490100000062ad0000e2da0000');
  assert.equal(contents.subarray(16, 20).toString('hex'), '0000c03f');
  let offset = 16;
  for (const [checkpoint, actorCount] of [
    [step1, 44386],
    [step2, 56034],
  ] as const) {
    for (let i = 0; i < actorCount; i++, offset += 4)
      assert.ok(Object.is(contents.readFloatLE(offset), checkpoint.weights[i]));
  }
  assert.equal(offset, contents.length);
});

for (const index of [0, 1]) {
  test(`Step${index + 1} 拒绝缺失或错误长度，不悄悄截断异常输入`, () => {
    const inputs = checkpoints();
    const original = inputs[index];
    for (const malformed of [
      null,
      {},
      { ...original, paramCount: original.paramCount - 1 },
      { ...original, weights: original.weights.slice(1) },
      { ...original, weights: [...original.weights, 0] },
    ]) {
      const args = [...inputs];
      args[index] = malformed as typeof original;
      assert.throws(() => encodeGameWeights(args[0], args[1]), /权重长度不符/);
    }
  });

  test(`Step${index + 1} 拒绝非数值、非有限值及任何 Float32 精度损失`, () => {
    const inputs = checkpoints();
    for (const value of [null, '1', NaN, Infinity, -Infinity, 0.1, 1e40, 1e-50]) {
      inputs[index].weights[0] = value as number;
      assert.throws(
        () => encodeGameWeights(inputs[0], inputs[1]),
        /不是有限数值|无法无损转换为 Float32/,
      );
    }
  });

  test(`Step${index + 1} 裁去 Critic 前也校验其原始数字`, () => {
    const inputs = checkpoints();
    inputs[index].weights[inputs[index].paramCount - 1] = 0.1;
    assert.throws(() => encodeGameWeights(inputs[0], inputs[1]), /无法无损转换为 Float32/);
  });
}
