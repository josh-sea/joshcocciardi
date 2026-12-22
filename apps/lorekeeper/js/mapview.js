/* Lorekeeper: the map on the table. Drawn with Battle Map's own code, which
 * is served next door at ../battle-map/.
 *
 * Drag a token, or tap it and then tap a square. Drag the ground to look
 * around, pinch or scroll to zoom. A move goes to the server, which may
 * refuse it; until it answers the token waits, faded, on its new square.
 */

import { deserialize } from '../../battle-map/js/map.js';
import { reach, pathTo, canPlace, clampToken, tokenAt, tokenNear } from '../../battle-map/js/tokens.js';
import { worldCellPx, renderMapImage, drawToken, drawReach, drawRoute, drawReadout } from '../../battle-map/js/render.js';
import { tokensOf, cannotMove, movementLeft } from './board.js';

const TAP = 8; // CSS pixels a finger may wander and still be a tap

export function createMapView(canvas, { onMove, onNote }) {
  const ctx = canvas.getContext('2d');
  let map = null, mapKey = null, image = null, imagePx = 1;
  let game = null;            // { campaign, actors, uid, myId }
  let pending = {};           // id → {x, y} sent, unconfirmed
  let view = null;            // s is device pixels per square
  let picked = null;          // id of the token tapped
  let drag = null;            // { id, x, y, grab }
  let pan = null, pinch = null;
  const pointers = new Map();
  const dpr = () => window.devicePixelRatio || 1;

  const model = () => ({ ...map, tokens: tokensOf(game.campaign, game.actors, pending) });

  // ── Looking around ──
  const fitScale = () => Math.min(canvas.width / map.w, canvas.height / map.h);
  const clampView = () => {
    view.s = Math.max(fitScale(), Math.min(Math.max(120 * dpr(), fitScale()), view.s));
    const W = map.w * view.s, H = map.h * view.s;
    // A margin past each edge, so nothing is stuck under the buttons.
    const pad = 56 * dpr();
    view.ox = W <= canvas.width ? (canvas.width - W) / 2 : Math.min(pad, Math.max(canvas.width - W - pad, view.ox));
    view.oy = H <= canvas.height ? (canvas.height - H) / 2 : Math.min(pad, Math.max(canvas.height - H - pad, view.oy));
  };
  const zoomAt = (px, py, s) => {
    const wx = (px - view.ox) / view.s, wy = (py - view.oy) / view.s;
    view.s = s; clampView();
    view.ox = px - wx * view.s; view.oy = py - wy * view.s; clampView();
  };
  /* Matches the canvas to its box. True if the size changed. */
  const size = () => {
    const w = Math.round(canvas.clientWidth * dpr()), h = Math.round(canvas.clientHeight * dpr());
    if (!w || !h || (w === canvas.width && h === canvas.height)) return false;
    canvas.width = w; canvas.height = h;
    return true;
  };
  const centre = () => {
    if (!map || !game) return;
    size();
    const me = model().tokens.find((t) => t.id === game.myId);
    view = view || { s: 0, ox: 0, oy: 0 };
    view.s = Math.max(view.s, 30 * dpr()); // big enough for a fingertip to hit
    clampView();
    const x = me ? me.x + me.size / 2 : map.w / 2, y = me ? me.y + me.size / 2 : map.h / 2;
    view.ox = canvas.width / 2 - x * view.s; view.oy = canvas.height / 2 - y * view.s;
    clampView();
    draw();
  };
  const fit = () => { if (view) { view.s = 0; clampView(); draw(); } };

  // ── Drawing ──
  let queued = false;
  const draw = () => { if (!queued) { queued = true; requestAnimationFrame(paint); } };
  const paint = () => {
    queued = false;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#14100b';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    if (!map || !view || !game) return;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(image, view.ox, view.oy, map.w * view.s, map.h * view.s);
    const m = model();
    const active = drag ? drag.id : picked;
    const self = m.tokens.find((t) => t.id === active);
    const c = game.campaign.combat;
    const turnId = c ? c.order[c.turn]?.id : null;
    const left = self ? movementLeft(game.campaign, game.actors[self.id] || {}) : 0;
    let r = null;
    if (self && (c || drag)) r = reach(m, self);
    if (r && c && left < Infinity) drawReach(ctx, view, r, { ...self, speed: left });
    for (const t of m.tokens) {
      if (t.id === turnId) ring(t);
      drawToken(ctx, view, t, { alpha: pending[t.id] || (drag && drag.id === t.id) ? 0.55 : 1, selected: t.id === active });
    }
    if (self && drag && (drag.x !== self.x || drag.y !== self.y)) {
      const path = canPlace(m, self.size, drag.x, drag.y, self.id) ? pathTo(r, drag.x, drag.y) : null;
      if (path) drawRoute(ctx, view, path, self.size, left);
      drawToken(ctx, view, { ...self, x: drag.x, y: drag.y }, { alpha: path ? 1 : 0.4 });
      const feet = path ? path[path.length - 1].feet : 0;
      drawReadout(ctx, view, drag.x, drag.y, self.size, path ? `${feet} ft${c ? ` of ${left}` : ''}` : 'No way through', dpr(), !path || feet > left);
    }
  };
  const ring = (t) => {
    ctx.beginPath();
    ctx.arc(view.ox + (t.x + t.size / 2) * view.s, view.oy + (t.y + t.size / 2) * view.s, t.size * view.s * 0.52, 0, 7);
    ctx.strokeStyle = '#ffd35c'; ctx.lineWidth = Math.max(2, view.s * 0.06); ctx.stroke();
  };

  // ── Moving ──
  const send = async (id, x, y) => {
    const m = model();
    const t = m.tokens.find((k) => k.id === id);
    if (!t || (t.x === x && t.y === y)) return;
    if (!canPlace(m, t.size, x, y, id)) { onNote('Someone is already there.'); return; }
    // The owner may set a token anywhere while exploring, walls or no walls.
    const free = !game.campaign.combat && game.campaign.ownerUid === game.uid;
    const path = pathTo(reach(m, t), x, y);
    if (!free) {
      if (!path) { onNote('There is no way through to that square.'); return; }
      const left = movementLeft(game.campaign, game.actors[id]);
      if (path[path.length - 1].feet > left) { onNote(`That is ${path[path.length - 1].feet} ft away, with ${left} ft of movement left.`); return; }
    }
    pending[id] = { x, y };
    picked = null;
    draw();
    try { await onMove(id, x, y); } catch (e) { onNote(e.message); }
    delete pending[id];
    draw();
  };

  const at = (e) => {
    const b = canvas.getBoundingClientRect();
    return { px: (e.clientX - b.left) * (canvas.width / b.width), py: (e.clientY - b.top) * (canvas.height / b.height) };
  };
  const world = (p) => ({ x: (p.px - view.ox) / view.s, y: (p.py - view.oy) / view.s });
  const refuse = (id) => (pending[id] ? 'Still moving.' : cannotMove(game.campaign, game.actors, game.uid, id));

  canvas.addEventListener('pointerdown', (e) => {
    if (!map || !view) return;
    canvas.setPointerCapture(e.pointerId);
    const p = at(e);
    pointers.set(e.pointerId, p);
    if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      drag = null; pan = null;
      pinch = { d: Math.hypot(a.px - b.px, a.py - b.py), s: view.s, mx: (a.px + b.px) / 2, my: (a.py + b.py) / 2 };
      draw();
      return;
    }
    if (pointers.size > 2) return;
    const w = world(p), m = model();
    const hit = tokenAt(m, Math.floor(w.x), Math.floor(w.y)) || (picked ? null : tokenNear(m, w.x, w.y, (22 * dpr()) / view.s));
    pan = { ...p, ox: view.ox, oy: view.oy, moved: false, hit: hit ? hit.id : null };
    if (hit && !refuse(hit.id)) pan.grab = { x: w.x - hit.x, y: w.y - hit.y };
  });

  canvas.addEventListener('pointermove', (e) => {
    if (!pointers.has(e.pointerId)) return;
    const p = at(e);
    pointers.set(e.pointerId, p);
    if (pinch && pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      const mx = (a.px + b.px) / 2, my = (a.py + b.py) / 2;
      view.ox += mx - pinch.mx; view.oy += my - pinch.my;
      pinch.mx = mx; pinch.my = my;
      zoomAt(mx, my, pinch.s * (Math.hypot(a.px - b.px, a.py - b.py) / Math.max(1, pinch.d)));
      draw();
      return;
    }
    if (!pan) return;
    if (!pan.moved && Math.hypot(p.px - pan.px, p.py - pan.py) < TAP * dpr()) return;
    pan.moved = true;
    if (pan.grab) {
      const t = model().tokens.find((k) => k.id === pan.hit);
      if (!t) return;
      const w = world(p);
      const to = clampToken(map, t.size, Math.round(w.x - pan.grab.x), Math.round(w.y - pan.grab.y));
      drag = { id: t.id, ...to };
    } else {
      view.ox = pan.ox + p.px - pan.px; view.oy = pan.oy + p.py - pan.py;
      clampView();
    }
    draw();
  });

  const end = (e, cancelled) => {
    if (!pointers.delete(e.pointerId)) return;
    if (pinch) { if (pointers.size < 2) pinch = null; pan = null; return; }
    const d = drag, p = pan;
    drag = null; pan = null;
    if (!p) return;
    if (!cancelled && d) send(d.id, d.x, d.y);
    else if (!cancelled && !p.moved) {
      const w = world(p);
      if (p.hit && p.hit !== picked) {
        const why = refuse(p.hit);
        const t = model().tokens.find((k) => k.id === p.hit);
        picked = why ? null : p.hit;
        onNote(why ? `${t.name}. ${why}` : `${t.name}. Tap a square to go there.`);
      } else if (picked && !p.hit) {
        const t = model().tokens.find((k) => k.id === picked);
        if (t && !refuse(picked) && w.x >= 0 && w.y >= 0 && w.x < map.w && w.y < map.h) {
          const to = clampToken(map, t.size, Math.floor(w.x), Math.floor(w.y));
          send(picked, to.x, to.y);
        }
      } else picked = null;
    }
    draw();
  };
  canvas.addEventListener('pointerup', (e) => end(e, false));
  canvas.addEventListener('pointercancel', (e) => end(e, true));
  canvas.addEventListener('wheel', (e) => {
    if (!view) return;
    e.preventDefault();
    const p = at(e);
    zoomAt(p.px, p.py, view.s * Math.exp(-e.deltaY * 0.0015));
    draw();
  }, { passive: false });

  new ResizeObserver(() => {
    if (!size() || !map || !view) return;
    clampView();
    paint();
  }).observe(canvas);

  return {
    centre, fit,
    /* doc is the stored map ({id, map}), or null for none. */
    update(doc, state) {
      game = state;
      if (!doc) { map = null; mapKey = null; view = null; picked = null; drag = null; draw(); return; }
      if (mapKey !== doc.id) {
        mapKey = doc.id;
        map = deserialize(doc.map);
        imagePx = worldCellPx(map.w, map.h);
        image = renderMapImage(map, imagePx, { grid: true, labels: true });
        view = null; picked = null; drag = null; pending = {};
        centre();
      }
      if (picked && refuse(picked)) picked = null;
      draw();
    },
  };
}
