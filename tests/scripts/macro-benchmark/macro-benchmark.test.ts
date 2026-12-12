import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { STRONG_AI_WEIGHTS } from '../../../src/battle/strong-ai-weights.ts';
import type { StrongWeights } from '../../../src/battle/neural-weights.ts';
import type { SaveData } from '../../../src/core/progress.ts';
import {
  ACT_FIGHT_BASE,
  ACT_MED_SPECIAL,
  SCALAR_ACTION_INDICES,
} from '../../../src/macro/macro-actions.ts';
import { MACRO_AI_WEIGHTS } from '../../../src/macro/macro-ai-weights.ts';
import type { MacroWeights } from '../../../src/macro/macro-weights.ts';
import { MACRO_ACTOR_COUNT } from '../../../src/macro/macro-actor.ts';
import {
  MACRO_BENCHMARK_PER_MODE,
  MACRO_BENCHMARK_PLANNED,
  MACRO_REPORT_LIFE_MODES,
  MACRO_REPORT_PATHS,
  MACRO_REPORT_ROOTS,
  macroInterval,
  validMacroReport,
  type MacroReport,
} from '../../../src/services/macro-report.ts';
import { macroMonitorHTML } from '../../../src/services/monitor-macro.ts';
import {
  buildMacroInitialSave,
  macroBenchmarkCases,
  simulateMacroCampaign,
  type MacroCampaignSample,
  type MacroCase,
} from '../../../scripts/macro-benchmark/macro-simulation.ts';
import {
  macroBenchmarkSourceHash,
  macroSummaryMarkdown,
  mergeMacroShards,
  selectMacroShard,
  summarizeMacroSamples,
  writeMacroReport,
  type MacroShardPayload,
} from '../../../scripts/macro-benchmark/macro-benchmark.ts';
import {
  checkDailyMacroReport,
  eligibleMacroRun,
} from '../../../scripts/macro-benchmark/restore-macro-report.ts';
import { normalizeSource } from '../../../scripts/observer/observe-collect.ts';
import { parseObserverConfig } from '../../../scripts/observer/observe-policy.ts';

function synthStrongWeights(): StrongWeights {
  return {
    movement: Float32Array.from(
      { length: STRONG_AI_WEIGHTS.step1Count },
      (_, i) => Math.sin(i * 0.73) * 0.02,
    ),
    choice: Float32Array.from(
      { length: STRONG_AI_WEIGHTS.step2Count },
      (_, i) => Math.cos(i * 0.41) * 0.02,
    ),
  };
}

function synthMacroWeights(): MacroWeights {
  return {
    normal: Float32Array.from({ length: MACRO_ACTOR_COUNT }, (_, i) => Math.sin(i * 1.13) * 0.04),
    extreme: Float32Array.from({ length: MACRO_ACTOR_COUNT }, (_, i) => Math.cos(i * 0.97) * 0.04),
  };
}

function sampleFromCase(c: MacroCase, idx: number): MacroCampaignSample {
  const trialCleared = idx % 5 === 0;
  const sixCleared = trialCleared || idx % 2 === 0;
  return {
    key: c.key,
    case: c,
    sixCleared,
    trialCleared,
    battles: 12 + (idx % 7),
    age: 3500 + (idx % 11) * 100,
    seconds: 180 + idx,
    stop: trialCleared ? 'trial-cleared' : c.lifeMode === 'extreme' ? 'extreme-lost' : 'expired',
  };
}

function completeReport(cases = macroBenchmarkCases()): MacroReport {
  const samples = cases.map((c, idx) => sampleFromCase(c, idx));
  return {
    schemaVersion: 1,
    state: 'complete',
    generatedAt: '2026-12-12T04:00:00Z',
    commit: 'a'.repeat(40),
    sourceHash: 'b'.repeat(64),
    dirty: false,
    runId: 456,
    elapsedSeconds: 98.7,
    planned: MACRO_BENCHMARK_PLANNED,
    returned: MACRO_BENCHMARK_PLANNED,
    error: null,
    weights: {
      battleSha256: STRONG_AI_WEIGHTS.sha256,
      macroSha256: MACRO_AI_WEIGHTS.sha256,
    },
    modes: summarizeMacroSamples(samples, cases),
  };
}

test('宏观AI测评固定504生涯计划：双模式×7灵根×3路线×12种子且设备半数对齐', () => {
  const cases = macroBenchmarkCases();
  assert.equal(cases.length, MACRO_BENCHMARK_PLANNED);
  assert.equal(cases.length, 504);
  assert.equal(new Set(cases.map((c) => c.key)).size, 504);
  assert.deepEqual(macroBenchmarkCases(), cases);

  for (const { id: lifeMode } of MACRO_REPORT_LIFE_MODES) {
    const modeCases = cases.filter((c) => c.lifeMode === lifeMode);
    assert.equal(modeCases.length, MACRO_BENCHMARK_PER_MODE);
    assert.equal(modeCases.filter((c) => c.device === 'phone').length, 126);
    assert.equal(modeBenchmarkCount(modeCases, 'desktop'), 126);
    for (const root of MACRO_REPORT_ROOTS) {
      assert.equal(modeCases.filter((c) => c.root === root).length, 36);
    }
    for (const path of MACRO_REPORT_PATHS) {
      assert.equal(modeCases.filter((c) => c.path === path).length, 84);
    }
  }

  const initialNormal = buildMacroInitialSave(cases[0]);
  const initialExtreme = buildMacroInitialSave(cases.find((c) => c.lifeMode === 'extreme')!);
  assert.equal(initialNormal.lifeMode, 'normal');
  assert.equal(initialExtreme.lifeMode, 'extreme');
  assert.equal(initialNormal.autoplay, true);
  assert.equal(initialNormal.autoplayBuild.mode, 'strong');
});

function modeBenchmarkCount(cases: MacroCase[], device: 'phone' | 'desktop'): number {
  return cases.filter((c) => c.device === device).length;
}

test('合成权重完整跑通普通与一命极限单局并严守零广告口径', () => {
  const cases = macroBenchmarkCases();
  const strong = synthStrongWeights();
  const macro = synthMacroWeights();
  for (const c of [
    cases.find((x) => x.lifeMode === 'normal' && x.root === 'none')!,
    cases.find((x) => x.lifeMode === 'extreme')!,
  ]) {
    const res = simulateMacroCampaign(c, strong, macro);
    assert.equal(res.key, c.key);
    assert.equal(res.case.lifeMode, c.lifeMode);
    assert.ok(Number.isSafeInteger(res.battles) && res.battles >= 0);
    assert.ok(Number.isFinite(res.age) && res.age >= 16);
    assert.ok(Number.isFinite(res.seconds) && res.seconds >= 0);
    if (res.trialCleared) assert.equal(res.sixCleared, true);
  }
});

test('局中经宏观测评流程服用补天丹提纯灵根后正常终局并仍按初始灵根归类，退化或非法灵根则拒收', () => {
  const cases = macroBenchmarkCases();
  const quadCase = cases.find((x) => x.key === 'extreme/quad/demonic/fire/phone/11929')!;
  const biasStart = MACRO_ACTOR_COUNT - SCALAR_ACTION_INDICES.length;
  const extremeWeights = new Float32Array(MACRO_ACTOR_COUNT);
  extremeWeights[biasStart + SCALAR_ACTION_INDICES.indexOf(ACT_MED_SPECIAL)] = 50;
  extremeWeights[biasStart + SCALAR_ACTION_INDICES.indexOf(ACT_FIGHT_BASE)] = 10;

  let capturedSave: SaveData | undefined;
  const sample = simulateMacroCampaign(
    quadCase,
    synthStrongWeights(),
    { normal: new Float32Array(MACRO_ACTOR_COUNT), extreme: extremeWeights },
    (save) => {
      capturedSave = save;
      save.medicine.bag.butian = 1;
    },
  );
  assert.ok(capturedSave && ['dual', 'triple'].includes(capturedSave.spiritRoot));
  assert.equal(capturedSave.medicine.bag.butian, 0);
  assert.equal(
    capturedSave.adUsage.revive +
      capturedSave.adUsage.lifespan +
      capturedSave.adUsage.supplies +
      capturedSave.adUsage.root,
    0,
  );
  assert.equal(sample.case.root, 'quad');
  assert.ok(sample.battles >= 1);

  const summary = summarizeMacroSamples(
    cases.map((c, idx) => (c.key === quadCase.key ? sample : sampleFromCase(c, idx))),
    cases,
  );
  assert.equal(summary[1].roots.find((r) => r.id === 'quad')!.samples, 36);

  // 退化为更低资质灵根（如 quad -> none）须被终局断言拒绝
  assert.throws(
    () =>
      simulateMacroCampaign(
        quadCase,
        synthStrongWeights(),
        { normal: new Float32Array(MACRO_ACTOR_COUNT), extreme: extremeWeights },
        (save) => {
          save.spiritRoot = 'none';
        },
      ),
    /终局灵根异常/,
  );
});

test('分片划分覆盖全部504条无重复，合片拒绝缺片、重复、脏状态与异常分片', () => {
  const cases = macroBenchmarkCases();
  const sharded = Array.from({ length: 16 }, (_, idx) => selectMacroShard(cases, idx, 16));
  assert.equal(sharded.flat().length, 504);
  assert.equal(new Set(sharded.flat().map((c) => c.key)).size, 504);
  assert.throws(() => selectMacroShard(cases, -1, 16));
  assert.throws(() => selectMacroShard(cases, 16, 16));

  const commit = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
  const sourceHash = macroBenchmarkSourceHash();
  const dirty = !!execFileSync('git', ['status', '--porcelain'], { encoding: 'utf8' }).trim();
  const sampleByKey = new Map(cases.map((c, idx) => [c.key, sampleFromCase(c, idx)]));

  const dir = mkdtempSync(join(tmpdir(), 'qinglan-macro-shards-'));
  try {
    const shardsDir = join(dir, 'shards');
    for (let i = 0; i < 16; i++) {
      const part = sharded[i];
      const payload: MacroShardPayload = {
        schemaVersion: 1,
        shardIndex: i,
        shardCount: 16,
        commit,
        sourceHash,
        dirty,
        battleSha256: STRONG_AI_WEIGHTS.sha256,
        macroSha256: MACRO_AI_WEIGHTS.sha256,
        elapsedSeconds: 5 + i,
        samples: part.map((c) => sampleByKey.get(c.key)!),
        errors: [],
      };
      const sub = join(shardsDir, `macro-raw-${i}`);
      mkdirSync(sub, { recursive: true });
      writeFileSync(join(sub, `shard-${i}.json`), JSON.stringify(payload));
    }

    const outDir = join(dir, 'out');
    const merged = mergeMacroShards(shardsDir, 16, outDir, 99);
    assert.equal(merged.state, 'complete');
    assert.equal(merged.returned, 504);
    assert.equal(merged.runId, 99);
    assert.equal(validMacroReport(merged), true);
    const md = readFileSync(join(outDir, 'summary.md'), 'utf8');
    assert.match(md, /普通模式 252 生涯 \+ 一命极限 252 生涯/);

    // 缺少第 15 片时抛出失败并写出可发布的安全失败报告
    const missingDir = join(dir, 'missing-out');
    const shardLastPath = join(shardsDir, 'macro-raw-15', 'shard-15.json');
    const shardLastRaw = readFileSync(shardLastPath, 'utf8');
    unlinkSync(shardLastPath);
    assert.throws(() => mergeMacroShards(shardsDir, 16, missingDir, 100), /分片数量不足/);
    const failed = JSON.parse(
      readFileSync(join(missingDir, 'summary.json'), 'utf8'),
    ) as MacroReport;
    assert.equal(failed.state, 'failed');
    assert.equal(validMacroReport(failed), true);
    assert.equal(failed.modes.length, 0);

    // 恢复分片 15 但注入 commit 不一致同样失败
    const badCommit = {
      ...(JSON.parse(shardLastRaw) as MacroShardPayload),
      commit: '0'.repeat(40),
    };
    writeFileSync(shardLastPath, JSON.stringify(badCommit));
    assert.throws(
      () => mergeMacroShards(shardsDir, 16, join(dir, 'bad-commit'), 101),
      /提交不一致/,
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('宏观测评协议拒绝残缺样本、非法SHA、倒挂汇总及带数据失败态', () => {
  const valid = completeReport();
  assert.equal(validMacroReport(valid), true);
  assert.equal(
    validMacroReport({
      ...valid,
      state: 'failed',
      returned: 120,
      error: '分片超时',
      modes: [],
    }),
    true,
  );
  for (const mutate of [
    (r: MacroReport) => {
      (r as unknown as { planned: number }).planned = 500;
    },
    (r: MacroReport) => {
      r.returned = 503;
    },
    (r: MacroReport) => {
      r.weights.macroSha256 = 'bad';
    },
    (r: MacroReport) => {
      r.modes[0].trialCleared = r.modes[0].sixCleared + 1;
    },
    (r: MacroReport) => {
      r.modes[0].roots[0].samples = 35;
    },
    (r: MacroReport) => {
      r.modes[0].paths[0].trialCleared += 1;
    },
    (r: MacroReport) => {
      r.state = 'failed';
      r.error = 'failed-with-modes';
    },
  ]) {
    const r = structuredClone(valid);
    mutate(r);
    assert.equal(validMacroReport(r), false);
  }
  const interval = macroInterval(126, 252);
  assert.ok(interval[0] > 0.43 && interval[1] < 0.57);
  assert.deepEqual(macroInterval(0, 0), [0, 0]);
});

test('宏观测评恢复只信任master正式任务，--check强制校验当前权重与清白工作区', () => {
  const repo = 'chenxuan520/qinglan-xiuxian';
  const run = {
    path: '.github/workflows/macro-benchmark.yml',
    head_branch: 'master',
    head_repository: { full_name: repo },
    status: 'completed',
    conclusion: 'failure',
    event: 'schedule',
  };
  assert.equal(eligibleMacroRun(run, repo), true);
  for (const bad of [
    { event: 'pull_request' },
    { status: 'in_progress' },
    { conclusion: 'cancelled' },
    { head_branch: 'dev' },
    { head_repository: { full_name: 'other/repo' } },
    { path: '.github/workflows/autoplay-balance.yml' },
  ]) {
    assert.equal(eligibleMacroRun({ ...run, ...bad }, repo), false);
  }

  const dir = mkdtempSync(join(tmpdir(), 'qinglan-macro-restore-'));
  try {
    const rep = completeReport();
    writeMacroReport(dir, rep, macroSummaryMarkdown(rep));
    assert.equal(checkDailyMacroReport(dir, rep.commit, 456, true).state, 'complete');
    assert.throws(() => checkDailyMacroReport(dir, 'c'.repeat(40), 456, true));
    assert.throws(() => checkDailyMacroReport(dir, rep.commit, 457, true));

    // 旧权重摘要在无 --check 时允许恢复，加 requireCurrentWeights=true 时拒绝
    const oldWeights = structuredClone(rep);
    oldWeights.weights.battleSha256 = '0'.repeat(64);
    writeMacroReport(dir, oldWeights, macroSummaryMarkdown(oldWeights));
    assert.equal(checkDailyMacroReport(dir, rep.commit, 456, false).state, 'complete');
    assert.throws(() => checkDailyMacroReport(dir, rep.commit, 456, true), /战斗权重校验不符/);

    writeMacroReport(dir, { ...rep, dirty: true }, macroSummaryMarkdown(rep));
    assert.throws(() => checkDailyMacroReport(dir));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('监控HTML展示双模式七劫数据、折叠分表、36h警告、失败状态且严格转义', () => {
  const rep = { ...completeReport(), elapsedSeconds: 1234.56 };
  const snapshotBefore = structuredClone(rep);
  const html = macroMonitorHTML(rep, Date.parse('2026-12-12T06:00:00Z'));
  assert.deepEqual(rep, snapshotBefore);
  assert.match(html, /测评执行完整/);
  assert.match(html, /用时 1234\.6 秒/);
  assert.match(html, /3998\.0 岁/);
  assert.match(html, /普通模式 252 生涯 \+ 一命极限 252 生涯/);
  assert.match(html, /504/);
  assert.match(html, /七劫破关率/);
  assert.match(html, /前六关连通率/);
  assert.match(html, /双灵根/);
  assert.match(html, /正道/);
  assert.match(html, /<h3>分灵根明细<\/h3>/);
  assert.match(html, /<h3>分路线明细<\/h3>/);
  assert.match(html, /class="nowrap-stats"/);
  assert.match(html, /<details>/);
  assert.doesNotMatch(html, /<details open|超过36小时/);

  assert.match(macroMonitorHTML(rep, Date.parse('2026-12-14T06:00:00Z')), /超过36小时/);

  const failed = macroMonitorHTML({
    ...rep,
    state: 'failed',
    returned: 120,
    error: '<script>alert(1)</script>',
    modes: [],
  });
  assert.match(failed, /测评执行失败/);
  assert.match(failed, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
  assert.doesNotMatch(failed, /<script>|<table/);
});

test('观察器正确采集 kind=macro 指标、配置解析及 macro-benchmark.yml 结构合规', () => {
  const cfg = parseObserverConfig(
    JSON.parse(readFileSync('scripts/observer/observer.config.json', 'utf8')),
  );
  const macroSpec = cfg.sources.find((s) => s.id === 'macro');
  assert.ok(macroSpec && macroSpec.kind === 'macro');
  assert.ok(cfg.sources.some((s) => s.id === 'macro-task' && s.kind === 'github'));

  const rep = completeReport();
  const at = '2026-12-12T06:00:00Z';
  const obs = normalizeSource(macroSpec, rep, at);
  assert.equal(obs.status, 'ready');
  assert.equal(obs.comparisonKey, 'simulation/macro/daily-504');
  assert.equal(obs.metrics.length, 4);
  assert.deepEqual(
    obs.metrics.map((m) => m.id),
    ['normal-trial', 'normal-six', 'extreme-trial', 'extreme-six'],
  );

  const failedObs = normalizeSource(
    macroSpec,
    { ...rep, state: 'failed', returned: 0, error: 'boom', modes: [] },
    at,
  );
  assert.equal(failedObs.status, 'failed');
  assert.equal(failedObs.signals[0].id, 'report-failed');
  assert.equal(normalizeSource(macroSpec, { bad: true }, at).status, 'invalid');

  const yaml = readFileSync('.github/workflows/macro-benchmark.yml', 'utf8');
  assert.match(yaml, /cron: '0 4 \* \* \*'/);
  assert.match(yaml, /shard: \[0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15\]/);
  assert.match(yaml, /scripts\/assets\/restore-ai-weights\.ts/);
  assert.match(yaml, /restore-macro-report\.ts --check dist\/macro-report/);
  assert.match(yaml, /ref: \$\{\{ steps\.game\.outputs\.sha \}\}\n\s+fetch-depth: 0/);
  assert.equal(yaml.match(/overwrite: true/g)?.length, 2);
  assert.doesNotMatch(yaml, /balance:gate:full|balance:ci/);
});
