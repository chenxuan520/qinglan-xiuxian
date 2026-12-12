import { CULTIVATION_PATHS, SPIRIT_ROOTS } from '../core/data.ts';

// 超级 AI 仙途托管每日测评的公开协议，不依赖游戏入口，避免监控模块进入游戏主包。
export const MACRO_REPORT_URL = 'https://chenxuan520.github.io/qinglan-xiuxian/macro-report/';
export const MACRO_REPORT_LIFE_MODES = [
  { id: 'normal', name: '普通模式' },
  { id: 'extreme', name: '一命极限' },
] as const;
export const MACRO_REPORT_ROOTS = SPIRIT_ROOTS.map((r) => r.id);
export const MACRO_REPORT_PATHS = CULTIVATION_PATHS.map((p) => p.id);
export const MACRO_BENCHMARK_SEEDS_PER_GROUP = 12;
export const MACRO_BENCHMARK_ROOT_SAMPLES =
  MACRO_BENCHMARK_SEEDS_PER_GROUP * MACRO_REPORT_PATHS.length;
export const MACRO_BENCHMARK_PATH_SAMPLES =
  MACRO_BENCHMARK_SEEDS_PER_GROUP * MACRO_REPORT_ROOTS.length;
export const MACRO_BENCHMARK_PER_MODE = MACRO_BENCHMARK_ROOT_SAMPLES * MACRO_REPORT_ROOTS.length;
export const MACRO_BENCHMARK_PLANNED = MACRO_BENCHMARK_PER_MODE * MACRO_REPORT_LIFE_MODES.length;

export type MacroReportLifeMode = (typeof MACRO_REPORT_LIFE_MODES)[number]['id'];

export interface MacroGroupStats {
  id: string;
  samples: number;
  sixCleared: number;
  trialCleared: number;
  avgBattles: number;
  avgAge: number;
}

export interface MacroModeSummary {
  lifeMode: MacroReportLifeMode;
  samples: number;
  sixCleared: number;
  trialCleared: number;
  avgBattles: number;
  medianBattles: number;
  avgAge: number;
  roots: MacroGroupStats[];
  paths: MacroGroupStats[];
}

export interface MacroReport {
  schemaVersion: 1;
  state: 'complete' | 'failed';
  generatedAt: string;
  commit: string;
  sourceHash: string;
  dirty: boolean;
  runId: number | null;
  elapsedSeconds: number;
  planned: typeof MACRO_BENCHMARK_PLANNED;
  returned: number;
  error: string | null;
  weights: {
    battleSha256: string;
    macroSha256: string;
  };
  modes: MacroModeSummary[];
}

export function macroInterval(won: number, count: number): [number, number] {
  if (count <= 0) return [0, 0];
  const z = 1.96,
    p = won / count,
    denominator = 1 + (z * z) / count;
  const middle = (p + (z * z) / (2 * count)) / denominator;
  const half = (z / denominator) * Math.sqrt((p * (1 - p)) / count + (z * z) / (4 * count * count));
  return [Math.max(0, middle - half), Math.min(1, middle + half)];
}

export function validMacroReport(input: unknown): input is MacroReport {
  if (!input || typeof input !== 'object') return false;
  const v = input as MacroReport;
  const isCount = (x: unknown): x is number =>
    typeof x === 'number' && Number.isSafeInteger(x) && x >= 0;
  const isFiniteNonNeg = (x: unknown): x is number =>
    typeof x === 'number' && Number.isFinite(x) && x >= 0;
  const isSha256 = (x: unknown): x is string => typeof x === 'string' && /^[a-f0-9]{64}$/.test(x);

  if (
    v.schemaVersion !== 1 ||
    !['complete', 'failed'].includes(v.state) ||
    typeof v.generatedAt !== 'string' ||
    !Number.isFinite(Date.parse(v.generatedAt)) ||
    typeof v.commit !== 'string' ||
    !/^[a-f0-9]{40}$/.test(v.commit) ||
    !isSha256(v.sourceHash) ||
    typeof v.dirty !== 'boolean' ||
    !(v.runId === null || (isCount(v.runId) && v.runId > 0)) ||
    !isFiniteNonNeg(v.elapsedSeconds) ||
    v.planned !== MACRO_BENCHMARK_PLANNED ||
    !isCount(v.returned) ||
    v.returned > v.planned ||
    !v.weights ||
    typeof v.weights !== 'object' ||
    !isSha256(v.weights.battleSha256) ||
    !isSha256(v.weights.macroSha256) ||
    !Array.isArray(v.modes)
  ) {
    return false;
  }

  if (v.state === 'failed') {
    return typeof v.error === 'string' && v.error.length > 0 && v.modes.length === 0;
  }

  if (
    v.error !== null ||
    v.returned !== MACRO_BENCHMARK_PLANNED ||
    v.modes.length !== MACRO_REPORT_LIFE_MODES.length
  ) {
    return false;
  }

  const validGroups = (
    groups: unknown,
    expectedIds: readonly string[],
    expectedSamples: number,
    modeSixCleared: number,
    modeTrialCleared: number,
  ): groups is MacroGroupStats[] => {
    if (!Array.isArray(groups) || groups.length !== expectedIds.length) return false;
    let sumSix = 0;
    let sumTrial = 0;
    for (let i = 0; i < expectedIds.length; i++) {
      const g = groups[i] as MacroGroupStats;
      if (
        !g ||
        g.id !== expectedIds[i] ||
        g.samples !== expectedSamples ||
        !isCount(g.sixCleared) ||
        !isCount(g.trialCleared) ||
        g.sixCleared > g.samples ||
        g.trialCleared > g.sixCleared ||
        !isFiniteNonNeg(g.avgBattles) ||
        !isFiniteNonNeg(g.avgAge)
      ) {
        return false;
      }
      sumSix += g.sixCleared;
      sumTrial += g.trialCleared;
    }
    return sumSix === modeSixCleared && sumTrial === modeTrialCleared;
  };

  return v.modes.every((m, i) => {
    if (
      !m ||
      m.lifeMode !== MACRO_REPORT_LIFE_MODES[i].id ||
      m.samples !== MACRO_BENCHMARK_PER_MODE ||
      !isCount(m.sixCleared) ||
      !isCount(m.trialCleared) ||
      m.sixCleared > m.samples ||
      m.trialCleared > m.sixCleared ||
      !isFiniteNonNeg(m.avgBattles) ||
      !isFiniteNonNeg(m.medianBattles) ||
      !isFiniteNonNeg(m.avgAge)
    ) {
      return false;
    }
    return (
      validGroups(
        m.roots,
        MACRO_REPORT_ROOTS,
        MACRO_BENCHMARK_ROOT_SAMPLES,
        m.sixCleared,
        m.trialCleared,
      ) &&
      validGroups(
        m.paths,
        MACRO_REPORT_PATHS,
        MACRO_BENCHMARK_PATH_SAMPLES,
        m.sixCleared,
        m.trialCleared,
      )
    );
  });
}
