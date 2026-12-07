import { betterEndless, readEndlessBest, writeEndlessBest } from '../battle/endless.ts';
import type { Game } from '../battle/game.ts';
import { formatTime } from '../core/data.ts';
import type { SaveData } from '../core/progress.ts';
import { damageReport, damageTakenReport, fatalHitLine } from '../ui/common-ui.ts';
import type { PanelLocation } from '../ui/panel-host.ts';
import type { EndlessBoard } from './endless-board.ts';

export type EndlessBoardModule = typeof import('./endless-board-entry.ts');

export interface EndlessResultDeps {
  modal: HTMLElement;
  game(): Game | null;
  // 存档对象只原地变更，保持引用可读到最新字段。
  save: SaveData;
  panel(): string;
  setPanel(value: string): void;
  persist(): void;
  rankingEnabled(): boolean;
  boardSource: { load(): Promise<EndlessBoardModule> };
  panelFrame(title: string, subtitle: string, body: string): void;
  rememberPanel(): PanelLocation;
  restorePanel(location: PanelLocation): void;
  renderPanel(): void;
  renderLobby(): void;
}

export function createEndlessResultFlow(deps: EndlessResultDeps) {
  let resultKey = '';
  let resultSeq = 0;
  let uploadState: { seq: number; key: string; text: string } | null = null;
  let boardEpoch = 0;
  let boardReturn: { panel: string; location: PanelLocation | null } | null = null;

  function renderResult(replay = false) {
    const game = deps.game();
    if (!game?.endless) return;
    const record = {
      round: game.endlessRound,
      seconds: game.time,
      bosses: game.endlessBosses,
      at: Date.now(),
      start: game.endlessStart,
    };
    const key = `${record.round}|${Math.floor(record.seconds)}|${record.bosses}|${record.start ?? 1}`;
    if (!replay || key !== resultKey) {
      resultKey = key;
      resultSeq++;
      uploadState = null;
    }
    const seq = resultSeq;
    const best = readEndlessBest(deps.save);
    const isNew = betterEndless(record, best);
    if (isNew) {
      writeEndlessBest(deps.save, record);
      deps.persist();
    }
    const shown = isNew || !best ? record : best;
    const started = (shown.start ?? 1) > 1 ? ` · 自第 ${shown.start} 轮起` : '';
    const board = deps.rankingEnabled();
    deps.setPanel('endless-result');
    deps.modal.innerHTML = `<div class="modal-backdrop"><section class="result-panel" role="dialog" aria-modal="true" aria-label="劫海试剑结算"><div class="eyebrow">劫海试剑</div><h2>剑止于此</h2><p>到达第 ${record.round} 轮 · 坚持 ${formatTime(record.seconds)} · 击败妖王 ${record.bosses} 位${(record.start ?? 1) > 1 ? ` · 自第 ${record.start} 轮起` : ''}</p>${fatalHitLine(game)}${isNew ? '<p class="boss-reward">新纪录</p>' : ''}<p class="panel-note">本机最佳 · 第 ${shown.round} 轮 · ${formatTime(shown.seconds)} · ${shown.bosses} 位妖王${started}</p><details class="disclosure settlement-details"><summary>伤害与承伤明细</summary>${damageReport(game)}${damageTakenReport(game)}</details><div class="result-actions"><button class="primary-button" data-action="endless-retry">再试一次</button>${board ? '<button class="secondary-button" data-action="endless-board">劫海榜</button>' : ''}<button class="secondary-button" data-action="endless-exit">返回</button></div></section></div>`;
    if (board && uploadState?.seq === seq) setResultNote(key, seq, uploadState.text);
    if (board) {
      void deps.boardSource.load().then(
        (module) => {
          if (deps.panel() !== 'endless-result' || resultSeq !== seq) return;
          uploadRecord(module, record, key, seq);
        },
        () => {
          if (deps.panel() !== 'endless-result' || resultSeq !== seq) return;
          uploadState = { seq, key, text: '劫海榜暂未更新，下次结算时会再试。' };
          setResultNote(key, seq, uploadState.text);
        },
      );
    }
    deps.modal.querySelector<HTMLButtonElement>('button')?.focus({ preventScroll: true });
  }
  function setResultNote(key: string, seq: number, text: string) {
    if (deps.panel() !== 'endless-result' || resultKey !== key || resultSeq !== seq) return;
    const existing = deps.modal.querySelector<HTMLElement>('[data-endless-board-note]');
    if (!text) {
      existing?.remove();
      return;
    }
    if (existing) {
      existing.textContent = text;
      return;
    }
    const best = deps.modal.querySelector<HTMLElement>('.result-panel .panel-note');
    if (!best) return;
    const note = document.createElement('p');
    note.className = 'panel-note';
    note.dataset.endlessBoardNote = '';
    note.textContent = text;
    best.after(note);
  }
  function uploadRecord(
    module: EndlessBoardModule,
    record: { round: number; seconds: number; bosses: number; at: number; start?: number },
    key: string,
    seq: number,
  ) {
    if (uploadState?.seq === seq && uploadState.key === key) {
      setResultNote(key, seq, uploadState.text);
      return;
    }
    const plan = module.endlessUploadPlan({
      tampered: deps.save.factsTampered,
      named: module.hasEndlessName(),
      record,
      uploaded: module.readEndlessUploaded(),
    });
    if (plan === 'tampered') {
      uploadState = { seq, key, text: '此存档未通过完整性校验，劫海成绩不上榜。' };
      setResultNote(key, seq, uploadState.text);
      return;
    }
    if (plan === 'unnamed') {
      uploadState = { seq, key, text: '留名万魂幡后，劫海成绩将自动上榜。' };
      setResultNote(key, seq, uploadState.text);
      return;
    }
    if (plan === 'skip') {
      uploadState = { seq, key, text: '' };
      setResultNote(key, seq, '');
      return;
    }
    uploadState = { seq, key, text: '正在记入劫海榜…' };
    setResultNote(key, seq, uploadState.text);
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 10000);
    void module.submitEndlessRecord(record, controller.signal).then(
      (result) => {
        window.clearTimeout(timer);
        module.rememberEndlessUploaded(record);
        if (uploadState?.seq !== seq) return;
        uploadState = {
          seq,
          key,
          text:
            result.status === 'saved'
              ? result.ahead < 100
                ? `已记入劫海榜 · 第 ${result.ahead + 1} 名`
                : '已记入劫海榜 · 未入前百'
              : '',
        };
        setResultNote(key, seq, uploadState.text);
      },
      (error) => {
        window.clearTimeout(timer);
        if (uploadState?.seq !== seq) return;
        uploadState = {
          seq,
          key,
          text:
            (error as { code?: string } | null)?.code === 'unnamed'
              ? '留名万魂幡后，劫海成绩将自动上榜。'
              : '劫海榜暂未更新，下次结算时会再试。',
        };
        setResultNote(key, seq, uploadState.text);
      },
    );
  }
  function openBoard(from: string) {
    if (!deps.rankingEnabled() || (from !== 'endless' && from !== 'endless-result')) return;
    boardReturn = {
      panel: from,
      location: from === 'endless' ? deps.rememberPanel() : null,
    };
    deps.setPanel('endless-board');
    renderBoard();
  }
  function closeBoard() {
    const back = boardReturn;
    boardReturn = null;
    boardEpoch++;
    if (back?.panel === 'endless') {
      deps.setPanel('endless');
      if (back.location) deps.restorePanel(back.location);
      else deps.renderPanel();
      return;
    }
    if (back?.panel === 'endless-result') {
      renderResult(true);
      return;
    }
    deps.setPanel('');
    deps.modal.innerHTML = '';
    deps.renderLobby();
  }
  function renderBoard() {
    const epoch = ++boardEpoch;
    deps.panelFrame(
      '劫海榜',
      '劫海试剑 · 前一百名',
      '<div data-endless-board-host><p class="panel-note" role="status">正在读取榜单…</p></div>',
    );
    const host = deps.modal.querySelector<HTMLElement>('[data-endless-board-host]')!;
    const current = () =>
      host.isConnected && deps.panel() === 'endless-board' && epoch === boardEpoch;
    const fail = () => {
      if (!current()) return;
      host.innerHTML =
        '<p class="panel-note">榜单暂不可用，请重试。</p><button class="secondary-button endless-board-refresh" data-action="endless-board-refresh">刷新</button>';
    };
    host.innerHTML = '<p class="panel-note" role="status">正在读取榜单…</p>';
    void deps.boardSource.load().then((module) => {
      if (!current()) return;
      void module.readEndlessBoard().then((board) => {
        if (current()) renderBoardList(host, board);
      }, fail);
    }, fail);
  }
  function renderBoardList(host: HTMLElement, board: EndlessBoard) {
    host.replaceChildren();
    if (!board.entries.length) {
      host.innerHTML = '<p class="panel-note">尚无人记入劫海榜。</p>';
    } else {
      const list = document.createElement('ol');
      list.className = 'leaderboard-entries';
      const selfName = board.self?.name;
      board.entries.forEach((entry, index) => {
        const row = document.createElement('li');
        const self = !!selfName && entry.name === selfName;
        if (self) row.className = 'endless-board-self';
        const rank = document.createElement('span');
        rank.className = 'leaderboard-rank';
        rank.textContent = String(index + 1);
        const name = document.createElement('strong');
        name.className = 'leaderboard-name';
        name.textContent = entry.name;
        name.title = entry.name;
        const round = document.createElement('strong');
        round.className = 'leaderboard-score';
        round.textContent = `第 ${entry.round} 轮`;
        const meta = document.createElement('div');
        meta.className = 'leaderboard-meta';
        const labels = [formatTime(entry.seconds), `妖王 ${entry.bosses} 位`];
        if (entry.start > 1) labels.push(`自第 ${entry.start} 轮起`);
        if (self) labels.unshift('本机');
        for (const label of labels) {
          const span = document.createElement('span');
          span.textContent = label;
          meta.append(span);
        }
        row.append(rank, name, round, meta);
        list.append(row);
      });
      host.append(list);
    }
    const back = document.createElement('button');
    back.type = 'button';
    back.className = 'secondary-button leaderboard-return';
    back.dataset.action = 'endless-board-close';
    back.textContent = '返回';
    host.append(back);
  }

  return { renderResult, openBoard, closeBoard, renderBoard };
}
