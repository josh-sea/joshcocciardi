import { BALLOON_COLORS } from "./partyColors";
import "./carnival.css";

/* --------------------------------------------------------------------------
   The carnival dart game. A hidden prize: catch a contact balloon in the air.

   Rows of balloons slide past a booth wall. A dart launcher sits on the
   counter. On a phone, the left thumb is a joystick that aims it and a tap
   anywhere on the right half fires. With a mouse, it aims at the pointer
   and a click fires; arrow keys and space work too.

   A marquee sign drops in with the clock and the score: READY, GO, thirty
   seconds, then TIME. It shows the score and the best on this device, then
   swings away and the game closes itself.

   Plain DOM and canvas, no React, so it can open over any page.
   -------------------------------------------------------------------------- */

const ROUND_S = 30;
const FIRE_GAP = 0.2;
const DART_SPEED = 1150;
const BEST_KEY = "carnival-best";
const MIN_AIM = -Math.PI + 0.22;
const MAX_AIM = -0.22;

const rnd = (a, b) => a + Math.random() * (b - a);
const clampAim = (a) => {
  if (a > MAX_AIM && a <= Math.PI / 2) return MAX_AIM;
  if (a > Math.PI / 2 || a < MIN_AIM) return MIN_AIM;
  return a;
};
const readBest = () => {
  try {
    return parseInt(localStorage.getItem(BEST_KEY), 10) || 0;
  } catch {
    return 0;
  }
};
const saveBest = (n) => {
  try {
    localStorage.setItem(BEST_KEY, String(n));
  } catch {
    /* private mode */
  }
};

let open = false;

export function openCarnival({ color, onClose } = {}) {
  if (open) return;
  open = true;

  const root = document.createElement("div");
  root.className = "carnival";
  root.setAttribute("role", "dialog");
  root.setAttribute("aria-label", "Carnival dart game");
  root.innerHTML = `
    <canvas class="carn-canvas"></canvas>
    <div class="carn-sign" aria-live="polite">
      <div class="carn-sign-face">
        <div class="carn-cell"><small>TIME</small><b class="carn-time">${ROUND_S}</b></div>
        <div class="carn-cell"><small>SCORE</small><b class="carn-score">0</b></div>
      </div>
      <div class="carn-banner"></div>
    </div>
    <div class="carn-hint"></div>
    <button type="button" class="carn-close" aria-label="Close the game">✕</button>`;
  document.body.appendChild(root);
  const prevOverflow = document.body.style.overflow;
  document.body.style.overflow = "hidden";

  const canvas = root.querySelector("canvas");
  const ctx = canvas.getContext("2d");
  const sign = root.querySelector(".carn-sign");
  const timeEl = root.querySelector(".carn-time");
  const scoreEl = root.querySelector(".carn-score");
  const banner = root.querySelector(".carn-banner");
  const hint = root.querySelector(".carn-hint");
  const closeBtn = root.querySelector(".carn-close");

  const coarse = window.matchMedia("(pointer: coarse)").matches;
  hint.innerHTML = coarse
    ? "<b>Left thumb</b> aims · <b>tap the right side</b> to fire"
    : "<b>Aim</b> with the mouse · <b>click</b> to fire · ← → and space work too";

  let W = 0;
  let H = 0;
  let R = 24;
  let rows = [];
  const size = () => {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    W = window.innerWidth;
    H = window.innerHeight;
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    R = Math.max(16, Math.min(32, Math.min(W, H) * 0.045));
    buildRows();
  };

  // Three rails of balloons, alternating directions, faster further back.
  const newBalloon = (first) => {
    // The balloon that started it all shows up first, in the front row.
    let c;
    if (first && color) c = BALLOON_COLORS.find((b) => b[0] === color) || BALLOON_COLORS[0];
    else c = BALLOON_COLORS[Math.floor(Math.random() * BALLOON_COLORS.length)];
    return { c, alive: true, back: 0, gold: !first && Math.random() < 0.08, bob: rnd(0, Math.PI * 2) };
  };
  const buildRows = () => {
    const ys = [0.3, 0.42, 0.54];
    const old = rows;
    rows = ys.map((fy, i) => {
      const gap = R * 3.1;
      const n = Math.ceil((W + gap * 2) / gap) + 1;
      const prev = old[i];
      return {
        y: H * fy,
        gap,
        span: n * gap,
        x: prev ? prev.x : rnd(0, gap),
        speed: (70 + (2 - i) * 28) * (i % 2 ? -1 : 1) * Math.max(0.7, Math.min(1.3, W / 900)),
        items: Array.from({ length: n }, (_, k) => (prev && prev.items[k]) || newBalloon(i === 2 && k === 2)),
      };
    });
  };

  const best0 = readBest();
  let score = 0;
  let phase = "intro"; // intro | play | end | closing
  let clock = 0; // seconds into the current phase
  let left = ROUND_S;
  let aim = -Math.PI / 2;
  let cool = 0;
  let recoil = 0;
  const darts = [];
  const bits = [];
  const texts = [];
  const keys = { left: false, right: false };
  let stick = null; // { id, ox, oy, x, y }
  let raf = 0;
  let last = performance.now();
  let ended = false;

  const launcher = () => ({ x: W / 2, y: H - Math.max(54, H * 0.09) });

  const setBanner = (html, cls = "") => {
    banner.className = `carn-banner ${cls}`;
    banner.innerHTML = html;
  };

  const fire = () => {
    if (phase !== "play" || cool > 0) return;
    cool = FIRE_GAP;
    recoil = 1;
    const L = launcher();
    const len = R * 2.1;
    darts.push({
      x: L.x + Math.cos(aim) * len,
      y: L.y + Math.sin(aim) * len,
      vx: Math.cos(aim) * DART_SPEED,
      vy: Math.sin(aim) * DART_SPEED,
      hits: 0,
    });
  };

  const pop = (b, x, y, dart) => {
    b.alive = false;
    b.back = rnd(1.4, 2.6);
    dart.hits += 1;
    let pts = b.gold ? 50 : 10;
    if (dart.hits > 1) pts *= dart.hits;
    score += pts;
    scoreEl.textContent = score;
    for (let i = 0; i < 14; i++) {
      const a = rnd(0, Math.PI * 2);
      const v = rnd(80, 300);
      bits.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 60, life: 0.7, color: b.gold ? "#ffd84a" : b.c[0], r: rnd(-6, 6) });
    }
    texts.push({ x, y, text: dart.hits > 1 ? `+${pts} ×${dart.hits}!` : `+${pts}`, life: 0.9, gold: b.gold || dart.hits > 1 });
  };

  // ── Input ──────────────────────────────────────────────────────────────
  const aimAt = (x, y) => {
    const L = launcher();
    aim = clampAim(Math.atan2(y - L.y, x - L.x));
  };
  const onDown = (e) => {
    if (e.target === closeBtn) return;
    if (phase === "end" && clock > 1.4) {
      finish();
      return;
    }
    if (e.pointerType === "mouse") {
      aimAt(e.clientX, e.clientY);
      fire();
      return;
    }
    if (e.clientX < W / 2) {
      if (!stick) stick = { id: e.pointerId, ox: e.clientX, oy: e.clientY, x: e.clientX, y: e.clientY };
    } else {
      fire();
    }
  };
  const onMove = (e) => {
    if (e.pointerType === "mouse") {
      aimAt(e.clientX, e.clientY);
      return;
    }
    if (stick && e.pointerId === stick.id) {
      let dx = e.clientX - stick.ox;
      let dy = e.clientY - stick.oy;
      const d = Math.hypot(dx, dy);
      const max = 56;
      if (d > max) {
        dx = (dx / d) * max;
        dy = (dy / d) * max;
      }
      stick.x = stick.ox + dx;
      stick.y = stick.oy + dy;
      if (d > 8) aim = clampAim(Math.atan2(dy, dx));
    }
  };
  const onUp = (e) => {
    if (stick && e.pointerId === stick.id) stick = null;
  };
  const onKey = (e) => {
    if (e.key === "Escape") {
      e.preventDefault();
      finish();
    } else if (e.key === "ArrowLeft" || e.key === "a") {
      keys.left = e.type === "keydown";
    } else if (e.key === "ArrowRight" || e.key === "d") {
      keys.right = e.type === "keydown";
    } else if ((e.key === " " || e.key === "Enter" || e.key === "ArrowUp") && e.type === "keydown") {
      e.preventDefault();
      if (phase === "end" && clock > 1.4) finish();
      else fire();
    }
  };

  root.addEventListener("pointerdown", onDown);
  root.addEventListener("pointermove", onMove);
  root.addEventListener("pointerup", onUp);
  root.addEventListener("pointercancel", onUp);
  window.addEventListener("keydown", onKey);
  window.addEventListener("keyup", onKey);
  window.addEventListener("resize", size);
  closeBtn.addEventListener("click", () => finish());

  // ── Drawing ────────────────────────────────────────────────────────────
  const drawBooth = () => {
    // Back wall: deep blue with a dusk glow at the counter.
    const g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, "#0a1633");
    g.addColorStop(0.55, "#1e3d6e");
    g.addColorStop(1, "#3d5c87");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);

    // Little stars on the wall.
    ctx.fillStyle = "rgba(255, 240, 220, 0.18)";
    for (let i = 0; i < 40; i++) {
      const x = (i * 97) % W;
      const y = H * 0.14 + ((i * 53) % Math.max(1, H * 0.5));
      ctx.fillRect(x, y, 2, 2);
    }

    // Rails.
    ctx.strokeStyle = "rgba(235, 174, 126, 0.35)";
    ctx.lineWidth = 3;
    rows.forEach((row) => {
      ctx.beginPath();
      ctx.moveTo(0, row.y + R * 1.9);
      ctx.lineTo(W, row.y + R * 1.9);
      ctx.stroke();
    });

    // Tent valance: red and cream stripes with a scalloped hem.
    const top = Math.max(46, H * 0.1);
    const stripe = Math.max(34, W / 14);
    for (let x = 0, i = 0; x < W; x += stripe, i++) {
      ctx.fillStyle = i % 2 ? "#f6efe2" : "#d8312d";
      ctx.fillRect(x, 0, stripe, top);
      ctx.beginPath();
      ctx.arc(x + stripe / 2, top, stripe / 2, 0, Math.PI);
      ctx.fill();
    }
    ctx.fillStyle = "rgba(0, 0, 0, 0.18)";
    ctx.fillRect(0, top - 4, W, 4);

    // The counter.
    const cy = H - Math.max(40, H * 0.06);
    const wood = ctx.createLinearGradient(0, cy, 0, H);
    wood.addColorStop(0, "#c77a3a");
    wood.addColorStop(1, "#7a4218");
    ctx.fillStyle = wood;
    ctx.fillRect(0, cy, W, H - cy);
    ctx.fillStyle = "#e66c27";
    ctx.fillRect(0, cy, W, 6);
  };

  const drawBalloon = (x, y, b, t) => {
    const ry = R * 1.18;
    const fill = b.gold ? "#ffcf33" : b.c[0];
    // String.
    ctx.strokeStyle = "rgba(255, 255, 255, 0.45)";
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(x, y + ry);
    ctx.quadraticCurveTo(x + Math.sin(t * 3 + b.bob) * 5, y + ry + R * 0.5, x, y + R * 1.9);
    ctx.stroke();
    // Body.
    ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.ellipse(x, y, R, ry, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "rgba(0, 0, 0, 0.25)";
    ctx.lineWidth = 1;
    ctx.stroke();
    // Knot.
    ctx.beginPath();
    ctx.moveTo(x - 4, y + ry + 4);
    ctx.lineTo(x + 4, y + ry + 4);
    ctx.lineTo(x, y + ry - 1);
    ctx.fill();
    // Shine.
    ctx.fillStyle = "rgba(255, 255, 255, 0.55)";
    ctx.beginPath();
    ctx.ellipse(x - R * 0.35, y - ry * 0.4, R * 0.18, R * 0.3, -0.5, 0, Math.PI * 2);
    ctx.fill();
    if (b.gold) {
      ctx.fillStyle = "#7a4a00";
      ctx.font = `800 ${Math.round(R * 0.7)}px "Schibsted Grotesk", system-ui, sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText("★", x, y + 1);
    }
  };

  const drawDart = (x, y, a) => {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(a);
    const L = R * 1.3;
    ctx.fillStyle = "#e9e4da";
    ctx.fillRect(-L, -1.5, L, 3);
    ctx.fillStyle = "#c9ccd3";
    ctx.beginPath();
    ctx.moveTo(0, -3);
    ctx.lineTo(9, 0);
    ctx.lineTo(0, 3);
    ctx.fill();
    ctx.fillStyle = "#e0302f";
    ctx.beginPath();
    ctx.moveTo(-L, 0);
    ctx.lineTo(-L - 8, -7);
    ctx.lineTo(-L + 6, 0);
    ctx.lineTo(-L - 8, 7);
    ctx.fill();
    ctx.restore();
  };

  const drawLauncher = () => {
    const L = launcher();
    const back = recoil * 7;
    // Aim guide: a dotted line, like the ride's targeting light.
    if (phase === "play") {
      ctx.save();
      ctx.setLineDash([3, 9]);
      ctx.strokeStyle = "rgba(255, 255, 255, 0.28)";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(L.x + Math.cos(aim) * R * 2.4, L.y + Math.sin(aim) * R * 2.4);
      ctx.lineTo(L.x + Math.cos(aim) * H * 0.5, L.y + Math.sin(aim) * H * 0.5);
      ctx.stroke();
      ctx.restore();
    }
    // Barrel.
    ctx.save();
    ctx.translate(L.x, L.y);
    ctx.rotate(aim);
    ctx.translate(-back, 0);
    const bl = R * 2.1;
    const bw = R * 0.75;
    ctx.fillStyle = "#2b67d8";
    ctx.fillRect(0, -bw / 2, bl, bw);
    ctx.fillStyle = "#f5c400";
    ctx.fillRect(bl * 0.35, -bw / 2, bl * 0.14, bw);
    ctx.fillRect(bl * 0.7, -bw / 2, bl * 0.14, bw);
    ctx.fillStyle = "#1c1c22";
    ctx.fillRect(bl - 5, -bw / 2 - 2, 7, bw + 4);
    if (cool <= 0 && phase === "play") drawDart(bl + 4, 0, 0);
    ctx.restore();
    // Base: a striped drum.
    const br = R * 1.15;
    ctx.fillStyle = "#e0302f";
    ctx.beginPath();
    ctx.arc(L.x, L.y, br, Math.PI, 0);
    ctx.fill();
    ctx.fillStyle = "#f6efe2";
    for (let i = 1; i < 6; i += 2) {
      ctx.beginPath();
      ctx.moveTo(L.x, L.y);
      ctx.arc(L.x, L.y, br, Math.PI + (i * Math.PI) / 6, Math.PI + ((i + 1) * Math.PI) / 6);
      ctx.fill();
    }
    ctx.fillStyle = "#f5c400";
    ctx.beginPath();
    ctx.arc(L.x, L.y, R * 0.32, 0, Math.PI * 2);
    ctx.fill();
  };

  const drawStick = () => {
    if (!stick) return;
    ctx.fillStyle = "rgba(255, 255, 255, 0.12)";
    ctx.strokeStyle = "rgba(255, 255, 255, 0.4)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(stick.ox, stick.oy, 56, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = "rgba(255, 255, 255, 0.75)";
    ctx.beginPath();
    ctx.arc(stick.x, stick.y, 24, 0, Math.PI * 2);
    ctx.fill();
  };

  // ── The loop ───────────────────────────────────────────────────────────
  let t = 0;
  let dt = 0;

  // Move a dart and pop whatever its tip touches. It keeps going, so one
  // dart can take out a few in a line (and scores a combo).
  const hitTest = (d) => {
    d.x += d.vx * dt;
    d.y += d.vy * dt;
    const tipx = d.x + (d.vx / DART_SPEED) * 9;
    const tipy = d.y + (d.vy / DART_SPEED) * 9;
    rows.forEach((row) => {
      if (Math.abs(tipy - row.y) > R * 1.4) return;
      row.items.forEach((b, k) => {
        if (!b.alive) return;
        const bx = ((row.x + k * row.gap) % row.span) - row.gap;
        const by = row.y + Math.sin(t * 2 + b.bob) * 3;
        const ex = (tipx - bx) / R;
        const ey = (tipy - by) / (R * 1.18);
        if (ex * ex + ey * ey < 1.1) pop(b, bx, by, d);
      });
    });
  };
  const step = (now) => {
    const raw = (now - last) / 1000;
    dt = Math.min(0.033, raw);
    last = now;
    t += dt;
    clock += Math.min(raw, 0.25); // the round runs on real time, even if frames drop

    // Phases and the sign.
    if (phase === "intro") {
      if (clock < 1.1) setBanner("READY?", "is-big");
      else if (clock < 1.9) setBanner("AIM!", "is-big");
      else if (clock < 2.5) setBanner("GO!", "is-big is-go");
      else {
        phase = "play";
        clock = 0;
        setBanner("");
      }
    } else if (phase === "play") {
      left = Math.max(0, ROUND_S - clock);
      timeEl.textContent = Math.ceil(left);
      sign.classList.toggle("is-hurry", left <= 5);
      if (left <= 0) {
        phase = "end";
        clock = 0;
        sign.classList.remove("is-hurry");
        setBanner("TIME!", "is-big is-time");
      }
    } else if (phase === "end") {
      if (clock > 1.2 && !banner.dataset.done) {
        banner.dataset.done = "1";
        const best = Math.max(best0, score);
        if (score > best0) saveBest(score);
        setBanner(
          `<span class="carn-final">${score} <small>points</small></span>` +
            (score > best0 && score > 0
              ? `<span class="carn-best is-new">New best!</span>`
              : `<span class="carn-best">Best ${best}</span>`),
          "is-result"
        );
      }
      if (clock > 4.6) finish();
    }

    if (keys.left) aim = clampAim(aim - 2.2 * dt);
    if (keys.right) aim = clampAim(aim + 2.2 * dt);
    cool = Math.max(0, cool - dt);
    recoil = Math.max(0, recoil - dt * 6);

    // Balloons ride their rails; popped ones come back after a moment.
    rows.forEach((row) => {
      row.x = (((row.x + row.speed * dt) % row.span) + row.span) % row.span;
      row.items.forEach((b) => {
        if (!b.alive) {
          b.back -= dt;
          if (b.back <= 0) Object.assign(b, newBalloon(false));
        }
      });
    });

    // Darts.
    darts.forEach(hitTest);
    for (let i = darts.length - 1; i >= 0; i--) {
      const d = darts[i];
      if (d.x < -40 || d.x > W + 40 || d.y < -40) darts.splice(i, 1);
    }

    // Draw.
    drawBooth();
    rows.forEach((row) => {
      row.items.forEach((b, k) => {
        if (!b.alive) return;
        const bx = ((row.x + k * row.gap) % row.span) - row.gap;
        drawBalloon(bx, row.y + Math.sin(t * 2 + b.bob) * 3, b, t);
      });
    });
    darts.forEach((d) => drawDart(d.x, d.y, Math.atan2(d.vy, d.vx)));
    for (let i = bits.length - 1; i >= 0; i--) {
      const p = bits[i];
      p.life -= dt;
      if (p.life <= 0) {
        bits.splice(i, 1);
        continue;
      }
      p.vy += 600 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      ctx.save();
      ctx.globalAlpha = Math.min(1, p.life * 2);
      ctx.translate(p.x, p.y);
      ctx.rotate(p.r * t);
      ctx.fillStyle = p.color;
      ctx.fillRect(-4, -2.5, 8, 5);
      ctx.restore();
    }
    for (let i = texts.length - 1; i >= 0; i--) {
      const f = texts[i];
      f.life -= dt;
      if (f.life <= 0) {
        texts.splice(i, 1);
        continue;
      }
      f.y -= 50 * dt;
      ctx.globalAlpha = Math.min(1, f.life * 2);
      ctx.font = `800 ${f.gold ? 22 : 18}px "Schibsted Grotesk", system-ui, sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.lineWidth = 4;
      ctx.strokeStyle = "#0a1633";
      ctx.strokeText(f.text, f.x, f.y);
      ctx.fillStyle = f.gold ? "#ffd84a" : "#fff";
      ctx.fillText(f.text, f.x, f.y);
      ctx.globalAlpha = 1;
    }
    drawLauncher();
    drawStick();

    if (!ended) raf = requestAnimationFrame(step);
  };

  // ── Opening and closing ────────────────────────────────────────────────
  function finish() {
    if (ended) return;
    ended = true;
    phase = "closing";
    cancelAnimationFrame(raf);
    root.classList.add("is-leaving");
    window.removeEventListener("keydown", onKey);
    window.removeEventListener("keyup", onKey);
    window.removeEventListener("resize", size);
    if (score > readBest()) saveBest(score);
    setTimeout(() => {
      root.remove();
      document.body.style.overflow = prevOverflow;
      open = false;
      if (onClose) onClose(score);
    }, 520);
  }

  size();
  requestAnimationFrame((now) => {
    last = now;
    root.classList.add("is-in");
    closeBtn.focus({ preventScroll: true });
    raf = requestAnimationFrame(step);
  });
}
