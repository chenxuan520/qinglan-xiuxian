import { mkdirSync, writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Worker } from 'node:worker_threads';
import { SPIRIT_ROOTS } from '../../../src/core/data.ts';
import type { LifeMode } from '../../../src/core/life-mode.ts';
import type { MacroCadence } from './env.ts';
import { loadMacroCheckpoint } from './model.ts';
import { buildMacroEvalTasks, summarizeMacroEval, type MacroEvalSummary } from './train.ts';
import type { MacroEvalResult, MacroEvalTask } from './worker.ts';

const REPO_ROOT = resolve(fileURLToPath(new URL('../../..', import.meta.url)));
const DEFAULT_OUT_DIR = join(REPO_ROOT, 'artifacts/ai-train/macro');
const WORKER_URL = new URL('./worker.ts', import.meta.url);

const ROOT_LABELS: Record<string, string> = {
  heaven: '天灵根',
  variant: '异灵根',
  dual: '双灵根',
  triple: '三灵根',
  quad: '四灵根',
  five: '五灵根',
  none: '无灵根',
};

function pct(v: number): string {
  return `${(v * 100).toFixed(1)}%`;
}

export async function runMacroRealEvalParallel(opts: {
  tasks: MacroEvalTask[];
  useStep1Move: boolean;
  useStep2Choice: boolean;
  weights: Float32Array | null;
  profile?: 'bare' | 'earned';
  cadence: MacroCadence;
  lifeMode?: LifeMode;
  numWorkers?: number;
}): Promise<MacroEvalResult[]> {
  const {
    tasks,
    useStep1Move,
    useStep2Choice,
    weights,
    profile = 'earned',
    cadence,
    lifeMode = 'normal',
    numWorkers = Math.min(64, availableParallelism()),
  } = opts;
  const results = new Array<MacroEvalResult>(tasks.length);
  if (!tasks.length) return results;

  const workersCount = Math.min(numWorkers, tasks.length);
  const batchSize = Math.max(1, Math.min(2, Math.ceil(tasks.length / (workersCount * 4))));
  let cursor = 0;

  await new Promise<void>((resAll, rejAll) => {
    let activeWorkers = workersCount;
    let failed = false;

    for (let wid = 0; wid < workersCount; wid++) {
      const worker = new Worker(WORKER_URL, {
        workerData: {
          workerId: wid,
          simMode: 'real',
          careersPerIter: 1,
          surrogatePath: '',
          cadence,
          lifeMode,
          evalOnly: true,
          useStep1Move,
          useStep2Choice,
        },
      });
      let pending: number[] = [];

      const assignNext = () => {
        if (failed || cursor >= tasks.length) {
          worker.terminate().catch(() => {});
          activeWorkers--;
          if (activeWorkers === 0) resAll();
          return;
        }
        const start = cursor;
        const end = Math.min(tasks.length, start + batchSize);
        cursor = end;
        pending = [];
        const batch: MacroEvalTask[] = [];
        for (let i = start; i < end; i++) {
          pending.push(i);
          batch.push(tasks[i]);
        }
        worker.postMessage({ type: 'eval', tasks: batch, weights, profile, evalSimMode: 'real' });
      };

      worker.on('message', (msg: { type: string; results?: MacroEvalResult[] }) => {
        if (msg.type !== 'eval' || !msg.results) return;
        for (let i = 0; i < pending.length; i++) results[pending[i]] = msg.results[i];
        assignNext();
      });
      worker.on('error', (err: Error) => {
        if (failed) return;
        failed = true;
        rejAll(err);
      });
      assignNext();
    }
  });

  return results;
}

interface MacroEvalEntry {
  label: string;
  summary: MacroEvalSummary;
}

function formatMacroMarkdown(
  entries: MacroEvalEntry[],
  ckPath: string,
  totalTasks: number,
  lifeMode: LifeMode = 'normal',
): string {
  const [b0, rEarned, aiEarned, fullAi] = entries;
  const title =
    lifeMode === 'extreme'
      ? `# 第三步（自主宏观发育 AI）一命极限模式（问道起步·零容错·零广告）真实引擎 ${totalTasks} 生涯全量 4 路对比报告`
      : `# 第三步（自主宏观发育 AI）真实引擎 ${totalTasks} 生涯全量 4 路对比报告（零广告）`;
  const lines: string[] = [
    title,
    '',
    `宏观检查点：\`${ckPath}\``,
    '',
    '## 总览对照',
    '',
    '| 指标 | 规则+裸跑 | 规则+规则(Earned) | Step1+Step2+规则(Earned) | Step1+Step2+Step3(全AI) |',
    '| --- | --- | --- | --- | --- |',
    `| 终关七劫破关率 | ${pct(b0.summary.trialWinRate)} | ${pct(rEarned.summary.trialWinRate)} | ${pct(aiEarned.summary.trialWinRate)} | ${pct(fullAi.summary.trialWinRate)} |`,
    `| 前六关全通率 | ${pct(b0.summary.sixClearRate)} | ${pct(rEarned.summary.sixClearRate)} | ${pct(aiEarned.summary.sixClearRate)} | ${pct(fullAi.summary.sixClearRate)} |`,
    `| 前六关平均通关数 | ${b0.summary.avgCleared.toFixed(2)} | ${rEarned.summary.avgCleared.toFixed(2)} | ${aiEarned.summary.avgCleared.toFixed(2)} | ${fullAi.summary.avgCleared.toFixed(2)} |`,
    `| 平均出战次数 | ${b0.summary.avgRuns.toFixed(1)} | ${rEarned.summary.avgRuns.toFixed(1)} | ${aiEarned.summary.avgRuns.toFixed(1)} | ${fullAi.summary.avgRuns.toFixed(1)} |`,
    `| Macro Composite | ${b0.summary.compositeScore.toFixed(2)} | ${rEarned.summary.compositeScore.toFixed(2)} | ${aiEarned.summary.compositeScore.toFixed(2)} | ${fullAi.summary.compositeScore.toFixed(2)} |`,
    '',
    '## 按全部 7 灵根细分（前六关全通率 / 终关七劫胜率 / 均关）',
    '',
    '| 灵根 | 规则+裸跑 | 规则+Earned | Step1+Step2+Earned | Step1+Step2+Step3 |',
    '| --- | --- | --- | --- | --- |',
  ];

  for (const { id } of SPIRIT_ROOTS) {
    const cell = (e: MacroEvalEntry) => {
      const b = e.summary.byRoot[id];
      return b ? `${pct(b.sixRate)} / ${pct(b.trialRate)} (${b.avgCleared.toFixed(2)})` : '-';
    };
    lines.push(
      `| ${ROOT_LABELS[id] ?? id} | ${cell(b0)} | ${cell(rEarned)} | ${cell(aiEarned)} | ${cell(fullAi)} |`,
    );
  }
  lines.push('');
  return lines.join('\n');
}

async function main() {
  const args = process.argv.slice(2);
  let ckPath = join(DEFAULT_OUT_DIR, 'best.json');
  let perRoot = 36;
  let cadence: MacroCadence = 'adaptive';
  let lifeMode: LifeMode = 'normal';
  let jobs = Math.min(64, availableParallelism());

  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '--checkpoint') ckPath = resolve(args[++i]);
    else if (a === '--per-root') perRoot = Number(args[++i]);
    else if (a === '--cadence') cadence = args[++i] as MacroCadence;
    else if (a === '--life-mode') lifeMode = args[++i] as LifeMode;
    else if (a === '--jobs') jobs = Math.max(1, Number(args[++i]));
  }

  mkdirSync(DEFAULT_OUT_DIR, { recursive: true });
  const ck = loadMacroCheckpoint(ckPath);
  const tasks = buildMacroEvalTasks(perRoot);
  console.log(
    `Loaded Step 3 checkpoint ${ckPath} lifeMode=${lifeMode} meta=${JSON.stringify(ck.meta)}, tasks=${tasks.length}`,
  );

  const specs = [
    { label: '规则+裸跑', move: false, choice: false, weights: null, profile: 'bare' as const },
    { label: '规则+Earned', move: false, choice: false, weights: null, profile: 'earned' as const },
    {
      label: 'Step1+Step2+Earned',
      move: true,
      choice: true,
      weights: null,
      profile: 'earned' as const,
    },
    {
      label: 'Step1+Step2+Step3',
      move: true,
      choice: true,
      weights: ck.weights,
      profile: 'earned' as const,
    },
  ];

  const entries: MacroEvalEntry[] = [];
  for (const sp of specs) {
    const t0 = Date.now();
    console.log(`Evaluating [${sp.label}] (${lifeMode}) in REAL engine across ${jobs} workers...`);
    const results = await runMacroRealEvalParallel({
      tasks,
      useStep1Move: sp.move,
      useStep2Choice: sp.choice,
      weights: sp.weights,
      profile: sp.profile,
      cadence,
      lifeMode,
      numWorkers: jobs,
    });
    const summary = summarizeMacroEval(results);
    console.log(
      `  Done in ${((Date.now() - t0) / 1000).toFixed(1)}s: composite=${summary.compositeScore.toFixed(2)}, trial=${pct(summary.trialWinRate)}, six=${pct(summary.sixClearRate)}(avg${summary.avgCleared.toFixed(2)})`,
    );
    entries.push({ label: sp.label, summary });
  }

  const md = formatMacroMarkdown(entries, ckPath, tasks.length, lifeMode);
  console.log('\n' + md);
  const reportMdName = lifeMode === 'extreme' ? 'eval-report-extreme.md' : 'eval-report.md';
  const reportJsonName = lifeMode === 'extreme' ? 'eval-report-extreme.json' : 'eval-report.json';
  writeFileSync(join(DEFAULT_OUT_DIR, reportMdName), md);
  writeFileSync(
    join(DEFAULT_OUT_DIR, reportJsonName),
    JSON.stringify({ checkpoint: ckPath, lifeMode, meta: ck.meta, entries }, null, 2),
  );
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    console.error(err);
    process.exitCode = 1;
  });
}
