import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Worker } from 'node:worker_threads';
import { STRONG_AI_WEIGHTS } from '../../src/battle/strong-ai-weights.ts';
import { decodeStrongWeights } from '../../src/battle/neural-weights.ts';
import { CULTIVATION_PATHS, SPIRIT_ROOTS } from '../../src/core/data.ts';
import { MACRO_AI_WEIGHTS } from '../../src/macro/macro-ai-weights.ts';
import { decodeMacroWeights } from '../../src/macro/macro-weights.ts';
import {
  MACRO_BENCHMARK_PLANNED,
  MACRO_REPORT_LIFE_MODES,
  MACRO_REPORT_PATHS,
  MACRO_REPORT_ROOTS,
  macroInterval,
  validMacroReport,
  type MacroGroupStats,
  type MacroModeSummary,
  type MacroReport,
} from '../../src/services/macro-report.ts';
import {
  macroBenchmarkCases,
  macroCaseKey,
  type MacroCampaignSample,
  type MacroCase,
} from './macro-simulation.ts';

const repository = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const rootName = (id: string) =>
  (
    ({ dual: '双灵根', triple: '三灵根', quad: '四灵根', five: '五灵根' }) as Record<string, string>
  )[id] ??
  SPIRIT_ROOTS.find((r) => r.id === id)?.name ??
  id;
const pathName = (id: string) => CULTIVATION_PATHS.find((p) => p.id === id)?.name ?? id;
const sha256File = (path: string) => createHash('sha256').update(readFileSync(path)).digest('hex');
const git = (args: string[]) =>
  execFileSync('git', args, { cwd: repository, encoding: 'utf8' }).trim();

export function macroBenchmarkSourceHash(): string {
  const files = git([
    'ls-files',
    '--cached',
    '--others',
    '--exclude-standard',
    'src',
    'scripts/macro-benchmark',
    'package.json',
    'package-lock.json',
  ])
    .split('\n')
    .filter(Boolean);
  const hash = createHash('sha256');
  for (const file of [...new Set(files)].sort()) {
    hash.update(file + '\0').update(readFileSync(join(repository, file)));
  }
  return hash.digest('hex');
}

export function resolveMacroBenchmarkWeights(
  root = repository,
  env: Record<string, string | undefined> = process.env,
): { battlePath: string; macroPath: string } {
  const battleEnv = env.QINGLAN_AI_WEIGHTS_FILE?.trim();
  const macroEnv = env.QINGLAN_MACRO_AI_WEIGHTS_FILE?.trim();
  const battlePath = battleEnv
    ? resolve(root, battleEnv)
    : join(root, 'artifacts/ai-train/ai-weights-v1.bin');
  const macroPath = macroEnv
    ? resolve(root, macroEnv)
    : join(root, 'artifacts/ai-train/ai-macro-v1.bin');
  if (!existsSync(battlePath)) {
    throw new Error(
      `缺少战斗权重文件：${battlePath}（请设置 QINGLAN_AI_WEIGHTS_FILE 或先运行 restore-ai-weights.ts）`,
    );
  }
  if (!existsSync(macroPath)) {
    throw new Error(
      `缺少宏观权重文件：${macroPath}（请设置 QINGLAN_MACRO_AI_WEIGHTS_FILE 或先运行 restore-ai-weights.ts）`,
    );
  }
  return { battlePath, macroPath };
}

export function selectMacroShard(
  cases: readonly MacroCase[],
  shardIndex: number,
  shardCount: number,
): MacroCase[] {
  assert.ok(
    Number.isInteger(shardIndex) &&
      Number.isInteger(shardCount) &&
      shardCount >= 1 &&
      shardIndex >= 0 &&
      shardIndex < shardCount,
    `非法分片参数：${shardIndex}/${shardCount}`,
  );
  return cases.filter((_, i) => i % shardCount === shardIndex);
}

function summarizeGroup(id: string, rows: readonly MacroCampaignSample[]): MacroGroupStats {
  const n = rows.length;
  return {
    id,
    samples: n,
    sixCleared: rows.filter((r) => r.sixCleared).length,
    trialCleared: rows.filter((r) => r.trialCleared).length,
    avgBattles: n ? rows.reduce((s, r) => s + r.battles, 0) / n : 0,
    avgAge: n ? rows.reduce((s, r) => s + r.age, 0) / n : 0,
  };
}

function median(values: number[]): number {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

export function summarizeMacroSamples(
  samples: readonly MacroCampaignSample[],
  plannedCases = macroBenchmarkCases(),
): MacroModeSummary[] {
  const expectedKeys = new Set(plannedCases.map((c) => c.key));
  assert.equal(
    samples.length,
    plannedCases.length,
    `样本总数不符：${samples.length}/${plannedCases.length}`,
  );
  const seen = new Set<string>();
  for (const s of samples) {
    assert.ok(s && typeof s.key === 'string' && expectedKeys.has(s.key), `未知样本：${s?.key}`);
    assert.equal(macroCaseKey(s.case), s.key, `样本键不一致：${s.key}`);
    assert.ok(!seen.has(s.key), `重复样本：${s.key}`);
    seen.add(s.key);
  }

  return MACRO_REPORT_LIFE_MODES.map(({ id: lifeMode }) => {
    const modeRows = samples.filter((s) => s.case.lifeMode === lifeMode);
    const n = modeRows.length;
    return {
      lifeMode,
      samples: n,
      sixCleared: modeRows.filter((r) => r.sixCleared).length,
      trialCleared: modeRows.filter((r) => r.trialCleared).length,
      avgBattles: n ? modeRows.reduce((s, r) => s + r.battles, 0) / n : 0,
      medianBattles: median(modeRows.map((r) => r.battles)),
      avgAge: n ? modeRows.reduce((s, r) => s + r.age, 0) / n : 0,
      roots: MACRO_REPORT_ROOTS.map((rootId) =>
        summarizeGroup(
          rootId,
          modeRows.filter((r) => r.case.root === rootId),
        ),
      ),
      paths: MACRO_REPORT_PATHS.map((pathId) =>
        summarizeGroup(
          pathId,
          modeRows.filter((r) => r.case.path === pathId),
        ),
      ),
    };
  });
}

export function macroSummaryMarkdown(report: MacroReport): string {
  const pct = (won: number, total: number) =>
    total ? `${((won / total) * 100).toFixed(1)}%` : '—';
  if (report.state === 'failed') {
    return [
      '# 超级 AI 仙途托管每日测评失败',
      '',
      report.error ?? '测评执行失败',
      '',
      `已返回 ${report.returned}/${report.planned} 条；源提交 ${report.commit}。`,
    ].join('\n');
  }
  const normal = report.modes[0];
  const extreme = report.modes[1];
  return [
    '# 超级 AI 仙途托管每日测评',
    '',
    `普通模式 252 生涯 + 一命极限 252 生涯，共 ${report.planned} 条；实跑 ${report.elapsedSeconds.toFixed(1)} 秒。`,
    '纯零广告官网「仙途托管」口径：宏观双模型权重 + 超强战斗权重，覆 7 灵根 × 正魔兼修 × 手机/电脑双场地。',
    '',
    '| 模式 | 六境连通率 | 七劫破关率 | 95%区间 | 平均/中位局数 | 均终局年岁 |',
    '| --- | --- | --- | --- | --- | --- |',
    ...report.modes.map((m, idx) => {
      const label = MACRO_REPORT_LIFE_MODES[idx].name;
      const ci = macroInterval(m.trialCleared, m.samples)
        .map((x) => `${(x * 100).toFixed(1)}%`)
        .join('～');
      return `| ${label} | ${m.sixCleared}/${m.samples} (${pct(m.sixCleared, m.samples)}) | ${m.trialCleared}/${m.samples} (${pct(m.trialCleared, m.samples)}) | ${ci} | ${m.avgBattles.toFixed(1)} / ${m.medianBattles.toFixed(1)} | ${m.avgAge.toFixed(1)} 岁 |`;
    }),
    '',
    '## 分灵根明细',
    '',
    '| 灵根 | 普通六境 | 普通七劫 | 普通均局 | 极限六境 | 极限七劫 | 极限均局 |',
    '| --- | --- | --- | --- | --- | --- | --- |',
    ...MACRO_REPORT_ROOTS.map((rootId, idx) => {
      const nr = normal.roots[idx];
      const er = extreme.roots[idx];
      return `| ${rootName(rootId)} | ${pct(nr.sixCleared, nr.samples)} | ${nr.trialCleared}/${nr.samples} (${pct(nr.trialCleared, nr.samples)}) | ${nr.avgBattles.toFixed(1)} | ${pct(er.sixCleared, er.samples)} | ${er.trialCleared}/${er.samples} (${pct(er.trialCleared, er.samples)}) | ${er.avgBattles.toFixed(1)} |`;
    }),
    '',
    '## 分路线明细',
    '',
    '| 路线 | 普通六境 | 普通七劫 | 极限六境 | 极限七劫 |',
    '| --- | --- | --- | --- | --- |',
    ...MACRO_REPORT_PATHS.map((pathId, idx) => {
      const np = normal.paths[idx];
      const ep = extreme.paths[idx];
      return `| ${pathName(pathId)} | ${pct(np.sixCleared, np.samples)} | ${pct(np.trialCleared, np.samples)} | ${pct(ep.sixCleared, ep.samples)} | ${pct(ep.trialCleared, ep.samples)} |`;
    }),
  ].join('\n');
}

export function writeMacroReport(directory: string, report: MacroReport, markdown: string): void {
  assert.ok(validMacroReport(report), '宏观 AI 测评报告完整性校验失败');
  mkdirSync(directory, { recursive: true });
  writeFileSync(join(directory, 'summary.json'), JSON.stringify(report, null, 2));
  writeFileSync(join(directory, 'summary.md'), markdown + '\n');
}

export interface MacroShardPayload {
  schemaVersion: 1;
  shardIndex: number;
  shardCount: number;
  commit: string;
  sourceHash: string;
  dirty: boolean;
  battleSha256: string;
  macroSha256: string;
  elapsedSeconds: number;
  samples: MacroCampaignSample[];
  errors: Array<{ key: string; error: string }>;
}

async function runCasesWithWorkers(
  cases: readonly MacroCase[],
  battleWeightsPath: string,
  macroWeightsPath: string,
  jobs: number,
  label: string,
): Promise<{ samples: MacroCampaignSample[]; errors: Array<{ key: string; error: string }> }> {
  const samples: MacroCampaignSample[] = [];
  const errors: Array<{ key: string; error: string }> = [];
  let next = 0;
  let lastLog = Date.now();
  const started = lastLog;
  const workers: Worker[] = [];

  try {
    await Promise.all(
      Array.from({ length: Math.min(jobs, Math.max(1, cases.length)) }, () => {
        if (!cases.length) return Promise.resolve();
        return new Promise<void>((complete, reject) => {
          const worker = new Worker(new URL('./macro-worker.ts', import.meta.url), {
            workerData: { battleWeightsPath, macroWeightsPath },
            execArgv: ['--experimental-strip-types'],
          });
          workers.push(worker);
          let current: MacroCase | undefined;
          const sendNext = () => {
            current = cases[next++];
            worker.postMessage(current ?? null);
          };
          worker.on(
            'message',
            (msg: MacroCampaignSample | { key: string; case: MacroCase; error: string }) => {
              if (!current || msg?.key !== current.key) {
                reject(new Error(`worker 返回非预期任务：${msg?.key}`));
                return;
              }
              if ('error' in msg) errors.push({ key: msg.key, error: msg.error });
              else samples.push(msg);
              const done = samples.length + errors.length;
              if (Date.now() - lastLog > 15000 || done === cases.length) {
                console.log(
                  `${label} ${done}/${cases.length}，异常 ${errors.length}，${((Date.now() - started) / 1000).toFixed(1)} 秒`,
                );
                lastLog = Date.now();
              }
              sendNext();
            },
          );
          worker.on('error', reject);
          worker.on('exit', (code) => {
            if (code !== 0) reject(new Error(`macro-worker 异常退出：${code}`));
            else if (current) reject(new Error(`macro-worker 遗漏任务：${current.key}`));
            else complete();
          });
          sendNext();
        });
      }),
    );
  } catch (err) {
    await Promise.all(workers.map((w) => w.terminate()));
    throw err;
  }
  return { samples, errors };
}

async function verifyLocalWeights(battlePath: string, macroPath: string) {
  const battleSha256 = sha256File(battlePath);
  const macroSha256 = sha256File(macroPath);
  assert.equal(battleSha256, STRONG_AI_WEIGHTS.sha256, '战斗权重 SHA-256 与清单不符');
  assert.equal(macroSha256, MACRO_AI_WEIGHTS.sha256, '宏观权重 SHA-256 与清单不符');
  const battleBuf = readFileSync(battlePath);
  const macroBuf = readFileSync(macroPath);
  await Promise.all([
    decodeStrongWeights(
      battleBuf.buffer.slice(battleBuf.byteOffset, battleBuf.byteOffset + battleBuf.byteLength),
    ),
    decodeMacroWeights(
      macroBuf.buffer.slice(macroBuf.byteOffset, macroBuf.byteOffset + macroBuf.byteLength),
    ),
  ]);
  return { battleSha256, macroSha256 };
}

export async function runMacroShard(
  shardIndex: number,
  shardCount: number,
  outDir: string,
  jobs = Math.max(1, availableParallelism()),
): Promise<MacroShardPayload> {
  const started = performance.now();
  const commit = git(['rev-parse', 'HEAD']);
  const sourceHash = macroBenchmarkSourceHash();
  const dirty = !!git(['status', '--porcelain']);
  const { battlePath, macroPath } = resolveMacroBenchmarkWeights();
  const { battleSha256, macroSha256 } = await verifyLocalWeights(battlePath, macroPath);

  const cases = selectMacroShard(macroBenchmarkCases(), shardIndex, shardCount);
  const { samples, errors } = await runCasesWithWorkers(
    cases,
    battlePath,
    macroPath,
    jobs,
    `超级 AI 分片 ${shardIndex + 1}/${shardCount}`,
  );
  assert.equal(macroBenchmarkSourceHash(), sourceHash, '运行期间源码发生变化');
  assert.equal(git(['rev-parse', 'HEAD']), commit, '运行期间提交发生变化');

  const payload: MacroShardPayload = {
    schemaVersion: 1,
    shardIndex,
    shardCount,
    commit,
    sourceHash,
    dirty,
    battleSha256,
    macroSha256,
    elapsedSeconds: (performance.now() - started) / 1000,
    samples,
    errors,
  };
  mkdirSync(outDir, { recursive: true });
  writeFileSync(join(outDir, `shard-${shardIndex}.json`), JSON.stringify(payload));
  if (errors.length > 0) {
    throw new Error(`分片 ${shardIndex}/${shardCount} 发生 ${errors.length} 例模拟异常`);
  }
  return payload;
}

function readAllShardFiles(directory: string): MacroShardPayload[] {
  const files = readdirSync(directory, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && /^shard-\d+\.json$/.test(entry.name))
    .map((entry) => join(entry.parentPath, entry.name))
    .sort();
  return files.map((file) => JSON.parse(readFileSync(file, 'utf8')) as MacroShardPayload);
}

export function mergeMacroShards(
  shardsDir: string,
  shardCount: number,
  outDir: string,
  runId: number | null = process.env.GITHUB_RUN_ID ? Number(process.env.GITHUB_RUN_ID) : null,
): MacroReport {
  const started = performance.now();
  const commit = git(['rev-parse', 'HEAD']);
  const sourceHash = macroBenchmarkSourceHash();
  const dirty = !!git(['status', '--porcelain']);
  assert.ok(runId === null || (Number.isSafeInteger(runId) && runId > 0), '非法 Actions 运行编号');
  const planned = macroBenchmarkCases();
  let returned = 0;
  let weightsMeta = {
    battleSha256: STRONG_AI_WEIGHTS.sha256,
    macroSha256: MACRO_AI_WEIGHTS.sha256,
  };

  const makeMeta = (elapsedSeconds: number) => ({
    schemaVersion: 1 as const,
    generatedAt: new Date().toISOString(),
    commit,
    sourceHash,
    dirty,
    runId,
    elapsedSeconds,
    planned: MACRO_BENCHMARK_PLANNED,
    returned,
    weights: weightsMeta,
  });

  try {
    const shards = readAllShardFiles(shardsDir);
    assert.equal(shards.length, shardCount, `分片数量不足：${shards.length}/${shardCount}`);
    const shardIndices = new Set(shards.map((s) => s.shardIndex));
    assert.equal(shardIndices.size, shardCount, '存在重复分片编号');
    for (let i = 0; i < shardCount; i++) {
      assert.ok(shardIndices.has(i), `缺失分片：${i}`);
    }

    const allSamples: MacroCampaignSample[] = [];
    const allErrors: Array<{ key: string; error: string }> = [];
    let totalElapsed = 0;
    for (const s of shards) {
      assert.equal(s.schemaVersion, 1);
      assert.equal(s.shardCount, shardCount);
      assert.equal(s.commit, commit, `分片 ${s.shardIndex} 提交不一致`);
      assert.equal(s.sourceHash, sourceHash, `分片 ${s.shardIndex} 源码不一致`);
      assert.equal(s.dirty, dirty, `分片 ${s.shardIndex} 工作区脏状态不一致`);
      assert.equal(s.battleSha256, STRONG_AI_WEIGHTS.sha256, '战斗权重校验不一致');
      assert.equal(s.macroSha256, MACRO_AI_WEIGHTS.sha256, '宏观权重校验不一致');
      totalElapsed = Math.max(totalElapsed, s.elapsedSeconds);
      allSamples.push(...s.samples);
      allErrors.push(...s.errors);
      returned += s.samples.length;
    }
    weightsMeta = {
      battleSha256: shards[0].battleSha256,
      macroSha256: shards[0].macroSha256,
    };
    assert.equal(allErrors.length, 0, `共有 ${allErrors.length} 条模拟异常`);
    const modes = summarizeMacroSamples(allSamples, planned);
    const report: MacroReport = {
      ...makeMeta(totalElapsed || (performance.now() - started) / 1000),
      state: 'complete',
      error: null,
      modes,
    };
    const md = macroSummaryMarkdown(report);
    writeMacroReport(outDir, report, md);
    console.log('\n' + md + `\n公开摘要：${outDir}`);
    return report;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    const failed: MacroReport = {
      ...makeMeta((performance.now() - started) / 1000),
      state: 'failed',
      error: msg.slice(0, 400),
      modes: [],
    };
    writeMacroReport(outDir, failed, macroSummaryMarkdown(failed));
    throw err;
  }
}

export async function runMacroBenchmark(
  outDir = join(repository, 'artifacts/macro-benchmark'),
  jobs = Math.max(1, availableParallelism()),
): Promise<MacroReport> {
  const scratchDir = join(repository, 'artifacts/macro-benchmark-single-shard');
  rmSync(scratchDir, { recursive: true, force: true });
  try {
    await runMacroShard(0, 1, scratchDir, jobs);
    return mergeMacroShards(scratchDir, 1, outDir);
  } finally {
    rmSync(scratchDir, { recursive: true, force: true });
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  if (args.length === 1 && args[0] === '--plan') {
    const cases = macroBenchmarkCases();
    console.log(
      `超级 AI 仙途托管每日测评计划：普通 252 + 一命极限 252 = 共 ${cases.length} 条（7 灵根 × 3 路线 × 12 种子，零广告托管，启用战斗+宏观双权重）。`,
    );
  } else {
    let shard: { index: number; count: number } | undefined;
    let mergeDir: string | undefined;
    let shardCount = 16;
    let outDir = join(repository, 'artifacts/macro-benchmark');
    for (let i = 0; i < args.length; i++) {
      const arg = args[i];
      if (arg === '--shard' && args[i + 1]) {
        const [idx, cnt] = args[++i].split('/').map(Number);
        shard = { index: idx, count: cnt };
      } else if (arg === '--merge' && args[i + 1]) {
        mergeDir = resolve(args[++i]);
      } else if (arg === '--shard-count' && args[i + 1]) {
        shardCount = Number(args[++i]);
      } else if (arg === '--out' && args[i + 1]) {
        outDir = resolve(args[++i]);
      } else {
        throw new Error(`未知参数：${arg}`);
      }
    }
    if (shard && mergeDir) throw new Error('--shard 与 --merge 不能同时指定');
    if (shard) await runMacroShard(shard.index, shard.count, outDir);
    else if (mergeDir) mergeMacroShards(mergeDir, shardCount, outDir);
    else await runMacroBenchmark(outDir);
  }
}
