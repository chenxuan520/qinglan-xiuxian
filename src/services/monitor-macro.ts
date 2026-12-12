import { CULTIVATION_PATHS, SPIRIT_ROOTS } from '../core/data.ts';
import {
  MACRO_REPORT_LIFE_MODES,
  MACRO_REPORT_PATHS,
  MACRO_REPORT_ROOTS,
  MACRO_REPORT_URL,
  macroInterval,
  validMacroReport,
  type MacroReport,
} from './macro-report.ts';
import { monitorDeadline } from './monitor-request.ts';
import {
  monitorCount as count,
  monitorEscape as esc,
  monitorTable as table,
  monitorTime as time,
} from './monitor-view.ts';

const rootName = (id: string) =>
  (
    ({ dual: '双灵根', triple: '三灵根', quad: '四灵根', five: '五灵根' }) as Record<string, string>
  )[id] ??
  SPIRIT_ROOTS.find((r) => r.id === id)?.name ??
  id;
const pathName = (id: string) => CULTIVATION_PATHS.find((p) => p.id === id)?.name ?? id;

export function macroMonitorHTML(data: MacroReport, now = Date.now()): string {
  const complete = data.state === 'complete';
  const pct = (won: number, total: number) =>
    total > 0 ? `${((100 * won) / total).toFixed(1)}%` : '—';
  const ratio = (won: number, total: number) => `${won}/${total} (${pct(won, total)})`;

  const normal = complete ? data.modes[0] : undefined;
  const extreme = complete ? data.modes[1] : undefined;

  const overviewRows = complete
    ? data.modes.map((m, idx) => {
        const label = MACRO_REPORT_LIFE_MODES[idx].name;
        const ci = macroInterval(m.trialCleared, m.samples)
          .map((x) => `${(x * 100).toFixed(1)}%`)
          .join('～');
        return [
          label,
          ratio(m.trialCleared, m.samples),
          ci,
          ratio(m.sixCleared, m.samples),
          `${m.avgBattles.toFixed(1)} / ${m.medianBattles.toFixed(1)}`,
          `${m.avgAge.toFixed(1)} 岁`,
        ];
      })
    : [];

  const rootRows =
    normal && extreme
      ? MACRO_REPORT_ROOTS.map((rootId, idx) => {
          const nr = normal.roots[idx];
          const er = extreme.roots[idx];
          return [
            rootName(rootId),
            pct(nr.sixCleared, nr.samples),
            ratio(nr.trialCleared, nr.samples),
            nr.avgBattles.toFixed(1),
            pct(er.sixCleared, er.samples),
            ratio(er.trialCleared, er.samples),
            er.avgBattles.toFixed(1),
          ];
        })
      : [];

  const pathRows =
    normal && extreme
      ? MACRO_REPORT_PATHS.map((pathId, idx) => {
          const np = normal.paths[idx];
          const ep = extreme.paths[idx];
          return [
            pathName(pathId),
            pct(np.sixCleared, np.samples),
            pct(np.trialCleared, np.samples),
            pct(ep.sixCleared, ep.samples),
            pct(ep.trialCleared, ep.samples),
          ];
        })
      : [];

  return `<p><span class="badge ${complete ? 'good' : 'error'}">${complete ? '测评执行完整' : '测评执行失败'}</span>${data.runId ? ` <a href="https://github.com/chenxuan520/qinglan-xiuxian/actions/runs/${data.runId}" target="_blank" rel="noopener noreferrer">查看Actions ↗</a>` : ''}</p>
    <p>普通模式 252 生涯 + 一命极限 252 生涯 · 已返回 ${count(data.returned)} / ${count(data.planned)} 条 · 用时 ${count(data.elapsedSeconds)} 秒</p>
    <p class="note">生成时间（北京）${esc(time(data.generatedAt))} · 源提交 ${esc(data.commit.slice(0, 12))}${data.dirty ? '（本地未提交版本）' : ''}</p>
    ${now - Date.parse(data.generatedAt) > 36 * 3600_000 ? '<p class="status warning">结果已超过36小时，请查看Actions运行状态。</p>' : ''}
    ${data.error ? `<p class="status error">${esc(data.error)}</p>` : ''}
    <p class="note">纯零广告官网「仙途托管」口径（宏观双模型 + 超强战斗权重），完整模拟炼体、炼器、宗门、丹药、坊市交易及逐战七劫破关，独立于默认 10,080 平衡矩阵。</p>
    ${complete ? table(['修行模式', '七劫破关率', '95%区间', '前六关连通率', '均局 / 中位', '均终局年岁'], overviewRows, 'nowrap-stats') : ''}
    <details><summary>分灵根与路线明细（7 灵根 × 3 路线）</summary><p class="note">每种模式均由 7 种灵根 × 3 条路线 × 12 个固定种子（手机与电脑各半）组成共 252 条独立完整生涯；95% 区间为 Wilson 区间。一命极限遵循真实规则，首场战败或超时即判定终局。</p>${
      complete
        ? `<h3>分灵根明细</h3>${table(['灵根', '普通六境', '普通七劫', '普通均局', '极限六境', '极限七劫', '极限均局'], rootRows, 'nowrap-stats')}<h3>分路线明细</h3>${table(['路线', '普通六境', '普通七劫', '极限六境', '极限七劫'], pathRows, 'nowrap-stats')}`
        : '<p>本次未完成，不展示部分数据作为完整对照。</p>'
    }</details>
    <p><a href="${MACRO_REPORT_URL}summary.json" target="_blank" rel="noopener noreferrer">测评JSON接口 ↗</a> · <a href="${MACRO_REPORT_URL}summary.md" target="_blank" rel="noopener noreferrer">文字报告 ↗</a></p>`;
}

export function mountMacroMonitor(root: HTMLElement): void {
  const section = document.createElement('section');
  section.setAttribute('aria-labelledby', 'macro-title');
  section.innerHTML =
    '<div class="section-heading"><h2 id="macro-title">超级 AI 仙途托管每日测评</h2><button id="macro-refresh">刷新超级 AI 测评</button></div><p class="note">每天北京时间12:00开始，完成后更新；纯零广告官网托管全流程，读取GitHub Pages最新已发布报告。</p><div id="macro-content" aria-live="polite">正在读取超级 AI 测评…</div>';
  const anchor =
    root.querySelector('[aria-labelledby="autoplay-title"]') ??
    root.querySelector('[aria-labelledby="ci-title"]');
  anchor?.after(section);
  const host = section.querySelector<HTMLElement>('#macro-content')!;
  const button = section.querySelector<HTMLButtonElement>('button')!;
  let active: AbortController | undefined;

  async function load(): Promise<void> {
    active?.abort();
    const controller = new AbortController(),
      deadline = monitorDeadline(controller, 20_000);
    active = controller;
    button.disabled = true;
    host.textContent = '正在读取超级 AI 测评…';
    try {
      const response = await fetch(MACRO_REPORT_URL + 'summary.json', {
        signal: controller.signal,
        credentials: 'omit',
        cache: 'no-store',
      });
      if (!response.ok) {
        throw new Error(
          response.status === 404 ? '尚未发布首份超级 AI 测评' : `HTTP ${response.status}`,
        );
      }
      const data: unknown = await response.json();
      if (!validMacroReport(data)) throw new Error('超级 AI 测评摘要格式或完整性不一致');
      if (!controller.signal.aborted) host.innerHTML = macroMonitorHTML(data);
    } catch (error) {
      if (active === controller && (!controller.signal.aborted || deadline.expired())) {
        host.innerHTML = `<p class="status warning">超级 AI 测评读取失败（${esc(deadline.expired() ? '请求超时' : error instanceof Error ? error.message : '网络错误')}），可刷新重试。其他监控仍可使用。</p>`;
      }
    } finally {
      deadline.clear();
      if (active === controller) button.disabled = false;
    }
  }

  button.addEventListener('click', () => void load());
  window.addEventListener('pagehide', () => active?.abort());
  window.addEventListener('pageshow', (e) => {
    if (e.persisted) void load();
  });
  void load();
}
