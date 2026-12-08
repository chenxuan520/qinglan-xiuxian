import test from 'node:test';
import assert from 'node:assert/strict';
import { freshSave, parseSave, SAVE_SCHEMA } from '../../src/core/progress.ts';
import { savedDifficulty } from '../../src/core/life-mode.ts';

const make = () => freshSave('heaven', ['metal'], 'orthodox', () => 0.5);

test('历练难度随存档保存并在刷新后恢复', () => {
  const save = make();
  save.difficulty = 2;
  const restored = parseSave(JSON.stringify(save));
  assert.equal(restored.difficulty, 2);
  assert.equal(savedDifficulty(restored), 2);
});

test('极限模式读取旧难度时会抬到第二档下限', () => {
  const save = make();
  save.lifeMode = 'extreme';
  save.difficulty = 0;
  const restored = parseSave(JSON.stringify(save));
  assert.equal(restored.difficulty, 1);
  assert.equal(savedDifficulty(restored), 1);
});

test('旧档缺少难度字段时回落到最低可选难度', () => {
  const save = make();
  const raw = JSON.parse(JSON.stringify(save)) as Record<string, unknown>;
  delete raw.difficulty;
  const restored = parseSave(JSON.stringify(raw));
  assert.equal(restored.difficulty, 0);
});

test('新档默认难度为初入仙途并写入当前 schema', () => {
  const save = make();
  assert.equal(save.difficulty, 0);
  assert.equal(save.schema, SAVE_SCHEMA);
});
