import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Worker } from 'node:worker_threads';
import { SPIRIT_ROOTS } from '../../src/core/data.ts';
import {
  fullEvalTasks,
  summarizeEval,
  type EvalResult,
  type EvalSummary,
  type EvalTask,
} from './eval-runner.ts';
import { loadCheckpoint } from './model.ts';
import type { Cadence } from './scenarios.ts';

const REPO_ROOT = resolve(fileURLToPath(new URL('../..', import.meta.url)));
const DEFAULT_OUT_DIR = join(REPO_ROOT, 'artifacts/ai-train');
const WORKER_URL = new URL('./worker.ts', import.meta.url);

export async function runEvalParallel(
  tasks: EvalTask[],
  weights: Float32Array | null,
  numWorkers = Math.min(64, availableParallelism()),
): Promise<EvalResult[]> {
  const results = new Array<EvalResult>(tasks.length);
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
          cadence: 'adaptive',
          maxHorizon: 1,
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
        const batch: EvalTask[] = [];
        for (let i = start; i < end; i++) {
          pendingIndices.push(i);
          batch.push(tasks[i]);
        }
        worker.postMessage({ type: 'eval', weights, tasks: batch });
      };

      worker.on('message', (msg: { type: string; results?: EvalResult[] }) => {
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

export function formatComparisonMarkdown(
  entries: {
    cadence: Cadence;
    baseline: EvalSummary;
    baselineResults: EvalResult[];
    ai?: EvalSummary;
    aiResults?: EvalResult[];
  }[],
  checkpointInfo?: string,
): string {
  const lines: string[] = [
    '# AI 自主走位 vs 规则走位（autoplayInput）留出集全量对比报告',
    '',
    checkpointInfo ? `模型检查点：\`${checkpointInfo}\`` : '模型：仅规则基线',
    '',
  ];

  for (const { cadence, baseline, baselineResults, ai, aiResults } of entries) {
    lines.push(
      `## 决策节奏：${cadence === 'adaptive' ? '真实游戏自适应 (60ms/120ms)' : '固定 4 帧 (133ms)'}`,
      '',
    );
    lines.push('### 四大模式总览', '');
    if (ai) {
      lines.push('| 赛道 | 指标 | 规则 AI (`autoplayInput`) | 纯自学习 AI | 差值 |');
      lines.push('| --- | --- | --- | --- | --- |');
      lines.push(
        `| 前六关 (840局) | 通关率 | ${pct(baseline.campaign.clearRate)} (${baseline.campaign.clearedAll}/840) | ${pct(ai.campaign.clearRate)} (${ai.campaign.clearedAll}/840) | ${((ai.campaign.clearRate - baseline.campaign.clearRate) * 100).toFixed(1)} pp |`,
      );
      lines.push(
        `| 前六关 (840局) | 平均通关数 | ${baseline.campaign.avgStagesCleared.toFixed(2)} | ${ai.campaign.avgStagesCleared.toFixed(2)} | ${ai.campaign.avgStagesCleared - baseline.campaign.avgStagesCleared >= 0 ? '+' : ''}${(ai.campaign.avgStagesCleared - baseline.campaign.avgStagesCleared).toFixed(2)} |`,
      );
      lines.push(
        `| 前六关 (840局) | 平均拾铁 (块) | ${baseline.campaign.avgIron.toFixed(1)} | ${ai.campaign.avgIron.toFixed(1)} | ${ai.campaign.avgIron - baseline.campaign.avgIron >= 0 ? '+' : ''}${(ai.campaign.avgIron - baseline.campaign.avgIron).toFixed(1)} |`,
      );
      lines.push(
        `| 终关七劫 (36局) | 胜率 | ${pct(baseline.trial.winRate)} (${baseline.trial.wins}/36) | ${pct(ai.trial.winRate)} (${ai.trial.wins}/36) | ${((ai.trial.winRate - baseline.trial.winRate) * 100).toFixed(1)} pp |`,
      );
      lines.push(
        `| 终关七劫 (36局) | 平均击杀妖王 / 耗时 | ${baseline.trial.avgKings.toFixed(2)} / ${baseline.trial.avgSeconds.toFixed(0)}s | ${ai.trial.avgKings.toFixed(2)} / ${ai.trial.avgSeconds.toFixed(0)}s | ${ai.trial.avgKings - baseline.trial.avgKings >= 0 ? '+' : ''}${(ai.trial.avgKings - baseline.trial.avgKings).toFixed(2)} |`,
      );
      lines.push(
        `| 劫海试剑 (48局) | 平均轮次 / 最高轮次 | ${baseline.endless.avgRound.toFixed(2)} / ${baseline.endless.maxRound} | ${ai.endless.avgRound.toFixed(2)} / ${ai.endless.maxRound} | ${ai.endless.avgRound - baseline.endless.avgRound >= 0 ? '+' : ''}${(ai.endless.avgRound - baseline.endless.avgRound).toFixed(2)} |`,
      );
      lines.push(
        `| 劫海试剑 (48局) | 平均击杀妖王 / 存活 | ${baseline.endless.avgBosses.toFixed(2)} / ${baseline.endless.avgSeconds.toFixed(0)}s | ${ai.endless.avgBosses.toFixed(2)} / ${ai.endless.avgSeconds.toFixed(0)}s | ${ai.endless.avgBosses - baseline.endless.avgBosses >= 0 ? '+' : ''}${(ai.endless.avgBosses - baseline.endless.avgBosses).toFixed(2)} |`,
      );
      lines.push(
        `| 独立天劫 R1-5 (45局) | 总胜率 (含1次复活) | ${pct(baseline.tribulation.winRate)} (${baseline.tribulation.wins}/45) | ${pct(ai.tribulation.winRate)} (${ai.tribulation.wins}/45) | ${((ai.tribulation.winRate - baseline.tribulation.winRate) * 100).toFixed(1)} pp |`,
      );
      lines.push(
        `| 独立天劫 R1-5 (45局) | 无复活完胜率 | ${pct(baseline.tribulation.cleanWinRate)} (${baseline.tribulation.cleanWins}/45) | ${pct(ai.tribulation.cleanWinRate)} (${ai.tribulation.cleanWins}/45) | ${((ai.tribulation.cleanWinRate - baseline.tribulation.cleanWinRate) * 100).toFixed(1)} pp |`,
      );
      lines.push(
        `| 独立天劫 R1-5 (45局) | 平均受击次数 | ${baseline.tribulation.avgHits.toFixed(2)} | ${ai.tribulation.avgHits.toFixed(2)} | ${ai.tribulation.avgHits - baseline.tribulation.avgHits >= 0 ? '+' : ''}${(ai.tribulation.avgHits - baseline.tribulation.avgHits).toFixed(2)} |`,
      );
      if (baseline.highTrib.total > 0 && ai.highTrib.total > 0) {
        lines.push(
          `| 独立天劫高轮 6-12 劫 (${baseline.highTrib.total}局) | 总胜 / 零复活 / 受击 | ${pct(baseline.highTrib.winRate)} / ${pct(baseline.highTrib.cleanWinRate)} / ${baseline.highTrib.avgHits.toFixed(2)} | ${pct(ai.highTrib.winRate)} / ${pct(ai.highTrib.cleanWinRate)} / ${ai.highTrib.avgHits.toFixed(2)} | ${((ai.highTrib.cleanWinRate - baseline.highTrib.cleanWinRate) * 100).toFixed(1)} pp |`,
        );
      }
      lines.push(
        `| 综合评分 | Composite | ${baseline.compositeScore.toFixed(2)} | ${ai.compositeScore.toFixed(2)} | ${ai.compositeScore - baseline.compositeScore >= 0 ? '+' : ''}${(ai.compositeScore - baseline.compositeScore).toFixed(2)} |`,
      );
    } else {
      lines.push('| 赛道 | 指标 | 规则 AI (`autoplayInput`) |');
      lines.push('| --- | --- | --- |');
      lines.push(
        `| 前六关 (840局) | 通关率 / 平均关数 | ${pct(baseline.campaign.clearRate)} (${baseline.campaign.clearedAll}/840) / ${baseline.campaign.avgStagesCleared.toFixed(2)} |`,
      );
      lines.push(`| 前六关 (840局) | 平均拾铁 (块) | ${baseline.campaign.avgIron.toFixed(1)} |`);
      lines.push(
        `| 终关七劫 (36局) | 胜率 / 击杀妖王 / 耗时 | ${pct(baseline.trial.winRate)} (${baseline.trial.wins}/36) / ${baseline.trial.avgKings.toFixed(2)} / ${baseline.trial.avgSeconds.toFixed(0)}s |`,
      );
      lines.push(
        `| 劫海试剑 (48局) | 平均轮 / 最高轮 / 击杀 / 存活 | ${baseline.endless.avgRound.toFixed(2)} / ${baseline.endless.maxRound} / ${baseline.endless.avgBosses.toFixed(2)} / ${baseline.endless.avgSeconds.toFixed(0)}s |`,
      );
      lines.push(
        `| 独立天劫 R1-5 (45局) | 胜率 / 零复活 / 平均受击 | ${pct(baseline.tribulation.winRate)} / ${pct(baseline.tribulation.cleanWinRate)} / ${baseline.tribulation.avgHits.toFixed(2)} |`,
      );
      if (baseline.highTrib.total > 0) {
        lines.push(
          `| 独立天劫高轮 6-12 劫 (${baseline.highTrib.total}局) | 胜率 / 零复活 / 平均受击 | ${pct(baseline.highTrib.winRate)} / ${pct(baseline.highTrib.cleanWinRate)} / ${baseline.highTrib.avgHits.toFixed(2)} |`,
        );
      }
    }

    lines.push('', '### 前六关按灵根细分 (各 120 局)', '');
    if (ai) {
      lines.push('| 灵根 | 规则 AI 通关率 (平均关) | 纯自学习 AI 通关率 (平均关) | 差值 |');
      lines.push('| --- | --- | --- | --- |');
      for (const { id } of SPIRIT_ROOTS) {
        const b = baseline.campaign.byRoot[id];
        const a = ai.campaign.byRoot[id];
        if (!b || !a) continue;
        lines.push(
          `| ${ROOT_LABELS[id] ?? id} | ${pct(b.rate)} (${b.clearedAll}/${b.total}, ${b.avgStages.toFixed(2)}) | ${pct(a.rate)} (${a.clearedAll}/${a.total}, ${a.avgStages.toFixed(2)}) | ${((a.rate - b.rate) * 100).toFixed(1)} pp |`,
        );
      }
    } else {
      lines.push('| 灵根 | 规则 AI 通关率 (平均关) |');
      lines.push('| --- | --- |');
      for (const { id } of SPIRIT_ROOTS) {
        const b = baseline.campaign.byRoot[id];
        if (!b) continue;
        lines.push(
          `| ${ROOT_LABELS[id] ?? id} | ${pct(b.rate)} (${b.clearedAll}/${b.total}, ${b.avgStages.toFixed(2)}) |`,
        );
      }
    }

    // Break down Final Trial forge=5 vs forge=10 if present
    const bTrials = baselineResults.filter(
      (r): r is Extract<EvalResult, { kind: 'trial' }> => r.kind === 'trial',
    );
    const aTrials = aiResults?.filter(
      (r): r is Extract<EvalResult, { kind: 'trial' }> => r.kind === 'trial',
    );
    if (bTrials.length) {
      lines.push('', '### 终关按炼器阶数细分', '');
      lines.push(
        ai
          ? '| 炼器 | 规则 AI 胜率 (击杀) | 纯自学习 AI 胜率 (击杀) |'
          : '| 炼器 | 规则 AI 胜率 (击杀) |',
      );
      lines.push(ai ? '| --- | --- | --- |' : '| --- | --- |');
      for (const fl of [5, 10]) {
        const bt = bTrials.filter((t) => t.forgeLevel === fl);
        const bw = bt.filter((t) => t.state === 'won').length;
        const bk = bt.reduce((s, t) => s + t.kings, 0) / Math.max(1, bt.length);
        if (ai && aTrials) {
          const at = aTrials.filter((t) => t.forgeLevel === fl);
          const aw = at.filter((t) => t.state === 'won').length;
          const ak = at.reduce((s, t) => s + t.kings, 0) / Math.max(1, at.length);
          lines.push(
            `| +${fl} 阶 (${bt.length}局) | ${pct(bw / bt.length)} (${bk.toFixed(2)}) | ${pct(aw / at.length)} (${ak.toFixed(2)}) |`,
          );
        } else {
          lines.push(`| +${fl} 阶 (${bt.length}局) | ${pct(bw / bt.length)} (${bk.toFixed(2)}) |`);
        }
      }
    }

    // Per-round Tribulation breakdown (Rounds 1..12)
    const bTribs = baselineResults.filter(
      (r): r is Extract<EvalResult, { kind: 'tribulation' }> => r.kind === 'tribulation',
    );
    const aTribs = aiResults?.filter(
      (r): r is Extract<EvalResult, { kind: 'tribulation' }> => r.kind === 'tribulation',
    );
    if (bTribs.length) {
      lines.push('', '### 独立天劫逐轮细分 (第 1–12 劫)', '');
      lines.push(
        ai
          ? '| 轮次 | 规则 AI (胜 / 零复活 / 受击) | 纯自学习 AI (胜 / 零复活 / 受击) |'
          : '| 轮次 | 规则 AI (胜 / 零复活 / 受击) |',
      );
      lines.push(ai ? '| --- | --- | --- |' : '| --- | --- |');
      for (let round = 1; round <= 12; round++) {
        const br = bTribs.filter((t) => t.round === round);
        if (!br.length) continue;
        const bw = pct(br.filter((t) => t.state === 'won').length / br.length);
        const bc = pct(br.filter((t) => t.cleanWin).length / br.length);
        const bh = (br.reduce((s, t) => s + t.hits, 0) / br.length).toFixed(2);
        if (ai && aTribs) {
          const ar = aTribs.filter((t) => t.round === round);
          if (!ar.length) continue;
          const aw = pct(ar.filter((t) => t.state === 'won').length / ar.length);
          const ac = pct(ar.filter((t) => t.cleanWin).length / ar.length);
          const ah = (ar.reduce((s, t) => s + t.hits, 0) / ar.length).toFixed(2);
          lines.push(
            `| 第 ${round} 劫 (${br.length}局) | ${bw} / ${bc} / ${bh} | ${aw} / ${ac} / ${ah} |`,
          );
        } else {
          lines.push(`| 第 ${round} 劫 (${br.length}局) | ${bw} / ${bc} / ${bh} |`);
        }
      }
    }
    lines.push('');
  }

  return lines.join('\n');
}

async function main() {
  const args = process.argv.slice(2);
  let checkpointPath: string | null = null;
  let baselineOnly = false;
  let useCachedBaseline = false;
  let cadenceArg: 'adaptive' | 'fixed4' | 'both' = 'both';
  let jobs = Math.min(64, availableParallelism());

  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '--checkpoint') checkpointPath = resolve(args[++i]);
    else if (a === '--baseline-only') baselineOnly = true;
    else if (a === '--cached-baseline') useCachedBaseline = true;
    else if (a === '--cadence') cadenceArg = args[++i] as 'adaptive' | 'fixed4' | 'both';
    else if (a === '--jobs') jobs = Math.max(1, Number(args[++i]));
  }

  mkdirSync(DEFAULT_OUT_DIR, { recursive: true });
  const cadences: Cadence[] = cadenceArg === 'both' ? ['adaptive', 'fixed4'] : [cadenceArg];

  const baselineFile = join(DEFAULT_OUT_DIR, 'baseline.json');
  const baselineByCadence: Record<string, { summary: EvalSummary; results: EvalResult[] }> =
    useCachedBaseline && existsSync(baselineFile)
      ? JSON.parse(readFileSync(baselineFile, 'utf8'))
      : {};

  let loaded: { weights: Float32Array; meta: unknown } | null = null;
  if (!baselineOnly && checkpointPath) {
    loaded = loadCheckpoint(checkpointPath);
    console.log(`Loaded checkpoint ${checkpointPath} meta=${JSON.stringify(loaded.meta)}`);
  }

  const entries: {
    cadence: Cadence;
    baseline: EvalSummary;
    baselineResults: EvalResult[];
    ai?: EvalSummary;
    aiResults?: EvalResult[];
  }[] = [];

  for (const cadence of cadences) {
    const tasks = fullEvalTasks(cadence);
    if (!baselineByCadence[cadence]) {
      const t0 = Date.now();
      console.log(
        `[${cadence}] Running baseline (autoplayInput) on ${tasks.length} held-out tasks across ${jobs} workers...`,
      );
      const results = await runEvalParallel(tasks, null, jobs);
      const summary = summarizeEval(results);
      baselineByCadence[cadence] = { summary, results };
      console.log(
        `[${cadence}] Baseline done in ${((Date.now() - t0) / 1000).toFixed(1)}s: composite=${summary.compositeScore.toFixed(2)}, camp=${pct(summary.campaign.clearRate)}, trial=${pct(summary.trial.winRate)}, endless=${summary.endless.avgRound.toFixed(2)}r/${summary.endless.avgBosses.toFixed(1)}b, trib=${pct(summary.tribulation.winRate)} (clean ${pct(summary.tribulation.cleanWinRate)}, hits ${summary.tribulation.avgHits.toFixed(2)})`,
      );
    } else {
      const existing = baselineByCadence[cadence].results;
      const expectedHigh = tasks.filter(
        (t): t is Extract<EvalTask, { kind: 'tribulation' }> =>
          t.kind === 'tribulation' && t.round >= 6,
      );
      const existingHighKeys = new Set(
        existing
          .filter(
            (r): r is Extract<EvalResult, { kind: 'tribulation' }> =>
              r.kind === 'tribulation' && r.round >= 6,
          )
          .map((r) => `${r.round}:${r.seed}`),
      );
      const missingHigh = expectedHigh.filter((t) => !existingHighKeys.has(`${t.round}:${t.seed}`));
      if (missingHigh.length > 0) {
        console.log(
          `[${cadence}] Incrementally evaluating ${missingHigh.length} high-round tribulation baseline tasks...`,
        );
        const added = await runEvalParallel(missingHigh, null, jobs);
        baselineByCadence[cadence].results = [...existing, ...added];
      } else {
        console.log(`[${cadence}] Loaded cached baseline from ${baselineFile}`);
      }
      baselineByCadence[cadence].summary = summarizeEval(baselineByCadence[cadence].results);
    }

    const baseEntry = baselineByCadence[cadence];
    if (loaded) {
      const t1 = Date.now();
      console.log(
        `[${cadence}] Running Learned AI on ${tasks.length} held-out tasks across ${jobs} workers...`,
      );
      const aiResults = await runEvalParallel(tasks, loaded.weights, jobs);
      const aiSummary = summarizeEval(aiResults);
      console.log(
        `[${cadence}] Learned AI done in ${((Date.now() - t1) / 1000).toFixed(1)}s: composite=${aiSummary.compositeScore.toFixed(2)}, camp=${pct(aiSummary.campaign.clearRate)}, trial=${pct(aiSummary.trial.winRate)}, endless=${aiSummary.endless.avgRound.toFixed(2)}r/${aiSummary.endless.avgBosses.toFixed(1)}b, trib=${pct(aiSummary.tribulation.winRate)} (clean ${pct(aiSummary.tribulation.cleanWinRate)}, hits ${aiSummary.tribulation.avgHits.toFixed(2)})`,
      );
      entries.push({
        cadence,
        baseline: baseEntry.summary,
        baselineResults: baseEntry.results,
        ai: aiSummary,
        aiResults,
      });
    } else {
      entries.push({
        cadence,
        baseline: baseEntry.summary,
        baselineResults: baseEntry.results,
      });
    }
  }

  writeFileSync(baselineFile, JSON.stringify(baselineByCadence));
  const md = formatComparisonMarkdown(entries, checkpointPath ?? undefined);
  console.log('\n' + md);
  writeFileSync(join(DEFAULT_OUT_DIR, 'eval-report.md'), md);
  writeFileSync(
    join(DEFAULT_OUT_DIR, 'eval-report.json'),
    JSON.stringify(
      {
        checkpoint: checkpointPath,
        checkpointMeta: loaded?.meta ?? null,
        entries: entries.map((e) => ({
          cadence: e.cadence,
          baseline: e.baseline,
          ai: e.ai ?? null,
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
