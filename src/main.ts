import { debugAccess } from './services/debug-access.ts';
import { leaderboardUnavailableContent } from './leaderboard/leaderboard-notice.ts';
import type { EndlessBoard } from './leaderboard/endless-board.ts';
import {
  TAMPERED_LEADERBOARD_MESSAGE,
  sealSaveSnapshot,
} from './leaderboard/leaderboard-integrity.ts';
import { bindSettlementDirectory } from './town/settlement-directory-source.ts';
import { retargetPendingFirstTour } from './ui/first-run-tour-state.ts';
import { STANDALONE } from './core/build-mode.ts';
import { loadNewPlayerAssets, startsWithPrologue } from './battle/new-player-load.ts';
import { ironMarketContent } from './market/iron-market-ui.ts';
import { MedicinePanel } from './items/medicine-panel.ts';
import { cultivationPanel } from './content/cultivation-ui.ts';
import { BattleHud } from './battle/battle-hud.ts';
import { COMPACT_HUD_QUERY, compactHud } from './battle/compact-hud.ts';
import { LetterReminder } from './town/letter-reminder.ts';
import { leaderboardAvailable } from './leaderboard/leaderboard-availability.ts';
import {
  LeaderboardPreference,
  leaderboardSettings,
} from './leaderboard/leaderboard-preference.ts';
import { DamageNumbersPreference } from './battle/damage-numbers.ts';
import { JourneyCardPanel } from './content/journey-card-panel.ts';
import { PanelHost, type PanelLocation } from './ui/panel-host.ts';
import { lifeModeChoice } from './core/life-mode-ui.ts';
import { isExtremeLife, minimumDifficulty } from './core/life-mode.ts';
import './items/medicine.css';
import {
  PROLOGUE_IMAGE,
  currentRealm,
  epilogueModal,
  epilogueReincarnatePanel,
  hometownChoicePanel,
  hometownFarewellModal,
  immortalGatePanel,
  journeyFarewellPanel,
  lifespanEndPanel,
  prologueModal,
  reincarnatePanel,
  rootRevealBody,
  rootRevealPanel,
  tribulationForfeitPanel,
  tribulationPendingPanel,
  tribulationWonPanel,
} from './town/opening-ui.ts';
import {
  damagePanel,
  deathModal,
  guidePanel,
  importConfirmPanel,
  lobbyView,
  pausePanel,
  restartRunPanel,
  retreatResultPanel,
  rootPickerView,
  saveLockPanel,
  sectDuesModal,
  settlementModal,
  upgradeChoicesModal,
  victoryModal,
} from './ui/lobby-ui.ts';
import { enterTownVisit, executeMortalAction, marketAmbushPanel } from './town/town-host.ts';
import { altarPromptKey, computeManualInput, trapModalTab } from './battle/input-controller.ts';
import { destinationInput } from './town/walk-navigation.ts';
import { dispatchAction, type ActionShell } from './ui/action-controller.ts';
import * as sceneFlow from './battle/scene-flow.ts';
import { DebugEntry } from './services/debug-entry.ts';
import { createUpdateCheck, resourceFailed } from './services/update-check.ts';
import { ModuleSource, retryModule } from './core/module-source.ts';
import {
  resourceFailureContent,
  resourcesUpdated,
  panelUpdateNotice,
  setResourceRefreshWarning,
} from './items/resource-panel.ts';

import './styles/styles.ts';
import './battle/battle-hud.css';
import { inheritancePreview, isImmortalSuccessor } from './core/inheritance-ui.ts';
import { recordChronicle } from './content/chronicle.ts';
import './town/mortal.css';
import './town/home-town.css';
import './content/journey-map.css';
import {
  AD_DURATION_MS,
  AD_SECONDS,
  preloadRewardAds,
  AD_PLACEHOLDER_HTML,
  getAdProvider,
  watchAdPlacement,
  type AdPlacement,
} from './ads/ads.ts';
import { GAME_VERSION } from './core/version.ts';
import {
  fullscreenButton,
  retreatEstimate,
  damageReport,
  damageTakenReport,
  fatalHitLine,
  updateStorySoundButton,
  telemetryRow,
  ERROR_NOTICE_ACTIONS,
  ERROR_NOTICE_TEXT,
  ERROR_NOTICE_TITLE,
} from './ui/common-ui.ts';
import { JOURNEY_MAP_IMAGE, JOURNEY_MAP_MOBILE_IMAGE } from './content/journey-map.ts';
import { ChronicleSource } from './content/chronicle-source.ts';
import {
  TREASURES,
  isCultivationPath,
  allowsSchool,
  STAGES,
  FINAL_TRIAL_STAGE,
  ENEMIES,
  treasure,
  MAX_REVIVES,
  spiritRootInfo,
  spiritRootTitle,
  rollSpiritRoot,
  rootElementsFor,
  ELEMENTS,
  SPIRIT_ROOTS,
  type SpiritRootId,
  type ElementId,
  adSupplies,
  formatTime,
} from './core/data.ts';
import {
  parseSave,
  endExtremeLife,
  freshSave,
  applyBirthInheritance,
  resolveInheritance,
  enterImmortalGate,
  SAVE_KEY,
  SAVE_SCHEMA,
  realmInfo,
  train,
  settleRun,
  attuneSpiritRoot,
  alignStarterWithPath,
  lifespanInfo,
  extendLifespan,
  tribulationDue,
  completeTribulation,
  retreatPlan,
  retreat,
  type SaveData,
  type BirthInheritance,
} from './core/progress.ts';
import { Game } from './battle/game.ts';
import {
  adoptLegacyEndless,
  betterEndless,
  readEndlessBest,
  resetEndlessForNewLife,
  writeEndlessBest,
} from './battle/endless.ts';
import {
  exportSave,
  importSave,
  readSealedSave,
  restoreSavedRun,
  backupUnreadableSave,
  MAX_SAVE_FILE_BYTES,
} from './core/save-transfer.ts';
import { autoplayChoice, autoplayInput, autoplayMoveInterval } from './battle/autoplay.ts';
import { Renderer } from './battle/render.ts';
import { GuideSource } from './guide/guide-source.ts';
import { GAME_SITE_URL, SUPPORT_CODE_IMAGE, TELEMETRY_SETTINGS } from './core/setting.ts';
import { createTelemetry, type TelemetryEvent } from './services/telemetry.ts';
import { recordSharingArrival } from './services/sharing.ts';
import { createErrorWatch } from './services/error-report.ts';
import { assetUrl } from './core/asset-url.ts';
import { MobileDisplay } from './battle/mobile-display.ts';

import { ScreenAwake, autoplayScreenAwake } from './battle/screen-awake.ts';
import { FrameRate } from './battle/frame-rate.ts';
import { GameAudio } from './battle/game-audio.ts';
import { SoundSettings } from './services/sound-settings.ts';
import { commitSaveAction } from './core/save-action.ts';
import type { TownScene } from './town/town-scene.ts';
import { preloadTownImages } from './town/town-images.ts';
import { TownSource } from './town/town-source.ts';
import type { SectMarketScene } from './sect/sect-market-scene.ts';
import { MarketEventSource } from './market/market-event-source.ts';
import type { MarketAmbushScene } from './market/market-ambush-scene.ts';
import type { AmbushOutcome } from './market/market-ambush.ts';
import { marketCultivators } from './sect/sect-market-data.ts';
import type { AuctionView } from './market/auction-ui.ts';
import type { AuctionKind } from './market/auction-data.ts';
import {
  MARKET_START,
  isMarketCultivatorId,
  type MarketCultivator,
} from './sect/sect-market-data.ts';
import {
  sectMarketOpen,
  beginSectMarketVisit,
  exchangeSectMedicine,
  sectMarketExchangeReason,
  sectMarketOffer,
} from './sect/sect-market.ts';
import { sectMarketPage } from './sect/sect-market-page.ts';
import { TOWN_START, HOMETOWN_START, townClockRunning } from './town/town.ts';
import {
  departHometown,
  acceptHometownRoot,
  hometownParents,
  visitHometown,
  readHometownLetter,
  type ParentId,
} from './town/hometown.ts';
import { freshTownPopulation, type TownResident } from './town/town-population.ts';
import { closeNpcChat, mountNpcChat, mountTeaStory, NPC_AI_BASE } from './town/npc-chat-source.ts';
import { openOfflinePanel, offlineAction, initOffline } from './services/offline.ts';
import { settingsContent, settingsSoundNote, autoplayBuildContent } from './ui/settings-ui.ts';
import { townVisit } from './town/town-history.ts';
import { chooseSmithStory } from './town/town-story.ts';
import {
  HUMAN_STORIES,
  chooseHumanStory,
  syncHumanStories,
  isHumanStoryId,
  unreadHumanLetterKeys,
} from './town/human-stories.ts';

import { advanceMortal, resolveActivity, sectDuesPending, settleSectDues } from './town/mortal.ts';
import {
  mortalPage,
  mortalStatus,
  townPage,
  mortalTabContent,
  townEventContent,
  humanStoryContent,
  humanStoryJournal,
  hometownContent,
  hometownLetterContent,
  townStatus,
} from './town/mortal-ui.ts';

const app = document.querySelector<HTMLDivElement>('#app')!;
app.innerHTML = `<canvas id="world" aria-label="修仙战斗场景"></canvas><div class="screen-grain"></div><div id="ui"></div><div id="modal-root"></div><div id="joystick"><span></span></div><div id="toast" role="status"></div>`;
const ui = document.querySelector<HTMLDivElement>('#ui')!;
const modal = document.querySelector<HTMLDivElement>('#modal-root')!;
const joystick = document.querySelector<HTMLDivElement>('#joystick')!;
const toastElement = document.querySelector<HTMLDivElement>('#toast')!;
const renderer = new Renderer(document.querySelector<HTMLCanvasElement>('#world')!);
const damageNumbers = new DamageNumbersPreference(
  () => localStorage,
  (enabled) => {
    renderer.showDamageNumbers = enabled;
  },
);
const frameRate = new FrameRate();
let sceneLoading = false;
let storageAvailable = true;
let raw: string | null = null;
try {
  raw = localStorage.getItem(SAVE_KEY);
} catch {
  storageAvailable = false;
}
const saveRead = readSealedSave(raw);
// 读不懂的存档先另存原文，玩家确认前不写入；来自新版本的存档只读不写。
let saveLock: 'unreadable' | 'newer' | 'stale' | null =
  saveRead.status === 'unreadable' || saveRead.status === 'newer' ? saveRead.status : null;
let unreadableBackedUp =
  saveRead.status === 'unreadable' && raw !== null && backupUnreadableSave(localStorage, raw);
let lastSaveText = raw;
const save = saveRead.status === 'unreadable' ? parseSave(null) : saveRead.save;
// 每次进入先静音，保留音量，只有明确开启声音后才播放。
save.sound = false;
if (saveRead.status === 'ok' && !saveLock) adoptLegacyEndless(save);
const telemetry = createTelemetry({
  origin: location.origin,
  endpoint: `${NPC_AI_BASE}${TELEMETRY_SETTINGS.path}`,
  version: GAME_VERSION,
  storage: storageAvailable ? localStorage : null,
  send: STANDALONE
    ? () => {}
    : (url, body) =>
        navigator.sendBeacon?.(url, new Blob([body], { type: 'text/plain;charset=UTF-8' })) ||
        fetch(url, {
          method: 'POST',
          body,
          keepalive: true,
          // 字符串 body 的浏览器默认 Content-Type 即 text/plain;charset=UTF-8。
        }).catch(() => {}),
});
telemetry.track({ type: 'session', fresh: saveRead.status === 'empty', ...lifeStats() });
if (
  recordSharingArrival(telemetry, location.href, saveRead.status === 'empty', (url) =>
    history.replaceState(history.state, '', url),
  )
)
  telemetry.flush();
addEventListener('pagehide', () => telemetry.flush());
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') telemetry.flush();
});
// 未捕获错误兜底：摘要去重限频上报，同时提示玩家刷新；提示独立于游戏界面，游戏卡死也能显示。
function showRuntimeErrorNotice(updated = false) {
  const previous = document.querySelector('.runtime-error');
  if (previous && !updated) return;
  previous?.remove();
  const box = document.createElement('div');
  box.className = 'runtime-error';
  box.setAttribute('role', 'alert');
  if (updated) box.setAttribute('data-resource-update', '');
  const extremeWarning =
    isExtremeLife(save) && ((game && !settled) || pendingRun || save.mortal.marketSocial?.ambush)
      ? ' 极限战斗尚未结束，刷新后会回到暂停的战况。'
      : '';
  box.innerHTML = `${ERROR_NOTICE_TITLE}<p class="runtime-error-text">${updated ? '游戏已更新，请刷新后继续。' : ERROR_NOTICE_TEXT}${extremeWarning}</p>${ERROR_NOTICE_ACTIONS}`;
  box.querySelector('[data-error-action="refresh"]')?.addEventListener('click', () => {
    if (updated && !persist()) {
      box.querySelector('p')!.textContent = '进度尚未保存，请稍后再试。';
      return;
    }
    location.reload();
  });
  box.querySelector('[data-error-action="dismiss"]')?.addEventListener('click', () => box.remove());
  document.body.appendChild(box);
}
createErrorWatch({
  target: window,
  track: (event) => {
    telemetry.track(event);
    telemetry.flush();
  },
  onError: () => showRuntimeErrorNotice(),
});
let handledResourceFailure = false;
const checkUpdate = createUpdateCheck(
  __QINGLAN_BUILD_ID__,
  new URL('offline-manifest.json', new URL(import.meta.env.BASE_URL, location.href)),
  () => {
    resourcesUpdated(document);
    if (!handledResourceFailure && !panelUpdateNotice(modal)) showRuntimeErrorNotice(true);
  },
);
addEventListener('vite:preloadError', (event) => {
  if ((event as Event & { handledResourceFailure?: boolean }).handledResourceFailure) {
    handledResourceFailure = true;
    document.querySelector('[data-resource-update]')?.remove();
  }
  void checkUpdate().finally(() => {
    handledResourceFailure = false;
  });
});
// 展示顺序独立于图集顺序，避免移动追魂钉后图标错位。
const catalogTreasures = [...TREASURES];
catalogTreasures.splice(
  catalogTreasures.findIndex((t) => t.id === 'nail'),
  1,
);
catalogTreasures.splice(
  catalogTreasures.findIndex((t) => t.school === 'demonic'),
  0,
  treasure('nail'),
);
let pendingRun: Game | null = null;
let ambushAwaitingContinue = false;
try {
  const stored = JSON.parse(raw || '{}');
  if (saveRead.status !== 'unreadable' && (stored.schema === SAVE_SCHEMA || isExtremeLife(save)))
    pendingRun = restoreSavedRun(save, stored.activeRun);
} catch {
  // 极限续局快照无法识别：保留永久进度与原文备份，停止写入并要求玩家先留底，不判死也不开新局。
  // 普通模式保持原有行为：丢弃坏续局、保留永久进度。
  if (isExtremeLife(save) && !saveLock) {
    unreadableBackedUp = raw !== null && backupUnreadableSave(localStorage, raw);
    saveLock = 'unreadable';
  }
}
if (
  isExtremeLife(save) &&
  !pendingRun &&
  save.mortal.marketSocial?.ambush &&
  !save.mortal.marketSocial.ambush.snapshot.outcome &&
  !saveLock
)
  ambushAwaitingContinue = true;
let selectedStage = save.unlocked,
  difficulty = minimumDifficulty(save),
  game: Game | null = null;
let quitTracked = false;
let panel = '',
  bookTab = 'treasures',
  selectedTreasure = save.starter,
  settled = false;
let endlessWeapons: string[] = [],
  endlessPassives: string[] = [],
  endlessStart = 1,
  endlessResetConfirm = false;
let journeyCardReturn:
  | 'chronicle'
  | 'lifespan-farewell'
  | 'tribulation-farewell'
  | 'ambush-farewell'
  | 'extreme-farewell'
  | 'epilogue' = 'chronicle';
let journeyCardReturnLocation: PanelLocation | null = null;

let inMortalWorld = false;
let mortalFilter = 'all';
let mortalTab: 'town' | 'sects' = 'town';
let inTown = false;
let townScene: TownScene | null = null;
let townPosition = { ...TOWN_START };
let townNpc: TownResident | null = null;
let inMarket = false;
let marketScene: SectMarketScene | null = null;
let ambushScene: MarketAmbushScene | null = null;
let marketPosition = { ...MARKET_START };
let marketNpc: MarketCultivator | null = null;
let auctionView: AuctionView = 'buy';
let auctionKind: AuctionKind = 'medicine';
const shownHumanLetters = new Set<string>();
const letterReminder = new LetterReminder();
const rankingPreference = new LeaderboardPreference();
type RankingModule = typeof import('./leaderboard/leaderboard-feature.ts');
const rankingSource = new ModuleSource<RankingModule>((attempt) =>
  attempt
    ? retryModule<RankingModule>('leaderboard-feature', 'leaderboard', attempt)
    : import('./leaderboard/leaderboard-feature.ts'),
);
type EndlessBoardModule = typeof import('./leaderboard/endless-board-entry.ts');
const endlessBoardSource = new ModuleSource<EndlessBoardModule>((attempt) =>
  attempt
    ? retryModule<EndlessBoardModule>('endless-board-entry', 'leaderboard', attempt)
    : import('./leaderboard/endless-board-entry.ts'),
);
let rankingOffer: InstanceType<RankingModule['LeaderboardOffer']> | null = null;
let rankingPanel: InstanceType<RankingModule['LeaderboardPanel']> | null = null;
let rankingReturn: PanelLocation | null = null;
let rankingInheritance: string | null = null;
let rankingQueuedSeed: number | null = null;
let rankingLoadFailedSeed: number | null = null;
let rankingEpoch = 0;
let rankingTestAllowed = false;
let rankingTestCheck: Promise<boolean> | null = null;
let endlessResultKey = '';
let endlessResultSeq = 0;
let endlessUploadState: { seq: number; key: string; text: string } | null = null;
let endlessBoardEpoch = 0;
let endlessBoardReturn: { panel: string; location: PanelLocation | null } | null = null;
let lastMortalTick = performance.now();
let nextMortalStatus = 0;
const guideSource = new GuideSource();
const chronicleSource = new ChronicleSource();
chronicleSource.observe(save, true);
const marketEventSource = new MarketEventSource();
const townSource = new TownSource();
let guideTab = 'basics';

let guideReturn: PanelLocation | null = null;
let treasureReturn: PanelLocation | null = null;
let touchHintDismissed = false;
let schoolFilter = 'all';
let bestiaryStage = -1;
let bestiaryDifficulty = 0;
let rewards: ReturnType<typeof settleRun> | null = null,
  oldRealm = '',
  abandonConfirm = false,
  nextConfirmUntil = 0,
  nextConfirmArmedAt = 0;
const keys = new Set<string>();
let touchInput = { x: 0, y: 0 },
  pointer: number | null = null,
  touchOrigin = { x: 0, y: 0 };
let clickDestination: { x: number; y: number } | null = null;
let assetsReady = false;
const gameAudio = new GameAudio(save);
const soundSettings = new SoundSettings(save, gameAudio, persist);
let volumeOpen = false;
let resumeAfterDamage = false;
let adReadyAt = 0;
let adWatchEpoch = 0;
let adTimer: number | undefined;
// 真实广告 SDK 看完回调置位；占位路径（倒计时走完）仍按 adReadyAt 判定。
let adWatched = false;
let adClaimReport: (() => void) | null = null;
let victoryTimer: number | undefined;
let rewardAd: 'root' | 'supplies' | null = null;
let rewardReturn: PanelLocation | null = null;

let adRoot: SpiritRootId = 'heaven';
let adElements: ElementId[] = [];
let pendingImport: ReturnType<typeof importSave> | null = null;
let importReadEpoch = 0;
let settlementRetryAt = 0;
setResourceRefreshWarning(() =>
  isExtremeLife(save) && ((game && !settled) || pendingRun || save.mortal.marketSocial?.ambush)
    ? '极限战斗尚未结束，刷新后会回到暂停的战况。'
    : '',
);
// 只在存档仍是本页上次读写的内容时写入，其他窗口写过后本页停止保存。
function writeSave(data: SaveData, run: Game | null, reset = false) {
  if (saveLock) throw new Error('存档已停止写入');
  if (run?.endless) run = null; // 无尽试剑不进入续局
  if (localStorage.getItem(SAVE_KEY) !== lastSaveText) {
    lockStaleSave();
    throw new Error('存档已在其他窗口更新');
  }
  const snapshot = sealSaveSnapshot(data);
  const text = JSON.stringify({ ...snapshot, activeRun: run?.snapshot() ?? null });
  localStorage.setItem(SAVE_KEY, text);
  data.factsSeal = snapshot.factsSeal;
  data.factsTampered = snapshot.factsTampered;
  lastSaveText = text;
  storageAvailable = true;
  const storageNote = globalThis.document?.querySelector?.('.lobby-save-status.storage-warning');
  if (storageNote) {
    storageNote.classList.remove('storage-warning');
    storageNote.textContent = '关于《叩仙门》 · GitHub';
  }
  chronicleSource.observe(data, reset);
  if (reset) {
    hideAchievementNotice();
    letterReminder.clear();
    clearRanking();
  }
}
function persist() {
  if (
    saveLock ||
    settlementRetryAt ||
    panel === 'extreme-death-retry' ||
    (game?.state === 'won' && !settled)
  )
    return false;
  if (!save.journeyEnded && !save.pendingReincarnation && !save.mortal.marketSocial?.ambush)
    syncHumanStories(save);
  const active = game && !settled && !game.endless ? game : pendingRun;
  try {
    writeSave(save, active);
    return true;
  } catch {
    if (saveLock) return false;
    if (storageAvailable) toast('浏览器暂时无法保存进度，请勿关闭当前页面');
    storageAvailable = false;
    return false;
  }
}
function refreshAutoplaySettings(focusId?: string) {
  if (panel !== 'settings') return;
  const host = modal.querySelector<HTMLElement>('#settings-autoplay-build');
  if (!host) return;
  const section = modal.querySelector<HTMLElement>('.panel');
  const scroll = section?.scrollTop ?? 0;
  host.innerHTML = autoplayBuildContent(save);
  if (section) section.scrollTop = scroll;
  if (focusId) modal.querySelector<HTMLElement>(`#${focusId}`)?.focus({ preventScroll: true });
}
function lockStaleSave() {
  saveLock = 'stale';
  clearInput();
  game?.pause();
  renderSaveLock();
}
function renderSaveLock() {
  if (!saveLock) return;
  const view = saveLockPanel(saveLock, unreadableBackedUp);
  panel = 'save-lock';
  ui.inert = true;
  panelFrame(...view);
  modal.querySelector('[data-action="close"]')?.remove();
  modal.querySelector<HTMLButtonElement>('.save-lock .primary-button')?.focus();
}
function downloadJson(text: string, name: string) {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = `叩仙门：青岚纪${name}-${new Date().toISOString().replace(/[:.]/g, '-')}.json`;
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
function toast(text: string, duration = 3200, achievement = false) {
  const el = toastElement;
  el.hidden = false;
  el.textContent = text;
  el.removeAttribute('data-ranking');
  el.removeAttribute('data-letter-reminder');
  el.toggleAttribute('data-achievement', achievement);
  el.classList.add('visible');
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => el.classList.remove('visible'), duration);
}
let toastTimer = 0;
function showLetterReminder(text: string) {
  toast(text);
  toastElement.setAttribute('data-letter-reminder', '');
}
function hideLetterReminder() {
  if (!toastElement.hasAttribute('data-letter-reminder')) return;
  toastElement.hidden = true;
  toastElement.classList.remove('visible');
  toastElement.removeAttribute('data-letter-reminder');
  window.clearTimeout(toastTimer);
}
function hideAchievementNotice() {
  if (toastElement.hasAttribute('data-achievement')) {
    toastElement.hidden = true;
    toastElement.classList.remove('visible');
    window.clearTimeout(toastTimer);
  }
}
const panelHost = new PanelHost(modal, ui);
const journeyCardPanel = new JourneyCardPanel(modal, panelFrame, (detail) => {
  telemetry.track({ type: 'sharing', detail, ...lifeStats() });
  telemetry.flush();
});
const mobileDisplay = new MobileDisplay(() => {
  const button = document.querySelector<HTMLButtonElement>('[data-action="fullscreen"]');
  if (!button) return;
  button.textContent = mobileDisplay.active ? '还原' : '全屏';
  button.setAttribute('aria-label', mobileDisplay.active ? '退出全屏' : '进入全屏');
  button.setAttribute('aria-pressed', String(mobileDisplay.active));
});
const battleHud = new BattleHud(ui, save, mobileDisplay);

const medicinePanel = new MedicinePanel(save, modal, {
  show: () => showPanel('medicine'),
  render: renderPanel,
  commit: (next) => {
    try {
      syncHumanStories(next);
      writeSave(next, game && !settled ? game : pendingRun);
      storageAvailable = true;
      return true;
    } catch {
      if (!saveLock) {
        toast('暂时无法保存，本次操作未生效，请重试');
        storageAvailable = false;
      }
      return false;
    }
  },
  refresh: () => {
    if (inMortalWorld) renderMortal();
    else renderLobby();
    if (panel === 'medicine') renderPanel();
  },
  starterChanged: () => {
    selectedTreasure = save.starter;
  },
  toast,
});

const debugEntry = new DebugEntry(
  {
    modal,
    endpoint: NPC_AI_BASE,
    getSave: () => save,
    canOpen: () => panel === 'about' && !game && !saveLock,
    active: () => panel === 'debug' && !game && !saveLock,
    blocked: () =>
      saveLock
        ? '当前存档已停止写入。'
        : game || pendingRun
          ? '请先结束未完成的历练，再发放物资。'
          : save.journeyEnded || save.pendingReincarnation || save.mortal.marketSocial?.ambush
            ? '请先处理当前仙途。'
            : '',
    show: (body) => {
      panel = 'debug';
      panelFrame('调试物资', '开发调试 · 当前存档', body);
    },
    commit: (next) => {
      try {
        writeSave(next, pendingRun);
      } catch {
        return false;
      }
      Object.assign(save, next);
      telemetry.setEnabled(false);
      renderLobby();
      return true;
    },
    toast,
  },
  () => marketEventSource.load(),
);

function renderLobby(returnYears?: number) {
  battleHud.reset();
  if (save.pendingReincarnation) {
    renderJourneyFarewell(save.pendingReincarnation);
    return;
  }
  if (save.mortal.marketSocial?.ambush && !saveLock) {
    if (!ambushScene && !panel.startsWith('market-ambush')) showMarketAmbush();
    return;
  }
  if (save.journeyEnded) {
    renderEpilogue();
    return;
  }
  if (resumeHometown()) return;
  leaveTown();
  if (assetsReady && !renderer.hasScene(selectedStage)) {
    ensureScene(selectedStage, () => renderLobby(returnYears));
    return;
  }
  if (inMortalWorld) persist();
  inMortalWorld = false;
  document.body.classList.remove('in-mortal');
  canvasDirty = true;
  void mobileDisplay.leave();
  const realm = currentRealm(save);
  const completed = save.completed.includes(FINAL_TRIAL_STAGE);
  document.body.classList.remove('in-game');
  document.body.classList.toggle('journey-complete', completed);
  document.body.classList.toggle('immortal-home', realm.max);
  ui.innerHTML = lobbyView(
    save,
    selectedStage,
    difficulty,
    volumeOpen,
    mobileDisplay,
    pendingRun,
    assetsReady,
    storageAvailable,
    window.matchMedia('(max-width: 640px)').matches,
  );
  ui.querySelector('.journey-actions [data-action="arsenal"]')?.remove();
  syncChronicleIndicators();
  letterReminder.queue();
  queueRanking();
  if (sectDuesPending(save)) renderSectDues();
  else if (returnYears !== undefined && returnYears > 0)
    toast(
      `山中一程，人间已过 ${returnYears < 0.1 ? '不足 0.1' : Number(returnYears.toFixed(1))} 年。`,
      3000,
    );
}

function renderEpilogue() {
  sceneFlow.renderEpilogue(shellBindings());
  queueRanking();
}
function renderPrologue(replay = false) {
  if (save.journeyEnded) return;
  if ((!replay && save.prologueSeen) || game || inMortalWorld || panel) return;
  panel = 'prologue';
  ui.inert = true;
  modal.innerHTML = prologueModal(save, replay);
  updateStorySoundButton(
    modal.querySelector<HTMLButtonElement>('[data-action="prologue-sound"]')!,
    save.sound,
  );
  modal
    .querySelector<HTMLElement>('.prologue-scene')!
    .style.setProperty('--prologue-image', `url("${assetUrl(PROLOGUE_IMAGE)}")`);
  modal.querySelector<HTMLElement>('.prologue-scene')?.focus({ preventScroll: true });
}
function releaseTownScene() {
  return sceneFlow.releaseTownScene(shellBindings());
}
function leaveTown() {
  return sceneFlow.leaveTown(shellBindings());
}
function mountTownScene() {
  return sceneFlow.mountTownScene(shellBindings());
}
function resumeHometown() {
  const home = save.mortal.hometown;
  if (
    !home ||
    home.stage === 'departed' ||
    !save.prologueSeen ||
    save.pendingReincarnation ||
    game ||
    pendingRun ||
    lifespanInfo(save).remaining === 0 ||
    tribulationDue(save)
  )
    return false;
  if (home.stage === 'reveal') {
    if (inTown) {
      leaveTown();
      inMortalWorld = false;
      document.body.classList.remove('in-mortal');
      ui.innerHTML = '';
    }
    renderRootReveal(
      isImmortalSuccessor(save)
        ? '那位修士已离开此界。如今，你是渡口那个十五岁的少年，前路从此由你走。'
        : '十五岁，离乡问道。此世灵根已定，前路自此展开。',
      true,
    );
  } else if (home.stage === 'farewell' && save.hometownSeen) {
    panel = 'hometown-choice';
    ui.inert = true;

    panelFrame(...hometownChoicePanel(save));
    modal.querySelector('[data-action="close"]')?.remove();
  } else renderDeparture();
  return true;
}
function renderDeparture() {
  return sceneFlow.renderDeparture(shellBindings());
}
function finishDeparture(skipOpening = false) {
  const next = structuredClone(save);
  if (skipOpening) next.prologueSeen = true;
  if (!departHometown(next)) return;
  try {
    writeSave(next, null);
  } catch {
    if (!saveLock) toast('浏览器暂时无法保存离乡进度，请重试');
    return;
  }
  Object.assign(save, next);
  ui.inert = false;
  panel = '';
  modal.innerHTML = '';
  renderLobby();
  if (!isImmortalSuccessor(save)) toast('十五岁，离乡问道。', 1800);
}
function showHometown(parent?: ParentId) {
  return sceneFlow.showHometown(shellBindings(), parent);
}
function showTownEvent(npc: TownResident) {
  sceneFlow.showTownEvent(shellBindings(), npc);
  if (npc.id === 'smith' && panel === 'town-event' && modal.querySelector('.town-story'))
    letterReminder.markSmithViewed(save);
}
function showMarketEvent(npc: MarketCultivator) {
  if (!inMarket || marketScene?.nearbyNpc?.id !== npc.id) return;
  const market = marketEventSource.current;
  if (npc.id === 'market-fellow' && market) {
    const next = structuredClone(save);
    if (market.meetMarketFellow(next)) {
      try {
        writeSave(next, pendingRun);
      } catch {
        if (!saveLock) toast('相逢未能保存，请稍后重新交谈');
        return;
      }
      Object.assign(save, next);
    }
    const fellow = market.marketFellowCharacter(save);
    if (!fellow) return;
    npc = fellow;
  }
  marketNpc = npc;
  panel = 'sect-market-event';
  const render = () => {
    panelFrame(
      npc.name,
      npc.id === 'market-fellow' ? '宗门坊市 · 炉边故人' : '宗门坊市 · 同道往来',
      npc.id === 'market-fellow'
        ? marketEventSource.current!.marketFellowContent(save)
        : marketEventSource.current!.sectMarketEventContent(save, npc, !!pendingRun),
    );
    const chat = modal.querySelector<HTMLElement>('.npc-dialogue');
    if (npc.id !== 'market-fellow' && chat) mountNpcChat(chat, save, npc);
  };
  if (market) {
    render();
    return;
  }
  panelFrame(
    npc.name,
    npc.id === 'market-fellow' ? '宗门坊市 · 炉边故人' : '宗门坊市 · 同道往来',
    '<div id="market-event-loading" role="status"><p class="panel-note">正在展开坊间见闻…</p></div>',
  );
  const host = modal.querySelector<HTMLElement>('#market-event-loading')!;
  const visit = save.mortal.sectMarket?.visit;
  const current = () =>
    host.isConnected &&
    !saveLock &&
    inMarket &&
    panel === 'sect-market-event' &&
    marketNpc === npc &&
    marketScene?.nearbyNpc?.id === npc.id &&
    save.mortal.sectMarket?.visit === visit;
  const load = () => {
    if (!current()) return;
    host.innerHTML = '<p class="panel-note">正在展开坊间见闻…</p>';
    void marketEventSource.load().then(
      () => {
        // 炉边故人的相逢记录与人物信息随坊市包载入，载入后重新走一次完整入口。
        if (!current()) return;
        if (npc.id === 'market-fellow') showMarketEvent(npc);
        else render();
      },
      () => {
        if (!current()) return;
        host.innerHTML = resourceFailureContent('', '坊间见闻暂时无法载入，请重试。');
        host.querySelector<HTMLButtonElement>('[data-resource-retry]')!.onclick = load;
      },
    );
  };
  load();
}
function refreshMarketTrade(selected?: string) {
  if (!marketNpc || panel !== 'sect-market-event' || !marketEventSource.current) return;
  const host = modal.querySelector<HTMLElement>('#sect-market-trade');
  const section = modal.querySelector<HTMLElement>('.panel');
  const scroll = section?.scrollTop ?? 0;
  if (host)
    host.innerHTML = marketEventSource.current.sectMarketTradeContent(
      save,
      marketNpc,
      selected,
      !!pendingRun,
    );
  if (section) section.scrollTop = scroll;
}
function refreshMarketActivities() {
  if (!marketNpc || panel !== 'sect-market-event' || !marketEventSource.current) return;
  const host = modal.querySelector<HTMLElement>('#market-social');
  const section = modal.querySelector<HTMLElement>('.panel');
  const scroll = section?.scrollTop ?? 0;
  const opened = host
    ? [...host.querySelectorAll<HTMLDetailsElement>('details')].map((d) => d.open)
    : [];
  if (host) {
    host.innerHTML = marketEventSource.current.marketSocialContent(save, marketNpc, !!pendingRun);
    host
      .querySelectorAll<HTMLDetailsElement>('details')
      .forEach((d, index) => (d.open = opened[index] ?? false));
  }
  if (section) section.scrollTop = scroll;
}
const ambushFlow = new ModuleSource<typeof import('./market/market-ambush-flow.ts')>((attempt) =>
  attempt
    ? retryModule('market-ambush-flow', 'ambush', attempt)
    : import('./market/market-ambush-flow.ts'),
);
function loadAmbushFlow() {
  return ambushFlow.load();
}
function showMarketAmbush() {
  if (!save.mortal.marketSocial?.ambush || saveLock) return;
  panel = 'market-ambush-loading';
  closeNpcChat();
  panelFrame('山路逢劫', '坊市之外 · 退路未断', '<p>辨清来路，护住行囊…</p>');
  modal.querySelector('[data-action="close"]')?.remove();
  void loadAmbushFlow()
    .then((flow) => {
      if (!saveLock && save.mortal.marketSocial?.ambush && panel === 'market-ambush-loading')
        flow.mountAmbush(shellBindings(), ambushAwaitingContinue);
    })
    .catch(() => {
      if (saveLock || panel !== 'market-ambush-loading') return;
      panel = 'market-ambush-recovery';
      panelFrame(
        '山路逢劫',
        '战斗暂歇',
        resourceFailureContent(
          'market-ambush-recover',
          '遭遇暂时无法载入，战斗保持暂停。',
          '重试载入',
        ),
      );
      modal.querySelector('[data-action="close"]')?.remove();
    });
}
function handleMarketAmbushAction(action: string) {
  if (saveLock || !save.mortal.marketSocial?.ambush) return;
  if (action === 'market-ambush-continue') ambushAwaitingContinue = false;
  if (action === 'market-ambush-recover') {
    showMarketAmbush();
    return;
  }
  void loadAmbushFlow()
    .then((flow) => {
      if (!saveLock && save.mortal.marketSocial?.ambush && !save.pendingReincarnation)
        flow.ambushAction(shellBindings(), action);
    })
    .catch(() => toast('遭遇暂时无法载入，请重试；战况仍然保留'));
}
function finishMarketAmbush(outcome: AmbushOutcome) {
  void loadAmbushFlow().then((flow) => {
    if (!saveLock && save.mortal.marketSocial?.ambush && !save.pendingReincarnation)
      flow.finishAmbush(shellBindings(), outcome);
  });
}
function showAuction() {
  return sceneFlow.showAuction(shellBindings());
}
function refreshAuction(selected = '') {
  const host = modal.querySelector<HTMLElement>('#auction-content');
  if (!host || panel !== 'sect-auction') return;
  const section = modal.querySelector<HTMLElement>('.panel');
  const scroll = section?.scrollTop ?? 0;
  host.innerHTML = marketEventSource.current!.auctionContent(
    save,
    auctionView,
    !!pendingRun,
    auctionKind,
    selected,
  );
  if (section) section.scrollTop = scroll;
}
function showTeaStory() {
  panel = 'tea-story';
  const story = townSource.current!.teaStoryPanel();
  panelFrame(...story);
  void mountTeaStory(modal.querySelector<HTMLElement>('.tea-story')!, save, () => {
    return soundSettings.enableNarration();
  });
}
function syncMortalSave(enter = false) {
  if (save.journeyEnded || save.pendingReincarnation || save.mortal.marketSocial?.ambush)
    return true;
  const changed = commitSaveAction(
    { save, game, settled, pendingRun, saveLock, writeSave, toast },
    (next) => {
      const resolved = enter && resolveActivity(next);
      return syncHumanStories(next) || resolved;
    },
  );
  if (changed === false) return false;
  if (changed && pendingRun) pendingRun = Game.restore(save, pendingRun.snapshot());
  return true;
}
function renderMortal(enter = false) {
  if (!syncMortalSave(enter)) return;
  releaseTownScene();
  const scroll = enter ? 0 : ui.scrollTop;
  if (enter) {
    inMortalWorld = true;
    inTown = false;
    inMarket = false;
    mortalTab = 'town';
    lastMortalTick = performance.now();
    panel = '';
    modal.innerHTML = '';
    clearInput();
    void mobileDisplay.leave();
  }
  document.body.classList.remove('in-game', 'journey-complete', 'immortal-home');
  document.body.classList.add('in-mortal');
  document.body.classList.toggle('in-town', inTown || inMarket);
  ui.innerHTML = inMarket
    ? sectMarketPage(save, fullscreenButton(mobileDisplay.available, mobileDisplay.active))
    : inTown
      ? townPage(save, fullscreenButton(mobileDisplay.available, mobileDisplay.active))
      : mortalPage(save, mortalTab, mortalFilter, pendingRun?.path);
  ui.scrollTop = inTown || inMarket ? 0 : scroll;
  mountTownScene();
  if (lifespanInfo(save).remaining === 0) renderLifespanEnd();
  else if (tribulationDue(save)) renderTribulationPending();
  else if (sectDuesPending(save)) renderSectDues();
  else if (enter) {
    const letters = unreadHumanLetterKeys(save);
    if (letters.some((key) => !shownHumanLetters.has(key))) {
      panel = 'human-journal';
      panelFrame(
        '人间缘簿',
        `故人来信 · ${letters.length} 封未读旧信`,
        humanStoryJournal(save, false),
      );
      letters.forEach((key) => shownHumanLetters.add(key));
    }
  }
  if (!panel && !inTown && !inMarket && ui.querySelector('.mortal-journal.town-story'))
    letterReminder.markSmithViewed(save);
}
function syncMortalChange() {
  resolveActivity(save);
  if (pendingRun) pendingRun = Game.restore(save, pendingRun.snapshot());
  persist();
  renderMortal();
}
function tickMortal(now: number) {
  if (
    !inMortalWorld ||
    (save.mortal.hometown && save.mortal.hometown.stage !== 'departed') ||
    !townClockRunning(
      inTown || inMarket,
      inMarket ? !!marketScene?.ready : !!townScene?.ready,
      !document.hidden,
      document.hasFocus(),
      panel,
    )
  ) {
    lastMortalTick = now;
    return;
  }
  if (now - lastMortalTick < 250) return;
  const elapsed = (now - lastMortalTick) / 1000;
  lastMortalTick = now;
  const changed = advanceMortal(save, elapsed);
  townScene?.refreshResidents(save.age);
  if (sectDuesPending(save)) {
    persist();
    renderSectDues();
    return;
  }
  if (lifespanInfo(save).remaining < 1e-9 || tribulationDue(save)) {
    renderLobby();
    if (tribulationDue(save)) renderTribulationPending();
    else renderLifespanEnd();
    persist();
    return;
  }
  if (changed) {
    syncMortalChange();
    toast(save.mortal.events[0]);
  } else if (now >= nextMortalStatus) {
    const status = document.getElementById('mortal-status');
    if (status) status.innerHTML = mortalStatus(save);
    const townHud = document.getElementById('town-status');
    if (townHud) townHud.innerHTML = townStatus(save);
    nextMortalStatus = now + 1000;
  }
}

function showPanel(name: string) {
  return sceneFlow.showPanel(shellBindings(), name);
}
function rememberPanel(): PanelLocation {
  return sceneFlow.rememberPanel(shellBindings());
}
function restorePanel(location: PanelLocation) {
  return sceneFlow.restorePanel(shellBindings(), location);
}
function panelFrame(title: string, subtitle: string, body: string, wide = false) {
  if (panel) hideLetterReminder();
  if (panel !== 'leaderboard') {
    rankingPanel?.destroy();
    rankingPanel = null;
  }
  return sceneFlow.panelFrame(shellBindings(), title, subtitle, body, wide);
}
async function renderJourneyCard() {
  if (
    panel === 'chronicle' ||
    panel === 'lifespan-farewell' ||
    panel === 'tribulation-farewell' ||
    panel === 'ambush-farewell' ||
    panel === 'extreme-farewell' ||
    panel === 'epilogue'
  ) {
    journeyCardReturn = panel;
    journeyCardReturnLocation = panel === 'chronicle' ? rememberPanel() : null;
  }
  panel = 'journey-card';
  await journeyCardPanel.show(
    save,
    journeyCardReturn === 'lifespan-farewell'
      ? 'lifespan'
      : journeyCardReturn === 'tribulation-farewell'
        ? 'tribulation'
        : journeyCardReturn === 'ambush-farewell'
          ? 'ambush'
          : journeyCardReturn === 'extreme-farewell'
            ? 'extreme'
            : undefined,
  );
}
let lastChronicleUnread = false;
function syncChronicleIndicators(force = true) {
  if (!force && lastChronicleUnread === chronicleSource.unread) return;
  lastChronicleUnread = chronicleSource.unread;
  document.querySelectorAll<HTMLElement>('[data-action="chronicle"]').forEach((entry) => {
    entry.toggleAttribute('data-unread-achievement', chronicleSource.unread);
    if (chronicleSource.unread) entry.setAttribute('aria-description', '有新成就');
    else entry.removeAttribute('aria-description');
  });
}
function renderPanel() {
  if (panel === 'leaderboard') {
    renderRanking();
    return;
  }
  sceneFlow.renderPanel(shellBindings());
  if (panel === 'settings' && rankingEnabled() && save.factsTampered && !rankingTestCheck) {
    const epoch = rankingEpoch;
    void getRankingTestAccess().then(() => {
      if (panel === 'settings' && epoch === rankingEpoch && !saveLock) renderPanel();
    });
  }
  if (panel === 'chronicle' && rankingEnabled()) {
    const score = modal.querySelector('.chronicle-score');
    if (score && !score.querySelector('[data-leaderboard-link]'))
      score.insertAdjacentHTML(
        'beforeend',
        '<a class="secondary-button leaderboard-settings-link" data-leaderboard-link href="https://xiuxian.011203.xyz/leaderboard/" target="_blank" rel="noopener">查看万魂幡 ↗</a>',
      );
  }
  if (panel === 'chronicle' && modal.querySelector('.chronicle-achievements'))
    chronicleSource.markRead();
  syncChronicleIndicators();
}
function rankingEnabled() {
  return rankingPreference.enabled && leaderboardAvailable();
}
function getRankingTestAccess(refresh = false): Promise<boolean> {
  if (!refresh && rankingTestCheck) return rankingTestCheck;
  const epoch = rankingEpoch;
  const pending = debugAccess(NPC_AI_BASE).then((access) => {
    const allowed = access === 'enabled';
    if (epoch === rankingEpoch && rankingTestCheck === pending) rankingTestAllowed = allowed;
    return allowed;
  });
  rankingTestCheck = pending;
  return pending;
}
function rankingBlocked() {
  return save.factsTampered && !rankingTestAllowed;
}
function showRankingUnavailable(blocked = rankingBlocked()) {
  if (
    !rankingEnabled() ||
    saveLock ||
    game ||
    pendingRun ||
    (!panel.endsWith('-farewell') && panel !== 'epilogue-reincarnate')
  )
    return;
  const host = modal.querySelector('.panel');
  if (!host || host.querySelector('[data-ranking-offer], [data-ranking-unavailable]')) return;
  host.insertAdjacentHTML('beforeend', leaderboardUnavailableContent(blocked));
}
function clearRanking() {
  rankingEpoch++;
  rankingOffer?.clear();
  rankingOffer = null;
  rankingPanel?.destroy();
  rankingPanel = null;
  rankingQueuedSeed = null;
  rankingLoadFailedSeed = null;
  rankingTestAllowed = false;
  rankingTestCheck = null;
  if (toastElement.hasAttribute('data-ranking')) {
    toastElement.classList.remove('visible');
    toastElement.removeAttribute('data-ranking');
  }
  document
    .querySelectorAll('[data-ranking-offer], [data-ranking-unavailable]')
    .forEach((item) => item.remove());
}
function queueRanking() {
  if (!rankingEnabled() || saveLock || (!save.pendingReincarnation && !save.journeyEnded)) return;
  const epoch = rankingEpoch;
  const seed = save.medicine.recipeSeed;
  const current = () =>
    epoch === rankingEpoch && seed === save.medicine.recipeSeed && rankingEnabled() && !saveLock;
  if (rankingBlocked()) {
    void getRankingTestAccess().then((allowed) => {
      if (!current()) return;
      if (allowed) {
        modal.querySelector('[data-ranking-unavailable]')?.remove();
        queueRanking();
      } else showRankingUnavailable(true);
    });
    return;
  }
  if (rankingLoadFailedSeed === seed) {
    showRankingUnavailable(false);
    return;
  }
  if (rankingOffer || rankingQueuedSeed === seed) return;
  rankingQueuedSeed = seed;
  void rankingSource
    .load()
    .then((module) => {
      if (current() && !rankingBlocked())
        rankingOffer ??= new module.LeaderboardOffer(
          rankingEnabled,
          undefined,
          undefined,
          undefined,
          undefined,
          () => rankingTestAllowed,
        );
    })
    .catch(() => {
      if (current()) {
        rankingLoadFailedSeed = seed;
        showRankingUnavailable(false);
      }
    });
}
function rankingReady() {
  if (
    !rankingEnabled() ||
    rankingBlocked() ||
    game ||
    pendingRun ||
    saveLock ||
    sceneLoading ||
    inMortalWorld ||
    document.hidden ||
    toastElement.classList.contains('visible') ||
    guideSource.current?.tourActive ||
    marketEventSource.current?.treasureTrialSource.active
  )
    return false;
  return panel.endsWith('-farewell') || panel === 'epilogue-reincarnate';
}
function showRankingOffer(notify = true) {
  if (rankingBlocked()) return;
  const host = modal.querySelector('.panel');
  if (!host || host.querySelector('[data-ranking-offer]')) return;
  host.querySelector('[data-ranking-unavailable]')?.remove();
  rankingSource.current?.showOffer(host, notify ? toast : undefined);
  if (notify) toastElement.setAttribute('data-ranking', '');
}
function closeRanking() {
  rankingPanel?.destroy();
  rankingPanel = null;
  const previous = rankingReturn;
  rankingReturn = null;
  modal.innerHTML = '';
  panel = previous?.name ?? '';
  if (panel.endsWith('-farewell') && save.pendingReincarnation)
    renderJourneyFarewell(save.pendingReincarnation);
  else if (panel === 'epilogue-reincarnate') {
    panelFrame(...epilogueReincarnatePanel(save));
    rankingSource.current?.restoreInheritance(modal, save, rankingInheritance, previous?.scroll);
  } else if (previous) restorePanel(previous);
  rankingInheritance = null;
  if (
    (panel.endsWith('-farewell') || panel === 'epilogue-reincarnate') &&
    rankingOffer?.canSign(save)
  )
    showRankingOffer(false);
}
function renderRanking() {
  rankingPanel?.destroy();
  rankingPanel = null;
  if (!rankingEnabled()) {
    closeRanking();
    return;
  }
  panelFrame(
    '万魂幡',
    '此世道果 · 署名入榜',
    '<div data-ranking-host><p class="panel-note" role="status">正在读取榜单…</p></div>',
  );
  const host = modal.querySelector<HTMLElement>('[data-ranking-host]')!;
  const epoch = rankingEpoch;
  const seed = save.medicine.recipeSeed;
  const current = () =>
    host.isConnected &&
    panel === 'leaderboard' &&
    !saveLock &&
    !game &&
    rankingEnabled() &&
    epoch === rankingEpoch &&
    seed === save.medicine.recipeSeed;
  const load = () => {
    if (!current()) return;
    void rankingSource
      .load()
      .then((module) => {
        if (!current()) return;
        rankingPanel = new module.LeaderboardPanel(host, {
          isCurrent: current,
          enabled: rankingEnabled,
          eligibleFacts: () =>
            pendingRun || rankingBlocked() ? null : module.extractLeaderboardFacts(save),
          blockedReason: () => (rankingBlocked() ? TAMPERED_LEADERBOARD_MESSAGE : ''),
          beforeSubmit: async () => {
            if (!current()) return false;
            if (!save.factsTampered) return true;
            const allowed = await getRankingTestAccess(true);
            return current() && allowed;
          },
          score: () => module.journeyScore(save).total,
          onClose: closeRanking,
          onSaved: () => {
            rankingOffer?.complete();
            document.querySelectorAll('[data-ranking-offer]').forEach((item) => item.remove());
          },
        });
        void rankingPanel.load();
      })
      .catch(() => {
        if (!current()) return;
        host.innerHTML =
          '<p class="panel-note">榜单暂时无法展开，可先保存此世存档。</p><div class="save-actions"><button class="secondary-button" data-action="export-save">保存此世存档</button><button class="secondary-button" data-ranking-retry>重试</button></div>';
        host.querySelector<HTMLButtonElement>('[data-ranking-retry]')!.onclick = load;
      });
  };
  load();
}
function renderHud() {
  return sceneFlow.renderHud(shellBindings());
}

function updateHud() {
  refreshHudMode();
  return sceneFlow.updateHud(shellBindings());
}

function renderChoices() {
  return sceneFlow.renderChoices(shellBindings());
}
function renderPause() {
  return sceneFlow.renderPause(shellBindings());
}
function gameEvent(name: string) {
  return sceneFlow.gameEvent(shellBindings(), name);
}

function finishRun() {
  if (isExtremeLife(save) && game?.state === 'lost') {
    beginJourneyFarewell('extreme');
    return;
  }
  if (game?.tribulation) {
    if (game.state === 'won') finishTribulation();
    else if (game.state === 'lost') renderTribulationForfeit();
    return;
  }
  if (!game || settled || (game.state !== 'won' && game.state !== 'lost')) return;
  if (game.expired) {
    renderLifespanEnd();
    return;
  }
  clearInterval(adTimer);
  adReadyAt = 0;
  adWatched = false;
  adClaimReport = null;
  const next = structuredClone(save);
  const result = settleRun(next, {
    stage: game.stage,
    difficulty: game.difficulty,
    kills: game.kills,
    time: game.time,
    victory: game.state === 'won',
    iron: game.iron,
    level: game.level,
    creditedCultivation: game.creditedCultivation,
    combatCultivation: game.combatCultivation,
    spiritRoot: game.spiritRoot,
    path: game.path,
    startedImmortal: game.startedImmortal,
    loot: game.loot,
  });
  syncHumanStories(next);
  try {
    writeSave(next, null);
  } catch {
    if (!saveLock) {
      settlementRetryAt = performance.now() + 1500;
      panel = 'settlement-retry';
      panelFrame(
        '此行未结',
        '收拢行囊',
        '<p>此行收获暂时未能保存，正在重试。请暂留此页。</p><button class="primary-button" data-action="finish-run">重试保存收获</button>',
      );
      modal.querySelector('.panel-close')?.remove();
    }
    return;
  }
  settlementRetryAt = 0;
  panel = '';
  Object.assign(save, next);
  settled = true;
  rewards = result;
  trackRunEnd(game.state === 'won' ? 'won' : abandonConfirm ? 'abandon' : 'lost', game);
  if (game.state === 'won') {
    selectedStage = Math.min(STAGES.length - 1, game.stage + 1);
    // 结算时预载，返回首页已选中下一境；失败时由正式入场流程提供重试。
    void renderer
      .prepareScene(
        selectedStage,
        false,
        [],
        () => {},
        save.completed.includes(FINAL_TRIAL_STAGE) ? ['/assets/qinglan-prologue.webp'] : [],
      )
      .catch(() => {});
    renderVictory();
  } else renderResult();
}
function renderVictory() {
  return sceneFlow.renderVictory(shellBindings());
}
function renderDeath() {
  if (!game || game.state !== 'lost' || settled) return;
  if (isExtremeLife(save)) {
    beginJourneyFarewell('extreme');
    return;
  }
  if (game.expired) {
    renderLifespanEnd();
    return;
  }
  if (game.revivesUsed >= MAX_REVIVES) {
    finishRun();
    return;
  }
  panel = 'death';
  modal.innerHTML = deathModal(game);
  modal.querySelector<HTMLButtonElement>('button')?.focus();
}
function renderEndlessResult(replay = false) {
  if (!game?.endless) return;
  const record = {
    round: game.endlessRound,
    seconds: game.time,
    bosses: game.endlessBosses,
    at: Date.now(),
    start: game.endlessStart,
  };
  const key = `${record.round}|${Math.floor(record.seconds)}|${record.bosses}|${record.start ?? 1}`;
  if (!replay || key !== endlessResultKey) {
    endlessResultKey = key;
    endlessResultSeq++;
    endlessUploadState = null;
  }
  const seq = endlessResultSeq;
  const best = readEndlessBest(save);
  const isNew = betterEndless(record, best);
  if (isNew) {
    writeEndlessBest(save, record);
    persist();
  }
  const shown = isNew || !best ? record : best;
  const started = (shown.start ?? 1) > 1 ? ` · 自第 ${shown.start} 轮起` : '';
  const board = rankingEnabled();
  panel = 'endless-result';
  modal.innerHTML = `<div class="modal-backdrop"><section class="result-panel" role="dialog" aria-modal="true" aria-label="劫海试剑结算"><div class="eyebrow">劫海试剑</div><h2>剑止于此</h2><p>到达第 ${record.round} 轮 · 坚持 ${formatTime(record.seconds)} · 击败妖王 ${record.bosses} 位${(record.start ?? 1) > 1 ? ` · 自第 ${record.start} 轮起` : ''}</p>${fatalHitLine(game)}${isNew ? '<p class="boss-reward">新纪录</p>' : ''}<p class="panel-note">本机最佳 · 第 ${shown.round} 轮 · ${formatTime(shown.seconds)} · ${shown.bosses} 位妖王${started}</p><details class="disclosure settlement-details"><summary>伤害与承伤明细</summary>${damageReport(game)}${damageTakenReport(game)}</details><div class="result-actions"><button class="primary-button" data-action="endless-retry">再试一次</button>${board ? '<button class="secondary-button" data-action="endless-board">劫海榜</button>' : ''}<button class="secondary-button" data-action="endless-exit">返回</button></div></section></div>`;
  if (board && endlessUploadState?.seq === seq)
    setEndlessResultNote(key, seq, endlessUploadState.text);
  if (board) {
    void endlessBoardSource.load().then(
      (module) => {
        if (panel !== 'endless-result' || endlessResultSeq !== seq) return;
        uploadEndlessRecord(module, record, key, seq);
      },
      () => {
        if (panel !== 'endless-result' || endlessResultSeq !== seq) return;
        endlessUploadState = { seq, key, text: '劫海榜暂未更新，下次结算时会再试。' };
        setEndlessResultNote(key, seq, endlessUploadState.text);
      },
    );
  }
  modal.querySelector<HTMLButtonElement>('button')?.focus({ preventScroll: true });
}
function setEndlessResultNote(key: string, seq: number, text: string) {
  if (panel !== 'endless-result' || endlessResultKey !== key || endlessResultSeq !== seq) return;
  const existing = modal.querySelector<HTMLElement>('[data-endless-board-note]');
  if (!text) {
    existing?.remove();
    return;
  }
  if (existing) {
    existing.textContent = text;
    return;
  }
  const best = modal.querySelector<HTMLElement>('.result-panel .panel-note');
  if (!best) return;
  const note = document.createElement('p');
  note.className = 'panel-note';
  note.dataset.endlessBoardNote = '';
  note.textContent = text;
  best.after(note);
}
function uploadEndlessRecord(
  module: EndlessBoardModule,
  record: { round: number; seconds: number; bosses: number; at: number; start?: number },
  key: string,
  seq: number,
) {
  if (endlessUploadState?.seq === seq && endlessUploadState.key === key) {
    setEndlessResultNote(key, seq, endlessUploadState.text);
    return;
  }
  const plan = module.endlessUploadPlan({
    tampered: save.factsTampered,
    named: module.hasEndlessName(),
    record,
    uploaded: module.readEndlessUploaded(),
  });
  if (plan === 'tampered') {
    endlessUploadState = { seq, key, text: '此存档未通过完整性校验，劫海成绩不上榜。' };
    setEndlessResultNote(key, seq, endlessUploadState.text);
    return;
  }
  if (plan === 'unnamed') {
    endlessUploadState = { seq, key, text: '留名万魂幡后，劫海成绩将自动上榜。' };
    setEndlessResultNote(key, seq, endlessUploadState.text);
    return;
  }
  if (plan === 'skip') {
    endlessUploadState = { seq, key, text: '' };
    setEndlessResultNote(key, seq, '');
    return;
  }
  endlessUploadState = { seq, key, text: '正在记入劫海榜…' };
  setEndlessResultNote(key, seq, endlessUploadState.text);
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 10000);
  void module.submitEndlessRecord(record, controller.signal).then(
    (result) => {
      window.clearTimeout(timer);
      module.rememberEndlessUploaded(record);
      if (endlessUploadState?.seq !== seq) return;
      endlessUploadState = {
        seq,
        key,
        text:
          result.status === 'saved'
            ? result.ahead < 100
              ? `已记入劫海榜 · 第 ${result.ahead + 1} 名`
              : '已记入劫海榜 · 未入前百'
            : '',
      };
      setEndlessResultNote(key, seq, endlessUploadState.text);
    },
    (error) => {
      window.clearTimeout(timer);
      if (endlessUploadState?.seq !== seq) return;
      endlessUploadState = {
        seq,
        key,
        text:
          (error as { code?: string } | null)?.code === 'unnamed'
            ? '留名万魂幡后，劫海成绩将自动上榜。'
            : '劫海榜暂未更新，下次结算时会再试。',
      };
      setEndlessResultNote(key, seq, endlessUploadState.text);
    },
  );
}
function openEndlessBoard(from: string) {
  if (!rankingEnabled() || (from !== 'endless' && from !== 'endless-result')) return;
  endlessBoardReturn = {
    panel: from,
    location: from === 'endless' ? rememberPanel() : null,
  };
  panel = 'endless-board';
  renderEndlessBoard();
}
function closeEndlessBoard() {
  const back = endlessBoardReturn;
  endlessBoardReturn = null;
  endlessBoardEpoch++;
  if (back?.panel === 'endless') {
    panel = 'endless';
    if (back.location) restorePanel(back.location);
    else renderPanel();
    return;
  }
  if (back?.panel === 'endless-result') {
    renderEndlessResult(true);
    return;
  }
  panel = '';
  modal.innerHTML = '';
  renderLobby();
}
function renderEndlessBoard() {
  const epoch = ++endlessBoardEpoch;
  panelFrame(
    '劫海榜',
    '劫海试剑 · 前一百名',
    '<div data-endless-board-host><p class="panel-note" role="status">正在读取榜单…</p></div>',
  );
  const host = modal.querySelector<HTMLElement>('[data-endless-board-host]')!;
  const current = () =>
    host.isConnected && panel === 'endless-board' && epoch === endlessBoardEpoch;
  const fail = () => {
    if (!current()) return;
    host.innerHTML =
      '<p class="panel-note">榜单暂不可用，请重试。</p><button class="secondary-button endless-board-refresh" data-action="endless-board-refresh">刷新</button>';
  };
  host.innerHTML = '<p class="panel-note" role="status">正在读取榜单…</p>';
  void endlessBoardSource.load().then((module) => {
    if (!current()) return;
    void module.readEndlessBoard().then((board) => {
      if (current()) renderEndlessBoardList(host, board);
    }, fail);
  }, fail);
}
function renderEndlessBoardList(host: HTMLElement, board: EndlessBoard) {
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
function showReviveAd() {
  return sceneFlow.showReviveAd(shellBindings());
}
// 广告是否已完整播放：真实 SDK 由观看回调置位，占位模式按倒计时完成判定。
function adCompleted() {
  return !isExtremeLife(save) && (adWatched || (adReadyAt !== 0 && Date.now() >= adReadyAt));
}

// 真实 SDK 看过广告后的统一入口：解锁当前进程中的奖励按钮。
function markAdWatched(action: string, label: string) {
  return sceneFlow.markAdWatched(shellBindings(), action, label);
}

// 三个广告位的公共启动：能用 provider 就由 provider 播放，任何原因不可用（装死沉默也算）都回退占位倒计时。
function startAdWatch(action: string, label: string, placement: AdPlacement) {
  return sceneFlow.startAdWatch(shellBindings(), action, label, placement);
}

function startAdCountdown(action: string, label: string) {
  return sceneFlow.startAdCountdown(shellBindings(), action, label);
}
function refreshAdCountdown(action: string, label: string) {
  return sceneFlow.refreshAdCountdown(shellBindings(), action, label);
}
function renderRootPicker() {
  return sceneFlow.renderRootPicker(shellBindings());
}
function rememberRewardReturn() {
  return sceneFlow.rememberRewardReturn(shellBindings());
}
function renderSectDues() {
  if (!sectDuesPending(save)) return;
  panel = 'sect-dues';
  modal.innerHTML = sectDuesModal(save);
  modal.querySelector<HTMLButtonElement>('button')?.focus();
}
function showSuppliesShortage(stones: number, iron: number) {
  return sceneFlow.showSuppliesShortage(shellBindings(), stones, iron);
}
function showRewardAd(kind: 'root' | 'supplies') {
  return sceneFlow.showRewardAd(shellBindings(), kind);
}
function closeRewardAd() {
  return sceneFlow.closeRewardAd(shellBindings());
}
function renderResult() {
  return sceneFlow.renderResult(shellBindings());
}
function ensureScene(
  stage: number,
  next: () => void,
  run?: Game | null,
  tribulation = false,
  combat = false,
  extraTerrains = false,
) {
  return sceneFlow.ensureScene(
    shellBindings(),
    stage,
    next,
    run,
    tribulation,
    combat,
    extraTerrains,
  );
}
function startRun(replacePending = false) {
  return sceneFlow.startRun(shellBindings(), replacePending);
}
function restoreRun() {
  return sceneFlow.restoreRun(shellBindings());
}
function returnLobby() {
  return sceneFlow.returnLobby(shellBindings());
}
function rootRevealContent() {
  return rootRevealBody(save);
}
function refreshRootReveal() {
  const content = modal.querySelector<HTMLElement>('.root-reveal-layout');
  const section = modal.querySelector<HTMLElement>('.root-reveal-panel');
  if (!content || !section) return false;
  const scrollTop = section.scrollTop;
  content.innerHTML = rootRevealContent();
  section.scrollTop = scrollTop;
  return true;
}
function renderRootReveal(previousLife = '前尘已散，新一世从十五岁启程。', firstLife = false) {
  panel = 'root-reveal';
  ui.inert = true;

  panelFrame(
    ...rootRevealPanel(
      save,
      previousLife,
      firstLife,
      rootRevealContent(),
      lifeModeChoice(save.lifeMode),
    ),
  );
  modal.querySelector('[data-action="close"]')?.remove();
  const section = modal.querySelector<HTMLElement>('.panel')!;
  section.classList.add('root-reveal-panel');
  section.scrollTop = 0;
  section.tabIndex = -1;
  section.focus({ preventScroll: true });
}
function trackRunEnd(result: 'won' | 'lost' | 'abandon' | 'quit', game: Game) {
  telemetry.track({
    type: 'run-end',
    ...lifeStats(),
    stage: game.stage,
    difficulty: game.difficulty,
    ...(result === 'quit' && game.tribulation ? { tribulation: game.tribulation } : {}),
    result,
    seconds: Math.round(game.time),
    level: game.level,
    kills: game.kills,
  });
  telemetry.flush();
}
function lifeStats() {
  return {
    realm: realmInfo(save.cultivation, save.completed.includes(FINAL_TRIAL_STAGE)).step,
    stage: save.unlocked,
    runs: save.runs,
    age: Math.round(save.age),
    root: save.spiritRoot,
    path: save.path,
  } satisfies Partial<TelemetryEvent>;
}
function trackReincarnation(
  result: 'lifespan' | 'tribulation' | 'ambush' | 'extreme' | 'epilogue' | 'manual',
  previous = lifeStats(),
) {
  telemetry.track({ type: 'reincarnate', result, ...previous });
  telemetry.flush();
}
function resetLifetime(
  previousLife?: string,
  revisitHometown: boolean | 'full' = false,
  inheritance: BirthInheritance | null = null,
  successor = false,
) {
  const rerolling = panel === 'root-reveal' && !revisitHometown;
  const root = rollSpiritRoot();
  const { sound: soundEnabled, volume, prologueSeen, hometownSeen, autoplayBuild } = save;
  const next = Object.assign(freshSave(root, rootElementsFor(root), 'orthodox'), {
    sound: soundEnabled,
    volume,
    prologueSeen,
    hometownSeen,
    autoplayBuild: structuredClone(autoplayBuild),
  });
  next.lifeMode = rerolling ? save.lifeMode : 'normal';
  applyBirthInheritance(next, inheritance);
  if (successor)
    recordChronicle(
      next,
      '承缘启程',
      '渡口的修士已证长生，离界而去。十五岁的少年循着他的指引，接续问道之路。',
      'immortal-successor',
    );
  if (successor && revisitHometown === true) {
    next.prologueSeen = true;
    next.hometownSeen = true;
  } else if (revisitHometown === 'full') {
    next.prologueSeen = false;
    next.hometownSeen = false;
  } else if (!revisitHometown) {
    next.prologueSeen = true;
    departHometown(next);
  }
  try {
    writeSave(next, null, true);
  } catch {
    if (!saveLock) toast('轮回尚未保存，旧世进度保留，请重试');
    return false;
  }
  resetEndlessForNewLife(next);
  if (rerolling) retargetPendingFirstTour(save.medicine.recipeSeed, next.medicine.recipeSeed);
  Object.assign(save, next);
  shownHumanLetters.clear();
  clearInterval(adTimer);
  window.clearTimeout(victoryTimer);
  adReadyAt = 0;
  adWatchEpoch++;
  adClaimReport = null;
  rewardAd = null;
  pendingImport = null;
  clearInput();
  ambushScene?.destroy();
  ambushScene = null;
  game = pendingRun = null;
  nextConfirmUntil = 0;
  nextConfirmArmedAt = 0;
  rewards = null;
  gameAudio.sync();
  selectedStage = 0;
  difficulty = minimumDifficulty(save);
  selectedTreasure = save.starter;
  schoolFilter = 'all';
  bookTab = 'treasures';
  if (saveLock) return true;
  if (rerolling && refreshRootReveal()) return true;
  panel = '';
  modal.innerHTML = '';
  ui.inert = false;
  renderLobby();
  if (!save.prologueSeen) renderPrologue();
  if (previousLife && !successor) toast(previousLife);
  return true;
}
function renderTribulationPending() {
  if (game) {
    game.pause();
    previousState = game.state;
  }
  clearInput();
  panel = 'tribulation-pending';

  panelFrame(...tribulationPendingPanel(save, assetsReady, !!pendingRun?.tribulation));
  modal.querySelector('[data-action="close"]')?.remove();
}
function beginTribulation() {
  return sceneFlow.beginTribulation(shellBindings());
}
function renderTribulationForfeit() {
  if (game) {
    game.pause();
    previousState = game.state;
  }
  clearInput();
  panel = 'tribulation-forfeit';

  panelFrame(...tribulationForfeitPanel(game));
  modal.querySelector('[data-action="close"]')?.remove();
}
function finishTribulation() {
  return sceneFlow.finishTribulation(shellBindings());
}
function endLifetime() {
  const life = lifespanInfo(save);
  const realm = realmInfo(save.cultivation, save.completed.includes(FINAL_TRIAL_STAGE)).name;
  return resetLifetime(
    `前世止于${realm}，享年 ${life.age.toFixed(1)} 年。尘缘已了，今世从十五岁再启仙途。`,
  );
}
function renderJourneyFarewell(reason: NonNullable<SaveData['pendingReincarnation']>) {
  battleHud.reset();
  clearInput();
  panel = `${reason}-farewell`;

  panelFrame(...journeyFarewellPanel(reason));
  modal.querySelector('[data-action="close"]')?.remove();
  queueRanking();
}
function beginJourneyFarewell(reason: NonNullable<SaveData['pendingReincarnation']>) {
  if (reason === 'ambush' && save.mortal.marketSocial?.ambush?.snapshot.outcome !== 'defeat')
    return;
  const ended = structuredClone(save);
  if (reason === 'extreme') {
    if (!endExtremeLife(ended, 'defeat') && ended.pendingReincarnation !== 'extreme') return;
    reason = ended.pendingReincarnation!;
  } else ended.pendingReincarnation = reason;
  ended.autoplay = false;
  ended.tribulationReturn = null;
  try {
    writeSave(ended, null);
  } catch {
    if (!saveLock && (reason === 'extreme' || (reason === 'lifespan' && isExtremeLife(save)))) {
      game?.pause();
      clearInput();
      panel = 'extreme-death-retry';
      panelFrame(
        '此世已止',
        '正在记下这一程',
        '<p>未能保存本世落幕，请释放存储空间后重试。</p><button class="primary-button" data-action="finish-run">重试保存</button>',
      );
      modal.querySelector('[data-action="close"]')?.remove();
    } else if (!saveLock) toast('浏览器无法保存本世落幕，请释放存储空间后重试');
    return;
  }
  Object.assign(save, ended);
  game = pendingRun = null;
  nextConfirmUntil = 0;
  nextConfirmArmedAt = 0;
  ambushScene?.destroy();
  ambushScene = null;
  leaveTown();
  inMortalWorld = false;
  settled = false;
  renderJourneyFarewell(reason);
}
function renderLifespanEnd() {
  clearInput();
  panel = 'lifespan-ended';

  panelFrame(...lifespanEndPanel(save));
  modal.querySelector('[data-action="close"]')?.remove();
}
function showLifespanAd() {
  return sceneFlow.showLifespanAd(shellBindings());
}
function clearInput() {
  clickDestination = null;
  keys.clear();
  touchInput = { x: 0, y: 0 };
  pointer = null;
  joystick.classList.remove('active');
  if (game) game.input = { x: 0, y: 0 };
}
function shellBindings(): ActionShell {
  // 同一组实时绑定供事件、HUD 和场景共用，避免高频重建 getter 闭包。
  const bindings = shellBindings as typeof shellBindings & { cached?: ActionShell };
  // prettier-ignore
  return (bindings.cached ??= {
    get ELEMENTS() { return ELEMENTS; },
    get FINAL_TRIAL_STAGE() { return FINAL_TRIAL_STAGE; },
    get Game() { return Game; },
    get HOMETOWN_START() { return HOMETOWN_START; },
    get HUMAN_STORIES() { return HUMAN_STORIES; },
    get SPIRIT_ROOTS() { return SPIRIT_ROOTS; },
    get STAGES() { return STAGES; },
    get abandonConfirm() { return abandonConfirm; },
    set abandonConfirm(next) { abandonConfirm = next; },
    get nextConfirmUntil() { return nextConfirmUntil; },
    set nextConfirmUntil(next) { nextConfirmUntil = next; },
    get nextConfirmArmedAt() { return nextConfirmArmedAt; },
    set nextConfirmArmedAt(next) { nextConfirmArmedAt = next; },
    get acceptHometownRoot() { return acceptHometownRoot; },
    get adCompleted() { return adCompleted; },
    get adElements() { return adElements; },
    set adElements(next) { adElements = next; },
    get adWatchEpoch() { return adWatchEpoch; },
    set adWatchEpoch(next) { adWatchEpoch = next; },
    get adReadyAt() { return adReadyAt; },
    set adReadyAt(next) { adReadyAt = next; },
    get adRoot() { return adRoot; },
    set adRoot(next) { adRoot = next; },
    get adSupplies() { return adSupplies; },
    get adTimer() { return adTimer; },
    set adTimer(next) { adTimer = next; },
    get aiChoiceTime() { return aiChoiceTime; },
    set aiChoiceTime(next) { aiChoiceTime = next; },
    get alignStarterWithPath() { return alignStarterWithPath; },
    get allowsSchool() { return allowsSchool; },
    get ambushScene() { return ambushScene; },
    set ambushScene(next) { ambushScene = next; },
    get assetsReady() { return assetsReady; },
    set assetsReady(next) { assetsReady = next; },
    get attuneSpiritRoot() { return attuneSpiritRoot; },
    get auctionKind() { return auctionKind; },
    set auctionKind(next) { auctionKind = next; },
    get auctionResult() { return marketEventSource.current!.auctionResult; },
    get auctionView() { return auctionView; },
    set auctionView(next) { auctionView = next; },
    get beginJourneyFarewell() { return beginJourneyFarewell; },
    get beginSectMarketVisit() { return beginSectMarketVisit; },
    get beginTribulation() { return beginTribulation; },
    get bestiaryDifficulty() { return bestiaryDifficulty; },
    set bestiaryDifficulty(next) { bestiaryDifficulty = next; },
    get bestiaryStage() { return bestiaryStage; },
    set bestiaryStage(next) { bestiaryStage = next; },
    get bookTab() { return bookTab; },
    set bookTab(next) { bookTab = next; },
    get catalogTreasures() { return catalogTreasures; },
    get chooseHumanStory() { return chooseHumanStory; },
    get chooseMarketFellow() { return marketEventSource.current!.chooseMarketFellow; },
    get chooseSmithStory() { return chooseSmithStory; },
    get clearInput() { return clearInput; },
    get clearInterval() { return clearInterval.bind(globalThis); },
    get closeNpcChat() { return closeNpcChat; },
    get closeRewardAd() { return closeRewardAd; },
    get damagePanel() { return damagePanel; },
    get difficulty() { return difficulty; },
    set difficulty(next) { difficulty = next; },
    get endlessWeapons() { return endlessWeapons; },
    set endlessWeapons(next) { endlessWeapons = next; },
    get endlessPassives() { return endlessPassives; },
    set endlessPassives(next) { endlessPassives = next; },
    get endlessStart() { return endlessStart; },
    set endlessStart(next) { endlessStart = next; },
    get endlessResetConfirm() { return endlessResetConfirm; },
    set endlessResetConfirm(next) { endlessResetConfirm = next; },
    get document() { return document; },
    get downloadJson() { return downloadJson; },
    get endLifetime() { return endLifetime; },
    get ensureScene() { return ensureScene; },
    get enterImmortalGate() { return enterImmortalGate; },
    get enterTownVisit() { return enterTownVisit; },
    get epilogueReincarnatePanel() { return epilogueReincarnatePanel; },
    get exchangeSectMedicine() { return exchangeSectMedicine; },
    get executeAuctionTrade() { return marketEventSource.current!.executeAuctionTrade; },
    get executeMarketSocial() { return marketEventSource.current!.executeMarketSocial; },
    get executeMortalAction() { return executeMortalAction; },
    get exportSave() { return exportSave; },
    get extendLifespan() { return extendLifespan; },
    get finishDeparture() { return finishDeparture; },
    get finishMarketAmbush() { return finishMarketAmbush; },
    get finishRun() { return finishRun; },
    get forgeTreasure() { return marketEventSource.current!.forgeTreasure; },
    get freshTownPopulation() { return freshTownPopulation; },
    get game() { return game; },
    set game(next) {
      game = next;
      quitTracked = false;
      nextConfirmUntil = 0;
      nextConfirmArmedAt = 0;
    },
    get gameAudio() { return gameAudio; },
    get guideReturn() { return guideReturn; },
    set guideReturn(next) { guideReturn = next; },
    get guideTab() { return guideTab; },
    set guideTab(next) { guideTab = next; },
    get handleAction() { return handleAction; },
    get handleMarketAmbushAction() { return handleMarketAmbushAction; },
    get hometownLetterContent() { return hometownLetterContent; },
    get humanStoryContent() { return humanStoryContent; },
    get immortalGatePanel() { return immortalGatePanel; },
    get inMarket() { return inMarket; },
    set inMarket(next) { inMarket = next; },
    get inMortalWorld() { return inMortalWorld; },
    set inMortalWorld(next) { inMortalWorld = next; },
    get inTown() { return inTown; },
    set inTown(next) { inTown = next; },
    get isCultivationPath() { return isCultivationPath; },
    get isHumanStoryId() { return isHumanStoryId; },
    get isImmortalSuccessor() { return isImmortalSuccessor; },
    get ironMarketContent() { return ironMarketContent; },
    get isMarketCultivatorId() { return isMarketCultivatorId; },
    get journeyCardPanel() { return journeyCardPanel; },
    get journeyCardReturn() { return journeyCardReturn; },
    get journeyCardReturnLocation() { return journeyCardReturnLocation; },
    set journeyCardReturnLocation(next) { journeyCardReturnLocation = next; },
    get lastFrame() { return lastFrame; },
    set lastFrame(next) { lastFrame = next; },
    get lastMortalTick() { return lastMortalTick; },
    set lastMortalTick(next) { lastMortalTick = next; },
    get leaveTown() { return leaveTown; },
    get lifeStats() { return lifeStats; },
    get lifespanInfo() { return lifespanInfo; },
    get marketEventSource() { return marketEventSource; },
    get townSource() { return townSource; },
    get marketNpc() { return marketNpc; },
    set marketNpc(next) { marketNpc = next; },
    get marketScene() { return marketScene; },
    set marketScene(next) { marketScene = next; },
    get medicinePanel() { return medicinePanel; },
    get mobileDisplay() { return mobileDisplay; },
    get modal() { return modal; },
    get mortalFilter() { return mortalFilter; },
    set mortalFilter(next) { mortalFilter = next; },
    get mortalTab() { return mortalTab; },
    set mortalTab(next) { mortalTab = next; },
    get mortalTabContent() { return mortalTabContent; },
    get nextAiMove() { return nextAiMove; },
    set nextAiMove(next) { nextAiMove = next; },
    get offlineAction() { return offlineAction; },
    get panel() { return panel; },
    set panel(next) { panel = next; },
    get panelFrame() { return panelFrame; },
    get pendingImport() { return pendingImport; },
    set pendingImport(next) { pendingImport = next; },
    get pendingRun() { return pendingRun; },
    set pendingRun(next) { pendingRun = next; },
    get performance() { return performance; },
    get persist() { return persist; },
    get previousState() { return previousState; },
    set previousState(next) { previousState = next; },
    get readHometownLetter() { return readHometownLetter; },
    get realmInfo() { return realmInfo; },
    get refreshAdCountdown() { return refreshAdCountdown; },
    get refreshAuction() { return refreshAuction; },
    get refreshMarketActivities() { return refreshMarketActivities; },
    get refreshMarketTrade() { return refreshMarketTrade; },
    get reincarnatePanel() { return reincarnatePanel; },
    get rememberPanel() { return rememberPanel; },
    get renderChoices() { return renderChoices; },
    get renderDeath() { return renderDeath; },
    get renderDeparture() { return renderDeparture; },
    get renderEpilogue() { return renderEpilogue; },
    get renderHud() { return renderHud; },
    get renderJourneyCard() { return renderJourneyCard; },
    get renderJourneyFarewell() { return renderJourneyFarewell; },
    get renderLifespanEnd() { return renderLifespanEnd; },
    get renderLobby() { return renderLobby; },
    get mortalStatus() { return mortalStatus; },
    get renderMortal() { return renderMortal; },
    get renderPanel() { return renderPanel; },
    get renderPause() { return renderPause; },
    get renderPrologue() { return renderPrologue; },
    get renderResult() { return renderResult; },
    get renderRootPicker() { return renderRootPicker; },
    get renderTribulationForfeit() { return renderTribulationForfeit; },
    get renderTribulationPending() { return renderTribulationPending; },
    get resetLifetime() { return resetLifetime; },
    get resolveActivity() { return resolveActivity; },
    get resolveInheritance() { return resolveInheritance; },
    get restorePanel() { return restorePanel; },
    get restoreRun() { return restoreRun; },
    get resumeAfterDamage() { return resumeAfterDamage; },
    set resumeAfterDamage(next) { resumeAfterDamage = next; },
    get retreat() { return retreat; },
    get retreatResultPanel() { return retreatResultPanel; },
    get returnLobby() { return returnLobby; },
    get rewardAd() { return rewardAd; },
    set rewardAd(next) { rewardAd = next; },
    get rootElementsFor() { return rootElementsFor; },
    get save() { return save; },
    get saveLock() { return saveLock; },
    get schoolFilter() { return schoolFilter; },
    set schoolFilter(next) { schoolFilter = next; },
    get sectMarketExchangeReason() { return sectMarketExchangeReason; },
    get sectMarketOffer() { return sectMarketOffer; },
    get sectMarketOpen() { return sectMarketOpen; },
    get selectedStage() { return selectedStage; },
    set selectedStage(next) { selectedStage = next; },
    get selectedTreasure() { return selectedTreasure; },
    set selectedTreasure(next) { selectedTreasure = next; },
    get settleSectDues() { return settleSectDues; },
    get settled() { return settled; },
    set settled(next) { settled = next; },
    get showHometown() { return showHometown; },
    get showLifespanAd() { return showLifespanAd; },
    get showMarketAmbush() { return showMarketAmbush; },
    get showMarketEvent() { return showMarketEvent; },
    get showPanel() { return showPanel; },
    get showReviveAd() { return showReviveAd; },
    get showRewardAd() { return showRewardAd; },
    get showTeaStory() { return showTeaStory; },
    get showTownEvent() { return showTownEvent; },
    get soundSettings() { return soundSettings; },
    get spiritRootInfo() { return spiritRootInfo; },
    get spiritRootTitle() { return spiritRootTitle; },
    get startRun() { return startRun; },
    get storageAvailable() { return storageAvailable; },
    set storageAvailable(next) { storageAvailable = next; },
    get structuredClone() { return structuredClone.bind(globalThis); },
    get syncHumanStories() { return syncHumanStories; },
    get syncMortalChange() { return syncMortalChange; },
    get telemetry() { return telemetry; },
    get toast() { return toast; },
    get townNpc() { return townNpc; },
    set townNpc(next) { townNpc = next; },
    get townPosition() { return townPosition; },
    set townPosition(next) { townPosition = next; },
    get townScene() { return townScene; },
    set townScene(next) { townScene = next; },
    get townStatus() { return townStatus; },
    get trackReincarnation() { return trackReincarnation; },
    get train() { return train; },
    get treasure() { return treasure; },
    get treasureReturn() { return treasureReturn; },
    set treasureReturn(next) { treasureReturn = next; },
    get tribulationDue() { return tribulationDue; },
    get ui() { return ui; },
    get updateHud() { return updateHud; },
    get updateStorySoundButton() { return updateStorySoundButton; },
    get volumeOpen() { return volumeOpen; },
    set volumeOpen(next) { volumeOpen = next; },
    get window() { return window; },
    get writeSave() { return writeSave; },
    get AD_DURATION_MS() { return AD_DURATION_MS; },
    get AD_PLACEHOLDER_HTML() { return AD_PLACEHOLDER_HTML; },
    get AD_SECONDS() { return AD_SECONDS; },
    get ENEMIES() { return ENEMIES; },
    get GAME_SITE_URL() { return GAME_SITE_URL; },
    get GAME_VERSION() { return GAME_VERSION; },
    get JOURNEY_MAP_IMAGE() { return JOURNEY_MAP_IMAGE; },
    get JOURNEY_MAP_MOBILE_IMAGE() { return JOURNEY_MAP_MOBILE_IMAGE; },
    get MAX_REVIVES() { return MAX_REVIVES; },
    get PROLOGUE_IMAGE() { return PROLOGUE_IMAGE; },
    get SUPPORT_CODE_IMAGE() { return SUPPORT_CODE_IMAGE; },
    get URL() { return URL; },
    get adWatched() { return adWatched; },
    set adWatched(next) { adWatched = next; },
    get adClaimReport() { return adClaimReport; },
    set adClaimReport(next) { adClaimReport = next; },
    get app() { return app; },
    get assetUrl() { return assetUrl; },
    get auctionContent() { return marketEventSource.current!.auctionContent; },
    get battleHud() { return battleHud; },
    get catalogPanel() { return marketEventSource.current!.catalogPanel; },
    get chronicleSource() { return chronicleSource; },
    get completeTribulation() { return completeTribulation; },
    get cultivationPanel() { return cultivationPanel; },
    get damageReport() { return damageReport; },
    get epilogueModal() { return epilogueModal; },
    get frameRate() { return frameRate; },
    get fullscreenButton() { return fullscreenButton; },
    get gameEvent() { return gameEvent; },
    get getAdProvider() { return getAdProvider; },
    get guidePanel() { return guidePanel; },
    get guideSource() { return guideSource; },
    get hometownContent() { return hometownContent; },
    get hometownFarewellModal() { return hometownFarewellModal; },
    get hometownParents() { return hometownParents; },
    get immortalEncounterPanel() { return townSource.current!.immortalEncounterPanel; },
    get markAdWatched() { return markAdWatched; },
    get marketAmbushPanel() { return marketAmbushPanel; },
    get marketCultivators() { return marketCultivators; },
    get marketPosition() { return marketPosition; },
    set marketPosition(next) { marketPosition = next; },
    get meetTownImmortal() { return townSource.current!.meetTownImmortal; },
    get mountNpcChat() { return mountNpcChat; },
    get mountTownScene() { return mountTownScene; },
    get oldRealm() { return oldRealm; },
    set oldRealm(next) { oldRealm = next; },
    get openOfflinePanel() { return openOfflinePanel; },
    get panelHost() { return panelHost; },
    get pausePanel() { return (game: Game, save: SaveData, fps: number | undefined, abandon: boolean) => pausePanel(game, save, fps, abandon, damageNumbers.enabled, { display: mobileDisplay, volumeOpen }); },
    get prepareAuction() { return marketEventSource.current!.prepareAuction; },
    get releaseTownScene() { return releaseTownScene; },
    get rememberRewardReturn() { return rememberRewardReturn; },
    get renderSectDues() { return renderSectDues; },
    get renderer() { return renderer; },
    get restartRunPanel() { return restartRunPanel; },
    get rewardReturn() { return rewardReturn; },
    set rewardReturn(next) { rewardReturn = next; },
    get rewards() { return rewards; },
    set rewards(next) { rewards = next; },
    get rootPickerView() { return rootPickerView; },
    get sceneLoading() { return sceneLoading; },
    set sceneLoading(next) { sceneLoading = next; },
    get settingsContent() { return (save: SaveData) => settingsContent(save, damageNumbers.enabled, leaderboardAvailable() ? leaderboardSettings(rankingPreference.enabled, rankingBlocked()) : ''); },
    get refreshAutoplaySettings() { return refreshAutoplaySettings; },
    get settlementModal() { return settlementModal; },
    get showAuction() { return showAuction; },
    get startAdCountdown() { return startAdCountdown; },
    get startAdWatch() { return startAdWatch; },
    get telemetryRow() { return telemetryRow; },
    get touchHintDismissed() { return touchHintDismissed; },
    get townEventContent() { return townEventContent; },
    get rankingEnabled() { return rankingEnabled; },
    get getRankingTestAccess() { return getRankingTestAccess; },
    get townPage() { return townPage; },
    get townVisit() { return townVisit; },
    get tribulationWonPanel() { return tribulationWonPanel; },
    get upgradeChoicesModal() { return upgradeChoicesModal; },
    get victoryModal() { return victoryModal; },
    get victoryTimer() { return victoryTimer; },
    set victoryTimer(next) { victoryTimer = next; },
    get visitHometown() { return visitHometown; },
    get watchAdPlacement() { return watchAdPlacement; },
  });
}
function handleAction(action: string, id?: string) {
  if (saveLock) {
    if (action === 'save-lock-reload') location.reload();
    else if (action === 'save-lock-download')
      downloadJson(localStorage.getItem(SAVE_KEY) ?? raw ?? '', '原始存档');
    else if (action === 'save-lock-continue' && saveLock === 'unreadable') {
      saveLock = null;
      panel = '';
      modal.innerHTML = '';
      ui.inert = false;
      persist();
      renderPrologue();
    }
    return;
  }
  if (
    action === 'endless-board' &&
    rankingEnabled() &&
    (panel === 'endless' || panel === 'endless-result')
  ) {
    openEndlessBoard(panel);
    return;
  }
  if (panel === 'endless-board' && action === 'endless-board-refresh') {
    renderEndlessBoard();
    return;
  }
  if (panel === 'endless-board' && (action === 'close' || action === 'endless-board-close')) {
    closeEndlessBoard();
    return;
  }
  if (
    action === 'leaderboard-retry' &&
    rankingEnabled() &&
    !game &&
    !pendingRun &&
    (panel.endsWith('-farewell') || panel === 'epilogue-reincarnate')
  ) {
    clearRanking();
    queueRanking();
    return;
  }
  if (action === 'leaderboard-toggle' && panel === 'settings' && leaderboardAvailable()) {
    if (!rankingPreference.toggle()) {
      toast('排行榜设置尚未保存，请重试');
      return;
    }
    if (!rankingPreference.enabled) clearRanking();
    renderPanel();
    queueRanking();
    return;
  }
  if (
    action === 'leaderboard' &&
    rankingEnabled() &&
    !game &&
    rankingOffer?.canSign(save) &&
    (panel === 'epilogue-reincarnate' || panel.endsWith('-farewell'))
  ) {
    rankingReturn = rememberPanel();
    rankingInheritance =
      modal.querySelector<HTMLSelectElement>('#reincarnate-inheritance')?.value ?? null;
    panel = 'leaderboard';
    renderRanking();
    return;
  }
  if (panel === 'leaderboard' && action === 'close') {
    closeRanking();
    return;
  }
  if (action === 'damage-numbers' && (panel === 'settings' || game?.state === 'paused')) {
    const button = modal.querySelector<HTMLButtonElement>('[data-action="damage-numbers"]');
    if (!button) return;
    if (!damageNumbers.toggle()) {
      toast('显示设置尚未保存，请重试');
      return;
    }
    button.setAttribute('aria-pressed', String(damageNumbers.enabled));
    button.textContent = damageNumbers.enabled ? '关闭' : '开启';
    canvasDirty = true;
    return;
  }
  if (
    action === 'life-mode' &&
    panel === 'root-reveal' &&
    save.mortal.hometown?.stage === 'reveal' &&
    (id === 'normal' || id === 'extreme')
  ) {
    const next = structuredClone(save);
    next.lifeMode = id;
    try {
      writeSave(next, null);
    } catch {
      if (!saveLock) toast('未能保存修行模式，请重试');
      return;
    }
    Object.assign(save, next);
    difficulty = minimumDifficulty(save);
    const choice = modal.querySelector('.life-mode-choice');
    if (choice) choice.outerHTML = lifeModeChoice(save.lifeMode);
    modal
      .querySelector<HTMLButtonElement>(`[data-action="life-mode"][data-id="${id}"]`)
      ?.focus({ preventScroll: true });
    return;
  }
  if (panel === 'extreme-death-retry') {
    if (action === 'finish-run') beginJourneyFarewell('extreme');
    return;
  }
  if (action === 'refresh-game') {
    if (!document.querySelector('[data-action=refresh-game]')) return;
    if (persist()) location.reload();
    else {
      const note = document.querySelector('[data-resource-message]');
      if (note) note.textContent = '进度尚未保存，请稍后再试。';
    }
    return;
  }
  if (action === 'debug-version') {
    void debugEntry.tap(modal.querySelector('[data-action=debug-version]'));
    return;
  }
  if (action === 'treasure-trial' && panel === 'treasure-detail' && !game) {
    const id = selectedTreasure;
    const currentSave = save;
    const valid = () =>
      !saveLock &&
      !game &&
      save === currentSave &&
      panel === 'treasure-detail' &&
      selectedTreasure === id &&
      save.artifacts.includes(id);
    if (valid()) {
      clearInput();
      void marketEventSource.current?.treasureTrialSource.open(ui, modal, id, valid);
    }
    return;
  }
  if (action === 'guide-tour' && panel === 'guide') {
    if (!assetsReady || sceneLoading) {
      toast('场景仍在准备，请稍后再试');
      return;
    }
    clearInput();
    guideSource.current?.startInterfaceTour(ui, modal);
    return;
  }
  dispatchAction(shellBindings(), action, id);
  queueRanking();
}
bindSettlementDirectory(ui, () => ({ save, unfinished: !!pendingRun, locked: !!saveLock }));

document.addEventListener('click', (event) => {
  if (
    (event.target as Element).matches('.modal-backdrop') &&
    (modal.querySelector('[data-action="close"]') || panel === 'root-reveal')
  ) {
    handleAction('close');
    return;
  }
  if (volumeOpen && !(event.target as Element).closest('.sound-control')) {
    volumeOpen = false;
    document.querySelector('.volume-control')?.remove();
  }
  const target = (event.target as Element).closest<HTMLElement>('[data-action]');
  if (!target || target.hasAttribute('disabled')) return;
  event.preventDefault();
  if (
    (target.dataset.costStones || target.dataset.costIron) &&
    showSuppliesShortage(
      Number(target.dataset.costStones || 0),
      Number(target.dataset.costIron || 0),
    )
  )
    return;
  handleAction(target.dataset.action!, target.dataset.id);
});
document.addEventListener('input', (event) => {
  const retreatInput = event.target as HTMLInputElement;
  if (retreatInput.id === 'retreat-years') {
    const years = Number(retreatInput.value);
    document.getElementById('retreat-estimate')!.textContent = retreatEstimate(save, years);
    document.querySelector<HTMLButtonElement>('[data-action="retreat"]')!.disabled = !retreatPlan(
      save,
      years,
    );
    return;
  }
  const input = event.target as HTMLInputElement;
  if (!input.matches('input[data-volume]')) return;
  soundSettings.setVolume(Number(input.value) / 100);
  input.value = String(save.volume * 100);
  input.parentElement!.querySelector('output')!.textContent = `${input.value}%`;
  const settingsNote = modal.querySelector<HTMLElement>('[data-settings-sound-note]');
  if (settingsNote) settingsNote.textContent = settingsSoundNote(save);
});
document.addEventListener('change', async (event) => {
  const input = event.target as HTMLInputElement;
  if (panel === 'settings' && input.id === 'autoplay-build-mode') {
    handleAction('autoplay-build', input.value);
    return;
  }
  if (panel === 'settings' && /^autoplay-build-target-[0-5]$/.test(input.id)) {
    handleAction('autoplay-target', `${input.id.at(-1)}:${input.value}`);
    return;
  }
  if (
    (input.id === 'auction-kind' || input.id === 'auction-item') &&
    panel === 'sect-auction' &&
    inMarket
  ) {
    if (input.id === 'auction-kind')
      auctionKind =
        input.value === 'curio' || input.value === 'iron' || input.value === 'artifact'
          ? input.value
          : 'medicine';
    refreshAuction(input.id === 'auction-item' ? input.value : '');
    modal.querySelector<HTMLElement>(`#${input.id}`)?.focus({ preventScroll: true });
    return;
  }
  if (
    input.id === 'iron-quantity' &&
    panel === 'town-event' &&
    townNpc?.id === 'market' &&
    inTown
  ) {
    const scroll = modal.querySelector<HTMLElement>('.panel')?.scrollTop ?? 0;
    const host = modal.querySelector<HTMLElement>('#iron-market-trade');
    if (host) host.outerHTML = ironMarketContent(save, Number(input.value));
    modal.querySelector<HTMLElement>('#iron-quantity')?.focus({ preventScroll: true });
    const section = modal.querySelector<HTMLElement>('.panel');
    if (section) section.scrollTop = scroll;
    return;
  }
  if (input.id === 'sect-market-give' && panel === 'sect-market-event' && inMarket) {
    const scroll = modal.querySelector<HTMLElement>('.panel')?.scrollTop ?? 0;
    refreshMarketTrade(input.value);
    modal.querySelector<HTMLSelectElement>('#sect-market-give')?.focus({ preventScroll: true });
    const section = modal.querySelector<HTMLElement>('.panel');
    if (section) section.scrollTop = scroll;
    return;
  }
  if (
    input.id === 'reincarnate-inheritance' &&
    (panel === 'reincarnate' || panel === 'epilogue-reincarnate')
  ) {
    const preview = modal.querySelector<HTMLElement>('.inheritance-preview');
    if (preview) preview.innerHTML = inheritancePreview(save, input.value);
    return;
  }
  if (
    input.id !== 'save-import' ||
    saveLock ||
    game ||
    panel !== 'settings' ||
    (isExtremeLife(save) && (pendingRun || save.mortal.marketSocial?.ambush))
  )
    return;
  const readEpoch = ++importReadEpoch;
  const current = () => readEpoch === importReadEpoch && input.isConnected && !saveLock;
  const file = input.files?.[0];
  input.value = '';
  if (!file) return;
  try {
    if (file.size > MAX_SAVE_FILE_BYTES) throw new Error('存档文件过大，请选择 10 MB 以内的文件');
    const text = await file.text();
    if (!current()) return;
    const candidate = importSave(text);
    const testAccess = candidate.save.factsTampered ? await getRankingTestAccess(true) : false;
    if (!current()) return;
    if (
      game ||
      panel !== 'settings' ||
      (isExtremeLife(save) && (pendingRun || save.mortal.marketSocial?.ambush))
    )
      return;
    pendingImport = candidate;
    panel = 'import-confirm';

    panelFrame(...importConfirmPanel(candidate, testAccess));
  } catch (error) {
    if (current() && !game && panel === 'settings')
      toast(error instanceof Error ? error.message : '存档读取失败，当前进度未更改');
  }
});
document.addEventListener('keydown', (event) => {
  if (
    (event.target as HTMLElement).matches('input[type="range"], input[type="number"]') &&
    !['Escape', 'Tab'].includes(event.key)
  )
    return;
  if (
    (event.target as HTMLElement).matches('input, textarea') &&
    !['Escape', 'Tab'].includes(event.key)
  )
    return;
  if (trapModalTab(event, modal)) return;
  if (saveLock) return;
  if (game?.altar?.phase === 'prompt') {
    const action = altarPromptKey(game, event);
    if (action) {
      event.preventDefault();
      handleAction(action);
    }
    return;
  }
  const key = event.key.toLowerCase();
  if (key === 'escape' || key === 'p') {
    if (event.repeat) return;
    if (panel === 'guide' || panel === 'damage') handleAction('close');
    else if (game?.state === 'playing') handleAction('pause');
    else if (game?.state === 'paused') handleAction('resume');
    else if (panel) handleAction('close');
    return;
  }
  if (game?.state === 'upgrade' && ['1', '2', '3'].includes(key)) {
    event.preventDefault();
    handleAction('choose', `${Number(key) - 1}`);
    return;
  }
  if (key === 'e' && !event.repeat && !save.autoplay && game?.state === 'playing') {
    event.preventDefault();
    handleAction('autoplay');
    return;
  }
  if (
    ['w', 'a', 's', 'd', 'arrowup', 'arrowleft', 'arrowdown', 'arrowright'].includes(key) &&
    game?.state === 'playing'
  ) {
    event.preventDefault();
    clickDestination = null;
    if (save.autoplay) handleAction('autoplay');
    keys.add(key);
  }
});
document.addEventListener('keyup', (e) => keys.delete(e.key.toLowerCase()));
window.addEventListener('blur', () => {
  lastMortalTick = performance.now();
  if (inMortalWorld) persist();
  clearInput();
  if (!save.autoplay && game?.state === 'playing') handleAction('pause');
});
window.addEventListener('focus', () => {
  lastMortalTick = performance.now();
  renderer.restore();
});
document.addEventListener('visibilitychange', () => {
  lastMortalTick = performance.now();
  frameRate.sample(0, false);
  if (document.hidden) {
    clearInput();
    if (!save.autoplay && game?.state === 'playing') handleAction('pause');
    if ((game && !settled) || inMortalWorld) persist();
  } else renderer.restore();
});
window.addEventListener('pageshow', (event) => {
  renderer.restore();
  if (!event.persisted || !isExtremeLife(save) || save.pendingReincarnation || save.journeyEnded)
    return;
  // 从页面缓存返回：未完成的极限战斗先停下，等玩家主动继续；不判死、不自动推进。
  if (game && !settled && game.state === 'playing') handleAction('pause');
  if (ambushScene) {
    ambushAwaitingContinue = true;
    ambushScene.hold();
  } else if (save.mortal.marketSocial?.ambush) {
    if (save.mortal.marketSocial.ambush.snapshot.outcome == null) {
      ambushAwaitingContinue = true;
      showMarketAmbush();
    }
  }
});
const canvas = renderer.canvas;
canvas.addEventListener('pointerdown', (e) => {
  if (
    game?.state !== 'playing' ||
    pointer !== null ||
    saveLock ||
    panel ||
    !e.isPrimary ||
    e.button !== 0
  )
    return;
  e.preventDefault();
  if (save.autoplay) handleAction('autoplay');
  if (e.pointerType === 'mouse') {
    clearInput();
    const box = canvas.getBoundingClientRect();
    clickDestination = {
      x: game.player.x + (e.clientX - box.left - box.width / 2) / renderer.scale,
      y: game.player.y + (e.clientY - box.top - box.height / 2) / renderer.scale,
    };
    if (game.tribulation) {
      const radius = Math.hypot(clickDestination.x, clickDestination.y);
      const limit = game.tribulationRadius - 16;
      if (radius > limit) {
        clickDestination.x *= limit / radius;
        clickDestination.y *= limit / radius;
      }
    }
    return;
  }
  clickDestination = null;
  pointer = e.pointerId;
  touchOrigin = { x: e.clientX, y: e.clientY };
  canvas.setPointerCapture(e.pointerId);
  joystick.style.left = `${e.clientX}px`;
  joystick.style.top = `${e.clientY}px`;
  joystick.classList.add('active');
});
canvas.addEventListener('pointermove', (e) => {
  if (e.pointerId !== pointer) return;
  const dx = e.clientX - touchOrigin.x,
    dy = e.clientY - touchOrigin.y,
    d = Math.hypot(dx, dy),
    factor = d > 45 ? 45 / d : 1;
  if (d > 6) {
    touchHintDismissed = true;
    ui.querySelector<HTMLElement>('.touch-movement-hint')?.setAttribute('hidden', '');
  }
  touchInput = { x: (dx * factor) / 45, y: (dy * factor) / 45 };
  joystick.querySelector<HTMLElement>('span')!.style.transform =
    `translate(${dx * factor}px, ${dy * factor}px)`;
});
const releasePointer = (e: PointerEvent) => {
  if (e.pointerId !== pointer) return;
  pointer = null;
  touchInput = { x: 0, y: 0 };
  joystick.classList.remove('active');
  joystick.querySelector<HTMLElement>('span')!.style.transform = '';
};
canvas.addEventListener('pointerup', releasePointer);
canvas.addEventListener('pointercancel', releasePointer);
canvas.addEventListener('lostpointercapture', releasePointer);
window.addEventListener('resize', () => {
  clearInput();
  renderer.resize();
  canvasDirty = true;
  refreshHudMode();
});
let compactHudMode = compactHud();
function refreshHudMode() {
  if (guideSource.current?.tourActive) return;
  const next = compactHud();
  if (next === compactHudMode) return;
  compactHudMode = next;
  if (!game || settled) return;
  renderHud();
  if (game.state === 'paused' && panel === '') renderPause();
}
window.matchMedia(COMPACT_HUD_QUERY).addEventListener('change', refreshHudMode);
window.addEventListener('pagehide', () => {
  if (game && !settled && !quitTracked && (game.state === 'playing' || game.state === 'paused')) {
    quitTracked = true;
    trackRunEnd('quit', game);
  }
  if ((game && !settled) || inMortalWorld) persist();
});
window.addEventListener('storage', (event) => {
  if (event.storageArea !== localStorage || (event.key !== SAVE_KEY && event.key !== null)) return;
  if (saveLock !== 'stale' && saveLock !== 'newer') lockStaleSave();
});
window.setInterval(() => {
  if ((game && !settled) || inMortalWorld) persist();
}, 5000);
let lastBackgroundSave = 0;
let canvasDirty = true;
let lastRenderedState: Game['state'] | undefined;
let lastFrame = performance.now(),
  lastHud = 0,
  previousState = '',
  nextAiMove = 0,
  aiChoiceTime = 0;
function simulate(dt: number, now: number) {
  if (game) {
    if (save.autoplay) {
      if (game.state === 'playing' && now >= nextAiMove) {
        game.input = autoplayInput(game);
        nextAiMove = now + autoplayMoveInterval(game);
      }
      if (game.state === 'upgrade') {
        aiChoiceTime += dt;
        if (aiChoiceTime >= 0.9) {
          const choice = autoplayChoice(game);
          if (choice) handleAction(choice.reroll ? 'reroll' : 'choose', `${choice.index}`);
          aiChoiceTime = 0;
        }
      } else aiChoiceTime = 0;
    } else {
      game.input =
        clickDestination && game.state === 'playing'
          ? destinationInput(game.player, clickDestination, game.stats.speed * dt)
          : computeManualInput(keys, touchInput);
      if (clickDestination && !game.input.x && !game.input.y) clickDestination = null;
    }
    const realmBefore = realmInfo(
      save.cultivation,
      save.completed.includes(FINAL_TRIAL_STAGE),
    ).step;
    game.update(dt);
    if (!game.endless && !game.tribulation && tribulationDue(save)) {
      if (panel !== 'tribulation-pending' && panel !== 'tribulation-forfeit') {
        renderTribulationPending();
        persist();
      }
      return;
    }
    if (!game.endless && game.expired) {
      if (previousState !== 'lost') {
        previousState = 'lost';
        if (isExtremeLife(save)) beginJourneyFarewell('extreme');
        else renderLifespanEnd();
        persist();
      }
      return;
    }
    if (game.state !== previousState) {
      clearInput();
      previousState = game.state;
      if (game.state === 'upgrade') {
        renderChoices();
        persist();
      }
      if (game.state === 'paused') renderPause();
      if (game.state === 'won' && !settled) finishRun();
      if (!game) return;
      if (game.state === 'lost' && !settled) {
        if (game.endless) {
          settled = true;
          renderEndlessResult();
        } else if (abandonConfirm) finishRun();
        else {
          renderDeath();
          persist();
        }
      }
    }
    if (settlementRetryAt && now >= settlementRetryAt && !saveLock && !settled) finishRun();
    if (
      !settled &&
      realmInfo(save.cultivation, save.completed.includes(FINAL_TRIAL_STAGE)).step !== realmBefore
    )
      persist();
    if (now - lastHud > 100) {
      updateHud();
      lastHud = now;
    }
  }
}
const screenAwake = new ScreenAwake();
function syncScreenAwake() {
  screenAwake.setActive(autoplayScreenAwake(save.autoplay, game?.state, !!saveLock || settled));
}
function tick(now: number, draw: boolean) {
  if (guideSource.current?.tourActive || marketEventSource.current?.treasureTrialSource.active) {
    lastFrame = lastMortalTick = now;
    return;
  }
  let remaining = Math.max(0, Math.min(2, (now - lastFrame) / 1000));
  lastFrame = now;
  if (save.autoplay) {
    while (remaining > 0) {
      const dt = Math.min(1 / 30, remaining);
      simulate(dt, now - remaining * 1000);
      remaining -= dt;
    }
  } else simulate(Math.min(0.05, remaining), now);
  syncScreenAwake();
  if (
    draw &&
    !inMortalWorld &&
    (canvasDirty ||
      renderer.needsRedraw ||
      !game ||
      game.state === 'playing' ||
      game.state !== lastRenderedState)
  ) {
    renderer.draw(
      game,
      now,
      game?.sceneStage ?? selectedStage,
      game ? 0 : realmInfo(save.cultivation, save.completed.includes(FINAL_TRIAL_STAGE)).index,
      save.path,
    );
    lastRenderedState = game?.state;
    canvasDirty = false;
  }
}
function frame(now: number) {
  syncChronicleIndicators(false);
  // 先续接下一帧，避免切屏时一次临时绘图异常让整个循环永久停止。
  requestAnimationFrame(frame);
  const blocked =
    game ||
    ambushScene ||
    save.mortal.marketSocial?.ambush ||
    saveLock ||
    marketEventSource.current?.treasureTrialSource.active;
  if (blocked) hideAchievementNotice();
  if (
    toastElement.hasAttribute('data-letter-reminder') &&
    (blocked ||
      inMortalWorld ||
      panel ||
      document.hidden ||
      !document.hasFocus() ||
      sceneLoading ||
      !assetsReady ||
      guideSource.current?.tourActive ||
      !ui.querySelector('.lobby-main') ||
      sectDuesPending(save) ||
      tribulationDue(save) ||
      lifespanInfo(save).remaining === 0)
  )
    hideLetterReminder();
  chronicleSource.flush(
    !blocked &&
      !document.hidden &&
      !guideSource.current?.tourActive &&
      !toastElement.classList.contains('visible'),
    (text) => toast(text, 3200, true),
  );
  if (!blocked && !inMortalWorld && !panel) {
    letterReminder.flush(
      save,
      {
        atHome: !inMortalWorld && !!ui.querySelector('.lobby-main'),
        gamePresent: !!game,
        panel,
        foreground: !document.hidden && document.hasFocus(),
        toastVisible: toastElement.classList.contains('visible'),
        blocked:
          !!blocked ||
          sceneLoading ||
          !assetsReady ||
          !!guideSource.current?.tourActive ||
          sectDuesPending(save) ||
          tribulationDue(save) ||
          lifespanInfo(save).remaining === 0,
      },
      showLetterReminder,
    );
  }
  rankingOffer?.flush(save, rankingReady(), showRankingOffer, showRankingUnavailable);
  if (saveLock) {
    guideSource.current?.stopInterfaceTour();
    marketEventSource.current?.treasureTrialSource.stop();
  }
  if (guideSource.current?.tourActive || marketEventSource.current?.treasureTrialSource.active) {
    lastFrame = lastMortalTick = now;
    return;
  }
  frameRate.sample(now, !document.hidden && !inMortalWorld && game?.state === 'playing');
  syncScreenAwake();
  if (saveLock && !modal.querySelector('.save-lock')) renderSaveLock();
  if (save.journeyEnded) return;
  townScene?.update(
    now,
    townClockRunning(inTown, !!townScene?.ready, !document.hidden, document.hasFocus(), panel),
  );
  marketScene?.update(
    now,
    townClockRunning(inMarket, !!marketScene?.ready, !document.hidden, document.hasFocus(), panel),
  );
  ambushScene?.update(
    now,
    !saveLock && panel === 'market-ambush' && !document.hidden && document.hasFocus(),
  );
  tickMortal(now);
  tick(now, true);
}
const backgroundClock = new Worker(new URL('./core/background-clock.ts', import.meta.url), {
  type: 'module',
});
backgroundClock.onmessage = () => {
  if (document.hidden && save.autoplay) {
    const now = performance.now();
    tick(now, false);
    if (game && !settled && now - lastBackgroundSave >= 5000) {
      persist();
      lastBackgroundSave = now;
    }
  }
};
syncMortalSave(true);
initOffline();
const restoringExtremeRun =
  isExtremeLife(save) &&
  pendingRun !== null &&
  !saveLock &&
  !save.pendingReincarnation &&
  !save.journeyEnded &&
  !save.mortal.marketSocial?.ambush &&
  lifespanInfo(save).remaining > 0;
if (!restoringExtremeRun) {
  renderLobby();
  if (save.pendingReincarnation) renderJourneyFarewell(save.pendingReincarnation);
  else if (!save.mortal.marketSocial?.ambush && lifespanInfo(save).remaining === 0)
    renderLifespanEnd();
  else if (!save.mortal.marketSocial?.ambush && tribulationDue(save)) renderTribulationPending();
}
if (saveLock) renderSaveLock();
persist();
if (restoringExtremeRun && pendingRun) {
  const resume = () => {
    assetsReady = true;
    restoreRun();
  };
  if (ensureScene(pendingRun.stage, resume, pendingRun)) resume();
} else if (startsWithPrologue(save, { saveLock, game, pendingRun, inMortalWorld, panel })) {
  loadNewPlayerAssets(
    assetUrl(PROLOGUE_IMAGE),
    () => renderPrologue(),
    () => preloadTownImages(save.path),
    () =>
      renderer.prepareScene(selectedStage, false, [], () => {}, [
        window.matchMedia('(max-width: 640px)').matches
          ? JOURNEY_MAP_MOBILE_IMAGE
          : JOURNEY_MAP_IMAGE,
        PROLOGUE_IMAGE,
      ]),
    () => {
      assetsReady = true;
      if (!panel && !game && !inMortalWorld && !sceneLoading) renderLobby();
    },
    () => {
      if (saveLock) return;
      if (!panel && !game && !inMortalWorld && !sceneLoading)
        ensureScene(
          selectedStage,
          () => {
            if (!game && !inMortalWorld) renderLobby();
          },
          null,
          false,
          false,
        );
    },
  );
} else {
  ensureScene(selectedStage, () => {
    if (!game && !inMortalWorld) renderLobby();
    if (saveLock) {
      renderSaveLock();
      return;
    }
    if (panel === 'tribulation-pending') renderTribulationPending();
    renderPrologue();
  });
}
requestAnimationFrame(frame);
preloadRewardAds();
void import('./ui/first-run-tour.ts')
  .then(({ queueFirstRunTour }) => queueFirstRunTour(shellBindings(), saveRead.status === 'empty'))
  .catch(() => resourceFailed(true));

// Development-only access for deterministic browser verification; omitted from production.
if (import.meta.env.DEV)
  Object.defineProperty(window, '__qinglan', {
    value: {
      get game() {
        return game;
      },
      get save() {
        return save;
      },
      start: startRun,
      home: returnLobby,
      renderer,
    },
  });
