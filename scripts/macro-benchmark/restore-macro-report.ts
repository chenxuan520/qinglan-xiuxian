import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { STRONG_AI_WEIGHTS } from '../../src/battle/strong-ai-weights.ts';
import { MACRO_AI_WEIGHTS } from '../../src/macro/macro-ai-weights.ts';
import { validMacroReport } from '../../src/services/macro-report.ts';
import { newestArtifacts } from '../build/ci-artifacts.ts';

export const MACRO_PUBLIC_FILES = ['summary.json', 'summary.md'];

export function eligibleMacroRun(
  run: {
    path: string;
    head_branch: string;
    head_repository?: { full_name: string };
    event: string;
    status: string;
    conclusion?: string | null;
  },
  repository: string,
) {
  return (
    run.path === '.github/workflows/macro-benchmark.yml' &&
    run.head_branch === 'master' &&
    run.head_repository?.full_name === repository &&
    run.status === 'completed' &&
    run.conclusion !== 'cancelled' &&
    ['schedule', 'workflow_dispatch'].includes(run.event)
  );
}

export function checkDailyMacroReport(
  directory: string,
  commit?: string,
  runId?: number,
  requireCurrentWeights = false,
) {
  const report = JSON.parse(readFileSync(join(directory, 'summary.json'), 'utf8'));
  assert.ok(validMacroReport(report), '宏观测评摘要损坏');
  assert.equal(report.dirty, false, '正式日报不能来自未提交版本');
  if (requireCurrentWeights && report.state === 'complete') {
    assert.equal(report.weights.battleSha256, STRONG_AI_WEIGHTS.sha256, '战斗权重校验不符');
    assert.equal(report.weights.macroSha256, MACRO_AI_WEIGHTS.sha256, '宏观权重校验不符');
  }
  if (commit) assert.equal(report.commit, commit, '日报提交与 Actions 不符');
  if (runId) assert.equal(report.runId, runId, '日报运行编号与 Actions 不符');
  for (const file of MACRO_PUBLIC_FILES) {
    assert.ok(readFileSync(join(directory, file)).length > 0, `日报缺少 ${file}`);
  }
  return report;
}

export function restoreMacroReport(repository: string, out = 'dist/macro-report') {
  const api = (path: string, paginate = false) =>
    JSON.parse(
      execFileSync('gh', ['api', path, ...(paginate ? ['--paginate', '--slurp'] : [])], {
        encoding: 'utf8',
        maxBuffer: 8 * 1024 * 1024,
        stdio: ['ignore', 'pipe', 'pipe'],
      }),
    );
  const artifacts = newestArtifacts<any>(
    api(`repos/${repository}/actions/artifacts?name=macro-daily-report&per_page=100`, true).flatMap(
      (p: any) => p.artifacts,
    ),
  );
  for (const artifact of artifacts) {
    if (artifact.workflow_run?.head_branch !== 'master') continue;
    const run = api(`repos/${repository}/actions/runs/${artifact.workflow_run.id}`);
    if (!eligibleMacroRun(run, repository)) continue;
    const temp = mkdtempSync(join(tmpdir(), 'qinglan-macro-report-'));
    try {
      execFileSync(
        'gh',
        [
          'run',
          'download',
          String(run.id),
          '--repo',
          repository,
          '--name',
          'macro-daily-report',
          '--dir',
          temp,
        ],
        { stdio: ['ignore', 'pipe', 'pipe'] },
      );
      checkDailyMacroReport(temp, run.head_sha, run.id);
      mkdirSync(out, { recursive: true });
      for (const file of MACRO_PUBLIC_FILES) cpSync(join(temp, file), join(out, file));
      console.log(`保留最新超级 AI 测评：Actions ${run.id}，源提交 ${run.head_sha}`);
      return;
    } finally {
      rmSync(temp, { recursive: true, force: true });
    }
  }
  console.log('尚无已完成的正式超级 AI 测评，首轮完成后显示。');
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const repository = process.env.GITHUB_REPOSITORY;
  assert.ok(repository && /^[\w.-]+\/[\w.-]+$/.test(repository), '缺少合法 GITHUB_REPOSITORY');
  if (process.argv[2] === '--check') {
    checkDailyMacroReport(
      process.argv[3],
      process.env.REPORT_COMMIT,
      Number(process.env.REPORT_RUN) || undefined,
      true,
    );
  } else {
    restoreMacroReport(repository);
  }
}
