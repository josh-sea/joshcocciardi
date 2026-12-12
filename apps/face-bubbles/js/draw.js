/* Everything you see on the play screen, drawn into one canvas.
 *
 * The canvas is the whole show: the camera picture, the bubbles, your face
 * ring, the sparkles, the score and the clock. That one canvas is what gets
 * recorded, and in a room it is also what your friends see, so they get
 * exactly your view with the bubbles you are chasing.
 */

import { TUNING, frameUnits } from './game.js';
import { drawCostume, drawItem, burstColor } from './costumes.js';
import { themeOf } from './themes.js';

const TAU = Math.PI * 2;

export function createRenderer(canvas) {
  const ctx = canvas.getContext('2d');
  let W = canvas.width, H = canvas.height, S = Math.min(W, H);
  let particles = [];
  let floaters = [];
  let rings = [];
  let shake = 0;
  let flash = null;
  let theme = 'classic';
  let snow = [];

  const P = (x, y) => [x * W, y * H];

  function size(w, h) {
    canvas.width = W = w;
    canvas.height = H = h;
    S = Math.min(W, H);
  }

  /* ---------- effects ---------- */

  function burst(ev) {
    const [cx, cy] = P(ev.x, ev.y);
    const R = (ev.r || 0.1) * S;
    const n = ev.kind === 'bomb' ? 26 : ev.kind === 'gold' ? 34 : 22;
    for (let i = 0; i < n; i++) {
      const a = Math.random() * TAU;
      const sp = (0.35 + Math.random() * 0.9) * S * (ev.kind === 'bomb' ? 0.9 : 0.75);
      particles.push({
        x: cx + Math.cos(a) * R * 0.8,
        y: cy + Math.sin(a) * R * 0.8,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp - S * 0.15,
        life: 0.5 + Math.random() * 0.45,
        age: 0,
        size: S * (0.006 + Math.random() * 0.012),
        kind: ev.kind,
        hue: Math.random() * 360,
      });
      const last = particles[particles.length - 1];
      last.color = burstColor(theme, ev.kind, Math.floor(last.hue));
    }
    rings.push({ x: cx, y: cy, r: R, age: 0, life: 0.35, kind: ev.kind });
    let text = ev.points > 0 ? `+${ev.points}` : `${ev.points}`;
    if (ev.kind === 'bubble' && theme === 'elf') text = `Nom! ${text}`;
    if (ev.kind === 'bubble' && theme === 'rhino') text = `Pop! ${text}`;
    floaters.push({ x: cx, y: cy - R * 0.2, text, age: 0, life: 0.9, kind: ev.kind });
    if (ev.kind === 'bomb') { shake = 0.35; flash = { color: 'rgba(255,40,60,', age: 0, life: 0.3 }; }
    if (ev.kind === 'gold') flash = { color: 'rgba(255,215,90,', age: 0, life: 0.25 };
  }

  function fizzle(ev) {
    const [cx, cy] = P(ev.x, ev.y);
    for (let i = 0; i < 8; i++) {
      const a = Math.random() * TAU;
      particles.push({
        x: cx, y: cy, vx: Math.cos(a) * S * 0.12, vy: Math.sin(a) * S * 0.12,
        life: 0.4, age: 0, size: S * 0.006, kind: 'fizzle', hue: 0,
      });
    }
  }

  function stepEffects(dt) {
    for (const p of particles) {
      p.age += dt;
      p.vy += S * 1.4 * dt;
      p.vx *= 0.985;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
    }
    particles = particles.filter((p) => p.age < p.life);
    for (const r of rings) r.age += dt;
    rings = rings.filter((r) => r.age < r.life);
    for (const f of floaters) f.age += dt;
    floaters = floaters.filter((f) => f.age < f.life);
    shake = Math.max(0, shake - dt);
    if (flash) { flash.age += dt; if (flash.age > flash.life) flash = null; }
  }

  function clearEffects() { particles = []; rings = []; floaters = []; shake = 0; flash = null; }

  /* ---------- pieces ---------- */

  function drawVideo(video, mirror) {
    if (!video || !video.videoWidth) {
      ctx.fillStyle = '#141a3a';
      ctx.fillRect(0, 0, W, H);
      return;
    }
    ctx.save();
    if (mirror) { ctx.translate(W, 0); ctx.scale(-1, 1); }
    ctx.drawImage(video, 0, 0, W, H);
    ctx.restore();
  }

  function bubble(b, t) {
    const [cx, cy] = P(b.x, b.y);
    const age = t - b.born;
    const grow = Math.min(1, age / 0.25);
    const wob = 1 + 0.035 * Math.sin(t * 4 + b.id);
    const R = b.r * S * wob * (0.4 + 0.6 * easeOut(grow));

    // A soft dark halo so the bubble reads against a bright wall too.
    ctx.beginPath();
    ctx.arc(cx, cy, R + S * 0.012, 0, TAU);
    ctx.strokeStyle = 'rgba(10,14,40,0.35)';
    ctx.lineWidth = S * 0.012;
    ctx.stroke();

    const body = ctx.createRadialGradient(cx - R * 0.3, cy - R * 0.35, R * 0.05, cx, cy, R);
    body.addColorStop(0, 'rgba(255,255,255,0.18)');
    body.addColorStop(0.7, 'rgba(200,230,255,0.08)');
    body.addColorStop(0.9, `hsla(${(t * 60 + b.id * 47) % 360},95%,72%,0.45)`);
    body.addColorStop(1, 'rgba(255,255,255,0.95)');
    ctx.beginPath();
    ctx.arc(cx, cy, R, 0, TAU);
    ctx.fillStyle = body;
    ctx.fill();

    // Rainbow sheen around the rim.
    ctx.save();
    ctx.lineWidth = Math.max(2, S * 0.008);
    for (let i = 0; i < 6; i++) {
      const a0 = (i / 6) * TAU + t * 0.8;
      ctx.beginPath();
      ctx.arc(cx, cy, R * 0.93, a0, a0 + TAU / 6);
      ctx.strokeStyle = `hsla(${(i * 60 + t * 90) % 360},100%,75%,0.55)`;
      ctx.stroke();
    }
    ctx.restore();

    ctx.beginPath();
    ctx.arc(cx, cy, R, 0, TAU);
    ctx.strokeStyle = 'rgba(255,255,255,0.95)';
    ctx.lineWidth = Math.max(2, S * 0.007);
    ctx.stroke();

    // The shine.
    ctx.beginPath();
    ctx.ellipse(cx - R * 0.38, cy - R * 0.42, R * 0.24, R * 0.13, -0.7, 0, TAU);
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    ctx.fill();
    ctx.beginPath();
    ctx.arc(cx + R * 0.42, cy + R * 0.38, R * 0.06, 0, TAU);
    ctx.fillStyle = 'rgba(255,255,255,0.6)';
    ctx.fill();
  }

  function gold(b, t) {
    const [cx, cy] = P(b.x, b.y);
    const age = t - b.born;
    const left = Math.max(0, 1 - age / b.life);
    const R = b.r * S * (0.5 + 0.5 * easeOut(Math.min(1, age / 0.2))) * (1 + 0.06 * Math.sin(t * 12));

    const glow = ctx.createRadialGradient(cx, cy, R * 0.4, cx, cy, R * 1.9);
    glow.addColorStop(0, 'rgba(255,220,90,0.55)');
    glow.addColorStop(1, 'rgba(255,200,60,0)');
    ctx.fillStyle = glow;
    ctx.beginPath(); ctx.arc(cx, cy, R * 1.9, 0, TAU); ctx.fill();

    const body = ctx.createRadialGradient(cx - R * 0.3, cy - R * 0.3, R * 0.1, cx, cy, R);
    body.addColorStop(0, '#fff6c8');
    body.addColorStop(0.55, '#ffd23f');
    body.addColorStop(1, '#e09b00');
    ctx.beginPath(); ctx.arc(cx, cy, R, 0, TAU);
    ctx.fillStyle = body; ctx.fill();
    ctx.lineWidth = Math.max(2, S * 0.006);
    ctx.strokeStyle = '#fff'; ctx.stroke();

    // How long it has left, as a ring running down.
    ctx.beginPath();
    ctx.arc(cx, cy, R * 1.22, -Math.PI / 2, -Math.PI / 2 + TAU * left);
    ctx.strokeStyle = 'rgba(255,255,255,0.9)';
    ctx.lineWidth = Math.max(2, S * 0.008);
    ctx.lineCap = 'round';
    ctx.stroke();

    star(cx, cy, R * 0.5, R * 0.22, t * 2);
    ctx.fillStyle = '#fff'; ctx.fill();
    label(`+3`, cx, cy + R * 0.95, S * 0.035, '#7a4a00');
  }

  function bomb(b, t) {
    const [cx, cy] = P(b.x, b.y);
    const age = t - b.born;
    const arm = Math.min(1, age / TUNING.bombArm);
    const left = Math.max(0, 1 - age / b.life);
    const R = b.r * S * (0.3 + 0.7 * easeOut(arm)) * (1 + 0.05 * Math.sin(t * 9));
    const spikes = 12;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(t * 0.8 + b.id);
    ctx.beginPath();
    for (let i = 0; i <= spikes * 2; i++) {
      const a = (i / (spikes * 2)) * TAU;
      const rr = i % 2 ? R * 0.82 : R * 1.12;
      ctx.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
    }
    ctx.closePath();
    const body = ctx.createRadialGradient(-R * 0.3, -R * 0.3, R * 0.1, 0, 0, R * 1.1);
    body.addColorStop(0, '#ff8a8a');
    body.addColorStop(0.6, '#e0233a');
    body.addColorStop(1, '#7a0716');
    ctx.fillStyle = body;
    ctx.globalAlpha = 0.35 + 0.65 * arm;
    ctx.fill();
    ctx.lineWidth = Math.max(2, S * 0.005);
    ctx.strokeStyle = '#2a0006';
    ctx.stroke();
    ctx.restore();

    // A grumpy face, so kids know to stay away.
    ctx.save();
    ctx.translate(cx, cy);
    ctx.globalAlpha = 0.35 + 0.65 * arm;
    ctx.strokeStyle = '#1a0004';
    ctx.lineWidth = Math.max(2, S * 0.006);
    ctx.lineCap = 'round';
    const e = R * 0.28;
    ctx.beginPath();
    ctx.moveTo(-e * 1.4, -e * 0.9); ctx.lineTo(-e * 0.4, -e * 0.4);
    ctx.moveTo(e * 1.4, -e * 0.9); ctx.lineTo(e * 0.4, -e * 0.4);
    ctx.stroke();
    ctx.fillStyle = '#1a0004';
    ctx.beginPath(); ctx.arc(-e * 0.8, -e * 0.05, e * 0.22, 0, TAU); ctx.fill();
    ctx.beginPath(); ctx.arc(e * 0.8, -e * 0.05, e * 0.22, 0, TAU); ctx.fill();
    ctx.beginPath(); ctx.arc(0, e * 1.3, e * 0.7, Math.PI * 1.15, Math.PI * 1.85); ctx.stroke();
    ctx.restore();

    if (arm >= 1) {
      ctx.beginPath();
      ctx.arc(cx, cy, R * 1.3, -Math.PI / 2, -Math.PI / 2 + TAU * left);
      ctx.strokeStyle = 'rgba(255,80,100,0.7)';
      ctx.lineWidth = Math.max(2, S * 0.005);
      ctx.stroke();
    }
  }

  function faceRing(f, t, hot) {
    const [cx, cy] = P(f.x, f.y);
    const R = f.r * S;
    const fade = f.missing ? 0.35 : 1;
    ctx.save();
    ctx.globalAlpha = fade;
    ctx.lineWidth = Math.max(3, S * 0.01);
    ctx.strokeStyle = 'rgba(10,14,40,0.4)';
    ctx.beginPath(); ctx.arc(cx, cy, R, 0, TAU); ctx.stroke();
    ctx.setLineDash([R * 0.32, R * 0.16]);
    ctx.lineDashOffset = -t * R * 0.8;
    ctx.strokeStyle = hot ? '#3ddc97' : '#ffffff';
    ctx.lineWidth = Math.max(2, S * 0.007);
    ctx.beginPath(); ctx.arc(cx, cy, R, 0, TAU); ctx.stroke();
    ctx.setLineDash([]);
    // A little dot at the centre: this is the bit that has to reach the bubble.
    ctx.fillStyle = hot ? '#3ddc97' : 'rgba(255,255,255,0.9)';
    ctx.beginPath(); ctx.arc(cx, cy, Math.max(3, S * 0.008), 0, TAU); ctx.fill();
    ctx.restore();
  }

  function drawEffects() {
    for (const r of rings) {
      const k = r.age / r.life;
      ctx.beginPath();
      ctx.arc(r.x, r.y, r.r * (1 + k * 0.9), 0, TAU);
      ctx.strokeStyle = r.kind === 'bomb' ? `rgba(255,70,90,${1 - k})` : r.kind === 'gold' ? `rgba(255,220,90,${1 - k})` : `rgba(255,255,255,${1 - k})`;
      ctx.lineWidth = Math.max(2, S * 0.012 * (1 - k));
      ctx.stroke();
    }
    for (const p of particles) {
      const k = 1 - p.age / p.life;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size * (0.5 + 0.5 * k), 0, TAU);
      if (p.color) {
        ctx.save();
        ctx.globalAlpha = k;
        ctx.fillStyle = p.color;
        ctx.fill();
        ctx.restore();
        continue;
      }
      ctx.fillStyle =
        p.kind === 'gold' ? `rgba(255,${200 + Math.floor(55 * k)},80,${k})`
        : p.kind === 'bomb' ? `rgba(${120 + Math.floor(100 * k)},30,40,${k})`
        : p.kind === 'fizzle' ? `rgba(255,255,255,${k * 0.6})`
        : `hsla(${p.hue},90%,80%,${k})`;
      ctx.fill();
    }
    for (const f of floaters) {
      const k = f.age / f.life;
      const color = f.kind === 'bomb' ? '#ff4d6d' : f.kind === 'gold' ? '#ffd23f' : '#ffffff';
      ctx.save();
      ctx.globalAlpha = 1 - k * k;
      label(f.text, f.x, f.y - k * S * 0.12, S * (0.07 + 0.03 * Math.sin(Math.min(1, k * 3) * Math.PI)), color);
      ctx.restore();
    }
  }

  function hud({ score, left, secs, name, mode }) {
    const pad = S * 0.03;
    const h = S * 0.085;
    // Score, top left.
    const scoreText = String(score);
    ctx.font = `800 ${h * 0.62}px Fredoka, system-ui, sans-serif`;
    const tw = ctx.measureText(scoreText).width;
    const bw = tw + h * 1.25;
    pill(pad, pad, bw, h, 'rgba(10,14,40,0.62)');
    if (theme === 'classic') {
      ctx.beginPath();
      ctx.arc(pad + h * 0.5, pad + h * 0.5, h * 0.3, 0, TAU);
      ctx.fillStyle = 'rgba(255,255,255,0.25)'; ctx.fill();
      ctx.strokeStyle = '#fff'; ctx.lineWidth = Math.max(1.5, h * 0.06); ctx.stroke();
    } else {
      ctx.font = `${h * 0.55}px system-ui, "Apple Color Emoji", "Segoe UI Emoji", sans-serif`;
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(themeOf(theme).emoji, pad + h * 0.5, pad + h * 0.54);
    }
    ctx.fillStyle = '#fff';
    ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    ctx.fillText(scoreText, pad + h * 0.95, pad + h * 0.53);

    // Name, top centre, so a clip says whose round it was.
    if (name) {
      ctx.font = `700 ${h * 0.4}px Fredoka, system-ui, sans-serif`;
      const nw = ctx.measureText(name).width + h * 0.6;
      pill(W / 2 - nw / 2, pad + h * 0.15, nw, h * 0.7, 'rgba(10,14,40,0.5)');
      ctx.fillStyle = '#fff'; ctx.textAlign = 'center';
      ctx.fillText(name, W / 2, pad + h * 0.52);
    }

    // Clock, top right: a ring that runs down, red for the last five seconds.
    if (mode === 'playing' && Number.isFinite(left)) {
      const cx = W - pad - h * 0.5, cy = pad + h * 0.5, r = h * 0.5;
      const urgent = left <= 5;
      const pulse = urgent ? 1 + 0.08 * Math.sin(performance.now() / 80) : 1;
      ctx.beginPath(); ctx.arc(cx, cy, r * pulse, 0, TAU);
      ctx.fillStyle = urgent ? 'rgba(200,20,50,0.75)' : 'rgba(10,14,40,0.62)'; ctx.fill();
      ctx.beginPath();
      ctx.arc(cx, cy, r * 0.82 * pulse, -Math.PI / 2, -Math.PI / 2 + TAU * (left / secs));
      ctx.strokeStyle = urgent ? '#fff' : '#ffd23f';
      ctx.lineWidth = Math.max(2, h * 0.1); ctx.lineCap = 'round'; ctx.stroke();
      ctx.font = `800 ${h * 0.42}px Fredoka, system-ui, sans-serif`;
      ctx.fillStyle = '#fff'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(String(Math.ceil(left)), cx, cy + h * 0.02);
    }
  }

  function overlay(o) {
    if (!o) return;
    if (o.dim) { ctx.fillStyle = `rgba(10,14,40,${o.dim})`; ctx.fillRect(0, 0, W, H); }
    if (o.big) {
      const k = o.pop == null ? 1 : 1 + 0.25 * (1 - o.pop);
      label(o.big, W / 2, H / 2 - (o.small ? S * 0.05 : 0), S * 0.22 * k, o.color || '#fff');
    }
    if (o.small) label(o.small, W / 2, H / 2 + S * (o.big ? 0.12 : 0), S * 0.06, '#fff');
    if (o.tiny) label(o.tiny, W / 2, H / 2 + S * (o.big ? 0.2 : 0.08), S * 0.038, 'rgba(255,255,255,0.9)');
  }

  /* ---------- helpers ---------- */

  function label(text, x, y, px, color) {
    ctx.font = `800 ${px}px Fredoka, system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.lineWidth = Math.max(3, px * 0.16);
    ctx.strokeStyle = 'rgba(10,14,40,0.85)';
    ctx.strokeText(text, x, y);
    ctx.fillStyle = color;
    ctx.fillText(text, x, y);
  }

  function pill(x, y, w, h, fill) {
    const r = h / 2;
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
  }

  function star(cx, cy, ro, ri, rot) {
    ctx.beginPath();
    for (let i = 0; i < 10; i++) {
      const a = rot + (i / 10) * TAU - Math.PI / 2;
      const r = i % 2 ? ri : ro;
      ctx.lineTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
    }
    ctx.closePath();
  }

  /**
   * Draw one frame.
   * @param {object} f
   * @param {HTMLVideoElement} f.video
   * @param {boolean} f.mirror
   * @param {object|null} f.game   the round, or null between rounds
   * @param {Array} f.faces        smoothed face rings, in view space
   * @param {Set} f.hot            ids of faces touching a bubble right now
   * @param {object} f.hud         { score, left, secs, name, mode }
   * @param {object|null} f.overlay
   * @param {number} f.dt
   */
  /* Gentle snowfall for the holiday theme. */
  function drawSnow(dt) {
    while (snow.length < 40) snow.push({ x: Math.random() * W, y: Math.random() * H, r: S * (0.003 + Math.random() * 0.006), v: S * (0.04 + Math.random() * 0.06), ph: Math.random() * TAU });
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    for (const f of snow) {
      f.y += f.v * dt;
      f.ph += dt;
      if (f.y > H + 10) { f.y = -10; f.x = Math.random() * W; }
      ctx.beginPath();
      ctx.arc(f.x + Math.sin(f.ph) * S * 0.01, f.y, f.r, 0, TAU);
      ctx.fill();
    }
  }

  function themedItem(b, t) {
    const [cx, cy] = P(b.x, b.y);
    const age = t - b.born;
    const left = Number.isFinite(b.life) ? Math.max(0, 1 - age / b.life) : 1;
    const arm = b.kind === 'bomb' ? Math.min(1, age / TUNING.bombArm) : 1;
    const grow = b.kind === 'bomb' ? 0.3 + 0.7 * easeOut(arm) : 0.4 + 0.6 * easeOut(Math.min(1, age / 0.25));
    const wob = 1 + 0.03 * Math.sin(t * 4 + b.id);
    const R = b.r * S * grow * wob;
    return drawItem(ctx, theme, b.kind, { cx, cy, R, age, left, arm, b, t, S, label });
  }

  function frame({ video, mirror, game, faces = [], hot = new Set(), hud: h, overlay: o, dt = 1 / 60, theme: th = 'classic' }) {
    if (th !== theme) { theme = th; snow = []; }
    stepEffects(dt);
    ctx.save();
    if (shake > 0) {
      const m = S * 0.02 * (shake / 0.35);
      ctx.translate((Math.random() - 0.5) * m, (Math.random() - 0.5) * m);
    }
    drawVideo(video, mirror);
    if (game) {
      const t = game.t;
      for (const b of game.bubbles) {
        if (theme !== 'classic' && themedItem(b, t)) continue;
        if (b.kind === 'bubble') bubble(b, t);
        else if (b.kind === 'gold') gold(b, t);
        else bomb(b, t);
      }
    }
    const now = performance.now() / 1000;
    const { fw, fh } = frameUnits(W, H);
    for (const face of faces) {
      if (theme !== 'classic' && face.w) drawCostume(ctx, theme, face, { W, H, S, t: now, fw, fh });
      else faceRing(face, now, hot.has(face.id));
    }
    if (theme === 'elf') drawSnow(dt);
    drawEffects();
    ctx.restore();
    if (flash) {
      ctx.fillStyle = flash.color + (0.35 * (1 - flash.age / flash.life)) + ')';
      ctx.fillRect(0, 0, W, H);
    }
    if (h) hud(h);
    overlay(o);
  }

  return { size, frame, burst, fizzle, clearEffects, get width() { return W; }, get height() { return H; } };
}

const easeOut = (k) => 1 - Math.pow(1 - k, 3);
