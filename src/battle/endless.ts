import { PASSIVES, allowsSchool, passive, treasure, type CultivationPath } from '../core/data.ts';
import type { SaveData } from '../core/progress.ts';

export const ENDLESS = {
  hpGrowth: 1.5,
  kingStatStage: 5, // 六王伤害与气血基数取太虚劫灵的终关数值（气血再乘 kingHpScale）
  damageGrowth: 1.15,
  cooldownGrowth: 0.95, // 每轮妖王常规出招间隔乘数
  cooldownFloor: 0.5, // 出招间隔倍率下限
  kingHpScale: 0.5, // 六王气血在劫灵终关气血基础上再乘（开胃菜）
  sovereignHpScale: 1.5, // 仙尊气血在终关气血基础上再乘（主菜）
  roundDelay: 3, // 六王全灭→仙尊、仙尊→下一轮的间隔（秒）
  sceneShift: 1.5, // 轮间休息最后几秒展开新境（须 ≤ roundDelay）
  storageKey: 'qinglan-endless-best',
} as const;

export interface EndlessLoadout {
  weapons: string[]; // 1–6
  passives: string[]; // 0–MAX_PASSIVES，不含自动加入的宗门功法
  start?: number; // 起始轮次，缺省 1
}
export interface EndlessRecord {
  round: number;
  seconds: number;
  bosses: number;
  at: number;
  start?: number; // 起始轮次，缺省 1
}

/** 无尽模式采用的修行之道，与 Game 构造默认值一致。 */
export function endlessPath(save: SaveData): CultivationPath {
  return save.mortal.member ? passive(save.mortal.member.id).school : save.path;
}

/** 可选法宝：已拥有且符合修行之道 */
export function endlessWeaponPool(save: SaveData, path: CultivationPath): string[] {
  return save.artifacts.filter((id) => allowsSchool(path, treasure(id).school));
}

/** 可选功法：符合修行之道 */
export function endlessPassivePool(path: CultivationPath): string[] {
  return PASSIVES.filter((p) => allowsSchool(path, p.school)).map((p) => p.id);
}

type EndlessStorage = {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
};

function storage(): EndlessStorage | null {
  try {
    const value = (globalThis as { localStorage?: EndlessStorage }).localStorage;
    return value ?? null;
  } catch {
    return null;
  }
}

function startRound(value: unknown): number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1 ? value : 1;
}

/** 读取本机最佳（失败时返回 null，不抛出） */
export function readEndlessBest(): EndlessRecord | null {
  try {
    const raw = storage()?.getItem(ENDLESS.storageKey);
    if (!raw) return null;
    const value: unknown = JSON.parse(raw);
    if (!value || typeof value !== 'object') return null;
    const record = value as Record<string, unknown>;
    const number = (v: unknown) =>
      typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null;
    const round = number(record.round),
      seconds = number(record.seconds),
      bosses = number(record.bosses),
      at = number(record.at);
    if (round === null || seconds === null || bosses === null || at === null) return null;
    return { round, seconds, bosses, at, start: startRound(record.start) };
  } catch {
    return null;
  }
}

/** 轮次优先，其次时间 */
export function betterEndless(a: EndlessRecord, b: EndlessRecord | null): boolean {
  if (!b) return true;
  if (a.round !== b.round) return a.round > b.round;
  return a.seconds > b.seconds;
}

export function writeEndlessBest(record: EndlessRecord): void {
  try {
    storage()?.setItem(ENDLESS.storageKey, JSON.stringify(record));
  } catch {
    // 本机存档不可用时只是不显示最佳，不影响试剑。
  }
}

/** 清除本机最佳（全部 try/catch，失败不抛出） */
export function clearEndlessBest(): void {
  try {
    storage()?.removeItem(ENDLESS.storageKey);
  } catch {
    // 存储不可用时视为无记录
  }
}

const LOADOUT_KEY = 'qinglan-endless-loadout';

/** 读取上次配装（失败时返回 null，不抛出） */
export function readEndlessLoadout(): EndlessLoadout | null {
  try {
    const raw = storage()?.getItem(LOADOUT_KEY);
    if (!raw) return null;
    const value: unknown = JSON.parse(raw);
    if (!value || typeof value !== 'object') return null;
    const loadout = value as Record<string, unknown>;
    const list = (v: unknown) =>
      Array.isArray(v) && v.every((id) => typeof id === 'string') ? (v as string[]) : null;
    const weapons = list(loadout.weapons),
      passives = list(loadout.passives);
    if (!weapons || !passives) return null;
    return { weapons, passives, start: startRound(loadout.start) };
  } catch {
    return null;
  }
}

export function writeEndlessLoadout(loadout: EndlessLoadout): void {
  try {
    storage()?.setItem(LOADOUT_KEY, JSON.stringify(loadout));
  } catch {
    // 记不住配装不影响本局。
  }
}

/** 轮回后本世最佳重新累计：清空最佳并把记住的起始轮次收回第 1 轮；配装法宝与功法保留。 */
export function resetEndlessForNewLife(): void {
  clearEndlessBest();
  const stored = readEndlessLoadout();
  if (stored) writeEndlessLoadout({ ...stored, start: 1 });
}
