import { SECT_ART_UNLOCK_MASTERY } from '../../../src/battle/sect-art-data.ts';
import type { Game } from '../../../src/battle/game.ts';
import {
  MAX_PASSIVES,
  MAX_PASSIVE_LEVEL,
  MAX_WEAPONS,
  MAX_WEAPON_LEVEL,
  PASSIVES,
  TREASURES,
  allowsSchool,
  dualPassiveSynergy,
  passive,
  spiritRootInfo,
  treasure,
  weaponRootBonus,
  type ElementId,
} from '../../../src/core/data.ts';
import { forgeDamageBonus } from '../../../src/core/progress.ts';
import { medicineEffects } from '../../../src/items/medicine-data.ts';
import { effectiveMasteryLevel, masteryBonus } from '../../../src/town/mortal.ts';

export const MAX_CARDS = 3;
export const NUM_ACTIONS = 4; // 0..2 = pick card i, 3 = reroll
export const GLOBAL_DIM = 174;
export const CARD_DIM = 100;
export const CHOICE_OBS_DIM = GLOBAL_DIM + MAX_CARDS * CARD_DIM; // 474

export const TREASURE_INDEX = new Map<string, number>(TREASURES.map((t, idx) => [t.id, idx]));
export const PASSIVE_INDEX = new Map<string, number>(PASSIVES.map((p, idx) => [p.id, idx]));
export const ELEMENT_INDEX: Record<ElementId, number> = {
  metal: 0,
  wood: 1,
  water: 2,
  fire: 3,
  earth: 4,
};

export interface EncodedChoiceObs {
  obs: Float32Array;
  numCards: number;
  canReroll: boolean;
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

export function encodeChoiceObservation(
  g: Game,
  out: Float32Array = new Float32Array(CHOICE_OBS_DIM),
): EncodedChoiceObs {
  out.fill(0);

  const p = g.player;
  const stats = g.stats;
  const root = spiritRootInfo(g.spiritRoot);
  const synergy = dualPassiveSynergy(g.path, g.passives);
  const medDrawback = medicineEffects(g.save.medicine, g.save.age).drawback;

  // Stage & battle context (0..19)
  if (g.stage >= 0 && g.stage < 7) out[g.stage] = 1;
  out[7] = g.isFinalTrial ? 1 : 0;
  out[8] = g.difficulty / 2;
  out[9] = clamp(g.time / Math.max(1, g.stageDuration), 0, 1.5);
  out[10] = clamp((g.stageDuration - g.time) / 180, 0, 1);
  out[11] = g.bossSpawned ? 1 : 0;
  const boss = g.boss;
  out[12] = boss ? 1 : 0;
  out[13] = boss ? clamp(boss.hp / Math.max(1, boss.maxHp), 0, 1) : 0;
  out[14] = g.isFinalTrial ? g.trialBossesDefeated / 7 : 0;

  let aliveEnemies = 0;
  let nearEnemies300 = 0;
  for (let i = 0; i < g.enemies.length; i++) {
    const e = g.enemies[i];
    if (e.dead) continue;
    aliveEnemies++;
    if ((e.x - p.x) ** 2 + (e.y - p.y) ** 2 <= 300 * 300) nearEnemies300++;
  }
  out[15] = Math.tanh(aliveEnemies / 60);
  out[16] = Math.tanh(nearEnemies300 / 20);
  const hpRatio = clamp(p.hp / Math.max(1, p.maxHp), 0, 1);
  out[17] = hpRatio;
  out[18] = clamp(g.level / 100, 0, 1);
  out[19] = clamp(g.rerolls / 3, 0, 1);

  // Path, root, elements, meta-progression (20..37)
  if (g.path === 'orthodox') out[20] = 1;
  else if (g.path === 'demonic') out[21] = 1;
  else out[22] = 1;
  out[23] = root.rate;
  out[24] = root.damageBonus / 15;
  out[25] = root.baseSpeed / 175;
  out[26] = root.count / 5;
  for (let i = 0; i < g.rootElements.length; i++) {
    const eIdx = ELEMENT_INDEX[g.rootElements[i]];
    if (eIdx !== undefined) out[27 + eIdx] = 1;
  }
  out[32] = clamp(g.realmIndex / 8, 0, 1);
  out[33] = clamp(g.save.training.vitality / 20, 0, 1);
  out[34] = clamp(g.save.training.power / 20, 0, 1);
  out[35] = clamp(g.save.training.speed / 20, 0, 1);

  let maxUnownedForge = 0;
  let maxUnownedForgeBonus = 0;
  let unownedHighForgeCount = 0;
  const ownedSet = new Set(g.weapons.map((w) => w.id));
  for (let i = 0; i < TREASURES.length; i++) {
    const t = TREASURES[i];
    const fl = g.save.forge?.[t.id] || 0;
    const fb = forgeDamageBonus(fl);
    out[132 + i] = fb / 2.0;
    if (!allowsSchool(g.path, t.school)) continue;
    if (ownedSet.has(t.id)) continue;
    if (fl > maxUnownedForge) maxUnownedForge = fl;
    if (fb > maxUnownedForgeBonus) maxUnownedForgeBonus = fb;
    if (fl >= 5) unownedHighForgeCount++;
  }
  out[36] = maxUnownedForge / 10;

  const member = g.save.mortal.member;
  out[37] =
    member &&
    effectiveMasteryLevel(g.save, member.id) >= SECT_ART_UNLOCK_MASTERY &&
    (g.passives[member.id] || 0) < MAX_PASSIVE_LEVEL
      ? 1
      : 0;

  // Owned 36 weapon slots (38..73) & 16 passive slots (74..89)
  let maxLevelUnevolved = 0;
  let evolvedCount = 0;
  let uncoveredWeaponsCount = 0;
  let ownedWeaponLevelSum = 0;
  let maxOwnedWeaponLevel = 0;
  let ownedOrthodoxWeapons = 0;
  let ownedDemonicWeapons = 0;
  let ownedRootMatchedWeapons = 0;
  let numWeaponsWithMaxedRecipe = 0;
  let numWeaponsWithStartedRecipe = 0;
  let weaponsAt3Plus = 0;
  let maxOwnedForgeLv = 0;
  let maxOwnedForgeBonus = 0;
  let sumOwnedForgeBonus = 0;
  let ownedHighForgeUnevolvedCount = 0;

  for (let i = 0; i < g.weapons.length; i++) {
    const w = g.weapons[i];
    const wIdx = TREASURE_INDEX.get(w.id);
    if (wIdx !== undefined) {
      out[38 + wIdx] = w.evolved ? 1.25 : w.level / MAX_WEAPON_LEVEL;
    }
    const t = treasure(w.id);
    if (t.school === 'orthodox') ownedOrthodoxWeapons++;
    else ownedDemonicWeapons++;
    if (weaponRootBonus(g.spiritRoot, g.rootElements, t) > 0) ownedRootMatchedWeapons++;
    if (w.evolved) evolvedCount++;
    else if (w.level >= MAX_WEAPON_LEVEL) maxLevelUnevolved++;
    if (w.level >= 3) weaponsAt3Plus++;
    ownedWeaponLevelSum += w.level + (w.evolved ? 1 : 0);
    if (w.level > maxOwnedWeaponLevel) maxOwnedWeaponLevel = w.level;

    const ownedForgeLv = g.save.forge?.[w.id] || 0;
    const ownedForgeBonus = forgeDamageBonus(ownedForgeLv);
    if (ownedForgeLv > maxOwnedForgeLv) maxOwnedForgeLv = ownedForgeLv;
    if (ownedForgeBonus > maxOwnedForgeBonus) maxOwnedForgeBonus = ownedForgeBonus;
    sumOwnedForgeBonus += ownedForgeBonus;
    if (!w.evolved && ownedForgeLv >= 5) ownedHighForgeUnevolvedCount++;

    const req = g.evolutionRequirements(w.id);
    const hasStarted = req.some((pid) => (g.passives[pid] || 0) > 0);
    const hasMaxed = req.some((pid) => (g.passives[pid] || 0) >= MAX_PASSIVE_LEVEL);
    if (!w.evolved && !hasStarted) uncoveredWeaponsCount++;
    if (hasStarted) numWeaponsWithStartedRecipe++;
    if (hasMaxed) numWeaponsWithMaxedRecipe++;
  }

  let passiveCount = 0;
  let maxPassiveCount = 0;
  let totalPassiveLevels = 0;
  for (let i = 0; i < PASSIVES.length; i++) {
    const pid = PASSIVES[i].id;
    const lv = g.passives[pid] || 0;
    out[74 + i] = lv / MAX_PASSIVE_LEVEL;
    if (lv > 0) {
      passiveCount++;
      totalPassiveLevels += lv;
      if (lv >= MAX_PASSIVE_LEVEL) maxPassiveCount++;
    }
  }

  // Slot & build summary (90..131)
  out[90] = g.weapons.length / MAX_WEAPONS;
  out[91] = (MAX_WEAPONS - g.weapons.length) / MAX_WEAPONS;
  out[92] = maxLevelUnevolved / MAX_WEAPONS;
  out[93] = evolvedCount / MAX_WEAPONS;
  out[94] = passiveCount / MAX_PASSIVES;
  out[95] = (MAX_PASSIVES - passiveCount) / MAX_PASSIVES;
  out[96] = maxPassiveCount / MAX_PASSIVES;
  out[97] = uncoveredWeaponsCount / MAX_WEAPONS;
  out[98] = synergy.orthodoxCount / MAX_PASSIVES;
  out[99] = synergy.demonicCount / MAX_PASSIVES;
  out[100] = synergy.orthodoxMultiplier - 1;
  out[101] = 1 - synergy.demonicDrawbackScale;

  // Live stats (102..111)
  out[102] = clamp(Math.log1p(Math.max(0, stats.damage)) / 5, 0, 1.5);
  out[103] = clamp(1 / Math.max(0.25, stats.cooldown) / 3, 0, 1.5);
  out[104] = clamp(stats.area / 2.5, 0, 1.5);
  out[105] = clamp(stats.duration / 3, 0, 1.5);
  out[106] = clamp(1 - stats.armor, -0.5, 0.8);
  out[107] = clamp(stats.crit, 0, 1);
  out[108] = clamp(stats.speed / 300, 0, 1.5);
  out[109] = clamp(stats.magnet / 250, 0, 1.5);
  out[110] = clamp(stats.xp / 2, 0, 1.5);
  out[111] = clamp((stats.regen * 10) / Math.max(1, p.maxHp), 0, 1);

  const numCards = Math.min(MAX_CARDS, g.choices.length);
  const starterW = g.weapons[0];
  let totalWeaponDmg = 0;
  for (let i = 0; i < g.weapons.length; i++) {
    totalWeaponDmg += g.damageBySource[g.weapons[i].id] || 0;
  }
  let totalDmgDealt = 0;
  for (const v of Object.values(g.damageBySource)) totalDmgDealt += v;
  let totalDmgTaken = 0;
  for (const v of Object.values(g.damageTaken)) totalDmgTaken += v;

  out[112] = g.weapons.length > 0 ? ownedWeaponLevelSum / (g.weapons.length * MAX_WEAPON_LEVEL) : 0;
  out[113] = maxOwnedWeaponLevel / MAX_WEAPON_LEVEL;
  out[114] = g.weapons.length > 0 && g.weapons.every((w) => w.level >= MAX_WEAPON_LEVEL) ? 1 : 0;
  out[115] = ownedOrthodoxWeapons / MAX_WEAPONS;
  out[116] = ownedDemonicWeapons / MAX_WEAPONS;
  out[117] = ownedRootMatchedWeapons / MAX_WEAPONS;
  out[118] = clamp(g.iron / 20, 0, 1);
  out[119] = numCards / MAX_CARDS;
  out[120] = starterW ? (starterW.evolved ? 1.25 : starterW.level / MAX_WEAPON_LEVEL) : 0;
  out[121] =
    starterW && g.evolutionRequirements(starterW.id).some((pid) => (g.passives[pid] || 0) > 0)
      ? 1
      : 0;
  out[122] = numWeaponsWithMaxedRecipe / MAX_WEAPONS;
  out[123] = numWeaponsWithStartedRecipe / MAX_WEAPONS;
  out[124] = clamp(totalDmgDealt > 0 ? Math.log1p(totalDmgDealt / 1000) / 10 : 0, 0, 1.5);
  out[125] = clamp(totalDmgTaken / Math.max(1, p.maxHp * 3), 0, 1.5);
  out[126] = clamp(g.kills / 500, 0, 1.5);
  out[127] = g.sectArt ? 1 : 0;
  out[128] = weaponsAt3Plus / MAX_WEAPONS;
  out[129] = totalPassiveLevels / (MAX_PASSIVES * MAX_PASSIVE_LEVEL);
  out[130] = ownedWeaponLevelSum / (MAX_WEAPONS * (MAX_WEAPON_LEVEL + 1));
  out[131] = g.rerolls > 0 ? 1 : 0;

  const avgOwnedForgeBonus = g.weapons.length > 0 ? sumOwnedForgeBonus / g.weapons.length : 0;
  // Forge summary (168..173); per-weapon forge bonuses occupy 132..167
  out[168] = maxOwnedForgeLv / 10;
  out[169] = maxOwnedForgeBonus / 2.0;
  out[170] = avgOwnedForgeBonus / 2.0;
  out[171] = maxUnownedForgeBonus / 2.0;
  out[172] = clamp(unownedHighForgeCount / MAX_WEAPONS, 0, 1);
  out[173] = ownedHighForgeUnevolvedCount / MAX_WEAPONS;

  // Per-card features (100 dims each)
  for (let i = 0; i < numCards; i++) {
    const c = g.choices[i];
    const base = GLOBAL_DIM + i * CARD_DIM;
    if (c.type === 'weapon') out[base + 0] = 1;
    else if (c.type === 'evolve') out[base + 1] = 1;
    else if (c.type === 'passive') out[base + 2] = 1;
    else out[base + 3] = 1;

    out[base + 56] = c.level / 7;
    const isNewSlot =
      (c.type === 'weapon' && c.level === 1) || (c.type === 'passive' && c.level === 1);
    const reachesMax =
      c.type === 'evolve' ||
      (c.type === 'weapon' && c.level >= MAX_WEAPON_LEVEL) ||
      (c.type === 'passive' && c.level >= MAX_PASSIVE_LEVEL);
    out[base + 57] = isNewSlot ? 1 : 0;
    out[base + 58] = reachesMax ? 1 : 0;

    if (c.type === 'weapon' || c.type === 'evolve') {
      const tIdx = TREASURE_INDEX.get(c.id);
      if (tIdx !== undefined) out[base + 4 + tIdx] = 1;
      const t = treasure(c.id);
      out[base + 59] = t.school === 'orthodox' ? 1 : 0;
      out[base + 60] = t.school === 'demonic' ? 1 : 0;
      const eIdx = ELEMENT_INDEX[t.element];
      if (eIdx !== undefined) out[base + 61 + eIdx] = 1;

      const ownedW = g.weapons.find((w) => w.id === c.id);
      const forgeLv = g.save.forge?.[c.id] || 0;
      const forgeBonus = forgeDamageBonus(forgeLv);
      const req = g.evolutionRequirements(c.id);
      let recipeOwned = 0;
      let bestRecipeLv = 0;
      for (let r = 0; r < req.length; r++) {
        const lv = g.passives[req[r]] || 0;
        if (lv > 0) recipeOwned = 1;
        if (lv > bestRecipeLv) bestRecipeLv = lv;
      }
      let otherOwnedSharing = 0;
      for (let wi = 0; wi < g.weapons.length; wi++) {
        const ow = g.weapons[wi];
        if (ow.id === c.id) continue;
        const oReq = g.evolutionRequirements(ow.id);
        if (req.some((pid) => oReq.includes(pid))) otherOwnedSharing++;
      }

      out[base + 66] = weaponRootBonus(g.spiritRoot, g.rootElements, t) / 0.15;
      out[base + 67] = forgeLv / 10;
      out[base + 68] = forgeBonus / 2.0;
      out[base + 69] = t.damage / 50;
      out[base + 70] = clamp(1 / Math.max(0.25, t.cooldown) / 2, 0, 1.5);
      out[base + 71] = starterW?.id === c.id ? 1 : 0;
      out[base + 72] = recipeOwned;
      out[base + 73] = bestRecipeLv / MAX_PASSIVE_LEVEL;
      out[base + 74] = bestRecipeLv >= MAX_PASSIVE_LEVEL ? 1 : 0;
      out[base + 75] = recipeOwned || passiveCount < MAX_PASSIVES ? 1 : 0;
      out[base + 76] = totalWeaponDmg > 0 ? (g.damageBySource[c.id] || 0) / totalWeaponDmg : 0;
      out[base + 77] = ownedW ? ownedW.level / MAX_WEAPON_LEVEL : 0;
      out[base + 78] = clamp(otherOwnedSharing / 5, 0, 1);
      out[base + 92] = clamp((forgeBonus - avgOwnedForgeBonus) / 2.0, -1, 1);
      out[base + 93] = clamp((forgeBonus - maxUnownedForgeBonus) / 2.0, -1, 1);
      out[base + 94] = forgeLv >= 5 && isNewSlot ? 1 : 0;
      out[base + 95] =
        forgeLv > 0
          ? maxOwnedForgeBonus > 0
            ? clamp(forgeBonus / Math.max(0.08, maxOwnedForgeBonus), 0, 2) / 2
            : 1
          : 0;
    } else if (c.type === 'passive') {
      const pIdx = PASSIVE_INDEX.get(c.id);
      if (pIdx !== undefined) out[base + 40 + pIdx] = 1;
      const pDef = passive(c.id);
      out[base + 59] = pDef.school === 'orthodox' ? 1 : 0;
      out[base + 60] = pDef.school === 'demonic' ? 1 : 0;

      let matchedOwnedUnevolved = 0;
      let uncoveredMatchedOwned = 0;
      let maxMatchedWeaponLv = 0;
      let unlocksEvolveNow = 0;
      let matchedTotal = 0;
      let matchedAlreadyMaxedAlt = 0;
      let maxMatchedForgeLv = 0;
      let maxMatchedForgeBonus = 0;
      let sumMatchedForgeBonus = 0;

      for (let wi = 0; wi < g.weapons.length; wi++) {
        const ow = g.weapons[wi];
        if (ow.evolved) continue;
        const req = g.evolutionRequirements(ow.id);
        if (!req.includes(c.id)) continue;
        matchedTotal++;
        matchedOwnedUnevolved++;
        if (!req.some((pid) => (g.passives[pid] || 0) > 0)) uncoveredMatchedOwned++;
        if (ow.level > maxMatchedWeaponLv) maxMatchedWeaponLv = ow.level;
        if (c.level >= MAX_PASSIVE_LEVEL && ow.level >= MAX_WEAPON_LEVEL) unlocksEvolveNow = 1;
        if (req.some((pid) => pid !== c.id && (g.passives[pid] || 0) >= MAX_PASSIVE_LEVEL)) {
          matchedAlreadyMaxedAlt++;
        }
        const owForge = g.save.forge?.[ow.id] || 0;
        const owForgeBonus = forgeDamageBonus(owForge);
        if (owForge > maxMatchedForgeLv) maxMatchedForgeLv = owForge;
        if (owForgeBonus > maxMatchedForgeBonus) maxMatchedForgeBonus = owForgeBonus;
        sumMatchedForgeBonus += owForgeBonus;
      }

      let maxUnownedMatchedForgeBonus = 0;
      for (let ti = 0; ti < TREASURES.length; ti++) {
        const t = TREASURES[ti];
        if (!allowsSchool(g.path, t.school) || ownedSet.has(t.id)) continue;
        const tForge = g.save.forge?.[t.id] || 0;
        if (tForge > 0 && g.evolutionRequirements(t.id).includes(c.id)) {
          maxUnownedMatchedForgeBonus = Math.max(
            maxUnownedMatchedForgeBonus,
            forgeDamageBonus(tForge),
          );
        }
      }

      const nextPassives = { ...g.passives, [c.id]: c.level };
      const nextSyn = dualPassiveSynergy(g.path, nextPassives);
      const nextDrawback = medDrawback * nextSyn.demonicDrawbackScale;
      const curDrawback = medDrawback * synergy.demonicDrawbackScale;

      const curGuard =
        (g.passives.guard || 0) *
        (1 + masteryBonus(g.save, 'guard')) *
        (g.path === 'dual' ? synergy.orthodoxMultiplier : 1);
      const nextGuard =
        (nextPassives.guard || 0) *
        (1 + masteryBonus(g.save, 'guard')) *
        (g.path === 'dual' ? nextSyn.orthodoxMultiplier : 1);
      const curBone = (g.passives.bone || 0) * (1 + masteryBonus(g.save, 'bone'));
      const nextBone = (nextPassives.bone || 0) * (1 + masteryBonus(g.save, 'bone'));
      const curHpFactor =
        (1 + curGuard * 0.1) *
        (1 + curBone * 0.18) *
        (1 - (g.passives.frenzy || 0) * 0.02 * curDrawback);
      const nextHpFactor =
        (1 + nextGuard * 0.1) *
        (1 + nextBone * 0.18) *
        (1 - (nextPassives.frenzy || 0) * 0.02 * nextDrawback);

      out[base + 79] = matchedOwnedUnevolved / MAX_WEAPONS;
      out[base + 80] = uncoveredMatchedOwned / MAX_WEAPONS;
      out[base + 81] = maxMatchedWeaponLv / MAX_WEAPON_LEVEL;
      out[base + 82] = unlocksEvolveNow;
      out[base + 83] = matchedTotal > 0 && matchedAlreadyMaxedAlt === matchedTotal ? 1 : 0;
      out[base + 84] = masteryBonus(g.save, c.id);
      out[base + 85] =
        member?.id === c.id && effectiveMasteryLevel(g.save, c.id) >= SECT_ART_UNLOCK_MASTERY
          ? 1
          : 0;
      out[base + 86] = nextSyn.orthodoxMultiplier - synergy.orthodoxMultiplier;
      out[base + 87] = synergy.demonicDrawbackScale - nextSyn.demonicDrawbackScale;
      out[base + 88] = clamp((nextHpFactor - curHpFactor) / Math.max(0.1, curHpFactor), -0.5, 0.5);
      out[base + 89] = (g.passives[c.id] || 0) / MAX_PASSIVE_LEVEL;
      out[base + 96] = maxMatchedForgeLv / 10;
      out[base + 97] = maxMatchedForgeBonus / 2.0;
      out[base + 98] = clamp(sumMatchedForgeBonus / 4.0, 0, 1.5);
      out[base + 99] = maxUnownedMatchedForgeBonus / 2.0;
    } else {
      // Heal card
      out[base + 90] = Math.min(1 - hpRatio, g.isFinalTrial ? 0.15 : 0.4);
      out[base + 91] = 1;
    }
  }

  for (let i = 0; i < CHOICE_OBS_DIM; i++) {
    if (!Number.isFinite(out[i])) out[i] = 0;
  }

  return {
    obs: out,
    numCards,
    canReroll: g.rerolls > 0,
  };
}
