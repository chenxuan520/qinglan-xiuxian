import { bossShotPose, segmentDistance } from '../../src/battle/boss-mechanics.ts';
import {
  hazardDistance,
  rotateZone,
  slowingHazard,
  bindingHazard,
  entanglingHazard,
  poisonousHazard,
} from '../../src/battle/regional-hazards.ts';
import { ENEMIES } from '../../src/core/data.ts';

import { claimSuppliesReward, canClaimLifespanAd } from '../../src/ads/ad-reward-limits.ts';
import { battleViewport } from '../../src/battle/view-scale.ts';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { isMainThread, parentPort, workerData } from 'node:worker_threads';
import { Game } from '../../src/battle/game.ts';
import type { Enemy } from '../../src/battle/game.ts';
import {
  ELEMENTS,
  MAX_FORGE_LEVEL,
  ROOT_STARTERS,
  rootElementsFor,
  STAGES,
  STAGE_YEARS_PER_MINUTE,
  treasure,
  adSupplies,
} from '../../src/core/data.ts';
import { AD_SECONDS } from '../../src/ads/ad-rules.ts';
import { autoplayChoice, autoplayInput } from '../../src/battle/autoplay.ts';
import { validAutoplayBuild, type AutoplayBuild } from '../../src/battle/autoplay-build.ts';
import {
  completeTribulation,
  enterImmortalGate,
  extendLifespan,
  forge,
  forgeCost,
  freshSave,
  lifespanInfo,
  readSave,
  realmCost,
  realmInfo,
  settleRun,
  train,
  trainingCost,
  trainingYears,
  tribulationDue,
} from '../../src/core/progress.ts';
import type { SaveData } from '../../src/core/progress.ts';
import {
  entryCost,
  joinSect,
  resolveActivity,
  sectDuesPending,
  settleSectDues,
  startActivity,
  studyPlan,
} from '../../src/town/mortal.ts';
import { buyMedicine, useMedicine } from '../../src/items/medicine.ts';
import {
  activeMedicines,
  medicineInfo,
  refreshMedicineShop,
} from '../../src/items/medicine-data.ts';
import { caseKey, LIMITS, seeded } from './balance-policy.ts';
import type { BalanceCase, Device } from './balance-policy.ts';

export interface BossSample {
  stage: number;
  at: number;
  deadAt: number | null;
  observedSeconds: number;
  hpFraction: number;
}
export interface BattleSample {
  stage: number;
  attempt: number;
  state: string;
  seconds: number;
  entryStep: number;
  exitStep: number;
  cultivation: number;
  at90: { cultivation: number; step: number; level: number } | null;
  bosses: BossSample[];
  trials: { state: string; seconds: number; round: number }[];
  maxAliveBosses: number;
  firstClearCultivation: number;
}
export interface CampaignSample {
  case: BalanceCase;
  key: string;
  complete: boolean;
  cleared: number;
  stop: string;
  battles: BattleSample[];
  ads: { supplies: number; borrow: number; revive: number };
  seconds: number;
  adSeconds: number;
  cultivation: number;
}
interface Ledger {
  supplies: number;
  borrow: number;
  revive: number;
  trials: { state: string; seconds: number; round: number }[];
}
const assisted = (c: BalanceCase) => c.profile === 'ads-only' || c.profile === 'maxed';
class BudgetStop extends Error {}
function withRandom<T>(random: () => number, action: () => T): T {
  const previous = Math.random;
  Math.random = random;
  try {
    return action();
  } finally {
    Math.random = previous;
  }
}
export function initialSave(c: BalanceCase) {
  const element = treasure(c.starter).element;
  const elements = rootElementsFor(c.root, [element], seeded(c.seed * 913));
  const pool =
    c.path === 'dual'
      ? Object.values(ROOT_STARTERS).flat()
      : Object.values(ROOT_STARTERS).map((pair) => pair[c.path === 'demonic' ? 1 : 0]);
  // 无灵根走实际随机本命入口；兼修可通过现有本命选择换成已拥有的魔道法宝。
  const save = withRandom(seeded(c.seed * 4153), () =>
    freshSave(
      c.root,
      elements,
      c.path,
      c.root === 'none'
        ? () => (pool.indexOf(c.starter) + 0.1) / pool.length
        : seeded(c.seed * 104729),
    ),
  );
  if (save.starter !== c.starter) {
    assert.equal(c.path, 'dual');
    assert.ok(save.artifacts.includes(c.starter));
    save.starter = c.starter;
  }
  save.autoplay = true;
  const loaded = readSave(JSON.stringify(save), seeded(c.seed));
  assert.equal(loaded.status, 'ok');
  assert.equal(loaded.save.starter, c.starter);
  assert.equal(loaded.save.spiritRoot, c.root);
  assert.ok(ELEMENTS.some((e) => e.id === element));
  return loaded.save;
}
function viewport(g: Game, device: Device) {
  g.viewport = device === 'phone' ? battleViewport(390, 844) : battleViewport(1365, 900);
}
function trial(
  save: SaveData,
  source: Game | null,
  random: () => number,
  c: BalanceCase,
  ledger: Ledger,
) {
  const age = save.age,
    cultivation = save.cultivation;
  const g = withRandom(random, () => Game.createTribulation(save, source));
  g.random = random;
  viewport(g, c.device);
  let frame = 0;
  while (frame < LIMITS.trialSeconds * 30 && g.state !== 'won') {
    if (g.state === 'lost') {
      if (!assisted(c) || !g.revive()) break;
      ledger.revive++;
    }
    if (frame % 4 === 0) g.input = avoidBind(g, autoplayInput(g));
    g.update(1 / 30);
    frame++;
  }
  assert.equal(save.age, age);
  assert.equal(save.cultivation, cultivation);
  const row = {
    state: g.state === 'won' || g.state === 'lost' ? g.state : 'timeout',
    seconds: g.time,
    round: g.tribulation,
  };
  ledger.trials.push(row);
  if (row.state !== 'won') throw new BudgetStop(`tribulation-${row.state}`);
  assert.ok(completeTribulation(save, g.tribulation));
  return row;
}
function supplies(save: SaveData, stones: number, iron: number, ledger: Ledger, c: BalanceCase) {
  while (save.stones < stones || save.iron < iron) {
    if (ledger.supplies >= LIMITS.supplies) throw new BudgetStop('supplies-budget');
    if (c.profile === 'maxed') {
      // 理论上限：不受广告物资冷却，按当前解锁进度发放同额物资，并照常计入广告使用次数。
      const reward = adSupplies(save.unlocked);
      save.stones += reward.stones;
      save.iron += reward.iron;
      save.adUsage.supplies++;
    } else if (!claimSuppliesReward(save)) throw new BudgetStop('supplies-cooldown');
    ledger.supplies++;
  }
}
function boundaries(save: SaveData, c: BalanceCase, ledger: Ledger, random: () => number) {
  for (let guard = 0; guard < LIMITS.preparationOperations; guard++) {
    if (tribulationDue(save)) {
      trial(save, null, random, c, ledger);
      continue;
    }
    if (lifespanInfo(save).remaining === 0) {
      if (!assisted(c)) throw new BudgetStop('expired');
      if (!canClaimLifespanAd(save)) throw new BudgetStop('expired');
      assert.ok(extendLifespan(save));
      save.adUsage.lifespan++;
      ledger.borrow++;
      resolveActivity(save, random);
      continue;
    }
    if (sectDuesPending(save)) {
      supplies(save, save.mortal.member!.dues, 0, ledger, c);
      assert.ok(settleSectDues(save, false, random));
      continue;
    }
    return;
  }
  throw new BudgetStop('boundary-budget');
}
function roomForYears(
  save: SaveData,
  years: number,
  c: BalanceCase,
  ledger: Ledger,
  random: () => number,
) {
  for (let guard = 0; guard < LIMITS.preparationOperations; guard++) {
    boundaries(save, c, ledger, random);
    if (lifespanInfo(save).remaining > years + 1e-9) return true;
    if (Math.round(lifespanInfo(save).base * 0.3) <= years + 1e-9) return false;
    const age = save.age;
    if (!save.mortal.activity) assert.ok(startActivity(save, 'herbs', random));
    else assert.ok(resolveActivity(save, random));
    assert.ok(save.age > age);
  }
  throw new BudgetStop('years-budget');
}
function prepare(
  save: SaveData,
  stage: number,
  c: BalanceCase,
  ledger: Ledger,
  random: () => number,
) {
  boundaries(save, c, ledger, random);
  if (c.profile === 'ads-only' || c.profile === 'bare') return;
  if (c.profile === 'earned') {
    const startingAge = save.age,
      budget = lifespanInfo(save).remaining * 0.2;
    const reserve = (STAGES[stage].minutes + 2) * STAGE_YEARS_PER_MINUTE[stage];
    for (let i = 0; i < 12; i++) {
      forge(save, save.starter);
      for (const kind of ['power', 'vitality', 'speed'] as const)
        if (
          save.age - startingAge + trainingYears(save) <= budget &&
          lifespanInfo(save).remaining > reserve + 5
        )
          train(save, kind);
    }
    return;
  }
  // 能修满的照旧修满；寿元不够修满时，为出发与战斗预留年岁，停在已修到的阶数。
  const remainingLevels = 60 - (save.training.vitality + save.training.power + save.training.speed);
  const canFinishTraining = lifespanInfo(save).remaining > remainingLevels * trainingYears(save);
  const reserve = (STAGES[stage].minutes + 2) * STAGE_YEARS_PER_MINUTE[stage];
  for (const kind of ['vitality', 'power', 'speed'] as const) {
    while (save.training[kind] < 20) {
      if (!canFinishTraining && lifespanInfo(save).remaining - trainingYears(save) <= reserve + 5)
        break;
      supplies(save, trainingCost(save.training[kind]), 0, ledger, c);
      assert.ok(train(save, kind));
    }
    if (!canFinishTraining && lifespanInfo(save).remaining - trainingYears(save) <= reserve + 5)
      break;
  }
  // 只炼已收藏且本路线能用的法宝，不凭空解锁/加属性/修改资质。
  for (const id of save.artifacts.filter(
    (id) => c.path === 'dual' || treasure(id).school === c.path,
  ))
    while ((save.forge[id] ?? 0) < MAX_FORGE_LEVEL) {
      const cost = forgeCost(save.forge[id] ?? 0);
      supplies(save, cost.stones, cost.iron, ledger, c);
      assert.ok(forge(save, id));
    }
  if (!save.mortal.member) {
    const passive = new Game(save, stage, c.difficulty, random).evolutionRequirements(
      save.starter,
    )[0];
    supplies(save, entryCost(save), 0, ledger, c);
    assert.ok(joinSect(save, passive));
  }
  for (let guard = 0; studyPlan(save).eligible; guard++) {
    if (guard >= LIMITS.preparationOperations) throw new BudgetStop('study-budget');
    const plan = studyPlan(save);
    if (!roomForYears(save, plan.years, c, ledger, random)) throw new BudgetStop('study-lifespan');
    supplies(save, plan.stones, 0, ledger, c);
    assert.ok(startActivity(save, 'study', random));
    for (let i = 0; save.mortal.activity; i++) {
      if (i >= LIMITS.preparationOperations) throw new BudgetStop('activity-budget');
      boundaries(save, c, ledger, random);
      if (save.mortal.activity) assert.ok(resolveActivity(save, random));
    }
  }
  boundaries(save, c, ledger, random);
  refreshMedicineShop(save.medicine, save.age, random);
  const shop = save.medicine.shop;
  assert.ok(shop);
  // 三槽实际商店药效，不购买改根/永久修为丹，不把广告当无限修为。
  for (const id of ['jinsui', 'bigu', 'huanglong', 'huxin', 'yangjing', 'yingxiang']) {
    if (!shop.ids.includes(id) || activeMedicines(save.medicine, save.age).length >= 3) continue;
    if ((save.medicine.active[id] ?? 0) > save.age) continue;
    supplies(save, medicineInfo(id)!.price, 0, ledger, c);
    if (buyMedicine(save, id)) assert.ok(useMedicine(save, id).ok);
  }
  if (canFinishTraining) assert.ok(Object.values(save.training).every((n) => n === 20));
  assert.equal(save.forge[save.starter], MAX_FORGE_LEVEL);
  assert.ok(activeMedicines(save.medicine, save.age).length <= 3);
  assert.equal(save.spiritRoot, c.root);
}
// 定身换伤的研究候选，只在此分支的模拟器里参与走位。
const dt = 1 / 30,
  frames = 4;
const moves = [
  { x: 0, y: 0 },
  ...Array.from({ length: 32 }, (_, i) => ({
    x: Math.cos((i * Math.PI) / 16),
    y: Math.sin((i * Math.PI) / 16),
  })),
];

function controlCost(g, id, t) {
  if (id === 6) return 0.05; // Hidden effect on impact; never draw RNG to predict it.
  const time = g.time + t,
    med = g.medicine.poison < 1 ? 0.5 : 1;
  if (id === 0 && g.entangled <= t && time >= g.nextEnemyEntangleAt) return 0.05 * med;
  if (id === 2 && g.slowed <= t && time >= g.nextEnemySlowAt) return 0.07 * med;
  if (id === 4 && g.sealed <= t && time >= g.nextEnemySealAt) return 0.16 * med;
  if (id === 5 && g.immobilized <= t && time >= g.nextEnemyBindAt) return 0.24 * med;
  if (id === 3 && g.corroded <= t) return 0.035 * med;
  return 0;
}
function chooseLighterHit(g, old) {
  const p = g.player;
  if (
    p.invincible > 0 ||
    g.buddhaShieldReady ||
    g.immobilized > 0 ||
    g.tribulation ||
    g.gravityBoss ||
    g.endless
  )
    return;
  const speed = g.stats.speed,
    H = frames * dt,
    travel = speed * H;
  const sites = [];
  const add = (obj, k, d, id, burn = false) =>
    sites.push({ obj, k, d: d * g.stats.armor, id, burn });
  for (const e of g.enemies) {
    if (e.dead || e.illusionOf !== undefined || e.bossSummon || e.frozenUntil > g.time || !e.damage)
      continue;
    const dx = e.x - p.x,
      dy = e.y - p.y,
      max = e.radius + 13 + travel + (e.charge > 0 ? 820 : e.speed) * H;
    if (dx * dx + dy * dy > max * max) continue;
    add(e, 0, e.damage, -1);
  }
  for (const b of g.shots) {
    if (b.kind !== 'hostile' || b.life <= 0) continue;
    const dx = b.x - p.x,
      dy = b.y - p.y,
      max = b.radius + 12 + travel + (b.bossMotion ? 1500 : Math.abs(b.vx) + Math.abs(b.vy)) * H;
    if (dx * dx + dy * dy > max * max) continue;
    if (b.bossMotion?.kind === 'memory' && !b.bossMotion.locked) return;
    const id = b.enemySkill === 'soul' ? 4 : b.enemySkill === 'frostbolt' ? 2 : (b.bossStage ?? -1);
    add(
      b,
      1,
      g.hostileShotDamage(b),
      id,
      id === 1 || (!g.isFinalTrial && g.stage === 1 && b.enemySkill === 'firebolt'),
    );
  }
  for (const z of g.zones) {
    if (!z.hostile || z.life <= 0 || z.delay >= H) continue;
    const margin =
      travel +
      Math.hypot(z.vx || 0, z.vy || 0) * H +
      (z.spinSpeed ? Math.abs(z.spinSpeed * z.spinOuter) * H : 0);
    if (hazardDistance(z, p) > z.radius + 8 + margin) continue;
    const id = bindingHazard(z)
      ? 5
      : slowingHazard(z)
        ? 2
        : entanglingHazard(z)
          ? 0
          : poisonousHazard(z)
            ? 3
            : z.kind === 'boss-soul'
              ? 4
              : z.kind === 'boss-rift'
                ? 5
                : ['boss-judgement', 'boss-thunder'].includes(z.kind)
                  ? 6
                  : -1;
    add(
      z,
      2,
      z.damage * (poisonousHazard(z) ? g.medicine.poison : 1),
      id,
      z.kind === 'boss-flame' || (g.stage === 1 && z.kind === 'enemy-firepath'),
    );
  }
  if (!sites.some((s) => s.id !== -1 && s.id !== 1 && s.id !== 6)) return;
  if (
    sites.length < 2 ||
    sites.every((s) => s.d === sites[0].d && s.id === sites[0].id && s.burn === sites[0].burn)
  )
    return;
  const frameSites = Array.from({ length: frames }, () => []);
  for (const s of sites) {
    const b = s.obj,
      k = s.k;
    let x = b.x,
      y = b.y,
      vx = b.vx,
      vy = b.vy;
    let z = k === 2 ? { ...b } : null;
    for (let i = 1; i <= frames; i++) {
      const t = i * dt;
      let a = {
        ...s,
        x,
        y,
        rad: b.radius + (k === 0 ? 13 : k === 1 ? 12 : 8),
        ox: x,
        oy: y,
        zone: false,
        sword: false,
        damage: true,
        control: false,
      };
      if (k === 0) {
        if ((b.windup ?? 0) > t) {
          /* stationary */
        } else if (b.charge > 0) {
          const from = Math.min(b.boss ? 0.7 : 0.55, b.charge),
            to = Math.min(from, Math.max(0, b.charge - t));
          x = b.x + (from - to) * (b.boss ? 820 : 380) * b.dx;
          y = b.y + (from - to) * (b.boss ? 820 : 380) * b.dy;
        } else {
          const d = Math.hypot(b.x - p.x, b.y - p.y) || 1;
          const retreat =
            !b.boss && ['ranged', 'volley', 'nova', 'summon'].includes(ENEMIES[b.type].behavior);
          const local =
            retreat && ['roots', 'frost', 'miasma', 'storm'].includes(g.enemyTactics(b.type).skill);
          const m = retreat && d < (local ? 160 : 240) ? (d < (local ? 110 : 160) ? -0.4 : 0) : 1;
          const vel = b.speed * (b.slow > t ? 0.35 : 1) * m;
          x = b.x + ((p.x - b.x) / d) * vel * t;
          y = b.y + ((p.y - b.y) / d) * vel * t;
        }
      } else if (k === 1) {
        if (b.life <= t) break;
        if (b.bossMotion) {
          let pose = bossShotPose(b, b.age + t);
          x = pose.x;
          y = pose.y;
          if (!pose.active) continue;
          a.sword = b.bossMotion.kind === 'sword';
          if (a.sword) {
            let prev = bossShotPose(b, b.age + t - dt);
            a.ox = prev.x;
            a.oy = prev.y;
          }
        } else {
          if (b.bossStage === 4) {
            const turn = Math.min(dt, Math.max(0, 1.2 - (b.age + t - dt))) * 0.55,
              ov = vx;
            vx = ov * Math.cos(turn) - vy * Math.sin(turn);
            vy = ov * Math.sin(turn) + vy * Math.cos(turn);
          }
          x += vx * dt;
          y += vy * dt;
        }
      } else {
        if (z.delay > 0) {
          z.delay -= dt;
          continue;
        }
        if (z.vx !== undefined) {
          z.x += z.vx * dt;
          z.y += z.vy * dt;
          if (z.endX !== undefined) {
            z.endX += z.vx * dt;
            z.endY += z.vy * dt;
          }
        }
        rotateZone(z, dt);
        z.life -= dt;
        z.tick -= dt;
        if (z.life <= 0) break;
        if (z.kind === 'boss-sweep') {
          z.hitCooldown = Math.max(0, (z.hitCooldown ?? 0) - dt);
          a.damage = !z.hitCooldown;
        } else {
          a.control = bindingHazard(z) || slowingHazard(z) || entanglingHazard(z);
          a.damage = z.tick <= 0;
          if (a.damage) z.tick = 0.5;
        }
        if (!a.damage && !a.control) continue;
        a.zone = { ...z };
        x = z.x;
        y = z.y;
      }
      a.x = x;
      a.y = y;
      frameSites[i - 1].push(a);
    }
  }
  function outcome(v) {
    let cc = 0;
    for (let i = 0; i < frames; i++) {
      const t = (i + 1) * dt,
        x = p.x + v.x * speed * t,
        y = p.y + v.y * speed * t;
      for (const a of frameSites[i]) {
        if (
          a.zone
            ? hazardDistance(a.zone, { x, y }) >= a.rad ||
              (a.zone.spinCenter &&
                Math.hypot(x - a.zone.spinCenter.x, y - a.zone.spinCenter.y) < a.zone.spinInner)
            : a.sword
              ? segmentDistance({ x, y }, { x: a.ox, y: a.oy }, a) >= a.rad
              : (a.x - x) ** 2 + (a.y - y) ** 2 >= a.rad * a.rad
        )
          continue;
        const severity = controlCost(g, a.id, t);
        if (a.control) cc = Math.max(cc, severity);
        if (a.damage) {
          const hp = a.d * (1 + (a.burn && g.burning.life <= t ? 0.2 : 0));
          return {
            d: hp,
            instant: a.d,
            cc: Math.max(cc, severity),
            k: a.k,
            tag: a.k === 0 ? 'contact' : a.k === 2 ? a.obj.kind : 'shot' + a.id,
            t,
          };
        }
      }
    }
    return null;
  }
  const base = outcome(old);
  if (
    !base ||
    !base.d ||
    !['boss-rift', 'enemy-thunderpath', 'shot5'].includes(base.tag) ||
    base.cc < 0.08
  )
    return;
  const ranked = [{ v: old, hit: base }];
  for (const v of moves) {
    const h = outcome(v);
    if (!h || !h.d) return;
    ranked.push({ v, hit: h });
  }
  {
    const cost = (h) => (h.instant >= p.hp ? 1e6 : 0) + h.d / Math.max(1, p.hp) + h.cc;
    let record = cost(base),
      best = ranked[0];
    for (const r of ranked.slice(1)) {
      const h = r.hit;
      if (h.d > base.d + 1e-8) continue;
      const a = cost(h);
      if (
        a < record - 1e-9 ||
        (best.v !== old &&
          Math.abs(a - record) < 1e-9 &&
          r.v.x * old.x + r.v.y * old.y > best.v.x * old.x + best.v.y * old.y)
      ) {
        best = r;
        record = a;
      }
    }
    if (best.v !== old && record + 0.015 < cost(base)) return { base, best };
  }
}

// Only used on this research branch. The normal balancing protocol still drives the game, including retries.
function avoidBind(g: Game, old: { x: number; y: number }) {
  if (g.stage !== 5) return old;
  if (
    g.immobilized > 0 ||
    g.player.invincible > 0 ||
    (!g.bossSpawned &&
      !g.zones.some((z) => z.hostile && z.kind === 'enemy-thunderpath') &&
      !g.shots.some((b) => b.kind === 'hostile' && b.bossStage === 5))
  )
    return old;
  if (
    !g.zones.some(
      (z) =>
        z.hostile &&
        (z.kind === 'boss-rift' || z.kind === 'enemy-thunderpath') &&
        z.delay <= 4 / 30,
    ) &&
    !g.shots.some((b) => b.kind === 'hostile' && b.bossStage === 5)
  )
    return old;
  const choice = chooseLighterHit(g, old);
  if (
    !choice ||
    choice.best.hit.cc > 0 ||
    choice.best.hit.d > choice.base.d ||
    choice.best.hit.instant >= g.player.hp
  )
    return old;
  return choice.best.v;
}

function fight(save: SaveData, stage: number, attempt: number, c: BalanceCase, ledger: Ledger) {
  const random = seeded(c.seed * 104729 + attempt * 101 + stage * 15485863);
  let g = new Game(save, stage, c.difficulty, random);
  viewport(g, c.device);
  const entryStep = realmInfo(save.cultivation).step,
    cultivation = save.cultivation;
  const bosses: { enemy: Enemy; stage: number; at: number; deadAt: number | null }[] = [];
  function instrument() {
    const source = g,
      spawn = source.spawnEnemy.bind(source);
    source.spawnEnemy = (...args: Parameters<Game['spawnEnemy']>) => {
      const enemy = spawn(...args);
      if (enemy.boss)
        bosses.push({ enemy, stage: enemy.bossStage ?? stage, at: source.time, deadAt: null });
      return enemy;
    };
  }
  instrument();
  let frame = 0,
    stop = '',
    maxAliveBosses = 0;
  let at90: BattleSample['at90'] = null;
  const trials: BattleSample['trials'] = [];
  function observeBossDeaths() {
    for (const b of bosses) if (b.deadAt === null && b.enemy.dead) b.deadAt = g.time;
  }
  while (frame < LIMITS.battleSeconds * 30 && g.state !== 'won') {
    if (g.expired) {
      if (!assisted(c)) {
        stop = 'expired';
        break;
      }
      if (!canClaimLifespanAd(save)) {
        stop = 'expired';
        break;
      }
      assert.ok(g.borrowLife());
      save.adUsage.lifespan++;
      ledger.borrow++;
      g.resume();
    }
    if (g.state === 'lost') {
      if (!assisted(c) || !g.revive()) {
        stop = 'lost';
        break;
      }
      ledger.revive++;
    }
    if (tribulationDue(save)) {
      const snapshot = g.snapshot();
      save.tribulationReturn = snapshot;
      try {
        trials.push(trial(save, g, random, c, ledger));
      } catch (error) {
        if (!(error instanceof BudgetStop)) throw error;
        stop = error.message;
        break;
      }
      save.tribulationReturn = null;
      const restored = withRandom(random, () => Game.restore(save, snapshot));
      if (!restored) {
        const fixture = join(
          tmpdir(),
          `qinglan-gate-restore-${caseKey(c).replaceAll('/', '-')}-${stage}-${attempt}.json`,
        );
        writeFileSync(fixture, JSON.stringify({ save, snapshot }));
      }
      assert.ok(restored, `续局恢复失败：${caseKey(c)} 第 ${stage + 1} 关`);
      g = restored;
      g.random = random;
      viewport(g, c.device);
      for (const b of bosses) {
        if (b.deadAt !== null) continue;
        const enemy = g.enemies.find((e) => e.id === b.enemy.id);
        assert.ok(enemy, '存活妖王不能在恢复时消失');
        b.enemy = enemy;
      }
      instrument();
      g.resume();
    }
    for (let guard = 0; g.state === 'upgrade'; guard++) {
      assert.ok(guard < 200, '升级循环不能无止境');
      const choice = autoplayChoice(g);
      assert.ok(choice);
      if (choice.reroll) assert.ok(g.reroll());
      else assert.ok(g.choose(choice.index));
      // 仙器觉醒可在选择时击杀妖王并结束本局，不能等下一个战斗帧才记死亡。
      observeBossDeaths();
    }
    if (g.state === 'won' || g.state === 'lost') continue;
    assert.equal(g.state, 'playing');
    if (frame % 4 === 0) g.input = avoidBind(g, autoplayInput(g));
    g.update(1 / 30);
    frame++;
    observeBossDeaths();
    maxAliveBosses = Math.max(maxAliveBosses, bosses.filter((b) => b.deadAt === null).length);
    if (g.time >= 90 && !at90)
      at90 = {
        cultivation: save.cultivation - cultivation,
        step: realmInfo(save.cultivation).step,
        level: g.level,
      };
  }
  const state = stop || (g.state === 'won' ? 'won' : 'timeout');
  const credited = save.cultivation;
  // 寿尽也是原局失败结算，不能漏掉已获得的修为、物资；未完成的天劫保留未结算。
  const rewards = ['won', 'lost', 'expired'].includes(state)
    ? settleRun(save, { ...g.snapshot(), victory: state === 'won' })
    : null;
  if (rewards) assert.equal(save.cultivation - credited, rewards.cultivationRemaining);
  return {
    stage,
    attempt,
    state,
    seconds: g.time,
    entryStep,
    exitStep: realmInfo(save.cultivation, save.completed.includes(6)).step,
    cultivation: save.cultivation - cultivation,
    at90,
    trials,
    maxAliveBosses,
    firstClearCultivation: rewards?.firstClearCultivation ?? 0,
    bosses: bosses.map((b) => ({
      stage: b.stage,
      at: b.at,
      deadAt: b.deadAt,
      observedSeconds: (b.deadAt ?? g.time) - b.at,
      hpFraction: Math.max(0, b.enemy.hp / b.enemy.maxHp),
    })),
  } satisfies BattleSample;
}
export function simulateCampaign(
  c: BalanceCase,
  stageCount = STAGES.length,
  autoplayBuild?: AutoplayBuild,
): CampaignSample {
  assert.ok(Number.isInteger(stageCount) && stageCount >= 1 && stageCount <= STAGES.length);
  const save = initialSave(c);
  if (autoplayBuild !== undefined) {
    assert.ok(validAutoplayBuild(autoplayBuild), '培养倾向设置无效');
    save.autoplayBuild = structuredClone(autoplayBuild);
  }
  const ledger: Ledger = { supplies: 0, borrow: 0, revive: 0, trials: [] };
  const battles: BattleSample[] = [];
  let stop = 'attempt-cap';
  for (let stage = 0; stage < stageCount; stage++) {
    let won = false;
    for (let attempt = 1; attempt <= (c.profile === 'bare' ? 1 : LIMITS.attempts); attempt++) {
      const random = seeded(c.seed * 781 + save.runs * 101 + stage * 137);
      try {
        withRandom(random, () => prepare(save, stage, c, ledger, random));
      } catch (error) {
        if (!(error instanceof BudgetStop)) throw error;
        stop = error.message;
        break;
      }
      const row = withRandom(seeded(c.seed), () => fight(save, stage, attempt, c, ledger));
      battles.push(row);
      assert.equal(save.spiritRoot, c.root);
      stop = row.state;
      won = row.state === 'won';
      if (won || row.state !== 'lost') break;
    }
    if (!won) break;
  }
  if (save.completed.includes(6)) {
    assert.equal(realmInfo(save.cultivation, true).name, '真仙');
    assert.ok(enterImmortalGate(structuredClone(save)));
  }
  if (c.profile === 'bare') {
    assert.ok(Object.values(save.training).every((n) => n === 0));
    assert.ok(Object.values(save.forge).every((n) => n === 0));
    assert.equal(save.mortal.member, null);
    assert.equal(activeMedicines(save.medicine, save.age).length, 0);
    assert.equal(ledger.supplies + ledger.borrow + ledger.revive, 0);
    assert.ok(battles.every((b) => b.attempt === 1));
  }
  return {
    case: c,
    key: caseKey(c),
    complete: save.completed.includes(6),
    cleared: save.completed.length,
    stop,
    battles,
    ads: { supplies: ledger.supplies, borrow: ledger.borrow, revive: ledger.revive },
    seconds:
      battles.reduce((n, b) => n + b.seconds, 0) + ledger.trials.reduce((n, t) => n + t.seconds, 0),
    adSeconds: (ledger.supplies + ledger.borrow + ledger.revive) * AD_SECONDS,
    cultivation: save.cultivation,
  };
}
export function simulateFarm(c: BalanceCase, attempts = 20) {
  const save = initialSave(c),
    ledger: Ledger = { supplies: 0, borrow: 0, revive: 0, trials: [] };
  const battles: BattleSample[] = [];
  for (let attempt = 1; attempt <= attempts; attempt++) {
    if (lifespanInfo(save).remaining === 0) break;
    const row = withRandom(seeded(c.seed), () => fight(save, 0, attempt, c, ledger));
    battles.push(row);
    if (!['won', 'lost'].includes(row.state)) break;
  }
  assert.ok(save.completed.every((stage) => stage === 0));
  assert.ok(realmInfo(save.cultivation, false).step < 24, '刷首关不能绕过终关成仙');
  return {
    case: c,
    battles,
    cultivation: save.cultivation,
    step: realmInfo(save.cultivation).step,
  };
}
export function growthShape() {
  return Array.from({ length: 8 }, (_, major) => {
    const step = major * 3;
    return { major, small: [realmCost(step), realmCost(step + 1)], large: realmCost(step + 2) };
  });
}
if (!isMainThread) {
  const { cases, farms, stageCount, autoplayBuild } = workerData as {
    cases: BalanceCase[];
    farms: boolean;
    stageCount?: number;
    autoplayBuild?: AutoplayBuild;
  };
  for (const c of cases) {
    try {
      const result = farms ? simulateFarm(c) : simulateCampaign(c, stageCount, autoplayBuild);
      parentPort!.postMessage(result);
    } catch (error) {
      parentPort!.postMessage({
        case: c,
        key: caseKey(c),
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }
}
