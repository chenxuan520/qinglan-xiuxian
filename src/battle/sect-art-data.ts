import { PASSIVES } from '../core/data.ts';

export const SECT_ART_UNLOCK_MASTERY = 5;
export const SECT_ART_PERFECT_MASTERY = 10;
export const SECT_ART_INITIAL_COOLDOWN = 2;
export const SECT_ART_BOSS_CAP = 0.025;

/** 地面落点搜索最近强敌的半径与距玩家的最大偏移。 */
export const SECT_ART_GROUND_SEARCH_RANGE = 280;
export const SECT_ART_GROUND_OFFSET_MAX = 140;
/** 索敌/牵连类的固定索敌半径，不吃范围词条。 */
export const SECT_ART_TARGET_RADIUS = 460;
/** 子招式溅射半径。 */
export const SECT_ART_SPLASH_RADIUS = 95;
/** 快照允许的最大半径上界。 */
export const SECT_ART_SNAPSHOT_MAX_RADIUS = 500;
/** 纳灵归海每 0.35 秒牵引的掉落半径。 */
export const SECT_ART_MAGNET_PULL_RANGE = 520;
/** 灵梭索敌与收势六梭射程。 */
export const SECT_ART_MAGNET_STRIKE_RANGE = 560;
/** 血河斩道收势长与判定半宽。 */
export const SECT_ART_BLOOD_LENGTH = 520;
export const SECT_ART_BLOOD_HALF_WIDTH = 75;
/** 不动金身破盾/收势金波半径。 */
export const SECT_ART_GUARD_FINISH_RADIUS = 360;
/** 森罗骨狱受伤反爆半径。 */
export const SECT_ART_BONE_COUNTER_RADIUS = 360;
/** 紫气东来紫电跳链的弹射半径。 */
export const SECT_ART_SPIRIT_CHAIN_RANGE = 220;
/** 逆命争天穿透弧刃长度与半宽。 */
export const SECT_ART_FORBIDDEN_LENGTH = 540;
export const SECT_ART_FORBIDDEN_HALF_WIDTH = 26;
/** 逆命争天收势十字刃的长度与半宽。 */
export const SECT_ART_FORBIDDEN_CROSS_LENGTH = 320;
export const SECT_ART_FORBIDDEN_CROSS_HALF_WIDTH = 32;
/** 七灾缠身暴击连锁咒爆半径。 */
export const SECT_ART_CURSE_CHAIN_RADIUS = 110;

export type SectArtPlacement = 'ground' | 'aura' | 'target';

export interface SectArtDef {
  id: string;
  name: string;
  school: 'orthodox' | 'demonic';
  placement: SectArtPlacement;
  radius: number;
  color: string;
  /** 一句话效果，用于宗门页/帮助。 */
  effect: string;
}

const defs: Omit<SectArtDef, 'color'>[] = [
  {
    id: 'power',
    name: '大庚剑阵',
    school: 'orthodox',
    placement: 'ground',
    radius: 420,
    effect: '剑丝持续绞杀阵内妖物，对残血额外增伤，收势合拢重斩。',
  },
  {
    id: 'haste',
    name: '星斗垂天',
    school: 'orthodox',
    placement: 'aura',
    radius: 360,
    effect: '运转时法宝冷却显著加快，星柱持续落击，收势三柱齐落。',
  },
  {
    id: 'area',
    name: '袖里乾坤',
    school: 'orthodox',
    placement: 'ground',
    radius: 440,
    effect: '阵内妖物被牵引、普通敌弹变慢，收势震退。',
  },
  {
    id: 'guard',
    name: '不动金身',
    school: 'orthodox',
    placement: 'aura',
    radius: 360,
    effect: '开阵清散普通敌弹并震退近敌，附护体金罡。',
  },
  {
    id: 'duration',
    name: '岁木长青',
    school: 'orthodox',
    placement: 'aura',
    radius: 360,
    effect: '延长场上友好区域，持续回血并减速阵内妖物。',
  },
  {
    id: 'crit',
    name: '明镜照虚',
    school: 'orthodox',
    placement: 'target',
    radius: 460,
    effect: '标记强敌暴露破绽，镜光必暴，收势同步斩击。',
  },
  {
    id: 'magnet',
    name: '纳灵归海',
    school: 'orthodox',
    placement: 'aura',
    radius: 360,
    effect: '牵引掉落并射出追踪灵梭，收势环身齐射。',
  },
  {
    id: 'spirit',
    name: '紫气东来',
    school: 'orthodox',
    placement: 'target',
    radius: 460,
    effect: '运转时灵气提高（满级转增伤），紫霄连锁雷持续劈击强敌。',
  },
  {
    id: 'blood',
    name: '血河斩道',
    school: 'demonic',
    placement: 'aura',
    radius: 360,
    effect: '血纹绕身持续扫击，煞意叠满后收势重斩。',
  },
  {
    id: 'frenzy',
    name: '天魔乱舞',
    school: 'demonic',
    placement: 'aura',
    radius: 360,
    effect: '运转时移速大增，魔焰高频环斩，气血越低威力越盛。',
  },
  {
    id: 'abyss',
    name: '九幽黄泉',
    school: 'demonic',
    placement: 'ground',
    radius: 420,
    effect: '冥寒法域侵蚀强减速，收势引爆寒潮并短暂冰封非妖王妖物。',
  },
  {
    id: 'bone',
    name: '森罗骨狱',
    school: 'demonic',
    placement: 'aura',
    radius: 360,
    effect: '骨矛环身穿刺，受伤时反爆骨狱，收势齐发。',
  },
  {
    id: 'devour',
    name: '炼魂夺魄',
    school: 'demonic',
    placement: 'ground',
    radius: 420,
    effect: '魂丝抽取阵内妖物并回血，抽魂与斩妖叠魄后收势引爆。',
  },
  {
    id: 'curse',
    name: '七灾缠身',
    school: 'demonic',
    placement: 'target',
    radius: 460,
    effect: '刻下灾印易伤，暴击引爆连锁咒伤，收势坍缩。',
  },
  {
    id: 'soul',
    name: '铁索拘魂',
    school: 'demonic',
    placement: 'target',
    radius: 460,
    effect: '魂链连敌减速并传导伤害，收势崩断震荡。',
  },
  {
    id: 'forbidden',
    name: '逆命争天',
    school: 'demonic',
    placement: 'aura',
    radius: 360,
    effect: '运转时增伤且低血护心减伤，斩出穿透逆命弧刃并十字收势。',
  },
];

export const SECT_ARTS: SectArtDef[] = defs.map((def) => ({
  ...def,
  color: PASSIVES.find((p) => p.id === def.id)?.color ?? '#e5d095',
}));

export function sectArtInfo(id: string): SectArtDef | undefined {
  return SECT_ARTS.find((art) => art.id === id);
}

export function sectArtDuration(mastery: number): number {
  return mastery >= SECT_ART_PERFECT_MASTERY ? 5 : 4;
}

export function sectArtCooldown(mastery: number): number {
  return 25 - Math.max(SECT_ART_UNLOCK_MASTERY, Math.min(SECT_ART_PERFECT_MASTERY, mastery));
}
