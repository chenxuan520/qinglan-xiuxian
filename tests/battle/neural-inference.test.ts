import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { Game } from '../../src/battle/game.ts';
import { freshSave } from '../../src/core/progress.ts';
import { createStrongAutoplay } from '../../src/battle/neural-autoplay.ts';
import { CHOICE_ACTOR_COUNT, createChoiceActor } from '../../src/battle/neural-choice-actor.ts';
import {
  MOVEMENT_ACTOR_COUNT,
  createMovementActor,
} from '../../src/battle/neural-movement-actor.ts';
import { CHOICE_OBS_DIM } from '../../src/battle/neural-choice-observation.ts';
import { OBS_DIM, actionToVector } from '../../src/battle/neural-observation.ts';

const deterministicWeights = (n: number) =>
  Float32Array.from({ length: n }, (_, i) => Math.sin(i * 1.71) * 0.035);
const deterministicObs = (n: number) =>
  Float32Array.from({ length: n }, (_, i) => Math.cos(i * 0.37) * 0.7);
const hash = (values: Float32Array) =>
  createHash('sha256').update(new Uint8Array(values.buffer)).digest('hex');
const game = () =>
  new Game(
    freshSave('dual', ['metal', 'water'], 'dual', () => 0.5),
    0,
    0,
    () => 0.5,
  );

function close(actual: ArrayLike<number>, expected: number[]) {
  assert.equal(actual.length, expected.length);
  for (let i = 0; i < actual.length; i++) {
    assert.ok(Math.abs(actual[i] - expected[i]) < 1e-12, `${i}: ${actual[i]} / ${expected[i]}`);
  }
}

test('确定性走位 Actor 对照原始前向快照，复用输出且不修改权重', () => {
  assert.equal(OBS_DIM, 576);
  assert.equal(MOVEMENT_ACTOR_COUNT, 44386);
  const weights = deterministicWeights(MOVEMENT_ACTOR_COUNT);
  const before = hash(weights);
  const actor = createMovementActor(weights);
  const obs = deterministicObs(OBS_DIM);
  // 由冻结时原 model.ts forwardSingle(skipValue=true) 独立产生，无私有文件依赖。
  const logits = actor(obs);
  close(
    logits,
    [
      0.04844908853645278, 0.048416812916567784, 0.048413933422578215, 0.04843474516542948,
      0.04844500983767465, 0.04845164515756639, 0.0484469711947204, 0.048418776756911044,
      0.048402080114862016, 0.04839480936491868, 0.048402490671659165, 0.048426583246950226,
      0.04844940194197082, 0.04845913588434516, 0.04847620368702974, 0.04847076780395454,
      -0.044440874344088006,
    ],
  );
  assert.equal(actor(obs), logits);
  assert.equal(hash(weights), before);
  const rotated = new Float32Array(OBS_DIM);
  for (let s = 0; s < 16; s++) rotated.set(obs.subarray(s * 36, (s + 1) * 36), ((s + 5) % 16) * 36);
  const base = Array.from(logits);
  const rotatedLogits = actor(rotated);
  for (let s = 0; s < 16; s++) assert.ok(Math.abs(rotatedLogits[(s + 5) % 16] - base[s]) < 1e-12);
  assert.ok(Math.abs(rotatedLogits[16] - base[16]) < 1e-12);
});

test('确定性选技 Actor 保持卡片置换等变、合法动作掩码和原始前向快照', () => {
  assert.equal(CHOICE_OBS_DIM, 474);
  assert.equal(CHOICE_ACTOR_COUNT, 56034);
  const weights = deterministicWeights(CHOICE_ACTOR_COUNT);
  const before = hash(weights);
  const actor = createChoiceActor(weights);
  const obs = deterministicObs(CHOICE_OBS_DIM);
  const logits = actor(obs, 3, true);
  close(
    logits,
    [0.03448812143019143, 0.034487928097606785, 0.034488171442803646, -0.016086112522568474],
  );
  const base = Array.from(logits);
  const swapped = obs.slice();
  swapped.set(obs.subarray(174, 274), 374);
  swapped.set(obs.subarray(374, 474), 174);
  close(actor(swapped, 3, true), [base[2], base[1], base[0], base[3]]);
  assert.equal(actor(obs, 1, false), logits);
  assert.deepEqual(Array.from(logits.subarray(1)), [-1e9, -1e9, -1e9]);
  assert.deepEqual(Array.from(actor(obs, 0, false)), [-1e9, -1e9, -1e9, -1e9]);
  assert.equal(hash(weights), before);
});

test('非法维度和非有限观测、权重被拒绝', () => {
  assert.throws(() => createMovementActor(new Float32Array(3)));
  assert.throws(() => createChoiceActor(new Float32Array(3)));
  const invalid = new Float32Array(MOVEMENT_ACTOR_COUNT);
  invalid[7] = NaN;
  assert.throws(() => createMovementActor(invalid));
  const movement = createMovementActor(new Float32Array(MOVEMENT_ACTOR_COUNT));
  const choice = createChoiceActor(new Float32Array(CHOICE_ACTOR_COUNT));
  assert.throws(() => movement(new Float32Array(575)));
  assert.throws(() => movement(new Float32Array(576).fill(Infinity)));
  assert.throws(() => choice(new Float32Array(473), 3, true));
  assert.throws(() => choice(new Float32Array(474).fill(NaN), 3, true));
  assert.throws(() => choice(new Float32Array(474), NaN, true));
});

test('前一动作属于各实例，reset 恢复等待 16；同分取第一个合法动作', () => {
  const movement = new Float32Array(MOVEMENT_ACTOR_COUNT);
  // 仅把上一动作通道透传到负向走位头：初始选 0，随后避开前一方向选 1。
  movement[36 + 22] = 1;
  movement[23456 + 96] = 1;
  movement[44288] = -1;
  movement[44385] = -2;
  const weights = { movement, choice: new Float32Array(CHOICE_ACTOR_COUNT) };
  const a = createStrongAutoplay(weights);
  const b = createStrongAutoplay(weights);
  const g = game();
  assert.deepEqual(a.input(g), actionToVector(0));
  assert.deepEqual(a.input(g), actionToVector(1));
  assert.deepEqual(b.input(g), actionToVector(0));
  a.reset();
  assert.deepEqual(a.input(g), actionToVector(0));
  g.choices = g.makeChoices();
  assert.deepEqual(a.choice(g), { index: 0, reroll: false });
  weights.choice[CHOICE_ACTOR_COUNT - 1] = 1;
  assert.deepEqual(a.choice(g), { index: 0, reroll: true });
  g.rerolls = 0;
  assert.deepEqual(a.choice(g), { index: 0, reroll: false });
});

test('推理异常、非有限 logits 和空选技返回 null，供入口回退', () => {
  const weights = {
    movement: new Float32Array(MOVEMENT_ACTOR_COUNT),
    choice: new Float32Array(CHOICE_ACTOR_COUNT),
  };
  const policy = createStrongAutoplay(weights);
  const g = game();
  assert.equal(policy.choice(g), null);
  assert.equal(policy.input({} as Game), null);
  assert.equal(policy.choice({} as Game), null);
  g.choices = g.makeChoices();
  g.player.hp = NaN;
  assert.equal(policy.input(g), null);
  assert.equal(policy.choice(g), null);
  g.player.hp = g.player.maxHp;
  // 故障注入使用测试持有的缓冲区，生产单例不暴露权重。
  weights.movement[44336] = Infinity;
  weights.choice[41440] = NaN;
  assert.equal(policy.input(g), null);
  assert.equal(policy.choice(g), null);
});
