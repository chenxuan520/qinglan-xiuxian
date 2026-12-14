import {
  FINAL_TRIAL_STAGE,
  MAX_FORGE_LEVEL,
  TREASURES,
  allowsSchool,
  treasure,
  type CultivationPath,
} from '../../../src/core/data.ts';
import { isExtremeLife } from '../../../src/core/life-mode.ts';
import {
  alignStarterWithPath,
  forge,
  forgeCost,
  lifespanInfo,
  train,
  trainingCost,
  trainingYears,
  tribulationDue,
  type SaveData,
} from '../../../src/core/progress.ts';
import { seekArtifact, seekingQuote } from '../../../src/items/artifact-seeking.ts';
import { CURIO_IDS, curioCycle, type CurioId } from '../../../src/items/curio-data.ts';
import {
  MEDICINES,
  activeMedicines,
  medicineInfo,
  refreshMedicineShop,
} from '../../../src/items/medicine-data.ts';
import { buyMedicine, medicineUseReason, useMedicine } from '../../../src/items/medicine.ts';
import {
  AUCTION_CURIO_LOT,
  AUCTION_HALLS,
  type AuctionItem,
} from '../../../src/market/auction-data.ts';
import { auctionValue } from '../../../src/market/auction-items.ts';
import {
  auctionDues,
  auctionFee,
  auctionHallLimit,
  auctionHallReason,
  auctionSellReason,
  prepareAuction,
  selectAuctionHall,
} from '../../../src/market/auction.ts';
import {
  auctionBuyReason,
  auctionLots,
  buyAuction,
  sellAuction,
} from '../../../src/market/auction-trade.ts';
import { curioSeekingQuote, seekCurio } from '../../../src/market/curio-market.ts';
import { ironTradeQuote } from '../../../src/market/iron-market.ts';
import {
  executeMarketShop,
  marketShopQuote,
  marketShopStamp,
} from '../../../src/market/market-shop.ts';
import { venueStamp } from '../../../src/market/market-venues.ts';
import { beginSectMarketVisit, sectMarketOpen } from '../../../src/sect/sect-market.ts';
import {
  executeSectService,
  sectServiceChoices,
  sectServiceQuote,
  sectServiceStamp,
} from '../../../src/sect/sect-services.ts';
import { serviceDues, serviceReason } from '../../../src/services/service-preflight.ts';
import { SECTS } from '../../../src/town/mortal-data.ts';
import {
  entryCost,
  joinSect,
  leaveSect,
  resolveActivity,
  sectDuesPending,
  sectEntryMedicinePool,
  startActivity,
  studyPlan,
  tradeIron,
} from '../../../src/town/mortal.ts';
import { freshTownPopulation } from '../../../src/town/town-population.ts';

export const MACRO_WEAPON_COUNT = TREASURES.length; // 36
export const MACRO_SECT_COUNT = SECTS.length; // 16
export const COMMON_MEDICINES = MEDICINES.filter((m) => m.tier === '凡品'); // 8
export const SEEKABLE_CURIOS: readonly CurioId[] = CURIO_IDS.slice(1); // 8 (excludes heaven-bottle)
export const MACRO_MED_COUNT = COMMON_MEDICINES.length; // 8
export const MACRO_CURIO_COUNT = SEEKABLE_CURIOS.length; // 8

export const ACT_FIGHT_BASE = 0; // 0..8 (0..5: S0..S5 d0, 6: maxS d1, 7: maxS d2, 8: Trial S6 d0)
export const ACT_TRAIN_BASE = 9; // 9..11 (vitality, power, speed)
export const ACT_FORGE_BASE = 12; // 12..47 (36 treasures)
export const ACT_STARTER_BASE = 48; // 48..83 (36 treasures)
export const ACT_SEEK_ART_BASE = 84; // 84..119 (36 treasures)
export const ACT_JOIN_SECT_BASE = 120; // 120..135 (16 sects)
export const ACT_STUDY = 136;
export const ACT_LEAVE_SECT = 137;
export const ACT_PATH_BASE = 138; // 138..140 (orthodox, demonic, dual)
export const ACT_IRON_BASE = 141; // 141..144 (buy1, buy10, sell1, sell10)
export const ACT_MED_COMMON_BASE = 145; // 145..152 (8 凡品 medicines)
export const ACT_MED_SPECIAL = 153; // use best owned 灵品/珍品 medicine
export const ACT_SEEK_CURIO_BASE = 154; // 154..161 (8 seekable curios)
export const ACT_JOB_ESCORT = 162;
export const ACT_JOB_FISHING = 163;
export const ACT_AUCTION_HALL_BASE = 164; // 164..166 (hall 0, 1, 2)
export const ACT_AUCTION_BUY_BASE = 167; // 167..174 (lots 0..7)
export const ACT_AUCTION_SELL_BEST = 175;
export const ACT_SHOP_EXCHANGE_MED = 176;
export const ACT_SHOP_SALVAGE = 177;
export const ACT_SECT_SERVICE = 178;
export const MACRO_NUM_ACTIONS = 179;

export const MAX_PREP_OPS_PER_CYCLE = 16;

export const PATH_LIST: readonly CultivationPath[] = ['orthodox', 'demonic', 'dual'];
export const TRAIN_KINDS: readonly (keyof SaveData['training'])[] = ['vitality', 'power', 'speed'];
export const IRON_TRADES: readonly { buy: boolean; qty: number }[] = [
  { buy: true, qty: 1 },
  { buy: true, qty: 10 },
  { buy: false, qty: 1 },
  { buy: false, qty: 10 },
];

export const SCALAR_ACTION_INDICES: readonly number[] = [
  0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 136, 137, 138, 139, 140, 141, 142, 143, 144, 153, 162, 163,
  164, 165, 166, 167, 168, 169, 170, 171, 172, 173, 174, 175, 176, 177, 178,
]; // 39 scalar actions

export interface MacroCycleState {
  prepOps: number;
  starterSwitched: boolean;
  sectChanged: boolean;
  pathSwitched: boolean;
  boughtIron: boolean;
  soldIron: boolean;
  auctionHallSwitched: boolean;
  lastBattleWon: boolean;
  lastBattleStage: number;
  consecutiveFails: number;
}

export function createMacroCycleState(): MacroCycleState {
  return {
    prepOps: 0,
    starterSwitched: false,
    sectChanged: false,
    pathSwitched: false,
    boughtIron: false,
    soldIron: false,
    auctionHallSwitched: false,
    lastBattleWon: false,
    lastBattleStage: 0,
    consecutiveFails: 0,
  };
}

export function resetCycleAfterBattle(cycle: MacroCycleState, stage: number, won: boolean): void {
  cycle.prepOps = 0;
  cycle.starterSwitched = false;
  cycle.sectChanged = false;
  cycle.pathSwitched = false;
  cycle.boughtIron = false;
  cycle.soldIron = false;
  cycle.auctionHallSwitched = false;
  cycle.lastBattleWon = won;
  cycle.lastBattleStage = stage;
  cycle.consecutiveFails = won ? 0 : cycle.consecutiveFails + 1;
}

function makeDetRng(save: SaveData): () => number {
  let s =
    (save.medicine.recipeSeed ^ Math.imul(Math.floor(save.age * 10) + 1, 2654435761)) >>> 0 || 1;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

export function syncMacroMarketAndShop(save: SaveData, rng = makeDetRng(save)): void {
  refreshMedicineShop(save.medicine, save.age, rng);
  if (
    sectMarketOpen(save) &&
    !save.mortal.marketSocial?.ambush &&
    (!save.mortal.sectMarket || save.age >= save.mortal.sectMarket.openedAt + 1 - 1e-9)
  ) {
    if (!save.mortal.population) save.mortal.population = freshTownPopulation(save.age, rng);
    beginSectMarketVisit(save);
  }
  if (save.mortal.sectMarket && save.mortal.population) {
    prepareAuction(save);
  }
}

function canActBase(save: SaveData): boolean {
  return (
    !save.journeyEnded &&
    !save.pendingReincarnation &&
    !save.mortal.marketSocial?.ambush &&
    !save.mortal.activity &&
    !sectDuesPending(save) &&
    !tribulationDue(save) &&
    lifespanInfo(save).remaining > 0
  );
}

function medTierRank(tier: string): number {
  return tier === '珍品' ? 2 : tier === '灵品' ? 1 : 0;
}

function weakestReplaceableActiveMed(save: SaveData, targetTier: string): string | null {
  const targetRank = medTierRank(targetTier);
  const active = activeMedicines(save.medicine, save.age);
  let bestId: string | null = null;
  let bestRank = targetRank;
  let bestRem = Infinity;
  for (const m of active) {
    const rank = medTierRank(m.tier);
    if (rank >= targetRank) continue;
    const rem = (save.medicine.active[m.id] || 0) - save.age;
    if (rank < bestRank || (rank === bestRank && rem < bestRem)) {
      bestRank = rank;
      bestRem = rem;
      bestId = m.id;
    }
  }
  return bestId;
}

function canUseTimedSpecialWithReplace(save: SaveData, m: (typeof MEDICINES)[number]): boolean {
  if ((save.medicine.bag[m.id] || 0) <= 0) return false;
  if ((save.medicine.active[m.id] || 0) > save.age + 200) return false;
  const reason = medicineUseReason(save, m.id, false, 1);
  if (reason === '') return true;
  return (
    reason === '三种药效已满，可先散去一种' && weakestReplaceableActiveMed(save, m.tier) !== null
  );
}

export function bestSpecialMedicine(save: SaveData): string | null {
  const priority = ['butian', 'peiying', 'jiuqu', 'huiyang'];
  for (const id of priority) {
    if ((save.medicine.bag[id] || 0) > 0 && medicineUseReason(save, id, false, 1) === '') {
      if (id === 'huiyang') {
        const life = lifespanInfo(save);
        if (!Number.isFinite(life.limit) || life.remaining > life.limit * 0.75) continue;
      }
      return id;
    }
  }
  const timed = MEDICINES.filter(
    (m) => m.tier !== '凡品' && m.years > 0 && canUseTimedSpecialWithReplace(save, m),
  ).sort(
    (a, b) => medTierRank(b.tier) - medTierRank(a.tier) || b.stage - a.stage || b.years - a.years,
  );
  return timed.length > 0 ? timed[0].id : null;
}

const EXCHANGE_PRIORITIES: Record<'珍品' | '灵品' | '凡品', readonly string[]> = {
  珍品: ['dulong', 'dingling', 'xuling', 'lingru', 'mingqing', 'xuepo', 'wuchang', 'jiangyun'],
  灵品: ['heqi', 'zhenyuan', 'zhiyuan', 'zengyuan', 'juyuan', 'jiangchen', 'fenyuan', 'lianqi'],
  凡品: ['chousui', 'huanglong', 'jinsui', 'huxin', 'yangjing', 'yingxiang', 'bigu', 'qingling'],
};

function topProtectedWeapons(save: SaveData, keepLegal = 2): Set<string> {
  const keep = new Set<string>([save.starter]);
  const rankedLegal = save.artifacts
    .filter((id) => allowsSchool(save.path, treasure(id).school))
    .sort((a, b) => (save.forge[b] || 0) - (save.forge[a] || 0));
  for (let i = 0; i < Math.min(keepLegal, rankedLegal.length); i++) keep.add(rankedLegal[i]);
  return keep;
}

export function bestAuctionSellCandidate(save: SaveData): AuctionItem | null {
  const visit = save.mortal.sectMarket?.visit;
  if (visit === undefined || !save.mortal.auction) return null;
  const protectedW = topProtectedWeapons(save, 2);
  let bestItem: AuctionItem | null = null;
  let bestVal = 0;

  for (const wid of save.artifacts) {
    if (protectedW.has(wid) && allowsSchool(save.path, treasure(wid).school)) continue;
    const item: AuctionItem = {
      kind: 'artifact',
      id: wid,
      quantity: 1,
      forgeLevel: save.forge[wid] || 0,
    };
    if (auctionSellReason(save, item, visit, false) !== '') continue;
    const val = auctionValue(item, save);
    if (val > bestVal) {
      bestVal = val;
      bestItem = item;
    }
  }

  for (const m of MEDICINES) {
    if (m.years <= 0) continue;
    const qty = save.medicine.bag[m.id] || 0;
    if (qty <= 0) continue;
    const surplus =
      qty >= 2 ||
      (save.medicine.active[m.id] || 0) > save.age + 200 ||
      (m.tier === '凡品' && save.unlocked >= 2);
    if (!surplus) continue;
    const item: AuctionItem = { kind: 'medicine', id: m.id, quantity: 1, forgeLevel: 0 };
    if (auctionSellReason(save, item, visit, false) !== '') continue;
    const val = auctionValue(item, save);
    if (val > bestVal) {
      bestVal = val;
      bestItem = item;
    }
  }

  return bestItem;
}

export function bestShopExchangeChoice(save: SaveData): string | null {
  for (const tier of ['珍品', '灵品', '凡品'] as const) {
    const order = EXCHANGE_PRIORITIES[tier];
    for (let toIdx = 0; toIdx < order.length; toIdx++) {
      const toId = order[toIdx];
      if ((save.medicine.bag[toId] || 0) > 0 || (save.medicine.active[toId] || 0) > save.age) {
        continue;
      }
      for (let fromIdx = order.length - 1; fromIdx > toIdx; fromIdx--) {
        const fromId = order[fromIdx];
        if ((save.medicine.bag[fromId] || 0) < 2) continue;
        const ch = `${fromId}@${toId}`;
        if (marketShopQuote(save, 'medicine', ch, false).reason === '') return ch;
      }
    }
  }
  return null;
}

export function bestShopSalvageChoice(save: SaveData): string | null {
  const protectedW = topProtectedWeapons(save, 1);
  let bestWid: string | null = null;
  let lowestForge = Infinity;
  for (const wid of save.artifacts) {
    if (protectedW.has(wid)) continue;
    const fl = save.forge[wid] || 0;
    if (fl <= 0) continue;
    if (marketShopQuote(save, 'stalls', wid, false).reason !== '') continue;
    if (fl < lowestForge) {
      lowestForge = fl;
      bestWid = wid;
    }
  }
  return bestWid;
}

export function bestSectServiceChoice(save: SaveData): string | null {
  const sid = save.mortal.member?.id;
  if (!sid) return null;
  const protectedW = sid === 'bone' ? topProtectedWeapons(save, 2) : null;
  const choices = sectServiceChoices(save);
  for (const ch of choices) {
    if (protectedW && protectedW.has(ch.id)) continue;
    const q = sectServiceQuote(save, ch.id, false);
    if (!q.reason && save.iron >= q.iron && save.stones >= q.stones + q.reserve) {
      return ch.id;
    }
  }
  return null;
}

export function computeMacroLegalMask(
  save: SaveData,
  cycle: MacroCycleState,
  maskOut: Uint8Array = new Uint8Array(MACRO_NUM_ACTIONS),
): Uint8Array {
  syncMacroMarketAndShop(save);
  maskOut.fill(0);

  const maxNormalStage = Math.min(5, save.unlocked);
  for (let s = 0; s <= maxNormalStage; s++) {
    maskOut[ACT_FIGHT_BASE + s] = 1;
  }
  if (!isExtremeLife(save) && save.unlocked >= 1) maskOut[ACT_FIGHT_BASE + 6] = 1;
  if (save.unlocked >= 2) maskOut[ACT_FIGHT_BASE + 7] = 1;
  if ([0, 1, 2, 3, 4, 5].every((s) => save.completed.includes(s)) && !save.completed.includes(6)) {
    maskOut[ACT_FIGHT_BASE + 8] = 1;
  }

  if (cycle.prepOps >= MAX_PREP_OPS_PER_CYCLE || !canActBase(save)) {
    return maskOut;
  }

  const life = lifespanInfo(save);

  // 9..11: Training
  const tYears = trainingYears(save);
  for (let i = 0; i < TRAIN_KINDS.length; i++) {
    const kind = TRAIN_KINDS[i];
    const lv = save.training[kind];
    if (lv < 20 && save.stones >= trainingCost(lv, save) && life.remaining > tYears + 1e-9) {
      maskOut[ACT_TRAIN_BASE + i] = 1;
    }
  }

  // 12..119: Weapons (Forge, Equip Starter, Seek Artifact)
  const inMarket = !!save.mortal.sectMarket;
  for (let i = 0; i < MACRO_WEAPON_COUNT; i++) {
    const t = TREASURES[i];
    const legalSchool = allowsSchool(save.path, t.school);
    const owned = save.artifacts.includes(t.id);
    if (owned && legalSchool) {
      const fl = save.forge[t.id] || 0;
      const cost = forgeCost(fl, save);
      if (fl < MAX_FORGE_LEVEL && save.stones >= cost.stones && save.iron >= cost.iron) {
        maskOut[ACT_FORGE_BASE + i] = 1;
      }
      if (save.starter !== t.id && !cycle.starterSwitched) {
        maskOut[ACT_STARTER_BASE + i] = 1;
      }
    } else if (!owned && legalSchool && inMarket) {
      const q = seekingQuote(save, t.id, false, false);
      if (!q.reason && save.stones >= q.price + q.reserve) {
        maskOut[ACT_SEEK_ART_BASE + i] = 1;
      }
    }
  }

  // 120..137: Sects
  if (!save.mortal.member) {
    if (
      !cycle.sectChanged &&
      save.stones >= entryCost(save) &&
      sectEntryMedicinePool(save).length > 0
    ) {
      maskOut.fill(1, ACT_JOIN_SECT_BASE, ACT_JOIN_SECT_BASE + MACRO_SECT_COUNT);
    }
  } else {
    const plan = studyPlan(save);
    const tribOk =
      save.completed.includes(FINAL_TRIAL_STAGE) ||
      !save.nextTribulationAge ||
      save.nextTribulationAge > save.age + plan.years + 1e-9;
    if (
      plan.eligible &&
      life.remaining > plan.years + 1e-9 &&
      save.stones >= plan.stones + serviceDues(save, plan.years) &&
      tribOk
    ) {
      maskOut[ACT_STUDY] = 1;
    }
    if (!cycle.sectChanged) {
      maskOut[ACT_LEAVE_SECT] = 1;
    }
  }

  // 138..140: Path switch (only when not a sect member)
  if (!save.mortal.member && !cycle.pathSwitched) {
    for (let i = 0; i < PATH_LIST.length; i++) {
      if (save.path !== PATH_LIST[i]) maskOut[ACT_PATH_BASE + i] = 1;
    }
  }

  // 141..144: Iron market trade
  for (let i = 0; i < IRON_TRADES.length; i++) {
    const tr = IRON_TRADES[i];
    if (tr.buy && cycle.soldIron) continue;
    if (!tr.buy && cycle.boughtIron) continue;
    const q = ironTradeQuote(save, tr.buy, tr.qty);
    if (!q.reason) maskOut[ACT_IRON_BASE + i] = 1;
  }

  // 145..152: 8 凡品 shop medicines (use from bag or buy + use 1)
  const activeCount = activeMedicines(save.medicine, save.age).length;
  const shop = save.medicine.shop;
  for (let i = 0; i < MACRO_MED_COUNT; i++) {
    const m = COMMON_MEDICINES[i];
    const activeUntil = save.medicine.active[m.id] || 0;
    if (activeUntil > save.age + 40) continue;
    if ((save.medicine.bag[m.id] || 0) > 0) {
      if (medicineUseReason(save, m.id, false, 1) === '') maskOut[ACT_MED_COMMON_BASE + i] = 1;
    } else if (
      shop &&
      shop.ids.includes(m.id) &&
      (shop.bought?.[m.id] || 0) < 3 &&
      save.stones >= m.price &&
      (activeCount < 3 || activeUntil > save.age)
    ) {
      maskOut[ACT_MED_COMMON_BASE + i] = 1;
    }
  }

  // 153: Use best owned 灵品/珍品 medicine in bag
  if (bestSpecialMedicine(save)) {
    maskOut[ACT_MED_SPECIAL] = 1;
  }

  // 154..161: Seek 8 seekable curios
  if (inMarket) {
    for (let i = 0; i < MACRO_CURIO_COUNT; i++) {
      const cid = SEEKABLE_CURIOS[i];
      const q = curioSeekingQuote(save, cid, false, false);
      if (!q.reason && save.stones >= q.price + q.reserve) {
        maskOut[ACT_SEEK_CURIO_BASE + i] = 1;
      }
    }
  }

  // 162..163: Mortal town jobs (escort 2y, fishing 1y)
  if (serviceReason(save, 2, false) === '' && save.stones >= serviceDues(save, 2)) {
    maskOut[ACT_JOB_ESCORT] = 1;
  }
  if (serviceReason(save, 1, false) === '' && save.stones >= serviceDues(save, 1)) {
    maskOut[ACT_JOB_FISHING] = 1;
  }

  // 164..175: Auction house (switch halls, buy lots 0..7, sell unused)
  const auctionVisit = save.mortal.sectMarket?.visit;
  if (inMarket && save.mortal.auction && auctionVisit !== undefined) {
    if (!cycle.auctionHallSwitched) {
      for (let h = 0; h < AUCTION_HALLS.length; h++) {
        if (
          save.mortal.auction.hall !== h &&
          (h <= auctionHallLimit(save) ||
            save.stones - auctionDues(save) >= AUCTION_HALLS[h].admission)
        ) {
          maskOut[ACT_AUCTION_HALL_BASE + h] = 1;
        }
      }
    }
    if (auctionHallReason(save, save.mortal.auction.hall) === '') {
      const lots = auctionLots(save);
      const avail = save.stones - auctionDues(save);
      for (let s = 0; s < Math.min(8, lots.length); s++) {
        const lot = lots[s];
        const curioOk =
          lot.index !== AUCTION_CURIO_LOT ||
          (save.curios.consignment?.cycle !== undefined &&
            save.curios.consignment.cycle === curioCycle(save.age));
        if (
          curioOk &&
          avail >= lot.start + auctionFee(lot.start) &&
          auctionBuyReason(save, lot.index, auctionVisit, false) === ''
        ) {
          maskOut[ACT_AUCTION_BUY_BASE + s] = 1;
        }
      }
    }
    if (bestAuctionSellCandidate(save) !== null) {
      maskOut[ACT_AUCTION_SELL_BEST] = 1;
    }
  }

  // 176..178: Market shop (2-for-1 timed med, salvage forge) & sect service
  if (inMarket) {
    if (bestShopExchangeChoice(save) !== null) maskOut[ACT_SHOP_EXCHANGE_MED] = 1;
    if (bestShopSalvageChoice(save) !== null) maskOut[ACT_SHOP_SALVAGE] = 1;
    if (save.mortal.member && bestSectServiceChoice(save) !== null) maskOut[ACT_SECT_SERVICE] = 1;
  }

  return maskOut;
}

export function resolveFightAction(
  save: SaveData,
  action: number,
): { stage: number; difficulty: number } | null {
  const baseDiff = isExtremeLife(save) ? 1 : 0;
  if (action >= 0 && action <= 5) {
    const stage = Math.min(Math.min(5, save.unlocked), action);
    return { stage, difficulty: baseDiff };
  }
  if (action === 6) {
    return isExtremeLife(save) ? null : { stage: Math.min(5, save.unlocked), difficulty: 1 };
  }
  if (action === 7) return { stage: Math.min(5, save.unlocked), difficulty: 2 };
  if (action === 8) return { stage: FINAL_TRIAL_STAGE, difficulty: baseDiff };
  return null;
}

export function executeMacroPrepAction(
  save: SaveData,
  action: number,
  cycle: MacroCycleState,
  rng: () => number,
): { ok: boolean; isFight: boolean; stage?: number; difficulty?: number } {
  if (action >= 0 && action <= 8) {
    const target = resolveFightAction(save, action);
    if (!target) return { ok: false, isFight: false };
    return { ok: true, isFight: true, stage: target.stage, difficulty: target.difficulty };
  }

  syncMacroMarketAndShop(save);
  let ok = false;

  if (action >= ACT_TRAIN_BASE && action < ACT_TRAIN_BASE + 3) {
    const kind = TRAIN_KINDS[action - ACT_TRAIN_BASE];
    ok = train(save, kind);
  } else if (action >= ACT_FORGE_BASE && action < ACT_FORGE_BASE + MACRO_WEAPON_COUNT) {
    const wid = TREASURES[action - ACT_FORGE_BASE].id;
    ok = forge(save, wid);
  } else if (action >= ACT_STARTER_BASE && action < ACT_STARTER_BASE + MACRO_WEAPON_COUNT) {
    const t = TREASURES[action - ACT_STARTER_BASE];
    if (
      !cycle.starterSwitched &&
      save.artifacts.includes(t.id) &&
      allowsSchool(save.path, t.school) &&
      save.starter !== t.id
    ) {
      save.starter = t.id;
      cycle.starterSwitched = true;
      ok = true;
    }
  } else if (action >= ACT_SEEK_ART_BASE && action < ACT_SEEK_ART_BASE + MACRO_WEAPON_COUNT) {
    const wid = TREASURES[action - ACT_SEEK_ART_BASE].id;
    ok = !!seekArtifact(save, wid, venueStamp(save), false, false);
  } else if (action >= ACT_JOIN_SECT_BASE && action < ACT_JOIN_SECT_BASE + MACRO_SECT_COUNT) {
    const sid = SECTS[action - ACT_JOIN_SECT_BASE].id;
    if (!cycle.sectChanged) {
      ok = joinSect(save, sid, undefined, rng);
      if (ok) cycle.sectChanged = true;
    }
  } else if (action === ACT_STUDY) {
    ok = startActivity(save, 'study', rng);
    if (ok) {
      for (
        let g = 0;
        g < 10 && save.mortal.activity && !sectDuesPending(save) && !tribulationDue(save);
        g++
      ) {
        if (!resolveActivity(save, rng)) break;
      }
    }
  } else if (action === ACT_LEAVE_SECT) {
    if (!cycle.sectChanged) {
      ok = leaveSect(save, false);
      if (ok) cycle.sectChanged = true;
    }
  } else if (action >= ACT_PATH_BASE && action < ACT_PATH_BASE + 3) {
    const p = PATH_LIST[action - ACT_PATH_BASE];
    if (!save.mortal.member && !cycle.pathSwitched && save.path !== p) {
      save.path = p;
      alignStarterWithPath(save);
      cycle.pathSwitched = true;
      ok = true;
    }
  } else if (action >= ACT_IRON_BASE && action < ACT_IRON_BASE + 4) {
    const tr = IRON_TRADES[action - ACT_IRON_BASE];
    ok = tradeIron(save, tr.buy, tr.qty);
    if (ok) {
      if (tr.buy) cycle.boughtIron = true;
      else cycle.soldIron = true;
    }
  } else if (action >= ACT_MED_COMMON_BASE && action < ACT_MED_COMMON_BASE + MACRO_MED_COUNT) {
    const m = COMMON_MEDICINES[action - ACT_MED_COMMON_BASE];
    if ((save.medicine.bag[m.id] || 0) > 0) {
      ok = useMedicine(save, m.id, false, 1, rng).ok;
    } else if (buyMedicine(save, m.id)) {
      ok = useMedicine(save, m.id, false, 1, rng).ok;
    }
  } else if (action === ACT_MED_SPECIAL) {
    const id = bestSpecialMedicine(save);
    if (id) {
      const m = MEDICINES.find((x) => x.id === id);
      if (
        m &&
        m.years > 0 &&
        !((save.medicine.active[id] || 0) > save.age) &&
        activeMedicines(save.medicine, save.age).length >= 3 &&
        medicineUseReason(save, id, false, 1) === '三种药效已满，可先散去一种'
      ) {
        const dropId = weakestReplaceableActiveMed(save, m.tier);
        if (dropId) delete save.medicine.active[dropId];
      }
      ok = useMedicine(save, id, false, 1, rng).ok;
    }
  } else if (action >= ACT_SEEK_CURIO_BASE && action < ACT_SEEK_CURIO_BASE + MACRO_CURIO_COUNT) {
    const cid = SEEKABLE_CURIOS[action - ACT_SEEK_CURIO_BASE];
    ok = !!seekCurio(save, cid, venueStamp(save), false, false);
  } else if (action === ACT_JOB_ESCORT || action === ACT_JOB_FISHING) {
    ok = startActivity(save, action === ACT_JOB_ESCORT ? 'escort' : 'fishing', rng);
    if (ok) {
      for (
        let g = 0;
        g < 10 && save.mortal.activity && !sectDuesPending(save) && !tribulationDue(save);
        g++
      ) {
        if (!resolveActivity(save, rng)) break;
      }
    }
  } else if (
    action >= ACT_AUCTION_HALL_BASE &&
    action < ACT_AUCTION_HALL_BASE + AUCTION_HALLS.length
  ) {
    const h = action - ACT_AUCTION_HALL_BASE;
    const visit = save.mortal.sectMarket?.visit;
    if (!cycle.auctionHallSwitched && visit !== undefined) {
      ok = selectAuctionHall(save, h, visit, true) === '';
      if (ok) cycle.auctionHallSwitched = true;
    }
  } else if (action >= ACT_AUCTION_BUY_BASE && action < ACT_AUCTION_BUY_BASE + 8) {
    const s = action - ACT_AUCTION_BUY_BASE;
    const visit = save.mortal.sectMarket?.visit;
    const lot = visit !== undefined ? auctionLots(save)[s] : undefined;
    if (lot && visit !== undefined) {
      const avail = save.stones - auctionDues(save);
      const minBid = lot.start + auctionFee(lot.start);
      const cap = Math.ceil(lot.start * 1.38);
      const budget = Math.max(minBid, Math.min(avail, cap + auctionFee(cap)));
      const cycleArg = lot.index === AUCTION_CURIO_LOT ? save.curios.consignment?.cycle : undefined;
      ok = !!buyAuction(save, lot.index, budget, visit, false, cycleArg);
    }
  } else if (action === ACT_AUCTION_SELL_BEST) {
    const visit = save.mortal.sectMarket?.visit;
    const cand = visit !== undefined ? bestAuctionSellCandidate(save) : null;
    if (cand && visit !== undefined) {
      const reserve = Math.max(1, Math.floor(auctionValue(cand, save) * 0.7));
      ok = !!sellAuction(save, cand, reserve, visit, false);
    }
  } else if (action === ACT_SHOP_EXCHANGE_MED) {
    const ch = bestShopExchangeChoice(save);
    if (ch) {
      ok = !!executeMarketShop(save, 'medicine', ch, marketShopStamp(save, 'medicine', ch), false);
    }
  } else if (action === ACT_SHOP_SALVAGE) {
    const wid = bestShopSalvageChoice(save);
    if (wid) {
      ok = !!executeMarketShop(save, 'stalls', wid, marketShopStamp(save, 'stalls', wid), false);
    }
  } else if (action === ACT_SECT_SERVICE) {
    const ch = bestSectServiceChoice(save);
    if (ch) {
      ok = !!executeSectService(save, ch, sectServiceStamp(save), false);
    }
  }

  if (ok) cycle.prepOps++;
  return { ok, isFight: false };
}
