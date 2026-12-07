import { ENDLESS } from './endless.ts';
import {
  FINAL_TRIAL_STAGE,
  MAX_PASSIVE_LEVEL,
  MAX_RUN_LEVEL,
  MAX_WEAPON_LEVEL,
  STAGES,
  TAU,
  TRIAL_BOSS_STAGES,
  type WeaponKind,
} from '../core/data.ts';
import { enemyCombatStats } from './enemy-stats.ts';
import type { EndlessLoadout } from './endless.ts';
import type { Game } from './game.ts';
import type { Enemy, Point } from './game-types.ts';

type EndlessHost = Pick<
  Game,
  | 'save'
  | 'endless'
  | 'endlessRound'
  | 'endlessStart'
  | 'endlessPhase'
  | 'endlessNextAt'
  | 'level'
  | 'xp'
  | 'weapons'
  | 'passives'
  | 'player'
  | 'stage'
  | 'difficulty'
  | 'time'
  | 'viewport'
  | 'enemies'
  | 'nextTrialBossAt'
  | 'altar'
>;

export interface EndlessOps {
  canEvolve(id: string): boolean;
  maxHealth(): number;
  bossArrival(enemy: Enemy): void;
  spawnEnemy(type: number, elite: boolean, boss: boolean, at?: Point, bossStage?: number): Enemy;
  announce(message: string): void;
  onEvent(name: string): void;
  getEndlessNext(): 'kings' | 'sovereign';
  setEndlessNext(value: 'kings' | 'sovereign'): void;
  getEndlessWave(): number;
  setEndlessWave(value: number): void;
  getEndlessSceneAnnounced(): boolean;
  setEndlessSceneAnnounced(value: boolean): void;
}

export function initEndlessState(
  host: EndlessHost,
  loadout: EndlessLoadout,
  ops: EndlessOps,
): void {
  host.endless = true;
  host.altar = null;
  host.level = MAX_RUN_LEVEL;
  host.xp = 0;
  host.weapons = loadout.weapons.map((id) => ({
    id: id as WeaponKind,
    level: MAX_WEAPON_LEVEL,
    evolved: false,
    timer: 0,
  }));
  host.passives = {};
  if (host.save.mortal.member) host.passives[host.save.mortal.member.id] = MAX_PASSIVE_LEVEL;
  for (const id of loadout.passives) host.passives[id] = MAX_PASSIVE_LEVEL;
  for (const w of host.weapons) if (ops.canEvolve(w.id)) w.evolved = true;
  host.player.maxHp = ops.maxHealth();
  host.player.hp = host.player.maxHp;
  const start = Math.max(1, Math.floor(loadout.start ?? 1));
  host.endlessRound = start;
  host.endlessStart = start;
  ops.setEndlessWave(0);
  ops.setEndlessNext('kings');
  host.endlessPhase = 'rest';
  host.endlessNextAt = 1;
  ops.setEndlessSceneAnnounced(false);
  host.nextTrialBossAt = Number.POSITIVE_INFINITY; // 无尽模式不走终关的定时妖王预告
  ops.announce(`劫海试剑 · 第 ${start} 轮`);
}

export function updateEndless(host: EndlessHost, ops: EndlessOps): void {
  if (host.endlessPhase === 'rest') {
    if (
      ops.getEndlessNext() === 'kings' &&
      ops.getEndlessWave() > 0 &&
      !ops.getEndlessSceneAnnounced() &&
      host.time >= host.endlessNextAt - ENDLESS.sceneShift
    ) {
      ops.setEndlessSceneAnnounced(true);
      const to = Math.min(host.endlessRound, FINAL_TRIAL_STAGE);
      if (to !== Math.min(host.endlessRound - 1, FINAL_TRIAL_STAGE))
        ops.announce(`踏入 · ${STAGES[to].name}`);
    }
    if (host.time < host.endlessNextAt) return;
    if (ops.getEndlessNext() === 'sovereign') spawnEndlessSovereign(host, ops);
    else spawnEndlessKings(host, ops);
    return;
  }
  if (host.endlessPhase === 'kings') {
    if (!host.enemies.some((e) => e.boss && !e.dead)) {
      host.endlessPhase = 'rest';
      ops.setEndlessNext('sovereign');
      host.endlessNextAt = host.time + ENDLESS.roundDelay;
    }
    return;
  }
  if (!host.enemies.some((e) => e.boss && !e.dead)) {
    // 每轮打完直接回满，不受治疗增减效果影响。
    host.player.hp = host.player.maxHp;
    host.endlessPhase = 'rest';
    ops.setEndlessNext('kings');
    host.endlessNextAt = host.time + ENDLESS.roundDelay;
    ops.announce(`第 ${host.endlessRound} 轮已破 · 劫海再起`);
  }
}

function spawnEndlessKings(host: EndlessHost, ops: EndlessOps): void {
  ops.setEndlessSceneAnnounced(false);
  ops.setEndlessWave(ops.getEndlessWave() + 1);
  if (ops.getEndlessWave() > 1) host.endlessRound++;
  const round = host.endlessRound;
  const hpFactor = ENDLESS.hpGrowth ** (round - 1);
  const damageFactor = ENDLESS.damageGrowth ** (round - 1);
  // 六王气血与伤害统一按太虚劫灵的终关数值，不再随各自阶位递增。
  const base = enemyCombatStats(
    host.stage,
    host.difficulty,
    host.time,
    10,
    false,
    true,
    ENDLESS.kingStatStage,
    0,
  );
  const stages = TRIAL_BOSS_STAGES.slice(0, 6);
  stages.forEach((bossStage, i) => {
    const angle = (i / stages.length) * TAU;
    const enemy = ops.spawnEnemy(
      10,
      false,
      true,
      {
        x: host.player.x + Math.cos(angle) * (host.viewport.width / 2 + 70),
        y: host.player.y + Math.sin(angle) * (host.viewport.height / 2 + 70),
      },
      bossStage,
    );
    enemy.hp = enemy.maxHp = base.hp * ENDLESS.kingHpScale * hpFactor;
    enemy.damage = base.damage * damageFactor;
    ops.bossArrival(enemy);
  });
  host.endlessPhase = 'kings';
  const scene = STAGES[Math.min(round - 1, FINAL_TRIAL_STAGE)].name;
  ops.announce(`第 ${round} 轮 · ${scene} · 六王齐至`);
  ops.onEvent('boss');
}

function spawnEndlessSovereign(host: EndlessHost, ops: EndlessOps): void {
  const round = host.endlessRound;
  const enemy = ops.spawnEnemy(10, false, true, undefined, FINAL_TRIAL_STAGE);
  enemy.hp = enemy.maxHp = enemy.maxHp * ENDLESS.sovereignHpScale * ENDLESS.hpGrowth ** (round - 1);
  enemy.damage *= ENDLESS.damageGrowth ** (round - 1);
  ops.bossArrival(enemy);
  host.endlessPhase = 'sovereign';
  ops.announce(`第 ${round} 轮 · 九天执劫仙尊降临`);
  ops.onEvent('boss');
}
