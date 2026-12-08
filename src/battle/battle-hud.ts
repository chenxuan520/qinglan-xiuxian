import { isExtremeLife } from '../core/life-mode.ts';
import type { Game } from './game.ts';
import type { SaveData } from '../core/progress.ts';
import { realmInfo, lifespanInfo } from '../core/progress.ts';
import {
  DIFFICULTIES,
  FINAL_TRIAL_STAGE,
  MAX_RUN_LEVEL,
  STAGES,
  STAGE_YEARS_PER_MINUTE,
  formatTime,
  passive,
  pathInfo,
  xpNeeded,
} from '../core/data.ts';
import { activeMedicines } from '../items/medicine-data.ts';
import { formatNumber } from '../core/number-format.ts';
import { controls, runExperience, runWave } from '../ui/common-ui.ts';
import { icon, smallIcon } from '../core/icons.ts';
import { compactHud } from './compact-hud.ts';
import type { MobileDisplay } from './mobile-display.ts';
import { HudLayout } from './hud-layout.ts';
import { comboTreasure, curioCombo } from '../items/curio-combos.ts';
import { altarHudStatus } from './altar-ui.ts';

// 只承接仙尊首次回元：模拟步不能替代前台绘制确认，正常提示保持独立。
export class SovereignRecoveryNotice {
  private active: {
    game: Game;
    element: HTMLElement;
    text: string;
    remaining: number;
    lastVisibleAt: number | null;
    acknowledged: boolean;
  } | null = null;
  private frame: number | null = null;

  constructor() {
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) this.hide();
    });
    window.addEventListener('blur', () => this.hide());
  }

  reset() {
    this.hide();
    if (this.frame !== null) cancelAnimationFrame(this.frame);
    this.frame = null;
    this.active = null;
  }

  update(game: Game, element: HTMLElement) {
    if (this.active && this.active.game !== game) this.reset();
    if (!this.active && game.pendingSovereignRecoveryNotice)
      this.active = {
        game,
        element,
        text: game.pendingSovereignRecoveryNotice,
        remaining: 3000,
        lastVisibleAt: null,
        acknowledged: false,
      };
    if (!this.active) return;
    if (this.active.element !== element) {
      this.hide();
      if (this.frame !== null) cancelAnimationFrame(this.frame);
      this.frame = null;
      this.active = { ...this.active, element };
    }
    this.schedule();
  }

  private hide() {
    const active = this.active;
    if (!active) return;
    active.lastVisibleAt = null;
    active.element.hidden = true;
    active.element.textContent = '';
    this.updateVisibility(active.element);
  }

  private updateVisibility(element: HTMLElement) {
    const host = element.parentElement;
    host?.classList.toggle('visible', !element.hidden || !!host.firstElementChild?.textContent);
  }

  private schedule() {
    if (this.frame !== null || !this.active) return;
    const expected = this.active;
    this.frame = requestAnimationFrame((now) => {
      if (this.active !== expected) return;
      this.frame = null;
      const active = this.active;
      if (!active) return;
      const { game, element } = active;
      if (
        !element.isConnected ||
        document.hidden ||
        !document.hasFocus() ||
        game.state !== 'playing' ||
        document.getElementById('modal-root')?.childElementCount
      ) {
        this.hide();
        this.schedule();
        return;
      }
      element.textContent = active.text;
      element.hidden = false;
      this.updateVisibility(element);
      const host = element.parentElement;
      if (
        !host ||
        !element.getClientRects().length ||
        getComputedStyle(element).visibility !== 'visible' ||
        Number(getComputedStyle(host).opacity) <= 0
      ) {
        active.lastVisibleAt = null;
        this.schedule();
        return;
      }
      if (active.lastVisibleAt !== null) {
        active.remaining -= Math.max(0, now - active.lastVisibleAt);
        // 两次可见前台RAF之间已有绘制机会；确认只作用于此实例。
        if (!active.acknowledged) {
          game.acknowledgeSovereignRecoveryNotice();
          active.acknowledged = true;
        }
      }
      active.lastVisibleAt = now;
      if (active.remaining <= 0) this.reset();
      else this.schedule();
    });
  }
}

export class BattleHud {
  private lastLoadout = '';
  private sectSlot: HTMLElement | null = null;
  private sectProgress = -1;
  private sectActive = '';
  private sectReady = '';
  private compact = false;
  private readonly ui: HTMLDivElement;
  private readonly save: SaveData;
  private readonly mobileDisplay: MobileDisplay;
  private readonly layout: HudLayout;
  private readonly recoveryNotice = new SovereignRecoveryNotice();
  constructor(ui: HTMLDivElement, save: SaveData, mobileDisplay: MobileDisplay) {
    this.ui = ui;
    this.save = save;
    this.mobileDisplay = mobileDisplay;
    this.layout = new HudLayout(ui);
  }
  reset() {
    this.lastLoadout = '';
    this.layout.reset();
    this.recoveryNotice.reset();
  }
  render(game: Game, volumeOpen: boolean, touchHintDismissed: boolean) {
    const { ui, save, mobileDisplay } = this;
    const compact = (this.compact = compactHud());

    document.body.classList.remove('immortal-home');
    this.layout.reset();
    this.lastLoadout = '';
    document.body.classList.add('in-game');
    const header = compact
      ? `<div class="game-hud compact-hud"><div class="player-panel"><div class="player-heading"><span id="realm-name">${realmInfo(save.cultivation, save.completed.includes(FINAL_TRIAL_STAGE)).name}</span><b id="level">Lv${game.level}</b></div><div class="compact-health"><div class="health-bar" role="progressbar" aria-label="气血" aria-valuemin="0"><i id="health-fill"></i></div><span id="health-text"></span></div></div><div class="stage-timer"><small id="compact-encounter" class="compact-encounter"></small><strong id="time"></strong></div><div class="combat-actions compact-actions"><button class="round-button auto-button ${save.autoplay ? 'active' : ''}" data-action="autoplay" aria-pressed="${save.autoplay}" aria-label="自动历练 · ${save.autoplay ? '开' : '关'}" title="自动历练 · ${save.autoplay ? '开' : '关'}">${smallIcon('auto')}</button><button class="round-button" data-action="pause" aria-label="设置与暂停" title="设置与暂停">${smallIcon('gear')}</button></div></div>`
      : `<div class="game-hud"><div class="player-panel"><div class="player-heading"><span id="realm-name">${realmInfo(save.cultivation, save.completed.includes(FINAL_TRIAL_STAGE)).name}</span><b id="level" title="局内等级：收集灵气升级，选择法宝与功法">LV. 1</b></div><div class="health-label"><span>气血</span><span id="health-text">100 / 100</span></div><div class="health-bar"><i id="health-fill"></i></div><div class="cultivation-label"><span id="cultivation-text"></span><span id="cultivation-caption">永久修为</span></div><div id="lifespan-text" class="lifespan-hud"></div><small id="medicine-hud"></small></div><div class="stage-timer"><div><span id="encounter-name">${game.encounterName}</span> · ${pathInfo(game.path).name}<i>·</i>${game.tribulation && isExtremeLife(save) ? '极限修行' : `<span class="difficulty-name difficulty-${game.difficulty}">${DIFFICULTIES[game.difficulty].name}</span>`}</div><strong id="time">00:00</strong>${game.endless ? '' : `<span> / ${game.tribulation ? '渡劫中' : formatTime(game.stageDuration)}</span>`}<small id="wave-label">初入秘境 · 稳固道心</small></div><div class="combat-actions"><span class="kill-counter">斩妖 <b id="kills">0</b></span>${controls(save, volumeOpen, mobileDisplay, true)}</div></div>`;
    const overlays = `<div id="boss-bar" class="boss-bar" hidden><div><span>${STAGES[game.stage].boss}</span><small>妖王</small></div><div class="health-bar"><i></i></div></div><div id="notice" class="battle-notice"></div><div id="cache-prompt" class="cache-prompt" hidden><small id="cache-status"></small></div><p class="touch-movement-hint"${touchHintDismissed || save.autoplay ? ' hidden' : ''}>按住空白处拖动 · 法宝自动攻击</p>`;
    const footer = compact
      ? `<div class="battle-bottom compact-loadout" role="group" aria-label="本局法宝与功法"><div class="equipped-slots" id="equipped-slots"></div><div class="passive-slots" id="passive-slots"></div></div><div class="xp-track"><i id="xp-fill"></i></div>`
      : `<div class="battle-bottom"><div class="battle-controls"><span>左键点击前往 · <kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> / 方向键</span><small><kbd>E</kbd> 开启自动历练 · 触屏拖动 · 自动施法</small></div><div class="equipped-slots" id="equipped-slots"></div><div class="battle-objective"><span id="xp-text">灵气 0 / 20</span><small>${game.tribulation ? '避开劫雷 · 反击核心' : game.isFinalTrial ? '全员精英 · 决战仙尊' : '存活历练 · 斩灭妖王'}</small></div></div><div class="passive-slots" id="passive-slots"></div><div class="xp-track"><i id="xp-fill"></i></div>`;
    ui.innerHTML = header + overlays + footer;
    this.update(game);
  }
  update(game: Game) {
    const { save } = this;

    const set = (id: string, text: string, html = false) => {
      const el = document.getElementById(id);
      const content = html ? 'innerHTML' : 'textContent';
      if (el && el[content] !== text) el[content] = text;
    };
    const realm = realmInfo(save.cultivation, save.completed.includes(FINAL_TRIAL_STAGE));
    set('realm-name', realm.name);
    set('encounter-name', game.encounterName);
    set('compact-encounter', game.endless ? game.encounterName : '');
    set(
      'cultivation-text',
      realm.max
        ? '真仙 · 长生久视'
        : realm.locked
          ? '通关第七境成仙'
          : `${realm.progress} / ${realm.needed}`,
    );
    // 真仙不再积累突破进度，去掉「永久修为」标题，免得标题下没有对应数值。
    set('cultivation-caption', realm.max ? '' : '永久修为');
    set('level', this.compact ? `Lv${game.level}` : `LV. ${game.level}`);
    const cachePrompt = document.getElementById('cache-prompt');
    if (cachePrompt) {
      const c = game.cacheChallenge;
      const shown = !!c && ['offered', 'active'].includes(c.phase) && game.state === 'playing';
      const altarStatus = shown ? '' : altarHudStatus(game);
      cachePrompt.hidden = !shown && !altarStatus;
      if (shown && c) {
        const dx = c.x - game.player.x,
          dy = c.y - game.player.y;
        const direction = ['→', '↘', '↓', '↙', '←', '↖', '↑', '↗'][
          (Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) + 8) % 8
        ];
        set(
          'cache-status',
          c.phase === 'active'
            ? `守匣挑战 · 剩余 ${Math.max(0, Math.ceil(c.deadline - game.time))} 秒`
            : game.cacheNearby
              ? game.enemies.filter(
                  (e) => !e.dead && e.elite && !e.boss && e.bossSummon?.kind !== 'heart',
                ).length > 2
                ? '附近精英过多 · 清理后自动开阵'
                : `正在开阵 · ${Math.round(game.cacheApproachProgress * 100)}%`
              : `守匣灵阵 ${direction} ${Math.round(Math.hypot(dx, dy))} 步 · 入阵停留自动挑战`,
        );
      } else set('cache-status', altarStatus);
    }
    const medicines = activeMedicines(save.medicine, save.age).map(
      (m) =>
        `${m.name} ${formatNumber(Math.max(0, Math.round(save.medicine.active[m.id] - save.age)))}年`,
    );
    set('medicine-hud', medicines.map((text) => `<span>${text}</span>`).join(' '), true);
    document.getElementById('medicine-hud')?.setAttribute('title', medicines.join(' · '));
    const life = lifespanInfo(save);
    set(
      'lifespan-text',
      game.endless
        ? ''
        : `<span>${life.age < 1000000 ? life.age.toFixed(1) : formatNumber(life.age)}/${Number.isFinite(life.limit) ? life.limit : '∞'}岁</span> · <span>${game.tribulation ? '渡劫暂停计龄' : `${STAGE_YEARS_PER_MINUTE[game.stage]}年/分`}</span>`,
      true,
    );
    document
      .getElementById('lifespan-text')
      ?.classList.toggle(
        'urgent',
        !game.endless && life.remaining <= life.limit * 0.15 && Number.isFinite(life.limit),
      );
    set(
      'health-text',
      this.compact
        ? formatNumber(Math.ceil(game.player.hp))
        : `${formatNumber(Math.ceil(game.player.hp))} / ${formatNumber(game.player.maxHp)}`,
    );
    document.querySelector<HTMLElement>('#health-fill')!.style.width =
      `${Math.max(0, game.player.hp / game.player.maxHp) * 100}%`;
    document.querySelector('.player-panel')?.classList.toggle('low-health', game.lowHealth > 0);
    set('kills', `${game.kills}`);
    set(
      'time',
      this.compact && !game.endless
        ? `${formatTime(game.time)}/${game.tribulation ? '渡劫中' : formatTime(game.stageDuration)}`
        : formatTime(game.time),
    );
    if (this.compact) {
      const health = this.ui.querySelector('.compact-health .health-bar');
      health?.setAttribute('aria-valuenow', String(Math.max(0, game.player.hp)));
      health?.setAttribute('aria-valuemax', String(game.player.maxHp));
    }
    const maxLevel = game.level >= MAX_RUN_LEVEL;
    set('xp-text', runExperience(game));
    document.querySelector<HTMLElement>('#xp-fill')!.style.width =
      `${maxLevel ? 100 : Math.min(100, (game.xp / xpNeeded(game.level)) * 100)}%`;
    set('wave-label', runWave(game));
    if (game.endless)
      set('wave-label', `第 ${game.endlessRound} 轮 · 已击败 ${game.endlessBosses} 位妖王`);
    const notice = document.getElementById('notice')!;
    if (!notice.firstElementChild) {
      const current = document.createElement('div');
      const recovery = document.createElement('div');
      recovery.hidden = true;
      notice.replaceChildren(current, recovery);
    }
    const currentNotice = notice.firstElementChild!;
    const recoveryNotice = notice.lastElementChild as HTMLElement;
    const showNotice = game.noticeTime > 0 && !game.notice.includes('降临');
    const noticeText = showNotice ? game.notice : '';
    if (currentNotice.textContent !== noticeText) currentNotice.textContent = noticeText;
    notice.classList.toggle('visible', showNotice || !recoveryNotice.hidden);
    this.recoveryNotice.update(game, recoveryNotice);
    const aliveBosses = game.enemies.filter((e) => e.boss && !e.dead);
    const bossBar = document.querySelector<HTMLElement>('#boss-bar')!;
    bossBar.hidden = !game.boss;
    if (game.boss) {
      const bossName =
        (game.tribulation
          ? `天劫 · 第 ${game.tribulation} 劫`
          : STAGES[game.boss.bossStage ?? game.stage].boss) +
        (aliveBosses.length > 1 ? ` · 同场 ${aliveBosses.length} 位妖王` : '');
      const name = bossBar.querySelector<HTMLElement>('span')!;
      if (name.textContent !== bossName) name.textContent = bossName;
      bossBar.querySelector<HTMLElement>('i')!.style.width =
        `${(game.boss.hp / game.boss.maxHp) * 100}%`;
    }
    const loadout = JSON.stringify([
      this.compact,
      game.weapons.map((w) => [w.id, w.level, w.evolved, !!curioCombo(save, w.id)]),
      game.passives,
      game.sectArt?.id ?? '',
    ]);
    if (loadout !== this.lastLoadout) {
      this.lastLoadout = loadout;
      this.sectSlot = null;
      this.sectProgress = -1;
      this.sectActive = '';
      this.sectReady = '';
      document.getElementById('equipped-slots')!.innerHTML = Array.from(
        { length: this.compact ? game.weapons.length : 6 },
        (_, i) => {
          const w = game!.weapons[i];
          if (!w)
            return '<div class="equipped-slot empty"><span>＋</span><small>待悟法宝</small></div>';
          const t = comboTreasure(
            save,
            w.id,
            true,
            w.evolved,
            game!.weapons.map((weapon) => weapon.id),
          );
          if (this.compact)
            return `<div class="equipped-slot ${w.evolved ? 'evolved' : ''}" title="${t.desc}" aria-label="${w.evolved ? t.evolution : t.name} · ${w.evolved ? '觉醒' : `${w.level}重`}">${icon(t.id, t.color)}<b class="loadout-rank">${w.evolved ? '觉' : w.level}</b></div>`;
          return `<div class="equipped-slot ${w.evolved ? 'evolved' : ''}" title="${t.desc}">${icon(t.id, t.color)}<div><strong>${w.evolved ? t.evolution : t.name}</strong><span>${w.evolved ? '仙器 · 觉醒' : `${['', '一', '二', '三', '四', '五', '六'][w.level]}重`}<i>${'·'.repeat(w.level)}</i></span></div></div>`;
        },
      ).join('');
      const memberId = game.save.mortal.member?.id;
      document.getElementById('passive-slots')!.innerHTML = Object.entries(game.passives)
        .map(([id, level]) => {
          const sect = id === memberId && game.sectArt?.id === id;
          const meter = sect ? '<i class="sect-art-meter"></i>' : '';
          return this.compact
            ? `<span class="${sect ? 'sect-art-slot' : ''}" title="${passive(id).desc}" aria-label="${passive(id).name} · ${level}重">${icon(id, passive(id).color)}<b class="loadout-rank">${level}</b>${meter}</span>`
            : `<span class="${sect ? 'sect-art-slot' : ''}" title="${passive(id).desc}">${icon(id, passive(id).color)}${passive(id).name}<b>${level}</b>${meter}</span>`;
        })
        .join('');
      if (this.compact) {
        this.ui
          .querySelector<HTMLElement>('#equipped-slots')
          ?.style.setProperty('--slot-count', String(game.weapons.length));
        const passives = this.ui.querySelector<HTMLElement>('#passive-slots');
        passives?.style.setProperty('--slot-count', String(Object.keys(game.passives).length));
        if (passives) passives.hidden = !Object.keys(game.passives).length;
      }
    }
    this.updateSectArtSlot(game);
    this.layout.update();
  }
  private updateSectArtSlot(game: Game) {
    const art = game.sectArt;
    if (!art) {
      if (this.sectSlot) {
        this.sectSlot.style.boxShadow = '';
        this.sectSlot.style.removeProperty('--sp');
        this.sectSlot = null;
        this.sectProgress = -1;
        this.sectActive = '';
        this.sectReady = '';
      }
      return;
    }
    if (!this.sectSlot || !this.sectSlot.isConnected) {
      this.sectSlot = document.querySelector<HTMLElement>('#passive-slots .sect-art-slot');
      this.sectProgress = -1;
      this.sectActive = '';
      this.sectReady = '';
    }
    const el = this.sectSlot;
    if (!el) return;
    const active = art.activeLeft > 0;
    const progress = active
      ? 100
      : art.cooldownMax > 0
        ? Math.max(0, Math.min(100, (1 - art.cooldown / art.cooldownMax) * 100))
        : 0;
    const pct = Math.round(progress);
    if (pct !== this.sectProgress) {
      el.style.setProperty('--sp', `${pct}%`);
      this.sectProgress = pct;
    }
    const activeMark = active ? 'true' : 'false';
    if (activeMark !== this.sectActive) {
      el.dataset.sectActive = activeMark;
      el.style.boxShadow = active ? 'inset 0 0 0 1px #e5d095' : '';
      this.sectActive = activeMark;
    }
    const readyMark = !active && art.cooldown <= 1.5 ? 'true' : 'false';
    if (readyMark !== this.sectReady) {
      el.dataset.sectReady = readyMark;
      this.sectReady = readyMark;
    }
  }
}
