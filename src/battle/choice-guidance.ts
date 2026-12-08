import {
  MAX_PASSIVES,
  MAX_PASSIVE_LEVEL,
  MAX_WEAPON_LEVEL,
  treasure,
  weaponRootBonus,
} from '../core/data.ts';
import { forgeDamageBonus } from '../core/progress.ts';
import { effectiveMasteryLevel } from '../town/mortal.ts';
import { SECT_ART_PERFECT_MASTERY, SECT_ART_UNLOCK_MASTERY, sectArtInfo } from './sect-art-data.ts';
import type { Choice, Game, Weapon } from './game.ts';
import { treasureDisplayName } from '../items/curio-combos.ts';

type ChoiceContext = Pick<Game, 'weapons' | 'passives' | 'evolutionRequirements'> &
  Partial<Pick<Game, 'save' | 'spiritRoot' | 'rootElements' | 'tribulation'>>;

export interface ChoiceGuidance {
  text: string;
  compact: string;
  blocksEvolution: boolean;
  weaponTags?: string[];
}

function names(weapons: Weapon[], compact: boolean, game: ChoiceContext) {
  const name = (weapon: Weapon) =>
    game.save ? treasureDisplayName(game.save, weapon.id) : treasure(weapon.id).name;
  const first = name(weapons[0]);
  return compact && weapons.length > 1
    ? `${first}等${weapons.length}件`
    : weapons.map(name).join('、');
}

function weaponTags(game: ChoiceContext, choice: Choice): string[] {
  const tags: string[] = [];
  const forge = game.save?.forge?.[choice.id] || 0;
  if (forge > 0) tags.push(`炼器 ${forge} 阶 · +${Math.round(forgeDamageBonus(forge) * 100)}%`);
  if (
    game.spiritRoot &&
    game.rootElements &&
    weaponRootBonus(game.spiritRoot, game.rootElements, treasure(choice.id)) > 0
  )
    tags.push('契合本世灵根');
  const owned = game.weapons.find((w) => w.id === choice.id);
  if (owned?.evolved) return tags;
  const requirements = game.evolutionRequirements(choice.id);
  if (!requirements.length) return tags;
  if (requirements.some((id) => (game.passives[id] || 0) > 0)) tags.push('已备配套功法');
  else if (Object.keys(game.passives).length >= MAX_PASSIVES) tags.push('功法位已满无法觉醒');
  return tags;
}

// 只说明本次选择对现有配方的影响，不改变选项、概率或自动选技。
export function choiceGuidance(game: ChoiceContext, choice: Choice): ChoiceGuidance | null {
  if (choice.type === 'weapon') {
    const tags = weaponTags(game, choice);
    return tags.length ? { text: '', compact: '', blocksEvolution: false, weaponTags: tags } : null;
  }
  if (choice.type !== 'passive') return null;
  let artHint = '';
  const member = game.save?.mortal.member;
  if (member?.id === choice.id && choice.level >= MAX_PASSIVE_LEVEL && !game.tribulation) {
    const save = game.save!;
    const mastery = effectiveMasteryLevel(save, choice.id);
    const art = sectArtInfo(choice.id);
    if (art && mastery >= SECT_ART_UNLOCK_MASTERY)
      artHint = `选后激活镇派绝学「${art.name}」${
        mastery >= SECT_ART_PERFECT_MASTERY ? ' · 圆满' : ''
      }`;
  }
  const pending = game.weapons.filter((weapon) => !weapon.evolved);
  const paired = pending.filter((weapon) => {
    const requirements = game.evolutionRequirements(weapon.id);
    return (
      requirements.includes(choice.id) &&
      !requirements.some((id) => (game.passives[id] || 0) >= MAX_PASSIVE_LEVEL)
    );
  });
  const fillsLastSlot =
    !game.passives[choice.id] && Object.keys(game.passives).length === MAX_PASSIVES - 1;
  const blocked = fillsLastSlot
    ? pending.filter((weapon) => {
        const requirements = game.evolutionRequirements(weapon.id);
        return (
          requirements.length > 0 &&
          !requirements.some((id) => id === choice.id || (game.passives[id] || 0) > 0)
        );
      })
    : [];
  if (!paired.length && !blocked.length)
    return artHint
      ? {
          text: artHint,
          compact: artHint.replace('选后激活镇派绝学', '激活'),
          blocksEvolution: false,
        }
      : null;

  const describe = (compact: boolean) => {
    const parts: string[] = [];
    if (artHint) parts.push(compact ? artHint.replace('选后激活镇派绝学', '激活') : artHint);
    if (paired.length) {
      if (choice.level < MAX_PASSIVE_LEVEL) {
        parts.push(
          `配套${names(paired, compact, game)} · 选后此法还需${MAX_PASSIVE_LEVEL - choice.level}重`,
        );
      } else {
        const ready = paired.filter((weapon) => weapon.level === MAX_WEAPON_LEVEL);
        const waiting = paired.filter((weapon) => weapon.level < MAX_WEAPON_LEVEL);
        if (ready.length)
          parts.push(`${names(ready, compact, game)}配方齐备${compact ? '' : '，后续升级可觉醒'}`);
        if (waiting.length)
          parts.push(
            compact && ready.length
              ? `另${waiting.length}件待法宝六重`
              : `${names(waiting, compact, game)}功法补齐，法宝仍需六重`,
          );
      }
    }
    if (blocked.length) parts.push(`占最后功法位：${names(blocked, compact, game)}本局无法觉醒`);
    return parts.join('；');
  };

  return { text: describe(false), compact: describe(true), blocksEvolution: blocked.length > 0 };
}
