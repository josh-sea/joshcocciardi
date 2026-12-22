/* Battle Map: the page. Tools, gestures, undo, saving, export and AI render. */

import { TERRAINS, TERRAIN_BY_KEY } from './terrain.js';
import * as M from './map.js';
import * as K from './tokens.js';
import * as R from './render.js';
import * as P from './prompt.js';

const $ = (id) => document.getElementById(id);
const canvas = $('view');
const ctx = canvas.getContext('2d');
const STORE_KEY = 'battle-map:current';
const PREFS_KEY = 'battle-map:prefs';

/* ---------- icons ---------- */

const ICONS = {
  pan: '<path d="M8 11V5.5a1.5 1.5 0 0 1 3 0V10m0-.5V4a1.5 1.5 0 0 1 3 0v6m0-4.5a1.5 1.5 0 0 1 3 0V12m0-3.5a1.5 1.5 0 0 1 3 0V15a7 7 0 0 1-7 7h-1a7 7 0 0 1-5.6-2.8L4 15.5a1.6 1.6 0 0 1 2.5-2L8 15"/>',
  brush: '<path d="M18.4 2.6a2 2 0 0 1 2.9 2.9L11 15.8 8.2 13z"/><path d="M7.5 14.5C5 14.5 4 16.5 4 18.5S3 21 2 21c3 1.5 8 1 8-3.5"/>',
  fill: '<path d="m19 11-8-8-8.6 8.6a2 2 0 0 0 0 2.8l5.2 5.2a2 2 0 0 0 2.8 0z"/><path d="m5 2 5 5M2 13h15"/><path d="M22 20a2 2 0 1 1-4 0c0-1.6 1.7-2.4 2-4 .3 1.6 2 2.4 2 4"/>',
  rect: '<rect x="3.5" y="5.5" width="17" height="13" rx="1.5"/><path d="M3.5 12h17M12 5.5v13" opacity=".45"/>',
  building: '<path d="M3 21V10l9-6 9 6v11z"/><path d="M9 21v-6h6v6"/>',
  tower: '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="5"/><path d="M12 3.5v3.5M12 17v3.5M3.5 12H7M17 12h3.5"/>',
  wall: '<path d="M2 9h20v7H2z"/><path d="M7 9v7M12 9v7M17 9v7M2 12.5h20"/>',
  label: '<path d="M4 7V5h16v2M9 19h6M12 5v14"/>',
  select: '<path d="M5 3l14 7-6 2-2 6z"/>',
  token: '<circle cx="12" cy="8" r="4.5"/><path d="M4 21c.6-4.6 3.8-7 8-7s7.4 2.4 8 7z"/>',
};

const TOOLS = [
  { id: 'brush', name: 'Paint', key: 'b' },
  { id: 'fill', name: 'Fill', key: 'f' },
  { id: 'rect', name: 'Area', key: 'r' },
  { id: 'building', name: 'House', key: 'h' },
  { id: 'tower', name: 'Tower', key: 't' },
  { id: 'wall', name: 'Wall', key: 'w' },
  { id: 'label', name: 'Label', key: 'l' },
  { id: 'select', name: 'Select', key: 'v' },
  { id: 'token', name: 'Token', key: 'k' },
  { id: 'pan', name: 'Move', key: 'm' },
];
const TERRAIN_TOOLS = new Set(['brush', 'fill', 'rect']);
const SHAPE_TOOLS = new Set(['building', 'tower', 'wall', 'label', 'select']);
const MATERIAL_NAMES = { wood: 'Wood', stone: 'Stone', thatch: 'Thatch', tent: 'Tent', plain: 'Plain' };
const PX_OPTIONS = [50, 70, 100, 140, 200];
const MAX_EXPORT_PIXELS = 16_000_000;

/* ---------- state ---------- */

let map;
const world = document.createElement('canvas');
const wctx = world.getContext('2d');
let cellPx = 32;
const view = { scale: 30, x: 0, y: 0 }; // CSS pixels per square, and the map corner in CSS pixels
let dpr = 1;

const prefs = Object.assign({
  tool: 'brush', terrain: TERRAIN_BY_KEY.forest, size: 1, grid: true,
  materials: { building: 'wood', tower: 'stone', wall: 'stone' }, wallTowers: true, exportPx: 70, exportGrid: true, exportTokens: false,
  render: { style: 'topdown', time: 'day', season: 'summer', quality: 'fast', notes: '', grid: false },
}, loadJSON(PREFS_KEY) || {});
if (!M.validTerrain(prefs.terrain)) prefs.terrain = 0;

let selectedId = null;
let tokenId = null;    // the picked token
let tokenReach = null; // where it can go, see tokens.js
let addSide = null;    // which kind of token a tap places, if any
let addSize = 1;
const history = new M.History(80);
let gesture = null;
const pointers = new Map();
let spaceDown = false;
let drawQueued = false;
let saveTimer = null;
let swatchUrls = [];

function loadJSON(key) {
  try { return JSON.parse(localStorage.getItem(key)); } catch { return null; }
}
function savePrefs() {
  try { localStorage.setItem(PREFS_KEY, JSON.stringify(prefs)); } catch { /* private mode */ }
}

/* ---------- map lifecycle ---------- */

function setMap(m, { fit = true, keepHistory = false } = {}) {
  map = m;
  selectedId = null;
  pickToken(null);
  addSide = map.tokens.length ? null : 'hero';
  if (!keepHistory) history.clear();
  rebuildWorld();
  if (fit) fitView();
  updateTitle();
  updateButtons();
  renderContext();
  requestDraw();
}

function rebuildWorld() {
  cellPx = R.worldCellPx(map.w, map.h);
  world.width = map.w * cellPx;
  world.height = map.h * cellPx;
  R.renderTerrain(wctx, map, cellPx);
}

function redrawCells(rect) {
  if (rect) R.renderTerrain(wctx, map, cellPx, rect);
}

/* A small starter map so the first visit shows what the tool can do. */
function starterMap() {
  const T = TERRAIN_BY_KEY;
  const m = M.createMap(24, 18, T.grass, 'Riverside Keep');
  const blob = (cx, cy, rx, ry, t) => {
    for (let y = cy - ry; y <= cy + ry; y++) for (let x = cx - rx; x <= cx + rx; x++) {
      const dx = (x - cx) / rx, dy = (y - cy) / ry;
      if (dx * dx + dy * dy <= 1 + R.hash(x, y, 1) * 0.35) M.setCell(m, x, y, t);
    }
  };
  blob(3, 3, 4, 3, T.forest);
  blob(20, 15, 4, 3, T.forest);
  blob(21, 3, 3, 2, T.hill);
  blob(22, 1, 2, 1, T.mountain);
  blob(4, 14, 3, 2, T.swamp);
  M.paintLine(m, 9, 0, 11, 6, 2, T.shallow);
  M.paintLine(m, 11, 6, 9, 12, 2, T.shallow);
  M.paintLine(m, 9, 12, 12, 17, 2, T.shallow);
  M.paintLine(m, 10, 0, 11, 5, 1, T.deep);
  M.paintLine(m, 11, 6, 10, 11, 1, T.deep);
  M.paintLine(m, 10, 12, 12, 17, 1, T.deep);
  M.paintLine(m, 0, 9, 23, 8, 1, T.dirt);
  M.fillRect(m, 9, 8, 11, 9, T.wood);
  M.fillRect(m, 15, 10, 19, 13, T.stone);
  blob(6, 9, 1, 1, T.mud);
  M.addStructure(m, M.makeStructure('building', { x: 4, y: 5, w: 3, h: 2, label: 'Inn' }));
  M.addStructure(m, M.makeStructure('building', { x: 14, y: 5, w: 2, h: 2, material: 'thatch', label: 'Hut' }));
  M.addStructure(m, M.makeStructure('building', { x: 16, y: 11, w: 2, h: 2, material: 'stone', label: 'Keep' }));
  M.addStructure(m, M.makeStructure('wall', { x1: 15, y1: 10, x2: 20, y2: 10 }));
  M.addStructure(m, M.makeStructure('wall', { x1: 20, y1: 10, x2: 20, y2: 14 }));
  M.addStructure(m, M.makeStructure('wall', { x1: 15, y1: 14, x2: 20, y2: 14 }));
  M.addStructure(m, M.makeStructure('wall', { x1: 15, y1: 10, x2: 15, y2: 11 }));
  M.addStructure(m, M.makeStructure('wall', { x1: 15, y1: 13, x2: 15, y2: 14 }));
  for (const [x, y] of [[15, 10], [20, 10], [20, 14], [15, 14]]) M.addStructure(m, M.makeStructure('tower', { x, y, r: 0.75, label: '' }));
  M.addStructure(m, M.makeStructure('label', { x: 10, y: 15.5, label: 'Old River', size: 0.55 }));
  return m;
}

/* ---------- saving ---------- */

function scheduleSave() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(saveNow, 400);
}
function saveNow() {
  clearTimeout(saveTimer);
  try { localStorage.setItem(STORE_KEY, JSON.stringify(M.serialize(map))); } catch { /* full or private */ }
}

/* ---------- undo ---------- */

const snapshot = () => M.cloneMap(map);

/* Put back an earlier state, redrawing only the squares that differ. */
function restore(snap) {
  const sameSize = snap.w === map.w && snap.h === map.h;
  let dirty = null;
  if (sameSize) {
    for (let i = 0; i < snap.cells.length; i++) {
      if (snap.cells[i] !== map.cells[i]) {
        const x = i % map.w, y = (i - x) / map.w;
        dirty = M.unionRect(dirty, { x0: x, y0: y, x1: x, y1: y });
      }
    }
  }
  map = snap;
  if (selectedId != null && !M.findStructure(map, selectedId)) selectedId = null;
  pickToken(K.findToken(map, tokenId) ? tokenId : null);
  if (sameSize) redrawCells(dirty); else { rebuildWorld(); fitView(); }
  updateTitle();
}

function commit(before) {
  pickToken(tokenId);
  history.push(before);
  scheduleSave();
  updateButtons();
}

function undo() {
  const snap = history.undo(snapshot());
  if (!snap) return;
  restore(snap);
  afterHistory();
}
function redo() {
  const snap = history.redo(snapshot());
  if (!snap) return;
  restore(snap);
  afterHistory();
}
function afterHistory() {
  scheduleSave();
  updateButtons();
  renderContext();
  requestDraw();
}

/* ---------- view ---------- */

function resize() {
  const r = canvas.getBoundingClientRect();
  dpr = Math.min(window.devicePixelRatio || 1, 3);
  canvas.width = Math.max(1, Math.round(r.width * dpr));
  canvas.height = Math.max(1, Math.round(r.height * dpr));
  requestDraw();
}

function fitView() {
  const r = canvas.getBoundingClientRect();
  const pad = 24;
  const s = Math.min((r.width - pad * 2) / map.w, (r.height - pad * 2) / map.h);
  view.scale = Math.max(2, s);
  view.x = (r.width - map.w * view.scale) / 2;
  view.y = (r.height - map.h * view.scale) / 2;
  requestDraw();
}

const minScale = () => {
  const r = canvas.getBoundingClientRect();
  return Math.max(2, Math.min(r.width / map.w, r.height / map.h) * 0.35);
};
const MAX_SCALE = 220;

function zoomAt(newScale, sx, sy) {
  newScale = Math.max(minScale(), Math.min(MAX_SCALE, newScale));
  const wx = (sx - view.x) / view.scale, wy = (sy - view.y) / view.scale;
  view.scale = newScale;
  view.x = sx - wx * newScale;
  view.y = sy - wy * newScale;
  requestDraw();
}

function zoomCenter(f) {
  const r = canvas.getBoundingClientRect();
  zoomAt(view.scale * f, r.width / 2, r.height / 2);
}

const deviceView = () => ({ s: view.scale * dpr, ox: view.x * dpr, oy: view.y * dpr });

function localPoint(e) {
  const r = canvas.getBoundingClientRect();
  return { x: e.clientX - r.left, y: e.clientY - r.top };
}
const toWorld = (p) => ({ x: (p.x - view.x) / view.scale, y: (p.y - view.y) / view.scale });

/* ---------- drawing ---------- */

function requestDraw() {
  if (drawQueued) return;
  drawQueued = true;
  requestAnimationFrame(draw);
}

function draw() {
  drawQueued = false;
  if (!map) return;
  const v = deviceView();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, canvas.width, canvas.height);

  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.6)';
  ctx.shadowBlur = 24 * dpr;
  ctx.fillStyle = '#000';
  ctx.fillRect(v.ox, v.oy, map.w * v.s, map.h * v.s);
  ctx.restore();

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(world, v.ox, v.oy, map.w * v.s, map.h * v.s);

  if (prefs.grid && view.scale >= 6) R.drawGrid(ctx, map, v, Math.max(1, Math.round(dpr)), 'rgba(0,0,0,0.3)');

  R.drawStructures(ctx, v, map.structures);

  if (gesture && gesture.ghost) R.drawGhost(ctx, v, gesture.ghost);
  if (gesture && gesture.type === 'rect' && gesture.b) {
    R.drawRectPreview(ctx, v, gesture.a.x, gesture.a.y, gesture.b.x, gesture.b.y, TERRAINS[prefs.terrain].base);
  }
  const sel = selectedId != null ? M.findStructure(map, selectedId) : null;
  if (sel) R.drawSelection(ctx, v, sel, 9 * dpr);
  drawTokenLayer(v);
}

function drawTokenLayer(v) {
  const g = gesture;
  const drag = g && g.type === 'token' && g.moved ? g : null;
  const active = tokenId != null ? K.findToken(map, tokenId) : null;
  if (active && tokenReach) R.drawReach(ctx, v, tokenReach, active);
  for (const t of map.tokens) R.drawToken(ctx, v, t, { selected: t.id === tokenId && !drag, alpha: drag && t.id === tokenId ? 0.4 : 1 });
  if (drag && active) {
    const { x, y } = drag.to;
    const path = K.pathTo(tokenReach, x, y);
    const free = K.canPlace(map, active.size, x, y, active.id);
    if (path) R.drawRoute(ctx, v, path, active.size, active.speed);
    R.drawToken(ctx, v, { ...active, x, y }, { selected: true, alpha: free ? 1 : 0.55 });
    const m = moveInfo(active, x, y);
    R.drawReadout(ctx, v, x, y, active.size, free ? m.text : 'Taken', dpr, m.over || !free);
  }
  if (g && g.type === 'measure' && g.moved) {
    const pts = [{ ...g.a, feet: 0 }, { ...g.b, feet: 0 }];
    const sq = K.squaresApart(g.a.x, g.a.y, g.b.x, g.b.y);
    R.drawRoute(ctx, v, pts, 1);
    R.drawReadout(ctx, v, g.b.x, g.b.y, 1, `${sq * K.FEET} ft · ${sq} ${sq === 1 ? 'square' : 'squares'}`, dpr);
  }
}

/* ---------- tokens ---------- */

function pickToken(id) {
  tokenId = id;
  const t = id != null ? K.findToken(map, id) : null;
  tokenReach = t ? K.reach(map, t) : null;
}

/* How far a move is, for the readout and the toast. */
function moveInfo(t, x, y) {
  const path = K.pathTo(tokenReach, x, y);
  if (!path) return { text: 'No clear path', over: true };
  const feet = path[path.length - 1].feet;
  const notes = K.pathNotes(map, path);
  const over = feet > t.speed;
  return { text: `${feet} ft${over ? ` of ${t.speed}` : ''}${notes.length ? ' · ' + notes.slice(0, 2).join(', ') : ''}`, over };
}

function moveTokenTo(t, x, y) {
  if (x === t.x && y === t.y) return;
  if (!K.canPlace(map, t.size, x, y, t.id)) { toast('That square is taken'); return; }
  const info = moveInfo(t, x, y);
  const before = snapshot();
  t.x = x; t.y = y;
  commit(before);
  toast(`${t.name}: ${info.text}`);
}

/* The top-left square that centres a token on a tapped point. */
const tokenSpot = (size, w) => K.clampToken(map, size, Math.floor(w.x - (size - 1) / 2), Math.floor(w.y - (size - 1) / 2));

function placeToken(w) {
  const spot = tokenSpot(addSize, w);
  const before = snapshot();
  const t = K.addToken(map, { side: addSide, size: addSize, ...spot });
  if (!t) { toast(map.tokens.length >= K.MAX_TOKENS ? 'That is as many tokens as a map can hold' : 'That square is taken'); return; }
  commit(before);
  toast(`${t.name} added`);
}

function editToken(fn) {
  const t = K.findToken(map, tokenId);
  if (!t) return;
  const before = snapshot();
  fn(t);
  commit(before);
  renderContext();
  requestDraw();
}

function resizeToken(t, size) {
  const at = K.clampToken(map, size, t.x, t.y);
  if (size > Math.min(map.w, map.h) || !K.canPlace(map, size, at.x, at.y, t.id)) { toast('No room for that size here'); return; }
  Object.assign(t, at, { size });
}

/* ---------- gestures ---------- */

const cellAt = (w) => ({ x: Math.floor(w.x), y: Math.floor(w.y) });

function cancelGesture() {
  if (!gesture) return;
  if (gesture.before && gesture.changed) {
    restore(gesture.before);
    renderContext();
  }
  gesture = null;
  requestDraw();
}

function onPointerDown(e) {
  if (e.pointerType === 'mouse' && e.button !== 0 && e.button !== 1 && e.button !== 2) return;
  try { canvas.setPointerCapture(e.pointerId); } catch { /* pointer already gone */ }
  const p = localPoint(e);
  pointers.set(e.pointerId, p);

  if (pointers.size === 2) {
    cancelGesture();
    const [a, b] = [...pointers.values()];
    gesture = {
      type: 'pinch',
      d0: Math.hypot(a.x - b.x, a.y - b.y) || 1,
      m0: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
      s0: view.scale, x0: view.x, y0: view.y,
    };
    return;
  }
  if (pointers.size > 2) return;

  if (prefs.tool === 'pan' || spaceDown || (e.pointerType === 'mouse' && e.button !== 0)) {
    gesture = { type: 'pan', last: p };
    canvas.classList.add('panning');
    return;
  }
  startTool(p);
}

function onPointerMove(e) {
  if (!pointers.has(e.pointerId)) return;
  const p = localPoint(e);
  pointers.set(e.pointerId, p);
  if (!gesture) return;

  if (gesture.type === 'pinch') {
    if (pointers.size < 2) return;
    const [a, b] = [...pointers.values()];
    const d = Math.hypot(a.x - b.x, a.y - b.y) || 1;
    const m = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    const s = Math.max(minScale(), Math.min(MAX_SCALE, gesture.s0 * (d / gesture.d0)));
    const wx = (gesture.m0.x - gesture.x0) / gesture.s0, wy = (gesture.m0.y - gesture.y0) / gesture.s0;
    view.scale = s;
    view.x = m.x - wx * s;
    view.y = m.y - wy * s;
    requestDraw();
    return;
  }
  if (gesture.type === 'pan') {
    view.x += p.x - gesture.last.x;
    view.y += p.y - gesture.last.y;
    gesture.last = p;
    requestDraw();
    return;
  }
  moveTool(p);
}

function onPointerUp(e) {
  if (!pointers.has(e.pointerId)) return;
  const p = localPoint(e);
  pointers.delete(e.pointerId);
  if (!gesture) return;
  if (gesture.type === 'pinch') {
    if (pointers.size === 0) gesture = null;
    return;
  }
  if (gesture.type === 'pan') {
    gesture = null;
    canvas.classList.remove('panning');
    return;
  }
  if (e.type === 'pointercancel') { cancelGesture(); return; }
  endTool(p);
}

/* ---------- tools ---------- */

function startTool(p) {
  const w = toWorld(p);
  const wc = M.clampPoint(map, w.x, w.y);
  const tool = prefs.tool;
  const base = { start: p, before: snapshot(), changed: false };

  if (tool === 'token' || tool === 'select') {
    // A near miss still picks a token up, unless a tap here means something else.
    const idle = tool === 'token' && tokenId == null && !addSide;
    const hit = K.tokenAt(map, w.x, w.y) || (idle ? K.tokenNear(map, w.x, w.y, 16 / view.scale) : null);
    if (hit) {
      if (tool === 'select') { selectedId = null; setTool('token'); }
      const was = tokenId;
      if (was !== hit.id) { pickToken(hit.id); renderContext(); }
      gesture = { ...base, type: 'token', dx: w.x - hit.x, dy: w.y - hit.y, to: { x: hit.x, y: hit.y }, again: was === hit.id, moved: false };
      requestDraw();
      return;
    }
    if (tool === 'token') {
      const a = cellAt(wc);
      a.x = Math.min(a.x, map.w - 1); a.y = Math.min(a.y, map.h - 1);
      gesture = { ...base, type: 'measure', w, a, b: a, moved: false };
      return;
    }
  }

  if (tool === 'brush') {
    const c = cellAt(w);
    gesture = { ...base, type: 'brush', last: c };
    const dirty = M.paintBrush(map, c.x, c.y, prefs.size, prefs.terrain);
    if (dirty) { gesture.changed = true; redrawCells(dirty); requestDraw(); }
    return;
  }
  if (tool === 'fill' || tool === 'label') { gesture = { ...base, type: 'tap', w }; return; }
  if (tool === 'rect') { gesture = { ...base, type: 'rect', a: cellAt(w), b: cellAt(w) }; requestDraw(); return; }
  if (tool === 'building' || tool === 'tower' || tool === 'wall') {
    gesture = { ...base, type: 'shape', kind: tool, a: wc, ghost: null };
    return;
  }
  if (tool === 'select') {
    const sel = selectedId != null ? M.findStructure(map, selectedId) : null;
    const tol = 14 / view.scale;
    if (sel) {
      const h = M.handles(sel).find((h) => Math.hypot(h.x - w.x, h.y - w.y) <= tol);
      if (h) { gesture = { ...base, type: 'handle', name: h.name }; return; }
    }
    const hit = M.hitTest(map, w.x, w.y, 6 / view.scale);
    if (hit) {
      if (hit.id !== selectedId) { selectedId = hit.id; renderContext(); }
      gesture = { ...base, type: 'move', a: w, orig: { ...hit } };
    } else {
      if (selectedId != null) { selectedId = null; renderContext(); }
      gesture = { ...base, type: 'tap', w };
    }
    requestDraw();
  }
}

function moveTool(p) {
  const g = gesture;
  const w = toWorld(p);
  if (g.type === 'brush') {
    const c = cellAt(w);
    if (c.x === g.last.x && c.y === g.last.y) return;
    const dirty = M.paintLine(map, g.last.x, g.last.y, c.x, c.y, prefs.size, prefs.terrain);
    g.last = c;
    if (dirty) { g.changed = true; redrawCells(dirty); requestDraw(); }
  } else if (g.type === 'token') {
    if (!g.moved && isTap(g, p)) return;
    const t = K.findToken(map, tokenId);
    if (!t) return;
    g.moved = true;
    g.to = K.clampToken(map, t.size, Math.round(w.x - g.dx), Math.round(w.y - g.dy));
    requestDraw();
  } else if (g.type === 'measure') {
    if (!g.moved && isTap(g, p)) return;
    g.moved = true;
    const c = cellAt(w);
    g.b = { x: Math.max(0, Math.min(map.w - 1, c.x)), y: Math.max(0, Math.min(map.h - 1, c.y)) };
    requestDraw();
  } else if (g.type === 'rect') {
    g.b = cellAt(w);
    requestDraw();
  } else if (g.type === 'shape') {
    g.ghost = ghostShape(g.kind, g.a, M.clampPoint(map, w.x, w.y));
    requestDraw();
  } else if (g.type === 'move') {
    const s = M.findStructure(map, selectedId);
    if (!s) return;
    const step = s.kind === 'building' || s.kind === 'wall' ? 1 : 0.5;
    Object.assign(s, g.orig);
    const { dx, dy } = M.clampMove(map, s, M.snap(w.x - g.a.x, step), M.snap(w.y - g.a.y, step));
    M.moveStructure(s, dx, dy);
    if (dx || dy) g.changed = true;
    requestDraw();
  } else if (g.type === 'handle') {
    const s = M.findStructure(map, selectedId);
    if (!s) return;
    const c = M.clampPoint(map, w.x, w.y);
    M.dragHandle(s, g.name, c.x, c.y);
    g.changed = true;
    requestDraw();
  }
}

function ghostShape(kind, a, b) {
  const mat = prefs.materials[kind];
  let s;
  if (kind === 'building') s = M.makeStructure('building', { ...M.buildingFromDrag(a.x, a.y, b.x, b.y), material: mat });
  else if (kind === 'tower') s = M.makeStructure('tower', { ...M.towerFromDrag(a.x, a.y, b.x, b.y), material: mat });
  else s = M.makeStructure('wall', { ...M.wallFromDrag(a.x, a.y, b.x, b.y), material: mat });
  return M.keepInMap(map, s);
}

const isTap = (g, p) => Math.hypot(p.x - g.start.x, p.y - g.start.y) < 10;

function endTool(p) {
  const g = gesture;
  gesture = null;
  const w = toWorld(p);

  if (g.type === 'brush') {
    if (g.changed) commit(g.before);
  } else if (g.type === 'token') {
    const t = K.findToken(map, tokenId);
    if (t && g.moved) moveTokenTo(t, g.to.x, g.to.y);
    else if (g.again) { pickToken(null); renderContext(); } // tapping it again lets go
  } else if (g.type === 'measure') {
    const inside = g.w.x >= 0 && g.w.y >= 0 && g.w.x < map.w && g.w.y < map.h;
    if (!g.moved && inside) {
      const t = K.findToken(map, tokenId);
      if (t) { const s = tokenSpot(t.size, g.w); moveTokenTo(t, s.x, s.y); }
      else if (addSide) placeToken(g.w);
    }
  } else if (g.type === 'tap' && isTap(g, p)) {
    if (prefs.tool === 'fill') {
      const c = cellAt(g.w);
      const dirty = M.floodFill(map, c.x, c.y, prefs.terrain);
      if (dirty) { redrawCells(dirty); commit(g.before); }
    } else if (prefs.tool === 'label') {
      const c = M.clampPoint(map, M.snap(g.w.x, 0.5), M.snap(g.w.y, 0.5));
      const s = M.addStructure(map, M.makeStructure('label', { x: c.x, y: c.y }));
      selectedId = s.id;
      commit(g.before);
      renderContext();
      focusLabel();
    }
  } else if (g.type === 'rect') {
    const dirty = M.fillRect(map, g.a.x, g.a.y, g.b.x, g.b.y, prefs.terrain);
    if (dirty) { redrawCells(dirty); commit(g.before); }
  } else if (g.type === 'shape') {
    const ghost = ghostShape(g.kind, g.a, M.clampPoint(map, w.x, w.y));
    if (g.kind === 'wall' && M.wallLength(ghost) === 0) { requestDraw(); return; }
    const s = M.addStructure(map, ghost);
    if (g.kind === 'wall' && prefs.wallTowers) {
      const mat = s.material;
      for (const [x, y] of [[s.x1, s.y1], [s.x2, s.y2]]) {
        const exists = map.structures.some((o) => o.kind === 'tower' && Math.abs(o.x - x) < 0.01 && Math.abs(o.y - y) < 0.01);
        if (!exists) M.addStructure(map, M.makeStructure('tower', { x, y, r: mat === 'wood' ? 0.6 : 0.75, material: mat, label: '' }));
      }
    }
    selectedId = s.id;
    commit(g.before);
    renderContext();
  } else if (g.type === 'move' || g.type === 'handle') {
    if (g.changed) commit(g.before);
    renderContext();
  }
  requestDraw();
}

/* ---------- UI: tools and context row ---------- */

function renderTools() {
  $('tools').innerHTML = TOOLS.map((t) => `
    <button class="tool${prefs.tool === t.id ? ' on' : ''}" data-tool="${t.id}" title="${t.name} (${t.key.toUpperCase()})" aria-pressed="${prefs.tool === t.id}">
      <svg viewBox="0 0 24 24">${ICONS[t.id]}</svg><span>${t.name}</span>
    </button>`).join('');
}

function setTool(id) {
  if (!TOOLS.some((t) => t.id === id)) return;
  prefs.tool = id;
  savePrefs();
  if (!SHAPE_TOOLS.has(id)) selectedId = null;
  if (id !== 'token') pickToken(null);
  canvas.className = id === 'pan' ? 'pan' : TERRAIN_TOOLS.has(id) ? 'paint' : '';
  renderTools();
  renderContext();
  requestDraw();
}

function makeSwatches() {
  const size = 80;
  swatchUrls = TERRAINS.map((_, i) => {
    const c = document.createElement('canvas');
    c.width = c.height = size;
    R.drawSwatch(c.getContext('2d'), i, size);
    return c.toDataURL();
  });
}

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function swatchesHTML() {
  return TERRAINS.map((t, i) => `
    <button class="swatch${prefs.terrain === i ? ' on' : ''}" data-terrain="${i}" title="${t.name}">
      <i style="background-image:url(${swatchUrls[i]})"></i><span>${t.name}</span>
    </button>`).join('');
}

function materialChips(kind, current, attr) {
  const list = M.MATERIALS[kind] || [];
  if (list.length < 2) return '';
  return list.map((m) => `<button class="chip${current === m ? ' on' : ''}" ${attr}="${m}">${MATERIAL_NAMES[m]}</button>`).join('');
}

const HINTS = {
  building: 'Drag to draw a house. Tap for a 2×2.',
  tower: 'Tap for a tower, or drag out its size.',
  wall: 'Drag from corner to corner.',
  label: 'Tap the map to place a label.',
  select: 'Tap a shape to edit, move or resize it.',
  pan: 'Drag to move around. Pinch or scroll to zoom.',
};

function renderContext() {
  const el = $('context');
  const tool = prefs.tool;
  const sel = selectedId != null ? M.findStructure(map, selectedId) : null;
  let html = '';
  const token = tool === 'token' && tokenId != null ? K.findToken(map, tokenId) : null;

  if (token) {
    html += `<input class="label-input" id="tokenName" maxlength="40" placeholder="Name" aria-label="Token name" value="${esc(token.name)}" enterkeyhint="done">`;
    html += `<button class="chip round" data-token="color" title="Change color" aria-label="Change color"><span class="dot token-dot" style="background:${token.color}"></span></button>`;
    html += `<span class="stepper"><button data-token="slower" aria-label="Slower">−</button><b>${token.speed} ft</b><button data-token="faster" aria-label="Faster">+</button></span>`;
    html += sizeChips(token.size, 'data-tokensize');
    html += '<button class="chip" data-token="copy">Copy</button><button class="chip danger" data-token="delete">Delete</button><button class="chip" data-token="done">Done</button>';
  } else if (tool === 'token') {
    html += K.SIDES.map((s) => `<button class="chip${addSide === s ? ' on' : ''}" data-addside="${s}" aria-pressed="${addSide === s}">+ ${K.SIDE_NAMES[s]}</button>`).join('');
    if (addSide) html += '<span class="sep"></span>' + sizeChips(addSize, 'data-addsize');
    html += `<span class="hint">${addSide ? 'Tap the map to place.' : 'Tap a token to pick it up.'} Drag open ground to measure.</span>`;
  } else if (sel && SHAPE_TOOLS.has(tool)) {
    const placeholder = sel.kind === 'wall' ? 'Wall name (optional)' : sel.kind === 'label' ? 'Label text' : 'Name it';
    html += `<input class="label-input" id="labelInput" maxlength="40" placeholder="${placeholder}" value="${esc(sel.label || '')}" enterkeyhint="done">`;
    html += materialChips(sel.kind, sel.material, 'data-selmat');
    if (sel.kind === 'label') {
      html += [['S', 0.45], ['M', 0.6], ['L', 0.9], ['XL', 1.4]]
        .map(([n, v]) => `<button class="chip${Math.abs(sel.size - v) < 0.01 ? ' on' : ''}" data-labelsize="${v}">${n}</button>`).join('');
    }
    html += `<button class="chip danger" id="deleteSel">Delete</button>`;
    html += `<button class="chip" id="doneSel">Done</button>`;
  } else if (tool === 'brush') {
    html += [1, 2, 3, 5].map((n) => `<button class="chip round${prefs.size === n ? ' on' : ''}" data-size="${n}" title="Brush ${n}"><span class="dot" style="width:${4 + n * 3}px;height:${4 + n * 3}px"></span></button>`).join('');
    html += '<span class="sep"></span>' + swatchesHTML();
  } else if (TERRAIN_TOOLS.has(tool)) {
    html += swatchesHTML();
  } else if (tool === 'building' || tool === 'tower' || tool === 'wall') {
    html += materialChips(tool, prefs.materials[tool], 'data-mat');
    if (tool === 'wall') html += `<button class="chip${prefs.wallTowers ? ' on' : ''}" id="wallTowers">Towers at ends</button>`;
    html += `<span class="hint">${HINTS[tool]}</span>`;
  } else {
    html += `<span class="hint">${HINTS[tool] || ''}</span>`;
  }
  el.innerHTML = html;

  if ($('tokenName')) setupTokenName($('tokenName'));
  const input = $('labelInput');
  if (input) {
    let before = null;
    input.addEventListener('focus', () => { before = snapshot(); });
    input.addEventListener('input', () => {
      const s = M.findStructure(map, selectedId);
      if (!s) return;
      s.label = input.value;
      requestDraw();
    });
    input.addEventListener('change', () => {
      const s = M.findStructure(map, selectedId);
      if (before && s) {
        const old = M.findStructure(before, s.id);
        if (!old || old.label !== s.label) commit(before);
        before = snapshot();
      }
    });
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') input.blur(); });
  }
}

function sizeChips(current, attr) {
  return [1, 2, 3, 4].map((n) => `<button class="chip${current === n ? ' on' : ''}" ${attr}="${n}" title="${n} by ${n} squares">${n}×${n}</button>`).join('');
}

/* Rename as you type, with one undo step per edit. */
function setupTokenName(input) {
  let before = null;
  const id = tokenId;
  input.addEventListener('focus', () => { before = snapshot(); });
  input.addEventListener('input', () => {
    const t = K.findToken(map, id);
    if (t) { t.name = input.value; requestDraw(); }
  });
  input.addEventListener('change', () => {
    const t = K.findToken(map, id);
    if (!t || !before) return;
    if (!t.name.trim()) { t.name = K.SIDE_NAMES[t.side]; input.value = t.name; }
    const old = K.findToken(before, id);
    if (!old || old.name !== t.name) commit(before);
    before = snapshot();
    requestDraw();
  });
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') input.blur(); });
}

function onTokenAction(act) {
  if (act === 'done') { pickToken(null); renderContext(); requestDraw(); }
  else if (act === 'delete') deleteToken();
  else if (act === 'color') editToken((t) => { t.color = K.TOKEN_COLORS[(K.TOKEN_COLORS.indexOf(t.color) + 1) % K.TOKEN_COLORS.length]; });
  else if (act === 'slower') editToken((t) => { t.speed = Math.max(0, t.speed - 5); });
  else if (act === 'faster') editToken((t) => { t.speed = Math.min(K.MAX_SPEED, t.speed + 5); });
  else if (act === 'copy') {
    const before = snapshot();
    const t = K.copyToken(map, tokenId);
    if (!t) { toast('No room for another'); return; }
    commit(before);
    toast(`${t.name} added`);
    requestDraw();
  }
}

function deleteToken() {
  const before = snapshot();
  if (K.removeToken(map, tokenId)) { tokenId = null; commit(before); }
  renderContext();
  requestDraw();
}

function focusLabel() {
  const input = $('labelInput');
  if (input) { input.focus(); input.select(); }
}

function onContextClick(e) {
  const b = e.target.closest('button');
  if (!b) return;
  const d = b.dataset;
  if (d.token) onTokenAction(d.token);
  else if (d.tokensize) editToken((t) => resizeToken(t, +d.tokensize));
  else if (d.addside) { addSide = addSide === d.addside ? null : d.addside; renderContext(); }
  else if (d.addsize) { addSize = +d.addsize; renderContext(); }
  else if (d.terrain != null) {
    prefs.terrain = +d.terrain;
    savePrefs();
    renderContext();
    toast(TERRAINS[prefs.terrain].name);
  } else if (d.size != null) {
    prefs.size = +d.size; savePrefs(); renderContext();
  } else if (d.mat != null) {
    prefs.materials[prefs.tool] = d.mat; savePrefs(); renderContext();
  } else if (d.selmat != null || d.labelsize != null) {
    const s = M.findStructure(map, selectedId);
    if (!s) return;
    const before = snapshot();
    if (d.selmat != null) { s.material = d.selmat; if (s.kind in prefs.materials) prefs.materials[s.kind] = d.selmat; savePrefs(); }
    else s.size = +d.labelsize;
    commit(before);
    renderContext();
    requestDraw();
  } else if (b.id === 'wallTowers') {
    prefs.wallTowers = !prefs.wallTowers; savePrefs(); renderContext();
  } else if (b.id === 'deleteSel') {
    deleteSelected();
  } else if (b.id === 'doneSel') {
    selectedId = null; renderContext(); requestDraw();
  }
}

function deleteSelected() {
  if (selectedId == null) return;
  const before = snapshot();
  if (M.removeStructure(map, selectedId)) commit(before);
  selectedId = null;
  renderContext();
  requestDraw();
}

/* ---------- top bar and dialogs ---------- */

function updateTitle() {
  $('mapName').textContent = map.name || 'Untitled map';
  $('mapSize').textContent = `${map.w} × ${map.h} squares`;
  document.title = `${map.name || 'Battle Map'} · Battle Map`;
}

function updateButtons() {
  $('undoBtn').disabled = !history.canUndo;
  $('redoBtn').disabled = !history.canRedo;
  const g = $('gridBtn');
  g.classList.toggle('on', prefs.grid);
  g.setAttribute('aria-pressed', String(prefs.grid));
}

let toastTimer = null;
function toast(msg) {
  const t = $('toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 1600);
}

function openMenu() {
  $('nameInput').value = map.name;
  $('newW').value = map.w;
  $('newH').value = map.h;
  $('newT').value = String(TERRAIN_BY_KEY.grass);
  $('menu').showModal();
}

function setupMenu() {
  $('newT').innerHTML = TERRAINS.map((t, i) => `<option value="${i}">${t.name}</option>`).join('');
  $('nameInput').addEventListener('change', () => {
    const before = snapshot();
    map.name = $('nameInput').value.trim() || 'Untitled map';
    commit(before);
    updateTitle();
  });
  $('presets').addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    $('newW').value = b.dataset.w;
    $('newH').value = b.dataset.h;
  });
  $('newBtn').addEventListener('click', () => {
    if (!confirm('Start a new map? This replaces the one on screen. Save a map file first if you want to keep it.')) return;
    const m = M.createMap(+$('newW').value, +$('newH').value, +$('newT').value, $('nameInput').value.trim() || 'Untitled map');
    setMap(m);
    saveNow();
    $('menu').close();
    toast(`New map, ${m.w} × ${m.h}`);
  });
  $('saveFileBtn').addEventListener('click', () => {
    const blob = new Blob([JSON.stringify(M.serialize(map))], { type: 'application/json' });
    downloadBlob(blob, `${slug(map.name)}.battlemap.json`);
  });
  $('openFileBtn').addEventListener('click', () => $('fileInput').click());
  $('fileInput').addEventListener('change', async (e) => {
    const f = e.target.files[0];
    e.target.value = '';
    if (!f) return;
    try {
      const m = M.deserialize(JSON.parse(await f.text()));
      setMap(m);
      saveNow();
      $('menu').close();
      toast(`Opened ${m.name}`);
    } catch (err) {
      alert('That file is not a Battle Map file.');
    }
  });
  $('clearTokensBtn').addEventListener('click', () => {
    if (!map.tokens.length) { toast('No tokens to remove'); return; }
    if (!confirm('Remove every token?')) return;
    const before = snapshot();
    map.tokens = [];
    tokenId = null;
    commit(before);
    renderContext();
    requestDraw();
    $('menu').close();
  });
  $('clearShapesBtn').addEventListener('click', () => {
    if (!map.structures.length) { toast('No shapes to remove'); return; }
    if (!confirm('Remove every house, tower, wall and label?')) return;
    const before = snapshot();
    map.structures = [];
    selectedId = null;
    commit(before);
    renderContext();
    requestDraw();
    $('menu').close();
  });
}

const slug = (s) => (String(s || 'map').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'map');

function downloadBlob(blob, name) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

function renderExportChips() {
  const fits = (px) => map.w * map.h * px * px <= MAX_EXPORT_PIXELS;
  if (!fits(prefs.exportPx)) prefs.exportPx = PX_OPTIONS.filter(fits).pop() || 30;
  $('pxChips').innerHTML = PX_OPTIONS.map((px) => `<button type="button" class="chip${prefs.exportPx === px ? ' on' : ''}" data-px="${px}" ${fits(px) ? '' : 'disabled style="opacity:.35"'}>${px}</button>`).join('');
  $('exportInfo').textContent = `Image will be ${map.w * prefs.exportPx} × ${map.h * prefs.exportPx} pixels.`;
}

function setupExport() {
  $('exportBtn').addEventListener('click', () => {
    $('exportGrid').checked = prefs.exportGrid;
    $('exportTokens').checked = prefs.exportTokens;
    $('exportTokensWrap').hidden = !map.tokens.length;
    renderExportChips();
    $('exportDlg').showModal();
  });
  $('pxChips').addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b || b.disabled) return;
    prefs.exportPx = +b.dataset.px;
    savePrefs();
    renderExportChips();
  });
  $('exportGrid').addEventListener('change', () => { prefs.exportGrid = $('exportGrid').checked; savePrefs(); });
  $('exportTokens').addEventListener('change', () => { prefs.exportTokens = $('exportTokens').checked; savePrefs(); });
  $('doExport').addEventListener('click', async () => {
    const btn = $('doExport');
    btn.disabled = true;
    btn.textContent = 'Drawing…';
    await new Promise((r) => setTimeout(r, 30));
    try {
      const c = R.renderMapImage(map, prefs.exportPx, { grid: prefs.exportGrid, tokens: prefs.exportTokens });
      const blob = await new Promise((r) => c.toBlob(r, 'image/png'));
      if (!blob) throw new Error('Could not make the image');
      const name = `${slug(map.name)}-${map.w}x${map.h}-${prefs.exportPx}px.png`;
      await shareOrDownload(blob, name);
      $('exportDlg').close();
    } catch (err) {
      alert('Export failed: ' + err.message);
    } finally {
      btn.disabled = false;
      btn.textContent = 'Save image';
    }
  });
}

/* ---------- AI render ---------- */

const RENDER_OPTS = {
  style: [['topdown', 'Battle map'], ['aerial', 'Aerial view']],
  time: [['day', 'Day'], ['dusk', 'Dusk'], ['night', 'Night']],
  season: [['summer', 'Summer'], ['autumn', 'Autumn'], ['winter', 'Winter']],
  quality: [['fast', 'Fast'], ['best', 'Best']],
};
const CHIP_ROWS = { style: 'rStyle', time: 'rTime', season: 'rSeason', quality: 'rQuality' };
let lastRender = null; // { image: HTMLImageElement, style, name }
let rendering = false;

/* The map's own picture, without grid or labels, as the model's layout
 * reference. Long side about 1536 pixels. */
function layoutCanvas() {
  const px = Math.max(16, Math.min(96, Math.floor(1536 / Math.max(map.w, map.h))));
  return R.renderMapImage(map, px, { grid: false, labels: false });
}

const renderOpts = () => ({ ...prefs.render, notes: $('rNotes').value });

function refreshRenderUI() {
  const r = prefs.render;
  for (const [key, id] of Object.entries(CHIP_ROWS)) {
    $(id).innerHTML = RENDER_OPTS[key].map(([v, label]) =>
      `<button type="button" class="chip${r[key] === v ? ' on' : ''}" data-rkey="${key}" data-rval="${v}">${label}</button>`).join('');
  }
  $('rPrompt').value = P.buildPrompt(map, renderOpts());
  const has = !!lastRender;
  $('renderView').classList.toggle('has-image', has);
  $('saveRender').hidden = !has;
  $('renderGridWrap').hidden = !has || lastRender.style !== 'topdown';
  $('renderGrid').checked = r.grid;
  $('doRender').textContent = has ? 'Render again' : 'Render';
  $('doRender').disabled = rendering;
  if (has) showRenderImage();
}

function finalRenderCanvas() {
  const img = lastRender.image;
  if (lastRender.style === 'topdown') return R.fitRenderToMap(img, map, { grid: prefs.render.grid });
  const c = document.createElement('canvas');
  c.width = img.naturalWidth; c.height = img.naturalHeight;
  c.getContext('2d').drawImage(img, 0, 0);
  return c;
}

function showRenderImage() {
  const el = $('renderImg');
  if (lastRender.style === 'topdown' && prefs.render.grid) el.src = finalRenderCanvas().toDataURL('image/jpeg', 0.9);
  else el.src = lastRender.image.src;
}

const RENDER_MESSAGES = ['Painting your map…', 'Planting the trees…', 'Raising the walls…', 'Filling the river…', 'Adding the last details…'];

async function doRender() {
  if (rendering) return;
  rendering = true;
  $('renderError').hidden = true;
  $('renderBusy').hidden = false;
  refreshRenderUI();
  let i = 0;
  $('renderBusyText').textContent = RENDER_MESSAGES[0];
  const ticker = setInterval(() => { i = (i + 1) % RENDER_MESSAGES.length; $('renderBusyText').textContent = RENDER_MESSAGES[i]; }, 4000);
  try {
    const opts = renderOpts();
    prefs.render.notes = opts.notes;
    savePrefs();
    const layout = layoutCanvas();
    const reference = { data: layout.toDataURL('image/png').split(',')[1], mimeType: 'image/png' };
    const AI = await import('./ai.js');
    const out = await AI.renderImage({
      prompt: P.buildPrompt(map, opts),
      reference,
      aspectRatio: P.closestAspect(map.w, map.h),
      quality: opts.quality,
    });
    const image = new Image();
    image.src = `data:${out.mimeType};base64,${out.data}`;
    await image.decode();
    lastRender = { image, style: opts.style, name: map.name };
  } catch (err) {
    $('renderError').textContent = err.message || String(err);
    $('renderError').hidden = false;
  } finally {
    clearInterval(ticker);
    rendering = false;
    $('renderBusy').hidden = true;
    refreshRenderUI();
  }
}

function setupRender() {
  $('rNotes').value = prefs.render.notes || '';
  $('renderBtn').addEventListener('click', () => {
    refreshRenderUI();
    $('renderDlg').showModal();
  });
  $('renderDlg').addEventListener('click', (e) => {
    const b = e.target.closest('[data-rkey]');
    if (!b) return;
    prefs.render[b.dataset.rkey] = b.dataset.rval;
    savePrefs();
    refreshRenderUI();
  });
  $('rNotes').addEventListener('input', () => { $('rPrompt').value = P.buildPrompt(map, renderOpts()); });
  $('rNotes').addEventListener('change', () => { prefs.render.notes = $('rNotes').value; savePrefs(); });
  $('doRender').addEventListener('click', doRender);
  $('renderGrid').addEventListener('change', () => { prefs.render.grid = $('renderGrid').checked; savePrefs(); refreshRenderUI(); });
  $('saveRender').addEventListener('click', async () => {
    if (!lastRender) return;
    const c = finalRenderCanvas();
    const blob = await new Promise((r) => c.toBlob(r, 'image/png'));
    if (blob) await shareOrDownload(blob, `${slug(lastRender.name)}-render-${lastRender.style}.png`);
  });
  $('copyPrompt').addEventListener('click', async () => {
    const btn = $('copyPrompt');
    try { await navigator.clipboard.writeText($('rPrompt').value); btn.textContent = 'Copied'; }
    catch { $('rPrompt').select(); btn.textContent = 'Selected, copy it'; }
    setTimeout(() => { btn.textContent = 'Copy prompt'; }, 1800);
  });
  $('saveLayout').addEventListener('click', async () => {
    const blob = await new Promise((r) => layoutCanvas().toBlob(r, 'image/png'));
    if (blob) await shareOrDownload(blob, `${slug(map.name)}-layout.png`);
  });
}

async function shareOrDownload(blob, name) {
  const file = new File([blob], name, { type: 'image/png' });
  const touch = matchMedia('(pointer: coarse)').matches;
  if (touch && navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file], title: map.name }); return; }
    catch (err) { if (err.name === 'AbortError') return; }
  }
  downloadBlob(blob, name);
}

/* ---------- keyboard ---------- */

function onKey(e) {
  const typing = /^(INPUT|SELECT|TEXTAREA)$/.test(document.activeElement?.tagName);
  if (typing || document.querySelector('dialog[open]')) return;
  const k = e.key.toLowerCase();
  if ((e.ctrlKey || e.metaKey) && k === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); return; }
  if ((e.ctrlKey || e.metaKey) && k === 'y') { e.preventDefault(); redo(); return; }
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.key === ' ') { spaceDown = true; canvas.classList.add('pan'); e.preventDefault(); return; }
  if ((e.key === 'Delete' || e.key === 'Backspace') && selectedId != null) { e.preventDefault(); deleteSelected(); return; }
  if ((e.key === 'Delete' || e.key === 'Backspace') && tokenId != null) { e.preventDefault(); deleteToken(); return; }
  if (e.key === 'Escape') { selectedId = null; pickToken(null); renderContext(); requestDraw(); return; }
  if (k === 'g') { toggleGrid(); return; }
  if (k === '0') { fitView(); return; }
  if (k === '=' || k === '+') { zoomCenter(1.25); return; }
  if (k === '-') { zoomCenter(0.8); return; }
  const t = TOOLS.find((t) => t.key === k);
  if (t) setTool(t.id);
}

function toggleGrid() {
  prefs.grid = !prefs.grid;
  savePrefs();
  updateButtons();
  requestDraw();
}

/* ---------- start ---------- */

function init() {
  makeSwatches();
  renderTools();
  setupMenu();
  setupExport();
  setupRender();

  $('tools').addEventListener('click', (e) => {
    const b = e.target.closest('[data-tool]');
    if (b) setTool(b.dataset.tool);
  });
  $('context').addEventListener('click', onContextClick);
  $('menuBtn').addEventListener('click', openMenu);
  $('titleBtn').addEventListener('click', openMenu);
  $('undoBtn').addEventListener('click', undo);
  $('redoBtn').addEventListener('click', redo);
  $('gridBtn').addEventListener('click', toggleGrid);
  $('zoomIn').addEventListener('click', () => zoomCenter(1.3));
  $('zoomOut').addEventListener('click', () => zoomCenter(1 / 1.3));
  $('zoomFit').addEventListener('click', fitView);

  canvas.addEventListener('pointerdown', onPointerDown);
  canvas.addEventListener('pointermove', onPointerMove);
  canvas.addEventListener('pointerup', onPointerUp);
  canvas.addEventListener('pointercancel', onPointerUp);
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    const p = localPoint(e);
    if (e.ctrlKey || Math.abs(e.deltaY) >= Math.abs(e.deltaX)) zoomAt(view.scale * Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015)), p.x, p.y);
    else { view.x -= e.deltaX; requestDraw(); }
  }, { passive: false });
  // Safari's own pinch gestures would zoom the page instead of the map.
  document.addEventListener('gesturestart', (e) => e.preventDefault());

  window.addEventListener('keydown', onKey);
  window.addEventListener('keyup', (e) => { if (e.key === ' ') { spaceDown = false; canvas.classList.toggle('pan', prefs.tool === 'pan'); } });
  window.addEventListener('pagehide', saveNow);
  document.addEventListener('visibilitychange', () => { if (document.hidden) saveNow(); });

  new ResizeObserver(() => resize()).observe($('stage'));
  resize();

  let m = null;
  const saved = loadJSON(STORE_KEY);
  if (saved) { try { m = M.deserialize(saved); } catch { m = null; } }
  const first = !m;
  setMap(m || starterMap());
  setTool(prefs.tool);
  if (first) toast('One finger paints. Two fingers move and zoom.');

  if (document.fonts) document.fonts.ready.then(requestDraw);
}

init();
