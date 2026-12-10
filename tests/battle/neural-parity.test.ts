import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { Game } from '../../src/battle/game.ts';
import type { Choice } from '../../src/battle/game.ts';
import { bossSkills } from '../../src/battle/boss-skills.ts';
import { battleViewport } from '../../src/battle/view-scale.ts';
import { freshSave, realmCost } from '../../src/core/progress.ts';
import { TREASURES } from '../../src/core/data.ts';
import type { CultivationPath, WeaponKind } from '../../src/core/data.ts';
import { createStrongAutoplay } from '../../src/battle/neural-autoplay.ts';
import { createMovementActor } from '../../src/battle/neural-movement-actor.ts';
import { createChoiceActor } from '../../src/battle/neural-choice-actor.ts';
import { OBS_DIM, encodeObservation, actionToVector } from '../../src/battle/neural-observation.ts';
import {
  CHOICE_OBS_DIM,
  encodeChoiceObservation,
} from '../../src/battle/neural-choice-observation.ts';
import { decodeStrongWeights } from '../../src/battle/neural-weights.ts';

// 原始训练目录和冻结 JSON 是私有本地对照物，不是干净 checkout 的运行依赖。
const local = (path: string) => new URL(`../../${path}`, import.meta.url);
const paths = {
  movementModel: local('scripts/ai-train/model.ts'),
  movementObs: local('scripts/ai-train/observation.ts'),
  choiceModel: local('scripts/ai-train/choice/model.ts'),
  choiceObs: local('scripts/ai-train/choice/obs.ts'),
  movementJson: local('artifacts/ai-train/step1-movement-best.json'),
  choiceJson: local('artifacts/ai-train/choice/step2-choice-best.json'),
  binary: local('artifacts/ai-train/ai-weights-v1.bin'),
};
const missing = Object.values(paths).filter((path) => !existsSync(path));
const options = {
  skip: missing.length > 0 && `缺少私有本地对照物：${missing.map((p) => p.pathname).join(', ')}`,
};
const sha = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');

async function reference() {
  const [movementModel, movementObs, choiceModel, choiceObs] = await Promise.all([
    import(paths.movementModel.href),
    import(paths.movementObs.href),
    import(paths.choiceModel.href),
    import(paths.choiceObs.href),
  ]);
  const movementJson = readFileSync(paths.movementJson);
  const choiceJson = readFileSync(paths.choiceJson);
  assert.equal(
    sha(movementJson),
    '7953c4e609c88157feda653f96494a3cf41edf05a15e7597764137ac160a5fe9',
  );
  assert.equal(sha(choiceJson), '5f58ad3c9221cf21848a4318293305c18668607c055fbd191ea4633324592210');
  const movementWeights = Float64Array.from(JSON.parse(movementJson.toString()).weights);
  const choiceWeights = Float64Array.from(JSON.parse(choiceJson.toString()).weights);
  const bytes = readFileSync(paths.binary);
  const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
  const weights = await decodeStrongWeights(buffer);
  assert.deepEqual(Array.from(weights.movement), Array.from(movementWeights.subarray(0, 44386)));
  assert.deepEqual(Array.from(weights.choice), Array.from(choiceWeights.subarray(0, 56034)));
  return {
    movementModel,
    movementObs,
    choiceModel,
    choiceObs,
    movementWeights,
    choiceWeights,
    weights,
    buffer,
  };
}

interface Scenario {
  stage: number;
  path: CultivationPath;
  bossStage?: number;
  forge?: boolean;
  phone?: boolean;
}

function scenarioGame(scenario: Scenario, seed: number) {
  let state = seed;
  const rng = () => (state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 4294967296;
  const { stage, path } = scenario;
  const save = freshSave('dual', ['metal', 'water'], path, rng);
  save.unlocked = stage;
  save.completed = Array.from({ length: stage }, (_, i) => i);
  save.cultivation = Array.from({ length: stage === 6 ? 21 : stage * 3 }, (_, i) =>
    realmCost(i),
  ).reduce((a, b) => a + b, 0);
  save.artifacts = TREASURES.filter((t) => path === 'dual' || t.school === path).map((t) => t.id);
  const weapons: WeaponKind[] =
    path === 'orthodox'
      ? ['sword', 'ice', 'orbit']
      : path === 'demonic'
        ? ['fire', 'skull', 'scythe']
        : ['sword', 'skull', 'ice'];
  save.starter = weapons[0];
  if (scenario.forge) {
    save.forge[weapons[1]] = 10;
    save.forge[path === 'orthodox' ? 'arrow' : 'bloodpool'] = 9;
    save.training = { vitality: 5, power: 8, speed: 3 };
  }
  const g = new Game(save, stage, seed % 3, rng, path, rng);
  g.viewport = scenario.phone ? battleViewport(390, 844) : battleViewport(1365, 900);
  const take = (choice: Choice) => {
    g.state = 'upgrade';
    g.choices = [choice];
    assert.equal(g.choose(0), true);
  };
  // 用真实 choose 建立合法构筑，让功法的血量副作用也走游戏实现。
  weapons.forEach((id, index) => {
    const target = [6, 4, 2][index];
    for (let level = index === 0 ? 2 : 1; level <= target; level++)
      take({ type: 'weapon', id, level });
  });
  const passives =
    path === 'orthodox'
      ? { haste: 5, guard: 2 }
      : path === 'demonic'
        ? { blood: 5, frenzy: 2 }
        : { haste: 5, guard: 2, blood: 3, frenzy: 2 };
  for (const [id, target] of Object.entries(passives)) {
    for (let level = 1; level <= target; level++) take({ type: 'passive', id, level });
  }
  g.level = 35 + stage * 5;
  g.player.hp = g.player.maxHp * 0.63;
  g.time = stage === 6 ? 400 : g.stageDuration;
  g.bossSpawned = true;
  if (stage === 6) {
    g.trialBossesSpawned = 7;
    g.trialBossesDefeated = 6;
    g.nextTrialBossAt = 99999;
  }
  const bossStage = scenario.bossStage ?? stage;
  const boss = g.spawnEnemy(10, false, true, { x: 240, y: -70 }, bossStage);
  boss.hp = boss.maxHp * 0.49;
  for (let i = 0; i < 8; i++) {
    const angle = (i * Math.PI) / 4;
    g.spawnEnemy(i % 3, i % 2 === 0, false, { x: Math.cos(angle) * 210, y: Math.sin(angle) * 190 });
  }
  for (const [index, kind] of (['xp', 'heal', 'chest', 'magnet', 'iron'] as const).entries()) {
    g.pickups.push({ x: 60 + index * 32, y: -90 + index * 43, kind, value: 15, pull: false });
  }
  return { g, boss, bossStage };
}

const groups: [string, Scenario[]][] = [
  [
    '主线六境与正魔三路线',
    Array.from({ length: 6 }, (_, stage) =>
      (['orthodox', 'demonic', 'dual'] as const).map((path, i) => ({
        stage,
        path,
        phone: i % 2 === 0,
      })),
    ).flat(),
  ],
  [
    '终关六位旧王及仙尊',
    Array.from({ length: 7 }, (_, bossStage) => ({
      stage: 6,
      bossStage,
      path: 'dual',
      phone: bossStage % 2 === 0,
    })),
  ],
  [
    '偏科高锻造与未持有高锻造法宝',
    (['orthodox', 'demonic', 'dual'] as const).map((path, i) => ({
      stage: i + 2,
      path,
      forge: true,
      phone: i === 1,
    })),
  ],
  [
    '正魔兼修互济与后期选技',
    [0, 3, 6].map((stage) => ({ stage, path: 'dual', forge: true, phone: true })),
  ],
];

for (const [name, scenarios] of groups) {
  test(`${name}：真实 Game 观测逐值相等，logits 误差 <1e-6，决策 100% 一致`, options, async (t) => {
    const ref = await reference();
    const before = sha(new Uint8Array(ref.buffer));
    const movementActor = createMovementActor(ref.weights.movement);
    const choiceActor = createChoiceActor(ref.weights.choice);
    const movementSc = ref.movementModel.createForwardScratch();
    const choiceSc = ref.choiceModel.createChoiceScratch();
    const obs = new Float32Array(OBS_DIM);
    const originalObs = new Float32Array(OBS_DIM);
    const choices = new Float32Array(CHOICE_OBS_DIM);
    const originalChoices = new Float32Array(CHOICE_OBS_DIM);
    let maxError = 0;
    let movementDecisions = 0;
    let choiceDecisions = 0;
    const compareLogits = (actual: Float64Array, expected: Float64Array) => {
      assert.equal(actual.length, expected.length);
      for (let i = 0; i < actual.length; i++) {
        assert.ok(Number.isFinite(actual[i]));
        const error = Math.abs(actual[i] - expected[i]);
        maxError = Math.max(maxError, error);
        assert.ok(error < 1e-6, `logit ${i}: ${actual[i]} / ${expected[i]}`);
      }
    };
    for (const [index, scenario] of scenarios.entries()) {
      const { g, boss, bossStage } = scenarioGame(scenario, 20261210 + index * 997);
      const policy = createStrongAutoplay(ref.weights);
      let prevAction = 16;
      for (let sample = 0; sample < 12; sample++) {
        // 招式由真实战斗方法生成，再推进实际帧，覆盖预警、曲线弹、地面阵与剑路。
        boss.skillStep = sample % bossSkills(bossStage, g.isFinalTrial).length;
        boss.bossSkillQueue = bossSkills(bossStage, g.isFinalTrial)
          .map((_, i) => i)
          .filter((i) => i !== boss.skillStep);
        g.castBossSkill(boss, -1, 0);
        encodeObservation(g, prevAction, obs);
        ref.movementObs.encodeObservation(g, prevAction, originalObs);
        assert.deepEqual(obs, originalObs);
        const originalMove = ref.movementModel.forwardSingle(
          ref.movementWeights,
          originalObs,
          0,
          movementSc,
          true,
        );
        compareLogits(movementActor(obs), originalMove.logits);
        const action = ref.movementModel.argmaxAction(originalMove.logits);
        assert.deepEqual(policy.input(g), ref.movementObs.actionToVector(action));
        assert.deepEqual(actionToVector(action), ref.movementObs.actionToVector(action));
        prevAction = action;
        movementDecisions++;

        g.state = 'upgrade';
        g.choices = g.makeChoices();
        g.rerolls = sample % 4;
        const encoded = encodeChoiceObservation(g, choices);
        const originalEncoded = ref.choiceObs.encodeChoiceObservation(g, originalChoices);
        assert.deepEqual(encoded, originalEncoded);
        const originalChoice = ref.choiceModel.forwardChoiceSingle(
          ref.choiceWeights,
          originalChoices,
          0,
          encoded.numCards,
          encoded.canReroll,
          choiceSc,
          true,
        );
        compareLogits(
          choiceActor(choices, encoded.numCards, encoded.canReroll),
          originalChoice.logits,
        );
        const selected = ref.choiceModel.argmaxMaskedAction(
          originalChoice.logits,
          encoded.numCards,
          encoded.canReroll,
        );
        assert.deepEqual(policy.choice(g), {
          index: selected === 3 ? 0 : selected,
          reroll: selected === 3,
        });
        choiceDecisions++;
        if (selected === 3) {
          assert.equal(g.reroll(), true);
          assert.equal(g.choose(0), true);
        } else {
          assert.equal(g.choose(selected), true);
        }
        g.input = actionToVector(action);
        g.update(1 / 60);
        if (sample === 5) {
          policy.reset();
          prevAction = 16;
        }
      }
    }
    assert.equal(movementDecisions, scenarios.length * 12);
    assert.equal(choiceDecisions, scenarios.length * 12);
    assert.equal(sha(new Uint8Array(ref.buffer)), before, '前向计算不得改写冻结权重');
    t.diagnostic(
      `max logits error=${maxError}; 走位 ${movementDecisions}/${movementDecisions}; 选技 ${choiceDecisions}/${choiceDecisions}`,
    );
  });
}
