import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { Game } from '../../../src/battle/game.ts';
import { forgeDamageBonus, freshSave, realmCost } from '../../../src/core/progress.ts';
import {
  CHOICE_LAYER_SLICES,
  CHOICE_PARAM_COUNT,
  argmaxMaskedAction,
  createChoiceScratch,
  forwardChoiceSingle,
  initChoiceWeights,
  ppoChoiceMinibatchGrad,
} from './model.ts';
import {
  CARD_DIM,
  CHOICE_OBS_DIM,
  GLOBAL_DIM,
  NUM_ACTIONS,
  TREASURE_INDEX,
  encodeChoiceObservation,
} from './obs.ts';

function makeRng(seed: number) {
  let s = seed >>> 0 || 1;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function checkFiniteDiffGradients(): void {
  const rand = makeRng(424242);
  const w = Float64Array.from(initChoiceWeights(1337));
  for (let i = 0; i < CHOICE_PARAM_COUNT; i++) {
    if (w[i] === 0) w[i] = (rand() - 0.5) * 0.2;
  }

  // Mix numCards = 3/2/1 and canReroll = true/false across the minibatch
  const N = 8;
  const obs = new Float64Array(N * CHOICE_OBS_DIM);
  for (let i = 0; i < obs.length; i++) obs[i] = rand() * 2 - 1;
  const numCards = new Uint8Array([3, 3, 2, 3, 1, 3, 2, 3]);
  const canReroll = new Uint8Array([1, 0, 1, 1, 1, 0, 0, 1]);
  const act = new Int32Array([0, 2, 3, 1, 3, 0, 1, 2]);
  const adv = new Float64Array([1.4, -1.2, 0.8, -0.4, 1.8, -1.6, 0.3, -0.9]);
  const ret = new Float64Array([2.5, -1.0, 1.2, 0.1, 3.0, -2.2, 0.7, -0.5]);
  const indices = new Int32Array([0, 1, 2, 3, 4, 5, 6, 7]);

  const oldLogp = new Float64Array(N);
  const sc = createChoiceScratch();
  for (let i = 0; i < N; i++) {
    const fw = forwardChoiceSingle(w, obs, i * CHOICE_OBS_DIM, numCards[i], canReroll[i] !== 0, sc);
    const shift = i === 1 ? -0.35 : i === 4 ? 0.35 : (rand() - 0.5) * 0.08;
    oldLogp[i] = fw.logProbs[act[i]] + shift;
  }

  const advMean = 0.05;
  const advStd = 0.9;
  const clipEps = 0.2;
  const vfCoef = 0.5;
  const entCoef = 0.015;
  const logitL2 = 5e-3;

  const grad = new Float64Array(CHOICE_PARAM_COUNT);
  const baseStats = ppoChoiceMinibatchGrad(
    w,
    grad,
    obs,
    numCards,
    canReroll,
    act,
    oldLogp,
    adv,
    ret,
    indices,
    advMean,
    advStd,
    clipEps,
    vfCoef,
    entCoef,
    sc,
    logitL2,
  );
  assert.ok(Number.isFinite(baseStats.totalLoss), 'base totalLoss must be finite');

  const scratchDummy = new Float64Array(CHOICE_PARAM_COUNT);
  const eps = 1e-6;
  let checked = 0;
  let maxRelErr = 0;
  let maxAbsErr = 0;
  let worstParam = '';

  for (const slice of CHOICE_LAYER_SLICES) {
    const testIndices: number[] = [];
    if (slice.size <= 550) {
      for (let i = 0; i < slice.size; i++) testIndices.push(slice.offset + i);
    } else {
      for (let k = 0; k < 120; k++) {
        testIndices.push(slice.offset + Math.floor(rand() * slice.size));
      }
    }
    let layerMaxRel = 0;
    const evalLoss = (pIdx: number, delta: number): number => {
      const orig = w[pIdx];
      w[pIdx] = orig + delta;
      const lossPlus = ppoChoiceMinibatchGrad(
        w,
        scratchDummy,
        obs,
        numCards,
        canReroll,
        act,
        oldLogp,
        adv,
        ret,
        indices,
        advMean,
        advStd,
        clipEps,
        vfCoef,
        entCoef,
        sc,
        logitL2,
      ).totalLoss;
      w[pIdx] = orig - delta;
      const lossMinus = ppoChoiceMinibatchGrad(
        w,
        scratchDummy,
        obs,
        numCards,
        canReroll,
        act,
        oldLogp,
        adv,
        ret,
        indices,
        advMean,
        advStd,
        clipEps,
        vfCoef,
        entCoef,
        sc,
        logitL2,
      ).totalLoss;
      w[pIdx] = orig;
      return (lossPlus - lossMinus) / (2 * delta);
    };

    for (const pIdx of testIndices) {
      const an = grad[pIdx];
      let fd = evalLoss(pIdx, eps);
      let absErr = Math.abs(fd - an);
      let relErr = absErr / Math.max(1e-7, Math.abs(fd) + Math.abs(an));
      if (relErr > 1e-5) {
        const fdTight = evalLoss(pIdx, 1e-7);
        const absTight = Math.abs(fdTight - an);
        const relTight = absTight / Math.max(1e-7, Math.abs(fdTight) + Math.abs(an));
        if (relTight < relErr) {
          fd = fdTight;
          absErr = absTight;
          relErr = relTight;
        }
      }
      checked++;
      if (absErr > maxAbsErr) maxAbsErr = absErr;
      if (relErr > layerMaxRel) layerMaxRel = relErr;
      if (relErr > maxRelErr) {
        maxRelErr = relErr;
        worstParam = `${slice.name}[${pIdx - slice.offset}] an=${an} fd=${fd}`;
      }
    }
    console.log(
      `  [grad] ${slice.name.padEnd(6)} (${String(testIndices.length).padStart(4)}/${String(slice.size).padStart(5)} checked) maxRelErr=${layerMaxRel.toExponential(2)}`,
    );
  }

  console.log(
    `Finite-diff summary: checked=${checked} params, maxRelErr=${maxRelErr.toExponential(2)}, maxAbsErr=${maxAbsErr.toExponential(2)}`,
  );
  assert.ok(maxRelErr < 1e-4, `Gradient mismatch (${worstParam}): maxRelErr=${maxRelErr}`);
}

function checkPermutationEquivarianceAndMask(): void {
  const weights = initChoiceWeights(999);
  const rand = makeRng(777);
  const obs = new Float32Array(CHOICE_OBS_DIM);
  for (let i = 0; i < obs.length; i++) obs[i] = rand() * 2 - 1;

  const sc = createChoiceScratch();
  const base = forwardChoiceSingle(weights, obs, 0, 3, true, sc, false);
  const baseSkip = forwardChoiceSingle(weights, obs, 0, 3, true, createChoiceScratch(), true);
  for (let a = 0; a < NUM_ACTIONS; a++) {
    assert.ok(Math.abs(base.logits[a] - baseSkip.logits[a]) < 1e-12, 'skipValue mismatch');
  }
  const baseLogits = Float64Array.from(base.logits);
  const baseValue = base.value;

  const perms = [
    [0, 1, 2],
    [0, 2, 1],
    [1, 0, 2],
    [1, 2, 0],
    [2, 0, 1],
    [2, 1, 0],
  ];
  let maxLogitErr = 0;
  let maxRerollErr = 0;
  let maxValErr = 0;
  const permObs = new Float32Array(CHOICE_OBS_DIM);
  for (const perm of perms) {
    permObs.set(obs.subarray(0, GLOBAL_DIM), 0);
    for (let dst = 0; dst < 3; dst++) {
      const src = perm[dst];
      permObs.set(
        obs.subarray(GLOBAL_DIM + src * CARD_DIM, GLOBAL_DIM + (src + 1) * CARD_DIM),
        GLOBAL_DIM + dst * CARD_DIM,
      );
    }
    const out = forwardChoiceSingle(weights, permObs, 0, 3, true, sc, false);
    for (let dst = 0; dst < 3; dst++) {
      const src = perm[dst];
      maxLogitErr = Math.max(maxLogitErr, Math.abs(out.logits[dst] - baseLogits[src]));
    }
    maxRerollErr = Math.max(maxRerollErr, Math.abs(out.logits[3] - baseLogits[3]));
    maxValErr = Math.max(maxValErr, Math.abs(out.value - baseValue));
  }

  // Also test 2-card swap [1, 0] with card slot 2 zeroed
  const twoBaseObs = new Float32Array(CHOICE_OBS_DIM);
  twoBaseObs.set(obs.subarray(0, GLOBAL_DIM + 2 * CARD_DIM), 0);
  const twoBase = forwardChoiceSingle(weights, twoBaseObs, 0, 2, false, sc, false);
  const twoBaseLogits = Float64Array.from(twoBase.logits);
  const twoBaseVal = twoBase.value;

  const twoSwapObs = new Float32Array(CHOICE_OBS_DIM);
  twoSwapObs.set(obs.subarray(0, GLOBAL_DIM), 0);
  twoSwapObs.set(obs.subarray(GLOBAL_DIM + CARD_DIM, GLOBAL_DIM + 2 * CARD_DIM), GLOBAL_DIM);
  twoSwapObs.set(obs.subarray(GLOBAL_DIM, GLOBAL_DIM + CARD_DIM), GLOBAL_DIM + CARD_DIM);
  const twoSwap = forwardChoiceSingle(weights, twoSwapObs, 0, 2, false, sc, false);
  maxLogitErr = Math.max(
    maxLogitErr,
    Math.abs(twoSwap.logits[0] - twoBaseLogits[1]),
    Math.abs(twoSwap.logits[1] - twoBaseLogits[0]),
  );
  maxValErr = Math.max(maxValErr, Math.abs(twoSwap.value - twoBaseVal));

  // Verify masking over every (numCards, canReroll) combination
  for (const nc of [1, 2, 3]) {
    for (const rr of [false, true]) {
      const fw = forwardChoiceSingle(weights, obs, 0, nc, rr, sc, false);
      let sum = 0;
      for (let a = 0; a < NUM_ACTIONS; a++) {
        const legal = a < 3 ? a < nc : rr;
        if (!legal)
          assert.equal(fw.probs[a], 0, `illegal prob nonzero (nc=${nc}, rr=${rr}, a=${a})`);
        sum += fw.probs[a];
      }
      assert.ok(Math.abs(sum - 1) < 1e-12, `probs sum != 1: ${sum}`);
      const arg = argmaxMaskedAction(fw.logits, nc, rr);
      assert.ok(arg < nc || (rr && arg === 3), 'argmax selected illegal action');
    }
  }

  console.log(
    `S_3 Equivariance check: maxLogitErr=${maxLogitErr.toExponential(2)}, maxRerollErr=${maxRerollErr.toExponential(2)}, maxValErr=${maxValErr.toExponential(2)}`,
  );
  assert.ok(maxLogitErr < 1e-12, `Card logits not permutation equivariant: ${maxLogitErr}`);
  assert.ok(maxRerollErr < 1e-12, `Reroll logit not permutation invariant: ${maxRerollErr}`);
  assert.ok(maxValErr < 1e-12, `Value not permutation invariant: ${maxValErr}`);
}

function checkLiveGameChoice(): void {
  const weights = initChoiceWeights(321);
  const sc = createChoiceScratch();
  const obsBuf = new Float32Array(CHOICE_OBS_DIM);
  const rand = makeRng(888);

  const save = freshSave('dual', ['metal', 'wood'], 'dual', () => 0.25);
  save.unlocked = 6;
  save.completed = [0, 1, 2, 3, 4, 5];
  save.cultivation = Array.from({ length: 21 }, (_, i) => realmCost(i)).reduce((a, b) => a + b, 0);
  save.training = { vitality: 10, power: 10, speed: 8 };
  save.autoplay = true;

  const games = [
    new Game(structuredClone(save), 2, 0, rand),
    new Game(structuredClone(save), 6, 0, rand),
  ];

  const t0 = performance.now();
  let calls = 0;
  for (const g of games) {
    for (let k = 0; k < 25; k++) {
      g.state = 'upgrade';
      g.choices = g.makeChoices();
      if (g.choices.length === 0) break;
      const enc = encodeChoiceObservation(g, obsBuf);
      for (let i = 0; i < CHOICE_OBS_DIM; i++) {
        assert.ok(Number.isFinite(enc.obs[i]), `Non-finite choice obs[${i}]`);
      }
      const fw = forwardChoiceSingle(weights, enc.obs, 0, enc.numCards, enc.canReroll, sc);
      assert.ok(Number.isFinite(fw.value), 'Non-finite value');
      for (let a = 0; a < NUM_ACTIONS; a++) {
        assert.ok(Number.isFinite(fw.probs[a]), `Non-finite prob[${a}]`);
      }
      const act = argmaxMaskedAction(fw.logits, enc.numCards, enc.canReroll);
      if (act === 3) {
        assert.ok(g.reroll(), 'reroll failed when legal');
      } else {
        assert.ok(g.choose(act), 'choose failed when legal');
      }
      calls++;
    }
  }
  const ms = performance.now() - t0;
  console.log(
    `Live Game choice sanity OK (${calls} encode+forward+apply calls in ${ms.toFixed(1)} ms). CHOICE_PARAM_COUNT=${CHOICE_PARAM_COUNT}`,
  );
}

function checkForgeObsFeatures(): void {
  const rand = makeRng(2026);
  const save = freshSave('dual', ['metal', 'wood'], 'dual', () => 0.25);
  save.starter = 'sword';
  save.artifacts = ['sword', 'orbit'];
  save.forge = { sword: 6, orbit: 10 };
  save.unlocked = 6;
  save.completed = [0, 1, 2, 3, 4, 5];
  save.autoplay = true;

  const g = new Game(save, 2, 0, rand);
  const matchingPassiveId = g.evolutionRequirements('sword')[0];
  assert.ok(matchingPassiveId, 'sword must have at least one evolution passive');

  g.state = 'upgrade';
  g.choices = [
    { type: 'passive', id: matchingPassiveId, level: 1 },
    { type: 'weapon', id: 'orbit', level: 1 },
  ];

  const enc = encodeChoiceObservation(g);
  const orbitIdx = TREASURE_INDEX.get('orbit');
  const swordIdx = TREASURE_INDEX.get('sword');
  if (orbitIdx === undefined || swordIdx === undefined) {
    throw new Error('orbit or sword missing from TREASURE_INDEX');
  }

  assert.ok(
    Math.abs(enc.obs[132 + orbitIdx] - 1.0) < 1e-6,
    `expected orbit forge feat=1.0, got ${enc.obs[132 + orbitIdx]}`,
  );
  const swordBonusHalf = forgeDamageBonus(6) / 2;
  assert.ok(
    Math.abs(enc.obs[132 + swordIdx] - swordBonusHalf) < 1e-6,
    `expected sword forge feat=${swordBonusHalf}, got ${enc.obs[132 + swordIdx]}`,
  );
  assert.ok(Math.abs(enc.obs[168] - 0.6) < 1e-6, `expected obs[168]=0.6, got ${enc.obs[168]}`);
  assert.ok(Math.abs(enc.obs[171] - 1.0) < 1e-6, `expected obs[171]=1.0, got ${enc.obs[171]}`);

  assert.ok(
    Math.abs(enc.obs[GLOBAL_DIM + 96] - 0.6) < 1e-6,
    `expected passive card [96]=0.6, got ${enc.obs[GLOBAL_DIM + 96]}`,
  );
  assert.ok(
    Math.abs(enc.obs[GLOBAL_DIM + 97] - swordBonusHalf) < 1e-6,
    `expected passive card [97]=${swordBonusHalf}, got ${enc.obs[GLOBAL_DIM + 97]}`,
  );
  assert.ok(
    Math.abs(enc.obs[GLOBAL_DIM + CARD_DIM + 67] - 1.0) < 1e-6,
    `expected orbit weapon card [67]=1.0, got ${enc.obs[GLOBAL_DIM + CARD_DIM + 67]}`,
  );
  console.log('Forge observation features check PASSED.');
}

console.log('=== Step 2 (Choice AI): Model & Observation Verification ===');
checkFiniteDiffGradients();
checkPermutationEquivarianceAndMask();
checkLiveGameChoice();
checkForgeObsFeatures();
console.log('ALL STEP 2 VERIFICATIONS PASSED.');
