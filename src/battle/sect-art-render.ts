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

function drawStars(c: CanvasRenderingContext2D, art: SectArtState, time: number, motion: boolean) {
  const base = motion ? time * 0.6 : 0.6;
  c.strokeStyle = hexAlpha('#bdb1e7', 0.6);
  c.lineWidth = 1;
  c.beginPath();
  for (let i = 0; i < 7; i++) {
    const a = base + (i / 7) * TAU;
    const x = art.x + Math.cos(a) * art.radius * 0.72;
    const y = art.y + Math.sin(a) * art.radius * 0.72;
    if (i === 0) c.moveTo(x, y);
    else c.lineTo(x, y);
    c.fillStyle = hexAlpha('#d8cff5', 0.75);
    c.fillRect(x - 1.5, y - 1.5, 3, 3);
  }
  c.closePath();
  c.stroke();
}

function drawMotif(c: CanvasRenderingContext2D, art: SectArtState, time: number, motion: boolean) {
  const def = sectArtInfo(art.id)!;
  const color = def.color;
  const p = expand(art);
  if (def.placement === 'ground') {
    c.fillStyle = hexAlpha(color, 0.06 * p);
    c.beginPath();
    c.arc(art.x, art.y, art.radius * p, 0, TAU);
    c.fill();
    ring(c, art.x, art.y, art.radius * p, color, 1.6, 0.75);
    ring(c, art.x, art.y, art.radius * p * 0.62, color, 1, 0.28);
  } else if (def.placement === 'aura') {
    ring(c, art.x, art.y, art.radius * (0.7 + p * 0.3), color, 1.4, 0.6);
    ring(c, art.x, art.y, art.radius * p, color, 1, 0.24);
  }
  if (art.mastery >= SECT_ART_PERFECT_MASTERY && def.placement !== 'target') {
    ring(c, art.x, art.y, art.radius * 1.06, color, 1.2, 0.35);
    c.setLineDash([4, 6]);
    ring(c, art.x, art.y, art.radius * 0.74, color, 1, 0.28);
    c.setLineDash([]);
  }
  switch (art.id) {
    case 'power': {
      const count = art.mastery >= SECT_ART_PERFECT_MASTERY ? 8 : 6;
      const spin = motion ? time * 0.35 : 0;
      for (let i = 0; i < count; i++) {
        const a = spin + (i / count) * TAU;
        const x = art.x + Math.cos(a) * art.radius;
        const y = art.y + Math.sin(a) * art.radius;
        c.fillStyle = hexAlpha(color, 0.85);
        c.fillRect(x - 2.1, y - 2.1, 4.2, 4.2);
        c.strokeStyle = hexAlpha(color, 0.35);
        c.lineWidth = 0.8;
        c.beginPath();
        c.moveTo(x, y);
        c.lineTo(
          art.x + Math.cos(a + 0.5) * art.radius * 0.35,
          art.y + Math.sin(a + 0.5) * art.radius * 0.35,
        );
        c.stroke();
      }
      if (art.mastery >= SECT_ART_PERFECT_MASTERY)
        ring(c, art.x, art.y, art.radius * 0.82, '#f2e3a6', 1, 0.4);
      break;
    }
    case 'haste':
      drawStars(c, art, time, motion);
      break;
    case 'area':
      c.strokeStyle = hexAlpha(color, 0.5);
      c.lineWidth = 1;
      for (let i = 0; i < 4; i++) {
        const a = (motion ? time * 0.5 : 0) + (i / 4) * TAU;
        c.beginPath();
        c.moveTo(art.x + Math.cos(a) * art.radius * 0.35, art.y + Math.sin(a) * art.radius * 0.35);
        c.lineTo(art.x + Math.cos(a + 0.35) * art.radius, art.y + Math.sin(a + 0.35) * art.radius);
        c.lineTo(
          art.x + Math.cos(a + 0.7) * art.radius * 0.35,
          art.y + Math.sin(a + 0.7) * art.radius * 0.35,
        );
        c.stroke();
      }
      break;
    case 'guard':
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * TAU;
        c.strokeStyle = hexAlpha(color, 0.45);
        c.beginPath();
        c.ellipse(
          art.x + Math.cos(a) * art.radius * 0.5,
          art.y + Math.sin(a) * art.radius * 0.5,
          art.radius * 0.22,
          art.radius * 0.1,
          a,
          0,
          TAU,
        );
        c.stroke();
      }
      if (art.shield > 0 && art.shieldMax > 0)
        ring(c, art.x, art.y, art.radius * 0.9, '#e2c286', 2, 0.55 * (art.shield / art.shieldMax));
      break;
    case 'duration':
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * TAU + (motion ? time * 0.2 : 0);
        c.strokeStyle = hexAlpha(color, 0.4);
        c.beginPath();
        c.ellipse(
          art.x + Math.cos(a) * art.radius * 0.6,
          art.y + Math.sin(a) * art.radius * 0.6,
          9,
          4,
          a,
          0,
          TAU,
        );
        c.stroke();
      }
      break;
    case 'magnet':
      c.strokeStyle = hexAlpha(color, 0.5);
      c.lineWidth = 1;
      for (let i = 0; i < 2; i++) {
        c.beginPath();
        for (let t = 0; t <= 40; t++) {
          const a = (motion ? time : 0) + t * 0.22 + i * Math.PI;
          const r = art.radius * (0.15 + (t / 40) * 0.75);
          const x = art.x + Math.cos(a) * r;
          const y = art.y + Math.sin(a) * r;
          if (t === 0) c.moveTo(x, y);
          else c.lineTo(x, y);
        }
        c.stroke();
      }
      break;
    case 'blood':
      for (let i = 0; i < 3; i++) {
        c.strokeStyle = hexAlpha(color, 0.45);
        c.beginPath();
        c.arc(art.x, art.y, art.radius * (0.45 + i * 0.18), (motion ? time * 0.8 : 0) + i, 1.9 + i);
        c.stroke();
      }
      break;
    case 'frenzy':
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * TAU + (motion ? time * 0.7 : 0);
        c.strokeStyle = hexAlpha(color, 0.45);
        c.beginPath();
        c.moveTo(art.x + Math.cos(a) * art.radius * 0.55, art.y + Math.sin(a) * art.radius * 0.55);
        c.lineTo(art.x + Math.cos(a) * art.radius, art.y + Math.sin(a) * art.radius);
        c.stroke();
      }
      break;
    case 'abyss':
      c.strokeStyle = hexAlpha(color, 0.5);
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * TAU;
        c.beginPath();
        c.moveTo(art.x + Math.cos(a) * art.radius * 0.2, art.y + Math.sin(a) * art.radius * 0.2);
        c.lineTo(
          art.x + Math.cos(a + 0.18) * art.radius * 0.8,
          art.y + Math.sin(a + 0.18) * art.radius * 0.8,
        );
        c.stroke();
      }
      break;
    case 'bone':
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * TAU;
        c.strokeStyle = hexAlpha(color, 0.55);
        c.beginPath();
        c.moveTo(art.x + Math.cos(a) * art.radius * 0.7, art.y + Math.sin(a) * art.radius * 0.7);
        c.lineTo(art.x + Math.cos(a + 0.12) * art.radius, art.y + Math.sin(a + 0.12) * art.radius);
        c.stroke();
      }
      break;
    case 'devour':
      ring(c, art.x, art.y, art.radius * p, color, 1.2, 0.6);
      break;
    case 'forbidden':
      for (let i = 0; i < 2; i++) {
        c.strokeStyle = hexAlpha(color, 0.45);
        c.beginPath();
        c.arc(
          art.x,
          art.y,
          art.radius * (0.55 + i * 0.25),
          (motion ? -time * 0.5 : 0) + i * 0.6,
          3.2 + i,
        );
        c.stroke();
      }
      break;
    default:
      break;
  }
}

function drawTargetLinks(c: CanvasRenderingContext2D, game: Game, art: SectArtState) {
  const def = sectArtInfo(art.id)!;
  if (def.placement !== 'target') return;
  for (const id of art.targets) {
    const e = game.enemies.find((enemy) => enemy.id === id && !enemy.dead);
    if (!e) continue;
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

export function drawSectArtUnderlay(
  c: CanvasRenderingContext2D,
  game: Game,
  time: number,
  reducedMotion: boolean,
) {
  const art = game.sectArt;
  if (!art || game.tribulation) return;
  c.save();
  c.globalCompositeOperation = 'lighter';
  if (art.activeLeft > 0) {
    drawMotif(c, art, time, !reducedMotion);
    drawTargetLinks(c, game, art);
  } else if (art.cooldown > 0 && art.cooldown <= 1.5) {
    const def = sectArtInfo(art.id)!;
    ring(c, game.player.x, game.player.y, 34 + (1.5 - art.cooldown) * 6, def.color, 1, 0.35);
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
        c.globalAlpha = reducedMotion ? 0.7 : 0.55 + Math.sin(time * 6) * 0.15;
        c.strokeStyle = hexAlpha(def.color, 0.9);
        c.lineWidth = 1.2;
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
      c.globalAlpha = 1;
    }
  }
  c.restore();
}
