import React, { useRef } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { BALLOON_COLORS } from "./partyColors";
import "./balloon.css";

/* --------------------------------------------------------------------------
   Links to /contact leave like a balloon let go before it was tied.

   The link you click becomes a round balloon with its words printed on it.
   The page moves to Contact straight away while the balloon sputters around
   the screen for about three seconds, shrinking as the air goes, then zips
   off the edge. The link pops back into its place with a few sparkles.

   Each balloon is a random party color, with a long ribbon that trails its
   path like a rhythmic-gymnastics ribbon (a little verlet rope).

   Catch it: tapping the balloon while it flies pops it and opens the
   carnival dart game (carnival.js, loaded only then).

   One balloon at a time: until the link is back, another contact link just
   navigates. Reduced motion skips the balloon entirely.
   -------------------------------------------------------------------------- */

const DEFLATE_MS = 2700;
const EXIT_MS = 900;
let flying = false;

const rnd = (a, b) => a + Math.random() * (b - a);

let lastColor = -1;
const pickColor = () => {
  let i;
  do i = Math.floor(Math.random() * BALLOON_COLORS.length);
  while (i === lastColor);
  lastColor = i;
  return BALLOON_COLORS[i];
};

/* The ribbon: a chain of points pulled along by the knot. Drawn as a flat
   band whose width swings as it "twists", so it reads as fabric. */
const SEGS = 34;
const SEG_LEN = 9;
function makeRibbon(color) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("class", "balloon-ribbon");
  svg.setAttribute("aria-hidden", "true");
  const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
  path.setAttribute("fill", color);
  svg.appendChild(path);
  document.body.appendChild(svg);
  let pts = null;
  let old = null;
  let phase = 0;
  return {
    step(ax, ay, dt) {
      if (!pts) {
        pts = Array.from({ length: SEGS }, (_, i) => [ax, ay + i * SEG_LEN * 0.5]);
        old = pts.map((p) => p.slice());
      }
      const g = 220 * dt * dt;
      for (let i = 1; i < SEGS; i++) {
        const p = pts[i];
        const o = old[i];
        const vx = (p[0] - o[0]) * 0.975;
        const vy = (p[1] - o[1]) * 0.975;
        o[0] = p[0];
        o[1] = p[1];
        p[0] += vx;
        p[1] += vy + g;
      }
      for (let k = 0; k < 5; k++) {
        pts[0][0] = ax;
        pts[0][1] = ay;
        for (let i = 1; i < SEGS; i++) {
          const a = pts[i - 1];
          const b = pts[i];
          const dx = b[0] - a[0];
          const dy = b[1] - a[1];
          const d = Math.hypot(dx, dy) || 0.001;
          const f = (d - SEG_LEN) / d;
          if (i === 1) {
            b[0] -= dx * f;
            b[1] -= dy * f;
          } else {
            a[0] += dx * f * 0.5;
            a[1] += dy * f * 0.5;
            b[0] -= dx * f * 0.5;
            b[1] -= dy * f * 0.5;
          }
        }
      }
      phase += dt * 7;
      // Outline the band: down one side, back up the other.
      const left = [];
      const right = [];
      for (let i = 0; i < SEGS; i++) {
        const a = pts[Math.max(0, i - 1)];
        const b = pts[Math.min(SEGS - 1, i + 1)];
        let nx = -(b[1] - a[1]);
        let ny = b[0] - a[0];
        const n = Math.hypot(nx, ny) || 1;
        nx /= n;
        ny /= n;
        const taper = 1 - (i / SEGS) * 0.55;
        const w = (0.6 + 3.4 * Math.abs(Math.cos(phase - i * 0.32))) * taper;
        left.push(`${(pts[i][0] + nx * w).toFixed(1)} ${(pts[i][1] + ny * w).toFixed(1)}`);
        right.push(`${(pts[i][0] - nx * w).toFixed(1)} ${(pts[i][1] - ny * w).toFixed(1)}`);
      }
      path.setAttribute("d", `M${left.join("L")}L${right.reverse().join("L")}Z`);
    },
    // Is any of the ribbon still on screen?
    visible(W, H) {
      return pts && pts.some((p) => p[0] > -20 && p[0] < W + 20 && p[1] > -20 && p[1] < H + 20);
    },
    remove() {
      svg.remove();
    },
  };
}

// The carnival game, fetched the first time someone catches a balloon.
const playCarnival = (color) =>
  import("./carnival").then((m) => new Promise((done) => m.openCarnival({ color, onClose: done })));

function popAt(x, y, color) {
  for (let i = 0; i < 12; i++) {
    const s = document.createElement("span");
    s.className = "balloon-shard";
    const a = (i / 12) * Math.PI * 2 + rnd(-0.2, 0.2);
    const d = rnd(40, 90);
    s.style.left = `${x}px`;
    s.style.top = `${y}px`;
    s.style.background = color;
    s.style.setProperty("--dx", `${Math.cos(a) * d}px`);
    s.style.setProperty("--dy", `${Math.sin(a) * d}px`);
    s.style.setProperty("--r", `${rnd(-200, 200)}deg`);
    document.body.appendChild(s);
    setTimeout(() => s.remove(), 650);
  }
  const word = document.createElement("span");
  word.className = "balloon-popword";
  word.textContent = "POP!";
  word.style.left = `${x}px`;
  word.style.top = `${y}px`;
  document.body.appendChild(word);
  setTimeout(() => word.remove(), 700);
}

function sparkle(el) {
  const r = el.getBoundingClientRect();
  if (!r.width) return;
  const cx = r.left + r.width / 2;
  const cy = r.top + r.height / 2;
  for (let i = 0; i < 7; i++) {
    const sp = document.createElement("span");
    sp.className = "balloon-spark";
    sp.textContent = i % 2 ? "✦" : "✧";
    const a = (i / 7) * Math.PI * 2 + rnd(-0.3, 0.3);
    const d = rnd(28, 46) + r.width / 3;
    sp.style.left = `${cx}px`;
    sp.style.top = `${cy}px`;
    sp.style.setProperty("--dx", `${Math.cos(a) * d}px`);
    sp.style.setProperty("--dy", `${Math.sin(a) * d * 0.7}px`);
    document.body.appendChild(sp);
    setTimeout(() => sp.remove(), 800);
  }
}

function boopBack(el) {
  flying = false;
  el.classList.remove("balloon-gone");
  if (!el.isConnected) return; // its page is gone; it'll be there next visit
  el.classList.remove("balloon-boop");
  void el.offsetWidth;
  el.classList.add("balloon-boop");
  el.addEventListener("animationend", () => el.classList.remove("balloon-boop"), { once: true });
  sparkle(el);
}

function launch(el) {
  const r = el.getBoundingClientRect();
  const cs = getComputedStyle(el);
  const site = el.closest(".site") || document.body;
  const vars = getComputedStyle(site);
  const [fill, ink, tail] = pickColor();

  // A round balloon in a random party color, with the link's words on it.
  const bw = Math.max(76, Math.min(150, r.width * 0.9 + 18));
  const bh = bw * 1.18;
  const b = document.createElement("div");
  b.className = "balloon";
  b.setAttribute("aria-hidden", "true");
  Object.assign(b.style, {
    left: `${r.left + r.width / 2 - bw / 2}px`,
    top: `${r.top + r.height / 2 - bh / 2}px`,
    width: `${bw}px`,
    height: `${bh}px`,
  });
  b.style.setProperty("--bal", fill);
  b.style.setProperty("--puff", vars.getPropertyValue("--puff").trim());
  b.innerHTML =
    '<div class="balloon-skin"></div><span class="balloon-knot"></span>';
  const skin = b.firstChild;
  skin.textContent = el.textContent.trim();
  Object.assign(skin.style, { color: ink, fontFamily: cs.fontFamily, fontSize: `${Math.min(15, parseFloat(cs.fontSize))}px` });
  const ribbon = makeRibbon(tail);
  document.body.appendChild(b);
  el.classList.add("balloon-gone");

  // Catch it to play.
  let caught = false;
  b.addEventListener("pointerdown", (e) => {
    if (caught) return;
    e.preventDefault();
    caught = true;
    const br = b.getBoundingClientRect();
    popAt(br.left + br.width / 2, br.top + br.height / 2, fill);
    b.remove();
    ribbon.remove();
    playCarnival(fill)
      .catch(() => {})
      .then(() => setTimeout(() => boopBack(el), 200));
  });

  const W = window.innerWidth;
  const H = window.innerHeight;
  let x = 0;
  let y = 0;
  let vx = rnd(-200, 200);
  let vy = rnd(-420, -260);
  let heading = Math.atan2(vy, vx);
  let nextKick = 0;
  let nextPuff = 0;
  let t = 0;
  let last = performance.now();

  const frame = (now) => {
    if (caught) return;
    const dt = Math.min(0.033, (now - last) / 1000);
    last = now;
    t += dt * 1000;
    const air = Math.max(0, 1 - t / DEFLATE_MS);
    const cx = r.left + r.width / 2 + x;
    const cy = r.top + r.height / 2 + y;

    if (t < DEFLATE_MS) {
      // Sputter: the neck flaps, so the push changes direction every so often.
      if (t > nextKick) {
        heading += rnd(-1.5, 1.5);
        nextKick = t + rnd(70, 170);
      }
      const thrust = 2600 * (0.35 + air);
      vx += Math.cos(heading) * thrust * dt;
      vy += Math.sin(heading) * thrust * dt - 120 * dt;
      const drag = Math.exp(-2.6 * dt);
      vx *= drag;
      vy *= drag;
      // Bounce off the edges while there's still air in it.
      const half = (bh * (0.3 + 0.7 * air)) / 2 + 6;
      if (cx < half && vx < 0) { vx = -vx * 0.7; heading = Math.PI - heading; }
      if (cx > W - half && vx > 0) { vx = -vx * 0.7; heading = Math.PI - heading; }
      if (cy < half && vy < 0) { vy = -vy * 0.7; heading = -heading; }
      if (cy > H - half && vy > 0) { vy = -vy * 0.7; heading = -heading; }
    } else {
      // Empty: one last zip off the screen.
      const ang = Math.atan2(vy, vx);
      vx += Math.cos(ang) * 5200 * dt;
      vy += Math.sin(ang) * 5200 * dt - 900 * dt;
    }
    x += vx * dt;
    y += vy * dt;

    const grow = Math.min(1, t / 220); // it puffs up out of the link first
    const sc = (t < DEFLATE_MS ? 0.28 + 0.72 * Math.pow(air, 0.75) : 0.26) * (0.55 + 0.45 * grow);
    const wob = 1 + 0.07 * Math.sin(t / 28);
    const rot = (Math.atan2(vy, vx) * 180) / Math.PI;
    // The air leaves through the knot, so the top of the balloon leads.
    b.style.transform = `translate(${x}px, ${y}px) rotate(${rot + 90}deg) scale(${sc * wob}, ${sc / wob})`;

    // The ribbon hangs from the knot, which trails the way it's flying.
    const back0 = Math.atan2(vy, vx) + Math.PI;
    const knot = (bh * sc) / 2 + 5;
    ribbon.step(cx + Math.cos(back0) * knot, cy + Math.sin(back0) * knot, dt);

    if (t > nextPuff) {
      nextPuff = t + 55;
      const back = Math.atan2(vy, vx) + Math.PI;
      const len = (bh * sc) / 2 + 4;
      const p = document.createElement("span");
      p.className = "balloon-puff";
      p.style.left = `${cx + Math.cos(back) * len}px`;
      p.style.top = `${cy + Math.sin(back) * len}px`;
      p.style.setProperty("--puff", b.style.getPropertyValue("--puff"));
      document.body.appendChild(p);
      setTimeout(() => p.remove(), 720);
    }

    const off = cx < -200 || cx > W + 200 || cy < -200 || cy > H + 200;
    if ((t >= DEFLATE_MS && off && !ribbon.visible(W, H)) || t > DEFLATE_MS + EXIT_MS + 600) {
      b.remove();
      ribbon.remove();
      setTimeout(() => boopBack(el), 220);
      return;
    }
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}

/* A <Link> to /contact that launches a balloon on its way there. */
const BalloonLink = ({ to = "/contact", onClick, children, ...rest }) => {
  const ref = useRef(null);
  const navigate = useNavigate();
  const { pathname } = useLocation();

  const click = (e) => {
    if (onClick) onClick(e);
    if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
    if (pathname === to) {
      e.preventDefault();
      return;
    }
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (flying || reduce || !ref.current) return; // plain navigation
    e.preventDefault();
    flying = true;
    launch(ref.current);
    navigate(to);
  };

  return (
    <Link ref={ref} to={to} onClick={click} {...rest}>
      {children}
    </Link>
  );
};

export default BalloonLink;
