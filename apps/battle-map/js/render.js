/* Battle Map: drawing.
 *
 * Terrain is drawn once into an offscreen "world" canvas at a fixed number
 * of pixels per square, and only the squares that change are redrawn. Every
 * texture is seeded from the square's position, so a square looks the same
 * however many times it is redrawn, on screen or in an export.
 *
 * Structures, labels and the grid are vector drawings done on top for every
 * frame, so they stay sharp at any zoom.
 */

import { tokenTag } from './tokens.js';
import { TERRAINS, bleedsOnto } from './terrain.js';
import { drawOrder, wallThickness, handles, structureBounds } from './map.js';

/* ---------- seeded randomness ---------- */

export function hash(x, y, k = 0) {
  let h = (x * 374761393 + y * 668265263 + k * 2147483647) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

function rng(x, y, k = 0) {
  let s = Math.floor(hash(x, y, k) * 4294967296) || 1;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/* Smooth value noise in [0,1), for gentle large blotches of colour. */
function noise(x, y) {
  const xi = Math.floor(x), yi = Math.floor(y);
  const fx = x - xi, fy = y - yi;
  const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
  const a = hash(xi, yi, 7), b = hash(xi + 1, yi, 7), c = hash(xi, yi + 1, 7), d = hash(xi + 1, yi + 1, 7);
  return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
}

/* Pixels per square for the world canvas: as sharp as possible while
 * keeping the canvas under the size phones allow. */
export function worldCellPx(w, h) {
  return Math.max(16, Math.min(64, Math.floor(Math.sqrt(8e6 / (w * h)))));
}

/* ---------- terrain ---------- */

const T = (m, x, y) => (x >= 0 && y >= 0 && x < m.w && y < m.h ? m.cells[y * m.w + x] : -1);

function drawBase(ctx, m, x, y, px) {
  const t = TERRAINS[T(m, x, y)];
  const ox = x * px, oy = y * px;
  ctx.fillStyle = t.base;
  ctx.fillRect(ox, oy, px + 0.5, px + 0.5);
  if (t.bleed == null) return;
  const n = noise(x * 0.32, y * 0.32) - 0.5;
  ctx.globalAlpha = Math.min(0.45, Math.abs(n) * 0.9);
  ctx.fillStyle = n > 0 ? t.light : t.dark;
  ctx.fillRect(ox, oy, px + 0.5, px + 0.5);
  ctx.globalAlpha = 1;
}

const SIDES = [[0, -1], [1, 0], [0, 1], [-1, 0]];

/* Where a stronger terrain meets this square, let it spill over the edge
 * in a few soft lumps. */
function drawBleed(ctx, m, x, y, px) {
  const here = T(m, x, y);
  for (let s = 0; s < 4; s++) {
    const [dx, dy] = SIDES[s];
    const there = T(m, x + dx, y + dy);
    if (there < 0 || !bleedsOnto(there, here)) continue;
    // Seed on the shared edge so both sides agree.
    const ex = dx > 0 ? x + 1 : x, ey = dy > 0 ? y + 1 : y;
    const r = rng(ex * 2 + (dx !== 0 ? 1 : 0), ey * 2, 3);
    ctx.fillStyle = TERRAINS[there].base;
    ctx.beginPath();
    const lumps = 4;
    for (let i = 0; i < lumps; i++) {
      const along = (i + 0.2 + r() * 0.6) / lumps;
      const depth = 0.04 + r() * 0.12;
      const rad = (0.1 + r() * 0.13) * px;
      let cx, cy;
      if (dx === 0) { cx = (x + along) * px; cy = (dy < 0 ? y + depth : y + 1 - depth) * px; }
      else { cy = (y + along) * px; cx = (dx < 0 ? x + depth : x + 1 - depth) * px; }
      ctx.moveTo(cx + rad, cy);
      ctx.arc(cx, cy, rad, 0, Math.PI * 2);
    }
    ctx.fill();
    // Fill the strip right at the edge so the lumps join the neighbour.
    const strip = px * 0.05;
    if (dx === 0) ctx.fillRect(x * px, dy < 0 ? y * px : (y + 1) * px - strip, px, strip);
    else ctx.fillRect(dx < 0 ? x * px : (x + 1) * px - strip, y * px, strip, px);
  }
}

function tuft(ctx, x, y, s) {
  ctx.moveTo(x - s, y - s * 1.3); ctx.lineTo(x, y);
  ctx.lineTo(x + s * 0.2, y - s * 1.6); ctx.moveTo(x, y);
  ctx.lineTo(x + s, y - s * 1.2);
}

function drawDecor(ctx, m, x, y, px) {
  const id = T(m, x, y);
  const t = TERRAINS[id];
  const r = rng(x, y, id + 11);
  const ox = x * px, oy = y * px;
  const P = (fx, fy) => [ox + fx * px, oy + fy * px];
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  switch (t.style) {
    case 'grass': {
      ctx.strokeStyle = t.dark;
      ctx.lineWidth = Math.max(1, px * 0.03);
      ctx.beginPath();
      const n = 2 + Math.floor(r() * 3);
      for (let i = 0; i < n; i++) { const [a, b] = P(0.1 + r() * 0.8, 0.15 + r() * 0.8); tuft(ctx, a, b, px * 0.06); }
      ctx.stroke();
      if (r() < 0.07) {
        const [a, b] = P(0.2 + r() * 0.6, 0.2 + r() * 0.6);
        ctx.fillStyle = r() < 0.5 ? '#f4eba0' : '#f6f2ee';
        ctx.beginPath(); ctx.arc(a, b, px * 0.035, 0, 7); ctx.fill();
      }
      break;
    }
    case 'forest': {
      const n = 3 + Math.floor(r() * 2);
      for (let i = 0; i < n; i++) {
        const [a, b] = P(0.15 + r() * 0.7, 0.15 + r() * 0.7);
        const rad = px * (0.24 + r() * 0.14);
        ctx.fillStyle = 'rgba(0,0,0,0.28)';
        ctx.beginPath(); ctx.arc(a + rad * 0.18, b + rad * 0.22, rad, 0, 7); ctx.fill();
        ctx.fillStyle = r() < 0.5 ? t.base : '#355f25';
        ctx.strokeStyle = '#132810';
        ctx.lineWidth = Math.max(1, px * 0.035);
        ctx.beginPath(); ctx.arc(a, b, rad, 0, 7); ctx.fill(); ctx.stroke();
        ctx.fillStyle = t.light;
        ctx.globalAlpha = 0.55;
        ctx.beginPath(); ctx.arc(a - rad * 0.3, b - rad * 0.3, rad * 0.45, 0, 7); ctx.fill();
        ctx.globalAlpha = 1;
        ctx.fillStyle = '#142a10';
        for (let k = 0; k < 3; k++) {
          ctx.beginPath(); ctx.arc(a + (r() - 0.5) * rad, b + (r() - 0.3) * rad, rad * 0.09, 0, 7); ctx.fill();
        }
      }
      break;
    }
    case 'dirt':
    case 'sand': {
      const n = t.style === 'sand' ? 7 : 5;
      for (let i = 0; i < n; i++) {
        const [a, b] = P(r(), r());
        ctx.fillStyle = r() < 0.6 ? t.dark : t.light;
        ctx.beginPath();
        ctx.ellipse(a, b, px * (0.015 + r() * 0.03), px * (0.012 + r() * 0.02), r() * 3, 0, 7);
        ctx.fill();
      }
      if (t.style === 'sand' && r() < 0.5) {
        ctx.strokeStyle = t.light; ctx.lineWidth = Math.max(1, px * 0.025);
        const [a, b] = P(0.2 + r() * 0.3, 0.3 + r() * 0.4);
        ctx.beginPath(); ctx.moveTo(a, b); ctx.quadraticCurveTo(a + px * 0.15, b - px * 0.08, a + px * 0.35, b); ctx.stroke();
      }
      break;
    }
    case 'mud': {
      const n = 1 + Math.floor(r() * 2);
      for (let i = 0; i < n; i++) {
        const [a, b] = P(0.2 + r() * 0.6, 0.2 + r() * 0.6);
        const rw = px * (0.12 + r() * 0.14), rh = rw * (0.5 + r() * 0.3);
        ctx.fillStyle = t.dark;
        ctx.beginPath(); ctx.ellipse(a, b, rw, rh, r() * 3, 0, 7); ctx.fill();
        ctx.strokeStyle = 'rgba(200,190,160,0.45)'; ctx.lineWidth = Math.max(1, px * 0.02);
        ctx.beginPath(); ctx.ellipse(a - rw * 0.15, b - rh * 0.2, rw * 0.5, rh * 0.35, 0, Math.PI * 1.1, Math.PI * 1.7); ctx.stroke();
      }
      ctx.strokeStyle = t.light; ctx.lineWidth = Math.max(1, px * 0.02);
      ctx.beginPath();
      for (let i = 0; i < 2; i++) { const [a, b] = P(r(), r()); ctx.moveTo(a, b); ctx.lineTo(a + px * 0.15, b + px * (r() - 0.5) * 0.1); }
      ctx.stroke();
      break;
    }
    case 'hill': {
      const [a, b] = P(0.3 + r() * 0.4, 0.35 + r() * 0.35);
      const rad = px * (0.28 + r() * 0.12);
      ctx.lineWidth = Math.max(1, px * 0.05);
      ctx.strokeStyle = t.dark;
      ctx.beginPath(); ctx.arc(a, b, rad, -0.2, Math.PI + 0.2); ctx.stroke();
      ctx.strokeStyle = t.light;
      ctx.beginPath(); ctx.arc(a, b, rad, Math.PI + 0.3, Math.PI * 2 - 0.3); ctx.stroke();
      ctx.strokeStyle = t.dark; ctx.lineWidth = Math.max(1, px * 0.025);
      ctx.beginPath(); ctx.arc(a, b, rad * 0.55, 0.1, Math.PI - 0.1); ctx.stroke();
      break;
    }
    case 'mountain': {
      const n = r() < 0.5 ? 1 : 2;
      for (let i = 0; i < n; i++) {
        const cx = ox + px * (n === 1 ? 0.5 : 0.28 + i * 0.44) + (r() - 0.5) * px * 0.15;
        const base = oy + px * (0.82 + r() * 0.12);
        const hw = px * (n === 1 ? 0.42 : 0.3) * (0.85 + r() * 0.3);
        const top = base - hw * (1.2 + r() * 0.5);
        const tx = cx + (r() - 0.5) * hw * 0.3;
        ctx.fillStyle = 'rgba(0,0,0,0.25)';
        ctx.beginPath(); ctx.moveTo(tx, top); ctx.lineTo(cx + hw * 1.25, base + px * 0.06); ctx.lineTo(cx - hw * 0.8, base + px * 0.06); ctx.fill();
        ctx.fillStyle = t.light;
        ctx.beginPath(); ctx.moveTo(tx, top); ctx.lineTo(cx - hw, base); ctx.lineTo(tx + hw * 0.08, base); ctx.fill();
        ctx.fillStyle = t.dark;
        ctx.beginPath(); ctx.moveTo(tx, top); ctx.lineTo(tx + hw * 0.08, base); ctx.lineTo(cx + hw, base); ctx.fill();
        ctx.fillStyle = '#f4f6f8';
        const sh = (base - top) * 0.28;
        ctx.beginPath(); ctx.moveTo(tx, top);
        ctx.lineTo(tx - sh * 0.55, top + sh); ctx.lineTo(tx - sh * 0.15, top + sh * 0.75);
        ctx.lineTo(tx + sh * 0.1, top + sh * 1.05); ctx.lineTo(tx + sh * 0.5, top + sh * 0.9); ctx.fill();
        ctx.strokeStyle = '#3b3b36'; ctx.lineWidth = Math.max(1, px * 0.03);
        ctx.beginPath(); ctx.moveTo(cx - hw, base); ctx.lineTo(tx, top); ctx.lineTo(cx + hw, base); ctx.stroke();
      }
      break;
    }
    case 'swamp': {
      if (r() < 0.7) {
        const [a, b] = P(0.25 + r() * 0.5, 0.25 + r() * 0.5);
        ctx.fillStyle = '#5b7d6a';
        ctx.beginPath(); ctx.ellipse(a, b, px * (0.15 + r() * 0.12), px * (0.08 + r() * 0.06), r() * 3, 0, 7); ctx.fill();
      }
      ctx.strokeStyle = '#3f5a2c'; ctx.lineWidth = Math.max(1, px * 0.028);
      ctx.beginPath();
      const n = 1 + Math.floor(r() * 2);
      for (let i = 0; i < n; i++) {
        const [a, b] = P(0.15 + r() * 0.7, 0.3 + r() * 0.6);
        for (let k = -1; k <= 1; k++) { ctx.moveTo(a + k * px * 0.03, b); ctx.lineTo(a + k * px * 0.06, b - px * (0.14 + r() * 0.08)); }
      }
      ctx.stroke();
      break;
    }
    case 'water': {
      const deep = id === 9;
      ctx.strokeStyle = deep ? 'rgba(160,200,235,0.45)' : 'rgba(225,245,255,0.6)';
      ctx.lineWidth = Math.max(1, px * 0.03);
      ctx.beginPath();
      const n = deep ? 1 + Math.floor(r() * 2) : 2;
      for (let i = 0; i < n; i++) {
        const [a, b] = P(0.1 + r() * 0.55, 0.15 + r() * 0.7);
        const w = px * 0.13;
        ctx.moveTo(a, b);
        ctx.quadraticCurveTo(a + w * 0.5, b - w * 0.45, a + w, b);
        ctx.quadraticCurveTo(a + w * 1.5, b + w * 0.45, a + w * 2, b);
      }
      ctx.stroke();
      break;
    }
    case 'snow': {
      ctx.fillStyle = t.dark;
      for (let i = 0; i < 3; i++) { const [a, b] = P(r(), r()); ctx.beginPath(); ctx.arc(a, b, px * 0.02, 0, 7); ctx.fill(); }
      if (r() < 0.45) {
        ctx.strokeStyle = t.dark; ctx.lineWidth = Math.max(1, px * 0.025);
        const [a, b] = P(0.15 + r() * 0.4, 0.3 + r() * 0.5);
        ctx.beginPath(); ctx.moveTo(a, b); ctx.quadraticCurveTo(a + px * 0.2, b - px * 0.1, a + px * 0.4, b + px * 0.02); ctx.stroke();
      }
      break;
    }
    case 'lava': {
      ctx.fillStyle = t.dark;
      for (let i = 0; i < 3; i++) {
        const [a, b] = P(r(), r());
        ctx.beginPath(); ctx.ellipse(a, b, px * (0.12 + r() * 0.12), px * (0.08 + r() * 0.08), r() * 3, 0, 7); ctx.fill();
      }
      ctx.strokeStyle = t.light; ctx.lineWidth = Math.max(1, px * 0.035);
      ctx.beginPath();
      let [a, b] = P(r(), r());
      ctx.moveTo(a, b);
      for (let i = 0; i < 3; i++) { a += (r() - 0.5) * px * 0.4; b += (r() - 0.5) * px * 0.4; ctx.lineTo(a, b); }
      ctx.stroke();
      break;
    }
    case 'flagstone': {
      ctx.strokeStyle = t.dark; ctx.lineWidth = Math.max(1, px * 0.03);
      const split = 0.35 + r() * 0.3;
      const vertical = (x + y) % 2 === 0;
      ctx.fillStyle = r() < 0.5 ? t.light : t.dark;
      ctx.globalAlpha = 0.25;
      if (vertical) ctx.fillRect(ox, oy, px * split, px); else ctx.fillRect(ox, oy, px, px * split);
      ctx.globalAlpha = 1;
      ctx.beginPath();
      ctx.rect(ox + 0.5, oy + 0.5, px - 1, px - 1);
      if (vertical) { ctx.moveTo(ox + px * split, oy); ctx.lineTo(ox + px * split, oy + px); }
      else { ctx.moveTo(ox, oy + px * split); ctx.lineTo(ox + px, oy + px * split); }
      ctx.stroke();
      break;
    }
    case 'planks': {
      ctx.strokeStyle = t.dark; ctx.lineWidth = Math.max(1, px * 0.025);
      ctx.beginPath();
      for (let i = 0; i <= 3; i++) { const yy = oy + (px * i) / 3; ctx.moveTo(ox, yy); ctx.lineTo(ox + px, yy); }
      for (let i = 0; i < 3; i++) {
        const seam = ox + px * hash(x, y * 3 + i, 5);
        const yy = oy + (px * i) / 3;
        ctx.moveTo(seam, yy); ctx.lineTo(seam, yy + px / 3);
      }
      ctx.stroke();
      ctx.fillStyle = t.light; ctx.globalAlpha = 0.3;
      ctx.fillRect(ox, oy + (px * Math.floor(r() * 3)) / 3, px, px / 3);
      ctx.globalAlpha = 1;
      break;
    }
  }
}

/* Draw the terrain for a block of squares (or the whole map) onto ctx at px
 * pixels per square. Squares just outside the block are drawn too, clipped,
 * so lumps and trees that spill across the edge stay continuous. */
export function renderTerrain(ctx, m, px, rect = null) {
  const r = rect || { x0: 0, y0: 0, x1: m.w - 1, y1: m.h - 1 };
  const clip = { x0: Math.max(0, r.x0 - 1), y0: Math.max(0, r.y0 - 1), x1: Math.min(m.w - 1, r.x1 + 1), y1: Math.min(m.h - 1, r.y1 + 1) };
  const ex = { x0: Math.max(0, clip.x0 - 2), y0: Math.max(0, clip.y0 - 2), x1: Math.min(m.w - 1, clip.x1 + 2), y1: Math.min(m.h - 1, clip.y1 + 2) };
  ctx.save();
  ctx.beginPath();
  ctx.rect(clip.x0 * px, clip.y0 * px, (clip.x1 - clip.x0 + 1) * px, (clip.y1 - clip.y0 + 1) * px);
  ctx.clip();
  for (let y = ex.y0; y <= ex.y1; y++) for (let x = ex.x0; x <= ex.x1; x++) drawBase(ctx, m, x, y, px);
  for (let y = ex.y0; y <= ex.y1; y++) for (let x = ex.x0; x <= ex.x1; x++) drawBleed(ctx, m, x, y, px);
  for (let y = ex.y0; y <= ex.y1; y++) for (let x = ex.x0; x <= ex.x1; x++) drawDecor(ctx, m, x, y, px);
  ctx.restore();
}

/* A small preview of a terrain for the palette. */
export function drawSwatch(ctx, id, size) {
  const m = { w: 2, h: 2, cells: new Uint8Array([id, id, id, id]) };
  renderTerrain(ctx, m, size / 2);
}

/* ---------- grid ---------- */

/* view: { s: pixels per square, ox, oy: pixel position of the map's corner } */
export function drawGrid(ctx, m, view, lineWidth = 1, color = 'rgba(0,0,0,0.3)') {
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.strokeStyle = color;
  ctx.lineWidth = lineWidth;
  ctx.beginPath();
  const W = m.w * view.s, H = m.h * view.s;
  const half = lineWidth % 2 ? 0.5 : 0;
  for (let x = 0; x <= m.w; x++) { const X = Math.round(view.ox + x * view.s) + half; ctx.moveTo(X, view.oy); ctx.lineTo(X, view.oy + H); }
  for (let y = 0; y <= m.h; y++) { const Y = Math.round(view.oy + y * view.s) + half; ctx.moveTo(view.ox, Y); ctx.lineTo(view.ox + W, Y); }
  ctx.stroke();
  ctx.restore();
}

/* ---------- structures ---------- */

const ROOFS = {
  wood:   { top: '#a3623d', left: '#8f5232', bottom: '#6e3a22', right: '#5e311d', edge: '#331a0e', line: 'rgba(40,18,8,0.35)' },
  stone:  { top: '#8b93a0', left: '#78808d', bottom: '#5c636e', right: '#4f5560', edge: '#262a30', line: 'rgba(20,24,30,0.35)' },
  thatch: { top: '#dcb860', left: '#c9a44c', bottom: '#a8853a', right: '#977632', edge: '#5a4418', line: 'rgba(90,60,20,0.45)' },
  tent:   { top: '#efe7d4', left: '#e0d6c0', bottom: '#c9bda4', right: '#b9ad94', edge: '#6e3a2e', line: 'rgba(170,60,50,0.55)' },
};

function setView(ctx, view) { ctx.setTransform(view.s, 0, 0, view.s, view.ox, view.oy); }

function poly(ctx, pts) {
  ctx.beginPath();
  ctx.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
  ctx.closePath();
}

function drawBuilding(ctx, s) {
  const c = ROOFS[s.material] || ROOFS.wood;
  const { x, y, w, h } = s;
  ctx.fillStyle = 'rgba(0,0,0,0.3)';
  ctx.fillRect(x + 0.12, y + 0.15, w, h);
  // A hip roof seen from above: four faces meeting at a ridge.
  const horiz = w >= h;
  const d = (horiz ? h : w) / 2;
  const cx = x + w / 2, cy = y + h / 2;
  const p1 = horiz ? [x + d, cy] : [cx, y + d];
  const p2 = horiz ? [x + w - d, cy] : [cx, y + h - d];
  const A = [x, y], B = [x + w, y], C = [x + w, y + h], D = [x, y + h];
  const faces = horiz
    ? [[[A, B, p2, p1], c.top], [[D, C, p2, p1], c.bottom], [[A, D, p1], c.left], [[B, C, p2], c.right]]
    : [[[A, D, p2, p1], c.left], [[B, C, p2, p1], c.right], [[A, B, p1], c.top], [[D, C, p2], c.bottom]];
  ctx.lineJoin = 'round';
  for (const [pts, fill] of faces) { poly(ctx, pts); ctx.fillStyle = fill; ctx.fill(); }
  // Shingle or thatch lines running along the roof.
  ctx.save();
  poly(ctx, [A, B, C, D]); ctx.clip();
  ctx.strokeStyle = c.line; ctx.lineWidth = s.material === 'tent' ? 0.08 : 0.025;
  ctx.beginPath();
  const step = s.material === 'tent' ? 0.5 : 0.22;
  if (horiz) for (let yy = y + step; yy < y + h; yy += step) { ctx.moveTo(x, yy); ctx.lineTo(x + w, yy); }
  else for (let xx = x + step; xx < x + w; xx += step) { ctx.moveTo(xx, y); ctx.lineTo(xx, y + h); }
  ctx.stroke();
  ctx.restore();
  ctx.strokeStyle = c.edge; ctx.lineWidth = 0.05;
  ctx.beginPath();
  ctx.moveTo(A[0], A[1]); ctx.lineTo(p1[0], p1[1]); ctx.lineTo(D[0], D[1]);
  ctx.moveTo(B[0], B[1]); ctx.lineTo(p2[0], p2[1]); ctx.lineTo(C[0], C[1]);
  ctx.moveTo(p1[0], p1[1]); ctx.lineTo(p2[0], p2[1]);
  ctx.stroke();
  ctx.lineWidth = 0.07;
  poly(ctx, [A, B, C, D]); ctx.stroke();
}

function drawTower(ctx, s) {
  const stone = s.material !== 'wood';
  const { x, y, r } = s;
  ctx.fillStyle = 'rgba(0,0,0,0.32)';
  ctx.beginPath(); ctx.arc(x + 0.12, y + 0.15, r, 0, 7); ctx.fill();
  ctx.fillStyle = stone ? '#a19d93' : '#9c6b3c';
  ctx.strokeStyle = stone ? '#34312c' : '#3d2513';
  ctx.lineWidth = 0.07;
  ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill(); ctx.stroke();
  // Battlements: blocks around the rim, then the floor inside.
  const inner = r - Math.min(0.28, r * 0.3);
  const n = Math.max(8, Math.round((Math.PI * 2 * r) / 0.42));
  ctx.fillStyle = stone ? '#bab6ab' : '#b47e4a';
  for (let i = 0; i < n; i += 2) {
    const a0 = (i / n) * Math.PI * 2, a1 = ((i + 1) / n) * Math.PI * 2;
    ctx.beginPath(); ctx.arc(x, y, r, a0, a1); ctx.arc(x, y, inner, a1, a0, true); ctx.closePath(); ctx.fill();
  }
  ctx.fillStyle = stone ? '#7f7b72' : '#7a5230';
  ctx.beginPath(); ctx.arc(x, y, inner, 0, 7); ctx.fill(); ctx.stroke();
  if (!stone) {
    ctx.strokeStyle = 'rgba(50,28,12,0.5)'; ctx.lineWidth = 0.025;
    ctx.save(); ctx.beginPath(); ctx.arc(x, y, inner, 0, 7); ctx.clip();
    ctx.beginPath();
    for (let yy = y - inner; yy < y + inner; yy += 0.2) { ctx.moveTo(x - inner, yy); ctx.lineTo(x + inner, yy); }
    ctx.stroke(); ctx.restore();
  }
}

function drawWall(ctx, s) {
  const th = wallThickness(s);
  const stone = s.material !== 'wood';
  ctx.lineCap = stone ? 'square' : 'round';
  ctx.setLineDash([]);
  ctx.strokeStyle = 'rgba(0,0,0,0.3)'; ctx.lineWidth = th;
  ctx.beginPath(); ctx.moveTo(s.x1 + 0.1, s.y1 + 0.13); ctx.lineTo(s.x2 + 0.1, s.y2 + 0.13); ctx.stroke();
  ctx.strokeStyle = stone ? '#34312c' : '#3d2513'; ctx.lineWidth = th + 0.1;
  ctx.beginPath(); ctx.moveTo(s.x1, s.y1); ctx.lineTo(s.x2, s.y2); ctx.stroke();
  ctx.strokeStyle = stone ? '#aaa59a' : '#8e5d31'; ctx.lineWidth = th;
  ctx.stroke();
  // Seams across the wall: stone blocks or palisade logs.
  ctx.lineCap = 'butt';
  ctx.strokeStyle = stone ? 'rgba(50,46,40,0.55)' : 'rgba(50,28,12,0.6)';
  ctx.setLineDash(stone ? [0.05, 0.4] : [0.04, 0.2]);
  ctx.lineWidth = th;
  ctx.stroke();
  ctx.setLineDash([]);
  if (stone) {
    ctx.strokeStyle = 'rgba(255,255,255,0.18)'; ctx.lineWidth = th * 0.25;
    ctx.stroke();
  }
}

/* Text drawn in screen pixels with a light halo so it reads on any ground. */
function drawText(ctx, view, text, x, y, sizeSquares, opts = {}) {
  if (!text) return;
  const px = sizeSquares * view.s;
  if (px < 5) return;
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.font = `${opts.italic ? 'italic ' : ''}700 ${px.toFixed(1)}px "Alegreya SC", Georgia, serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.lineWidth = Math.max(2, px * 0.22);
  ctx.strokeStyle = opts.halo || 'rgba(250,244,228,0.92)';
  const X = view.ox + x * view.s, Y = view.oy + y * view.s;
  ctx.strokeText(text, X, Y);
  ctx.fillStyle = opts.color || '#2a1d12';
  ctx.fillText(text, X, Y);
  ctx.restore();
}

function labelFor(s, view, ctx) {
  if (s.kind === 'building') drawText(ctx, view, s.label, s.x + s.w / 2, s.y + s.h / 2, Math.max(0.32, Math.min(0.6, Math.min(s.w, s.h) * 0.3)));
  else if (s.kind === 'tower') drawText(ctx, view, s.label, s.x, s.y, Math.max(0.3, Math.min(0.55, s.r * 0.4)));
  else if (s.kind === 'wall') drawText(ctx, view, s.label, (s.x1 + s.x2) / 2, (s.y1 + s.y2) / 2 - 0.55, 0.4);
  else drawText(ctx, view, s.label, s.x, s.y, s.size);
}

export function drawStructure(ctx, view, s) {
  ctx.save();
  setView(ctx, view);
  if (s.kind === 'building') drawBuilding(ctx, s);
  else if (s.kind === 'tower') drawTower(ctx, s);
  else if (s.kind === 'wall') drawWall(ctx, s);
  ctx.restore();
}

/* All structures in layer order, then all their labels on top. */
export function drawStructures(ctx, view, structures, opts = {}) {
  const list = drawOrder(structures);
  for (const s of list) drawStructure(ctx, view, s);
  if (opts.labels !== false) for (const s of list) labelFor(s, view, ctx);
}

export function drawGhost(ctx, view, s) {
  ctx.save();
  ctx.globalAlpha = 0.65;
  drawStructure(ctx, view, s);
  labelFor(s, view, ctx);
  ctx.restore();
}

/* Dashed box and drag handles for the selected structure. hr is the handle
 * radius in pixels. */
export function drawSelection(ctx, view, s, hr) {
  const b = structureBounds(s);
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  const X = (v) => view.ox + v * view.s, Y = (v) => view.oy + v * view.s;
  ctx.strokeStyle = '#ffd35c';
  ctx.lineWidth = Math.max(1.5, hr * 0.25);
  ctx.setLineDash([hr * 0.8, hr * 0.5]);
  const pad = hr * 0.5;
  ctx.strokeRect(X(b.x0) - pad, Y(b.y0) - pad, X(b.x1) - X(b.x0) + pad * 2, Y(b.y1) - Y(b.y0) + pad * 2);
  ctx.setLineDash([]);
  for (const h of handles(s)) {
    ctx.fillStyle = '#ffd35c'; ctx.strokeStyle = '#2a1d12'; ctx.lineWidth = Math.max(1.5, hr * 0.2);
    ctx.beginPath(); ctx.arc(X(h.x), Y(h.y), hr, 0, 7); ctx.fill(); ctx.stroke();
  }
  ctx.restore();
}

/* A terrain rectangle being dragged out. */
export function drawRectPreview(ctx, view, x0, y0, x1, y1, color) {
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  const ax = Math.min(x0, x1), ay = Math.min(y0, y1), bx = Math.max(x0, x1) + 1, by = Math.max(y0, y1) + 1;
  ctx.fillStyle = color; ctx.globalAlpha = 0.5;
  ctx.fillRect(view.ox + ax * view.s, view.oy + ay * view.s, (bx - ax) * view.s, (by - ay) * view.s);
  ctx.globalAlpha = 1; ctx.strokeStyle = '#ffd35c'; ctx.lineWidth = 2;
  ctx.strokeRect(view.ox + ax * view.s, view.oy + ay * view.s, (bx - ax) * view.s, (by - ay) * view.s);
  ctx.restore();
}

/* ---------- tokens ---------- */

const RIMS = { hero: '#ffe08a', foe: '#2a0d0a', npc: '#f1efe8' };

/* One token disc with its short tag, its top-left square at (t.x, t.y). */
export function drawToken(ctx, view, t, { alpha = 1, selected = false } = {}) {
  const d = t.size * view.s, r = d * 0.42;
  const cx = view.ox + (t.x + t.size / 2) * view.s, cy = view.oy + (t.y + t.size / 2) * view.s;
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = alpha;
  ctx.beginPath(); ctx.arc(cx + r * 0.06, cy + r * 0.14, r * 1.06, 0, 7);
  ctx.fillStyle = 'rgba(0,0,0,0.45)'; ctx.fill();
  if (selected) {
    ctx.beginPath(); ctx.arc(cx, cy, r * 1.17, 0, 7);
    ctx.fillStyle = '#ffd35c'; ctx.fill();
  }
  ctx.beginPath(); ctx.arc(cx, cy, r, 0, 7);
  ctx.fillStyle = t.color; ctx.fill();
  ctx.lineWidth = Math.max(1, r * 0.16); ctx.strokeStyle = RIMS[t.side];
  ctx.beginPath(); ctx.arc(cx, cy, r * 0.92, 0, 7); ctx.stroke();
  const tag = tokenTag(t);
  ctx.font = `700 ${r * (tag.length > 1 ? 0.88 : 1.1)}px system-ui, sans-serif`;
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.lineWidth = r * 0.16; ctx.lineJoin = 'round'; ctx.strokeStyle = 'rgba(0,0,0,0.55)';
  ctx.strokeText(tag, cx, cy + r * 0.05);
  ctx.fillStyle = '#fff'; ctx.fillText(tag, cx, cy + r * 0.05);
  ctx.restore();
}

/* Shade every square a token can get to with its speed. A big token's
 * whole footprint is shaded. */
export function drawReach(ctx, view, r, token) {
  const seen = new Set();
  for (let i = 0; i < r.feet.length; i++) {
    if (r.feet[i] > token.speed || r.hazard[i]) continue;
    const x = i % r.w, y = (i - x) / r.w;
    for (let b = 0; b < token.size; b++) for (let a = 0; a < token.size; a++) seen.add((y + b) * r.w + x + a);
  }
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.beginPath();
  for (const i of seen) {
    const x = i % r.w, y = (i - x) / r.w;
    const ax = Math.round(view.ox + x * view.s), ay = Math.round(view.oy + y * view.s);
    ctx.rect(ax, ay, Math.round(view.ox + (x + 1) * view.s) - ax, Math.round(view.oy + (y + 1) * view.s) - ay);
  }
  ctx.fillStyle = 'rgba(110,190,255,0.38)'; ctx.fill();
  ctx.restore();
}

/* A line through the squares, gold up to speed and red past it. Without a
 * speed it is all gold. Points are {x, y, feet} of the token's corner. */
export function drawRoute(ctx, view, points, size, speed = Infinity) {
  const X = (p) => view.ox + (p.x + size / 2) * view.s, Y = (p) => view.oy + (p.y + size / 2) * view.s;
  const w = Math.max(3, Math.min(view.s * 0.12, 12));
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.lineCap = ctx.lineJoin = 'round';
  const trace = () => { ctx.beginPath(); points.forEach((p, i) => (i ? ctx.lineTo(X(p), Y(p)) : ctx.moveTo(X(p), Y(p)))); };
  trace(); ctx.lineWidth = w * 1.8; ctx.strokeStyle = 'rgba(0,0,0,0.55)'; ctx.stroke();
  ctx.lineWidth = w;
  for (let i = 1; i < points.length; i++) {
    ctx.strokeStyle = points[i].feet > speed ? '#ff6a52' : '#ffd35c';
    ctx.beginPath(); ctx.moveTo(X(points[i - 1]), Y(points[i - 1])); ctx.lineTo(X(points[i]), Y(points[i])); ctx.stroke();
  }
  ctx.restore();
}

/* A readout above a square, kept on screen and clear of a fingertip. px is
 * device pixels per CSS pixel. */
export function drawReadout(ctx, view, x, y, size, text, px, warn = false) {
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  const fs = 14 * px, pad = 9 * px, h = 28 * px, W = ctx.canvas.width;
  ctx.font = `700 ${fs}px system-ui, sans-serif`;
  const w = ctx.measureText(text).width + pad * 2;
  const cx = Math.max(w / 2 + 4 * px, Math.min(W - w / 2 - 4 * px, view.ox + (x + size / 2) * view.s));
  let top = view.oy + y * view.s - h - 30 * px;
  if (top < 4 * px) top = view.oy + (y + size) * view.s + 30 * px;
  ctx.beginPath(); ctx.roundRect(cx - w / 2, top, w, h, h / 2);
  ctx.fillStyle = 'rgba(20,21,24,0.94)'; ctx.fill();
  ctx.lineWidth = 1.5 * px; ctx.strokeStyle = warn ? '#ff6a52' : '#ffd35c'; ctx.stroke();
  ctx.fillStyle = warn ? '#ff9c8a' : '#ffe9b0'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(text, cx, top + h / 2 + px);
  ctx.restore();
}

/* ---------- export ---------- */

/* Render the whole map into a fresh canvas at px pixels per square. */
export function renderMapImage(m, px, { grid = true, labels = true, tokens = false } = {}) {
  const canvas = document.createElement('canvas');
  canvas.width = m.w * px;
  canvas.height = m.h * px;
  const ctx = canvas.getContext('2d');
  renderTerrain(ctx, m, px);
  const view = { s: px, ox: 0, oy: 0 };
  if (grid) drawGrid(ctx, m, view, Math.max(1, Math.round(px / 50)), 'rgba(0,0,0,0.32)');
  drawStructures(ctx, view, m.structures, { labels });
  if (tokens) for (const t of m.tokens) drawToken(ctx, view, t);
  return canvas;
}

/* Fit an AI render to the map's shape (stretched so squares line up) and
 * optionally draw the grid over it. */
export function fitRenderToMap(image, m, { grid = false } = {}) {
  const px = Math.max(8, Math.round(Math.max(image.width / m.w, image.height / m.h)));
  const canvas = document.createElement('canvas');
  canvas.width = m.w * px;
  canvas.height = m.h * px;
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
  if (grid) drawGrid(ctx, m, { s: px, ox: 0, oy: 0 }, Math.max(1, Math.round(px / 50)), 'rgba(0,0,0,0.35)');
  return canvas;
}
