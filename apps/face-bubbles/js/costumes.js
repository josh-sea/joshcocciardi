/* Costumes and themed targets, drawn straight onto the play canvas.
 *
 * Everything is drawn in a little local frame: the origin on the body part
 * (top of the head, an ear, the nose), turned with the head's tilt, and
 * measured in "u" = the width of the face in pixels. So a hat stays the
 * right size and angle whether you lean in, back off or tip your head.
 */

import { horn, upOf, rightOf, mouthIsOpen } from './themes.js';

const TAU = Math.PI * 2;

/* ================================================================
   Costumes
   ================================================================ */

export function drawCostume(ctx, themeId, face, view) {
  if (!face.w || !face.top) return;
  const { W, H, S, t, fw, fh } = view;
  const u = face.w * S;
  const P = (p) => [p.x * W, p.y * H];
  const roll = face.roll || 0;
  const up = upOf(roll), right = rightOf(roll);
  const fade = face.missing ? 0.4 : 1;
  ctx.save();
  ctx.globalAlpha = fade;
  if (themeId === 'elf') elf(ctx, face, u, P, roll, up, t);
  else if (themeId === 'rhino') rhino(ctx, face, u, P, roll, up, right, fw, fh, t);
  else if (themeId === 'unicorn') unicorn(ctx, face, u, P, roll, up, right, fw, fh, t);
  ctx.restore();
}

function at(ctx, [x, y], rot, fn) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rot);
  fn();
  ctx.restore();
}

/* ---------- elf ---------- */

function elf(ctx, face, u, P, roll, up, t) {
  // Rosy cheeks.
  for (const c of [face.cheekL, face.cheekR]) {
    if (!c) continue;
    const [x, y] = P(c);
    const g = ctx.createRadialGradient(x, y, 0, x, y, u * 0.12);
    g.addColorStop(0, 'rgba(255,90,120,0.45)');
    g.addColorStop(1, 'rgba(255,90,120,0)');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(x, y, u * 0.12, 0, TAU); ctx.fill();
  }

  // Pointy ears, out and up from the sides of the head.
  const ear = (side) => {
    const p = side < 0 ? face.earL : face.earR;
    if (!p) return;
    at(ctx, P(p), roll, () => {
      ctx.scale(side, 1);
      ctx.beginPath();
      ctx.moveTo(0, -u * 0.12);
      ctx.quadraticCurveTo(u * 0.3, -u * 0.2, u * 0.5, -u * 0.62);
      ctx.quadraticCurveTo(u * 0.26, -u * 0.05, u * 0.02, u * 0.2);
      ctx.closePath();
      ctx.fillStyle = '#f4c7a1';
      ctx.fill();
      ctx.lineWidth = Math.max(1.5, u * 0.018);
      ctx.strokeStyle = '#b97a55';
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(u * 0.06, u * 0.05);
      ctx.quadraticCurveTo(u * 0.22, -u * 0.12, u * 0.4, -u * 0.48);
      ctx.strokeStyle = 'rgba(200,110,90,0.6)';
      ctx.stroke();
    });
  };
  ear(-1); ear(1);

  // The hat, sitting just above the forehead, with a floppy tip.
  const base = { x: face.top.x, y: face.top.y };
  const [bx, by] = P(base);
  at(ctx, [bx + up.x * u * 0.1, by + up.y * u * 0.1], roll, () => {
    const sway = Math.sin(t * 2.2) * 0.06;
    const tip = { x: u * (0.72 + sway), y: -u * 1.12 };
    ctx.beginPath();
    ctx.moveTo(-u * 0.58, -u * 0.05);
    ctx.quadraticCurveTo(-u * 0.32, -u * 1.05, tip.x, tip.y);
    ctx.quadraticCurveTo(u * 0.32, -u * 0.72, u * 0.58, -u * 0.05);
    ctx.closePath();
    const g = ctx.createLinearGradient(-u * 0.5, 0, u * 0.6, -u * 0.6);
    g.addColorStop(0, '#22b35e');
    g.addColorStop(1, '#0f6e36');
    ctx.fillStyle = g;
    ctx.fill();
    ctx.lineWidth = Math.max(1.5, u * 0.02);
    ctx.strokeStyle = '#0a4a24';
    ctx.stroke();
    // A red stripe.
    ctx.save();
    ctx.clip();
    ctx.fillStyle = '#e0283c';
    ctx.beginPath();
    ctx.moveTo(-u * 0.6, -u * 0.36); ctx.lineTo(u * 0.6, -u * 0.5); ctx.lineTo(u * 0.6, -u * 0.62); ctx.lineTo(-u * 0.6, -u * 0.48);
    ctx.closePath(); ctx.fill();
    ctx.restore();
    // Fur band.
    roundRect(ctx, -u * 0.66, -u * 0.14, u * 1.32, u * 0.24, u * 0.12);
    ctx.fillStyle = '#ffffff';
    ctx.fill();
    ctx.strokeStyle = 'rgba(150,170,200,0.8)';
    ctx.lineWidth = Math.max(1, u * 0.012);
    ctx.stroke();
    // Pompom and a bell.
    ctx.beginPath(); ctx.arc(tip.x, tip.y, u * 0.12, 0, TAU);
    ctx.fillStyle = '#fff'; ctx.fill(); ctx.stroke();
    ctx.beginPath(); ctx.arc(tip.x - u * 0.08, tip.y + u * 0.16, u * 0.06, 0, TAU);
    ctx.fillStyle = '#ffd23f'; ctx.fill();
    ctx.strokeStyle = '#a77a00'; ctx.stroke();
  });

  // An open mouth glows, so you can tell it is ready to eat.
  if (face.mouth && mouthIsOpen(face) && !face.missing) {
    const [mx, my] = P(face.mouth);
    ctx.beginPath();
    ctx.arc(mx, my, face.mouthW * 0.75 * (u / face.w), 0, TAU);
    ctx.strokeStyle = 'rgba(61,220,151,0.9)';
    ctx.lineWidth = Math.max(2, u * 0.025);
    ctx.setLineDash([u * 0.05, u * 0.04]);
    ctx.lineDashOffset = -t * u * 0.2;
    ctx.stroke();
    ctx.setLineDash([]);
  }
}

/* ---------- rhino ---------- */

function rhino(ctx, face, u, P, roll, up, right, fw, fh, t) {
  // Round grey ears on top of the head.
  const [tx, ty] = P(face.top);
  for (const side of [-1, 1]) {
    const x = tx + right.x * side * u * 0.42 + up.x * u * 0.02;
    const y = ty + right.y * side * u * 0.42 + up.y * u * 0.02;
    at(ctx, [x, y], roll + side * 0.45, () => {
      ctx.beginPath(); ctx.ellipse(0, -u * 0.1, u * 0.13, u * 0.22, 0, 0, TAU);
      ctx.fillStyle = '#8f97a3'; ctx.fill();
      ctx.lineWidth = Math.max(1.5, u * 0.018); ctx.strokeStyle = '#4c535e'; ctx.stroke();
      ctx.beginPath(); ctx.ellipse(0, -u * 0.08, u * 0.06, u * 0.13, 0, 0, TAU);
      ctx.fillStyle = '#e9a8b4'; ctx.fill();
    });
  }
  drawHorn(ctx, face, u, P, roll, right, fw, fh, t, 'rhino');
}

/* ---------- unicorn ---------- */

function unicorn(ctx, face, u, P, roll, up, right, fw, fh, t) {
  const [tx, ty] = P(face.top);
  // A rainbow mane down one side of the head.
  const mane = ['#ff7eb6', '#ffb86b', '#ffe66d', '#7ee0a1', '#7cc7ff', '#b892ff'];
  mane.forEach((c, i) => {
    const k = i / (mane.length - 1);
    // From the top of the head, out past the side and down beside the cheek.
    const out = 0.85 + 0.1 * Math.sin(k * Math.PI * 0.5);
    const down = 0.02 + 0.9 * k;
    const x = tx - right.x * u * out - up.x * u * down;
    const y = ty - right.y * u * out - up.y * u * down;
    ctx.beginPath(); ctx.arc(x, y, u * (0.13 - 0.04 * k), 0, TAU);
    ctx.fillStyle = c; ctx.fill();
  });
  // White pointed ears.
  for (const side of [-1, 1]) {
    const x = tx + right.x * side * u * 0.4;
    const y = ty + right.y * side * u * 0.4;
    at(ctx, [x, y], roll + side * 0.35, () => {
      ctx.beginPath();
      ctx.moveTo(-u * 0.12, 0); ctx.quadraticCurveTo(-u * 0.08, -u * 0.25, 0, -u * 0.34);
      ctx.quadraticCurveTo(u * 0.08, -u * 0.25, u * 0.12, 0); ctx.closePath();
      ctx.fillStyle = '#ffffff'; ctx.fill();
      ctx.lineWidth = Math.max(1.5, u * 0.016); ctx.strokeStyle = '#c9b7e8'; ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(-u * 0.05, -u * 0.04); ctx.quadraticCurveTo(0, -u * 0.22, u * 0.05, -u * 0.04); ctx.closePath();
      ctx.fillStyle = '#ffb3d1'; ctx.fill();
    });
  }
  drawHorn(ctx, face, u, P, roll, right, fw, fh, t, 'unicorn');
}

function drawHorn(ctx, face, u, P, roll, right, fw, fh, t, kind) {
  const h = horn(kind, face, fw, fh);
  const [bx, by] = P(h.base);
  const [px, py] = P(h.tip);
  const ang = Math.atan2(py - by, px - bx);
  const len = Math.hypot(px - bx, py - by);
  const halfBase = u * (kind === 'rhino' ? 0.24 : 0.12);
  at(ctx, [bx, by], ang, () => {
    // Along +x from base (0,0) to tip (len,0).
    ctx.beginPath();
    if (kind === 'rhino') {
      // A thick base that sweeps back into a hooked point.
      ctx.moveTo(0, -halfBase);
      ctx.bezierCurveTo(len * 0.35, -halfBase * 1.05, len * 0.75, -halfBase * 0.75, len, halfBase * 0.35);
      ctx.bezierCurveTo(len * 0.7, halfBase * 0.05, len * 0.35, halfBase * 0.55, 0, halfBase);
    } else {
      ctx.moveTo(0, -halfBase);
      ctx.lineTo(len, 0);
      ctx.lineTo(0, halfBase);
    }
    ctx.closePath();
    const g = ctx.createLinearGradient(0, -halfBase, 0, halfBase);
    if (kind === 'rhino') { g.addColorStop(0, '#d8ccb2'); g.addColorStop(1, '#8a7c63'); }
    else { g.addColorStop(0, '#fff6c8'); g.addColorStop(0.5, '#ffd23f'); g.addColorStop(1, '#f2a7ff'); }
    ctx.fillStyle = g;
    ctx.fill();
    ctx.lineWidth = Math.max(1.5, u * 0.018);
    ctx.strokeStyle = kind === 'rhino' ? '#6f6553' : '#b07a00';
    ctx.stroke();
    // Ridges (rhino) or the spiral (unicorn).
    ctx.save();
    ctx.clip();
    ctx.strokeStyle = kind === 'rhino' ? 'rgba(110,95,70,0.35)' : 'rgba(255,255,255,0.85)';
    ctx.lineWidth = Math.max(1.5, u * (kind === 'rhino' ? 0.012 : 0.03));
    const n = kind === 'rhino' ? 4 : 6;
    for (let i = 1; i <= n; i++) {
      const x = (i / (n + 1)) * len;
      ctx.beginPath();
      ctx.moveTo(x - u * 0.06, -halfBase);
      ctx.lineTo(x + u * 0.06, halfBase);
      ctx.stroke();
    }
    ctx.restore();
  });
  // The tip is what pops, so it gets a little glowing dot.
  const pulse = 0.6 + 0.4 * Math.sin(t * 6);
  ctx.beginPath(); ctx.arc(px, py, u * 0.045, 0, TAU);
  ctx.fillStyle = kind === 'rhino' ? `rgba(255,255,255,${0.5 + 0.4 * pulse})` : `rgba(255,240,140,${0.5 + 0.5 * pulse})`;
  ctx.fill();
  if (kind === 'unicorn') {
    for (let i = 0; i < 3; i++) {
      const a = t * 1.5 + i * (TAU / 3);
      sparkle(ctx, px + Math.cos(a) * u * 0.12, py + Math.sin(a) * u * 0.12, u * 0.035 * (0.6 + 0.4 * Math.sin(t * 5 + i)));
    }
  }
}

/* ================================================================
   Themed targets
   ================================================================ */

/**
 * Draw one target. Returns false for the classic theme (draw.js keeps its
 * own soap bubbles), true when it drew something.
 * g is { cx, cy, R, age, left, arm, b, t, S, label }.
 */
export function drawItem(ctx, themeId, kind, g) {
  if (themeId === 'elf') { (kind === 'bubble' ? cookie : kind === 'gold' ? candyCane : coal)(ctx, g); return true; }
  if (themeId === 'rhino') { (kind === 'bubble' ? balloon : kind === 'gold' ? goldBalloon : cactus)(ctx, g); return true; }
  if (themeId === 'unicorn') { (kind === 'bubble' ? starItem : kind === 'gold' ? rainbowStar : storm)(ctx, g); return true; }
  return false;
}

function cookie(ctx, { cx, cy, R, b, t }) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(Math.sin(t * 1.5 + b.id) * 0.25);
  ctx.beginPath();
  for (let i = 0; i <= 28; i++) {
    const a = (i / 28) * TAU;
    const rr = R * (1 + 0.04 * Math.sin(a * 7 + b.id));
    ctx.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
  }
  ctx.closePath();
  const g = ctx.createRadialGradient(-R * 0.3, -R * 0.3, R * 0.1, 0, 0, R);
  g.addColorStop(0, '#f3c27a'); g.addColorStop(0.8, '#d4964a'); g.addColorStop(1, '#a8692b');
  ctx.fillStyle = g; ctx.fill();
  ctx.lineWidth = Math.max(2, R * 0.06); ctx.strokeStyle = '#7a4518'; ctx.stroke();
  const chips = [[-0.4, -0.3], [0.25, -0.45], [0.45, 0.1], [-0.1, 0.05], [-0.45, 0.35], [0.15, 0.48], [0.05, -0.15]];
  ctx.fillStyle = '#4a2410';
  for (const [x, y] of chips) { ctx.beginPath(); ctx.ellipse(x * R, y * R, R * 0.11, R * 0.09, x * 3, 0, TAU); ctx.fill(); }
  ctx.restore();
}

function candyCane(ctx, g) {
  const { cx, cy, R, label } = g;
  glow(ctx, cx, cy, R, 'rgba(255,90,110,0.45)');
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(Math.sin(g.t * 3) * 0.2);
  const path = () => {
    ctx.beginPath();
    ctx.moveTo(-R * 0.1, R * 0.95);
    ctx.lineTo(-R * 0.1, -R * 0.35);
    ctx.arc(R * 0.25, -R * 0.35, R * 0.35, Math.PI, 0);
    ctx.lineTo(R * 0.6, -R * 0.1);
  };
  ctx.lineCap = 'round';
  path(); ctx.lineWidth = R * 0.42; ctx.strokeStyle = '#7a0d1a'; ctx.stroke();
  path(); ctx.lineWidth = R * 0.32; ctx.strokeStyle = '#ffffff'; ctx.stroke();
  path(); ctx.setLineDash([R * 0.18, R * 0.18]); ctx.strokeStyle = '#e0283c'; ctx.stroke(); ctx.setLineDash([]);
  ctx.restore();
  lifeRing(ctx, g, '#fff');
  label('+3', cx, cy + R * 1.25, g.S * 0.035, '#ffd23f');
}

function coal(ctx, g) {
  const { cx, cy, R, arm, b } = g;
  ctx.save();
  ctx.globalAlpha = 0.35 + 0.65 * arm;
  ctx.translate(cx, cy);
  ctx.beginPath();
  for (let i = 0; i <= 9; i++) {
    const a = (i / 9) * TAU;
    const rr = R * (0.85 + 0.18 * Math.sin(i * 2.3 + b.id));
    ctx.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
  }
  ctx.closePath();
  const gr = ctx.createRadialGradient(-R * 0.3, -R * 0.3, R * 0.1, 0, 0, R);
  gr.addColorStop(0, '#5a5f6b'); gr.addColorStop(1, '#111318');
  ctx.fillStyle = gr; ctx.fill();
  ctx.lineWidth = Math.max(2, R * 0.05); ctx.strokeStyle = '#000'; ctx.stroke();
  grumpy(ctx, R, '#e8e8e8');
  ctx.restore();
}

function balloon(ctx, { cx, cy, R, b, t }) {
  const hue = (b.id * 67) % 360;
  const sway = Math.sin(t * 2 + b.id) * R * 0.08;
  // String.
  ctx.beginPath();
  ctx.moveTo(cx + sway, cy + R * 1.05);
  ctx.quadraticCurveTo(cx - R * 0.25 + sway, cy + R * 1.5, cx + sway * 2, cy + R * 2.0);
  ctx.strokeStyle = 'rgba(255,255,255,0.8)'; ctx.lineWidth = Math.max(1.5, R * 0.03); ctx.stroke();
  ctx.save();
  ctx.translate(cx + sway, cy);
  ctx.beginPath(); ctx.ellipse(0, 0, R * 0.86, R, 0, 0, TAU);
  const g = ctx.createRadialGradient(-R * 0.3, -R * 0.4, R * 0.1, 0, 0, R);
  g.addColorStop(0, `hsl(${hue},100%,80%)`); g.addColorStop(1, `hsl(${hue},85%,45%)`);
  ctx.fillStyle = g; ctx.fill();
  ctx.lineWidth = Math.max(2, R * 0.04); ctx.strokeStyle = `hsl(${hue},80%,28%)`; ctx.stroke();
  ctx.beginPath(); ctx.moveTo(-R * 0.1, R * 0.98); ctx.lineTo(R * 0.1, R * 0.98); ctx.lineTo(0, R * 1.1); ctx.closePath();
  ctx.fillStyle = `hsl(${hue},85%,40%)`; ctx.fill();
  ctx.beginPath(); ctx.ellipse(-R * 0.32, -R * 0.42, R * 0.16, R * 0.26, -0.5, 0, TAU);
  ctx.fillStyle = 'rgba(255,255,255,0.6)'; ctx.fill();
  ctx.restore();
}

function goldBalloon(ctx, g) {
  const { cx, cy, R, label, t, b } = g;
  glow(ctx, cx, cy, R, 'rgba(255,215,90,0.55)');
  ctx.save();
  ctx.translate(cx, cy + Math.sin(t * 4 + b.id) * R * 0.05);
  ctx.beginPath(); ctx.ellipse(0, 0, R * 0.86, R, 0, 0, TAU);
  const gr = ctx.createRadialGradient(-R * 0.3, -R * 0.4, R * 0.1, 0, 0, R);
  gr.addColorStop(0, '#fff6c8'); gr.addColorStop(0.55, '#ffd23f'); gr.addColorStop(1, '#d08a00');
  ctx.fillStyle = gr; ctx.fill();
  ctx.lineWidth = Math.max(2, R * 0.05); ctx.strokeStyle = '#fff'; ctx.stroke();
  ctx.beginPath(); ctx.ellipse(-R * 0.32, -R * 0.42, R * 0.16, R * 0.26, -0.5, 0, TAU);
  ctx.fillStyle = 'rgba(255,255,255,0.7)'; ctx.fill();
  ctx.restore();
  lifeRing(ctx, g, '#fff');
  label('+3', cx, cy + R * 1.3, g.S * 0.035, '#7a4a00');
}

function cactus(ctx, g) {
  const { cx, cy, R, arm } = g;
  ctx.save();
  ctx.globalAlpha = 0.35 + 0.65 * arm;
  ctx.translate(cx, cy);
  const body = (x, y, w, h) => { roundRect(ctx, x, y, w, h, w / 2); ctx.fill(); ctx.stroke(); };
  ctx.fillStyle = '#2fae5a'; ctx.strokeStyle = '#11552a'; ctx.lineWidth = Math.max(2, R * 0.05);
  body(-R * 0.85, -R * 0.35, R * 0.34, R * 0.75);   // left arm
  body(R * 0.51, -R * 0.65, R * 0.34, R * 0.75);    // right arm
  body(-R * 0.35, -R * 1.0, R * 0.7, R * 1.9);      // trunk
  ctx.fillStyle = '#fff';
  for (const [x, y] of [[-0.2, -0.7], [0.2, -0.45], [-0.15, 0.55], [0.18, 0.75], [-0.7, -0.1], [0.68, -0.4]]) {
    ctx.beginPath(); ctx.arc(x * R, y * R, R * 0.04, 0, TAU); ctx.fill();
  }
  ctx.translate(0, -R * 0.1);
  grumpy(ctx, R * 0.75, '#0b3a1c');
  ctx.restore();
}

function starItem(ctx, { cx, cy, R, b, t }) {
  const hue = (b.id * 53 + 40) % 360;
  glow(ctx, cx, cy, R * 0.8, `hsla(${hue},100%,80%,0.4)`);
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(t * 0.7 + b.id);
  starPath(ctx, R * 1.05, R * 0.48);
  const g = ctx.createRadialGradient(0, 0, R * 0.1, 0, 0, R);
  g.addColorStop(0, '#ffffff'); g.addColorStop(1, `hsl(${hue},100%,72%)`);
  ctx.fillStyle = g; ctx.fill();
  ctx.lineJoin = 'round'; ctx.lineWidth = Math.max(2, R * 0.06); ctx.strokeStyle = '#ffffff'; ctx.stroke();
  ctx.restore();
}

function rainbowStar(ctx, g) {
  const { cx, cy, R, t, label } = g;
  glow(ctx, cx, cy, R, 'rgba(255,170,255,0.5)');
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(-t * 1.4);
  starPath(ctx, R * 1.1, R * 0.5);
  const colors = ['#ff5d8f', '#ffb86b', '#ffe66d', '#7ee0a1', '#7cc7ff', '#b892ff'];
  const gr = ctx.createLinearGradient(-R, -R, R, R);
  colors.forEach((c, i) => gr.addColorStop(i / (colors.length - 1), c));
  ctx.fillStyle = gr; ctx.fill();
  ctx.lineJoin = 'round'; ctx.lineWidth = Math.max(2, R * 0.07); ctx.strokeStyle = '#fff'; ctx.stroke();
  ctx.restore();
  lifeRing(ctx, g, '#fff');
  label('+3', cx, cy + R * 1.3, g.S * 0.035, '#ff5da2');
}

function storm(ctx, g) {
  const { cx, cy, R, arm, t } = g;
  ctx.save();
  ctx.globalAlpha = 0.35 + 0.65 * arm;
  ctx.translate(cx, cy);
  // Lightning first, under the cloud.
  if (Math.sin(t * 7) > 0.2) {
    ctx.beginPath();
    ctx.moveTo(-R * 0.1, R * 0.2); ctx.lineTo(R * 0.15, R * 0.2); ctx.lineTo(-R * 0.05, R * 0.6);
    ctx.lineTo(R * 0.2, R * 0.6); ctx.lineTo(-R * 0.25, R * 1.25); ctx.lineTo(-R * 0.05, R * 0.75); ctx.lineTo(-R * 0.3, R * 0.75);
    ctx.closePath();
    ctx.fillStyle = '#ffe14d'; ctx.fill();
  }
  ctx.beginPath();
  for (const [x, y, r] of [[-0.5, 0.1, 0.42], [0, -0.2, 0.55], [0.5, 0.05, 0.45], [0.1, 0.25, 0.45]]) {
    ctx.moveTo(x * R + r * R, y * R);
    ctx.arc(x * R, y * R, r * R, 0, TAU);
  }
  const gr = ctx.createLinearGradient(0, -R * 0.8, 0, R * 0.7);
  gr.addColorStop(0, '#9aa3b5'); gr.addColorStop(1, '#4a5163');
  ctx.fillStyle = gr; ctx.fill();
  ctx.translate(0, -R * 0.05);
  grumpy(ctx, R * 0.8, '#1d2130');
  ctx.restore();
}

/* ================================================================
   Little helpers
   ================================================================ */

function grumpy(ctx, R, color) {
  const e = R * 0.28;
  ctx.strokeStyle = color; ctx.fillStyle = color;
  ctx.lineWidth = Math.max(2, R * 0.07); ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(-e * 1.4, -e * 0.9); ctx.lineTo(-e * 0.4, -e * 0.4);
  ctx.moveTo(e * 1.4, -e * 0.9); ctx.lineTo(e * 0.4, -e * 0.4);
  ctx.stroke();
  ctx.beginPath(); ctx.arc(-e * 0.8, -e * 0.05, e * 0.22, 0, TAU); ctx.fill();
  ctx.beginPath(); ctx.arc(e * 0.8, -e * 0.05, e * 0.22, 0, TAU); ctx.fill();
  ctx.beginPath(); ctx.arc(0, e * 1.3, e * 0.7, Math.PI * 1.15, Math.PI * 1.85); ctx.stroke();
}

function glow(ctx, cx, cy, R, color) {
  const g = ctx.createRadialGradient(cx, cy, R * 0.3, cx, cy, R * 1.9);
  g.addColorStop(0, color);
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.arc(cx, cy, R * 1.9, 0, TAU); ctx.fill();
}

function lifeRing(ctx, { cx, cy, R, left, S }, color) {
  ctx.beginPath();
  ctx.arc(cx, cy, R * 1.3, -Math.PI / 2, -Math.PI / 2 + TAU * left);
  ctx.strokeStyle = color;
  ctx.lineWidth = Math.max(2, S * 0.008);
  ctx.lineCap = 'round';
  ctx.stroke();
}

function starPath(ctx, ro, ri) {
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * TAU - Math.PI / 2;
    const r = i % 2 ? ri : ro;
    ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  ctx.closePath();
}

function sparkle(ctx, x, y, r) {
  ctx.save();
  ctx.translate(x, y);
  ctx.beginPath();
  ctx.moveTo(0, -r * 2); ctx.quadraticCurveTo(0, 0, r * 2, 0); ctx.quadraticCurveTo(0, 0, 0, r * 2);
  ctx.quadraticCurveTo(0, 0, -r * 2, 0); ctx.quadraticCurveTo(0, 0, 0, -r * 2);
  ctx.fillStyle = '#fffbe0';
  ctx.fill();
  ctx.restore();
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/* Pop colours per theme, picked once per sparkle. null means draw.js's
 * own colours. */
export function burstColor(themeId, kind, hue) {
  if (themeId === 'elf') {
    if (kind === 'bomb') return '#2a2a30';
    if (kind === 'gold') return Math.random() < 0.5 ? '#e0283c' : '#ffffff';
    return `hsl(${28 + (hue % 14)},65%,${45 + (hue % 20)}%)`;
  }
  if (themeId === 'rhino') {
    if (kind === 'bomb') return '#2fae5a';
    if (kind === 'gold') return null;
    return `hsl(${hue},90%,60%)`;
  }
  if (themeId === 'unicorn') {
    if (kind === 'bomb') return '#7a8296';
    return `hsl(${hue},100%,82%)`;
  }
  return null;
}
