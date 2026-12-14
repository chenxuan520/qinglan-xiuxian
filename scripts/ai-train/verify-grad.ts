import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { Game } from '../../src/battle/game.ts';
import { freshSave, realmCost } from '../../src/core/progress.ts';
import {
  IN_CHANNELS,
  NUM_ACTIONS,
  NUM_SECTORS,
  OBS_DIM,
  actionToVector,
  encodeObservation,
} from './observation.ts';
import {
  LAYER_SLICES,
  PARAM_COUNT,
  createForwardScratch,
  forwardSingle,
  initWeights,
  ppoMinibatchGrad,
} from './model.ts';

function makeRng(seed: number) {
  let s = seed >>> 0 || 1;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function checkFiniteDiffGradients(): void {
  const rand = makeRng(424242);
  const w = Float64Array.from(initWeights(1337));
  // Add small random perturbations to biases too so ReLUs and max-pool have interesting active sets
  for (let i = 0; i < PARAM_COUNT; i++) {
    if (w[i] === 0) w[i] = (rand() - 0.5) * 0.2;
  }

  const N = 8;
  const obs = new Float64Array(N * OBS_DIM);
  for (let i = 0; i < obs.length; i++) obs[i] = rand() * 2 - 1;

  const act = new Int32Array([0, 3, 7, 15, 16, 2, 11, 16]);
  const adv = new Float64Array([1.4, -1.2, 0.8, -0.4, 1.8, -1.6, 0.3, -0.9]);
  const ret = new Float64Array([2.5, -1.0, 1.2, 0.1, 3.0, -2.2, 0.7, -0.5]);
  const indices = new Int32Array([0, 1, 2, 3, 4, 5, 6, 7]);

  // Set oldLogp so some samples are clipped and some unclipped (strictly away from clip boundary)
  const oldLogp = new Float64Array(N);
  const sc = createForwardScratch();
  for (let i = 0; i < N; i++) {
    const fw = forwardSingle(w, obs, i * OBS_DIM, sc);
    const shift = i === 1 ? -0.35 : i === 4 ? 0.35 : (rand() - 0.5) * 0.08;
    oldLogp[i] = fw.logProbs[act[i]] + shift;
  }

  const advMean = 0.05;
  const advStd = 0.9;
  const clipEps = 0.2;
  const vfCoef = 0.5;
  const entCoef = 0.015;
  const logitL2 = 5e-3;

  const grad = new Float64Array(PARAM_COUNT);
  const baseStats = ppoMinibatchGrad(
    w,
    grad,
    obs,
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

  const scratchDummy = new Float64Array(PARAM_COUNT);
  const eps = 1e-6;
  let checked = 0;
  let maxRelErr = 0;
  let maxAbsErr = 0;
  let worstParam = '';

  for (const slice of LAYER_SLICES) {
    const testIndices: number[] = [];
    if (slice.size <= 550) {
      for (let i = 0; i < slice.size; i++) testIndices.push(slice.offset + i);
    } else {
      for (let k = 0; k < 150; k++) {
        testIndices.push(slice.offset + Math.floor(rand() * slice.size));
      }
    }
    let layerMaxRel = 0;
    const evalLoss = (pIdx: number, delta: number): number => {
      const orig = w[pIdx];
      w[pIdx] = orig + delta;
      const lossPlus = ppoMinibatchGrad(
        w,
        scratchDummy,
        obs,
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
      const lossMinus = ppoMinibatchGrad(
        w,
        scratchDummy,
        obs,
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
      // Piecewise-linear ReLU/max-pool kinks inside ±1e-6 resolve cleanly at a tighter step.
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
      `  [grad] ${slice.name.padEnd(6)} (${String(testIndices.length).padStart(4)}/${String(slice.size).padStart(4)} checked) maxRelErr=${layerMaxRel.toExponential(2)}`,
    );
  }

  console.log(
    `Finite-diff summary: checked=${checked} params, maxRelErr=${maxRelErr.toExponential(2)}, maxAbsErr=${maxAbsErr.toExponential(2)}`,
  );
  assert.ok(maxRelErr < 1e-4, `Gradient mismatch (${worstParam}): maxRelErr=${maxRelErr}`);
}

function checkRotationalEquivariance(): void {
  const weights = initWeights(999);
  const rand = makeRng(777);
  const obs = new Float32Array(OBS_DIM);
  for (let s = 0; s < NUM_SECTORS; s++) {
    for (let c = 0; c < 24; c++) {
      obs[s * IN_CHANNELS + c] = rand() * 2 - 1;
    }
  }
  // Global channels identical across all 16 sectors
  for (let c = 24; c < IN_CHANNELS; c++) {
    const gv = rand();
    for (let s = 0; s < NUM_SECTORS; s++) obs[s * IN_CHANNELS + c] = gv;
  }

  const base = forwardSingle(weights, obs);
  const baseSkip = forwardSingle(weights, obs, 0, createForwardScratch(), true);
  for (let a = 0; a < NUM_ACTIONS; a++) {
    assert.ok(Math.abs(base.logits[a] - baseSkip.logits[a]) < 1e-12, 'skipValue mismatch logits');
  }
  const baseLogits = Float64Array.from(base.logits);
  const baseValue = base.value;

  let maxLogitErr = 0;
  let maxValErr = 0;
  let maxWaitErr = 0;
  const rotObs = new Float32Array(OBS_DIM);
  for (const shift of [1, 3, 7, 11]) {
    for (let s = 0; s < NUM_SECTORS; s++) {
      const dstS = (s + shift) % NUM_SECTORS;
      for (let c = 0; c < IN_CHANNELS; c++) {
        rotObs[dstS * IN_CHANNELS + c] = obs[s * IN_CHANNELS + c];
      }
    }
    const rot = forwardSingle(weights, rotObs);
    for (let s = 0; s < NUM_SECTORS; s++) {
      const dstS = (s + shift) % NUM_SECTORS;
      maxLogitErr = Math.max(maxLogitErr, Math.abs(rot.logits[dstS] - baseLogits[s]));
    }
    maxWaitErr = Math.max(maxWaitErr, Math.abs(rot.logits[16] - baseLogits[16]));
    maxValErr = Math.max(maxValErr, Math.abs(rot.value - baseValue));
  }
  console.log(
    `Equivariance check: maxLogitErr=${maxLogitErr.toExponential(2)}, maxWaitErr=${maxWaitErr.toExponential(2)}, maxValErr=${maxValErr.toExponential(2)}`,
  );
  assert.ok(maxLogitErr < 1e-5, `Directional logits not rotationally equivariant: ${maxLogitErr}`);
  assert.ok(maxWaitErr < 1e-5, `Wait logit not rotationally invariant: ${maxWaitErr}`);
  assert.ok(maxValErr < 1e-5, `Value not rotationally invariant: ${maxValErr}`);
}

function checkLiveObservationAndSpeed(): void {
  const weights = initWeights(123);
  const obs = new Float32Array(OBS_DIM);
  const save = freshSave('dual', ['metal', 'wood'], 'dual', () => 0.25);
  save.unlocked = 6;
  save.completed = [0, 1, 2, 3, 4, 5];
  save.cultivation = Array.from({ length: 18 }, (_, i) => realmCost(i)).reduce((a, b) => a + b, 0);
  save.autoplay = true;

  // Normal stage, Trial, Tribulation, Endless
  const rand = makeRng(555);
  const origRand = Math.random;
  let trib: Game;
  try {
    Math.random = rand;
    const src = new Game(structuredClone(save), 6, 0, rand);
    src.weapons = ['sword', 'orbit', 'lightning', 'pulse', 'dragon', 'pagoda'].map((id) => ({
      id: id as 'sword',
      level: 6,
      evolved: true,
      timer: 0,
    }));
    src.passives = { guard: 5, duration: 5, haste: 5, power: 5 };
    trib = Game.createTribulation(structuredClone(save), src);
    trib.random = rand;
  } finally {
    Math.random = origRand;
  }

  const endSave = freshSave('heaven', ['metal'], 'orthodox', () => 0.1);
  endSave.unlocked = 6;
  endSave.completed = [0, 1, 2, 3, 4, 5, 6];
  endSave.cultivation = 1e9;
  endSave.autoplay = true;
  const endless = Game.createEndless(
    endSave,
    {
      weapons: ['sword', 'orbit', 'lightning', 'pulse', 'dragon', 'pagoda'],
      passives: ['power', 'haste', 'guard', 'area'],
    },
    rand,
  );

  const games = [
    new Game(structuredClone(save), 2, 0, rand),
    new Game(structuredClone(save), 6, 0, rand),
    endless,
    trib,
  ];

  const t0 = performance.now();
  let calls = 0;
  for (const g of games) {
    let prevAct = 16;
    for (let step = 0; step < 50; step++) {
      encodeObservation(g, prevAct, obs);
      for (let i = 0; i < OBS_DIM; i++) {
        assert.ok(Number.isFinite(obs[i]), `Non-finite obs[${i}]`);
      }
      const fw = forwardSingle(weights, obs);
      for (let a = 0; a < NUM_ACTIONS; a++) {
        assert.ok(Number.isFinite(fw.probs[a]), `Non-finite prob[${a}]`);
      }
      assert.ok(Number.isFinite(fw.value), 'Non-finite value');
      prevAct = step % NUM_ACTIONS;
      g.input = actionToVector(prevAct);
      for (let f = 0; f < 4 && g.state === 'playing'; f++) g.update(1 / 30);
      calls++;
    }
  }
  const elapsedMs = performance.now() - t0;
  console.log(
    `Live Game sanity OK (${calls} encode+forward+4-frame sim steps in ${elapsedMs.toFixed(1)} ms = ${((calls / elapsedMs) * 1000).toFixed(0)} steps/s on 1 core). PARAM_COUNT=${PARAM_COUNT}`,
  );
}

console.log('=== Step 3: Model & Observation Verification ===');
checkFiniteDiffGradients();
checkRotationalEquivariance();
checkLiveObservationAndSpeed();
console.log('ALL VERIFICATIONS PASSED.');
