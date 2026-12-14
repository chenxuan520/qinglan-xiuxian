import { BOSS_MECHANICS, bossShotPose } from '../../src/battle/boss-mechanics.ts';
import type { Game } from '../../src/battle/game.ts';
import type { Enemy, Shot, Zone } from '../../src/battle/game-types.ts';
import { sectArtInfo } from '../../src/battle/sect-art-data.ts';
import {
  bindingHazard,
  entanglingHazard,
  hazardCrossing,
  poisonousHazard,
  regionalExposure,
  regionalHazard,
  slowingHazard,
} from '../../src/battle/regional-hazards.ts';
import { MAX_RUN_LEVEL, MAX_WEAPON_LEVEL, xpNeeded } from '../../src/core/data.ts';

export const NUM_SECTORS = 16;
export const SECTOR_CHANNELS = 24;
export const GLOBAL_CHANNELS = 12;
export const IN_CHANNELS = SECTOR_CHANNELS + GLOBAL_CHANNELS; // 36
export const OBS_DIM = NUM_SECTORS * IN_CHANNELS; // 576
export const NUM_ACTIONS = 17; // 0..15 radial directions, 16 = wait {0, 0}

const SECTOR_ANGLE = Math.PI / 8;

export const COS16 = new Float64Array(NUM_SECTORS);
export const SIN16 = new Float64Array(NUM_SECTORS);
for (let s = 0; s < NUM_SECTORS; s++) {
  COS16[s] = Math.cos(s * SECTOR_ANGLE);
  SIN16[s] = Math.sin(s * SECTOR_ANGLE);
}

const ACTION_VECTORS = Array.from({ length: NUM_ACTIONS }, (_, a) =>
  a === 16 ? { x: 0, y: 0 } : { x: COS16[a], y: SIN16[a] },
);

export function actionToVector(action: number): { x: number; y: number } {
  return ACTION_VECTORS[action] ?? ACTION_VECTORS[16];
}

export function sectorOf(dx: number, dy: number): number {
  if (dx === 0 && dy === 0) return 0;
  return (
    ((Math.round(Math.atan2(dy, dx) / SECTOR_ANGLE) % NUM_SECTORS) + NUM_SECTORS) % NUM_SECTORS
  );
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function shotProximityRisk(sep: number, rad: number, margin: number, farSpan: number): number {
  if (sep <= rad) return 0.7 + 0.3 * clamp(1 - sep / Math.max(1, rad), 0, 1);
  const d = sep - rad;
  if (d < margin) return 0.15 + 0.55 * (1 - d / margin);
  if (d < margin + farSpan) return 0.15 * (1 - (d - margin) / farSpan);
  return 0;
}

function projectCos4Max(
  out: Float32Array,
  chOffset: number,
  dx: number,
  dy: number,
  weight: number,
): void {
  const dist = Math.hypot(dx, dy);
  if (dist < 1e-6 || weight === 0) return;
  const ux = dx / dist;
  const uy = dy / dist;
  const absSigned = weight < 0;
  for (let s = 0; s < NUM_SECTORS; s++) {
    const dot = COS16[s] * ux + SIN16[s] * uy;
    if (dot > 0) {
      const d2 = dot * dot;
      const v = d2 * d2 * weight;
      const idx = s * IN_CHANNELS + chOffset;
      if (absSigned) {
        if (Math.abs(v) > Math.abs(out[idx])) out[idx] = v;
      } else if (v > out[idx]) {
        out[idx] = v;
      }
    }
  }
}

function pointSegmentDist(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
): number {
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy;
  if (len2 <= 1e-9) return Math.hypot(px - ax, py - ay);
  const t = clamp(((px - ax) * dx + (py - ay) * dy) / len2, 0, 1);
  return Math.hypot(px - (ax + dx * t), py - (ay + dy * t));
}

function shotPoseAt(b: Shot, dt: number, out: { x: number; y: number }): boolean {
  if (b.life <= dt) return false;
  if (b.bossMotion) {
    const pose = bossShotPose(b, b.age + dt);
    if (!pose.active) return false;
    out.x = pose.x;
    out.y = pose.y;
    return true;
  }
  if (b.bossStage === 4 && b.age < 1.2) {
    const turnTime = Math.min(dt, 1.2 - b.age);
    const turnSpeed = 0.55;
    const angle = turnSpeed * turnTime;
    const sin = Math.sin(angle);
    const cos = Math.cos(angle);
    const vx = b.vx * cos - b.vy * sin;
    const vy = b.vx * sin + b.vy * cos;
    out.x = b.x + (b.vx * sin - b.vy * (1 - cos)) / turnSpeed + vx * (dt - turnTime);
    out.y = b.y + (b.vx * (1 - cos) + b.vy * sin) / turnSpeed + vy * (dt - turnTime);
    return true;
  }
  out.x = b.x + b.vx * dt;
  out.y = b.y + b.vy * dt;
  return true;
}

function zoneDistAt(z: Zone, qx: number, qy: number, t: number): number {
  if (z.kind === 'boss-sweep' && z.spinCenter) {
    const elapsed = Math.max(0, t - Math.max(0, z.delay));
    const angle = z.spinAngle! + z.spinSpeed! * elapsed;
    const ux = Math.cos(angle);
    const uy = Math.sin(angle);
    const ax = z.spinCenter.x + ux * z.spinInner!;
    const ay = z.spinCenter.y + uy * z.spinInner!;
    const bx = z.spinCenter.x + ux * z.spinOuter!;
    const by = z.spinCenter.y + uy * z.spinOuter!;
    return pointSegmentDist(qx, qy, ax, ay, bx, by);
  }
  const activeT = Math.max(0, t - Math.max(0, z.delay));
  const shiftX = (z.vx || 0) * activeT;
  const shiftY = (z.vy || 0) * activeT;
  if (z.endX !== undefined && z.endY !== undefined) {
    return pointSegmentDist(qx, qy, z.x + shiftX, z.y + shiftY, z.endX + shiftX, z.endY + shiftY);
  }
  return Math.hypot(qx - (z.x + shiftX), qy - (z.y + shiftY));
}

const CURVED_SAMPLE_TIMES = [0, 0.08, 0.16, 0.24, 0.34, 0.44, 0.55, 0.68];
const CHARGE_SAMPLE_TIMES = [0.12, 0.24, 0.36];

// Per-module scratch buffers (thread-local in worker_threads; zero hot-loop allocations).
const MAX_ENEMY_SCRATCH = 512;
const nearEx = new Float64Array(MAX_ENEMY_SCRATCH);
const nearEy = new Float64Array(MAX_ENEMY_SCRATCH);
const nearEvx = new Float64Array(MAX_ENEMY_SCRATCH);
const nearEvy = new Float64Array(MAX_ENEMY_SCRATCH);
const nearEclear = new Float64Array(MAX_ENEMY_SCRATCH);
const nearEleth = new Float64Array(MAX_ENEMY_SCRATCH);

const midEnemies: Enemy[] = [];
const charges: Enemy[] = [];

const MAX_LINEAR_SHOTS = 512;
const linShotX = new Float64Array(MAX_LINEAR_SHOTS);
const linShotY = new Float64Array(MAX_LINEAR_SHOTS);
const linShotVx = new Float64Array(MAX_LINEAR_SHOTS);
const linShotVy = new Float64Array(MAX_LINEAR_SHOTS);
const linShotLife = new Float64Array(MAX_LINEAR_SHOTS);
const linShotRad = new Float64Array(MAX_LINEAR_SHOTS);
const linShotLeth = new Float64Array(MAX_LINEAR_SHOTS);

const MAX_CURVED_SHOTS = 192;
const curvShotX = new Float64Array(MAX_CURVED_SHOTS * 8);
const curvShotY = new Float64Array(MAX_CURVED_SHOTS * 8);
const curvShotOk = new Uint8Array(MAX_CURVED_SHOTS * 8);
const curvShotRad = new Float64Array(MAX_CURVED_SHOTS);
const curvShotLeth = new Float64Array(MAX_CURVED_SHOTS);

const MAX_SWEEPS = 16;
const MAX_SWEEP_SAMPLES = 44;
const sweepCountArr = new Int32Array(MAX_SWEEPS);
const sweepTimeBuf = new Float64Array(MAX_SWEEPS * MAX_SWEEP_SAMPLES);
const sweepUxBuf = new Float64Array(MAX_SWEEPS * MAX_SWEEP_SAMPLES);
const sweepUyBuf = new Float64Array(MAX_SWEEPS * MAX_SWEEP_SAMPLES);
const sweepWBuf = new Float64Array(MAX_SWEEPS * MAX_SWEEP_SAMPLES);

const swords: Shot[] = [];
const nearZones: Zone[] = [];
const nearZoneUrg: number[] = [];
const nearZoneD0: number[] = [];
const nearZoneLeth: number[] = [];
const nearZoneReg: number[] = [];
const nearZoneCtrl: number[] = [];
const nearZoneSweepIdx: number[] = [];
const openZones: Zone[] = [];
const summonerIds = new Set<number>();
const shotTmp = { x: 0, y: 0 };
const sectorEnemyCount = new Int32Array(NUM_SECTORS);
const sectorXpSum = new Float64Array(NUM_SECTORS);
const sectorEscapeAcc = new Float64Array(NUM_SECTORS);
const sectorEscapeW = new Float64Array(NUM_SECTORS);

export function encodeObservation(g: Game, prevAction: number, out: Float32Array): Float32Array {
  out.fill(0);
  sectorEnemyCount.fill(0);
  sectorXpSum.fill(0);
  sectorEscapeAcc.fill(0);
  sectorEscapeW.fill(0);

  const stats = g.stats;
  const p = g.player;
  const px = p.x;
  const py = p.y;
  const speed = stats.speed;
  const armor = stats.armor;
  const hpSafe = Math.max(1, p.hp > 0 ? p.hp : p.maxHp);

  let nearEnemyCount = 0;
  midEnemies.length = 0;
  charges.length = 0;
  summonerIds.clear();

  const enemies = g.enemies;
  if (g.stage === 4) {
    for (let i = 0; i < enemies.length; i++) {
      const e = enemies[i];
      if (!e.dead && e.summonedBy !== undefined) summonerIds.add(e.summonedBy);
    }
  }

  let primaryBoss: Enemy | undefined;
  let primaryBossDist = Infinity;
  let nearestEnemy: Enemy | undefined;
  let nearestEnemyDist = Infinity;
  let nearestHeart: Enemy | undefined;
  let nearestHeartDist = 320;
  let nearestSummoner: Enemy | undefined;
  let nearestSummonerDist = 350;

  for (let i = 0; i < enemies.length; i++) {
    const e = enemies[i];
    if (e.dead) continue;
    const dx = e.x - px;
    const dy = e.y - py;
    const dist = Math.hypot(dx, dy);

    if (e.charge > 0 && dist < 1050) {
      charges.push(e);
    }

    if (e.bossSummon?.kind === 'heart') {
      if (e.bossSummon.age < BOSS_MECHANICS.heartGrow && dist < nearestHeartDist) {
        nearestHeartDist = dist;
        nearestHeart = e;
      }
      continue;
    }

    if (e.illusionOf !== undefined) continue;

    if (dist < nearestEnemyDist) {
      nearestEnemyDist = dist;
      nearestEnemy = e;
    }

    if (e.boss) {
      if (g.tribulation) {
        primaryBoss = e;
        primaryBossDist = dist;
      } else if (dist < primaryBossDist) {
        primaryBoss = e;
        primaryBossDist = dist;
      }
    }

    if (g.stage === 4 && summonerIds.has(e.id) && dist < nearestSummonerDist) {
      nearestSummonerDist = dist;
      nearestSummoner = e;
    }

    if (dist < 560) midEnemies.push(e);
    if (dist < 380 && nearEnemyCount < MAX_ENEMY_SCRATCH) {
      const d0 = dist > 1e-6 ? dist : 1;
      nearEx[nearEnemyCount] = dx;
      nearEy[nearEnemyCount] = dy;
      if (e.charge > 0) {
        const dashWin = e.boss ? 0.7 : 0.55;
        if (e.charge <= dashWin) {
          const dashSpd = e.boss ? 820 : 380;
          nearEvx[nearEnemyCount] = e.dx * dashSpd;
          nearEvy[nearEnemyCount] = e.dy * dashSpd;
        } else {
          nearEvx[nearEnemyCount] = 0;
          nearEvy[nearEnemyCount] = 0;
        }
      } else {
        const effMobSpd = e.speed * (e.slow > 0 ? 0.35 : 1);
        nearEvx[nearEnemyCount] = (-dx / d0) * effMobSpd;
        nearEvy[nearEnemyCount] = (-dy / d0) * effMobSpd;
      }
      nearEclear[nearEnemyCount] = e.radius + (e.boss ? 24 : e.elite ? 20 : 14);
      nearEleth[nearEnemyCount] = e.boss
        ? 1.0
        : clamp(Math.sqrt((e.damage * armor) / hpSafe) * 1.4, 0.45, 1.0);
      nearEnemyCount++;
    }

    const s = sectorOf(dx, dy);
    const base = s * IN_CHANNELS;

    if (dist < 150) {
      const v = clamp(1 - dist / 150, 0, 1);
      if (v > out[base + 0]) out[base + 0] = v;
    }
    if (dist < e.radius + 75) {
      sectorEnemyCount[s]++;
    }
    if ((e.boss || e.elite) && dist < 520) {
      const v = clamp(1 - dist / 520, 0, 1);
      if (v > out[base + 2]) out[base + 2] = v;
    }
    if (dist < 360) {
      const c = clamp(e.speed / 450, 0, 1);
      if (c > out[base + 23]) out[base + 23] = c;
    }
  }

  for (let s = 0; s < NUM_SECTORS; s++) {
    out[s * IN_CHANNELS + 1] = Math.tanh(sectorEnemyCount[s] / 2);
  }

  // Hostile shots (split into analytic linear vs precomputed curved poses) & Zhuxian swords
  let linCount = 0;
  let curvCount = 0;
  swords.length = 0;
  const shots = g.shots;
  for (let i = 0; i < shots.length; i++) {
    const b = shots[i];
    if (b.kind !== 'hostile' || b.life <= 0) continue;
    if (b.bossMotion?.kind === 'sword') {
      swords.push(b);
      continue;
    }
    const dx = b.x - px;
    const dy = b.y - py;
    const dist = Math.hypot(dx, dy);
    if (dist >= 520) continue;

    const s = sectorOf(dx, dy);
    const base = s * IN_CHANNELS;
    if (dist < 320) {
      const v = clamp(1 - dist / 320, 0, 1);
      if (v > out[base + 4]) out[base + 4] = v;
    }

    const invD = dist > 1e-6 ? 1 / dist : 0;
    const closing = -(dx * invD * b.vx + dy * invD * b.vy);
    if (closing > 0 && dist < 380) {
      const c = clamp(closing / 450, 0, 1);
      if (c > out[base + 23]) out[base + 23] = c;
    }

    const leth = clamp(Math.sqrt((g.hostileShotDamage(b) * armor) / hpSafe) * 1.4, 0.5, 1.0);
    if (b.bossMotion || (b.bossStage === 4 && b.age < 1.2)) {
      if (curvCount < MAX_CURVED_SHOTS) {
        const cOff = curvCount * 8;
        for (let k = 0; k < 8; k++) {
          if (shotPoseAt(b, CURVED_SAMPLE_TIMES[k], shotTmp)) {
            curvShotX[cOff + k] = shotTmp.x - px;
            curvShotY[cOff + k] = shotTmp.y - py;
            curvShotOk[cOff + k] = 1;
          } else {
            curvShotOk[cOff + k] = 0;
          }
        }
        curvShotRad[curvCount] = b.radius + 13;
        curvShotLeth[curvCount] = leth;
        curvCount++;
      }
    } else if (linCount < MAX_LINEAR_SHOTS) {
      linShotX[linCount] = dx;
      linShotY[linCount] = dy;
      linShotVx[linCount] = b.vx;
      linShotVy[linCount] = b.vy;
      linShotLife[linCount] = b.life;
      linShotRad[linCount] = b.radius + 13;
      linShotLeth[linCount] = leth;
      linCount++;
    }
  }

  // Hostile ground zones
  nearZones.length = 0;
  nearZoneUrg.length = 0;
  nearZoneD0.length = 0;
  nearZoneLeth.length = 0;
  nearZoneReg.length = 0;
  nearZoneCtrl.length = 0;
  nearZoneSweepIdx.length = 0;
  openZones.length = 0;
  let sweepPreCount = 0;
  const zones = g.zones;
  for (let i = 0; i < zones.length; i++) {
    const z = zones[i];
    if (!z.hostile || z.life <= 0) continue;
    const d0 = zoneDistAt(z, px, py, 0);
    const maxRel =
      z.kind === 'boss-sweep'
        ? (z.spinOuter || 300) + speed * 1.6 + 260
        : z.radius + speed * 1.6 + Math.hypot(z.vx || 0, z.vy || 0) * 1.2 + 380;
    const relOriginDist =
      z.kind === 'boss-sweep' && z.spinCenter
        ? Math.hypot(px - z.spinCenter.x, py - z.spinCenter.y)
        : d0;
    if (relOriginDist < maxRel) {
      nearZones.push(z);
      nearZoneUrg.push(
        z.kind === 'boss-sweep' ? 1.0 : z.delay <= 0.35 ? 1.0 : z.delay <= 0.8 ? 0.65 : 0.35,
      );
      nearZoneD0.push(d0);
      const rawZoneLeth = clamp(Math.sqrt((z.damage * armor) / hpSafe) * 1.4, 0.45, 1.0);
      nearZoneLeth.push(bindingHazard(z) ? Math.max(rawZoneLeth, 0.9) : rawZoneLeth);
      nearZoneReg.push(regionalHazard(z) ? 1 : 0);
      nearZoneCtrl.push(
        slowingHazard(z) || bindingHazard(z) || entanglingHazard(z) || poisonousHazard(z) ? 1 : 0,
      );
      openZones.push(z);
      const zDelay = Math.max(0, z.delay);
      if (z.kind === 'boss-sweep' && z.spinCenter && sweepPreCount < MAX_SWEEPS) {
        const sIdx = sweepPreCount++;
        const horizon = Math.min(zDelay + 1.68, zDelay + z.life);
        const delayDiscount = Math.exp(-zDelay * 0.35);
        const step = 0.04;
        const baseOff = sIdx * MAX_SWEEP_SAMPLES;
        let cnt = 0;
        for (let t = zDelay; t < horizon && cnt < MAX_SWEEP_SAMPLES; t += step) {
          const ang = z.spinAngle! + z.spinSpeed! * (t - zDelay);
          const dur = Math.min(step, horizon - t);
          sweepTimeBuf[baseOff + cnt] = t;
          sweepUxBuf[baseOff + cnt] = Math.cos(ang);
          sweepUyBuf[baseOff + cnt] = Math.sin(ang);
          sweepWBuf[baseOff + cnt] = dur * Math.exp(-(t - zDelay) * 0.85) * delayDiscount;
          cnt++;
        }
        sweepCountArr[sIdx] = cnt;
        nearZoneSweepIdx.push(sIdx);
      } else {
        nearZoneSweepIdx.push(-1);
      }
    }
  }

  const gravBoss = g.gravityBoss;
  let gravVx = 0;
  let gravVy = 0;
  if (gravBoss && g.immobilized <= 0) {
    const gdx = gravBoss.x - px;
    const gdy = gravBoss.y - py;
    const gd = Math.hypot(gdx, gdy);
    if (gd > 1e-6) {
      gravVx = (gdx / gd) * 90;
      gravVy = (gdy / gd) * 90;
    }
  }
  const rOpen1 = clamp(speed * 0.9, 135, 220);
  const rOpen2 = clamp(speed * 1.8, 260, 420);

  // Evaluate 16 directional probes + stand-still (wait) danger
  let standStillDanger = 0;
  for (let probe = 0; probe <= NUM_SECTORS; probe++) {
    const isWait = probe === NUM_SECTORS;
    const ux = isWait ? 0 : COS16[probe];
    const uy = isWait ? 0 : SIN16[probe];
    const pvx = ux * speed + gravVx;
    const pvy = uy * speed + gravVy;
    const effSpeed = Math.hypot(pvx, pvy);
    const invEffSpeed = effSpeed > 1e-6 ? 1 / effSpeed : 0;
    const effUx = pvx * invEffSpeed;
    const effUy = pvy * invEffSpeed;

    // Continuous-time enemy collision clearance over [0, 0.40s] + t=0.20s separation (ch 3).
    // Piecewise monotonic inside `clear` + radial closing cosine when d0 < clear + 40
    // so large bosses never flat-saturate all 16 sectors at 1.00.
    let enemyThreatMax = 0;
    let enemyThreatSq = 0;
    for (let i = 0; i < nearEnemyCount; i++) {
      const rx = nearEx[i];
      const ry = nearEy[i];
      const rvx = nearEvx[i] - pvx;
      const rvy = nearEvy[i] - pvy;
      const v2 = rvx * rvx + rvy * rvy;
      const tStar = v2 > 1e-6 ? clamp(-(rx * rvx + ry * rvy) / v2, 0, 0.4) : 0;
      const minSep = Math.hypot(rx + rvx * tStar, ry + rvy * tStar);
      const sepMid = Math.hypot(rx + rvx * 0.2, ry + rvy * 0.2);
      const clear = nearEclear[i];
      const invClear = 1 / Math.max(1, clear);

      const riskMin =
        minSep >= clear + 85
          ? 0
          : minSep >= clear
            ? 0.7 * (1 - (minSep - clear) / 85)
            : 0.7 + 0.3 * clamp(1 - minSep * invClear, 0, 1);
      const riskMid =
        sepMid >= clear + 95
          ? 0
          : sepMid >= clear
            ? 0.7 * (1 - (sepMid - clear) / 95)
            : 0.7 + 0.3 * clamp(1 - sepMid * invClear, 0, 1);

      let raw = 0.6 * riskMin + 0.4 * riskMid;
      const d0 = Math.hypot(rx, ry);
      if (d0 < clear + 40) {
        const closeW = 0.25 * clamp(1 - (d0 - clear) / 40, 0, 1);
        const dot =
          effSpeed > 1e-6 && d0 > 1e-6
            ? clamp(((rx * pvx + ry * pvy) * invEffSpeed) / d0, -1, 1)
            : 0;
        raw = raw * (1 - closeW) + closeW * (0.5 + 0.5 * dot);
      }
      const v = nearEleth[i] * raw;
      if (v > 0) {
        enemyThreatSq += v * v;
        if (v > enemyThreatMax) enemyThreatMax = v;
      }
    }
    const enemyThreat =
      enemyThreatMax > 0
        ? clamp(
            enemyThreatMax +
              0.15 * Math.tanh(Math.max(0, enemyThreatSq - enemyThreatMax * enemyThreatMax)),
            0,
            1,
          )
        : 0;

    // Continuous-time linear hostile shots + dense curved boss shots over [0, 0.25s] (ch 5) & [0, 0.60s] (ch 6)
    const hitMargin = speed * 0.12 + 8;
    let shotNearMax = 0;
    let shotNearSq = 0;
    let shotMedMax = 0;
    let shotMedSq = 0;
    for (let i = 0; i < linCount; i++) {
      const rx = linShotX[i];
      const ry = linShotY[i];
      const rvx = linShotVx[i] - pvx;
      const rvy = linShotVy[i] - pvy;
      const v2 = rvx * rvx + rvy * rvy;
      const life = linShotLife[i];
      const rad = linShotRad[i];
      const leth = linShotLeth[i];
      const dotRv = -(rx * rvx + ry * rvy);

      const maxT1 = life < 0.25 ? life : 0.25;
      const t1 = v2 > 1e-6 ? clamp(dotRv / v2, 0, maxT1) : 0;
      const min1 = Math.hypot(rx + rvx * t1, ry + rvy * t1);
      const mid1 = Math.hypot(rx + rvx * (maxT1 * 0.5), ry + rvy * (maxT1 * 0.5));
      const rNear =
        leth *
        (0.75 * shotProximityRisk(min1, rad, hitMargin, 35) +
          0.25 * shotProximityRisk(mid1, rad, hitMargin, 45));
      if (rNear > 0) {
        shotNearSq += rNear * rNear;
        if (rNear > shotNearMax) shotNearMax = rNear;
      }

      const maxT2 = life < 0.6 ? life : 0.6;
      const t2 = v2 > 1e-6 ? clamp(dotRv / v2, 0, maxT2) : 0;
      const min2 = Math.hypot(rx + rvx * t2, ry + rvy * t2);
      const mid2 = Math.hypot(rx + rvx * (maxT2 * 0.5), ry + rvy * (maxT2 * 0.5));
      const rMed =
        leth *
        (0.75 * shotProximityRisk(min2, rad, hitMargin + 6, 48) +
          0.25 * shotProximityRisk(mid2, rad, hitMargin + 6, 56));
      if (rMed > 0) {
        shotMedSq += rMed * rMed;
        if (rMed > shotMedMax) shotMedMax = rMed;
      }
    }

    for (let i = 0; i < curvCount; i++) {
      const cOff = i * 8;
      const rad = curvShotRad[i];
      const leth = curvShotLeth[i];
      let cNear = 0;
      let cMed = 0;
      for (let k = 0; k < 7; k++) {
        const ok0 = curvShotOk[cOff + k];
        const ok1 = curvShotOk[cOff + k + 1];
        if (!ok0 && !ok1) continue;
        const t0 = CURVED_SAMPLE_TIMES[k];
        const t1 = CURVED_SAMPLE_TIMES[k + 1];
        let sep: number;
        if (ok0 && ok1) {
          sep = pointSegmentDist(
            0,
            0,
            curvShotX[cOff + k] - pvx * t0,
            curvShotY[cOff + k] - pvy * t0,
            curvShotX[cOff + k + 1] - pvx * t1,
            curvShotY[cOff + k + 1] - pvy * t1,
          );
        } else if (ok1) {
          sep = Math.hypot(curvShotX[cOff + k + 1] - pvx * t1, curvShotY[cOff + k + 1] - pvy * t1);
        } else {
          if (k > 0) continue;
          sep = Math.hypot(curvShotX[cOff + k] - pvx * t0, curvShotY[cOff + k] - pvy * t0);
        }
        if (k < 3) {
          const v = leth * shotProximityRisk(sep, rad, hitMargin, 35);
          if (v > cNear) cNear = v;
        }
        const vMed = leth * shotProximityRisk(sep, rad, hitMargin + 6, 48);
        if (vMed > cMed) cMed = vMed;
      }
      if (cNear > 0) {
        shotNearSq += cNear * cNear;
        if (cNear > shotNearMax) shotNearMax = cNear;
      }
      if (cMed > 0) {
        shotMedSq += cMed * cMed;
        if (cMed > shotMedMax) shotMedMax = cMed;
      }
    }

    const shotRiskNear =
      shotNearMax > 0
        ? clamp(
            shotNearMax + 0.15 * Math.tanh(Math.max(0, shotNearSq - shotNearMax * shotNearMax)),
            0,
            1,
          )
        : 0;
    const shotRiskMed =
      shotMedMax > 0
        ? clamp(
            shotMedMax + 0.15 * Math.tanh(Math.max(0, shotMedSq - shotMedMax * shotMedMax)),
            0,
            1,
          )
        : 0;

    // Analytic closest-approach Zhuxian sword risk over active flight [t0, t1] (ch 7)
    let swordRisk = 0;
    for (let i = 0; i < swords.length; i++) {
      const b = swords[i];
      const m = b.bossMotion;
      if (m?.kind !== 'sword') continue;
      const t0 = Math.max(0, m.launchAt - b.age);
      const t1 = Math.min(b.life, t0 + BOSS_MECHANICS.swordFlight);
      if (t1 <= t0) continue;
      const alreadyFlown = Math.max(0, b.age - m.launchAt) * BOSS_MECHANICS.swordSpeed;
      const sx0 = b.origin.x + m.direction.x * alreadyFlown;
      const sy0 = b.origin.y + m.direction.y * alreadyFlown;
      const hitRad = b.radius + 14;
      if (
        b.age >= m.launchAt &&
        (px - sx0) * m.direction.x + (py - sy0) * m.direction.y < -hitRad
      ) {
        continue;
      }
      const rx = sx0 - (px + pvx * t0);
      const ry = sy0 - (py + pvy * t0);
      const rvx = m.direction.x * BOSS_MECHANICS.swordSpeed - pvx;
      const rvy = m.direction.y * BOSS_MECHANICS.swordSpeed - pvy;
      const v2 = rvx * rvx + rvy * rvy;
      const dur = t1 - t0;
      const uStar = v2 > 1e-6 ? clamp(-(rx * rvx + ry * rvy) / v2, 0, dur) : 0;
      const minSep = Math.hypot(rx + rvx * uStar, ry + rvy * uStar);
      const v =
        minSep < hitRad
          ? 0.55 + 0.45 * clamp(1 - minSep / hitRad, 0, 1)
          : minSep < hitRad + 100
            ? 0.55 * (1 - (minSep - hitRad) / 100)
            : 0;
      if (v > swordRisk) swordRisk = v;
    }

    // Enemy / Boss / Wolf charge-line over 3 timestamps (ch 8)
    let chargeRisk = 0;
    for (let i = 0; i < charges.length; i++) {
      const e = charges[i];
      const pathLen = Math.min(e.boss ? 0.7 : 0.55, e.charge) * (e.boss ? 820 : 380);
      const maxReach = e.radius + 14 + speed * 0.24;
      const ax = e.x;
      const ay = e.y;
      const bx = ax + e.dx * pathLen;
      const by = ay + e.dy * pathLen;
      let sumV = 0;
      for (let ti = 0; ti < CHARGE_SAMPLE_TIMES.length; ti++) {
        const t = CHARGE_SAMPLE_TIMES[ti];
        const dSeg = pointSegmentDist(px + pvx * t, py + pvy * t, ax, ay, bx, by);
        if (dSeg < maxReach) sumV += 1 - dSeg / maxReach;
      }
      const v = clamp(sumV / CHARGE_SAMPLE_TIMES.length, 0, 1);
      if (v > chargeRisk) chargeRisk = v;
    }

    // Continuous-time zone exposure (ch 9), t=0.25s boundary buffer (ch 10), inside escape gradient (ch 11), control exposure (ch 12)
    let weightedZoneExp = 0;
    let maxZoneHitLeth = 0;
    let ctrlZoneExp = 0;
    let zoneBuf25 = 0;
    const qx25 = px + pvx * 0.25;
    const qy25 = py + pvy * 0.25;
    const escDenom = Math.max(25, speed * 0.25);

    for (let i = 0; i < nearZones.length; i++) {
      const z = nearZones[i];
      const urg = nearZoneUrg[i];
      const leth = nearZoneLeth[i];

      let exp = 0;
      const sweepIdx = nearZoneSweepIdx[i];
      if (sweepIdx >= 0 && z.spinCenter) {
        const sOff = sweepIdx * MAX_SWEEP_SAMPLES;
        const cnt = sweepCountArr[sweepIdx];
        const cx = z.spinCenter.x;
        const cy = z.spinCenter.y;
        const inner = z.spinInner!;
        const outer = z.spinOuter!;
        const padRad = z.radius + 8 + effSpeed * 0.04;
        for (let k = 0; k < cnt; k++) {
          const st = sweepTimeBuf[sOff + k];
          const sx = px + pvx * st - cx;
          const sy = py + pvy * st - cy;
          if (Math.hypot(sx, sy) < inner) continue;
          const sux = sweepUxBuf[sOff + k];
          const suy = sweepUyBuf[sOff + k];
          const along = clamp(sx * sux + sy * suy, inner, outer);
          if (Math.hypot(sx - sux * along, sy - suy * along) < padRad) {
            exp += sweepWBuf[sOff + k];
          }
        }
      } else if (nearZoneReg[i]) {
        exp = regionalExposure(z, p, effUx, effUy, effSpeed);
      } else {
        const crossing = hazardCrossing(z, p, pvx, pvy, 10);
        if (crossing) {
          const [enter, exit] = crossing;
          const delay = Math.max(0, z.delay);
          const tick = Math.max(0, z.tick);
          const nextTick = tick + Math.max(0, Math.ceil((enter - 0.12 - delay - tick) / 0.5)) * 0.5;
          const control = slowingHazard(z) || bindingHazard(z) || entanglingHazard(z);
          if (control || (nextTick <= z.life && delay + nextTick <= exit + 0.12)) {
            exp = Math.max(
              0,
              Math.min(exit, delay + z.life, 1.4) - Math.max(enter, Math.max(0, delay - 0.12)),
            );
          }
        }
      }
      if (!Number.isFinite(exp) || exp < 0) exp = 0;
      if (exp > 0 && leth > maxZoneHitLeth) maxZoneHitLeth = leth;
      weightedZoneExp += exp * leth;
      if (nearZoneCtrl[i]) ctrlZoneExp += exp;

      const d25 = zoneDistAt(z, qx25, qy25, 0.25);
      const r25 = urg * clamp(1 - (d25 - z.radius - 12) / 70, 0, 1);
      if (r25 > zoneBuf25) zoneBuf25 = r25;

      if (!isWait) {
        const d0 = nearZoneD0[i];
        if (z.kind === 'boss-sweep' && z.spinCenter) {
          const rx = px - z.spinCenter.x;
          const ry = py - z.spinCenter.y;
          const relC = Math.hypot(rx, ry);
          const inner = z.spinInner ?? 75;
          const outer = z.spinOuter ?? 440;
          if (relC < outer + z.radius + 45) {
            const invR = relC > 1e-6 ? 1 / relC : 0;
            const nx = relC > 1e-6 ? rx * invR : 1;
            const ny = relC > 1e-6 ? ry * invR : 0;
            const spinDir = z.spinSpeed && z.spinSpeed < 0 ? -1 : 1;
            const tx = -ny * spinDir;
            const ty = nx * spinDir;
            const twoPi = Math.PI * 2;
            const theta = Math.atan2(ry, rx);
            const ahead = ((((theta - z.spinAngle!) * spinDir) % twoPi) + twoPi) % twoPi;
            const behindDist = ahead < Math.PI ? ahead : ahead - Math.PI;
            const leadDist = Math.PI - behindDist;
            let ex = 0;
            let ey = 0;
            const outerExitThreshold = Math.max(inner + 340, outer - speed * 1.15);
            if (relC > outerExitThreshold || (outer - relC < relC - inner && relC > inner + 320)) {
              ex = nx * 0.85 + tx * 0.52;
              ey = ny * 0.85 + ty * 0.52;
            } else if (relC < 118) {
              const rad = clamp((108 - relC) / 35, -1, 1);
              const tanW = z.delay > 0 ? (leadDist > 0.35 ? 0.85 : 0.2) : 1.0;
              ex = nx * rad + tx * tanW;
              ey = ny * rad + ty * tanW;
            } else {
              const rOrbit = clamp(speed * 0.96, 152, 175);
              const rad = clamp((rOrbit - relC) / 70, -0.85, 0.85);
              const tanW =
                z.delay > 0 ? (leadDist > 0.35 ? 1.0 : 0.15) : leadDist < 0.25 ? 0.5 : 1.0;
              ex = nx * rad + tx * tanW;
              ey = ny * rad + ty * tanW;
            }
            const eLen = Math.hypot(ex, ey);
            if (eLen > 1e-6) {
              const align = (COS16[probe] * ex + SIN16[probe] * ey) / eLen;
              const w = urg * 2.0;
              sectorEscapeAcc[probe] += w * align;
              sectorEscapeW[probe] += w;
            }
          }
        } else if (d0 < z.radius + 55) {
          sectorEscapeAcc[probe] += urg * clamp((d25 - d0) / escDenom, -1, 1);
          sectorEscapeW[probe] += urg;
        }
      }
    }

    // Sharp-but-smooth onset so a 1-frame lethal touch (e.g. 0.04s boss-sweep/rift = 40% HP)
    // jumps to ~0.24-0.38 instead of 0.07, while remaining strictly monotonic inside wide zones.
    const zoneRiskExp =
      weightedZoneExp > 0
        ? clamp(
            0.35 * maxZoneHitLeth * Math.tanh(weightedZoneExp * 16) +
              0.65 * Math.tanh(weightedZoneExp * 1.5),
            0,
            1,
          )
        : 0;
    const ctrlRiskExp = Math.tanh(ctrlZoneExp * 2.0);

    if (isWait) {
      standStillDanger = clamp(
        Math.max(
          enemyThreat,
          shotRiskNear,
          shotRiskMed,
          swordRisk,
          chargeRisk,
          zoneRiskExp,
          zoneBuf25,
        ),
        0,
        1,
      );
      continue;
    }

    const base = probe * IN_CHANNELS;
    out[base + 3] = enemyThreat;
    out[base + 5] = shotRiskNear;
    out[base + 6] = shotRiskMed;
    out[base + 7] = swordRisk;
    out[base + 8] = chargeRisk;
    out[base + 9] = zoneRiskExp;
    out[base + 10] = zoneBuf25;
    out[base + 11] =
      sectorEscapeW[probe] > 0 ? clamp(sectorEscapeAcc[probe] / sectorEscapeW[probe], -1, 1) : 0;
    out[base + 12] = ctrlRiskExp;

    // Speed-scaled medium & long range corridor openness (ch 13 & ch 14)
    const tOpen1 = rOpen1 / Math.max(1, speed);
    const tOpen2 = rOpen2 / Math.max(1, speed);
    const ox1 = px + pvx * tOpen1;
    const oy1 = py + pvy * tOpen1;
    const ox2 = px + pvx * tOpen2;
    const oy2 = py + pvy * tOpen2;
    let open1 = 1.0;
    let open2 = 1.0;
    if (g.tribulation > 0) {
      const bound = g.tribulationRadius - 18;
      const r1 = Math.hypot(ox1, oy1);
      const r2 = Math.hypot(ox2, oy2);
      if (r1 > bound - 70) open1 -= clamp((r1 - (bound - 70)) / 70, 0, 1) * 0.85;
      if (r2 > bound - 70) open2 -= clamp((r2 - (bound - 70)) / 70, 0, 1) * 0.85;
    }
    for (let i = 0; i < midEnemies.length; i++) {
      const e = midEnemies[i];
      if ((e.x - ox1) ** 2 + (e.y - oy1) ** 2 < 75 * 75) open1 -= 0.25;
      if ((e.boss || e.elite) && (e.x - ox2) ** 2 + (e.y - oy2) ** 2 < 120 * 120) open2 -= 0.25;
    }
    for (let i = 0; i < openZones.length; i++) {
      const z = openZones[i];
      const pad = z.radius + 25;
      if (zoneDistAt(z, ox1, oy1, 0.3) < pad) open1 -= 0.6;
      if (zoneDistAt(z, ox2, oy2, 0.6) < pad) open2 -= 0.5;
    }
    out[base + 13] = clamp(open1, 0, 1);
    out[base + 14] = clamp(open2, 0, 1);
  }

  // Pickups with smooth sub-sector cosine-power-4 directional alignment (ch 15, 16, 17)
  if (g.entangled <= 0) {
    const pickups = g.pickups;
    const canGainXp = g.level < MAX_RUN_LEVEL;
    const xpThresh = canGainXp ? xpNeeded(g.level) : Infinity;
    const xpMul = stats.xp;
    const lowHpNeed = !g.isFinalTrial && g.corroded <= 0 && p.hp < p.maxHp * 0.85;
    const needChest = !g.isFinalTrial || g.weapons.some((w) => w.level < MAX_WEAPON_LEVEL);
    let incomingXp = 0;
    if (canGainXp) {
      for (let i = 0; i < pickups.length; i++) {
        const item = pickups[i];
        if (item.pull && item.kind === 'xp') incomingXp += item.value * xpMul;
      }
    }
    let nearestXpDx = 0;
    let nearestXpDy = 0;
    let nearestXpDist = Infinity;

    for (let i = 0; i < pickups.length; i++) {
      const item = pickups[i];
      if (item.pull) continue;
      const dx = item.x - px;
      const dy = item.y - py;
      const dist = Math.hypot(dx, dy);

      if (item.kind === 'xp') {
        if (!canGainXp) continue;
        if (dist < nearestXpDist) {
          nearestXpDist = dist;
          nearestXpDx = dx;
          nearestXpDy = dy;
        }
        if (dist < 650) {
          const s = sectorOf(dx, dy);
          sectorXpSum[s] += item.value / (80 + dist);
        }
        if (dist < 420 && g.xp + incomingXp + item.value * xpMul >= xpThresh) {
          projectCos4Max(out, 17, dx, dy, Math.exp(-dist / 320));
        }
      } else if (
        ((item.kind === 'chest' && needChest) ||
          (item.kind === 'magnet' && canGainXp) ||
          (item.kind === 'iron' && !g.isFinalTrial) ||
          (item.kind === 'heal' && lowHpNeed)) &&
        dist < 850
      ) {
        projectCos4Max(out, 17, dx, dy, 0.35 + 0.65 * Math.exp(-dist / 400));
      }
    }

    if (nearestXpDist < Infinity) {
      projectCos4Max(
        out,
        15,
        nearestXpDx,
        nearestXpDy,
        0.45 + 0.55 * Math.exp(-nearestXpDist / 400),
      );
    }
    for (let s = 0; s < NUM_SECTORS; s++) {
      out[s * IN_CHANNELS + 16] = Math.tanh(sectorXpSum[s] * 0.25);
    }
  }

  // Special objective targets with smooth sub-sector projection (ch 18)
  if (nearestHeart) {
    projectCos4Max(
      out,
      18,
      nearestHeart.x - px,
      nearestHeart.y - py,
      Math.exp(-nearestHeartDist / 320),
    );
  }
  if (nearestSummoner) {
    projectCos4Max(
      out,
      18,
      nearestSummoner.x - px,
      nearestSummoner.y - py,
      Math.exp(-nearestSummonerDist / 320),
    );
  }
  const cache = g.cacheChallenge;
  if (cache && (cache.phase === 'offered' || cache.phase === 'active')) {
    const d = Math.hypot(cache.x - px, cache.y - py);
    if (d < 500) {
      projectCos4Max(out, 18, cache.x - px, cache.y - py, Math.exp(-d / 320));
    }
  }
  if (g.sectArt && g.sectArt.activeLeft > 0) {
    const def = sectArtInfo(g.sectArt.id);
    if (def?.placement === 'ground') {
      const d = Math.hypot(g.sectArt.x - px, g.sectArt.y - py);
      if (d < 600) {
        projectCos4Max(out, 18, g.sectArt.x - px, g.sectArt.y - py, 0.5 * Math.exp(-d / 320));
      }
    }
  }

  // Primary combat target direction (ch 19) & signed range from engagement band (ch 20):
  // uses primaryBoss when active; falls back to nearest alive enemy before boss spawn so
  // empty-XP openings (e.g., Stage 1 t=0..20s) never lose sight of monsters beyond 450px.
  const combatTarget = primaryBoss ?? nearestEnemy;
  if (combatTarget) {
    const bx = combatTarget.x - px;
    const by = combatTarget.y - py;
    const bDist = primaryBoss ? primaryBossDist : nearestEnemyDist;
    const idealDist = primaryBoss ? 210 : 175;
    const dirWeight = 0.45 + 0.55 * Math.exp(-bDist / 450);
    projectCos4Max(out, 19, bx, by, dirWeight);
    projectCos4Max(out, 20, bx, by, clamp((bDist - idealDist) / idealDist, -1, 1));
  }

  // Gravity pull projection (ch 21)
  if (gravBoss) {
    const gx = gravBoss.x - px;
    const gy = gravBoss.y - py;
    const gd = Math.hypot(gx, gy);
    if (gd > 1e-6) {
      const pullX = gx / gd;
      const pullY = gy / gd;
      for (let s = 0; s < NUM_SECTORS; s++) {
        out[s * IN_CHANNELS + 21] = COS16[s] * pullX + SIN16[s] * pullY;
      }
    }
  }

  // Previous action one-hot (ch 22)
  if (prevAction >= 0 && prevAction < NUM_SECTORS) {
    out[prevAction * IN_CHANNELS + 22] = 1;
  }

  // 12 Global channels (ch 24..35), broadcast across all 16 sectors
  const g0 = clamp(p.hp / Math.max(1, p.maxHp), 0, 1);
  const g1 = p.invincible > 0 || g.buddhaShieldReady ? 1 : 0;
  const g2 = clamp(speed / 320, 0, 1.5) / 1.5;
  const g3 = g.slowed > 0 ? 1 : 0;
  const g4 = g.entangled > 0 ? 1 : 0;
  const g5 = g.corroded > 0 ? 1 : 0;
  const g6 = gravBoss ? 1 : 0;
  const g7 = g.tribulation > 0 ? 1 : 0;
  const g8 = g.tribulation > 0 && g.tribulationVulnerable ? 1 : 0;
  const g9 = g.endless ? 1 : g.isFinalTrial ? 0.5 : 0;
  const g10 = standStillDanger;
  const g11 =
    g.tribulation > 0
      ? clamp((g.tribulationNextAt - g.time) / 2.5, 0, 1)
      : g.level >= MAX_RUN_LEVEL
        ? 1
        : clamp(g.xp / Math.max(1, xpNeeded(g.level)), 0, 1);

  for (let s = 0; s < NUM_SECTORS; s++) {
    const base = s * IN_CHANNELS + SECTOR_CHANNELS;
    out[base + 0] = g0;
    out[base + 1] = g1;
    out[base + 2] = g2;
    out[base + 3] = g3;
    out[base + 4] = g4;
    out[base + 5] = g5;
    out[base + 6] = g6;
    out[base + 7] = g7;
    out[base + 8] = g8;
    out[base + 9] = g9;
    out[base + 10] = g10;
    out[base + 11] = g11;
  }

  for (let i = 0; i < OBS_DIM; i++) {
    if (!Number.isFinite(out[i])) out[i] = 0;
  }
  return out;
}
