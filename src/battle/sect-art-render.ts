import type { Game } from './game.ts';
import { sectArtInfo, SECT_ART_PERFECT_MASTERY } from './sect-art-data.ts';
import type { SectArtState } from './sect-art-runtime.ts';

const TAU = Math.PI * 2;

function hexAlpha(hex: string, alpha: number): string {
  const value = hex.replace('#', '');
  const r = parseInt(value.slice(0, 2), 16);
  const g = parseInt(value.slice(2, 4), 16);
  const b = parseInt(value.slice(4, 6), 16);
  return `rgba(${r},${g},${b},${alpha})`;
}

function ring(
  c: CanvasRenderingContext2D,
  x: number,
  y: number,
  radius: number,
  color: string,
  width = 1.2,
  alpha = 0.7,
) {
  c.strokeStyle = hexAlpha(color, alpha);
  c.lineWidth = width;
  c.beginPath();
  c.arc(x, y, radius, 0, TAU);
  c.stroke();
}

function expand(art: SectArtState): number {
  return Math.min(1, Math.max(0, (art.duration - art.activeLeft) / 0.35));
}

function bagua(
  c: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
  color: string,
  rot: number,
  alpha = 0.6,
) {
  c.strokeStyle = hexAlpha(color, alpha);
  c.lineWidth = 1.1;
  for (let i = 0; i < 8; i++) {
    const a = rot + (i / 8) * TAU;
    const cx = x + Math.cos(a) * r,
      cy = y + Math.sin(a) * r;
    c.save();
    c.translate(cx, cy);
    c.rotate(a);
    const solid = i % 3 === 0 ? 3 : 2;
    for (let k = 0; k < solid; k++) {
      const off = (k - (solid - 1) / 2) * 4;
      c.beginPath();
      c.moveTo(-6, off);
      c.lineTo(6, off);
      c.stroke();
    }
    c.restore();
  }
  ring(c, x, y, r * 1.12, color, 1, alpha * 0.7);
}

function lotus(
  c: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
  color: string,
  count: number,
  alpha = 0.55,
) {
  c.strokeStyle = hexAlpha(color, alpha);
  c.lineWidth = 1;
  for (let i = 0; i < count; i++) {
    const a = (i / count) * TAU;
    c.beginPath();
    c.ellipse(
      x + Math.cos(a) * r * 0.62,
      y + Math.sin(a) * r * 0.62,
      r * 0.24,
      r * 0.09,
      a,
      0,
      TAU,
    );
    c.stroke();
  }
}

function flameRing(
  c: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
  color: string,
  count: number,
  time: number,
  motion: boolean,
  alpha = 0.5,
) {
  c.strokeStyle = hexAlpha(color, alpha);
  c.lineWidth = 1.1;
  for (let i = 0; i < count; i++) {
    const a = (i / count) * TAU + (motion ? Math.sin(time * 5 + i) * 0.04 : 0);
    const x1 = x + Math.cos(a) * r * 0.5,
      y1 = y + Math.sin(a) * r * 0.5;
    const x2 = x + Math.cos(a + 0.08) * r,
      y2 = y + Math.sin(a + 0.08) * r;
    const mx = x + Math.cos(a - 0.05) * r * 0.78,
      my = y + Math.sin(a - 0.05) * r * 0.78;
    c.beginPath();
    c.moveTo(x1, y1);
    c.quadraticCurveTo(mx, my, x2, y2);
    c.stroke();
  }
}

function crackField(
  c: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
  color: string,
  count: number,
  alpha = 0.55,
) {
  c.strokeStyle = hexAlpha(color, alpha);
  c.lineWidth = 1;
  for (let i = 0; i < count; i++) {
    const a = (i / count) * TAU;
    const mid = { x: x + Math.cos(a + 0.12) * r * 0.58, y: y + Math.sin(a + 0.12) * r * 0.58 };
    c.beginPath();
    c.moveTo(x + Math.cos(a) * r * 0.2, y + Math.sin(a) * r * 0.2);
    c.lineTo(mid.x, mid.y);
    c.lineTo(x + Math.cos(a - 0.08) * r, y + Math.sin(a - 0.08) * r);
    c.stroke();
  }
}

function rune(c: CanvasRenderingContext2D, x: number, y: number, size: number, color: string) {
  c.strokeStyle = hexAlpha(color, 0.85);
  c.lineWidth = 1;
  c.beginPath();
  c.moveTo(x - size, y + size);
  c.lineTo(x, y - size);
  c.lineTo(x + size, y + size);
  c.moveTo(x - size * 0.6, y);
  c.lineTo(x + size * 0.6, y);
  c.moveTo(x, y + size * 0.2);
  c.lineTo(x, y + size);
  c.stroke();
}

function dipper(c: CanvasRenderingContext2D, art: SectArtState, time: number, motion: boolean) {
  const points = [
    [0, 0],
    [0.34, -0.1],
    [0.6, -0.28],
    [0.86, -0.22],
    [1.0, 0.08],
    [0.66, 0.2],
    [0.42, 0.38],
  ] as const;
  const turn = motion ? time * 0.15 : 0;
  const cos = Math.cos(turn),
    sin = Math.sin(turn);
  const r = art.radius * (art.mastery >= SECT_ART_PERFECT_MASTERY ? 0.84 : 0.78);
  const at = (i: number) => {
    const [px, py] = points[i];
    const x = (px - 0.5) * 2 * r,
      y = (py - 0.1) * 2 * r;
    return { x: art.x + x * cos - y * sin, y: art.y + x * sin + y * cos };
  };
  c.strokeStyle = hexAlpha('#d8cff5', 0.6);
  c.lineWidth = 1;
  c.beginPath();
  for (let i = 0; i < points.length; i++) {
    const p = at(i);
    if (i === 0) c.moveTo(p.x, p.y);
    else c.lineTo(p.x, p.y);
  }
  c.stroke();
  for (let i = 0; i < points.length; i++) {
    const p = at(i);
    const size = art.mastery >= SECT_ART_PERFECT_MASTERY ? 3.4 : 2.6;
    c.fillStyle = hexAlpha('#efe8ff', 0.85);
    c.fillRect(p.x - size, p.y - size, size * 2, size * 2);
    c.strokeStyle = hexAlpha('#bdb1e7', 0.4);
    c.beginPath();
    c.moveTo(p.x, p.y - 8);
    c.lineTo(p.x, p.y - 26);
    c.stroke();
  }
  if (art.mastery >= SECT_ART_PERFECT_MASTERY)
    ring(c, art.x, art.y, art.radius * 1.02, '#d8cff5', 1.2, 0.4);
}

function drawMotif(c: CanvasRenderingContext2D, art: SectArtState, time: number, motion: boolean) {
  const def = sectArtInfo(art.id)!;
  const color = def.color;
  const p = expand(art);
  if (def.placement === 'ground') {
    c.fillStyle = hexAlpha(color, 0.07 * p);
    c.beginPath();
    c.arc(art.x, art.y, art.radius * p, 0, TAU);
    c.fill();
    ring(c, art.x, art.y, art.radius * p, color, 1.6, 0.8);
    ring(c, art.x, art.y, art.radius * p * 0.62, color, 1, 0.35);
  } else if (def.placement === 'aura') {
    ring(c, art.x, art.y, art.radius * (0.7 + p * 0.3), color, 1.5, 0.65);
    ring(c, art.x, art.y, art.radius * p, color, 1, 0.3);
  }
  if (art.mastery >= SECT_ART_PERFECT_MASTERY && def.placement !== 'target') {
    ring(c, art.x, art.y, art.radius * 1.06, color, 1.2, 0.4);
  }
  switch (art.id) {
    case 'power': {
      const count = art.mastery >= SECT_ART_PERFECT_MASTERY ? 8 : 6;
      const spin = motion ? time * 0.35 : 0;
      // 外飞插定：剑桩从阵外飞入，落定后拉出金丝网。
      const settle = p;
      const postR = art.radius * (1.45 - 0.45 * settle);
      const posts: { x: number; y: number }[] = [];
      for (let i = 0; i < count; i++) {
        const a = spin + (i / count) * TAU;
        posts.push({ x: art.x + Math.cos(a) * postR, y: art.y + Math.sin(a) * postR });
      }
      c.strokeStyle = hexAlpha(color, 0.25 + p * 0.1);
      c.lineWidth = 0.9;
      for (const post of posts) {
        c.beginPath();
        c.moveTo(art.x, art.y);
        c.lineTo(post.x, post.y);
        c.stroke();
      }
      for (let i = 0; i < posts.length; i++) {
        const a = posts[i],
          b = posts[(i + 1) % posts.length];
        c.beginPath();
        c.moveTo(a.x, a.y);
        c.lineTo(b.x, b.y);
        c.stroke();
        if (art.mastery >= SECT_ART_PERFECT_MASTERY) {
          const star = posts[(i + 2) % posts.length];
          c.beginPath();
          c.moveTo(a.x, a.y);
          c.lineTo(star.x, star.y);
          c.stroke();
        }
      }
      for (let i = 0; i < count; i++) {
        const a = spin + (i / count) * TAU;
        const x = art.x + Math.cos(a) * postR,
          y = art.y + Math.sin(a) * postR;
        const dx = Math.cos(a),
          dy = Math.sin(a);
        c.fillStyle = hexAlpha(color, 0.95);
        c.beginPath();
        c.moveTo(x + dx * 13, y + dy * 13);
        c.lineTo(x - dy * 3.4, y + dx * 3.4);
        c.lineTo(x - dx * 5, y - dy * 5);
        c.lineTo(x + dy * 3.4, y - dx * 3.4);
        c.closePath();
        c.fill();
        c.strokeStyle = hexAlpha('#f2e3a6', 0.7);
        c.lineWidth = 1;
        c.beginPath();
        c.moveTo(x - dy * 6.2, y + dx * 6.2);
        c.lineTo(x + dy * 6.2, y - dx * 6.2);
        c.stroke();
      }
      if (art.mastery >= SECT_ART_PERFECT_MASTERY)
        ring(c, art.x, art.y, art.radius * 0.82, '#f2e3a6', 1, 0.45);
      break;
    }
    case 'haste':
      dipper(c, art, time, motion);
      break;
    case 'area':
      bagua(c, art.x, art.y, art.radius * p * 0.92, color, motion ? time * 0.4 : 0, 0.65);
      if (art.mastery >= SECT_ART_PERFECT_MASTERY)
        bagua(c, art.x, art.y, art.radius * p * 0.66, color, motion ? -time * 0.5 : 0, 0.45);
      break;
    case 'guard':
      lotus(c, art.x, art.y, art.radius * p, color, 8, 0.65);
      if (art.shield > 0 && art.shieldMax > 0) {
        const ratio = art.shield / art.shieldMax;
        c.strokeStyle = hexAlpha('#e2c286', 0.55 + ratio * 0.35);
        c.lineWidth = 3;
        for (const [from, to] of [
          [-2.35, -0.9],
          [0.9, 2.35],
        ]) {
          c.beginPath();
          c.arc(art.x, art.y, art.radius * 0.9, from, to);
          c.stroke();
        }
      }
      if (art.mastery >= SECT_ART_PERFECT_MASTERY)
        lotus(c, art.x, art.y, art.radius * p * 0.58, color, 8, 0.42);
      break;
    case 'duration':
      lotus(c, art.x, art.y, art.radius * p, color, 6, 0.6);
      c.strokeStyle = hexAlpha(color, 0.4);
      c.lineWidth = 1;
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * TAU + (motion ? time * 0.15 : 0);
        c.beginPath();
        c.moveTo(art.x, art.y);
        c.quadraticCurveTo(
          art.x + Math.cos(a + 0.5) * art.radius * 0.7,
          art.y + Math.sin(a + 0.5) * art.radius * 0.7,
          art.x + Math.cos(a) * art.radius * p,
          art.y + Math.sin(a) * art.radius * p,
        );
        c.stroke();
      }
      if (art.mastery >= SECT_ART_PERFECT_MASTERY) {
        c.strokeStyle = hexAlpha('#d7e8a9', 0.55);
        for (let i = 0; i < 10; i++) {
          const a = (i / 10) * TAU + (motion ? time * 0.3 : 0);
          c.beginPath();
          c.arc(
            art.x + Math.cos(a) * art.radius * 1.02,
            art.y + Math.sin(a) * art.radius * 1.02,
            4,
            a,
            a + 2,
          );
          c.stroke();
        }
      }
      break;
    case 'magnet': {
      c.strokeStyle = hexAlpha(color, 0.55);
      c.lineWidth = 1;
      const loops = art.mastery >= SECT_ART_PERFECT_MASTERY ? 4 : 2;
      for (let i = 0; i < loops; i++) {
        c.beginPath();
        for (let t = 0; t <= 40; t++) {
          const a = (motion ? time : 0) + t * 0.22 + i * (TAU / loops);
          const r = art.radius * (0.15 + (t / 40) * 0.75);
          const x = art.x + Math.cos(a) * r,
            y = art.y + Math.sin(a) * r;
          if (t === 0) c.moveTo(x, y);
          else c.lineTo(x, y);
        }
        c.stroke();
      }
      break;
    }
    case 'spirit': {
      const spin = motion ? time * 0.6 : 0;
      c.strokeStyle = hexAlpha(color, 0.6);
      c.lineWidth = 1;
      c.beginPath();
      c.ellipse(art.x, art.y, 56, 20, 0, 0, TAU);
      c.stroke();
      const spikes = art.mastery >= SECT_ART_PERFECT_MASTERY ? 8 : 4;
      for (let i = 0; i < spikes; i++) {
        const a = spin + (i / spikes) * TAU;
        const x = art.x + Math.cos(a) * 62,
          y = art.y + Math.sin(a) * 26;
        c.fillStyle = hexAlpha(color, 0.85);
        c.beginPath();
        c.moveTo(x, y - 7);
        c.lineTo(x + 5, y);
        c.lineTo(x, y + 7);
        c.lineTo(x - 5, y);
        c.closePath();
        c.fill();
        c.strokeStyle = hexAlpha(color, 0.3);
        c.beginPath();
        c.moveTo(x, y - 8);
        c.lineTo(x, y - 70);
        c.stroke();
      }
      if (art.mastery >= SECT_ART_PERFECT_MASTERY) {
        c.strokeStyle = hexAlpha(color, 0.35);
        c.beginPath();
        c.ellipse(art.x, art.y, 82, 28, 0, 0, TAU);
        c.stroke();
      }
      break;
    }
    case 'blood':
      for (let i = 0; i < 3; i++) {
        const start = (motion ? time * 0.8 : 0) + i;
        c.strokeStyle = hexAlpha(color, 0.55);
        c.beginPath();
        c.arc(art.x, art.y, art.radius * (0.45 + i * 0.18), start, start + 1.9);
        c.stroke();
      }
      if (art.mastery >= SECT_ART_PERFECT_MASTERY)
        for (let i = 0; i < 3; i++) {
          const start = -(motion ? time * 0.8 : 0) + i + Math.PI;
          c.strokeStyle = hexAlpha('#f0a6a0', 0.42);
          c.beginPath();
          c.arc(art.x, art.y, art.radius * (0.38 + i * 0.18), start, start + 1.9);
          c.stroke();
        }
      break;
    case 'frenzy':
      flameRing(c, art.x, art.y, art.radius * p, color, 12, time, motion, 0.6);
      if (art.mastery >= SECT_ART_PERFECT_MASTERY)
        flameRing(c, art.x, art.y, art.radius * p * 0.72, '#e6b8f0', 10, time + 1, motion, 0.45);
      break;
    case 'abyss':
      crackField(c, art.x, art.y, art.radius * p, color, 10, 0.6);
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * TAU;
        rune(
          c,
          art.x + Math.cos(a) * art.radius * 0.9,
          art.y + Math.sin(a) * art.radius * 0.9,
          4,
          color,
        );
      }
      if (art.mastery >= SECT_ART_PERFECT_MASTERY)
        ring(c, art.x, art.y, art.radius * 0.78, '#cbb6ff', 1, 0.4);
      break;
    case 'bone':
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * TAU;
        c.strokeStyle = hexAlpha(color, 0.7);
        c.lineWidth = 1.2;
        c.beginPath();
        c.moveTo(art.x + Math.cos(a) * art.radius * 0.7, art.y + Math.sin(a) * art.radius * 0.7);
        c.lineTo(art.x + Math.cos(a + 0.12) * art.radius, art.y + Math.sin(a + 0.12) * art.radius);
        c.stroke();
      }
      if (art.mastery >= SECT_ART_PERFECT_MASTERY)
        for (let i = 0; i < 12; i++) {
          const a = (i / 12) * TAU;
          c.fillStyle = hexAlpha(color, 0.55);
          c.fillRect(
            art.x + Math.cos(a) * art.radius * 1.08 - 2,
            art.y + Math.sin(a) * art.radius * 1.08 - 2,
            4,
            4,
          );
        }
      break;
    case 'devour':
      ring(c, art.x, art.y, art.radius * p, color, 1.3, 0.65);
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * TAU + (motion ? time * 0.2 : 0);
        rune(
          c,
          art.x + Math.cos(a) * art.radius * 0.72,
          art.y + Math.sin(a) * art.radius * 0.72,
          3.5,
          color,
        );
        if (art.mastery >= SECT_ART_PERFECT_MASTERY)
          rune(
            c,
            art.x + Math.cos(a + 0.2) * art.radius * 0.45,
            art.y + Math.sin(a + 0.2) * art.radius * 0.45,
            3,
            '#cbb6ff',
          );
      }
      break;
    case 'forbidden':
      bagua(c, art.x, art.y, art.radius * p * 0.9, color, motion ? time * 0.5 : 0, 0.55);
      bagua(c, art.x, art.y, art.radius * p * 0.62, '#e5d095', motion ? -time * 0.4 : 0, 0.4);
      if (art.mastery >= SECT_ART_PERFECT_MASTERY)
        bagua(c, art.x, art.y, art.radius * p * 0.42, '#f3e6b8', motion ? time * 0.7 : 0, 0.32);
      break;
    default:
      break;
  }
}

function drawTargetLinks(c: CanvasRenderingContext2D, game: Game, art: SectArtState) {
  const def = sectArtInfo(art.id)!;
  if (def.placement !== 'target' || art.id === 'spirit' || art.id === 'crit') return;
  const live = art.targets
    .map((id) => game.enemies.find((enemy) => enemy.id === id && !enemy.dead))
    .filter((e): e is NonNullable<typeof e> => !!e);
  if (art.id === 'soul') {
    // 铁索：被链目标之间互相拉索，再各引一条到施术者。
    c.strokeStyle = hexAlpha(def.color, 0.55);
    c.lineWidth = 1.1;
    c.setLineDash([6, 4]);
    for (let i = 0; i < live.length; i++)
      for (let j = i + 1; j < live.length; j++) {
        c.beginPath();
        c.moveTo(live[i].x, live[i].y);
        c.lineTo(live[j].x, live[j].y);
        c.stroke();
      }
    for (const e of live) {
      c.beginPath();
      c.moveTo(game.player.x, game.player.y);
      c.lineTo(e.x, e.y);
      c.stroke();
    }
    c.setLineDash([]);
    for (const e of live) {
      c.strokeStyle = hexAlpha(def.color, 0.85);
      c.beginPath();
      c.arc(e.x, e.y, e.radius + 8, 0, TAU);
      c.stroke();
      c.beginPath();
      c.arc(e.x, e.y, e.radius + 4, 0, TAU);
      c.stroke();
    }
    return;
  }
  for (const e of live) {
    c.strokeStyle = hexAlpha(def.color, 0.5);
    c.lineWidth = 1;
    c.setLineDash([5, 6]);
    c.beginPath();
    c.moveTo(game.player.x, game.player.y);
    c.lineTo(e.x, e.y);
    c.stroke();
    c.setLineDash([]);
    c.strokeStyle = hexAlpha(def.color, 0.8);
    c.beginPath();
    c.moveTo(e.x, e.y - 20);
    c.lineTo(e.x + 8, e.y - 12);
    c.lineTo(e.x, e.y - 4);
    c.lineTo(e.x - 8, e.y - 12);
    c.closePath();
    c.stroke();
  }
}

function drawDevourThreads(c: CanvasRenderingContext2D, game: Game, art: SectArtState) {
  if (art.id !== 'devour') return;
  const def = sectArtInfo(art.id)!;
  c.strokeStyle = hexAlpha(def.color, 0.45);
  c.lineWidth = 0.9;
  for (const e of game.enemies) {
    if (e.dead || e.illusionOf !== undefined) continue;
    if (Math.hypot(e.x - art.x, e.y - art.y) > art.radius + e.radius) continue;
    const strands = art.mastery >= SECT_ART_PERFECT_MASTERY ? 2 : 1;
    for (let k = 0; k < strands; k++) {
      c.beginPath();
      c.moveTo(e.x, e.y);
      c.quadraticCurveTo(
        (e.x + game.player.x) / 2 + (k ? -18 : 18),
        (e.y + game.player.y) / 2 + (k ? 18 : -18),
        game.player.x,
        game.player.y,
      );
      c.stroke();
    }
  }
}

export function drawSectArtUnderlay(
  c: CanvasRenderingContext2D,
  game: Game,
  time: number,
  reducedMotion: boolean,
) {
  const art = game.sectArt;
  if (!art || game.tribulation) return;
  c.save();
  c.globalCompositeOperation = 'source-over';
  if (art.activeLeft > 0) {
    drawMotif(c, art, time, !reducedMotion);
    drawTargetLinks(c, game, art);
    drawDevourThreads(c, game, art);
  } else if (art.cooldown > 0 && art.cooldown <= 1.5) {
    const def = sectArtInfo(art.id)!;
    ring(c, game.player.x, game.player.y, 34 + (1.5 - art.cooldown) * 6, def.color, 1.6, 0.55);
    ring(c, game.player.x, game.player.y, 40 + (1.5 - art.cooldown) * 6, def.color, 0.8, 0.25);
  }
  c.restore();
}

export function drawSectArtOverlay(
  c: CanvasRenderingContext2D,
  game: Game,
  time: number,
  reducedMotion: boolean,
) {
  const art = game.sectArt;
  if (game.tribulation) return;
  c.save();
  c.textAlign = 'center';
  for (const e of game.effects) {
    if (e.kind === 'sect-title' && e.text) {
      const alpha = Math.min(1, e.life / 0.4);
      c.globalAlpha = alpha * 0.85;
      c.font = '600 15px Georgia, serif';
      c.fillStyle = e.color;
      c.strokeStyle = '#0d201c';
      c.lineWidth = 2.5;
      c.strokeText(e.text, e.x, e.y);
      c.fillText(e.text, e.x, e.y);
      c.globalAlpha = 1;
    } else if (e.kind === 'sect-beam' && e.x2 !== undefined && e.y2 !== undefined) {
      c.strokeStyle = hexAlpha(e.color, 0.7 * (e.life / e.maxLife));
      c.lineWidth = Math.max(1, e.radius * (e.life / e.maxLife) * 0.35);
      c.beginPath();
      c.moveTo(e.x, e.y);
      c.lineTo(e.x2, e.y2);
      c.stroke();
    }
  }
  if (art && art.activeLeft > 0) {
    const def = sectArtInfo(art.id)!;
    if (art.id === 'crit' || art.id === 'curse' || art.id === 'soul') {
      for (const id of art.targets) {
        const e = game.enemies.find((enemy) => enemy.id === id && !enemy.dead);
        if (!e) continue;
        c.globalAlpha = reducedMotion ? 0.8 : 0.65 + Math.sin(time * 6) * 0.15;
        c.strokeStyle = hexAlpha(def.color, 0.9);
        c.lineWidth = 1.2;
        if (art.id === 'crit') {
          // 琉璃菱形破绽准星 + 白金斩线。
          c.strokeStyle = hexAlpha('#f4f0d8', 0.9);
          for (let k = 0; k < (art.mastery >= SECT_ART_PERFECT_MASTERY ? 2 : 1); k++) {
            const size = 11 - k * 4;
            c.beginPath();
            c.moveTo(e.x, e.y - 24 - size);
            c.lineTo(e.x + size, e.y - 24);
            c.lineTo(e.x, e.y - 24 + size);
            c.lineTo(e.x - size, e.y - 24);
            c.closePath();
            c.stroke();
          }
          c.strokeStyle = hexAlpha('#ffffff', 0.75);
          c.lineWidth = 1.4;
          c.beginPath();
          c.moveTo(game.player.x, game.player.y);
          c.lineTo(e.x, e.y);
          c.stroke();
        } else if (art.id === 'curse') {
          rune(c, e.x, e.y - 28, 6, def.color);
          const phase = reducedMotion ? 0.5 : (time * 0.8) % 1;
          c.strokeStyle = hexAlpha(def.color, 0.6 * (1 - phase));
          c.beginPath();
          c.arc(e.x, e.y, e.radius + 6 + phase * 18, 0, TAU);
          c.stroke();
          if (art.mastery >= SECT_ART_PERFECT_MASTERY)
            for (let k = 0; k < 7; k++) {
              const a = (k / 7) * TAU + (reducedMotion ? 0 : time * 0.3);
              c.fillStyle = hexAlpha(def.color, 0.8);
              c.fillRect(e.x + Math.cos(a) * 18 - 1.5, e.y - 28 + Math.sin(a) * 18 - 1.5, 3, 3);
            }
        } else {
          c.beginPath();
          c.arc(e.x, e.y, e.radius + 6, 0, TAU);
          c.stroke();
          if (art.mastery >= SECT_ART_PERFECT_MASTERY) {
            c.setLineDash([4, 6]);
            c.beginPath();
            c.arc(e.x, e.y, e.radius + 14, 0, TAU);
            c.stroke();
            c.setLineDash([]);
          }
        }
      }
      c.globalAlpha = 1;
    }
  }
  c.restore();
}
