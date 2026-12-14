import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { realmCost } from '../../../src/core/progress.ts';
import { grantMedicine } from '../../../src/items/medicine-data.ts';
import {
  MACRO_NUM_ACTIONS,
  computeMacroLegalMask,
  createMacroCycleState,
  executeMacroPrepAction,
  resolveFightAction,
} from './actions.ts';
import { buildInitialCareerSave, runEarnedRuleCareer, runMacroCareer } from './env.ts';
import {
  MACRO_LAYER_SLICES,
  MACRO_PARAM_COUNT,
  createMacroScratch,
  forwardMacroSingle,
  initMacroWeights,
  ppoMacroMinibatchGrad,
} from './model.ts';
import { MACRO_OBS_DIM, encodeMacroObservation } from './obs.ts';
import {
  SURROGATE_IN_DIM,
  SURROGATE_LAYER_SLICES,
  SURROGATE_OUT_DIM,
  SURROGATE_PARAM_COUNT,
  createSurrogateScratch,
  initSurrogateWeights,
  surrogateMinibatchGrad,
} from './surrogate.ts';

function makeRng(seed: number) {
  let s = seed >>> 0 || 1;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function checkMacroModelGradients(): void {
  const rand = makeRng(20261210);
  const w = Float64Array.from(initMacroWeights(42));
  for (let i = 0; i < MACRO_PARAM_COUNT; i++) {
    if (w[i] === 0) w[i] = (rand() - 0.5) * 0.15;
  }

  const N = 6;
  const obs = new Float64Array(N * MACRO_OBS_DIM);
  for (let i = 0; i < obs.length; i++) obs[i] = rand() * 2 - 1;
  const masks = new Uint8Array(N * MACRO_NUM_ACTIONS);
  const act = new Int32Array(N);
  const adv = new Float64Array([1.2, -0.9, 0.7, -1.4, 0.5, -0.3]);
  const ret = new Float64Array([2.1, -1.5, 0.9, -2.0, 1.4, -0.4]);
  const indices = new Int32Array([0, 1, 2, 3, 4, 5]);
  const sc = createMacroScratch();
  const oldLogp = new Float64Array(N);

  for (let b = 0; b < N; b++) {
    const mOff = b * MACRO_NUM_ACTIONS;
    for (let a = 0; a < MACRO_NUM_ACTIONS; a++) {
      if (a < 4 || rand() < 0.35) masks[mOff + a] = 1;
    }
    const legal: number[] = [];
    for (let a = 0; a < MACRO_NUM_ACTIONS; a++) if (masks[mOff + a]) legal.push(a);
    act[b] = legal[Math.floor(rand() * legal.length)];
    const fw = forwardMacroSingle(w, obs, b * MACRO_OBS_DIM, masks, mOff, sc, false);
    const shift = b === 1 ? -0.3 : b === 3 ? 0.3 : (rand() - 0.5) * 0.08;
    oldLogp[b] = fw.logProbs[act[b]] + shift;
  }

  const advMean = 0.02;
  const advStd = 0.85;
  const clipEps = 0.2;
  const vfCoef = 0.5;
  const entCoef = 0.02;
  const logitL2 = 2e-3;
  const grad = new Float64Array(MACRO_PARAM_COUNT);
  const dummy = new Float64Array(MACRO_PARAM_COUNT);

  const st = ppoMacroMinibatchGrad(
    w,
    grad,
    obs,
    masks,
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
  assert.ok(Number.isFinite(st.totalLoss), 'Macro totalLoss must be finite');

  let checked = 0;
  let maxRelErr = 0;
  let worst = '';
  const eps = 1e-6;

  for (const sl of MACRO_LAYER_SLICES) {
    const picks: number[] = [];
    if (sl.size <= 550) {
      for (let i = 0; i < sl.size; i++) picks.push(sl.offset + i);
    } else {
      for (let k = 0; k < 80; k++) picks.push(sl.offset + Math.floor(rand() * sl.size));
    }
    let layerRel = 0;
    for (const pIdx of picks) {
      const orig = w[pIdx];
      const evalFd = (delta: number) => {
        w[pIdx] = orig + delta;
        const lp = ppoMacroMinibatchGrad(
          w,
          dummy,
          obs,
          masks,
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
        const lm = ppoMacroMinibatchGrad(
          w,
          dummy,
          obs,
          masks,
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
        return (lp - lm) / (2 * delta);
      };
      let fd = evalFd(eps);
      const an = grad[pIdx];
      let rel = Math.abs(fd - an) / Math.max(1e-7, Math.abs(fd) + Math.abs(an));
      if (rel > 1e-5) {
        for (const altDelta of [1e-5, 1e-7]) {
          const fdAlt = evalFd(altDelta);
          const relAlt = Math.abs(fdAlt - an) / Math.max(1e-7, Math.abs(fdAlt) + Math.abs(an));
          if (relAlt < rel) {
            fd = fdAlt;
            rel = relAlt;
          }
        }
      }
      checked++;
      if (rel > layerRel) layerRel = rel;
      if (rel > maxRelErr) {
        maxRelErr = rel;
        worst = `${sl.name}[${pIdx - sl.offset}] an=${an} fd=${fd}`;
      }
    }
    console.log(
      `  [macro grad] ${sl.name.padEnd(7)} (${String(picks.length).padStart(4)}/${String(sl.size).padStart(5)}) maxRelErr=${layerRel.toExponential(2)}`,
    );
  }
  console.log(`Macro finite-diff: checked=${checked}, maxRelErr=${maxRelErr.toExponential(2)}`);
  assert.ok(maxRelErr < 1e-4, `Macro grad mismatch (${worst}): ${maxRelErr}`);
}

function checkSurrogateGradients(): void {
  const rand = makeRng(919191);
  const w = Float64Array.from(initSurrogateWeights(55));
  for (let i = 0; i < SURROGATE_PARAM_COUNT; i++) {
    if (w[i] === 0) w[i] = (rand() - 0.5) * 0.1;
  }

  const N = 8;
  const inputs = new Float64Array(N * SURROGATE_IN_DIM);
  const targets = new Float64Array(N * SURROGATE_OUT_DIM);
  for (let i = 0; i < inputs.length; i++) inputs[i] = rand() * 2 - 1;
  for (let b = 0; b < N; b++) {
    const off = b * SURROGATE_OUT_DIM;
    targets[off] = b % 2;
    targets[off + 1] = 4 + rand();
    targets[off + 2] = 3 + rand();
    targets[off + 3] = 1 + rand();
    targets[off + 4] = 5 + rand();
    targets[off + 5] = 2 + rand();
  }
  const idx = new Int32Array([0, 1, 2, 3, 4, 5, 6, 7]);
  const sc = createSurrogateScratch();
  const grad = new Float64Array(SURROGATE_PARAM_COUNT);
  const dummy = new Float64Array(SURROGATE_PARAM_COUNT);
  surrogateMinibatchGrad(w, grad, inputs, targets, idx, sc);

  let checked = 0;
  let maxRelErr = 0;
  let worst = '';
  const eps = 1e-6;
  for (const sl of SURROGATE_LAYER_SLICES) {
    const picks: number[] = [];
    if (sl.size <= 150) {
      for (let i = 0; i < sl.size; i++) picks.push(sl.offset + i);
    } else {
      for (let k = 0; k < 80; k++) picks.push(sl.offset + Math.floor(rand() * sl.size));
    }
    let layerRel = 0;
    for (const pIdx of picks) {
      const orig = w[pIdx];
      w[pIdx] = orig + eps;
      const lp = surrogateMinibatchGrad(w, dummy, inputs, targets, idx, sc).loss;
      w[pIdx] = orig - eps;
      const lm = surrogateMinibatchGrad(w, dummy, inputs, targets, idx, sc).loss;
      w[pIdx] = orig;
      const fd = (lp - lm) / (2 * eps);
      const an = grad[pIdx];
      const rel = Math.abs(fd - an) / Math.max(1e-7, Math.abs(fd) + Math.abs(an));
      checked++;
      if (rel > layerRel) layerRel = rel;
      if (rel > maxRelErr) {
        maxRelErr = rel;
        worst = `${sl.name}[${pIdx - sl.offset}] an=${an} fd=${fd}`;
      }
    }
    console.log(
      `  [surr  grad] ${sl.name.padEnd(7)} (${String(picks.length).padStart(4)}/${String(sl.size).padStart(5)}) maxRelErr=${layerRel.toExponential(2)}`,
    );
  }
  console.log(`Surrogate finite-diff: checked=${checked}, maxRelErr=${maxRelErr.toExponential(2)}`);
  assert.ok(maxRelErr < 1e-4, `Surrogate grad mismatch (${worst}): ${maxRelErr}`);
}

function checkActionMaskLegalityInvariant(): void {
  const rand = makeRng(777);
  const saveConfigs = [
    {
      root: 'dual' as const,
      path: 'dual' as const,
      starter: 'sword' as const,
      step: 0,
      unlocked: 0,
      member: false,
    },
    {
      root: 'triple' as const,
      path: 'orthodox' as const,
      starter: 'sword' as const,
      step: 4,
      unlocked: 2,
      member: false,
    },
    {
      root: 'quad' as const,
      path: 'demonic' as const,
      starter: 'skull' as const,
      step: 12,
      unlocked: 4,
      member: true,
    },
    {
      root: 'heaven' as const,
      path: 'dual' as const,
      starter: 'sword' as const,
      step: 22,
      unlocked: 6,
      member: true,
    },
  ];

  let totalLegalTested = 0;
  for (let cIdx = 0; cIdx < saveConfigs.length; cIdx++) {
    const cfg = saveConfigs[cIdx];
    const save = buildInitialCareerSave(cfg.root, cfg.path, cfg.starter, 100 + cIdx);
    save.cultivation = Array.from({ length: cfg.step }, (_, i) => realmCost(i)).reduce(
      (a, b) => a + b,
      0,
    );
    save.unlocked = cfg.unlocked;
    save.completed = Array.from({ length: cfg.unlocked }, (_, i) => i);
    save.stones = 2500;
    save.iron = 60;
    if (cfg.member) {
      const sectId = cfg.path === 'demonic' ? 'blood' : 'power';
      save.mortal.member = { id: sectId, dueAt: save.mortal.years + 200, dues: 100 };
    }
    if (cIdx === 2) {
      grantMedicine(save.medicine, 'huanglong');
      grantMedicine(save.medicine, 'peiying');
    }

    const cycle = createMacroCycleState();
    const mask = new Uint8Array(MACRO_NUM_ACTIONS);
    computeMacroLegalMask(save, cycle, mask);
    const obs = encodeMacroObservation(save, cycle, mask);
    for (let i = 0; i < MACRO_OBS_DIM; i++) {
      assert.ok(Number.isFinite(obs[i]), `Non-finite obs[${i}] on config ${cIdx}`);
    }

    for (let a = 0; a < MACRO_NUM_ACTIONS; a++) {
      if (!mask[a]) continue;
      const sClone = structuredClone(save);
      const cClone = { ...cycle };
      const res = executeMacroPrepAction(sClone, a, cClone, rand);
      assert.ok(res.ok, `Legal action a=${a} returned ok=false on config ${cIdx}`);
      assert.ok(
        Number.isFinite(sClone.age) && Number.isFinite(sClone.stones),
        `Invalid save after action a=${a}`,
      );
      totalLegalTested++;
    }
  }
  console.log(
    `Action mask invariant PASSED (${totalLegalTested} legal actions verified across 4 saves).`,
  );
}

function checkExtremeModeInvariants(): void {
  const extSave = buildInitialCareerSave('quad', 'orthodox', 'sword', 777, 'extreme');
  assert.equal(extSave.lifeMode, 'extreme', 'Expected extreme lifeMode');
  assert.equal(extSave.difficulty, 1, 'Expected extreme initial difficulty=1');

  const extCycle = createMacroCycleState();
  const extMask = new Uint8Array(MACRO_NUM_ACTIONS);
  computeMacroLegalMask(extSave, extCycle, extMask);
  assert.equal(extMask[6], 0, 'Expected action 6 masked out in extreme mode');
  assert.equal(extMask[0], 1, 'Expected action 0 legal in extreme mode');
  assert.deepEqual(resolveFightAction(extSave, 0), { stage: 0, difficulty: 1 });
  assert.equal(resolveFightAction(extSave, 6), null);

  extSave.unlocked = 6;
  extSave.completed = [0, 1, 2, 3, 4, 5];
  computeMacroLegalMask(extSave, extCycle, extMask);
  assert.equal(extMask[6], 0, 'Expected action 6 still masked when unlocked=6');
  assert.equal(extMask[7], 1, 'Expected action 7 (d2) legal when unlocked>=2');
  assert.equal(extMask[8], 1, 'Expected action 8 (Final Trial) legal');
  assert.deepEqual(resolveFightAction(extSave, 7), { stage: 5, difficulty: 2 });
  assert.deepEqual(resolveFightAction(extSave, 8), { stage: 6, difficulty: 1 });

  const normSave = buildInitialCareerSave('quad', 'orthodox', 'sword', 777, 'normal');
  assert.equal(normSave.lifeMode, 'normal');
  assert.equal(normSave.difficulty, 0);
  normSave.unlocked = 6;
  normSave.completed = [0, 1, 2, 3, 4, 5];
  assert.deepEqual(resolveFightAction(normSave, 0), { stage: 0, difficulty: 0 });
  assert.deepEqual(resolveFightAction(normSave, 6), { stage: 5, difficulty: 1 });
  assert.deepEqual(resolveFightAction(normSave, 7), { stage: 5, difficulty: 2 });
  assert.deepEqual(resolveFightAction(normSave, 8), { stage: 6, difficulty: 0 });

  console.log('Extreme & normal mode fight-action invariants PASSED.');
}

function checkSurrogateCareerSmoke(): void {
  const t0 = performance.now();
  const sw = initSurrogateWeights(11);
  const mw = initMacroWeights(22);

  const r1 = runMacroCareer({
    simMode: 'surrogate',
    root: 'triple',
    path: 'dual',
    starter: 'sword',
    device: 'desktop',
    seed: 101,
    weights: mw,
    deterministic: false,
    surrogateWeights: sw,
  });
  const r2 = runMacroCareer({
    simMode: 'surrogate',
    root: 'quad',
    path: 'orthodox',
    starter: 'sword',
    device: 'phone',
    seed: 102,
    weights: mw,
    deterministic: true,
    surrogateWeights: sw,
  });
  const r3 = runEarnedRuleCareer({
    simMode: 'surrogate',
    root: 'dual',
    path: 'dual',
    starter: 'sword',
    device: 'desktop',
    seed: 103,
    profile: 'earned',
    surrogateWeights: sw,
  });
  assert.ok(r1.count > 0 && Number.isFinite(r1.returnSum), 'r1 career invalid');
  assert.ok(r2.count > 0 && Number.isFinite(r2.returnSum), 'r2 career invalid');
  assert.ok(r3.runs > 0, 'r3 rule career invalid');
  console.log(
    `Surrogate career smoke PASSED in ${(performance.now() - t0).toFixed(1)} ms (r1 steps=${r1.count}, r2 steps=${r2.count}, r3 runs=${r3.runs}).`,
  );
}

console.log(`=== Step 3 (Macro AI): Model, Surrogate, Action Mask & Smoke Verification ===`);
console.log(
  `MACRO_OBS_DIM=${MACRO_OBS_DIM}, MACRO_PARAM_COUNT=${MACRO_PARAM_COUNT}, SURROGATE_PARAM_COUNT=${SURROGATE_PARAM_COUNT}`,
);
checkMacroModelGradients();
checkSurrogateGradients();
checkActionMaskLegalityInvariant();
checkExtremeModeInvariants();
checkSurrogateCareerSmoke();
console.log('ALL STEP 3 VERIFICATIONS PASSED.');
