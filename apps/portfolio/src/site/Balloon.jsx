import React, { useRef } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import "./balloon.css";

/* --------------------------------------------------------------------------
   Links to /contact leave like a balloon let go before it was tied.

   The link you click becomes a round balloon with its words printed on it.
   The page moves to Contact straight away while the balloon sputters around
   the screen for about three seconds, shrinking as the air goes, then zips
   off the edge. The link pops back into its place with a few sparkles.

   One balloon at a time: until the link is back, another contact link just
   navigates. Reduced motion skips the balloon entirely.
   -------------------------------------------------------------------------- */

const DEFLATE_MS = 2700;
const EXIT_MS = 900;
let flying = false;

const rnd = (a, b) => a + Math.random() * (b - a);
const isClear = (color) => !/^rgb\(/.test(color || ""); // rgba() means see-through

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
  const clear = isClear(cs.backgroundColor);
  const fill = clear ? vars.getPropertyValue("--accent").trim() : cs.backgroundColor;
  const ink = clear ? vars.getPropertyValue("--accent-ink").trim() : cs.color;

  // A round balloon, colored like the link, with the link's words on it.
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
  b.style.setProperty("--bal-string", vars.getPropertyValue("--ink-2").trim());
  b.style.setProperty("--puff", vars.getPropertyValue("--puff").trim());
  b.innerHTML =
    '<div class="balloon-skin"></div><span class="balloon-knot"></span>' +
    '<svg class="balloon-string" viewBox="0 0 14 34"><path d="M7 0 C 2 7, 12 12, 7 18 S 3 29, 8 34"/></svg>';
  const skin = b.firstChild;
  skin.textContent = el.textContent.trim();
  Object.assign(skin.style, { color: ink, fontFamily: cs.fontFamily, fontSize: `${Math.min(15, parseFloat(cs.fontSize))}px` });
  document.body.appendChild(b);
  el.classList.add("balloon-gone");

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
    if ((t >= DEFLATE_MS && off) || t > DEFLATE_MS + EXIT_MS) {
      b.remove();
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
