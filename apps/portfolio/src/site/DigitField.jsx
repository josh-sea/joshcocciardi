import React, { useEffect, useRef } from "react";
import { getTheme, subscribeTheme } from "./theme";

/* --------------------------------------------------------------------------
   The digit field behind the dusk theme.

   One monospaced digit per 16px cell. A digit's value follows how far down
   the page its cell is: 0s and 1s up in the night, 8s and 9s down in the
   sunset, with some noise. They're faintest behind the text column and
   strongest at the right edge, and a few change at a time.

   The canvas is fixed to the viewport and drawn in page coordinates, so a
   tall page costs no more than a short one. Dark mode draws nothing.
   -------------------------------------------------------------------------- */

const CELL_H = 16;
const CELL_W = 13;
const TICK_MS = 110;

// A small integer hash, so a cell's digit is stable until its turn to change.
const hash = (a, b, c) => {
  let h = (a * 374761393 + b * 668265263 + c * 2147483647) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
};

const DigitField = () => {
  const ref = useRef(null);

  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas.getContext("2d");
    const light = { get matches() { return getTheme() === "dusk"; } };
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
    let raf = 0;
    let timer = 0;
    let w = 0;
    let h = 0;

    const size = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      w = window.innerWidth;
      h = window.innerHeight;
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    const draw = () => {
      raf = 0;
      ctx.clearRect(0, 0, w, h);
      if (!light.matches) return;
      const docH = Math.max(document.documentElement.scrollHeight, h);
      const sy = window.scrollY;
      const now = reduced.matches ? 0 : performance.now();
      const cols = Math.ceil(w / CELL_W);
      const r0 = Math.floor(sy / CELL_H);
      const r1 = Math.ceil((sy + h) / CELL_H);
      ctx.font = "500 12px 'JetBrains Mono', ui-monospace, monospace";
      ctx.textBaseline = "top";
      for (let r = r0; r <= r1; r++) {
        const fy = (r * CELL_H) / docH;
        const fade = Math.min(1, fy * 12) * Math.min(1, (1 - fy) * 14);
        if (fade <= 0) continue;
        const y = r * CELL_H - sy;
        for (let c = 0; c < cols; c++) {
          // Each cell turns over on its own slow clock.
          const period = 2500 + hash(r, c, 7) * 9000;
          const gen = Math.floor((now + hash(c, r, 3) * period) / period);
          const n1 = hash(r, c, gen);
          const n2 = hash(c, r, gen + 11);
          const fx = c / cols;
          const a = (0.05 + Math.pow(fx, 1.6) * 0.17) * fade * (0.6 + n2 * 0.4);
          const d = Math.min(9, Math.max(0, Math.round(fy * 9 + (n1 * 4 - 2))));
          ctx.fillStyle = `rgba(255, 242, 230, ${a.toFixed(3)})`;
          ctx.fillText(String(d), c * CELL_W + 1, y + 2);
        }
      }
    };

    const queue = () => {
      if (!raf) raf = requestAnimationFrame(draw);
    };
    const onResize = () => {
      size();
      queue();
    };
    const start = () => {
      clearInterval(timer);
      if (light.matches && !reduced.matches) timer = setInterval(queue, TICK_MS);
      queue();
    };

    size();
    start();
    window.addEventListener("scroll", queue, { passive: true });
    window.addEventListener("resize", onResize);
    const unsub = subscribeTheme(start);
    reduced.addEventListener("change", start);
    if (document.fonts) document.fonts.ready.then(queue);
    return () => {
      clearInterval(timer);
      if (raf) cancelAnimationFrame(raf);
      window.removeEventListener("scroll", queue);
      window.removeEventListener("resize", onResize);
      unsub();
      reduced.removeEventListener("change", start);
    };
  }, []);

  return <canvas ref={ref} className="digit-field" aria-hidden="true" />;
};

export default DigitField;
