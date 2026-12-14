import {
  FINAL_TRIAL_STAGE,
  MAX_FORGE_LEVEL,
  SPIRIT_ROOTS,
  TREASURES,
  allowsSchool,
  evolutionPassives,
  spiritRootInfo,
  treasure,
  weaponRootBonus,
  type ElementId,
} from '../../../src/core/data.ts';
import {
  forgeCost,
  forgeDamageBonus,
  lifespanInfo,
  realmInfo,
  trainingCost,
  type SaveData,
} from '../../../src/core/progress.ts';
import { CURIO_IDS, curioValue, ownsCurio } from '../../../src/items/curio-data.ts';
import {
  activeMedicines,
  medicineEffects,
  medicineInfo,
} from '../../../src/items/medicine-data.ts';
import { seekingQuote } from '../../../src/items/artifact-seeking.ts';
import { auctionHallReason } from '../../../src/market/auction.ts';
import { auctionLots } from '../../../src/market/auction-trade.ts';
import { curioSeekingChance, curioSeekingQuote } from '../../../src/market/curio-market.ts';
import { ironMarket } from '../../../src/market/iron-market.ts';
import { IRON_MARKET_LIMIT } from '../../../src/market/iron-market-data.ts';
import { SECTS } from '../../../src/town/mortal-data.ts';
import { effectiveMasteryLevel } from '../../../src/town/mortal.ts';
import {
  ACT_AUCTION_BUY_BASE,
  ACT_AUCTION_SELL_BEST,
  ACT_FORGE_BASE,
  ACT_JOB_ESCORT,
  ACT_JOB_FISHING,
  ACT_JOIN_SECT_BASE,
  ACT_MED_COMMON_BASE,
  ACT_MED_SPECIAL,
  ACT_SECT_SERVICE,
  ACT_SEEK_ART_BASE,
  ACT_SEEK_CURIO_BASE,
  ACT_SHOP_EXCHANGE_MED,
  ACT_SHOP_SALVAGE,
  ACT_STUDY,
  ACT_TRAIN_BASE,
  bestSpecialMedicine,
  COMMON_MEDICINES,
  MACRO_CURIO_COUNT,
  MACRO_MED_COUNT,
  MACRO_SECT_COUNT,
  MACRO_WEAPON_COUNT,
  MAX_PREP_OPS_PER_CYCLE,
  SEEKABLE_CURIOS,
  type MacroCycleState,
} from './actions.ts';

export const MACRO_GLOBAL_DIM = 124;
export const MACRO_WEAPON_DIM = 18;
export const MACRO_SECT_DIM = 12;
export const MACRO_MED_DIM = 8;
export const MACRO_CURIO_DIM = 8;
export const MACRO_OBS_DIM =
  MACRO_GLOBAL_DIM +
  MACRO_WEAPON_COUNT * MACRO_WEAPON_DIM +
  MACRO_SECT_COUNT * MACRO_SECT_DIM +
  MACRO_MED_COUNT * MACRO_MED_DIM +
  MACRO_CURIO_COUNT * MACRO_CURIO_DIM; // 124 + 648 + 192 + 64 + 64 = 1092

export const MACRO_WEAPON_OFF = MACRO_GLOBAL_DIM; // 124
export const MACRO_SECT_OFF = MACRO_WEAPON_OFF + MACRO_WEAPON_COUNT * MACRO_WEAPON_DIM; // 732
export const MACRO_MED_OFF = MACRO_SECT_OFF + MACRO_SECT_COUNT * MACRO_SECT_DIM; // 924
export const MACRO_CURIO_OFF = MACRO_MED_OFF + MACRO_MED_COUNT * MACRO_MED_DIM; // 988

const ELEMENT_INDEX: Record<ElementId, number> = {
  metal: 0,
  wood: 1,
  water: 2,
  fire: 3,
  earth: 4,
};

const ROOT_INDEX = new Map<string, number>(SPIRIT_ROOTS.map((r, i) => [r.id, i]));

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

export function encodeMacroObservation(
  save: SaveData,
  cycle: MacroCycleState,
  legalMask: Uint8Array,
  out: Float32Array = new Float32Array(MACRO_OBS_DIM),
): Float32Array {
  out.fill(0);

  // 0..6: Spirit root one-hot
  const rIdx = ROOT_INDEX.get(save.spiritRoot);
  if (rIdx !== undefined) out[rIdx] = 1;

  // 7..10: Root stats
  const root = spiritRootInfo(save.spiritRoot);
  out[7] = root.rate;
  out[8] = root.damageBonus / 15;
  out[9] = root.baseSpeed / 175;
  out[10] = root.count / 5;

  // 11..15: Root elements
  for (let i = 0; i < save.rootElements.length; i++) {
    const eIdx = ELEMENT_INDEX[save.rootElements[i]];
    if (eIdx !== undefined) out[11 + eIdx] = 1;
  }

  // 16..18: Cultivation path one-hot
  if (save.path === 'orthodox') out[16] = 1;
  else if (save.path === 'demonic') out[17] = 1;
  else out[18] = 1;

  // 19..23: Realm & tribulation
  const trialCleared = save.completed.includes(FINAL_TRIAL_STAGE);
  const realm = realmInfo(save.cultivation, trialCleared);
  out[19] = realm.step / 24;
  out[20] = realm.index / 8;
  out[21] = clamp(realm.progress / Math.max(1, realm.needed), 0, 1.5);
  out[22] = clamp(save.tribulations / 12, 0, 1);
  out[23] =
    save.nextTribulationAge > 0 && !trialCleared
      ? clamp((save.nextTribulationAge - save.age) / 20000, 0, 1)
      : 1;

  // 24..27: Lifespan
  const life = lifespanInfo(save);
  const finiteLife = Number.isFinite(life.limit);
  out[24] = finiteLife ? 1 : 0;
  out[25] = finiteLife ? clamp(life.remaining / 2000, 0, 1.5) : 1.5;
  out[26] = finiteLife ? clamp(life.remaining / Math.max(1, life.limit), 0, 1) : 1;
  out[27] = clamp(save.age / 5000, 0, 1.5);

  // 28..32: Resources & iron market
  const market = ironMarket(save);
  out[28] = clamp(Math.log1p(Math.max(0, save.stones)) / 12, 0, 1.5);
  out[29] = clamp(Math.log1p(Math.max(0, save.iron)) / 8, 0, 1.5);
  out[30] = market.buy / 35;
  out[31] = market.sell / 14;
  out[32] = clamp(market.remaining / IRON_MARKET_LIMIT, 0, 1);

  // 33..44: Progression & recent battle state
  out[33] = save.unlocked / 6;
  for (let s = 0; s <= 5; s++) {
    out[34 + s] = save.completed.includes(s) ? 1 : 0;
  }
  out[40] = trialCleared ? 1 : 0;
  out[41] = clamp(save.runs / 60, 0, 1.5);
  out[42] = cycle.lastBattleWon ? 1 : 0;
  out[43] = cycle.lastBattleStage / 6;
  out[44] = clamp(cycle.consecutiveFails / 5, 0, 1);

  // 45..53: Training levels & next costs
  out[45] = save.training.vitality / 20;
  out[46] = save.training.power / 20;
  out[47] = save.training.speed / 20;
  out[48] = clamp(Math.log1p(trainingCost(save.training.vitality, save)) / 10, 0, 1.5);
  out[49] = clamp(Math.log1p(trainingCost(save.training.power, save)) / 10, 0, 1.5);
  out[50] = clamp(Math.log1p(trainingCost(save.training.speed, save)) / 10, 0, 1.5);
  out[51] = legalMask[ACT_TRAIN_BASE];
  out[52] = legalMask[ACT_TRAIN_BASE + 1];
  out[53] = legalMask[ACT_TRAIN_BASE + 2];

  // 54..62: Sect summary
  const member = save.mortal.member;
  const effMastery = effectiveMasteryLevel(save);
  const canJoinAny = legalMask
    .subarray(ACT_JOIN_SECT_BASE, ACT_JOIN_SECT_BASE + MACRO_SECT_COUNT)
    .some((v) => v === 1);
  out[54] = member ? 1 : 0;
  out[55] = member ? (SECTS.find((s) => s.id === member.id)?.school === 'demonic' ? 1 : 0) : 0;
  out[56] = effMastery / 10;
  out[57] = member ? (save.mortal.mastery[member.id] || 0) / 10 : 0;
  out[58] = effMastery >= 5 ? 1 : 0;
  out[59] = member && member.dues > 0 ? clamp((member.dueAt - save.mortal.years) / 500, 0, 1) : 0;
  out[60] = member && member.dues > 0 ? clamp(member.dues / Math.max(1, save.stones), 0, 2) / 2 : 0;
  out[61] = canJoinAny ? 1 : 0;
  out[62] = legalMask[ACT_STUDY];

  // 63..70: Forge, collection & market summary + 84..731: Weapon entities
  let maxOwnedForgeBonus = 0;
  let starterForgeBonus = 0;
  let starterMatchesRoot = 0;
  let topLegalForgeBonus = 0;
  let maxForgedId = '';
  let maxForgedLv = -1;

  for (let i = 0; i < MACRO_WEAPON_COUNT; i++) {
    const t = TREASURES[i];
    const owned = save.artifacts.includes(t.id);
    const legalSchool = allowsSchool(save.path, t.school);
    const fl = save.forge[t.id] || 0;
    const fb = forgeDamageBonus(fl);
    const rb = weaponRootBonus(save.spiritRoot, save.rootElements, t);
    if (owned && fb > maxOwnedForgeBonus) maxOwnedForgeBonus = fb;
    if (owned && legalSchool && fb > topLegalForgeBonus) topLegalForgeBonus = fb;
    if (owned && legalSchool && fl > maxForgedLv) {
      maxForgedLv = fl;
      maxForgedId = t.id;
    }
    if (t.id === save.starter) {
      starterForgeBonus = fb;
      starterMatchesRoot = rb > 0 ? 1 : 0;
    }

    const base = MACRO_WEAPON_OFF + i * MACRO_WEAPON_DIM;
    const cost = forgeCost(fl, save);
    const nextDelta = fl < MAX_FORGE_LEVEL ? (forgeDamageBonus(fl + 1) - fb) / 0.86 : 0;
    const evoPids = evolutionPassives(t, save.path);
    const canSeek = legalMask[ACT_SEEK_ART_BASE + i] === 1;
    const sq =
      !owned && legalSchool && save.mortal.sectMarket
        ? seekingQuote(save, t.id, false, false)
        : null;

    out[base + 0] = owned ? 1 : 0;
    out[base + 1] = legalSchool ? 1 : 0;
    out[base + 2] = save.starter === t.id ? 1 : 0;
    out[base + 3] = fl / 10;
    out[base + 4] = fb / 2.0;
    out[base + 5] = clamp(nextDelta, 0, 1.5);
    out[base + 6] = clamp(Math.log1p(cost.stones) / 10, 0, 1.5);
    out[base + 7] = clamp(Math.log1p(cost.iron) / 7, 0, 1.5);
    out[base + 8] = legalMask[ACT_FORGE_BASE + i];
    out[base + 9] = rb / 0.15;
    out[base + 10] = t.damage / 50;
    out[base + 11] = clamp(1 / Math.max(0.25, t.cooldown) / 2, 0, 1.5);
    out[base + 12] = t.school === 'orthodox' ? 1 : 0;
    out[base + 13] = t.school === 'demonic' ? 1 : 0;
    out[base + 14] = member && evoPids.includes(member.id) ? 1 : 0;
    out[base + 15] = canSeek ? 1 : 0;
    out[base + 16] = sq ? sq.chance / 100 : 0;
    out[base + 17] = sq ? clamp(Math.log1p(sq.price) / 10, 0, 1.5) : 0;
  }

  out[63] = save.artifacts.length / MACRO_WEAPON_COUNT;
  out[64] = maxOwnedForgeBonus / 2.0;
  out[65] = starterForgeBonus / 2.0;
  out[66] = starterMatchesRoot;
  out[67] = topLegalForgeBonus / 2.0;
  out[68] =
    save.mortal.sectMarket &&
    (!save.mortal.marketVenues?.workAt || save.age >= save.mortal.marketVenues.workAt + 10 - 1e-9)
      ? 1
      : 0;
  out[69] = bestSpecialMedicine(save) ? 1 : 0;
  out[70] = legalMask[ACT_MED_SPECIAL];

  // 71..79: 9 curio owned flags
  for (let i = 0; i < CURIO_IDS.length; i++) {
    out[71 + i] = ownsCurio(save, CURIO_IDS[i]) ? 1 : 0;
  }

  // 80..82: Medicine summary & live effects
  const activeCount = activeMedicines(save.medicine, save.age).length;
  const medEff = medicineEffects(save.medicine, save.age);
  out[80] = activeCount / 3;
  out[81] = clamp(medEff.damage - 1, -0.5, 1.5);
  out[82] = clamp(medEff.hp - 1, -0.5, 1.5);

  // 83: Prep ops budget progress
  out[83] = cycle.prepOps / MAX_PREP_OPS_PER_CYCLE;

  // 84..123: Phase 3B (mortal jobs, auction hall & lots, market shop, sect service)
  out[84] = legalMask[ACT_JOB_ESCORT];
  out[85] = legalMask[ACT_JOB_FISHING];
  out[86] = save.mortal.auction ? 1 : 0;
  out[87] = (save.mortal.auction?.hall ?? 0) / 2;
  out[88] = (save.mortal.auction?.paidHall ?? 0) / 2;
  out[89] = finiteLife && life.remaining < 30 ? 1 : 0;

  const lots =
    save.mortal.auction && auctionHallReason(save, save.mortal.auction.hall) === ''
      ? auctionLots(save)
      : [];
  let hasPermMed = 0;
  let hasButian = 0;
  let hasHuiyang = 0;
  let hasCurioLot = 0;
  let hasHighForgeLegalArt = 0;
  let hasIronLot = 0;

  for (let s = 0; s < Math.min(8, lots.length); s++) {
    const lot = lots[s];
    const canBuy = legalMask[ACT_AUCTION_BUY_BASE + s];
    const activeLot = canBuy === 1 || save.mortal.auction?.hall !== undefined;
    let tierVal = 0.25;
    if (lot.kind === 'curio') {
      tierVal = 1.0;
      if (activeLot) hasCurioLot = 1;
    } else if (lot.kind === 'medicine') {
      const m = medicineInfo(lot.id);
      if (m && m.years === 0) {
        tierVal = 1.0;
        if (activeLot) {
          hasPermMed = 1;
          if (lot.id === 'butian') hasButian = 1;
          else if (lot.id === 'huiyang') hasHuiyang = 1;
        }
      } else if (m?.tier === '珍品') tierVal = 0.75;
      else if (m?.tier === '灵品') tierVal = 0.5;
    } else if (lot.kind === 'artifact') {
      const legalArt = allowsSchool(save.path, treasure(lot.id).school);
      if (legalArt && lot.forgeLevel >= 6) {
        tierVal = 0.75;
        if (activeLot) hasHighForgeLegalArt = 1;
      } else if (legalArt && lot.forgeLevel >= 3) {
        tierVal = 0.5;
      }
    } else if (lot.kind === 'iron') {
      tierVal = 0.5;
      if (activeLot) hasIronLot = 1;
    }
    out[90 + s * 3] = canBuy;
    out[90 + s * 3 + 1] = tierVal;
    out[90 + s * 3 + 2] = clamp(lot.start / Math.max(1, save.stones), 0, 2) / 2;
  }
  out[114] = hasPermMed;
  out[115] = hasButian;
  out[116] = hasHuiyang;
  out[117] = hasCurioLot;
  out[118] = hasHighForgeLegalArt;
  out[119] = hasIronLot;
  out[120] = legalMask[ACT_AUCTION_SELL_BEST];
  out[121] = legalMask[ACT_SHOP_EXCHANGE_MED];
  out[122] = legalMask[ACT_SHOP_SALVAGE];
  out[123] = legalMask[ACT_SECT_SERVICE];

  // 732..923: 16 Sect entities (12 dims each)
  for (let i = 0; i < MACRO_SECT_COUNT; i++) {
    const s = SECTS[i];
    const base = MACRO_SECT_OFF + i * MACRO_SECT_DIM;
    let ownedMatched = 0;
    let maxMatchedForgeBonus = 0;
    let matchesStarter = 0;
    let matchesMaxForged = 0;

    for (let wi = 0; wi < MACRO_WEAPON_COUNT; wi++) {
      const t = TREASURES[wi];
      if (!save.artifacts.includes(t.id) || !allowsSchool(s.school, t.school)) continue;
      if (!evolutionPassives(t, s.school).includes(s.id)) continue;
      ownedMatched++;
      const fb = forgeDamageBonus(save.forge[t.id] || 0);
      if (fb > maxMatchedForgeBonus) maxMatchedForgeBonus = fb;
      if (t.id === save.starter) matchesStarter = 1;
      if (t.id === maxForgedId) matchesMaxForged = 1;
    }

    const offenseSects = new Set(['power', 'haste', 'area', 'crit', 'blood', 'frenzy', 'curse']);
    const defenseSects = new Set(['guard', 'duration', 'bone', 'leech', 'thorns', 'spirit']);

    out[base + 0] = member?.id === s.id ? 1 : 0;
    out[base + 1] = s.school === 'orthodox' ? 1 : 0;
    out[base + 2] = s.school === 'demonic' ? 1 : 0;
    out[base + 3] = allowsSchool(save.path, s.school) ? 1 : 0;
    out[base + 4] = (save.mortal.mastery[s.id] || 0) / 10;
    out[base + 5] = clamp(ownedMatched / 6, 0, 1);
    out[base + 6] = maxMatchedForgeBonus / 2.0;
    out[base + 7] = matchesStarter;
    out[base + 8] = matchesMaxForged;
    out[base + 9] = clamp((1 / 400) * (save.stones >= 400 ? 400 : save.stones), 0, 1);
    out[base + 10] = legalMask[ACT_JOIN_SECT_BASE + i];
    out[base + 11] = offenseSects.has(s.id) ? 1 : defenseSects.has(s.id) ? -1 : 0;
  }

  // 924..987: 8 Common Medicine entities (8 dims each)
  const offenseMeds = new Set(['huanglong', 'chousui', 'yingxiang']);
  const defenseMeds = new Set(['jinsui', 'yangjing', 'qingling', 'huxin', 'bigu']);
  const shop = save.medicine.shop;
  for (let i = 0; i < MACRO_MED_COUNT; i++) {
    const m = COMMON_MEDICINES[i];
    const base = MACRO_MED_OFF + i * MACRO_MED_DIM;
    const inBag = (save.medicine.bag[m.id] || 0) > 0;
    const remYears = Math.max(0, (save.medicine.active[m.id] || 0) - save.age);
    out[base + 0] = shop && shop.ids.includes(m.id) && (shop.bought?.[m.id] || 0) < 3 ? 1 : 0;
    out[base + 1] = inBag ? 1 : 0;
    out[base + 2] = remYears > 0 ? 1 : 0;
    out[base + 3] = clamp(remYears / 100, 0, 1.5);
    out[base + 4] = m.price / 100;
    out[base + 5] = legalMask[ACT_MED_COMMON_BASE + i];
    out[base + 6] = offenseMeds.has(m.id) ? 1 : 0;
    out[base + 7] = defenseMeds.has(m.id) ? 1 : 0;
  }

  // 988..1051: 8 Seekable Curio entities (8 dims each)
  const discountCurios = new Set(['jade-book', 'heaven-house']);
  const lifeCurios = new Set(['soul-wood', 'wind-wings', 'spirit-spring']);
  const combatCurios = new Set(['thunder-bamboo', 'sacred-fragment', 'jade-ruyi']);
  for (let i = 0; i < MACRO_CURIO_COUNT; i++) {
    const cid = SEEKABLE_CURIOS[i];
    const base = MACRO_CURIO_OFF + i * MACRO_CURIO_DIM;
    const prog = save.curios.seeking[cid] ?? 0;
    const cq = save.mortal.sectMarket ? curioSeekingQuote(save, cid, false, false) : null;
    out[base + 0] = ownsCurio(save, cid) ? 1 : 0;
    out[base + 1] = clamp(prog / 5, 0, 1);
    out[base + 2] = curioSeekingChance(prog) / 100;
    out[base + 3] = clamp(Math.log1p(cq ? cq.price : (curioValue(cid) * 120) / 300) / 10, 0, 1.5);
    out[base + 4] = legalMask[ACT_SEEK_CURIO_BASE + i];
    out[base + 5] = discountCurios.has(cid) ? 1 : 0;
    out[base + 6] = lifeCurios.has(cid) ? 1 : 0;
    out[base + 7] = combatCurios.has(cid) ? 1 : 0;
  }

  for (let i = 0; i < MACRO_OBS_DIM; i++) {
    if (!Number.isFinite(out[i])) out[i] = 0;
  }
  return out;
}
