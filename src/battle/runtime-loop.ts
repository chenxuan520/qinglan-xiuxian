import { autoplayChoice, autoplayInput, autoplayMoveInterval } from './autoplay.ts';
import { strongAutoplayClient } from './strong-autoplay-client.ts';
import { compactHud } from './compact-hud.ts';
import { FrameRate } from './frame-rate.ts';
import { computeManualInput } from './input-controller.ts';
import { ScreenAwake, autoplayScreenAwake } from './screen-awake.ts';
import type { Renderer } from './render.ts';
import type { Game } from './game.ts';
import { FINAL_TRIAL_STAGE } from '../core/data.ts';
import { isExtremeLife } from '../core/life-mode.ts';
import { lifespanInfo, realmInfo, tribulationDue, type SaveData } from '../core/progress.ts';
import { ChronicleSource } from '../content/chronicle-source.ts';
import { GuideSource } from '../guide/guide-source.ts';
import { LetterReminder } from '../town/letter-reminder.ts';
import { sectDuesPending } from '../town/mortal.ts';
import { townClockRunning } from '../town/town.ts';
import { destinationInput } from '../town/walk-navigation.ts';
import { MarketEventSource } from '../market/market-event-source.ts';
import type { MarketAmbushScene } from '../market/market-ambush-scene.ts';
import type { SectMarketScene } from '../sect/sect-market-scene.ts';
import type { TownScene } from '../town/town-scene.ts';

type RankingModule = typeof import('../leaderboard/leaderboard-feature.ts');

export interface RuntimeLoopDeps {
  game(): Game | null;
  // 存档对象只原地变更，保持引用可读到最新字段。
  save: SaveData;
  panel(): string;
  abandonConfirm(): boolean;
  settled(): boolean;
  setSettled(value: boolean): void;
  saveLock(): 'unreadable' | 'newer' | 'stale' | null;
  clickDestination(): { x: number; y: number } | null;
  setClickDestination(value: { x: number; y: number } | null): void;
  keys: Set<string>;
  touchInput(): { x: number; y: number };
  setLastMortalTick(value: number): void;
  settlementRetryAt(): number;
  assetsReady(): boolean;
  sceneLoading(): boolean;
  inMortalWorld(): boolean;
  inTown(): boolean;
  inMarket(): boolean;
  selectedStage(): number;
  rankingOffer(): InstanceType<RankingModule['LeaderboardOffer']> | null;
  townScene(): TownScene | null;
  marketScene(): SectMarketScene | null;
  ambushScene(): MarketAmbushScene | null;
  renderer: Renderer;
  frameRate: FrameRate;
  guideSource: GuideSource;
  chronicleSource: ChronicleSource;
  marketEventSource: MarketEventSource;
  letterReminder: LetterReminder;
  toastElement: HTMLElement;
  ui: HTMLElement;
  modal: HTMLElement;
  handleAction(action: string, id?: string): void;
  clearInput(): void;
  persist(): void;
  renderChoices(): void;
  renderPause(): void;
  finishRun(): void;
  renderDeath(): void;
  renderTribulationPending(): void;
  renderLifespanEnd(): void;
  beginJourneyFarewell(reason: NonNullable<SaveData['pendingReincarnation']>): void;
  renderEndlessResult(): void;
  updateHud(): void;
  renderHud(): void;
  syncChronicleIndicators(force?: boolean): void;
  hideAchievementNotice(): void;
  hideLetterReminder(): void;
  showLetterReminder(text: string): void;
  rankingReady(): boolean;
  showRankingOffer(notify?: boolean): void;
  showRankingUnavailable(blocked?: boolean): void;
  renderSaveLock(): void;
  tickMortal(now: number): void;
  toast(text: string, duration?: number, achievement?: boolean): void;
}

export function createRuntimeLoop(deps: RuntimeLoopDeps) {
  let compactHudMode = compactHud();

  function refreshHudMode() {
    if (deps.guideSource.current?.tourActive) return;
    const next = compactHud();
    if (next === compactHudMode) return;
    compactHudMode = next;
    const current = deps.game();
    if (!current || deps.settled()) return;
    deps.renderHud();
    if (current.state === 'paused' && deps.panel() === '') deps.renderPause();
  }

  let lastBackgroundSave = 0;
  let canvasDirty = true;
  let lastRenderedState: Game['state'] | undefined;
  let lastFrame = performance.now(),
    lastHud = 0,
    previousState = '',
    nextAiMove = 0,
    aiChoiceTime = 0;

  const screenAwake = new ScreenAwake();
  let lastAiGame: Game | null = null;
  let lastAutoplay = deps.save.autoplay;
  let lastBuildMode = deps.save.autoplayBuild.mode;
  function syncScreenAwake() {
    screenAwake.setActive(
      autoplayScreenAwake(
        deps.save.autoplay,
        deps.game()?.state,
        !!deps.saveLock() || deps.settled(),
      ),
    );
  }

  function simulate(dt: number, now: number) {
    const game = deps.game();
    const clickDestination = deps.clickDestination();
    if (
      strongAutoplayClient &&
      (game !== lastAiGame ||
        deps.save.autoplay !== lastAutoplay ||
        deps.save.autoplayBuild.mode !== lastBuildMode)
    ) {
      strongAutoplayClient.reset();
      lastAiGame = game;
      lastAutoplay = deps.save.autoplay;
      lastBuildMode = deps.save.autoplayBuild.mode;
      nextAiMove = 0;
      aiChoiceTime = 0;
    }
    if (game) {
      if (deps.save.autoplay) {
        if (game.state === 'playing' && now >= nextAiMove) {
          game.input = strongAutoplayClient?.input(game, deps.save) ?? autoplayInput(game);
          nextAiMove = now + autoplayMoveInterval(game);
        }
        if (game.state === 'upgrade') {
          aiChoiceTime += dt;
          if (aiChoiceTime >= 0.9) {
            const choice = strongAutoplayClient?.choice(game, deps.save) ?? autoplayChoice(game);
            if (choice) deps.handleAction(choice.reroll ? 'reroll' : 'choose', `${choice.index}`);
            aiChoiceTime = 0;
          }
        } else aiChoiceTime = 0;
      } else {
        game.input =
          clickDestination && game.state === 'playing'
            ? destinationInput(game.player, clickDestination, game.stats.speed * dt)
            : computeManualInput(deps.keys, deps.touchInput());
        if (clickDestination && !game.input.x && !game.input.y) deps.setClickDestination(null);
      }
      const realmBefore = realmInfo(
        deps.save.cultivation,
        deps.save.completed.includes(FINAL_TRIAL_STAGE),
      ).step;
      game.update(dt);
      if (!game.endless && !game.tribulation && tribulationDue(deps.save)) {
        if (deps.panel() !== 'tribulation-pending' && deps.panel() !== 'tribulation-forfeit') {
          deps.renderTribulationPending();
          deps.persist();
        }
        return;
      }
      if (!game.endless && game.expired) {
        if (previousState !== 'lost') {
          previousState = 'lost';
          if (isExtremeLife(deps.save)) deps.beginJourneyFarewell('extreme');
          else deps.renderLifespanEnd();
          deps.persist();
        }
        return;
      }
      if (game.state !== previousState) {
        deps.clearInput();
        previousState = game.state;
        if (game.state === 'upgrade') {
          deps.renderChoices();
          deps.persist();
        }
        if (game.state === 'paused') deps.renderPause();
        if (game.state === 'won' && !deps.settled()) deps.finishRun();
        if (!deps.game()) return;
        if (game.state === 'lost' && !deps.settled()) {
          if (game.endless) {
            deps.setSettled(true);
            deps.renderEndlessResult();
          } else if (deps.abandonConfirm()) deps.finishRun();
          else {
            deps.renderDeath();
            deps.persist();
          }
        }
      }
      if (
        deps.settlementRetryAt() &&
        now >= deps.settlementRetryAt() &&
        !deps.saveLock() &&
        !deps.settled()
      )
        deps.finishRun();
      if (
        !deps.settled() &&
        realmInfo(deps.save.cultivation, deps.save.completed.includes(FINAL_TRIAL_STAGE)).step !==
          realmBefore
      )
        deps.persist();
      if (now - lastHud > 100) {
        deps.updateHud();
        lastHud = now;
      }
    }
  }

  function tick(now: number, draw: boolean) {
    if (
      deps.guideSource.current?.tourActive ||
      deps.marketEventSource.current?.treasureTrialSource.active
    ) {
      lastFrame = now;
      deps.setLastMortalTick(now);
      return;
    }
    let remaining = Math.max(0, Math.min(2, (now - lastFrame) / 1000));
    lastFrame = now;
    if (deps.save.autoplay) {
      while (remaining > 0) {
        const dt = Math.min(1 / 30, remaining);
        simulate(dt, now - remaining * 1000);
        remaining -= dt;
      }
    } else simulate(Math.min(0.05, remaining), now);
    syncScreenAwake();
    const game = deps.game();
    if (
      draw &&
      !deps.inMortalWorld() &&
      (canvasDirty ||
        deps.renderer.needsRedraw ||
        !game ||
        game.state === 'playing' ||
        game.state !== lastRenderedState)
    ) {
      deps.renderer.draw(
        game,
        now,
        game?.sceneStage ?? deps.selectedStage(),
        game
          ? 0
          : realmInfo(deps.save.cultivation, deps.save.completed.includes(FINAL_TRIAL_STAGE)).index,
        deps.save.path,
      );
      lastRenderedState = game?.state;
      canvasDirty = false;
    }
  }

  function frame(now: number) {
    deps.syncChronicleIndicators(false);
    // 先续接下一帧，避免切屏时一次临时绘图异常让整个循环永久停止。
    requestAnimationFrame(frame);
    const blocked =
      deps.game() ||
      deps.ambushScene() ||
      deps.save.mortal.marketSocial?.ambush ||
      deps.saveLock() ||
      deps.marketEventSource.current?.treasureTrialSource.active;
    if (blocked) deps.hideAchievementNotice();
    if (
      deps.toastElement.hasAttribute('data-letter-reminder') &&
      (blocked ||
        deps.inMortalWorld() ||
        deps.panel() ||
        document.hidden ||
        !document.hasFocus() ||
        deps.sceneLoading() ||
        !deps.assetsReady() ||
        deps.guideSource.current?.tourActive ||
        !deps.ui.querySelector('.lobby-main') ||
        sectDuesPending(deps.save) ||
        tribulationDue(deps.save) ||
        lifespanInfo(deps.save).remaining === 0)
    )
      deps.hideLetterReminder();
    deps.chronicleSource.flush(
      !blocked &&
        !document.hidden &&
        !deps.guideSource.current?.tourActive &&
        !deps.toastElement.classList.contains('visible'),
      (text) => deps.toast(text, 3200, true),
    );
    if (!blocked && !deps.inMortalWorld() && !deps.panel()) {
      deps.letterReminder.flush(
        deps.save,
        {
          atHome: !deps.inMortalWorld() && !!deps.ui.querySelector('.lobby-main'),
          gamePresent: !!deps.game(),
          panel: deps.panel(),
          foreground: !document.hidden && document.hasFocus(),
          toastVisible: deps.toastElement.classList.contains('visible'),
          blocked:
            !!blocked ||
            deps.sceneLoading() ||
            !deps.assetsReady() ||
            !!deps.guideSource.current?.tourActive ||
            sectDuesPending(deps.save) ||
            tribulationDue(deps.save) ||
            lifespanInfo(deps.save).remaining === 0,
        },
        deps.showLetterReminder,
      );
    }
    deps
      .rankingOffer()
      ?.flush(deps.save, deps.rankingReady(), deps.showRankingOffer, deps.showRankingUnavailable);
    if (deps.saveLock()) {
      deps.guideSource.current?.stopInterfaceTour();
      deps.marketEventSource.current?.treasureTrialSource.stop();
    }
    if (
      deps.guideSource.current?.tourActive ||
      deps.marketEventSource.current?.treasureTrialSource.active
    ) {
      lastFrame = now;
      deps.setLastMortalTick(now);
      return;
    }
    deps.frameRate.sample(
      now,
      !document.hidden && !deps.inMortalWorld() && deps.game()?.state === 'playing',
    );
    syncScreenAwake();
    if (deps.saveLock() && !deps.modal.querySelector('.save-lock')) deps.renderSaveLock();
    if (deps.save.journeyEnded) return;
    deps
      .townScene()
      ?.update(
        now,
        townClockRunning(
          deps.inTown(),
          !!deps.townScene()?.ready,
          !document.hidden,
          document.hasFocus(),
          deps.panel(),
        ),
      );
    deps
      .marketScene()
      ?.update(
        now,
        townClockRunning(
          deps.inMarket(),
          !!deps.marketScene()?.ready,
          !document.hidden,
          document.hasFocus(),
          deps.panel(),
        ),
      );
    deps
      .ambushScene()
      ?.update(
        now,
        !deps.saveLock() &&
          deps.panel() === 'market-ambush' &&
          !document.hidden &&
          document.hasFocus(),
      );
    deps.tickMortal(now);
    tick(now, true);
  }

  return {
    refreshHudMode,
    tick,
    frame,
    get canvasDirty() {
      return canvasDirty;
    },
    set canvasDirty(value: boolean) {
      canvasDirty = value;
    },
    get lastFrame() {
      return lastFrame;
    },
    set lastFrame(value: number) {
      lastFrame = value;
    },
    get previousState() {
      return previousState;
    },
    set previousState(value: string) {
      previousState = value;
    },
    get nextAiMove() {
      return nextAiMove;
    },
    set nextAiMove(value: number) {
      nextAiMove = value;
    },
    get aiChoiceTime() {
      return aiChoiceTime;
    },
    set aiChoiceTime(value: number) {
      aiChoiceTime = value;
    },
    get lastBackgroundSave() {
      return lastBackgroundSave;
    },
    set lastBackgroundSave(value: number) {
      lastBackgroundSave = value;
    },
  };
}
