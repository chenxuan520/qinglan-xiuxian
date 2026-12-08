import { validFactsSeal, type FactsSeal } from '../leaderboard/leaderboard-integrity.ts';
import { validSuppliesReadyAt } from '../ads/ad-rules.ts';
import {
  freshBestiarySeen,
  restoreBestiarySeen,
  type BestiarySeen,
} from '../content/bestiary-seen.ts';
import {
  CURIO_IDS,
  isCurio,
  curioName,
  curioValue,
  freshCurios,
  validCurios,
  ownsCurio,
  soulWoodMultiplier,
  grantCurio,
  curioTrainingYears,
  type CurioState,
} from '../items/curio-data.ts';
import { validSectServices } from '../sect/sect-service-data.ts';
import { trainingCost } from '../items/training.ts';
import { isExtremeLife, minimumDifficulty, type LifeMode } from './life-mode.ts';
export { trainingCost } from '../items/training.ts';
import { validMarketVenues } from '../market/market-venue-data.ts';
import { validIronMarket } from '../market/iron-market-data.ts';
import {
  defaultAutoplayBuild,
  migrateAutoplayBuild,
  validAutoplayBuild,
  type AutoplayBuild,
} from '../battle/autoplay-build.ts';
import { syncHumanStories } from '../town/human-stories.ts';
import { freshHometown, validHometown } from '../town/hometown.ts';
import { validSectMarket } from '../sect/sect-market-data.ts';
import { validAuction, auctionHallForRealm } from '../market/auction-data.ts';
import { validMarketSocial } from '../market/market-social-data.ts';
import { validMarketRelations } from '../market/market-relations-data.ts';
import { validMarketFellow } from '../market/market-fellow-data.ts';
import {
  freshMedicine,
  validMedicine,
  MEDICINES,
  medicineInfo,
  medicineMarketValue,
  type MedicineState,
} from '../items/medicine-data.ts';
import {
  REALMS,
  STAGES,
  TREASURES,
  DIFFICULTIES,
  CULTIVATION_PATHS,
  isCultivationPath,
  allowsSchool,
  treasure,
  FINAL_TRIAL_STAGE,
  MAX_FORGE_LEVEL,
  STAGE_STONE_RATES,
  SPIRIT_ROOTS,
  spiritRootInfo,
  rollSpiritRoot,
  rootElementsFor,
  ROOT_STARTERS,
  rootStarter,
  ELEMENTS,
  REALM_LIFESPANS,
  cultivationRate,
  STAGE_BOSS_CULTIVATION,
  FIRST_STAGE_CLEAR_CULTIVATION,
} from './data.ts';
import type { CultivationPath, SpiritRootId, ElementId } from './data.ts';
import {
  freshMortal,
  validMortal,
  SECTS,
  SECT_DUES,
  type MortalState,
} from '../town/mortal-data.ts';
import {
  freshChronicle,
  restoreChronicle,
  recordChronicle,
  recordCurioAchievement,
  realmTitle,
  type Chronicle,
} from '../content/chronicle.ts';
import {
  easierSpiritRoot,
  freshAdUsage,
  normalizeAdUsage,
  validAdUsage,
  type AdUsage,
} from '../content/journey-score.ts';
export type { AdUsage } from '../content/journey-score.ts';
export {
  easierSpiritRoot,
  freshAdUsage,
  normalizeAdUsage,
  validAdUsage,
} from '../content/journey-score.ts';

export type BirthInheritance =
  | { kind: 'artifact'; id: string; level: number }
  | { kind: 'medicine'; id: string }
  | { kind: 'curio'; id: string };

export interface SaveData {
  lifeMode: LifeMode;
  curios: CurioState;
  birthInheritance: BirthInheritance | null;
  inheritanceValue: number;
  medicine: MedicineState;
  version: 1;
  schema: number;
  stones: number;
  iron: number;
  cultivation: number;
  unlocked: number;
  completed: number[];
  bestiary: BestiarySeen;
  factsSeal: FactsSeal | null;
  factsTampered: boolean;
  bestKills: number;
  runs: number;
  endlessBest: {
    round: number;
    seconds: number;
    bosses: number;
    at: number;
    start?: number;
  } | null;
  endlessStart: number;
  training: { vitality: number; power: number; speed: number };
  retreatBonus: { vitality: number; power: number; speed: number };
  forge: Record<string, number>;
  artifacts: string[];
  artifactDrops: string[];
  starter: string;
  sound: boolean;
  volume: number;
  autoplay: boolean;
  difficulty: number;
  autoplayBuild: AutoplayBuild;
  prologueSeen: boolean;
  hometownSeen: boolean;
  journeyEnded: boolean;
  pendingReincarnation: 'lifespan' | 'tribulation' | 'ambush' | 'extreme' | null;
  path: CultivationPath;
  spiritRoot: SpiritRootId;
  rootElements: ElementId[];
  age: number;
  lifespanBonus: number;
  lifespanSpent: number;
  tribulations: number;
  nextTribulationAge: number;
  tribulationReturn: unknown | null;
  mortal: MortalState;
  chronicle: Chronicle;
  adUsage: AdUsage;
  suppliesReadyAt: number;
}
export const SAVE_KEY = 'qinglan-immortal-v1';
// 新增或改变存档字段时递增；页面读到更高版本只读不写，避免旧代码丢弃新字段。
export const SAVE_SCHEMA = 51;
export type SaveReadStatus = 'empty' | 'ok' | 'newer' | 'unreadable';
function validEndlessBest(value: unknown): value is NonNullable<SaveData['endlessBest']> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const r = value as Record<string, unknown>;
  const number = (v: unknown) => typeof v === 'number' && Number.isFinite(v) && v >= 0;
  return (
    Number.isSafeInteger(r.round) &&
    (r.round as number) >= 1 &&
    number(r.seconds) &&
    Number.isSafeInteger(r.bosses) &&
    (r.bosses as number) >= 0 &&
    number(r.at) &&
    (r.start === undefined ||
      (Number.isSafeInteger(r.start) &&
        (r.start as number) >= 1 &&
        (r.start as number) <= (r.round as number)))
  );
}
function initialStarter(
  elements: ElementId[],
  path: CultivationPath,
  random: () => number = Math.random,
) {
  if (elements.length) return rootStarter(elements, path);
  const pairs = Object.values(ROOT_STARTERS);
  const candidates =
    path === 'dual' ? pairs.flat() : pairs.map((pair) => pair[path === 'demonic' ? 1 : 0]);
  return candidates[Math.floor(random() * candidates.length)];
}
export function recordCollectionAchievement(save: SaveData) {
  if (save.artifacts.length >= TREASURES.length)
    recordChronicle(save, '万宝归藏', '三十六件法宝尽入珍藏。', 'collection');
}
function grantRootArtifacts(save: SaveData, starter: string) {
  const released = save.mortal.auction?.releasedArtifacts ?? [];
  const granted = ROOT_STARTERS[treasure(starter).element].filter(
    (id) => id === starter || !released.includes(id),
  );
  save.artifacts = [...new Set([...save.artifacts, ...granted])];
  if (save.mortal.auction)
    save.mortal.auction.releasedArtifacts = released.filter((id) => !save.artifacts.includes(id));
}
export function alignStarterWithPath(save: SaveData) {
  if (
    save.artifacts.includes(save.starter) &&
    allowsSchool(save.path, treasure(save.starter).school)
  )
    return false;
  const starter = rootStarter(
    save.rootElements.length ? save.rootElements : [treasure(save.starter).element],
    save.path,
  );
  grantRootArtifacts(save, starter);
  save.artifactDrops = save.artifactDrops.filter((id) => !save.artifacts.includes(id));
  save.starter = starter;
  recordCollectionAchievement(save);
  return true;
}
export function freshSave(
  spiritRoot: SpiritRootId = 'heaven',
  rootElements = rootElementsFor(spiritRoot, [], () => 0),
  path: CultivationPath = 'dual',
  random: () => number = Math.random,
): SaveData {
  const starter = initialStarter(rootElements, path, random);
  return {
    lifeMode: 'normal',
    curios: freshCurios(Math.floor(random() * 0x100000000)),
    birthInheritance: null,
    inheritanceValue: 0,
    version: 1,
    schema: SAVE_SCHEMA,
    medicine: freshMedicine(),
    mortal: { ...freshMortal(), hometown: freshHometown(random) },
    chronicle: freshChronicle(),
    age: 15,
    lifespanBonus: 0,
    lifespanSpent: 0,
    tribulations: 0,
    nextTribulationAge: 0,
    tribulationReturn: null,
    stones: 0,
    iron: 0,
    cultivation: 0,
    unlocked: 0,
    completed: [],
    bestiary: freshBestiarySeen(),
    factsSeal: null,
    factsTampered: false,
    bestKills: 0,
    runs: 0,
    endlessBest: null,
    endlessStart: 1,
    training: { vitality: 0, power: 0, speed: 0 },
    retreatBonus: { vitality: 0, power: 0, speed: 0 },
    forge: {},
    artifacts: [...ROOT_STARTERS[treasure(starter).element]],
    artifactDrops: [],
    starter,
    sound: false,
    volume: 0.6,
    autoplay: false,
    difficulty: 0,
    autoplayBuild: defaultAutoplayBuild(),
    prologueSeen: false,
    hometownSeen: false,
    journeyEnded: false,
    pendingReincarnation: null,
    path,
    spiritRoot,
    rootElements: [...rootElements],
    adUsage: freshAdUsage(spiritRoot),
    suppliesReadyAt: 0,
  };
}
const int = (n: unknown, max = Number.MAX_SAFE_INTEGER) =>
  typeof n === 'number' && Number.isFinite(n) ? Math.min(max, Math.max(0, Math.floor(n))) : 0;

export function validInheritance(value: unknown): value is BirthInheritance {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const gift = value as BirthInheritance;
  if (gift.kind === 'curio') return isCurio(gift.id);
  if (gift.kind === 'medicine') return !!medicineInfo(gift.id);
  return (
    gift.kind === 'artifact' &&
    TREASURES.some((t) => t.id === gift.id) &&
    Number.isSafeInteger(gift.level) &&
    gift.level >= 0 &&
    gift.level <= MAX_FORGE_LEVEL
  );
}
export function inheritanceChoices(save: SaveData): BirthInheritance[] {
  if (!realmInfo(save.cultivation, save.completed.includes(FINAL_TRIAL_STAGE)).max) return [];
  return [
    ...CURIO_IDS.filter((id) => ownsCurio(save, id)).map(
      (id): BirthInheritance => ({ kind: 'curio', id }),
    ),
    ...TREASURES.filter((t) => save.artifacts.includes(t.id)).map(
      (t): BirthInheritance => ({
        kind: 'artifact',
        id: t.id,
        level: int(save.forge[t.id], MAX_FORGE_LEVEL),
      }),
    ),
    ...MEDICINES.filter((m) => (save.medicine.bag[m.id] || 0) > 0).map(
      (m): BirthInheritance => ({
        kind: 'medicine',
        id: m.id,
      }),
    ),
  ];
}
export function resolveInheritance(save: SaveData, key: string): BirthInheritance | null {
  return inheritanceChoices(save).find((gift) => `${gift.kind}:${gift.id}` === key) ?? null;
}
export function validBirthInheritance(save: SaveData, value: unknown): value is BirthInheritance {
  if (
    !validInheritance(value) ||
    save.age !== 15 ||
    save.cultivation ||
    save.runs ||
    save.completed.length ||
    !save.mortal.hometown ||
    save.mortal.hometown.stage === 'departed'
  )
    return false;
  if (value.kind === 'curio') return isCurio(value.id) && save.curios.bag[value.id] === 1;
  return value.kind === 'artifact'
    ? save.artifacts.includes(value.id) && (save.forge[value.id] || 0) === value.level
    : (save.medicine.bag[value.id] || 0) === 1;
}
export function inheritanceGiftValue(gift: BirthInheritance) {
  let value =
    gift.kind === 'curio'
      ? curioValue(gift.id)
      : gift.kind === 'medicine'
        ? medicineMarketValue(gift.id)
        : Object.values(ROOT_STARTERS)
              .flat()
              .some((id) => id === gift.id)
          ? 0
          : 180;
  if (gift.kind === 'artifact')
    for (let level = 0; level < gift.level; level++) {
      const cost = forgeCost(level);
      value += cost.stones + cost.iron * 12;
    }
  return value;
}
// 只用于新的一世；选项在旧世确认时校验，命盘重抽时从新生存档继续携带。
export function applyBirthInheritance(save: SaveData, gift: BirthInheritance | null) {
  if (
    !validInheritance(gift) ||
    save.age !== 15 ||
    save.cultivation ||
    save.runs ||
    save.completed.length ||
    !save.mortal.hometown ||
    save.mortal.hometown.stage === 'departed'
  )
    return false;
  if (gift.kind === 'artifact') {
    save.artifacts = [...new Set([...save.artifacts, gift.id])];
    save.forge[gift.id] = gift.level;
  } else if (gift.kind === 'curio' && isCurio(gift.id)) {
    if (grantCurio(save, gift.id)) recordCurioAchievement(save);
  } else save.medicine.bag[gift.id] = 1;
  save.inheritanceValue = inheritanceGiftValue(gift);
  save.birthInheritance = { ...gift };
  recordChronicle(
    save,
    '薪火相传',
    gift.kind === 'artifact'
      ? `前人留下${treasure(gift.id).name}，炼器${gift.level}阶，已收入藏器阁。`
      : gift.kind === 'curio'
        ? `前人留下${curioName(gift.id)}，随身相伴，奇物之力已生效。`
        : `前人留下一枚${medicineInfo(gift.id)!.name}，已收入丹囊。`,
    'birth-inheritance',
  );
  return true;
}
export function parseSave(raw: string | null, random: () => number = Math.random): SaveData {
  return readSave(raw, random).save;
}
export function endExtremeLife(save: SaveData, reason: 'defeat' | 'interrupted') {
  if (!isExtremeLife(save) || save.journeyEnded || save.pendingReincarnation) return false;
  const life = lifespanInfo(save);
  const expired = Number.isFinite(life.limit) && life.remaining === 0;
  save.pendingReincarnation = expired ? 'lifespan' : 'extreme';
  save.autoplay = false;
  save.tribulationReturn = null;
  recordChronicle(
    save,
    expired ? '此世寿终' : '大道无情，生死有命',
    expired
      ? '寿元行尽，这一世的问道之路至此落幕。'
      : reason === 'defeat'
        ? '极限修行中战败身陨，这一世的问道之路至此落幕。'
        : '极限战斗未完便离开，此世问道之路随之落幕。',
    expired ? 'lifespan-end' : 'extreme-death',
  );
  return true;
}
export function readSave(
  raw: string | null,
  random: () => number = Math.random,
): { save: SaveData; status: SaveReadStatus } {
  const base = freshSave();
  let newer = false;
  try {
    if (!raw) {
      const root = rollSpiritRoot(random);
      return {
        save: freshSave(root, rootElementsFor(root, [], random), 'orthodox', random),
        status: 'empty',
      };
    }
    const s = JSON.parse(raw);
    if (!s || s.version !== 1) return { save: base, status: 'unreadable' };
    if (s.lifeMode !== undefined && s.lifeMode !== 'normal' && s.lifeMode !== 'extreme')
      return {
        save: base,
        status: Number.isSafeInteger(s.schema) && s.schema > SAVE_SCHEMA ? 'newer' : 'unreadable',
      };
    if (s.pendingReincarnation === 'extreme' && s.lifeMode !== 'extreme')
      return { save: base, status: 'unreadable' };
    base.lifeMode = s.lifeMode ?? 'normal';
    base.difficulty =
      Number.isInteger(s.difficulty) &&
      s.difficulty >= minimumDifficulty(base) &&
      s.difficulty < DIFFICULTIES.length
        ? s.difficulty
        : minimumDifficulty(base);
    // 兼容老版本档：读取时归一到当前结构（缺失字段用默认值、语义差异就地迁移）；
    // 不保留逐版本运行时兼容。更高版本档只读不写。
    newer = Number.isSafeInteger(s.schema) && s.schema > SAVE_SCHEMA;
    const upgrading = !newer && s.schema !== SAVE_SCHEMA;
    if (typeof s.age === 'number' && Number.isFinite(s.age)) base.age = Math.max(0, s.age);
    if (s.curios !== undefined) {
      if (!validCurios(s.curios, base.age, upgrading))
        return { save: base, status: newer ? 'newer' : 'unreadable' };
      base.curios = s.curios;
      if (upgrading) {
        base.curios.acquired = CURIO_IDS.filter(
          (id) =>
            s.curios.acquired?.includes(id) ||
            Object.hasOwn(s.curios.bag, id) ||
            ((s.schema ?? 0) < 28 && s.curios.seeking[id] === 3) ||
            (validAuction(
              s.mortal?.auction,
              base.age,
              s.mortal?.sectMarket,
              (s.schema ?? 0) < 26,
            ) &&
              s.mortal.auction.history.some(
                (r: { kind?: string; id?: string; outcome?: string }) =>
                  r?.kind === 'curio' && r.id === id && ['won', 'sold'].includes(r.outcome ?? ''),
              )),
        );
        for (const id of CURIO_IDS) if ((base.curios.bag[id] ?? 0) > 1) base.curios.bag[id] = 1;
        const special = base.curios.consignment;
        if (special?.id && base.curios.acquired.includes(special.id)) {
          special.id = null;
          special.closed = true;
        }
      }
    }
    if (validMedicine(s.medicine)) {
      base.medicine = {
        ...s.medicine,
        permanentDrops: s.medicine.permanentDrops ?? [0, 0, 0, 0, 0, 0],
      };
    }
    // 旧版遭遇没有战况，升级只解除旧记录，不伪造胜负或补发奖励。
    if (upgrading && (s.schema ?? 0) < 19 && s.mortal?.marketSocial?.ambush) {
      s.mortal.marketSocial.ambush = null;
    }
    if (
      upgrading &&
      (s.schema ?? 0) < 26 &&
      validAuction(s.mortal?.auction, base.age, s.mortal?.sectMarket, true)
    ) {
      const auction = s.mortal.auction;
      auction.hall = auctionHallForRealm(s.mortal.sectMarket?.realmIndex ?? 0);
      auction.closed = [0, 1, 2].flatMap((hall) =>
        auction.closed.map((index: number) => hall * 8 + index),
      );
      for (const receipt of auction.history) receipt.hall = auctionHallForRealm(receipt.realmIndex);
    }
    // 新版生死状态损坏必须停止写入；不能静默丢弃字段让角色复活。
    if (s.mortal?.marketSocial?.ambush || s.pendingReincarnation === 'ambush') {
      if (
        !validMortal(s.mortal, base.age) ||
        (s.pendingReincarnation === 'ambush' &&
          s.mortal.marketSocial?.ambush?.snapshot?.outcome !== 'defeat')
      )
        return { save: base, status: newer ? 'newer' : 'unreadable' };
    }
    if (
      s.mortal?.marketRelations !== undefined &&
      !validMarketRelations(s.mortal.marketRelations, base.age, s.mortal.sectMarket)
    )
      delete s.mortal.marketRelations;

    // 旧档本世不补父母；损坏的故乡字段不连带丢弃其余人间进度。
    delete base.mortal.hometown;
    if (s.mortal?.sectMarket !== undefined && !validSectMarket(s.mortal.sectMarket, base.age))
      delete s.mortal.sectMarket;
    if (
      s.mortal?.auction !== undefined &&
      !validAuction(s.mortal.auction, base.age, s.mortal.sectMarket)
    )
      delete s.mortal.auction;
    if (
      s.mortal?.marketSocial !== undefined &&
      !validMarketSocial(s.mortal.marketSocial, base.age, s.mortal.sectMarket)
    )
      delete s.mortal.marketSocial;
    if (
      s.mortal?.marketFellow !== undefined &&
      !validMarketFellow(s.mortal.marketFellow, base.age, s.mortal.population)
    )
      delete s.mortal.marketFellow;
    if (
      s.mortal &&
      typeof s.mortal === 'object' &&
      !Array.isArray(s.mortal) &&
      s.mortal.hometown !== undefined &&
      !validHometown(s.mortal.hometown, base.age)
    )
      delete s.mortal.hometown;
    if (s.mortal?.ironMarket !== undefined && !validIronMarket(s.mortal.ironMarket, base.age))
      delete s.mortal.ironMarket;
    if (s.mortal?.sectServices !== undefined && !validSectServices(s.mortal.sectServices, base.age))
      delete s.mortal.sectServices;
    if (s.mortal?.marketVenues !== undefined && !validMarketVenues(s.mortal.marketVenues, base.age))
      delete s.mortal.marketVenues;
    if (validMortal(s.mortal, base.age)) base.mortal = s.mortal;
    if (base.mortal.hometown?.stage === 'root') base.mortal.hometown.stage = 'farewell';
    base.hometownSeen =
      typeof s.hometownSeen === 'boolean' ? s.hometownSeen : !base.mortal.hometown;
    base.lifespanBonus = int(s.lifespanBonus);
    base.lifespanSpent = int(s.lifespanSpent);
    base.mortal.nightBoat ??= null;
    base.tribulations = int(s.tribulations);
    if (typeof s.nextTribulationAge === 'number' && Number.isFinite(s.nextTribulationAge))
      base.nextTribulationAge = Math.max(0, s.nextTribulationAge);
    // 48 版极限档的原历练只缺可选的连招字段，仍由续局校验确认可恢复。
    const keepTribulationReturn = !upgrading || ((s.schema ?? 0) >= 48 && isExtremeLife(base));
    base.tribulationReturn = keepTribulationReturn ? (s.tribulationReturn ?? null) : null;
    base.spiritRoot = SPIRIT_ROOTS.find((root) => root.id === s.spiritRoot)?.id ?? 'heaven';
    base.rootElements = rootElementsFor(base.spiritRoot, s.rootElements, random);
    if (s.adUsage !== undefined && !validAdUsage(s.adUsage))
      return { save: base, status: newer ? 'newer' : 'unreadable' };
    base.adUsage = normalizeAdUsage(s.adUsage, base.spiritRoot);
    if (s.suppliesReadyAt !== undefined && !validSuppliesReadyAt(s.suppliesReadyAt))
      return { save: base, status: newer ? 'newer' : 'unreadable' };
    base.suppliesReadyAt = s.suppliesReadyAt ?? 0;
    for (const key of ['stones', 'iron', 'cultivation', 'bestKills', 'runs'] as const)
      base[key] = int(s[key]);
    base.unlocked = int(s.unlocked, STAGES.length - 1);
    base.completed = Array.isArray(s.completed)
      ? [
          ...new Set<number>(
            s.completed.filter(
              (v: unknown) =>
                typeof v === 'number' && Number.isInteger(v) && v >= 0 && v < STAGES.length,
            ),
          ),
        ]
      : [];
    if (base.completed.includes(FINAL_TRIAL_STAGE - 1)) base.unlocked = FINAL_TRIAL_STAGE;
    base.bestiary = restoreBestiarySeen(s.bestiary, base.completed);
    if (validEndlessBest(s.endlessBest))
      base.endlessBest = { ...s.endlessBest, start: s.endlessBest.start ?? 1 };
    base.endlessStart =
      base.endlessBest && base.endlessBest.round >= 2 && s.endlessStart === base.endlessBest.round
        ? base.endlessBest.round
        : 1;
    base.factsSeal = validFactsSeal(s.factsSeal) ? { ...s.factsSeal } : null;
    base.factsTampered = s.factsTampered === true;
    for (const key of ['vitality', 'power', 'speed'] as const) {
      base.training[key] = int(s.training?.[key], 20);
      base.retreatBonus[key] = int(s.retreatBonus?.[key]);
    }
    for (const t of TREASURES) base.forge[t.id] = int(s.forge?.[t.id], MAX_FORGE_LEVEL);
    const validIds = (ids: unknown): string[] =>
      Array.isArray(ids) ? ids.filter((id) => TREASURES.some((t) => t.id === id)) : [];
    // 旧档缺收藏字段时，保留已投入炼器与当前本命，其余法宝重新收集。
    const legacy =
      s.artifacts === undefined
        ? [
            ...TREASURES.filter((t) => base.forge[t.id] > 0).map((t) => t.id),
            ...validIds([s.starter]),
          ]
        : validIds(s.artifacts);
    // 已有收藏原样恢复，不因入门表调整补发法宝；缺收藏字段的旧档才补首位五行入门。
    const released = base.mortal.auction?.releasedArtifacts ?? [];
    const initialRoot = base.rootElements.length ? base.rootElements[0] : undefined;
    base.artifacts = [
      ...new Set([
        ...(s.artifacts === undefined && initialRoot
          ? ROOT_STARTERS[initialRoot].filter((id) => !released.includes(id))
          : []),
        ...legacy,
      ]),
    ];
    if (base.mortal.auction)
      base.mortal.auction.releasedArtifacts = released.filter((id) => !base.artifacts.includes(id));
    base.artifactDrops = [...new Set(validIds(s.artifactDrops))].filter(
      (id) => !base.artifacts.includes(id),
    );
    base.starter = TREASURES.some((t) => t.id === s.starter) ? s.starter : 'sword';
    if (typeof s.sound === 'boolean') base.sound = s.sound;
    if (typeof s.volume === 'number' && Number.isFinite(s.volume))
      base.volume = Math.min(1, Math.max(0, s.volume));
    base.autoplay = s.autoplay === true;
    const autoplayBuild = validAutoplayBuild(s.autoplayBuild)
      ? s.autoplayBuild
      : migrateAutoplayBuild(s.autoplayBuild);
    if (autoplayBuild)
      base.autoplayBuild = { mode: autoplayBuild.mode, targets: [...autoplayBuild.targets] };
    base.prologueSeen = s.prologueSeen === true;
    base.path = isCultivationPath(s.path) ? s.path : 'dual';
    const sect = SECTS.find((sect) => sect.id === base.mortal.member?.id);
    if (sect) base.path = sect.school;
    // 旧档土系魔道本命番天印校正为阴阳盘，继承炼器阶数。
    const migratingEarthStarter =
      (s.schema ?? 0) < 10 && base.path === 'demonic' && base.starter === 'meteor';
    if (migratingEarthStarter) {
      base.starter = 'vortex';
      base.artifacts = [...new Set([...base.artifacts, 'vortex'])];
    }
    alignStarterWithPath(base);
    if (migratingEarthStarter)
      base.forge.vortex = Math.max(base.forge.vortex || 0, base.forge.meteor || 0);
    // 已通关的旧档补齐成仙门槛；只补差额，不补发整局或妖王奖励。
    const ascensionCultivation =
      upgrading && base.completed.includes(FINAL_TRIAL_STAGE)
        ? Math.max(0, IMMORTAL_CULTIVATION - base.cultivation)
        : 0;
    base.cultivation += base.completed.includes(FINAL_TRIAL_STAGE) ? ascensionCultivation : 0;
    const realm = realmInfo(base.cultivation, base.completed.includes(FINAL_TRIAL_STAGE));
    base.journeyEnded = s.journeyEnded === true && realm.max;
    if (base.mortal.member) {
      base.mortal.member.dues = Math.min(base.mortal.member.dues, SECT_DUES[realm.index].stones);
      if (realm.max) base.mortal.member.dueAt = 0;
    }
    if (validBirthInheritance(base, s.birthInheritance))
      base.birthInheritance = { ...s.birthInheritance };
    restoreChronicle(base, s.chronicle, realm.step, realm.ascending);
    base.inheritanceValue =
      s.schema >= 39 && s.factsSeal?.v !== 1
        ? int(s.inheritanceValue)
        : base.birthInheritance
          ? inheritanceGiftValue(base.birthInheritance)
          : Object.hasOwn(base.chronicle.milestones, 'birth-inheritance')
            ? 100
            : 0;
    if (upgrading && ascensionCultivation > 0) {
      // 旧记录无法证明当年通关的灵根、难度和年岁，不补造相关成就。
      base.chronicle.milestones['realm-24'] ??= null;
    }
    syncHumanStories(base);
    claimArtifacts(base);
    syncTribulationClock(base);
    if (
      !base.journeyEnded &&
      ((s.pendingReincarnation === 'lifespan' &&
        Number.isFinite(lifespanInfo(base).limit) &&
        lifespanInfo(base).remaining === 0) ||
        (s.pendingReincarnation === 'tribulation' && tribulationDue(base)) ||
        (s.pendingReincarnation === 'ambush' &&
          base.mortal.marketSocial?.ambush?.snapshot.outcome === 'defeat') ||
        (s.pendingReincarnation === 'extreme' && isExtremeLife(base)))
    )
      base.pendingReincarnation = s.pendingReincarnation;
    // 旧极限档曾将自然寿尽写成战败；只校正已耗尽有限寿元的落幕。
    if (!newer && base.pendingReincarnation === 'extreme' && lifespanInfo(base).remaining === 0) {
      const at = base.chronicle.milestones['extreme-death'];
      base.chronicle.entries = base.chronicle.entries.filter(
        (entry) =>
          !(
            entry.age === at &&
            entry.title === '大道无情，生死有命' &&
            (entry.detail === '极限修行中战败身陨，这一世的问道之路至此落幕。' ||
              entry.detail === '极限战斗未完便离开，此世问道之路随之落幕。')
          ),
      );
      delete base.chronicle.milestones['extreme-death'];
      base.pendingReincarnation = null;
      endExtremeLife(base, 'defeat');
    }
    return { save: base, status: newer ? 'newer' : 'ok' };
  } catch {
    return { save: base, status: newer ? 'newer' : 'unreadable' };
  }
}
export function enterImmortalGate(save: SaveData) {
  if (
    save.journeyEnded ||
    save.pendingReincarnation ||
    !realmInfo(save.cultivation, save.completed.includes(FINAL_TRIAL_STAGE)).max
  )
    return false;
  save.journeyEnded = true;
  save.autoplay = false;
  save.tribulationReturn = null;
  recordChronicle(save, '叩入仙门', '此世仙途圆满，携人间旧忆走向大道深处。', 'immortal-gate');
  return true;
}
export function attuneSpiritRoot(
  save: SaveData,
  root: SpiritRootId,
  elements: ElementId[],
  random: () => number = Math.random,
) {
  const info = SPIRIT_ROOTS.find((r) => r.id === root);
  if (
    !info ||
    elements.length !== info.count ||
    new Set(elements).size !== elements.length ||
    !elements.every((id) => ELEMENTS.some((e) => e.id === id))
  )
    return false;
  const starter = initialStarter(elements, save.path, random);
  const bestRoot = easierSpiritRoot(save.spiritRoot, root);
  save.rootElements = [...elements];
  save.spiritRoot = root;
  save.adUsage = normalizeAdUsage(save.adUsage, bestRoot);
  grantRootArtifacts(save, starter);
  save.artifactDrops = save.artifactDrops.filter((id) => !save.artifacts.includes(id));
  save.starter = starter;
  recordCollectionAchievement(save);
  return true;
}
export function realmInfo(cultivation: number, finalTrialCleared = false) {
  let remaining = cultivation;
  let step = 0;
  while (step < (finalTrialCleared ? 24 : 23) && remaining >= realmCost(step)) {
    remaining -= realmCost(step);
    step++;
  }
  const ascending = step === 23 && !finalTrialCleared && remaining >= realmCost(step);
  return {
    step,
    index: Math.floor(step / 3),
    name:
      cultivation <= 0
        ? '凡人'
        : step === 24
          ? REALMS[8]
          : ascending
            ? '渡劫'
            : `${REALMS[Math.floor(step / 3)]}${['初期', '中期', '后期'][step % 3]}`,
    progress: remaining,
    needed: realmCost(step),
    max: step === 24,
    locked: step === 23 && !finalTrialCleared,
    ascending,
  };
}
// 原始经验曲线；每个大境界三阶合计以此为预算再重新分配。
export const baseRealmCost = (step: number) => Math.round(90 * 1.28 ** step);
export function realmCost(step: number) {
  // 每个大境界三阶合计完全保留；小突破提前，跨境界承担主要修为成本。
  const first = Math.floor(step / 3) * 3;
  const budget = baseRealmCost(first) + baseRealmCost(first + 1) + baseRealmCost(first + 2);
  const early = Math.round(budget / 9),
    middle = Math.round((budget * 1.25) / 9);
  return step % 3 === 0 ? early : step % 3 === 1 ? middle : budget - early - middle;
}

export const IMMORTAL_CULTIVATION = Array.from({ length: 24 }, (_, step) => realmCost(step)).reduce(
  (sum, cost) => sum + cost,
  0,
);
export function lifespanInfo(save: SaveData) {
  const realm = realmInfo(save.cultivation, save.completed.includes(FINAL_TRIAL_STAGE));
  const base = REALM_LIFESPANS[realm.index];
  const limit = base + save.lifespanBonus - save.lifespanSpent;
  return { age: save.age, base, limit, remaining: Math.max(0, limit - save.age) };
}
export function extendLifespan(save: SaveData) {
  const base = lifespanInfo(save).base;
  if (!Number.isFinite(base)) return 0;
  const years = Math.round(base * 0.3);
  save.lifespanBonus += years;
  return years;
}
export const TRIBULATION_INTERVAL = 20000;
export function syncTribulationClock(save: SaveData) {
  if (save.completed.includes(FINAL_TRIAL_STAGE)) {
    save.nextTribulationAge = 0;
    return;
  }
  if (
    !save.nextTribulationAge &&
    realmInfo(save.cultivation, save.completed.includes(FINAL_TRIAL_STAGE)).index >= 7
  )
    save.nextTribulationAge = save.age + TRIBULATION_INTERVAL;
}
export function tribulationDue(save: SaveData) {
  return (
    !save.completed.includes(FINAL_TRIAL_STAGE) &&
    save.nextTribulationAge > 0 &&
    save.age >= save.nextTribulationAge - 1e-9
  );
}
export function completeTribulation(save: SaveData, round: number) {
  if (!tribulationDue(save) || round !== save.tribulations + 1) return false;
  save.tribulations = round;
  save.nextTribulationAge += TRIBULATION_INTERVAL;
  recordChronicle(
    save,
    `踏破第 ${round} 次天劫`,
    '雷霆散尽，道心仍在。',
    round === 1 ? 'tribulation' : undefined,
  );
  if (round === 5)
    recordChronicle(save, '五劫不灭', '五度踏破天劫，雷霆不能损其道心。', 'five-tribulations');
  return true;
}
export const trainingYears = (save: SaveData, withCurio = true) => {
  const years = Math.round(10 / spiritRootInfo(save.spiritRoot).rate) / 10;
  return withCurio ? curioTrainingYears(save, years) : years;
};
export function retreatPlan(save: SaveData, requested: number) {
  if (
    !Number.isFinite(requested) ||
    requested <= 0 ||
    !Number.isSafeInteger(Math.round(requested * 10)) ||
    Math.abs(requested * 10 - Math.round(requested * 10)) > 1e-7 ||
    tribulationDue(save)
  )
    return null;
  const life = lifespanInfo(save);
  const immortal = !Number.isFinite(life.limit);
  const years =
    immortal && !save.completed.includes(FINAL_TRIAL_STAGE)
      ? Math.min(requested, (save.nextTribulationAge || save.age + TRIBULATION_INTERVAL) - save.age)
      : requested;
  if (years <= 0 || life.remaining <= years + 1e-9) return null;
  const chance = immortal ? 0 : years / life.limit;
  const major = realmInfo(save.cultivation, save.completed.includes(FINAL_TRIAL_STAGE)).index;
  const budget = realmCost(major * 3) + realmCost(major * 3 + 1) + realmCost(major * 3 + 2);
  // 未计养魂木时，天灵根投入整段寿元至多获得当前大境界总修为的 32%；历练仍是突破的主要来源。
  const minPercent = chance * 16 * spiritRootInfo(save.spiritRoot).rate * soulWoodMultiplier(save);
  const maxPercent = minPercent * 2;
  return {
    years,
    chance,
    cultivation: {
      budget,
      minPercent,
      maxPercent,
      min: Math.floor((budget * minPercent) / 100),
      max: Math.floor((budget * maxPercent) / 100),
    },
  };
}
export function retreat(save: SaveData, requested: number, random: () => number = Math.random) {
  const plan = retreatPlan(save, requested);
  if (!plan) return null;
  const { years, chance } = plan;
  syncTribulationClock(save);
  save.age += years;
  const gains = { vitality: 0, power: 0, speed: 0 };
  if (chance > 0 && random() < chance) {
    const key = (['vitality', 'power', 'speed'] as const)[Math.floor(random() * 3)];
    gains[key] = 1 + Math.floor(random() * 3);
    save.retreatBonus[key] += gains[key];
  }
  const { budget, minPercent, maxPercent } = plan.cultivation;
  const cultivation =
    chance > 0
      ? Math.floor((budget * (minPercent + (maxPercent - minPercent) * random())) / 100)
      : 0;
  recordChronicle(
    save,
    '闭关出关',
    `闭关 ${years.toFixed(1)} 年，修为 +${cultivation}。${
      Object.entries(gains)
        .filter(([, amount]) => amount > 0)
        .map(
          ([key, amount]) =>
            `${({ vitality: '气血', power: '法宝伤害', speed: '移速' } as Record<string, string>)[key]} +${amount}%`,
        )
        .join('、') || '根基未有额外感悟。'
    }`,
  );
  gainCultivation(save, cultivation);
  syncTribulationClock(save);
  return { years, gains, cultivation, cultivationPercent: (cultivation / budget) * 100 };
}
// 历练按秘境给出固定妖王奖励；终关重返旧王单独折算。
export function bossCultivationReward(stage: number, bossStage = stage) {
  return stage === FINAL_TRIAL_STAGE && bossStage !== FINAL_TRIAL_STAGE
    ? STAGE_BOSS_CULTIVATION[stage] * 0.4
    : STAGE_BOSS_CULTIVATION[stage];
}
const REALM_HP_BONUSES = [0, 45, 95, 155, 225, 310, 415, 545];
const REALM_DAMAGE_BONUSES = [0, 35, 75, 125, 185, 260, 355, 475];
export function realmBonuses(step: number): { hp: number; damage: number } {
  if (step >= 24) return realmBonuses(23);
  const major = Math.floor(step / 3);
  const minor = step - major;
  // 大境界累计收益；后期突破的增量随境界提高，避免被已有加成稀释。
  const hp = REALM_HP_BONUSES[major];
  const damage = REALM_DAMAGE_BONUSES[major];
  return { hp: hp + minor * 3, damage: (damage + minor * 2.5) / 100 };
}
export const realmHealthMultiplier = (step: number) =>
  2 ** Math.floor(Math.min(step, 23) / 3) * 1.1 ** (Math.min(step, 23) % 3) * (step >= 24 ? 3 : 1);
export const realmDamageMultiplier = (step: number) =>
  3 ** Math.floor(Math.min(step, 23) / 3) * 1.1 ** (Math.min(step, 23) % 3) * (step >= 24 ? 5 : 1);
function recordRealmChange(
  save: SaveData,
  before: ReturnType<typeof realmInfo>,
  spiritRoot = save.spiritRoot,
) {
  const after = realmInfo(save.cultivation, save.completed.includes(FINAL_TRIAL_STAGE));
  for (let step = before.step + 1; step <= after.step; step++)
    recordChronicle(
      save,
      `突破 · ${realmTitle(step)}`,
      step === 24 ? '七境皆破，渡劫功成，证得真仙。' : '修为凝成新境，气血与法宝威力提升。',
      `realm-${step}`,
    );
  if (after.step === 24 && before.step < 24 && spiritRoot === 'none')
    recordChronicle(save, '凡骨登仙', '无灵根亦证得真仙。', 'rootless-immortal');
  if (!before.ascending && after.ascending)
    recordChronicle(save, '渡劫待成仙', '修为已足，尚待踏破第七境。', 'ascension');
}
export function gainCultivation(save: SaveData, amount: number, spiritRoot = save.spiritRoot) {
  const before = realmInfo(save.cultivation, save.completed.includes(FINAL_TRIAL_STAGE));
  save.cultivation += amount;
  recordRealmChange(save, before, spiritRoot);
}
export function cultivationReward(
  run: {
    kills: number;
    level: number;
    difficulty: number;
    combatCultivation?: number;
    spiritRoot?: SpiritRootId;
    stage?: number;
  },
  bonus = 0,
) {
  const rate = cultivationRate(run.stage ?? 0);
  return Math.floor(
    ((run.kills * 0.7 + run.level * 8 + bonus) * rate + (run.combatCultivation || 0)) *
      DIFFICULTIES[run.difficulty].reward *
      spiritRootInfo(run.spiritRoot ?? 'heaven').rate,
  );
}
const FORGE_DAMAGE_BONUSES = [0, 8, 16, 24, 32, 40, 52, 68, 88, 114, 200];
export const forgeDamageBonus = (level: number) =>
  FORGE_DAMAGE_BONUSES[Math.min(MAX_FORGE_LEVEL, Math.max(0, Math.floor(level)))] / 100;
export const forgeCost = (level: number, save?: SaveData) => {
  const advanced = Math.max(0, level - 4) ** 2;
  return {
    iron: 3 + level * 6 + advanced * 18,
    stones: Math.ceil(
      (35 + level * 30 + advanced * 90) * (save && ownsCurio(save, 'jade-book') ? 0.7 : 1),
    ),
  };
};
export function train(save: SaveData, kind: keyof SaveData['training']) {
  const cost = trainingCost(save.training[kind], save);
  const years = trainingYears(save);
  if (
    save.training[kind] >= 20 ||
    save.stones < cost ||
    lifespanInfo(save).remaining <= years + 1e-9 ||
    tribulationDue(save)
  )
    return false;
  syncTribulationClock(save);
  save.stones -= cost;
  save.age += years;
  save.training[kind]++;
  recordChronicle(
    save,
    '修习根基',
    `${{ vitality: '锻体', power: '悟道', speed: '身法' }[kind]}修至 ${save.training[kind]} 阶，耗时 ${years} 年。`,
  );
  recordTrainingMastery(save);
  return true;
}
export function recordTrainingMastery(save: SaveData) {
  if (Object.values(save.training).every((level) => level >= 20))
    recordChronicle(save, '三元归一', '淬体、悟道与身法皆修至二十阶。', 'training-master');
}
export function forge(save: SaveData, id: string) {
  if (!save.artifacts.includes(id) || !TREASURES.some((t) => t.id === id)) return false;
  const level = save.forge[id] || 0;
  const cost = forgeCost(level, save);
  if (level >= MAX_FORGE_LEVEL || save.stones < cost.stones || save.iron < cost.iron) return false;
  save.stones -= cost.stones;
  save.iron -= cost.iron;
  save.forge[id] = level + 1;
  recordChronicle(save, '炼器有成', `${treasure(id).name}炼器至 ${level + 1} 阶。`);
  if (level + 1 === MAX_FORGE_LEVEL)
    recordChronicle(save, '炉火纯青', '首次将法宝炼至十阶。', 'forge');
  return true;
}
export function dropArtifacts(save: SaveData, random: () => number) {
  const pool = TREASURES.filter(
    (t) => !save.artifacts.includes(t.id) && !save.artifactDrops.includes(t.id),
  );
  const dropped: string[] = [];
  while (pool.length && dropped.length < 3) {
    const [item] = pool.splice(Math.floor(random() * pool.length), 1);
    dropped.push(item.id);
  }
  save.artifactDrops.push(...dropped);
  claimArtifacts(save);
  return dropped;
}
export function claimArtifacts(save: SaveData) {
  const claimed = save.artifactDrops.filter((id) => !save.artifacts.includes(id));
  save.artifacts.push(...claimed);
  if (save.mortal.auction)
    save.mortal.auction.releasedArtifacts = save.mortal.auction.releasedArtifacts.filter(
      (id) => !claimed.includes(id),
    );
  save.artifactDrops = [];
  if (claimed.length)
    recordChronicle(save, '妖王遗宝', `收藏${claimed.map((id) => treasure(id).name).join('、')}。`);
  recordCollectionAchievement(save);
  return claimed;
}
export function settleRun(
  save: SaveData,
  run: {
    stage: number;
    difficulty: number;
    kills: number;
    time: number;
    victory: boolean;
    iron: number;
    level: number;
    creditedCultivation?: number;
    combatCultivation?: number;
    spiritRoot?: SpiritRootId;
    path?: CultivationPath;
    startedImmortal?: boolean;
    loot?: { curios?: Record<string, number> };
  },
) {
  const multiplier = DIFFICULTIES[run.difficulty].reward;
  const stoneRate = STAGE_STONE_RATES[run.stage];
  const firstClearCultivation =
    run.victory && run.stage === 0 && !save.completed.includes(0)
      ? Math.floor(
          FIRST_STAGE_CLEAR_CULTIVATION *
            multiplier *
            spiritRootInfo(run.spiritRoot ?? save.spiritRoot).rate,
        )
      : 0;
  const cultivation =
    firstClearCultivation +
    cultivationReward(
      { ...run, spiritRoot: run.spiritRoot ?? save.spiritRoot },
      run.victory ? 100 + run.stage * 50 : 0,
    );
  const cultivationRemaining = cultivation - int(run.creditedCultivation, cultivation);
  // 先结算原奖励，再补足成仙缺口；不乘灵根、难度或药效，不追回超额修为。
  const ascensionCultivation =
    run.victory && run.stage === FINAL_TRIAL_STAGE
      ? Math.max(0, IMMORTAL_CULTIVATION - save.cultivation - cultivationRemaining)
      : 0;
  const rewards = {
    stones: Math.floor(
      (run.kills * stoneRate.kill +
        run.time * stoneRate.second +
        (run.victory ? STAGES[run.stage].reward : 0)) *
        multiplier,
    ),
    cultivation: cultivation + ascensionCultivation,
    firstClearCultivation,
    ascensionCultivation,
    cultivationRemaining: cultivationRemaining + ascensionCultivation,
    iron: run.iron + (run.victory ? 3 + run.stage * 2 : 0),
  };
  for (const [id, count] of Object.entries(run.loot?.curios ?? {})) {
    if (isCurio(id) && count === 1 && grantCurio(save, id)) {
      recordCurioAchievement(save);
      recordChronicle(
        save,
        '妖王奇缘',
        `于${STAGES[run.stage].name}寻得${curioName(id)}，已收入行囊。`,
      );
    }
  }
  save.stones += rewards.stones;
  save.iron += rewards.iron;
  gainCultivation(save, rewards.cultivationRemaining, run.spiritRoot ?? save.spiritRoot);
  save.runs++;
  save.bestKills = Math.max(save.bestKills, run.kills);
  if (run.victory) {
    const before = realmInfo(save.cultivation, save.completed.includes(FINAL_TRIAL_STAGE));
    save.unlocked = Math.max(save.unlocked, Math.min(STAGES.length - 1, run.stage + 1));
    if (!save.completed.includes(run.stage)) save.completed.push(run.stage);
    if (
      isExtremeLife(save) &&
      run.difficulty >= 1 &&
      run.stage === FINAL_TRIAL_STAGE &&
      STAGES.every((_, index) => save.completed.includes(index))
    )
      recordChronicle(save, '生死证道', '以极限模式一命踏破七境，成就真仙。', 'one-life-clear');
    if (ascensionCultivation > 0)
      recordChronicle(save, '七劫登仙', `尽破七劫，补足成仙修为 ${ascensionCultivation}。`);
    recordChronicle(
      save,
      `踏破 · ${STAGES[run.stage].name}`,
      `击败${STAGES[run.stage].boss}，首次通关此境。`,
      `stage-${run.stage}`,
    );
    const path = isCultivationPath(run.path) ? run.path : save.path;
    save.chronicle.milestones[`path-${path}`] ??= save.age;
    if (CULTIVATION_PATHS.every(({ id }) => `path-${id}` in save.chronicle.milestones))
      recordChronicle(save, '三道皆证', '正道、魔道与兼修皆有通关之证。', 'three-paths');
    recordRealmChange(save, before, run.spiritRoot ?? save.spiritRoot);
    if (
      run.stage === FINAL_TRIAL_STAGE &&
      run.difficulty === DIFFICULTIES.length - 1 &&
      !(run.startedImmortal ?? before.step >= 24) &&
      realmInfo(save.cultivation, true).step === 24
    )
      recordChronicle(save, '逆天改命', '以天劫降临难度踏破第七境，证得真仙。', 'hard-immortal');
  }
  syncTribulationClock(save);
  return rewards;
}
