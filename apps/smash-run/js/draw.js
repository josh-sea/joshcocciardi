/* Everything drawn on the play canvas: the road, the things on it, the
 * green hero cut out of the camera, the fists, sparks and the HUD.
 *
 * The road is a simple perspective projection. Metres across (x), up (y)
 * and ahead (z) map to the screen with scale = f / (z + Z0).
 */

import { PROMPT } from './world.js';

export const LANE_W = 2.6;
const Z0 = 2.5;

export function view(W, H, camX = 0) {
  const hy = H * 0.42;
  const f = (1.25 * Math.max(W, H * 0.75) * Z0) / (LANE_W * 3);
  const camH = ((H - hy) * Z0) / f;
  return { W, H, hy, f, camH, camX };
}

export function project(v, x, y, z) {
  const s = v.f / (Math.max(0.05, z) + Z0);
  return { x: v.W / 2 + (x - v.camX) * s, y: v.hy + (v.camH - y) * s, s };
}

/* ---------------- the green hero ---------------- */

/** Make the offscreen canvas the hero is painted into. */
export function newHero() {
  const c = document.createElement('canvas');
  return { c, ctx: c.getContext('2d', { willReadFrequently: true }), w: 0, h: 0, ready: false };
}

/**
 * Paint the camera frame into the hero canvas, mirrored, tinted green by
 * `amount` (0 to 1). With a mask, only the person is kept; without one the
 * whole frame is kept.
 */
export function paintHero(hero, video, mask, amount) {
  const vw = video.videoWidth, vh = video.videoHeight;
  if (!vw || !vh) return;
  const scale = Math.min(1, 640 / Math.max(vw, vh));
  const w = Math.round(vw * scale), h = Math.round(vh * scale);
  if (hero.w !== w || hero.h !== h) { hero.c.width = hero.w = w; hero.c.height = hero.h = h; }
  const g = hero.ctx;
  g.save();
  g.setTransform(-1, 0, 0, 1, w, 0);
  g.drawImage(video, 0, 0, w, h);
  g.restore();
  const img = g.getImageData(0, 0, w, h);
  const px = img.data;
  const a = Math.max(0, Math.min(1, amount));
  const mw = mask ? mask.w : 0, mh = mask ? mask.h : 0, md = mask ? mask.data : null;
  const sx = mask ? mw / w : 0, sy = mask ? mh / h : 0;
  for (let y = 0, i = 0; y < h; y++) {
    const my = mask ? Math.min(mh - 1, (y * sy) | 0) * mw : 0;
    for (let x = 0; x < w; x++, i += 4) {
      let alpha = 255;
      if (md) {
        // The mask is in camera space; the picture is mirrored.
        const m = md[my + Math.min(mw - 1, ((w - 1 - x) * sx) | 0)];
        alpha = m <= 0.3 ? 0 : m >= 0.7 ? 255 : ((m - 0.3) * 637.5) | 0;
        if (alpha === 0) { px[i + 3] = 0; continue; }
      }
      if (a > 0) {
        const r = px[i], gg = px[i + 1], b = px[i + 2];
        let l = 0.3 * r + 0.59 * gg + 0.11 * b;
        l = (l - 110) * 1.3 + 120;
        px[i] = r + (l * 0.42 - r) * a;
        px[i + 1] = gg + (l * 1.12 + 38 - gg) * a;
        px[i + 2] = b + (l * 0.3 - b) * a;
      }
      px[i + 3] = alpha;
    }
  }
  g.putImageData(img, 0, 0);
  hero.ready = true;
}

/** Where the hero sits on screen. */
export function heroRect(W, H, hero, hasMask) {
  const aspect = hero.w && hero.h ? hero.w / hero.h : 4 / 3;
  if (!hasMask) {
    // No cut-out: a framed picture in the bottom corner.
    const h = Math.min(H * 0.36, (W * 0.34) / aspect);
    return { x: W - h * aspect - 16, y: H - h - 16, w: h * aspect, h, framed: true };
  }
  // Big enough to feel huge, small enough to see the road over your head.
  const h = H * 0.6;
  const w = h * aspect;
  return { x: (W - w) / 2, y: H - h, w, h, framed: false };
}

export function drawHero(ctx, hero, rect, glow, shake = 0) {
  if (!hero.ready) return;
  ctx.save();
  if (rect.framed) {
    ctx.beginPath();
    ctx.roundRect(rect.x - 4, rect.y - 4, rect.w + 8, rect.h + 8, 16);
    ctx.fillStyle = '#7dff5a'; ctx.fill();
    ctx.beginPath();
    ctx.roundRect(rect.x, rect.y, rect.w, rect.h, 12);
    ctx.clip();
  } else if (glow > 0) {
    ctx.shadowColor = `rgba(120, 255, 90, ${0.75 * glow})`;
    ctx.shadowBlur = 26 * glow;
  }
  const jx = shake ? (Math.random() - 0.5) * shake : 0, jy = shake ? (Math.random() - 0.5) * shake : 0;
  ctx.drawImage(hero.c, rect.x + jx, rect.y + jy, rect.w, rect.h);
  ctx.restore();
}

/* Big green fists on the wrists. lm: mirrored landmarks. */
export function drawFists(ctx, lm, rect, amount, flashes, now) {
  if (!lm || amount <= 0) return;
  const at = (i) => ({ x: rect.x + lm[i].x * rect.w, y: rect.y + lm[i].y * rect.h, v: lm[i].visibility ?? 1 });
  const sh = at(11), sh2 = at(12), hip = at(23);
  const torso = Math.hypot((sh.x + sh2.x) / 2 - hip.x, (sh.y + sh2.y) / 2 - hip.y);
  const size = Math.max(18, torso * 0.3) * (0.4 + 0.6 * amount);
  for (const [hand, wi, ei] of [['L', 15, 13], ['R', 16, 14]]) {
    const w = at(wi), e = at(ei);
    if (w.v < 0.5) continue;
    const ang = Math.atan2(w.y - e.y, w.x - e.x);
    const cx = w.x + Math.cos(ang) * size * 0.35, cy = w.y + Math.sin(ang) * size * 0.35;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(ang);
    ctx.globalAlpha = Math.min(1, amount * 1.2);
    ctx.fillStyle = '#4fae2f';
    ctx.strokeStyle = '#1d4a12';
    ctx.lineWidth = Math.max(2, size * 0.08);
    ctx.beginPath();
    ctx.roundRect(-size * 0.55, -size * 0.5, size * 1.1, size, size * 0.3);
    ctx.fill(); ctx.stroke();
    // Knuckles.
    for (let k = 0; k < 4; k++) {
      ctx.beginPath();
      ctx.arc(size * 0.42, -size * 0.36 + k * size * 0.24, size * 0.14, 0, Math.PI * 2);
      ctx.fillStyle = '#67c843'; ctx.fill(); ctx.stroke();
    }
    ctx.restore();
    const f = flashes[hand];
    if (f && now - f < 180) {
      const p = (now - f) / 180;
      burst(ctx, cx, cy, size * (1 + p * 1.6), 1 - p, '#fff6a8');
    }
  }
}

function burst(ctx, x, y, r, alpha, color) {
  ctx.save();
  ctx.globalAlpha = Math.max(0, alpha);
  ctx.fillStyle = color;
  ctx.beginPath();
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    const rr = i % 2 ? r * 0.45 : r;
    ctx.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
  }
  ctx.closePath(); ctx.fill();
  ctx.restore();
}

/* ---------------- the world ---------------- */

let skyline = null;
function makeSkyline(W) {
  const r = (() => { let s = 99; return () => ((s = (s * 16807) % 2147483647) / 2147483647); })();
  const back = [], front = [];
  for (let x = -W * 0.2; x < W * 1.2;) { const w = 30 + r() * 70; back.push({ x, w, h: 40 + r() * 140 }); x += w + 4; }
  for (let x = -W * 0.2; x < W * 1.2;) { const w = 40 + r() * 90; front.push({ x, w, h: 30 + r() * 100, lit: r() }); x += w + 10 + r() * 30; }
  return { W, back, front };
}

export function drawSky(ctx, v, t, rage = 0) {
  const { W, H, hy } = v;
  const g = ctx.createLinearGradient(0, 0, 0, hy);
  g.addColorStop(0, '#2a1b5c');
  g.addColorStop(0.6, '#a2477a');
  g.addColorStop(1, '#ffb05c');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, hy + 2);
  // A big low sun.
  ctx.fillStyle = 'rgba(255, 226, 140, 0.85)';
  ctx.beginPath(); ctx.arc(W * 0.72, hy - 10, Math.min(W, H) * 0.09, Math.PI, 0); ctx.fill();
  if (!skyline || skyline.W !== W) skyline = makeSkyline(W);
  const sway = -v.camX * 4;
  ctx.fillStyle = '#5a2f6e';
  for (const b of skyline.back) ctx.fillRect(b.x + sway * 0.5, hy - b.h * (H / 700), b.w, b.h * (H / 700));
  ctx.fillStyle = '#331a49';
  for (const b of skyline.front) {
    const h = b.h * (H / 700);
    ctx.fillRect(b.x + sway, hy - h, b.w, h);
    ctx.fillStyle = 'rgba(255, 214, 120, 0.55)';
    for (let wy = hy - h + 8; wy < hy - 8; wy += 14) for (let wx = b.x + sway + 6; wx < b.x + sway + b.w - 8; wx += 12) if (((wx * 7 + wy * 3) | 0) % 5 < 2 * b.lit + 0.5) ctx.fillRect(wx, wy, 5, 7);
    ctx.fillStyle = '#331a49';
  }
  if (rage > 0) { ctx.fillStyle = `rgba(90, 255, 90, ${0.12 * rage})`; ctx.fillRect(0, 0, W, hy); }
}

export function drawRoad(ctx, v, d) {
  const { W, H, hy } = v;
  // Pavement on both sides.
  ctx.fillStyle = '#3c3350';
  ctx.fillRect(0, hy, W, H - hy);
  const half = LANE_W * 1.5;
  const quad = (x0, x1, z0, z1, color) => {
    const a = project(v, x0, 0, z0), b = project(v, x1, 0, z0), c = project(v, x1, 0, z1), e = project(v, x0, 0, z1);
    ctx.fillStyle = color;
    ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.lineTo(c.x, c.y); ctx.lineTo(e.x, e.y); ctx.closePath(); ctx.fill();
  };
  quad(-half - 1.2, half + 1.2, 0, 400, '#57506a');   // kerbs
  quad(-half, half, 0, 400, '#2b2838');               // road
  // Kerb stripes and lane dashes scroll toward you.
  const dash = 6;
  const off = d % (dash * 2);
  for (let z = -off; z < 120; z += dash * 2) {
    if (z + dash < 0) continue;
    quad(-half - 1.2, -half, Math.max(0, z), z + dash, '#d9d2e8');
    quad(half, half + 1.2, Math.max(0, z), z + dash, '#d9d2e8');
    for (const lx of [-LANE_W / 2, LANE_W / 2]) quad(lx - 0.09, lx + 0.09, Math.max(0, z), z + dash * 0.6, '#ffd84a');
  }
  // Roadside towers and lamps rush past.
  const gapB = 14;
  const offB = d % gapB;
  for (let z = 110 - offB; z > -2; z -= gapB) {
    for (const side of [-1, 1]) {
      const x0 = side * (half + 3), x1 = side * (half + 9);
      const near = project(v, x0, 0, z), far = project(v, x1, 0, z);
      const top = project(v, x0, 14 + ((Math.floor((z + d) / gapB) * 7 + side * 3) % 5) * 3, z);
      const fade = Math.min(1, (120 - z) / 40);
      ctx.globalAlpha = fade;
      ctx.fillStyle = side < 0 ? '#2a1d3f' : '#25193a';
      ctx.fillRect(Math.min(near.x, far.x), top.y, Math.abs(far.x - near.x), near.y - top.y);
      ctx.fillStyle = 'rgba(255, 214, 120, 0.5)';
      const cols = 3, rows = 5;
      const fw = Math.abs(far.x - near.x), fh = near.y - top.y;
      for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
        if ((r * 3 + c + Math.floor((z + d) / gapB)) % 4 === 0) continue;
        ctx.fillRect(Math.min(near.x, far.x) + fw * (0.12 + c * 0.3), top.y + fh * (0.08 + r * 0.18), fw * 0.14, fh * 0.08);
      }
      // A lamp post at the kerb.
      const lb = project(v, side * (half + 1.6), 0, z), lt = project(v, side * (half + 1.6), 5, z);
      ctx.strokeStyle = '#18122a'; ctx.lineWidth = Math.max(1, lb.s * 0.15);
      ctx.beginPath(); ctx.moveTo(lb.x, lb.y); ctx.lineTo(lt.x, lt.y); ctx.stroke();
      ctx.fillStyle = '#ffe9a0';
      ctx.beginPath(); ctx.arc(lt.x, lt.y, Math.max(1.5, lb.s * 0.25), 0, Math.PI * 2); ctx.fill();
      ctx.globalAlpha = 1;
    }
  }
}

/* Highlight the lane you are in, at the bottom of the road. */
export function drawLanes(ctx, v, lane) {
  for (const l of [-1, 0, 1]) {
    const a = project(v, l * LANE_W - LANE_W * 0.45, 0, 0.3), b = project(v, l * LANE_W + LANE_W * 0.45, 0, 0.3);
    const c = project(v, l * LANE_W + LANE_W * 0.45, 0, 4), e = project(v, l * LANE_W - LANE_W * 0.45, 0, 4);
    ctx.fillStyle = l === lane ? 'rgba(125, 255, 90, 0.28)' : 'rgba(255, 255, 255, 0.04)';
    ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.lineTo(c.x, c.y); ctx.lineTo(e.x, e.y); ctx.closePath(); ctx.fill();
  }
}

const shade = (ctx, alpha) => { ctx.globalAlpha = alpha; };

/** Draw one thing on the road. th has kind, lanes, ahead, spin. */
export function drawThing(ctx, v, th, d) {
  const z = th.ahead;
  const fade = Math.min(1, (90 - z) / 25);
  shade(ctx, Math.max(0, fade));
  if (th.kind === 'hurdle') hurdle(ctx, v, z);
  else if (th.kind === 'beam') beam(ctx, v, z);
  else for (const lane of th.lanes) {
    const p = project(v, lane * LANE_W, 0, z);
    // Shadow.
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    ctx.beginPath(); ctx.ellipse(p.x, p.y, p.s * 1.1, p.s * 0.22, 0, 0, Math.PI * 2); ctx.fill();
    if (th.kind === 'crate') crate(ctx, p);
    else if (th.kind === 'car') car(ctx, p, th.id);
    else if (th.kind === 'robot') robot(ctx, p, d);
    else if (th.kind === 'boulder') boulder(ctx, p, th.spin + d * 0.8);
  }
  shade(ctx, 1);
}

function crate(ctx, p) {
  const s = p.s * 1.6;
  const x = p.x - s / 2, y = p.y - s;
  ctx.fillStyle = '#b5773a'; ctx.fillRect(x, y, s, s);
  ctx.strokeStyle = '#6e4317'; ctx.lineWidth = Math.max(1, s * 0.07);
  ctx.strokeRect(x, y, s, s);
  ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + s, y + s); ctx.moveTo(x + s, y); ctx.lineTo(x, y + s); ctx.stroke();
  ctx.fillStyle = 'rgba(255,255,255,0.12)'; ctx.fillRect(x, y, s, s * 0.12);
}

const CAR_COLORS = ['#e94b4b', '#3fa1e8', '#f2c230', '#9b5de5'];
function car(ctx, p, id) {
  const w = p.s * 2.3, h = p.s * 1.5;
  const x = p.x - w / 2, y = p.y - h;
  ctx.fillStyle = CAR_COLORS[id % CAR_COLORS.length];
  ctx.beginPath(); ctx.roundRect(x + w * 0.15, y, w * 0.7, h * 0.5, h * 0.12); ctx.fill();
  ctx.beginPath(); ctx.roundRect(x, y + h * 0.38, w, h * 0.45, h * 0.1); ctx.fill();
  ctx.fillStyle = '#bfe8ff'; ctx.fillRect(x + w * 0.22, y + h * 0.07, w * 0.56, h * 0.3);
  ctx.fillStyle = '#ffe48a';
  ctx.fillRect(x + w * 0.06, y + h * 0.5, w * 0.14, h * 0.1); ctx.fillRect(x + w * 0.8, y + h * 0.5, w * 0.14, h * 0.1);
  ctx.fillStyle = '#16121f';
  ctx.fillRect(x + w * 0.08, y + h * 0.8, w * 0.18, h * 0.2); ctx.fillRect(x + w * 0.74, y + h * 0.8, w * 0.18, h * 0.2);
}

function robot(ctx, p, d) {
  const s = p.s;
  const bob = Math.sin(d * 1.3) * s * 0.06;
  const cx = p.x, base = p.y + bob;
  ctx.fillStyle = '#9aa6b8'; ctx.strokeStyle = '#4b5568'; ctx.lineWidth = Math.max(1, s * 0.06);
  ctx.fillRect(cx - s * 0.35, base - s * 0.6, s * 0.2, s * 0.6); ctx.fillRect(cx + s * 0.15, base - s * 0.6, s * 0.2, s * 0.6);
  ctx.beginPath(); ctx.roundRect(cx - s * 0.6, base - s * 1.5, s * 1.2, s * 0.95, s * 0.12); ctx.fill(); ctx.stroke();
  ctx.beginPath(); ctx.roundRect(cx - s * 0.42, base - s * 2.15, s * 0.84, s * 0.6, s * 0.12); ctx.fill(); ctx.stroke();
  ctx.fillStyle = '#ff4d6d';
  ctx.beginPath(); ctx.arc(cx - s * 0.17, base - s * 1.86, s * 0.09, 0, 7); ctx.arc(cx + s * 0.17, base - s * 1.86, s * 0.09, 0, 7); ctx.fill();
  ctx.strokeStyle = '#4b5568';
  ctx.beginPath(); ctx.moveTo(cx, base - s * 2.15); ctx.lineTo(cx, base - s * 2.4); ctx.stroke();
  ctx.fillStyle = '#ffd23f'; ctx.beginPath(); ctx.arc(cx, base - s * 2.45, s * 0.07, 0, 7); ctx.fill();
  ctx.fillStyle = '#6fc3ff'; ctx.fillRect(cx - s * 0.3, base - s * 1.3, s * 0.6, s * 0.18);
}

function boulder(ctx, p, spin) {
  const r = p.s * 1.15;
  const cx = p.x, cy = p.y - r;
  const g = ctx.createRadialGradient(cx - r * 0.3, cy - r * 0.35, r * 0.1, cx, cy, r);
  g.addColorStop(0, '#a49aa8'); g.addColorStop(1, '#4e4554');
  ctx.fillStyle = g;
  ctx.beginPath();
  for (let i = 0; i < 11; i++) {
    const a = (i / 11) * Math.PI * 2 + spin;
    const rr = r * (0.9 + 0.1 * Math.sin(i * 2.7));
    ctx.lineTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr);
  }
  ctx.closePath(); ctx.fill();
  ctx.strokeStyle = 'rgba(30,20,35,0.5)'; ctx.lineWidth = Math.max(1, r * 0.05);
  for (let i = 0; i < 3; i++) {
    const a = spin + i * 2.1;
    ctx.beginPath(); ctx.arc(cx + Math.cos(a) * r * 0.45, cy + Math.sin(a) * r * 0.45, r * 0.16, 0, 7); ctx.stroke();
  }
}

function hurdle(ctx, v, z) {
  const half = LANE_W * 1.5;
  const l = project(v, -half, 0.95, z), r = project(v, half, 0.95, z), lb = project(v, -half, 0, z);
  const h = (lb.y - l.y) * 0.45;
  for (const x of [-half + 0.2, 0, half - 0.2]) {
    const a = project(v, x, 0, z), b = project(v, x, 0.95, z);
    ctx.strokeStyle = '#ddd'; ctx.lineWidth = Math.max(2, a.s * 0.12);
    ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
  }
  const w = r.x - l.x;
  const stripes = 12;
  for (let i = 0; i < stripes; i++) {
    ctx.fillStyle = i % 2 ? '#ffffff' : '#ff6b1a';
    ctx.fillRect(l.x + (w * i) / stripes, l.y, w / stripes + 1, h);
  }
  ctx.strokeStyle = '#7a2a00'; ctx.lineWidth = Math.max(1, l.s * 0.05); ctx.strokeRect(l.x, l.y, w, h);
}

function beam(ctx, v, z) {
  const half = LANE_W * 1.5 + 0.6;
  const bottom = 1.55, top = 2.25;
  for (const x of [-half, half]) {
    const a = project(v, x, 0, z), b = project(v, x, top, z);
    ctx.fillStyle = '#c0392b';
    ctx.fillRect(a.x - a.s * 0.18, b.y, a.s * 0.36, a.y - b.y);
  }
  const tl = project(v, -half, top, z), br = project(v, half, bottom, z);
  ctx.fillStyle = '#e74c3c';
  ctx.fillRect(tl.x, tl.y, br.x - tl.x, br.y - tl.y);
  // Girder holes.
  ctx.fillStyle = '#7b241c';
  const n = 9, w = br.x - tl.x, h = br.y - tl.y;
  for (let i = 0; i < n; i++) {
    ctx.beginPath();
    ctx.moveTo(tl.x + (w * (i + 0.15)) / n, tl.y + h * 0.2);
    ctx.lineTo(tl.x + (w * (i + 0.85)) / n, tl.y + h * 0.2);
    ctx.lineTo(tl.x + (w * (i + 0.5)) / n, tl.y + h * 0.8);
    ctx.closePath(); ctx.fill();
  }
}

/* ---------------- sparks and chunks ---------------- */

const CHUNK = { crate: ['#b5773a', '#6e4317', '#d9a05b'], car: ['#e94b4b', '#bfe8ff', '#16121f', '#f2c230'], robot: ['#9aa6b8', '#6fc3ff', '#ff4d6d', '#ffd23f'], hit: ['#ff4d6d', '#ffffff'] };

export function spawnChunks(list, x, y, size, kind, n = 26) {
  const colors = CHUNK[kind] || CHUNK.crate;
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2;
    const sp = size * (2 + Math.random() * 5);
    list.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - size * 4, r: size * (0.08 + Math.random() * 0.16), rot: Math.random() * 6, vr: (Math.random() - 0.5) * 14, life: 1, color: colors[i % colors.length] });
  }
}

export function drawChunks(ctx, list, dt, H) {
  for (const c of list) {
    c.vy += H * 1.6 * dt;
    c.x += c.vx * dt; c.y += c.vy * dt; c.rot += c.vr * dt;
    c.life -= dt * 0.9;
    ctx.save();
    ctx.globalAlpha = Math.max(0, Math.min(1, c.life * 1.5));
    ctx.translate(c.x, c.y); ctx.rotate(c.rot);
    ctx.fillStyle = c.color;
    ctx.fillRect(-c.r, -c.r, c.r * 2, c.r * 2);
    ctx.restore();
  }
  for (let i = list.length - 1; i >= 0; i--) if (list[i].life <= 0 || list[i].y > H + 80) list.splice(i, 1);
}

/* Floating "+100" style labels. */
export function drawPops(ctx, list, dt) {
  for (const p of list) {
    p.t += dt;
    ctx.save();
    ctx.globalAlpha = Math.max(0, 1 - p.t / 1.1);
    ctx.font = `700 ${p.size}px Fredoka, system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.lineWidth = p.size * 0.14; ctx.strokeStyle = '#1b0f2e';
    ctx.strokeText(p.text, p.x, p.y - p.t * 90);
    ctx.fillStyle = p.color;
    ctx.fillText(p.text, p.x, p.y - p.t * 90);
    ctx.restore();
  }
  for (let i = list.length - 1; i >= 0; i--) if (list[i].t > 1.1) list.splice(i, 1);
}

/* ---------------- words on screen ---------------- */

export function bigText(ctx, W, H, text, { y = 0.3, size = 0.11, color = '#9dff6a', alpha = 1, sub = '' } = {}) {
  const px = Math.round(Math.min(W, H * 1.4) * size);
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.font = `700 ${px}px Fredoka, system-ui, sans-serif`;
  ctx.lineJoin = 'round';
  ctx.lineWidth = px * 0.16; ctx.strokeStyle = '#1b0f2e';
  ctx.strokeText(text, W / 2, H * y);
  ctx.fillStyle = color;
  ctx.fillText(text, W / 2, H * y);
  if (sub) {
    const sp = Math.round(px * 0.34);
    ctx.font = `600 ${sp}px Fredoka, system-ui, sans-serif`;
    ctx.lineWidth = sp * 0.22;
    ctx.strokeText(sub, W / 2, H * y + px * 0.78);
    ctx.fillStyle = '#ffffff';
    ctx.fillText(sub, W / 2, H * y + px * 0.78);
  }
  ctx.restore();
}

export const promptFor = (need) => PROMPT[need];

function heart(ctx, x, y, r, full) {
  ctx.save();
  ctx.translate(x, y);
  ctx.beginPath();
  ctx.moveTo(0, r * 0.95);
  ctx.bezierCurveTo(-r * 1.3, 0, -r * 0.9, -r * 1.05, 0, -r * 0.45);
  ctx.bezierCurveTo(r * 0.9, -r * 1.05, r * 1.3, 0, 0, r * 0.95);
  ctx.closePath();
  ctx.fillStyle = full ? '#6dff4a' : 'rgba(0,0,0,0.45)';
  ctx.fill();
  ctx.lineWidth = Math.max(2, r * 0.18); ctx.strokeStyle = '#1b0f2e'; ctx.stroke();
  ctx.restore();
}

export function drawHud(ctx, W, H, run, hud) {
  const s = Math.max(16, Math.min(W, H) * 0.05);
  ctx.save();
  ctx.textBaseline = 'top';
  ctx.font = `700 ${s}px Fredoka, system-ui, sans-serif`;
  ctx.lineWidth = s * 0.18; ctx.strokeStyle = '#1b0f2e'; ctx.lineJoin = 'round';
  // Hearts.
  for (let i = 0; i < run.L.hearts; i++) heart(ctx, 14 + s * 0.55 + i * s * 1.2, 14 + hud.top + s * 0.5, s * 0.5, i < run.hearts);
  // Score and distance.
  ctx.textAlign = 'center';
  const text = String(hud.score);
  ctx.strokeText(text, W / 2, 10 + hud.top); ctx.fillStyle = '#ffffff'; ctx.fillText(text, W / 2, 10 + hud.top);
  ctx.textAlign = 'right';
  ctx.font = `600 ${s * 0.7}px Fredoka, system-ui, sans-serif`;
  const dist = `${Math.floor(run.d)} m`;
  ctx.strokeText(dist, W - 14, 16 + hud.top); ctx.fillStyle = '#d9fcc8'; ctx.fillText(dist, W - 14, 16 + hud.top);
  // Speed meter.
  const mw = Math.min(220, W * 0.3), mh = s * 0.42, mx = 14, my = H - mh - 18 - hud.bottom;
  ctx.fillStyle = 'rgba(0,0,0,0.45)'; ctx.beginPath(); ctx.roundRect(mx, my, mw, mh, mh / 2); ctx.fill();
  ctx.fillStyle = '#7dff5a'; ctx.beginPath(); ctx.roundRect(mx, my, Math.max(mh, mw * hud.speed), mh, mh / 2); ctx.fill();
  ctx.textAlign = 'left'; ctx.textBaseline = 'bottom';
  ctx.font = `600 ${s * 0.5}px Fredoka, system-ui, sans-serif`;
  ctx.fillStyle = '#ffffff';
  ctx.fillText(hud.speedLabel, mx + 2, my - 4);
  ctx.restore();
}

/* The pose dots, for ?debug. */
export function drawSkeleton(ctx, lm, rect) {
  if (!lm) return;
  const bones = [[11, 12], [11, 13], [13, 15], [12, 14], [14, 16], [11, 23], [12, 24], [23, 24], [23, 25], [24, 26], [25, 27], [26, 28]];
  ctx.save();
  ctx.strokeStyle = 'rgba(255,255,255,0.8)'; ctx.lineWidth = 3;
  for (const [a, b] of bones) {
    if ((lm[a].visibility ?? 1) < 0.5 || (lm[b].visibility ?? 1) < 0.5) continue;
    ctx.beginPath();
    ctx.moveTo(rect.x + lm[a].x * rect.w, rect.y + lm[a].y * rect.h);
    ctx.lineTo(rect.x + lm[b].x * rect.w, rect.y + lm[b].y * rect.h);
    ctx.stroke();
  }
  ctx.restore();
}
