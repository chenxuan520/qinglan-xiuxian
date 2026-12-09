import type { Game } from './game.ts';
import { sectArtInfo, SECT_ART_PERFECT_MASTERY } from './sect-art-data.ts';
import type { SectArtState } from './sect-art-runtime.ts';

const TAU = Math.PI * 2;
const PERFECT = SECT_ART_PERFECT_MASTERY;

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

/** 双笔触亮核：外光晕 + 锐利主线，全部用 lighter 合成，不触碰 shadowBlur。 */
function glowStroke(
  c: CanvasRenderingContext2D,
  path: () => void,
  color: string,
  width: number,
  alpha: number,
  core = '#fff8de',
) {
  c.lineJoin = 'round';
  c.lineCap = 'round';
  c.globalCompositeOperation = 'lighter';
  c.strokeStyle = hexAlpha(color, Math.min(1, alpha * 0.34));
  c.lineWidth = width * 2.8;
  path();
  c.stroke();
  c.strokeStyle = hexAlpha(core, Math.min(1, alpha * 0.88));
  c.lineWidth = width;
  path();
  c.stroke();
  c.globalCompositeOperation = 'source-over';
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
  arm = 6,
  gap = 4,
) {
  c.strokeStyle = hexAlpha(color, alpha);
  c.lineWidth = 1.6;
  for (let i = 0; i < 8; i++) {
    const a = rot + (i / 8) * TAU;
    c.save();
    c.translate(x + Math.cos(a) * r, y + Math.sin(a) * r);
    c.rotate(a);
    const solid = i % 3 === 0 ? 3 : 2;
    for (let k = 0; k < solid; k++) {
      const off = (k - (solid - 1) / 2) * gap;
      c.beginPath();
      c.moveTo(-arm, off);
      c.lineTo(arm, off);
      c.stroke();
    }
    c.restore();
  }
  ring(c, x, y, r * 1.12, color, 1.4, alpha * 0.8);
}

function taiji(
  c: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
  color: string,
  rot: number,
  alpha = 0.7,
) {
  c.save();
  c.translate(x, y);
  c.rotate(rot);
  c.strokeStyle = hexAlpha(color, alpha);
  c.lineWidth = 1.8;
  c.beginPath();
  c.arc(0, 0, r, 0, TAU);
  c.stroke();
  c.beginPath();
  c.arc(0, -r / 2, r / 2, -Math.PI / 2, Math.PI / 2, false);
  c.arc(0, r / 2, r / 2, -Math.PI / 2, Math.PI / 2, true);
  c.stroke();
  c.fillStyle = hexAlpha(color, alpha * 0.85);
  c.beginPath();
  c.arc(0, -r / 2, r * 0.11, 0, TAU);
  c.fill();
  c.beginPath();
  c.arc(0, r / 2, r * 0.11, 0, TAU);
  c.stroke();
  c.restore();
}

function petals(
  c: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
  color: string,
  count: number,
  alpha: number,
  petalW: number,
  petalL: number,
  rot = 0,
) {
  for (let i = 0; i < count; i++) {
    const a = rot + (i / count) * TAU;
    c.save();
    c.translate(x + Math.cos(a) * r * 0.3, y + Math.sin(a) * r * 0.3);
    c.rotate(a);
    glowStroke(
      c,
      () => {
        c.beginPath();
        c.moveTo(0, 0);
        c.quadraticCurveTo(petalL * 0.5, -petalW, petalL, 0);
        c.quadraticCurveTo(petalL * 0.5, petalW, 0, 0);
      },
      color,
      1.4,
      alpha,
    );
    c.restore();
  }
}

function swordPost(
  c: CanvasRenderingContext2D,
  x: number,
  y: number,
  dx: number,
  dy: number,
  color: string,
) {
  const nx = -dy,
    ny = dx;
  const tipX = x + dx * 42,
    tipY = y + dy * 42;
  const baseX = x - dx * 18,
    baseY = y - dy * 18;
  c.fillStyle = hexAlpha(color, 0.92);
  c.beginPath();
  c.moveTo(tipX, tipY);
  c.lineTo(x + nx * 7, y + ny * 7);
  c.lineTo(baseX + nx * 4, baseY + ny * 4);
  c.lineTo(baseX - nx * 4, baseY - ny * 4);
  c.lineTo(x - nx * 7, y - ny * 7);
  c.closePath();
  c.fill();
  glowStroke(
    c,
    () => {
      c.beginPath();
      c.moveTo(baseX, baseY);
      c.lineTo(tipX, tipY);
    },
    '#fff8de',
    1.6,
    0.9,
  );
  c.strokeStyle = hexAlpha('#f2e3a6', 0.9);
  c.lineWidth = 3;
  c.beginPath();
  c.moveTo(x + nx * 16, y + ny * 16);
  c.lineTo(x - nx * 16, y - ny * 16);
  c.stroke();
}

function sparkle(
  c: CanvasRenderingContext2D,
  x: number,
  y: number,
  size: number,
  color: string,
  alpha: number,
) {
  c.globalCompositeOperation = 'lighter';
  c.strokeStyle = hexAlpha(color, alpha);
  c.lineWidth = 1.4;
  c.beginPath();
  c.moveTo(x - size, y);
  c.lineTo(x + size, y);
  c.moveTo(x, y - size);
  c.lineTo(x, y + size);
  c.moveTo(x - size * 0.5, y - size * 0.5);
  c.lineTo(x + size * 0.5, y + size * 0.5);
  c.moveTo(x + size * 0.5, y - size * 0.5);
  c.lineTo(x - size * 0.5, y + size * 0.5);
  c.stroke();
  c.fillStyle = hexAlpha('#fff8e6', alpha);
  c.beginPath();
  c.arc(x, y, size * 0.26, 0, TAU);
  c.fill();
  c.globalCompositeOperation = 'source-over';
}

function chainLinks(
  c: CanvasRenderingContext2D,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  color: string,
  alpha: number,
) {
  const dx = x2 - x1,
    dy = y2 - y1;
  const len = Math.hypot(dx, dy);
  const ang = Math.atan2(dy, dx);
  glowStroke(
    c,
    () => {
      c.beginPath();
      c.moveTo(x1, y1);
      c.lineTo(x2, y2);
    },
    color,
    1,
    alpha * 0.5,
  );
  const step = 18;
  const n = Math.max(1, Math.floor(len / step));
  c.strokeStyle = hexAlpha(color, alpha);
  c.lineWidth = 1.3;
  for (let i = 0; i < n; i++) {
    const t = (i + 0.5) / n;
    c.save();
    c.translate(x1 + dx * t, y1 + dy * t);
    c.rotate(ang);
    c.beginPath();
    c.ellipse(0, 0, step * 0.42, step * 0.22, 0, 0, TAU);
    c.stroke();
    c.restore();
  }
}

function octagon(
  c: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
  rot: number,
  color: string,
  alpha: number,
) {
  c.strokeStyle = hexAlpha(color, alpha);
  c.lineWidth = 1.6;
  c.beginPath();
  for (let i = 0; i < 8; i++) {
    const a = rot + (i / 8) * TAU;
    const px = x + Math.cos(a) * r,
      py = y + Math.sin(a) * r;
    if (i === 0) c.moveTo(px, py);
    else c.lineTo(px, py);
  }
  c.closePath();
  c.stroke();
}

function starPlatform(
  c: CanvasRenderingContext2D,
  x: number,
  y: number,
  color: string,
  rot: number,
  upgrade: boolean,
) {
  const cy = y - 30;
  const rx = upgrade ? 200 : 165,
    ry = upgrade ? 88 : 72;
  glowStroke(
    c,
    () => {
      c.beginPath();
      c.ellipse(x, cy, rx, ry, 0, 0, TAU);
    },
    color,
    1.8,
    0.75,
  );
  // 半径 240 的淡紫祥云回旋环
  c.strokeStyle = hexAlpha(color, 0.28);
  c.lineWidth = 1.2;
  c.beginPath();
  c.arc(x, cy, upgrade ? 240 : 210, 0, TAU);
  c.stroke();
  // 舒展紫气长弧
  for (let i = 0; i < 3; i++) {
    c.strokeStyle = hexAlpha(color, 0.46 - i * 0.11);
    c.lineWidth = 2.2 - i * 0.5;
    c.beginPath();
    c.moveTo(x - rx * 1.12, cy + 10 + i * 4);
    c.quadraticCurveTo(x - rx * 0.2, cy - 58 - i * 14, x + rx * 1.45, cy - 4 - i * 12);
    c.stroke();
  }
  const count = upgrade ? 12 : 8;
  for (let i = 0; i < count; i++) {
    const a = rot + (i / count) * TAU;
    const px = x + Math.cos(a) * rx * 0.86,
      py = cy + Math.sin(a) * ry * 0.86;
    c.fillStyle = hexAlpha(color, 0.92);
    c.beginPath();
    c.moveTo(px, py - 6);
    c.lineTo(px + 4.5, py);
    c.lineTo(px, py + 6);
    c.lineTo(px - 4.5, py);
    c.closePath();
    c.fill();
    glowStroke(
      c,
      () => {
        c.beginPath();
        c.moveTo(px, py - 7);
        c.lineTo(px, py - 96);
      },
      color,
      1,
      0.42,
    );
  }
  // 云纹
  for (let i = 0; i < (upgrade ? 8 : 6); i++) {
    const a = rot * 0.5 + (i / (upgrade ? 8 : 6)) * TAU;
    const px = x + Math.cos(a) * rx * 0.5,
      py = cy + Math.sin(a) * ry * 0.5;
    c.strokeStyle = hexAlpha(color, 0.48);
    c.lineWidth = 1;
    c.beginPath();
    c.arc(px, py, 14, 0, Math.PI * 1.4);
    c.stroke();
  }
}

function drawCurseWheel(
  c: CanvasRenderingContext2D,
  x: number,
  y: number,
  art: SectArtState,
  time: number,
  motion: boolean,
) {
  const p = expand(art);
  const R = 220 * (0.45 + 0.55 * p);
  const rot = motion ? time * 0.25 : 0;
  const at = (i: number) => {
    const a = rot + (i / 7) * TAU - Math.PI / 2;
    return { x: x + Math.cos(a) * R, y: y + Math.sin(a) * R };
  };
  // 深色底描边，保证亮地形也有边界
  c.strokeStyle = hexAlpha('#2a0f18', 0.55);
  c.lineWidth = 3.6;
  c.beginPath();
  for (let i = 0; i <= 7; i++) {
    const q = at(i % 7);
    if (i === 0) c.moveTo(q.x, q.y);
    else c.lineTo(q.x, q.y);
  }
  c.stroke();
  c.beginPath();
  for (let i = 0; i < 7; i++) {
    const a = at(i),
      b = at((i + 2) % 7);
    c.moveTo(a.x, a.y);
    c.lineTo(b.x, b.y);
  }
  c.stroke();
  // 亮色双笔触七芒星
  glowStroke(
    c,
    () => {
      c.beginPath();
      for (let i = 0; i <= 7; i++) {
        const q = at(i % 7);
        if (i === 0) c.moveTo(q.x, q.y);
        else c.lineTo(q.x, q.y);
      }
    },
    '#e06a8a',
    1.8,
    0.9,
    '#ffe0ec',
  );
  glowStroke(
    c,
    () => {
      c.beginPath();
      for (let i = 0; i < 7; i++) {
        const a = at(i),
          b = at((i + 2) % 7);
        c.moveTo(a.x, a.y);
        c.lineTo(b.x, b.y);
      }
    },
    '#c4506e',
    1.2,
    0.75,
    '#ffd6e6',
  );
  for (let i = 0; i < 7; i++) {
    const q = at(i);
    rune(c, q.x, q.y, 9, '#ffb3cc', 0.9);
  }
}

function cracks(
  c: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
  color: string,
  count: number,
  alpha: number,
) {
  for (let i = 0; i < count; i++) {
    const a = (i / count) * TAU;
    const zig = Math.sin(i * 2.7) * 0.14;
    glowStroke(
      c,
      () => {
        c.beginPath();
        c.moveTo(x + Math.cos(a) * r * 0.22, y + Math.sin(a) * r * 0.22);
        c.lineTo(x + Math.cos(a + zig) * r * 0.58, y + Math.sin(a + zig) * r * 0.58);
        c.lineTo(x + Math.cos(a - zig) * r * 0.8, y + Math.sin(a - zig) * r * 0.8);
        c.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r);
      },
      color,
      1.1,
      alpha,
    );
  }
}

function flameWheel(
  c: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
  color: string,
  count: number,
  time: number,
  motion: boolean,
  alpha: number,
) {
  for (let i = 0; i < count; i++) {
    const a = (i / count) * TAU + (motion ? Math.sin(time * 5 + i) * 0.05 : 0);
    glowStroke(
      c,
      () => {
        c.beginPath();
        c.moveTo(x + Math.cos(a) * r * 0.45, y + Math.sin(a) * r * 0.45);
        c.quadraticCurveTo(
          x + Math.cos(a - 0.05) * r * 0.78,
          y + Math.sin(a - 0.05) * r * 0.78,
          x + Math.cos(a + 0.08) * r,
          y + Math.sin(a + 0.08) * r,
        );
      },
      color,
      1.5,
      alpha,
    );
  }
}

function rune(
  c: CanvasRenderingContext2D,
  x: number,
  y: number,
  size: number,
  color: string,
  alpha = 0.9,
) {
  c.strokeStyle = hexAlpha(color, alpha);
  c.lineWidth = 1.2;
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

function curseSeal(
  c: CanvasRenderingContext2D,
  x: number,
  y: number,
  size: number,
  color: string,
  alpha: number,
) {
  glowStroke(
    c,
    () => {
      c.beginPath();
      c.moveTo(x - size, y + size);
      c.lineTo(x, y - size);
      c.lineTo(x + size, y + size);
      c.moveTo(x - size * 0.6, y);
      c.lineTo(x + size * 0.6, y);
      c.moveTo(x, y + size * 0.2);
      c.lineTo(x, y + size);
    },
    color,
    1.4,
    alpha,
  );
  c.strokeStyle = hexAlpha('#ffd0c0', alpha * 0.9);
  c.lineWidth = 1.2;
  c.beginPath();
  c.moveTo(x - size * 0.35, y - size * 0.55);
  c.lineTo(x + size * 0.35, y - size * 0.55);
  c.moveTo(x, y - size * 0.85);
  c.lineTo(x, y - size * 0.25);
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
  const r = art.radius * (art.mastery >= PERFECT ? 0.86 : 0.8);
  const at = (i: number) => {
    const [px, py] = points[i];
    const x = (px - 0.5) * 2 * r,
      y = (py - 0.1) * 2 * r;
    return { x: art.x + x * cos - y * sin, y: art.y + x * sin + y * cos };
  };
  glowStroke(
    c,
    () => {
      c.beginPath();
      for (let i = 0; i < points.length; i++) {
        const p = at(i);
        if (i === 0) c.moveTo(p.x, p.y);
        else c.lineTo(p.x, p.y);
      }
    },
    '#d8cff5',
    1.4,
    0.7,
  );
  for (let i = 0; i < points.length; i++) {
    const p = at(i);
    const size = art.mastery >= PERFECT ? 13 : 10;
    sparkle(c, p.x, p.y, size, '#efe8ff', 0.9);
    glowStroke(
      c,
      () => {
        c.beginPath();
        c.moveTo(p.x, p.y);
        c.lineTo(p.x, p.y - 34);
      },
      '#bdb1e7',
      1,
      0.4,
    );
  }
  if (art.mastery >= PERFECT) {
    ring(c, art.x, art.y, art.radius * 1.02, '#d8cff5', 1.2, 0.4);
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * TAU + (motion ? time * 0.1 : 0);
      c.fillStyle = hexAlpha('#efe8ff', 0.45);
      c.fillRect(
        art.x + Math.cos(a) * art.radius * 1.02 - 1,
        art.y + Math.sin(a) * art.radius * 1.02 - 1,
        2,
        2,
      );
    }
  }
}

function drawMotif(c: CanvasRenderingContext2D, art: SectArtState, time: number, motion: boolean) {
  const def = sectArtInfo(art.id)!;
  const color = def.color;
  const p = expand(art);
  if (def.placement === 'ground') {
    // 中空通透：中心几乎全透明，仅外沿极淡渐变，保证红圈/剑路清晰。
    const grad = c.createRadialGradient(
      art.x,
      art.y,
      art.radius * 0.2 * p,
      art.x,
      art.y,
      art.radius * p,
    );
    grad.addColorStop(0, hexAlpha(color, 0));
    grad.addColorStop(0.86, hexAlpha(color, 0.02));
    grad.addColorStop(1, hexAlpha(color, 0.06));
    c.fillStyle = grad;
    c.beginPath();
    c.arc(art.x, art.y, art.radius * p, 0, TAU);
    c.fill();
  }
  switch (art.id) {
    case 'power': {
      const count = art.mastery >= PERFECT ? 8 : 6;
      const spin = motion ? time * 0.35 : 0;
      const settle = p;
      const postR = art.radius * (1.45 - 0.45 * settle);
      const posts: { x: number; y: number; dx: number; dy: number }[] = [];
      for (let i = 0; i < count; i++) {
        const a = spin + (i / count) * TAU;
        posts.push({
          x: art.x + Math.cos(a) * postR,
          y: art.y + Math.sin(a) * postR,
          dx: Math.cos(a),
          dy: Math.sin(a),
        });
      }
      // 外环金丝（单笔）；放射、相邻与星芒各合并成一条路径以减少 lighter 次数。
      ring(c, art.x, art.y, art.radius * Math.max(0.2, settle), color, 1.3, 0.55);
      glowStroke(
        c,
        () => {
          c.beginPath();
          for (const post of posts) {
            c.moveTo(art.x, art.y);
            c.lineTo(post.x, post.y);
          }
        },
        color,
        0.7,
        0.32,
      );
      glowStroke(
        c,
        () => {
          c.beginPath();
          for (let i = 0; i < posts.length; i++) {
            const a = posts[i];
            const b = posts[(i + 1) % posts.length];
            c.moveTo(a.x, a.y);
            c.lineTo(b.x, b.y);
          }
        },
        color,
        0.9,
        0.45,
      );
      glowStroke(
        c,
        () => {
          c.beginPath();
          for (let i = 0; i < posts.length; i++) {
            const a = posts[i];
            const star = posts[(i + 2) % posts.length];
            c.moveTo(a.x, a.y);
            c.lineTo(star.x, star.y);
          }
        },
        color,
        0.7,
        0.4,
        '#fff2c4',
      );
      if (art.mastery >= PERFECT) {
        // 10 阶隔三点内星芒 + 雷电折线，合并为普通描边以控制帧耗。
        c.strokeStyle = hexAlpha(color, 0.34);
        c.lineWidth = 0.8;
        c.beginPath();
        for (let i = 0; i < posts.length; i++) {
          const a = posts[i];
          const star3 = posts[(i + 3) % posts.length];
          const star2 = posts[(i + 2) % posts.length];
          c.moveTo(a.x, a.y);
          c.lineTo(star3.x, star3.y);
          c.moveTo(a.x, a.y);
          c.lineTo((a.x + star2.x) / 2 + Math.sin(i) * 10, (a.y + star2.y) / 2 + Math.cos(i) * 10);
          c.lineTo(star2.x, star2.y);
        }
        c.stroke();
      }
      for (const post of posts) swordPost(c, post.x, post.y, post.dx, post.dy, color);
      if (art.mastery >= PERFECT) ring(c, art.x, art.y, art.radius * 0.82, '#f2e3a6', 1, 0.45);
      break;
    }
    case 'haste':
      dipper(c, art, time, motion);
      break;
    case 'area': {
      taiji(
        c,
        art.x,
        art.y,
        Math.min(95, art.radius * p * 0.3),
        color,
        motion ? time * 0.3 : 0,
        0.7,
      );
      bagua(c, art.x, art.y, art.radius * p * 0.9, color, motion ? time * 0.4 : 0, 0.7, 14, 7);
      if (art.mastery >= PERFECT)
        bagua(c, art.x, art.y, art.radius * p * 0.62, color, motion ? -time * 0.5 : 0, 0.45, 10, 5);
      break;
    }
    case 'guard': {
      const wallR = art.radius * 0.78 * p;
      // 八面金刚法壁
      c.strokeStyle = hexAlpha(color, 0.68);
      c.lineWidth = 2;
      c.beginPath();
      for (let i = 0; i <= 8; i++) {
        const a = (i / 8) * TAU - Math.PI / 8;
        const x = art.x + Math.cos(a) * wallR,
          y = art.y + Math.sin(a) * wallR;
        if (i === 0) c.moveTo(x, y);
        else c.lineTo(x, y);
      }
      c.closePath();
      c.stroke();
      // 8 枚径向金刚杵短印
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * TAU - Math.PI / 8;
        glowStroke(
          c,
          () => {
            c.beginPath();
            c.moveTo(
              art.x + Math.cos(a) * art.radius * 0.42 * p,
              art.y + Math.sin(a) * art.radius * 0.42 * p,
            );
            c.lineTo(
              art.x + Math.cos(a) * art.radius * 0.74 * p,
              art.y + Math.sin(a) * art.radius * 0.74 * p,
            );
          },
          color,
          2.2,
          0.7,
        );
      }
      // 金刚大钟轮廓
      glowStroke(
        c,
        () => {
          c.beginPath();
          c.arc(art.x, art.y, art.radius * 0.62 * p, Math.PI, TAU);
        },
        color,
        1.6,
        0.7,
      );
      if (art.shield > 0 && art.shieldMax > 0) {
        const ratio = art.shield / art.shieldMax;
        for (const [from, to] of [
          [-2.35, -0.9],
          [0.9, 2.35],
        ] as const) {
          glowStroke(
            c,
            () => {
              c.beginPath();
              c.arc(art.x, art.y, art.radius * 0.9, from, to);
            },
            '#e2c286',
            3 + ratio * 4,
            0.55 + ratio * 0.35,
          );
        }
      }
      if (art.mastery >= PERFECT) {
        // 反向十六齿佛光轮 + 外金环
        c.strokeStyle = hexAlpha('#ffe8b8', 0.82);
        c.lineWidth = 1.8;
        for (let i = 0; i < 16; i++) {
          const a = -(i / 16) * TAU + (motion ? time * 0.3 : 0);
          c.beginPath();
          c.moveTo(
            art.x + Math.cos(a) * art.radius * 0.86,
            art.y + Math.sin(a) * art.radius * 0.86,
          );
          c.lineTo(
            art.x + Math.cos(a) * art.radius * 0.98,
            art.y + Math.sin(a) * art.radius * 0.98,
          );
          c.stroke();
        }
        ring(c, art.x, art.y, art.radius * 1.02, color, 1.4, 0.55);
      }
      break;
    }
    case 'duration': {
      petals(c, art.x, art.y, art.radius * 0.8 * p, color, 6, 0.7, 60, 128);
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * TAU + (motion ? time * 0.15 : 0);
        glowStroke(
          c,
          () => {
            c.beginPath();
            c.moveTo(art.x, art.y);
            c.quadraticCurveTo(
              art.x + Math.cos(a + 0.5) * art.radius * 0.7,
              art.y + Math.sin(a + 0.5) * art.radius * 0.7,
              art.x + Math.cos(a) * art.radius * p,
              art.y + Math.sin(a) * art.radius * p,
            );
          },
          color,
          1.2,
          0.45,
        );
      }
      if (art.mastery >= PERFECT) {
        for (let i = 0; i < 12; i++) {
          const a = (i / 12) * TAU + (motion ? time * 0.3 : 0);
          c.strokeStyle = hexAlpha('#d7e8a9', 0.55);
          c.lineWidth = 1.2;
          c.beginPath();
          c.arc(
            art.x + Math.cos(a) * art.radius * 1.02,
            art.y + Math.sin(a) * art.radius * 1.02,
            7,
            a,
            a + 1.8,
          );
          c.stroke();
        }
      }
      break;
    }
    case 'magnet': {
      const loops = art.mastery >= PERFECT ? 4 : 2;
      for (let i = 0; i < loops; i++) {
        glowStroke(
          c,
          () => {
            c.beginPath();
            for (let t = 0; t <= 40; t++) {
              const a = (motion ? time : 0) + t * 0.22 + i * (TAU / loops);
              const r = art.radius * (0.15 + (t / 40) * 0.75);
              const x = art.x + Math.cos(a) * r,
                y = art.y + Math.sin(a) * r;
              if (t === 0) c.moveTo(x, y);
              else c.lineTo(x, y);
            }
          },
          color,
          1.4,
          0.65,
        );
      }
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * TAU + (motion ? -time * 0.4 : 0);
        const x = art.x + Math.cos(a) * art.radius * 0.92,
          y = art.y + Math.sin(a) * art.radius * 0.92;
        c.strokeStyle = hexAlpha(color, 0.55);
        c.lineWidth = 1.4;
        c.beginPath();
        c.moveTo(x + Math.cos(a + 0.4) * 8, y + Math.sin(a + 0.4) * 8);
        c.lineTo(x, y);
        c.lineTo(x + Math.cos(a - 0.4) * 8, y + Math.sin(a - 0.4) * 8);
        c.stroke();
      }
      break;
    }
    case 'blood': {
      const intensity = 0.45 + Math.min(0.5, art.stacks * 0.02);
      for (let i = 0; i < 3; i++) {
        const start = (motion ? time * 0.8 : 0) + i;
        glowStroke(
          c,
          () => {
            c.beginPath();
            c.arc(art.x, art.y, art.radius * (0.45 + i * 0.18), start, start + 1.9);
          },
          color,
          3.4,
          intensity,
          '#ffd9d4',
        );
      }
      if (art.mastery >= PERFECT)
        for (let i = 0; i < 3; i++) {
          const start = -(motion ? time * 0.8 : 0) + i + Math.PI;
          glowStroke(
            c,
            () => {
              c.beginPath();
              c.arc(art.x, art.y, art.radius * (0.38 + i * 0.18), start, start + 1.9);
            },
            '#f0a6a0',
            2.6,
            0.5,
          );
        }
      break;
    }
    case 'frenzy':
      flameWheel(c, art.x, art.y, art.radius * p, color, 12, time, motion, 0.7);
      if (art.mastery >= PERFECT)
        flameWheel(c, art.x, art.y, art.radius * p * 0.72, '#e6b8f0', 10, time + 1, motion, 0.5);
      break;
    case 'abyss':
      cracks(c, art.x, art.y, art.radius * p, color, 12, 0.7);
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * TAU;
        rune(
          c,
          art.x + Math.cos(a) * art.radius * 0.9,
          art.y + Math.sin(a) * art.radius * 0.9,
          9,
          color,
        );
      }
      if (art.mastery >= PERFECT) {
        // 10 阶双环冰裂纹：内层再叠一圈更细的冰裂。
        cracks(c, art.x, art.y, art.radius * 0.62, '#cbb6ff', 8, 0.55);
        ring(c, art.x, art.y, art.radius * 0.72, '#cbb6ff', 1.4, 0.5);
      }
      break;
    case 'bone':
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * TAU;
        const nx = Math.cos(a),
          ny = Math.sin(a);
        const baseX = art.x + nx * art.radius * 0.7,
          baseY = art.y + ny * art.radius * 0.7;
        const tipX = art.x + nx * art.radius * 1.05,
          tipY = art.y + ny * art.radius * 1.05;
        c.fillStyle = hexAlpha(color, 0.72);
        c.beginPath();
        c.moveTo(tipX, tipY);
        c.lineTo(baseX - ny * 6, baseY + nx * 6);
        c.lineTo(baseX + ny * 6, baseY - nx * 6);
        c.closePath();
        c.fill();
        glowStroke(
          c,
          () => {
            c.beginPath();
            c.moveTo(baseX, baseY);
            c.lineTo(tipX, tipY);
          },
          '#fff8de',
          1,
          0.7,
        );
      }
      if (art.mastery >= PERFECT)
        for (let i = 0; i < 12; i++) {
          // 10 阶外圈悬浮骨刺：朝外的三角骨刃。
          const a = (i / 12) * TAU + Math.PI / 12;
          const nx = Math.cos(a),
            ny = Math.sin(a);
          const baseX = art.x + nx * art.radius * 1.05,
            baseY = art.y + ny * art.radius * 1.05;
          const tipX = art.x + nx * art.radius * 1.2,
            tipY = art.y + ny * art.radius * 1.2;
          c.fillStyle = hexAlpha('#fff8de', 0.75);
          c.beginPath();
          c.moveTo(tipX, tipY);
          c.lineTo(baseX - ny * 5, baseY + nx * 5);
          c.lineTo(baseX + ny * 5, baseY - nx * 5);
          c.closePath();
          c.fill();
        }
      break;
    case 'devour': {
      glowStroke(
        c,
        () => {
          c.beginPath();
          c.arc(art.x, art.y, art.radius * p, 0, TAU);
        },
        color,
        1.5,
        0.65,
      );
      // 三条向阵心盘旋的青紫魂流
      for (let i = 0; i < 3; i++) {
        glowStroke(
          c,
          () => {
            c.beginPath();
            for (let t = 0; t <= 30; t++) {
              const a = (motion ? time * 0.6 : 0) + (t / 30) * 2.4 + (i / 3) * TAU;
              const r = art.radius * (0.9 - (t / 30) * 0.72) * p;
              const x = art.x + Math.cos(a) * r,
                y = art.y + Math.sin(a) * r;
              if (t === 0) c.moveTo(x, y);
              else c.lineTo(x, y);
            }
          },
          '#9fd6c8',
          1.4,
          0.5,
          '#d9fff0',
        );
      }
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * TAU + (motion ? time * 0.2 : 0);
        rune(
          c,
          art.x + Math.cos(a) * art.radius * 0.72,
          art.y + Math.sin(a) * art.radius * 0.72,
          8,
          color,
        );
        if (art.mastery >= PERFECT)
          rune(
            c,
            art.x + Math.cos(a + 0.2) * art.radius * 0.45,
            art.y + Math.sin(a + 0.2) * art.radius * 0.45,
            6,
            '#cbb6ff',
          );
      }
      // 阵心摄魂眼，随叠魄增强
      const eye = Math.min(1, art.stacks / 12);
      const eyeR = 14 + eye * 16;
      c.fillStyle = hexAlpha('#1a2f2a', 0.6);
      c.beginPath();
      c.arc(art.x, art.y, eyeR, 0, TAU);
      c.fill();
      glowStroke(
        c,
        () => {
          c.beginPath();
          c.arc(art.x, art.y, eyeR, 0, TAU);
        },
        color,
        1.4,
        0.5 + eye * 0.4,
      );
      c.fillStyle = hexAlpha('#d9fff0', 0.5 + eye * 0.4);
      c.beginPath();
      c.ellipse(art.x, art.y, 3 + eye * 3, eyeR * 0.5, 0, 0, TAU);
      c.fill();
      break;
    }
    case 'forbidden': {
      const outerR = art.radius * 0.9 * p;
      const spin = motion ? time * 0.4 : 0;
      // 交错正倒三角六芒禁印
      for (const dir of [1, -1]) {
        c.strokeStyle = hexAlpha(dir > 0 ? color : '#e5d095', 0.72);
        c.lineWidth = 2;
        c.beginPath();
        for (let i = 0; i < 3; i++) {
          const a = spin * dir + (i / 3) * TAU - Math.PI / 2 + (dir < 0 ? Math.PI : 0);
          const x = art.x + Math.cos(a) * outerR,
            y = art.y + Math.sin(a) * outerR;
          if (i === 0) c.moveTo(x, y);
          else c.lineTo(x, y);
        }
        c.closePath();
        c.stroke();
      }
      // 断裂红金锁环
      for (let i = 0; i < 12; i += 2) {
        const a0 = (i / 12) * TAU + spin * 0.3;
        c.strokeStyle = hexAlpha('#c9a15b', 0.55);
        c.lineWidth = 1.4;
        c.beginPath();
        c.arc(art.x, art.y, art.radius * 0.94, a0, a0 + (TAU / 12) * 0.6);
        c.stroke();
      }
      // 6 道逆流电弧折线
      for (let i = 0; i < 6; i++) {
        const a = -(i / 6) * TAU + spin;
        c.strokeStyle = hexAlpha('#f0c98a', 0.5);
        c.lineWidth = 1;
        c.beginPath();
        for (let k = 0; k <= 3; k++) {
          const r = art.radius * (0.35 + k * 0.18);
          const off = Math.sin(i * 2.3 + k) * 0.08;
          const x = art.x + Math.cos(a + off) * r,
            y = art.y + Math.sin(a + off) * r;
          if (k === 0) c.moveTo(x, y);
          else c.lineTo(x, y);
        }
        c.stroke();
      }
      if (art.mastery >= PERFECT) {
        // 内叠高速三芒星 + 外圈 12 道细碎逆雷尖刺
        const innerR = art.radius * 0.5 * p;
        c.strokeStyle = hexAlpha('#ffe8b8', 0.82);
        c.lineWidth = 1.8;
        c.beginPath();
        for (let i = 0; i < 3; i++) {
          const a = (motion ? time * 1.2 : 0) + (i / 3) * TAU - Math.PI / 2;
          const x = art.x + Math.cos(a) * innerR,
            y = art.y + Math.sin(a) * innerR;
          if (i === 0) c.moveTo(x, y);
          else c.lineTo(x, y);
        }
        c.closePath();
        c.stroke();
        c.lineWidth = 1.6;
        for (let i = 0; i < 12; i++) {
          const a = (i / 12) * TAU + (motion ? -time * 0.6 : 0);
          c.beginPath();
          c.moveTo(art.x + Math.cos(a) * art.radius, art.y + Math.sin(a) * art.radius);
          c.lineTo(
            art.x + Math.cos(a) * art.radius * 1.08,
            art.y + Math.sin(a) * art.radius * 1.08,
          );
          c.stroke();
        }
      }
      break;
    }
    default:
      break;
  }
}

function drawTargetLinks(c: CanvasRenderingContext2D, game: Game, art: SectArtState) {
  const def = sectArtInfo(art.id)!;
  if (def.placement !== 'target' || art.id !== 'soul') return;
  const live = art.targets
    .map((id) => game.enemies.find((enemy) => enemy.id === id && !enemy.dead))
    .filter((e): e is NonNullable<typeof e> => !!e);
  for (let i = 0; i < live.length; i++)
    for (let j = i + 1; j < live.length; j++)
      chainLinks(c, live[i].x, live[i].y, live[j].x, live[j].y, def.color, 0.75);
  for (const e of live) chainLinks(c, game.player.x, game.player.y, e.x, e.y, def.color, 0.6);
}

function drawDevourThreads(c: CanvasRenderingContext2D, game: Game, art: SectArtState) {
  if (art.id !== 'devour') return;
  const def = sectArtInfo(art.id)!;
  let drawn = 0;
  for (const e of game.enemies) {
    if (drawn >= 14) break;
    if (e.dead || e.illusionOf !== undefined) continue;
    if (Math.hypot(e.x - art.x, e.y - art.y) > art.radius + e.radius) continue;
    drawn++;
    const strands = art.mastery >= PERFECT ? 2 : 1;
    for (let k = 0; k < strands; k++) {
      glowStroke(
        c,
        () => {
          c.beginPath();
          c.moveTo(e.x, e.y);
          c.quadraticCurveTo(
            (e.x + game.player.x) / 2 + (k ? -22 : 22),
            (e.y + game.player.y) / 2 + (k ? 22 : -22),
            game.player.x,
            game.player.y,
          );
        },
        def.color,
        1.2,
        0.5,
        '#d9fff0',
      );
    }
  }
}

function drawFinisher(
  c: CanvasRenderingContext2D,
  e: { x: number; y: number; radius: number; color: string; text?: string },
  life: number,
  maxLife: number,
  reducedMotion: boolean,
) {
  const p = 1 - life / maxLife;
  const a = life / maxLife;
  const color = e.color;
  const r = e.radius * (0.35 + p * 0.95);
  c.globalCompositeOperation = 'lighter';
  c.strokeStyle = hexAlpha(color, a * 0.85);
  c.lineWidth = 3 * (1 - p) + 0.6;
  c.beginPath();
  c.arc(e.x, e.y, r, 0, TAU);
  c.stroke();
  c.strokeStyle = hexAlpha(color, a * 0.35);
  c.lineWidth = 1;
  c.beginPath();
  c.arc(e.x, e.y, e.radius * p, 0, TAU);
  c.stroke();
  c.globalCompositeOperation = 'source-over';
  switch (e.text) {
    case 'power':
      for (let i = 0; i < 8; i++) {
        const ang = (i / 8) * TAU;
        glowStroke(
          c,
          () => {
            c.beginPath();
            c.moveTo(
              e.x + Math.cos(ang) * e.radius * (1.2 - p * 0.5),
              e.y + Math.sin(ang) * e.radius * (1.2 - p * 0.5),
            );
            c.lineTo(e.x + Math.cos(ang) * e.radius * 0.15, e.y + Math.sin(ang) * e.radius * 0.15);
          },
          color,
          2,
          a,
        );
      }
      break;
    case 'area':
      taiji(c, e.x, e.y, e.radius * p * 0.5, color, p * 2, a * 0.7);
      bagua(c, e.x, e.y, e.radius * p, color, p * 1.5, a * 0.6, 12, 6);
      break;
    case 'guard':
      c.strokeStyle = hexAlpha('#f3e6b8', a * 0.8);
      c.lineWidth = 2;
      c.beginPath();
      for (let i = 0; i <= 8; i++) {
        const ang = (i / 8) * TAU - Math.PI / 8;
        const r = e.radius * p;
        const x = e.x + Math.cos(ang) * r,
          y = e.y + Math.sin(ang) * r;
        if (i === 0) c.moveTo(x, y);
        else c.lineTo(x, y);
      }
      c.closePath();
      c.stroke();
      for (let i = 0; i < 8; i++) {
        const ang = (i / 8) * TAU - Math.PI / 8;
        c.strokeStyle = hexAlpha(color, a * 0.7);
        c.lineWidth = 1.6;
        c.beginPath();
        c.moveTo(
          e.x + Math.cos(ang) * e.radius * p * 0.6,
          e.y + Math.sin(ang) * e.radius * p * 0.6,
        );
        c.lineTo(e.x + Math.cos(ang) * e.radius * p, e.y + Math.sin(ang) * e.radius * p);
        c.stroke();
      }
      break;
    case 'duration':
      petals(c, e.x, e.y, e.radius * p, '#cfe6a0', 6, a * 0.7, 42, 92);
      break;
    case 'frenzy':
      flameWheel(c, e.x, e.y, e.radius * p, '#e6b8f0', 12, p * 6, !reducedMotion, a * 0.7);
      break;
    case 'abyss':
      cracks(c, e.x, e.y, e.radius * p, color, 6, a * 0.7);
      break;
    case 'bone':
      for (let i = 0; i < 12; i++) {
        const ang = (i / 12) * TAU;
        c.strokeStyle = hexAlpha('#fff8de', a * 0.8);
        c.lineWidth = 2;
        c.beginPath();
        c.moveTo(
          e.x + Math.cos(ang) * e.radius * p * 0.4,
          e.y + Math.sin(ang) * e.radius * p * 0.4,
        );
        c.lineTo(e.x + Math.cos(ang) * e.radius * p, e.y + Math.sin(ang) * e.radius * p);
        c.stroke();
      }
      break;
    case 'devour':
      ring(c, e.x, e.y, e.radius * p * 0.7, '#cbb6ff', 1.6, a * 0.7);
      for (let i = 0; i < 8; i++) {
        const ang = (i / 8) * TAU;
        rune(
          c,
          e.x + Math.cos(ang) * e.radius * p * 0.5,
          e.y + Math.sin(ang) * e.radius * p * 0.5,
          5,
          color,
          a,
        );
      }
      break;
    case 'curse':
      curseSeal(c, e.x, e.y - 30, 16, color, a);
      for (let i = 0; i < 7; i++) {
        const ang = (i / 7) * TAU + (reducedMotion ? 0 : p * 2);
        const x = e.x + Math.cos(ang) * e.radius;
        const y = e.y + Math.sin(ang) * e.radius;
        c.strokeStyle = hexAlpha(color, a * 0.85);
        c.lineWidth = 1.6;
        c.beginPath();
        c.moveTo(x + Math.cos(ang) * 7, y + Math.sin(ang) * 7);
        c.lineTo(x, y);
        c.lineTo(x - Math.sin(ang) * 4, y + Math.cos(ang) * 4);
        c.stroke();
      }
      break;
    case 'forbidden': {
      const half = e.radius;
      glowStroke(
        c,
        () => {
          c.beginPath();
          c.moveTo(e.x - half, e.y);
          c.lineTo(e.x + half, e.y);
        },
        '#f0c98a',
        5,
        a * 0.9,
        '#fff3d0',
      );
      glowStroke(
        c,
        () => {
          c.beginPath();
          c.moveTo(e.x, e.y - half);
          c.lineTo(e.x, e.y + half);
        },
        color,
        5,
        a * 0.9,
        '#ffe0b0',
      );
      break;
    }
    case 'soul':
      for (let i = 0; i < 8; i++) {
        const ang = (i / 8) * TAU;
        c.strokeStyle = hexAlpha(color, a * 0.8);
        c.lineWidth = 1.5;
        c.beginPath();
        c.moveTo(
          e.x + Math.cos(ang) * e.radius * p * 0.5,
          e.y + Math.sin(ang) * e.radius * p * 0.5,
        );
        c.lineTo(e.x + Math.cos(ang) * e.radius * p, e.y + Math.sin(ang) * e.radius * p);
        c.stroke();
      }
      break;
    default:
      break;
  }
}

function drawEffect(
  c: CanvasRenderingContext2D,
  e: {
    x: number;
    y: number;
    radius: number;
    color: string;
    kind: string;
    text?: string;
    x2?: number;
    y2?: number;
    life: number;
    maxLife: number;
  },
  reducedMotion: boolean,
) {
  const a = Math.max(0, Math.min(1, e.life / e.maxLife));
  const p = 1 - a;
  const color = e.color;
  switch (e.kind) {
    case 'sect-title': {
      c.globalAlpha = Math.min(1, a * 1.4);
      c.font = '600 22px "Noto Serif SC", "Songti SC", "STSong", serif';
      const w = c.measureText(e.text ?? '').width;
      c.fillStyle = '#f6e7b0';
      c.strokeStyle = '#0d201c';
      c.lineWidth = 3;
      c.strokeText(e.text ?? '', e.x, e.y);
      c.fillText(e.text ?? '', e.x, e.y);
      c.strokeStyle = hexAlpha(color, 0.85);
      c.lineWidth = 1.6;
      for (const sign of [-1, 1]) {
        const x1 = e.x + sign * (w / 2 + 10),
          x2 = e.x + sign * (w / 2 + 32);
        c.beginPath();
        c.moveTo(x1, e.y - 7);
        c.lineTo(x2, e.y - 7);
        c.stroke();
        c.fillStyle = hexAlpha('#f6e7b0', 0.9);
        c.beginPath();
        c.arc(x2, e.y - 7, 2.2, 0, TAU);
        c.fill();
      }
      c.globalAlpha = 1;
      break;
    }
    case 'sect-opening': {
      c.save();
      c.translate(e.x, e.y);
      c.scale(1, 3.2);
      const glow = c.createRadialGradient(0, 0, 4, 0, 0, 80);
      glow.addColorStop(0, hexAlpha('#fff8de', a * 0.34));
      glow.addColorStop(0.4, hexAlpha(color, a * 0.18));
      glow.addColorStop(1, hexAlpha(color, 0));
      c.fillStyle = glow;
      c.beginPath();
      c.arc(0, 0, 80, 0, TAU);
      c.fill();
      c.restore();
      c.strokeStyle = hexAlpha('#fff8de', a * 0.22);
      c.lineWidth = 1.6;
      c.beginPath();
      c.moveTo(e.x, e.y - 130);
      c.lineTo(e.x, e.y + 130);
      c.stroke();
      ring(c, e.x, e.y, e.radius * (0.2 + p * 0.8), color, 2 * (1 - p) + 0.6, a * 0.8);
      break;
    }
    case 'sect-finisher':
      drawFinisher(c, e, e.life, e.maxLife, reducedMotion);
      break;
    case 'sect-slash': {
      if (e.x2 === undefined || e.y2 === undefined) break;
      const ang = Math.atan2(e.y2 - e.y, e.x2 - e.x);
      const L = Math.hypot(e.x2 - e.x, e.y2 - e.y) * Math.min(1, p * 1.6);
      const half = e.radius;
      c.save();
      c.translate(e.x, e.y);
      c.rotate(ang);
      c.globalCompositeOperation = 'lighter';
      c.fillStyle = hexAlpha(color, a * 0.42);
      c.beginPath();
      c.moveTo(0, -half);
      c.quadraticCurveTo(L * 0.62, -half * 1.15, L, 0);
      c.quadraticCurveTo(L * 0.62, half * 1.15, 0, half);
      c.quadraticCurveTo(L * 0.3, 0, 0, -half);
      c.fill();
      c.globalCompositeOperation = 'source-over';
      glowStroke(
        c,
        () => {
          c.beginPath();
          c.moveTo(0, -half);
          c.quadraticCurveTo(L * 0.62, -half * 1.15, L, 0);
        },
        '#fff8de',
        2.4,
        a,
      );
      glowStroke(
        c,
        () => {
          c.beginPath();
          c.moveTo(0, half);
          c.quadraticCurveTo(L * 0.62, half * 1.15, L, 0);
        },
        color,
        2,
        a * 0.7,
      );
      c.restore();
      break;
    }
    case 'sect-starbeam': {
      c.globalCompositeOperation = 'lighter';
      c.strokeStyle = hexAlpha(color, a * 0.7);
      c.lineWidth = 6 * (1 - p * 0.7);
      c.beginPath();
      c.moveTo(e.x, e.y - 360);
      c.lineTo(e.x, e.y + 6);
      c.stroke();
      c.strokeStyle = hexAlpha('#fff8e6', a * 0.9);
      c.lineWidth = 2;
      c.beginPath();
      c.moveTo(e.x, e.y - 360);
      c.lineTo(e.x, e.y);
      c.stroke();
      c.globalCompositeOperation = 'source-over';
      ring(c, e.x, e.y, e.radius * p, color, 2, a * 0.7);
      sparkle(c, e.x, e.y, e.radius * 0.7, color, a);
      break;
    }
    case 'sect-thunder': {
      c.globalCompositeOperation = 'lighter';
      c.strokeStyle = hexAlpha(color, a * 0.9);
      c.lineWidth = 3;
      c.beginPath();
      c.moveTo(e.x, e.y - 360);
      for (let k = 1; k <= 8; k++) {
        const t = k / 8;
        c.lineTo(e.x + Math.sin(k * 1.7) * 16, e.y - 360 + t * 360);
      }
      c.stroke();
      c.strokeStyle = hexAlpha('#fff8e6', a * 0.95);
      c.lineWidth = 1.2;
      c.beginPath();
      c.moveTo(e.x, e.y - 360);
      for (let k = 1; k <= 8; k++) {
        const t = k / 8;
        c.lineTo(e.x + Math.sin(k * 1.7) * 16, e.y - 360 + t * 360);
      }
      c.stroke();
      c.globalCompositeOperation = 'source-over';
      ring(c, e.x, e.y, e.radius * p, color, 2, a * 0.7);
      break;
    }
    case 'sect-mirror': {
      const x2 = e.x2,
        y2 = e.y2;
      if (x2 === undefined || y2 === undefined) break;
      glowStroke(
        c,
        () => {
          c.beginPath();
          c.moveTo(e.x, e.y);
          c.lineTo(x2, y2);
        },
        '#fff8de',
        1.6,
        a * 0.9,
        '#ffffff',
      );
      const s = 8 + p * 20;
      c.strokeStyle = hexAlpha('#f4f0d8', a * 0.95);
      c.lineWidth = 1.8;
      c.beginPath();
      c.moveTo(x2, y2 - s);
      c.lineTo(x2 + s, y2);
      c.lineTo(x2, y2 + s);
      c.lineTo(x2 - s, y2);
      c.closePath();
      c.stroke();
      c.strokeStyle = hexAlpha('#ffffff', a * 0.8);
      c.lineWidth = 1;
      c.beginPath();
      c.moveTo(x2 - s * 0.8, y2);
      c.lineTo(x2 + s * 0.8, y2);
      c.moveTo(x2, y2 - s * 0.8);
      c.lineTo(x2, y2 + s * 0.8);
      c.stroke();
      break;
    }
    case 'sect-arc': {
      const x2 = e.x2,
        y2 = e.y2;
      if (x2 === undefined || y2 === undefined) break;
      const dx = x2 - e.x,
        dy = y2 - e.y;
      const len = Math.hypot(dx, dy) || 1;
      const nx = -dy / len,
        ny = dx / len;
      const mx = (e.x + x2) / 2 + nx * 18;
      const my = (e.y + y2) / 2 + ny * 18;
      const sweep = Math.min(1, p * 2.4);
      const steps = 18;
      const half = e.radius * 0.9;
      const quad = (t: number) => {
        const mt = 1 - t;
        return {
          x: mt * mt * e.x + 2 * mt * t * mx + t * t * x2,
          y: mt * mt * e.y + 2 * mt * t * my + t * t * y2,
        };
      };
      const widthAt = (t: number) =>
        half * Math.sin(Math.PI * t) * Math.sqrt(Math.max(0, 1 - t / Math.max(sweep, 1e-6)));
      c.globalCompositeOperation = 'lighter';
      c.fillStyle = hexAlpha(color, a * 0.45);
      c.beginPath();
      for (let i = 0; i <= steps; i++) {
        const t = (i / steps) * sweep;
        const q = quad(t);
        const w = widthAt(t);
        if (i === 0) c.moveTo(q.x + nx * w, q.y + ny * w);
        else c.lineTo(q.x + nx * w, q.y + ny * w);
      }
      for (let i = steps; i >= 0; i--) {
        const t = (i / steps) * sweep;
        const q = quad(t);
        const w = widthAt(t);
        c.lineTo(q.x - nx * w, q.y - ny * w);
      }
      c.closePath();
      c.fill();
      c.globalCompositeOperation = 'source-over';
      glowStroke(
        c,
        () => {
          c.beginPath();
          for (let i = 0; i <= steps; i++) {
            const q = quad((i / steps) * sweep);
            if (i === 0) c.moveTo(q.x, q.y);
            else c.lineTo(q.x, q.y);
          }
        },
        '#fff3d0',
        2.4,
        a * 0.9,
      );
      const tip = quad(sweep);
      const prev = quad(Math.max(0, sweep - 0.02));
      const ang = sweep > 0 ? Math.atan2(tip.y - prev.y, tip.x - prev.x) : Math.atan2(dy, dx);
      c.fillStyle = hexAlpha('#fff3d0', a * 0.9);
      c.beginPath();
      c.moveTo(tip.x + Math.cos(ang) * 8, tip.y + Math.sin(ang) * 8);
      c.lineTo(tip.x + Math.cos(ang + 2.4) * 5, tip.y + Math.sin(ang + 2.4) * 5);
      c.lineTo(tip.x + Math.cos(ang - 2.4) * 5, tip.y + Math.sin(ang - 2.4) * 5);
      c.closePath();
      c.fill();
      break;
    }
    case 'sect-chain': {
      const x2 = e.x2,
        y2 = e.y2;
      if (x2 === undefined || y2 === undefined) break;
      glowStroke(
        c,
        () => {
          c.beginPath();
          c.moveTo(e.x, e.y);
          const dx = x2 - e.x,
            dy = y2 - e.y;
          const len = Math.hypot(dx, dy) || 1;
          const nx = -dy / len,
            ny = dx / len;
          for (let k = 1; k <= 6; k++) {
            const t = k / 6;
            const off = k === 6 ? 0 : Math.sin(k * 1.9) * 10;
            c.lineTo(e.x + dx * t + nx * off, e.y + dy * t + ny * off);
          }
        },
        color,
        1.6,
        a * 0.85,
        '#e8d9ff',
      );
      break;
    }
    case 'sect-shuttle': {
      if (e.x2 === undefined || e.y2 === undefined) break;
      const hx = e.x + (e.x2 - e.x) * p,
        hy = e.y + (e.y2 - e.y) * p;
      c.strokeStyle = hexAlpha(color, a * 0.7);
      c.lineWidth = 3;
      c.beginPath();
      c.moveTo(e.x, e.y);
      c.lineTo(hx, hy);
      c.stroke();
      c.fillStyle = hexAlpha('#eafff4', a);
      c.beginPath();
      c.arc(hx, hy, 3.6, 0, TAU);
      c.fill();
      break;
    }
    case 'sect-spear': {
      if (e.x2 === undefined || e.y2 === undefined) break;
      const hx = e.x + (e.x2 - e.x) * p,
        hy = e.y + (e.y2 - e.y) * p;
      c.strokeStyle = hexAlpha(color, a * 0.65);
      c.lineWidth = 2;
      c.beginPath();
      c.moveTo(e.x, e.y);
      c.lineTo(hx, hy);
      c.stroke();
      const ang = Math.atan2(e.y2 - e.y, e.x2 - e.x);
      c.fillStyle = hexAlpha('#ffffff', a);
      c.beginPath();
      c.moveTo(hx + Math.cos(ang) * 9, hy + Math.sin(ang) * 9);
      c.lineTo(hx + Math.cos(ang + 2.3) * 5, hy + Math.sin(ang + 2.3) * 5);
      c.lineTo(hx + Math.cos(ang - 2.3) * 5, hy + Math.sin(ang - 2.3) * 5);
      c.closePath();
      c.fill();
      break;
    }
    default:
      break;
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
    if (art.id === 'spirit')
      starPlatform(
        c,
        game.player.x,
        game.player.y,
        sectArtInfo(art.id)!.color,
        !reducedMotion ? time * 0.6 : 0,
        art.mastery >= PERFECT,
      );
    if (art.id === 'curse')
      drawCurseWheel(c, game.player.x, game.player.y, art, time, !reducedMotion);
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
    if (e.kind.startsWith('sect-')) drawEffect(c, e, reducedMotion);
  }
  if (art && art.activeLeft > 0) {
    const def = sectArtInfo(art.id)!;
    if (art.id === 'crit' || art.id === 'curse' || art.id === 'soul') {
      for (const id of art.targets) {
        const e = game.enemies.find((enemy) => enemy.id === id && !enemy.dead);
        if (!e) continue;
        if (art.id === 'crit') {
          octagon(c, e.x, e.y, e.radius + 18, reducedMotion ? 0 : time * 0.4, '#f4f0d8', 0.95);
          if (art.mastery >= PERFECT)
            octagon(c, e.x, e.y, e.radius + 28, reducedMotion ? 0 : -time * 0.4, '#d9cfae', 0.6);
          c.strokeStyle = hexAlpha('#fff8de', 0.9);
          c.lineWidth = 1.2;
          for (let k = 0; k < 4; k++) {
            const a = (k / 4) * TAU + Math.PI / 4;
            const r0 = e.radius + 14,
              r1 = e.radius + 30;
            c.beginPath();
            c.moveTo(e.x + Math.cos(a) * r0, e.y + Math.sin(a) * r0);
            c.lineTo(e.x + Math.cos(a) * r1, e.y + Math.sin(a) * r1);
            c.stroke();
          }
        } else if (art.id === 'curse') {
          curseSeal(c, e.x, e.y - 34, 16, def.color, 0.95);
          const phase = reducedMotion ? 0.5 : (time * 0.8) % 1;
          ring(c, e.x, e.y, e.radius + 6 + phase * 22, def.color, 1.6, 0.75 * (1 - phase));
          if (art.mastery >= PERFECT)
            for (let k = 0; k < 7; k++) {
              const a = (k / 7) * TAU + (reducedMotion ? 0 : time * 0.3);
              sparkle(c, e.x + Math.cos(a) * 20, e.y - 32 + Math.sin(a) * 20, 5, def.color, 0.9);
            }
        } else {
          ring(c, e.x, e.y, e.radius + 8, def.color, 1.6, 0.95);
          ring(c, e.x, e.y, e.radius + 16, def.color, 1, 0.6);
          if (art.mastery >= PERFECT) {
            // 10 阶锁环符光：四枚幽青符印绕目标旋转。
            for (let k = 0; k < 4; k++) {
              const a = (k / 4) * TAU + (reducedMotion ? 0 : time * 0.6);
              rune(
                c,
                e.x + Math.cos(a) * (e.radius + 24),
                e.y + Math.sin(a) * (e.radius + 24),
                5,
                '#bfeee0',
                0.85,
              );
            }
            ring(c, e.x, e.y, e.radius + 24, def.color, 1, 0.35);
          }
        }
      }
    }
  }
  c.restore();
}
