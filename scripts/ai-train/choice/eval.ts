import { mkdirSync, writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Worker } from 'node:worker_threads';
import { SPIRIT_ROOTS } from '../../../src/core/data.ts';
import type { Cadence } from '../scenarios.ts';
import {
  fullChoiceEvalTasks,
  summarizeChoiceEval,
  type ChoiceEvalResult,
  type ChoiceEvalSummary,
  type ChoiceEvalTask,
} from './eval-runner.ts';
import { loadChoiceCheckpoint } from './model.ts';
import type { MoverKind } from './scenarios.ts';

const REPO_ROOT = resolve(fileURLToPath(new URL('../../..', import.meta.url)));
const DEFAULT_OUT_DIR = join(REPO_ROOT, 'artifacts/ai-train/choice');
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

export async function runChoiceEvalParallel(
  tasks: ChoiceEvalTask[],
  moverKind: MoverKind,
  choiceWeights: Float32Array | null,
  numWorkers = Math.min(64, availableParallelism()),
): Promise<ChoiceEvalResult[]> {
  const results = new Array<ChoiceEvalResult>(tasks.length);
  if (!tasks.length) return results;

  const workersCount = Math.min(numWorkers, tasks.length);
  const batchSize = Math.max(1, Math.min(4, Math.ceil(tasks.length / (workersCount * 6))));
  let cursor = 0;

  await new Promise<void>((resolveAll, rejectAll) => {
    let activeWorkers = workersCount;
    let failed = false;

    for (let wid = 0; wid < workersCount; wid++) {
      const worker = new Worker(WORKER_URL, {
        workerData: {
          workerId: wid,
          mode: 'normal',
          slot: wid,
          moverKind,
          episodesPerIter: 1,
          evalOnly: true,
        },
      });
      let pendingIndices: number[] = [];

      const assignNext = () => {
        if (failed || cursor >= tasks.length) {
          worker.terminate().catch(() => {});
          activeWorkers--;
          if (activeWorkers === 0) resolveAll();
          return;
        }
        const start = cursor;
        const end = Math.min(tasks.length, start + batchSize);
        cursor = end;
        pendingIndices = [];
        const batch: ChoiceEvalTask[] = [];
        for (let i = start; i < end; i++) {
          pendingIndices.push(i);
          batch.push(tasks[i]);
        }
        worker.postMessage({ type: 'eval', moverKind, weights: choiceWeights, tasks: batch });
      };

      worker.on('message', (msg: { type: string; results?: ChoiceEvalResult[] }) => {
        if (msg.type !== 'eval' || !msg.results) return;
        for (let i = 0; i < pendingIndices.length; i++) {
          results[pendingIndices[i]] = msg.results[i];
        }
        assignNext();
      });
      worker.on('error', (err: Error) => {
        if (failed) return;
        failed = true;
        rejectAll(err);
      });

      assignNext();
    }
  });

  return results;
}

interface MatrixEntry {
  label: string;
  mover: MoverKind;
  chooser: 'rule' | 'ai';
  summary: ChoiceEvalSummary;
  results: ChoiceEvalResult[];
}

function formatMatrixMarkdown(entries: MatrixEntry[], checkpointPath: string): string {
  const [rr, ra, sr, sa] = entries;
  const lines: string[] = [
    '# 第二步（自主选技 AI）× 第一步（自主走位 AI）996 局 4 路全量对比报告',
    '',
    `选技检查点：\`${checkpointPath}\``,
    '',
    '## 总览对照（adaptive 节奏，840 局裸装前六关 + 36 局终关七劫 + 120 局偏科高锻造专项）',
    '',
    '| 指标 | 规则+规则 | 规则+AI选技 | Step1+规则 | Step1+AI选技 |',
    '| --- | --- | --- | --- | --- |',
    `| 前六关通关率 (840局) | ${pct(rr.summary.campaign.clearRate)} (${rr.summary.campaign.clearedAll}/840) | ${pct(ra.summary.campaign.clearRate)} (${ra.summary.campaign.clearedAll}/840) | ${pct(sr.summary.campaign.clearRate)} (${sr.summary.campaign.clearedAll}/840) | ${pct(sa.summary.campaign.clearRate)} (${sa.summary.campaign.clearedAll}/840) |`,
    `| 前六关平均通关数 | ${rr.summary.campaign.avgStagesCleared.toFixed(2)} | ${ra.summary.campaign.avgStagesCleared.toFixed(2)} | ${sr.summary.campaign.avgStagesCleared.toFixed(2)} | ${sa.summary.campaign.avgStagesCleared.toFixed(2)} |`,
    `| 前六关平均觉醒 / 重摇 | ${rr.summary.campaign.avgEvolutions.toFixed(2)} / ${rr.summary.campaign.avgRerollsUsed.toFixed(2)} | ${ra.summary.campaign.avgEvolutions.toFixed(2)} / ${ra.summary.campaign.avgRerollsUsed.toFixed(2)} | ${sr.summary.campaign.avgEvolutions.toFixed(2)} / ${sr.summary.campaign.avgRerollsUsed.toFixed(2)} | ${sa.summary.campaign.avgEvolutions.toFixed(2)} / ${sa.summary.campaign.avgRerollsUsed.toFixed(2)} |`,
    `| 前六关平均拾铁 | ${rr.summary.campaign.avgIron.toFixed(1)} | ${ra.summary.campaign.avgIron.toFixed(1)} | ${sr.summary.campaign.avgIron.toFixed(1)} | ${sa.summary.campaign.avgIron.toFixed(1)} |`,
    `| 终关七劫胜率 (36局) | ${pct(rr.summary.trial.winRate)} (${rr.summary.trial.wins}/36) | ${pct(ra.summary.trial.winRate)} (${ra.summary.trial.wins}/36) | ${pct(sr.summary.trial.winRate)} (${sr.summary.trial.wins}/36) | ${pct(sa.summary.trial.winRate)} (${sa.summary.trial.wins}/36) |`,
    `| 终关击杀 / 耗时 | ${rr.summary.trial.avgKings.toFixed(2)} / ${rr.summary.trial.avgSeconds.toFixed(0)}s | ${ra.summary.trial.avgKings.toFixed(2)} / ${ra.summary.trial.avgSeconds.toFixed(0)}s | ${sr.summary.trial.avgKings.toFixed(2)} / ${sr.summary.trial.avgSeconds.toFixed(0)}s | ${sa.summary.trial.avgKings.toFixed(2)} / ${sa.summary.trial.avgSeconds.toFixed(0)}s |`,
    `| 偏科高锻造胜率 (120局) | ${pct(rr.summary.forged.winRate)} (${rr.summary.forged.wins}/120) | ${pct(ra.summary.forged.winRate)} (${ra.summary.forged.wins}/120) | ${pct(sr.summary.forged.winRate)} (${sr.summary.forged.wins}/120) | ${pct(sa.summary.forged.winRate)} (${sa.summary.forged.wins}/120) |`,
    `| 裸装综合分 / 总综合分 | ${rr.summary.bareComposite.toFixed(2)} / ${rr.summary.compositeScore.toFixed(2)} | ${ra.summary.bareComposite.toFixed(2)} / ${ra.summary.compositeScore.toFixed(2)} | ${sr.summary.bareComposite.toFixed(2)} / ${sr.summary.compositeScore.toFixed(2)} | ${sa.summary.bareComposite.toFixed(2)} / ${sa.summary.compositeScore.toFixed(2)} |`,
    '',
    '## 偏科高锻造专项（120 局，非初始法宝 +7~+10）',
    '',
    '| 指标 | 规则+规则 | 规则+AI选技 | Step1+规则 | Step1+AI选技 |',
    '| --- | --- | --- | --- | --- |',
    `| 胜率 | ${pct(rr.summary.forged.winRate)} (${rr.summary.forged.wins}/${rr.summary.forged.total}) | ${pct(ra.summary.forged.winRate)} (${ra.summary.forged.wins}/${ra.summary.forged.total}) | ${pct(sr.summary.forged.winRate)} (${sr.summary.forged.wins}/${sr.summary.forged.total}) | ${pct(sa.summary.forged.winRate)} (${sa.summary.forged.wins}/${sa.summary.forged.total}) |`,
    `| 锻造核心选出率 | ${pct(rr.summary.forged.pickRate)} | ${pct(ra.summary.forged.pickRate)} | ${pct(sr.summary.forged.pickRate)} | ${pct(sa.summary.forged.pickRate)} |`,
    `| 锻造核心觉醒率 | ${pct(rr.summary.forged.evolveRate)} | ${pct(ra.summary.forged.evolveRate)} | ${pct(sr.summary.forged.evolveRate)} | ${pct(sa.summary.forged.evolveRate)} |`,
    `| 锻造核心平均终级 | ${rr.summary.forged.avgLevel.toFixed(2)} | ${ra.summary.forged.avgLevel.toFixed(2)} | ${sr.summary.forged.avgLevel.toFixed(2)} | ${sa.summary.forged.avgLevel.toFixed(2)} |`,
    '',
    '## 前六关按全部 7 灵根细分（各 120 局）',
    '',
    '| 灵根 | 规则+规则 | 规则+AI选技 | Step1+规则 | Step1+AI选技 |',
    '| --- | --- | --- | --- | --- |',
  ];

  for (const { id } of SPIRIT_ROOTS) {
    const c = (e: MatrixEntry) => {
      const b = e.summary.campaign.byRoot[id];
      return `${pct(b.rate)} (${b.clearedAll}/${b.total}, ${b.avgStages.toFixed(2)})`;
    };
    lines.push(`| ${ROOT_LABELS[id] ?? id} | ${c(rr)} | ${c(ra)} | ${c(sr)} | ${c(sa)} |`);
  }

  lines.push('', '## 终关按炼器阶数细分', '');
  lines.push('| 炼器 | 规则+规则 | 规则+AI选技 | Step1+规则 | Step1+AI选技 |');
  lines.push('| --- | --- | --- | --- | --- |');
  for (const fl of [5, 10]) {
    const rowCells = entries.map((e) => {
      const sub = e.results.filter(
        (r): r is Extract<ChoiceEvalResult, { kind: 'trial' }> =>
          r.kind === 'trial' && r.forgeLevel === fl,
      );
      const w = sub.filter((t) => t.state === 'won').length;
      const k = sub.reduce((a, t) => a + t.kings, 0) / Math.max(1, sub.length);
      return `${pct(w / Math.max(1, sub.length))} (${w}/${sub.length}, ${k.toFixed(2)}k)`;
    });
    lines.push(`| +${fl} 阶 | ${rowCells.join(' | ')} |`);
  }

  lines.push('', '## 纯自学习 AI 偏好的高频法宝与功法（全 996 局出场占比）', '');
  for (const e of [ra, sa]) {
    const wStr = e.summary.topWeapons.map((x) => `${x.id}(${x.pct.toFixed(0)}%)`).join(', ');
    const pStr = e.summary.topPassives.map((x) => `${x.id}(${x.pct.toFixed(0)}%)`).join(', ');
    lines.push(`- **${e.label}**：法宝 [${wStr}] | 功法 [${pStr}]`);
  }
  lines.push('');

  return lines.join('\n');
}

async function main() {
  const args = process.argv.slice(2);
  let checkpointPath = join(DEFAULT_OUT_DIR, 'best.json');
  let cadence: Cadence = 'adaptive';
  let jobs = Math.min(64, availableParallelism());

  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '--checkpoint') checkpointPath = resolve(args[++i]);
    else if (a === '--cadence') cadence = args[++i] as Cadence;
    else if (a === '--jobs') jobs = Math.max(1, Number(args[++i]));
  }

  mkdirSync(DEFAULT_OUT_DIR, { recursive: true });
  const ck = loadChoiceCheckpoint(checkpointPath);
  const tasks = fullChoiceEvalTasks(cadence);
  console.log(`Loaded Step 2 checkpoint ${checkpointPath} meta=${JSON.stringify(ck.meta)}`);

  const specs: {
    label: string;
    mover: MoverKind;
    weights: Float32Array | null;
    chooser: 'rule' | 'ai';
  }[] = [
    { label: '规则+规则', mover: 'rule', weights: null, chooser: 'rule' },
    { label: '规则+AI选技', mover: 'rule', weights: ck.weights, chooser: 'ai' },
    { label: 'Step1+规则', mover: 'step1', weights: null, chooser: 'rule' },
    { label: 'Step1+AI选技', mover: 'step1', weights: ck.weights, chooser: 'ai' },
  ];

  const entries: MatrixEntry[] = [];
  for (const sp of specs) {
    const t0 = Date.now();
    console.log(`Running [${sp.label}] on ${tasks.length} tasks across ${jobs} workers...`);
    const results = await runChoiceEvalParallel(tasks, sp.mover, sp.weights, jobs);
    const summary = summarizeChoiceEval(results);
    console.log(
      `  Done in ${((Date.now() - t0) / 1000).toFixed(1)}s: composite=${summary.compositeScore.toFixed(2)}, camp=${pct(summary.campaign.clearRate)}(avg${summary.campaign.avgStagesCleared.toFixed(2)}), trial=${pct(summary.trial.winRate)}(${summary.trial.avgKings.toFixed(2)}k)`,
    );
    entries.push({ label: sp.label, mover: sp.mover, chooser: sp.chooser, summary, results });
  }

  const md = formatMatrixMarkdown(entries, checkpointPath);
  console.log('\n' + md);
  writeFileSync(join(DEFAULT_OUT_DIR, 'eval-report.md'), md);
  writeFileSync(
    join(DEFAULT_OUT_DIR, 'eval-report.json'),
    JSON.stringify(
      {
        checkpoint: checkpointPath,
        meta: ck.meta,
        entries: entries.map((e) => ({
          label: e.label,
          mover: e.mover,
          chooser: e.chooser,
          summary: e.summary,
        })),
      },
      null,
      2,
    ),
  );
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    console.error(err);
    process.exitCode = 1;
  });
}
