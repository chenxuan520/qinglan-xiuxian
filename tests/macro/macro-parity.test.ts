import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { TREASURES } from '../../src/core/data.ts';
import { freshSave, realmCost, type SaveData } from '../../src/core/progress.ts';
import { CURIO_IDS } from '../../src/items/curio-data.ts';
import { useMedicine } from '../../src/items/medicine.ts';
import { prepareAuction } from '../../src/market/auction.ts';
import { SECTS } from '../../src/town/mortal-data.ts';
import {
  MACRO_NUM_ACTIONS,
  computeMacroLegalMask,
  createMacroCycleState,
} from '../../src/macro/macro-actions.ts';
import { createMacroActor } from '../../src/macro/macro-actor.ts';
import { MACRO_OBS_DIM, encodeMacroObservation } from '../../src/macro/macro-observation.ts';
import { decodeMacroWeights } from '../../src/macro/macro-weights.ts';

const REQUIRED = [
  'artifacts/ai-train/ai-macro-v1.bin',
  'artifacts/ai-train/macro/step3-macro-best.json',
  'artifacts/ai-train/macro/step3-macro-extreme-best.json',
  'scripts/ai-train/macro/actions.ts',
  'scripts/ai-train/macro/obs.ts',
  'scripts/ai-train/macro/model.ts',
];
const missing = REQUIRED.filter((p) => !existsSync(p));
const skipOption = missing.length ? { skip: `缺少本地训练/权重文件：${missing.join(', ')}` } : {};

const sha = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');

interface MacroScenario {
  name: string;
  build: () => { save: SaveData; cycle: ReturnType<typeof createMacroCycleState> };
}

function addRealmSteps(steps: number): number {
  let total = 0;
  for (let i = 0; i < steps; i++) total += realmCost(i);
  return total;
}

const scenarios: MacroScenario[] = [
  {
    name: '天灵根初入正道',
    build: () => {
      const save = freshSave('heaven', ['fire'], 'orthodox', () => 0.5);
      save.stones = 320;
      save.iron = 45;
      return { save, cycle: createMacroCycleState() };
    },
  },
  {
    name: '无灵根零资源极限开局',
    build: () => {
      const save = freshSave('none', [], 'demonic', () => 0.5);
      save.lifeMode = 'extreme';
      save.difficulty = 1;
      save.stones = 60;
      return { save, cycle: createMacroCycleState() };
    },
  },
  {
    name: '三灵根金丹携丹入宗',
    build: () => {
      const save = freshSave('triple', ['metal', 'wood', 'water'], 'dual', () => 0.5);
      save.unlocked = 3;
      save.completed = [0, 1, 2];
      save.cultivation = addRealmSteps(9);
      save.stones = 1800;
      save.iron = 160;
      save.training = { vitality: 4, power: 5, speed: 3 };
      save.forge[save.starter] = 4;
      save.medicine.bag['huanglong'] = 2;
      save.medicine.bag['yingxiang'] = 2;
      useMedicine(save, 'yingxiang');
      const cycle = createMacroCycleState();
      cycle.prepOps = 3;
      cycle.lastBattleWon = true;
      cycle.lastBattleStage = 2;
      return { save, cycle };
    },
  },
  {
    name: '五灵根化神在宗门与奇物',
    build: () => {
      const save = freshSave(
        'five',
        ['metal', 'wood', 'water', 'fire', 'earth'],
        'orthodox',
        () => 0.5,
      );
      save.unlocked = 5;
      save.completed = [0, 1, 2, 3, 4];
      save.cultivation = addRealmSteps(15);
      save.stones = 6500;
      save.iron = 420;
      save.artifacts = TREASURES.filter((t) => t.school === 'orthodox').map((t) => t.id);
      save.mortal.member = { id: SECTS[0].id, dues: 300, dueAt: 400 };
      save.mortal.mastery[SECTS[0].id] = 4;
      save.curios.bag[CURIO_IDS[0]] = 1;
      save.curios.bag[CURIO_IDS[1]] = 1;
      save.curios.acquired.push(CURIO_IDS[0], CURIO_IDS[1]);
      const cycle = createMacroCycleState();
      cycle.prepOps = 6;
      cycle.boughtIron = true;
      cycle.starterSwitched = true;
      return { save, cycle };
    },
  },
  {
    name: '炼虚一命极限冲刺终关',
    build: () => {
      const save = freshSave('variant', ['water'], 'demonic', () => 0.5);
      save.lifeMode = 'extreme';
      save.unlocked = 6;
      save.completed = [0, 1, 2, 3, 4, 5];
      save.difficulty = 2;
      save.cultivation = addRealmSteps(18);
      save.stones = 12000;
      save.iron = 600;
      save.training = { vitality: 8, power: 10, speed: 7 };
      save.forge[save.starter] = 8;
      prepareAuction(save, () => 0.5);
      const cycle = createMacroCycleState();
      cycle.prepOps = 15;
      cycle.consecutiveFails = 2;
      cycle.lastBattleStage = 6;
      return { save, cycle };
    },
  },
  {
    name: '双灵根周期末满操待出战',
    build: () => {
      const save = freshSave('dual', ['wood', 'fire'], 'dual', () => 0.5);
      save.unlocked = 4;
      save.completed = [0, 1, 2, 3];
      save.cultivation = addRealmSteps(12);
      save.stones = 3000;
      const cycle = createMacroCycleState();
      cycle.prepOps = 16;
      return { save, cycle };
    },
  },
];

for (const mode of ['normal', 'extreme'] as const) {
  test(
    `宏观 ${mode} 模式 179 掩码、1092 观测与 Actor logits 与原训练实现完全一致`,
    skipOption,
    async (t) => {
      const [refActions, refObs, refModel] = await Promise.all([
        import('../../scripts/ai-train/macro/actions.ts'),
        import('../../scripts/ai-train/macro/obs.ts'),
        import('../../scripts/ai-train/macro/model.ts'),
      ]);
      const rawBin = readFileSync('artifacts/ai-train/ai-macro-v1.bin');
      const before = sha(rawBin);
      const weights = await decodeMacroWeights(
        rawBin.buffer.slice(bufOffset(rawBin), bufOffset(rawBin) + rawBin.byteLength),
      );
      const ckptPath =
        mode === 'normal'
          ? 'artifacts/ai-train/macro/step3-macro-best.json'
          : 'artifacts/ai-train/macro/step3-macro-extreme-best.json';
      const refWeights = refModel.loadMacroCheckpoint(ckptPath).weights;
      const browserActor = createMacroActor(mode === 'normal' ? weights.normal : weights.extreme);
      const refSc = refModel.createMacroScratch();

      const obs = new Float32Array(MACRO_OBS_DIM);
      const refObsBuf = new Float32Array(MACRO_OBS_DIM);
      const mask = new Uint8Array(MACRO_NUM_ACTIONS);
      const refMask = new Uint8Array(MACRO_NUM_ACTIONS);
      let maxObsError = 0;
      let maxLogitError = 0;

      for (const sc of scenarios) {
        const { save, cycle } = sc.build();
        save.lifeMode = mode;
        if (mode === 'extreme' && save.difficulty === 0) save.difficulty = 1;

        const simSaveA = structuredClone(save);
        const simCycleA = structuredClone(cycle);
        const simSaveB = structuredClone(save);
        const simCycleB = structuredClone(cycle);

        computeMacroLegalMask(simSaveA, simCycleA, mask);
        refActions.computeMacroLegalMask(simSaveB, simCycleB, refMask);
        assert.deepEqual(mask, refMask, `${sc.name} legal mask`);

        encodeMacroObservation(simSaveA, simCycleA, mask, obs);
        refObs.encodeMacroObservation(simSaveB, simCycleB, refMask, refObsBuf);
        for (let i = 0; i < MACRO_OBS_DIM; i++) {
          const diff = Math.abs(obs[i] - refObsBuf[i]);
          maxObsError = Math.max(maxObsError, diff);
          assert.ok(diff < 1e-6, `${sc.name} obs[${i}]: ${obs[i]} vs ${refObsBuf[i]}`);
        }

        const logits = browserActor(obs, mask);
        const refOut = refModel.forwardMacroSingle(
          refWeights,
          refObsBuf,
          0,
          refMask,
          0,
          refSc,
          true,
        );
        const rankedA: number[] = [];
        const rankedB: number[] = [];
        for (let a = 0; a < MACRO_NUM_ACTIONS; a++) {
          if (mask[a] !== 1) {
            assert.equal(logits[a], -1e9);
            continue;
          }
          const err = Math.abs(logits[a] - refOut.logits[a]);
          maxLogitError = Math.max(maxLogitError, err);
          assert.ok(err < 1e-5, `${sc.name} action ${a}: ${logits[a]} vs ${refOut.logits[a]}`);
          rankedA.push(a);
          rankedB.push(a);
        }
        rankedA.sort((x, y) => logits[y] - logits[x] || x - y);
        rankedB.sort((x, y) => refOut.logits[y] - refOut.logits[x] || x - y);
        assert.deepEqual(rankedA.slice(0, 3), rankedB.slice(0, 3), `${sc.name} Top-3 排序`);
      }

      assert.equal(sha(rawBin), before, '前向计算不得篡改权重');
      t.diagnostic(`${mode}: maxObsErr=${maxObsError}, maxLogitErr=${maxLogitError}`);
    },
  );
}

function bufOffset(b: Buffer) {
  return b.byteOffset;
}
