import { FINAL_TRIAL_STAGE, STAGES } from '../core/data.ts';
import type { Enemy, Game, Shot, Zone } from './game.ts';

export interface FatalHit {
  source: string;
  damage: number;
}

function bossName(stage: number | undefined, fallbackStage: number): string {
  const s = stage ?? fallbackStage;
  return STAGES[s]?.boss ?? '妖王';
}

export function contactDamageSource(e: Enemy, g: Pick<Game, 'stage' | 'tribulation'>): string {
  if (g.tribulation && e.boss) return '天劫核心 · 雷罡';
  if (e.boss) {
    const name = bossName(e.bossStage, g.stage);
    return e.charge > 0 ? `${name} · 冲撞` : `${name} · 近身`;
  }
  if (e.bossSummon?.kind === 'wolf') return '妖王唤灵 · 突袭';
  if (e.cacheGuardian) return '守匣精英 · 近身';
  if (e.elite) return e.charge > 0 ? '精英妖物 · 冲撞' : '精英妖物 · 近身';
  return e.charge > 0 ? '妖物 · 冲撞' : '妖物 · 近身';
}

export function shotDamageSource(b: Shot, g: Pick<Game, 'stage' | 'tribulation'>): string {
  if (g.tribulation) return '天劫 · 雷弹';
  if (b.bossMotion?.kind === 'sword') return `${bossName(FINAL_TRIAL_STAGE, g.stage)} · 诛仙一剑`;
  if (b.bossMotion) return `${bossName(b.bossStage, g.stage)} · 绝技弹幕`;
  if (b.bossStage !== undefined) return `${bossName(b.bossStage, g.stage)} · 弹幕`;
  if (b.enemySkill === 'firebolt') return '妖物 · 火弹';
  if (b.enemySkill === 'frostbolt') return '妖物 · 寒弹';
  if (b.enemySkill === 'soul') return '妖物 · 魂弹';
  return '妖物 · 弹幕';
}

export function zoneDamageSource(z: Zone, g: Pick<Game, 'stage' | 'tribulation'>): string {
  if (g.tribulation) return '天劫 · 落雷';
  switch (z.kind) {
    case 'boss-sweep':
      return `${bossName(5, g.stage)} · 星轨扫射`;
    case 'boss-judgement':
      return `${bossName(FINAL_TRIAL_STAGE, g.stage)} · 天罚落雷`;
    case 'boss-roots':
      return `${bossName(0, g.stage)} · 藤缠荆棘`;
    case 'boss-flame':
      return `${bossName(1, g.stage)} · 烈焰路`;
    case 'boss-frost':
      return `${bossName(2, g.stage)} · 寒霜阵`;
    case 'boss-miasma':
      return `${bossName(3, g.stage)} · 毒瘴`;
    case 'boss-soul':
      return `${bossName(4, g.stage)} · 冥域术法`;
    case 'boss-rift':
      return `${bossName(5, g.stage)} · 裂隙术法`;
    case 'boss-thunder':
      return `${bossName(6, g.stage)} · 雷域`;
    case 'enemy-roots':
      return '区域 · 藤缠荆棘';
    case 'enemy-frost':
      return '区域 · 寒霜阵';
    case 'enemy-miasma':
      return '区域 · 毒瘴';
    case 'enemy-firepath':
      return '区域 · 烈焰路';
    case 'enemy-thunder':
    case 'enemy-thunderpath':
      return '区域 · 雷域';
    case 'poison':
      return '区域 · 毒雾';
    case 'blast':
      return '区域 · 爆裂冲击';
    default:
      return '区域 · 术法伤害';
  }
}
