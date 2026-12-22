// Generated from apps/battle-map/js/map.js by scripts/sync-battlemap.mjs.
// Do not edit: change the original and run the script.

/* Battle Map: the map model.
 *
 * Pure functions over plain data, no DOM, so the node suite can run them.
 *
 * A map is a grid of terrain ids (one byte per square) plus a list of
 * structures drawn on top. Coordinates are in squares: (0,0) is the top-left
 * corner of the top-left square and (w,h) the bottom-right corner of the map.
 *
 * Structures:
 *   building  { x, y, w, h }          a rectangle, corners on grid lines
 *   tower     { x, y, r }             a circle, centre on a half square
 *   wall      { x1, y1, x2, y2 }      a thick line between grid corners
 *   label     { x, y, size }          free text
 * Every structure also has id, kind, material and label.
 *
 * Tokens (characters and creatures) live in m.tokens; see tokens.js.
 */

const { TERRAINS } = require('./terrain');
const { cleanToken, canPlace, MAX_TOKENS } = require('./tokens');

const MIN_SIZE = 4;
const MAX_SIZE = 100;
const FORMAT = 'battle-map';
const VERSION = 1;

const MATERIALS = {
  building: ['wood', 'stone', 'thatch', 'tent'],
  tower: ['stone', 'wood'],
  wall: ['stone', 'wood'],
  label: ['plain'],
};

const DEFAULT_LABELS = {
  building: 'House',
  tower: 'Tower',
  wall: '',
  label: 'Label',
};

const clampInt = (v, lo, hi) => Math.max(lo, Math.min(hi, Math.round(Number(v) || 0)));

function createMap(w = 24, h = 18, fill = 0, name = 'Untitled map') {
  w = clampInt(w, MIN_SIZE, MAX_SIZE);
  h = clampInt(h, MIN_SIZE, MAX_SIZE);
  const cells = new Uint8Array(w * h);
  cells.fill(validTerrain(fill) ? fill : 0);
  return { name: String(name || 'Untitled map'), w, h, cells, structures: [], tokens: [], nextId: 1 };
}

const validTerrain = (t) => Number.isInteger(t) && t >= 0 && t < TERRAINS.length;
const inBounds = (m, x, y) => x >= 0 && y >= 0 && x < m.w && y < m.h;
const getCell = (m, x, y) => (inBounds(m, x, y) ? m.cells[y * m.w + x] : -1);

/* ---------- dirty rectangles (inclusive square ranges) ---------- */

function unionRect(a, b) {
  if (!a) return b;
  if (!b) return a;
  return { x0: Math.min(a.x0, b.x0), y0: Math.min(a.y0, b.y0), x1: Math.max(a.x1, b.x1), y1: Math.max(a.y1, b.y1) };
}

/* Set one square. Returns a dirty rect if it changed, else null. */
function setCell(m, x, y, t) {
  if (!inBounds(m, x, y) || !validTerrain(t)) return null;
  const i = y * m.w + x;
  if (m.cells[i] === t) return null;
  m.cells[i] = t;
  return { x0: x, y0: y, x1: x, y1: y };
}

/* The squares a brush of a given size covers around (cx, cy). Sizes 1 to 3
 * are squares; bigger brushes trim their corners so they read as round. */
function brushCells(cx, cy, size) {
  size = clampInt(size, 1, 9);
  const off = Math.floor((size - 1) / 2);
  const out = [];
  const lo = -off, hi = size - 1 - off;
  const mid = (lo + hi) / 2, rad = size / 2;
  for (let dy = lo; dy <= hi; dy++) {
    for (let dx = lo; dx <= hi; dx++) {
      if (size >= 4) {
        const ex = dx - mid, ey = dy - mid;
        if (ex * ex + ey * ey > rad * rad + 0.25) continue;
      }
      out.push([cx + dx, cy + dy]);
    }
  }
  return out;
}

function paintBrush(m, cx, cy, size, t) {
  let dirty = null;
  for (const [x, y] of brushCells(cx, cy, size)) dirty = unionRect(dirty, setCell(m, x, y, t));
  return dirty;
}

/* Squares on a straight line from (x0,y0) to (x1,y1), both ends included,
 * so a fast finger still paints a solid stroke. */
function lineCells(x0, y0, x1, y1) {
  const out = [];
  let dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0);
  const sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1;
  let err = dx + dy;
  for (let guard = 0; guard < 10000; guard++) {
    out.push([x0, y0]);
    if (x0 === x1 && y0 === y1) break;
    const e2 = 2 * err;
    if (e2 >= dy) { err += dy; x0 += sx; }
    if (e2 <= dx) { err += dx; y0 += sy; }
  }
  return out;
}

function paintLine(m, x0, y0, x1, y1, size, t) {
  let dirty = null;
  for (const [x, y] of lineCells(x0, y0, x1, y1)) dirty = unionRect(dirty, paintBrush(m, x, y, size, t));
  return dirty;
}

function fillRect(m, x0, y0, x1, y1, t) {
  const ax = Math.max(0, Math.min(x0, x1)), bx = Math.min(m.w - 1, Math.max(x0, x1));
  const ay = Math.max(0, Math.min(y0, y1)), by = Math.min(m.h - 1, Math.max(y0, y1));
  let dirty = null;
  for (let y = ay; y <= by; y++) for (let x = ax; x <= bx; x++) dirty = unionRect(dirty, setCell(m, x, y, t));
  return dirty;
}

/* Bucket fill: every square joined edge-to-edge to (x, y) with the same
 * terrain becomes t. */
function floodFill(m, x, y, t) {
  if (!inBounds(m, x, y) || !validTerrain(t)) return null;
  const from = getCell(m, x, y);
  if (from === t) return null;
  const stack = [y * m.w + x];
  let dirty = null;
  while (stack.length) {
    const i = stack.pop();
    if (m.cells[i] !== from) continue;
    m.cells[i] = t;
    const cx = i % m.w, cy = (i - cx) / m.w;
    dirty = unionRect(dirty, { x0: cx, y0: cy, x1: cx, y1: cy });
    if (cx > 0) stack.push(i - 1);
    if (cx < m.w - 1) stack.push(i + 1);
    if (cy > 0) stack.push(i - m.w);
    if (cy < m.h - 1) stack.push(i + m.w);
  }
  return dirty;
}

/* ---------- structures ---------- */

const snap = (v, step = 1) => Math.round(v / step) * step;

function makeStructure(kind, props = {}) {
  const base = { kind, material: MATERIALS[kind] ? MATERIALS[kind][0] : 'plain', label: DEFAULT_LABELS[kind] ?? '' };
  if (kind === 'building') return { ...base, x: 0, y: 0, w: 2, h: 2, ...props };
  if (kind === 'tower') return { ...base, x: 0.5, y: 0.5, r: 1, ...props };
  if (kind === 'wall') return { ...base, x1: 0, y1: 0, x2: 2, y2: 0, ...props };
  if (kind === 'label') return { ...base, x: 0, y: 0, size: 0.6, ...props };
  throw new Error('unknown structure kind ' + kind);
}

function addStructure(m, s) {
  const st = { ...s, id: m.nextId++ };
  m.structures.push(st);
  return st;
}

function removeStructure(m, id) {
  const i = m.structures.findIndex((s) => s.id === id);
  if (i < 0) return false;
  m.structures.splice(i, 1);
  return true;
}

const findStructure = (m, id) => m.structures.find((s) => s.id === id) || null;

/* A wall is this many squares thick, by material. */
const wallThickness = (s) => (s.material === 'wood' ? 0.3 : 0.5);

/* A rough size for a label's text, used for hit testing and the selection box. */
function labelBox(s) {
  const text = s.label || ' ';
  const w = Math.max(0.6, text.length * s.size * 0.55);
  const h = s.size * 1.2;
  return { x0: s.x - w / 2, y0: s.y - h / 2, x1: s.x + w / 2, y1: s.y + h / 2 };
}

function structureBounds(s) {
  if (s.kind === 'building') return { x0: s.x, y0: s.y, x1: s.x + s.w, y1: s.y + s.h };
  if (s.kind === 'tower') return { x0: s.x - s.r, y0: s.y - s.r, x1: s.x + s.r, y1: s.y + s.r };
  if (s.kind === 'wall') {
    const t = wallThickness(s) / 2;
    return { x0: Math.min(s.x1, s.x2) - t, y0: Math.min(s.y1, s.y2) - t, x1: Math.max(s.x1, s.x2) + t, y1: Math.max(s.y1, s.y2) + t };
  }
  return labelBox(s);
}

function distToSegment(px, py, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay;
  const len2 = dx * dx + dy * dy;
  let t = len2 ? ((px - ax) * dx + (py - ay) * dy) / len2 : 0;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

function hitsStructure(s, x, y, tol = 0) {
  if (s.kind === 'building') return x >= s.x - tol && x <= s.x + s.w + tol && y >= s.y - tol && y <= s.y + s.h + tol;
  if (s.kind === 'tower') return Math.hypot(x - s.x, y - s.y) <= s.r + tol;
  if (s.kind === 'wall') return distToSegment(x, y, s.x1, s.y1, s.x2, s.y2) <= wallThickness(s) / 2 + tol;
  const b = labelBox(s);
  return x >= b.x0 - tol && x <= b.x1 + tol && y >= b.y0 - tol && y <= b.y1 + tol;
}

/* The topmost structure under a point. Labels and towers sit above walls,
 * which sit above buildings, matching the drawing order. */
function hitTest(m, x, y, tol = 0) {
  const order = drawOrder(m.structures);
  for (let i = order.length - 1; i >= 0; i--) if (hitsStructure(order[i], x, y, tol)) return order[i];
  return null;
}

const LAYER = { building: 0, wall: 1, tower: 2, label: 3 };
function drawOrder(list) {
  return list.map((s, i) => [s, i]).sort((a, b) => (LAYER[a[0].kind] - LAYER[b[0].kind]) || (a[1] - b[1])).map((p) => p[0]);
}

function moveStructure(s, dx, dy) {
  if (s.kind === 'wall') { s.x1 += dx; s.y1 += dy; s.x2 += dx; s.y2 += dy; }
  else { s.x += dx; s.y += dy; }
}

/* Drag handles for resizing a selected structure. */
function handles(s) {
  if (s.kind === 'building') return [
    { name: 'nw', x: s.x, y: s.y }, { name: 'ne', x: s.x + s.w, y: s.y },
    { name: 'sw', x: s.x, y: s.y + s.h }, { name: 'se', x: s.x + s.w, y: s.y + s.h },
  ];
  if (s.kind === 'tower') return [{ name: 'r', x: s.x + s.r, y: s.y }];
  if (s.kind === 'wall') return [{ name: 'a', x: s.x1, y: s.y1 }, { name: 'b', x: s.x2, y: s.y2 }];
  return [];
}

/* Move one handle to (x, y), snapping to the grid. Buildings keep at least
 * one square each way and towers at least half a square of radius. */
function dragHandle(s, name, x, y) {
  if (s.kind === 'building') {
    let x0 = s.x, y0 = s.y, x1 = s.x + s.w, y1 = s.y + s.h;
    const gx = snap(x), gy = snap(y);
    if (name.includes('w')) x0 = Math.min(gx, x1 - 1); else x1 = Math.max(gx, x0 + 1);
    if (name.includes('n')) y0 = Math.min(gy, y1 - 1); else y1 = Math.max(gy, y0 + 1);
    s.x = x0; s.y = y0; s.w = x1 - x0; s.h = y1 - y0;
  } else if (s.kind === 'tower') {
    s.r = Math.max(0.5, snap(Math.hypot(x - s.x, y - s.y), 0.5));
  } else if (s.kind === 'wall') {
    if (name === 'a') { s.x1 = snap(x); s.y1 = snap(y); } else { s.x2 = snap(x); s.y2 = snap(y); }
  }
}

/* A building from two dragged corners, snapped to grid lines. A tap (no
 * drag) makes a 2x2 building at that spot. */
function buildingFromDrag(ax, ay, bx, by) {
  let x0 = snap(Math.min(ax, bx)), x1 = snap(Math.max(ax, bx));
  let y0 = snap(Math.min(ay, by)), y1 = snap(Math.max(ay, by));
  if (x1 - x0 < 1 && y1 - y0 < 1) { x0 = Math.floor(ax); y0 = Math.floor(ay); x1 = x0 + 2; y1 = y0 + 2; }
  if (x1 - x0 < 1) x1 = x0 + 1;
  if (y1 - y0 < 1) y1 = y0 + 1;
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

/* A tower centred on the nearest half square, sized by the drag. */
function towerFromDrag(ax, ay, bx, by) {
  const x = snap(ax, 0.5), y = snap(ay, 0.5);
  const d = Math.hypot(bx - x, by - y);
  return { x, y, r: d < 0.4 ? 1 : Math.max(0.5, snap(d, 0.5)) };
}

function wallFromDrag(ax, ay, bx, by) {
  return { x1: snap(ax), y1: snap(ay), x2: snap(bx), y2: snap(by) };
}

const wallLength = (s) => Math.hypot(s.x2 - s.x1, s.y2 - s.y1);

const clampPoint = (m, x, y) => ({ x: Math.max(0, Math.min(m.w, x)), y: Math.max(0, Math.min(m.h, y)) });

/* The points of a structure that must stay on the map: a building's
 * corners, a wall's ends, a tower's or label's centre. */
function anchorBox(s) {
  if (s.kind === 'building') return { x0: s.x, y0: s.y, x1: s.x + s.w, y1: s.y + s.h };
  if (s.kind === 'wall') return { x0: Math.min(s.x1, s.x2), y0: Math.min(s.y1, s.y2), x1: Math.max(s.x1, s.x2), y1: Math.max(s.y1, s.y2) };
  return { x0: s.x, y0: s.y, x1: s.x, y1: s.y };
}

/* Shrink a move so the structure stays on the map. */
function clampMove(m, s, dx, dy) {
  const b = anchorBox(s);
  dx = Math.max(-b.x0, Math.min(m.w - b.x1, dx));
  dy = Math.max(-b.y0, Math.min(m.h - b.y1, dy));
  return { dx, dy };
}

/* Slide a new structure back onto the map, shrinking a building that is
 * bigger than the map itself. */
function keepInMap(m, s) {
  if (s.kind === 'building') { s.w = Math.min(s.w, m.w); s.h = Math.min(s.h, m.h); }
  const { dx, dy } = clampMove(m, s, 0, 0);
  moveStructure(s, dx, dy);
  return s;
}

/* ---------- copying, saving and loading ---------- */

function cloneMap(m) {
  return { ...m, cells: new Uint8Array(m.cells), structures: m.structures.map((s) => ({ ...s })), tokens: m.tokens.map((t) => ({ ...t })) };
}

const ALPHA = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ';

/* Run-length encode the squares: "120a6b" is 120 of terrain 0 then 6 of 1. */
function encodeCells(cells) {
  let out = '';
  for (let i = 0; i < cells.length;) {
    let j = i;
    while (j < cells.length && cells[j] === cells[i]) j++;
    const n = j - i;
    out += (n > 1 ? n : '') + ALPHA[cells[i]];
    i = j;
  }
  return out;
}

function decodeCells(str, length) {
  const cells = new Uint8Array(length);
  let i = 0, num = '';
  for (const ch of String(str || '')) {
    if (ch >= '0' && ch <= '9') { num += ch; continue; }
    const t = ALPHA.indexOf(ch);
    const n = num ? parseInt(num, 10) : 1;
    num = '';
    if (t < 0) continue;
    const v = validTerrain(t) ? t : 0;
    for (let k = 0; k < n && i < length; k++) cells[i++] = v;
  }
  return cells;
}

function serialize(m) {
  return {
    format: FORMAT, version: VERSION, name: m.name, w: m.w, h: m.h,
    cells: encodeCells(m.cells),
    structures: m.structures.map(({ id, ...s }) => s),
    tokens: m.tokens.map(({ id, ...t }) => t),
  };
}

const num = (v, d = 0) => (Number.isFinite(Number(v)) ? Number(v) : d);

function cleanStructure(raw) {
  if (!raw || !MATERIALS[raw.kind]) return null;
  const s = makeStructure(raw.kind);
  for (const k of Object.keys(s)) if (k !== 'kind' && k in raw) s[k] = typeof s[k] === 'number' ? num(raw[k], s[k]) : String(raw[k]).slice(0, 80);
  if (!MATERIALS[s.kind].includes(s.material)) s.material = MATERIALS[s.kind][0];
  if (s.kind === 'building') { s.w = Math.max(1, s.w); s.h = Math.max(1, s.h); }
  if (s.kind === 'tower') s.r = Math.max(0.5, s.r);
  if (s.kind === 'label') s.size = Math.min(3, Math.max(0.3, s.size));
  return s;
}

/* Load a saved map, tolerating junk: bad sizes are clamped, unknown
 * terrain becomes grass, and unknown structures and overlapping tokens are
 * dropped. */
function deserialize(obj) {
  if (!obj || typeof obj !== 'object' || obj.format !== FORMAT) throw new Error('Not a battle map file');
  const m = createMap(obj.w, obj.h, 0, obj.name);
  m.cells = decodeCells(obj.cells, m.w * m.h);
  for (const raw of Array.isArray(obj.structures) ? obj.structures : []) {
    const s = cleanStructure(raw);
    if (s) addStructure(m, s);
  }
  for (const raw of (Array.isArray(obj.tokens) ? obj.tokens : []).slice(0, MAX_TOKENS)) {
    const t = cleanToken(m, raw);
    if (t && canPlace(m, t.size, t.x, t.y)) m.tokens.push({ ...t, id: m.nextId++ });
  }
  return m;
}

/* ---------- undo ---------- */

class History {
  constructor(limit = 60) { this.limit = limit; this.undoStack = []; this.redoStack = []; }
  /* Record the state before a change. */
  push(snapshot) {
    this.undoStack.push(snapshot);
    if (this.undoStack.length > this.limit) this.undoStack.shift();
    this.redoStack.length = 0;
  }
  undo(current) {
    if (!this.undoStack.length) return null;
    this.redoStack.push(current);
    return this.undoStack.pop();
  }
  redo(current) {
    if (!this.redoStack.length) return null;
    this.undoStack.push(current);
    return this.redoStack.pop();
  }
  get canUndo() { return this.undoStack.length > 0; }
  get canRedo() { return this.redoStack.length > 0; }
  clear() { this.undoStack.length = 0; this.redoStack.length = 0; }
}

module.exports = { MIN_SIZE, MAX_SIZE, FORMAT, VERSION, MATERIALS, DEFAULT_LABELS, createMap, validTerrain, inBounds, getCell, unionRect, setCell, brushCells, paintBrush, lineCells, paintLine, fillRect, floodFill, snap, makeStructure, addStructure, removeStructure, findStructure, wallThickness, labelBox, structureBounds, hitsStructure, hitTest, drawOrder, moveStructure, handles, dragHandle, buildingFromDrag, towerFromDrag, wallFromDrag, wallLength, clampPoint, clampMove, keepInMap, cloneMap, encodeCells, decodeCells, serialize, deserialize, History };
