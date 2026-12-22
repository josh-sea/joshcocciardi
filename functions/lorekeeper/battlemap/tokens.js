// Generated from apps/battle-map/js/tokens.js by scripts/sync-battlemap.mjs.
// Do not edit: change the original and run the script.

/* Battle Map: tokens and movement.
 *
 * Pure functions over a map from map.js, no DOM.
 *
 * A token is a placeholder for a character or creature:
 *   { id, side, name, color, size, speed, x, y }
 * (x, y) is its top-left square and it covers size x size squares. Speed is
 * in feet. One square is 5 feet and a diagonal step costs the same as a
 * straight one, the usual fifth-edition grid rule.
 */

const { TERRAINS, movementFor } = require('./terrain');

const FEET = 5;
const SIDES = ['hero', 'foe', 'npc'];
const SIDE_NAMES = { hero: 'Hero', foe: 'Foe', npc: 'NPC' };
const TOKEN_COLORS = ['#3f7fd0', '#c8443a', '#4c9a4a', '#8a56c2', '#d98a2b', '#2a9d98', '#c9518f', '#6d7078'];
const MAX_TOKEN_SIZE = 4;
const MAX_SPEED = 120;
const MAX_TOKENS = 200;

const clampInt = (v, lo, hi, d = lo) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.max(lo, Math.min(hi, Math.round(n))) : d;
};

/* ---------- names ---------- */

/* 0 is A, 25 is Z, 26 is AA. */
function letters(n) {
  let s = '';
  for (n += 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
}

/* The first unused "Base 1" (or "Base A" when lettered). */
function freeName(m, base, lettered) {
  const used = new Set(m.tokens.map((t) => t.name.toLowerCase()));
  for (let i = 0; ; i++) {
    const name = `${base} ${lettered ? letters(i) : i + 1}`;
    if (!used.has(name.toLowerCase())) return name;
  }
}

/* The one or two characters on the disc: "Goblin B" is B, "Hero 2" is 2,
 * "Mira Vale" is MV and "Vex" is Ve. */
function tokenTag(t) {
  const words = String(t.name || '').trim().split(/\s+/).filter(Boolean);
  if (!words.length) return '?';
  const last = [...words[words.length - 1]];
  if (words.length > 1 && last.length <= 2) return last.join('').toUpperCase();
  if (words.length > 1) return ([...words[0]][0] + last[0]).toUpperCase();
  const w = [...words[0]];
  return w[0].toUpperCase() + (w[1] || '');
}

/* ---------- adding, finding, removing ---------- */

function makeToken(props = {}) {
  const side = SIDES.includes(props.side) ? props.side : 'hero';
  const fallback = { hero: 0, foe: 1, npc: 7 }[side];
  return {
    side,
    name: String(props.name ?? SIDE_NAMES[side]).slice(0, 40),
    color: TOKEN_COLORS.includes(props.color) ? props.color : TOKEN_COLORS[fallback],
    size: clampInt(props.size, 1, MAX_TOKEN_SIZE, 1),
    speed: clampInt(props.speed ?? 30, 0, MAX_SPEED, 30),
    x: clampInt(props.x, 0, 1000, 0),
    y: clampInt(props.y, 0, 1000, 0),
  };
}

const clampToken = (m, size, x, y) => ({
  x: Math.max(0, Math.min(m.w - size, x)),
  y: Math.max(0, Math.min(m.h - size, y)),
});

const findToken = (m, id) => m.tokens.find((t) => t.id === id) || null;

function tokenAt(m, x, y) {
  for (let i = m.tokens.length - 1; i >= 0; i--) {
    const t = m.tokens[i];
    if (x >= t.x && y >= t.y && x < t.x + t.size && y < t.y + t.size) return t;
  }
  return null;
}

/* The closest token whose edge is within tol squares of a point, for
 * fingers that land just beside a small one. */
function tokenNear(m, x, y, tol) {
  let best = null, bd = tol;
  for (const t of m.tokens) {
    const d = Math.hypot(Math.max(t.x - x, 0, x - t.x - t.size), Math.max(t.y - y, 0, y - t.y - t.size));
    if (d <= bd) { bd = d; best = t; }
  }
  return best;
}

/* Is a size x size footprint at (x, y) on the map and clear of every other token? */
function canPlace(m, size, x, y, exceptId = null) {
  if (x < 0 || y < 0 || x + size > m.w || y + size > m.h) return false;
  return !m.tokens.some((t) => t.id !== exceptId
    && x < t.x + t.size && t.x < x + size && y < t.y + t.size && t.y < y + size);
}

/* Add a token, or return null if it does not fit there. Heroes take the
 * next colour along so a party is easy to tell apart. */
function addToken(m, props) {
  if (m.tokens.length >= MAX_TOKENS) return null;
  const t = makeToken(props);
  if (!canPlace(m, t.size, t.x, t.y)) return null;
  if (props.name == null) t.name = freeName(m, SIDE_NAMES[t.side], t.side === 'foe');
  if (props.color == null && t.side === 'hero') {
    const heroes = TOKEN_COLORS.filter((c) => c !== TOKEN_COLORS[1]); // red is for foes
    const used = new Set(m.tokens.map((o) => o.color));
    t.color = heroes.find((c) => !used.has(c)) || heroes[m.tokens.length % heroes.length];
  }
  t.id = m.nextId++;
  m.tokens.push(t);
  return t;
}

/* A copy in the nearest open spot, with the next letter or number. */
function copyToken(m, id) {
  const t = findToken(m, id);
  if (!t) return null;
  const words = t.name.trim().split(/\s+/);
  const end = words[words.length - 1];
  const numbered = words.length > 1 && /^\d+$/.test(end);
  const lettered = words.length > 1 && /^[A-Z]{1,2}$/.test(end);
  const base = numbered || lettered ? words.slice(0, -1).join(' ') : t.name.trim() || SIDE_NAMES[t.side];
  const spot = nearestSpot(m, t);
  if (!spot) return null;
  return addToken(m, { ...t, ...spot, name: freeName(m, base, lettered || (!numbered && t.side === 'foe')) });
}

function nearestSpot(m, t) {
  for (let r = t.size; r < Math.max(m.w, m.h); r++) {
    let best = null;
    for (let y = t.y - r; y <= t.y + r; y++) for (let x = t.x - r; x <= t.x + r; x++) {
      if (Math.max(Math.abs(x - t.x), Math.abs(y - t.y)) !== r || !canPlace(m, t.size, x, y)) continue;
      const d = Math.hypot(x - t.x, y - t.y);
      if (!best || d < best.d) best = { x, y, d };
    }
    if (best) return { x: best.x, y: best.y };
  }
  return null;
}

function removeToken(m, id) {
  const i = m.tokens.findIndex((t) => t.id === id);
  if (i < 0) return false;
  m.tokens.splice(i, 1);
  return true;
}

/* A token from a saved file, or null if it makes no sense on this map. */
function cleanToken(m, raw) {
  if (!raw || typeof raw !== 'object' || !SIDES.includes(raw.side)) return null;
  const t = makeToken(raw);
  t.size = Math.min(t.size, m.w, m.h);
  return { ...t, ...clampToken(m, t.size, t.x, t.y) };
}

/* ---------- distance ---------- */

/* Straight-line distance in feet between two squares. */
const squaresApart = (ax, ay, bx, by) => Math.max(Math.abs(ax - bx), Math.abs(ay - by));
const feetApart = (ax, ay, bx, by) => squaresApart(ax, ay, bx, by) * FEET;

/* ---------- what is in the way ---------- */

const cross = (ax, ay, bx, by, cx, cy) => Math.sign((bx - ax) * (cy - ay) - (by - ay) * (cx - ax));
const within = (ax, ay, bx, by, px, py) => px >= Math.min(ax, bx) && px <= Math.max(ax, bx) && py >= Math.min(ay, by) && py <= Math.max(ay, by);

/* Do two segments cross or touch? Touching counts, so nobody slips
 * diagonally past the end of a wall. */
function segmentsTouch(ax, ay, bx, by, cx, cy, dx, dy) {
  const o1 = cross(ax, ay, bx, by, cx, cy), o2 = cross(ax, ay, bx, by, dx, dy);
  const o3 = cross(cx, cy, dx, dy, ax, ay), o4 = cross(cx, cy, dx, dy, bx, by);
  if (o1 !== o2 && o3 !== o4) return true;
  return (o1 === 0 && within(ax, ay, bx, by, cx, cy)) || (o2 === 0 && within(ax, ay, bx, by, dx, dy))
    || (o3 === 0 && within(cx, cy, dx, dy, ax, ay)) || (o4 === 0 && within(cx, cy, dx, dy, bx, by));
}

const E = 1, S = 2, SE = 4, SW = 8;
const EDGES = [[1, 0, E], [0, 1, S], [1, 1, SE], [-1, 1, SW]];

/* Which steps walls block (a bit per direction, per square) and which
 * building or tower each square is inside (0 for outdoors). */
function obstacles(m) {
  const edges = new Uint8Array(m.w * m.h);
  const inside = new Uint16Array(m.w * m.h);
  let room = 0;
  for (const s of m.structures) {
    if (s.kind === 'wall') {
      const x0 = Math.max(0, Math.floor(Math.min(s.x1, s.x2)) - 2), x1 = Math.min(m.w - 1, Math.ceil(Math.max(s.x1, s.x2)) + 1);
      const y0 = Math.max(0, Math.floor(Math.min(s.y1, s.y2)) - 2), y1 = Math.min(m.h - 1, Math.ceil(Math.max(s.y1, s.y2)) + 1);
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) for (const [dx, dy, bit] of EDGES) {
        if (segmentsTouch(x + 0.5, y + 0.5, x + dx + 0.5, y + dy + 0.5, s.x1, s.y1, s.x2, s.y2)) edges[y * m.w + x] |= bit;
      }
    } else if (s.kind === 'building' || (s.kind === 'tower' && s.r >= 1)) {
      room++;
      const b = s.kind === 'building' ? [s.x, s.y, s.x + s.w, s.y + s.h] : [s.x - s.r, s.y - s.r, s.x + s.r, s.y + s.r];
      for (let y = Math.max(0, Math.floor(b[1])); y < Math.min(m.h, b[3]); y++) {
        for (let x = Math.max(0, Math.floor(b[0])); x < Math.min(m.w, b[2]); x++) {
          const cx = x + 0.5, cy = y + 0.5;
          const hit = s.kind === 'building' ? cx > b[0] && cx < b[2] && cy > b[1] && cy < b[3] : Math.hypot(cx - s.x, cy - s.y) < s.r - 0.1;
          if (hit) inside[y * m.w + x] = room;
        }
      }
    }
  }
  return { edges, inside };
}

/* ---------- movement ---------- */

const STEPS = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1]];

/* Everywhere a token can walk from where it stands, by the cheapest route.
 *
 * Walls block. Buildings and towers can be walked into (their doors are not
 * drawn) but not through. Tokens of the other side block, friends can be
 * passed, and difficult terrain costs double. Routes only cross a hazard
 * such as lava when there is no way around it.
 *
 * Returns { w, h, from, feet, prev, hazard }, arrays per square for the
 * token's top-left corner; feet is Infinity where it cannot go. */
function reach(m, token) {
  const { w, h } = m, n = w * h, size = token.size;
  const { edges, inside } = obstacles(m);
  const feet = new Float64Array(n).fill(Infinity);
  const rank = new Float64Array(n).fill(Infinity);
  const prev = new Int32Array(n).fill(-1);
  const hazard = new Uint8Array(n);
  const done = new Uint8Array(n);

  const enemy = new Uint8Array(n);
  for (const o of m.tokens) {
    if (o.id === token.id || (o.side === 'foe') === (token.side === 'foe')) continue;
    for (let y = o.y; y < Math.min(h, o.y + o.size); y++) for (let x = o.x; x < Math.min(w, o.x + o.size); x++) enemy[y * w + x] = 1;
  }

  const fits = (x, y) => x >= 0 && y >= 0 && x + size <= w && y + size <= h;
  const roomAt = (x, y) => {
    for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) { const r = inside[(y + j) * w + x + i]; if (r) return r; }
    return 0;
  };
  /* The square an edge is stored on, and its bit, for a step. */
  const blocked = (x, y, dx, dy) => {
    if (dy < 0 || (dy === 0 && dx < 0)) { x += dx; y += dy; dx = -dx; dy = -dy; }
    const bit = dy === 0 ? E : dx === 0 ? S : dx > 0 ? SE : SW;
    return (edges[y * w + x] & bit) !== 0;
  };
  /* Would a big token have a wall running through the middle of it? */
  const split = (x, y) => {
    for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) {
      const e = edges[(y + j) * w + x + i];
      if ((i < size - 1 && e & E) || (j < size - 1 && e & S)) return true;
    }
    return false;
  };
  const home = fits(token.x, token.y) ? roomAt(token.x, token.y) : 0;

  /* A small binary heap of [rank, square]. */
  const heap = [];
  const push = (r, i) => {
    let k = heap.push([r, i]) - 1;
    while (k > 0) { const p = (k - 1) >> 1; if (heap[p][0] <= heap[k][0]) break; [heap[p], heap[k]] = [heap[k], heap[p]]; k = p; }
  };
  const pop = () => {
    const top = heap[0], last = heap.pop();
    if (heap.length) {
      heap[0] = last;
      for (let k = 0; ;) {
        let c = 2 * k + 1;
        if (c >= heap.length) break;
        if (c + 1 < heap.length && heap[c + 1][0] < heap[c][0]) c++;
        if (heap[k][0] <= heap[c][0]) break;
        [heap[k], heap[c]] = [heap[c], heap[k]]; k = c;
      }
    }
    return top;
  };

  const from = token.y * w + token.x;
  if (!fits(token.x, token.y)) return { w, h, from, feet, prev, hazard };
  feet[from] = rank[from] = 0;
  push(0, from);
  while (heap.length) {
    const i = pop()[1];
    if (done[i]) continue;
    done[i] = 1;
    const x = i % w, y = (i - x) / w;
    const here = roomAt(x, y);
    for (const [dx, dy] of STEPS) {
      const nx = x + dx, ny = y + dy;
      if (!fits(nx, ny)) continue;
      const ni = ny * w + nx;
      if (done[ni]) continue;
      const there = roomAt(nx, ny);
      if (there !== here && here !== 0 && here !== home) continue;
      // No cutting the corner of a building.
      if (dx && dy && there === here && (roomAt(nx, y) !== here || roomAt(x, ny) !== here)) continue;
      let cost = 1, danger = 0, stop = false;
      for (let j = 0; j < size && !stop; j++) for (let k = 0; k < size; k++) {
        const c = (ny + j) * w + nx + k;
        if (enemy[c] || blocked(x + k, y + j, dx, dy)) { stop = true; break; }
        if (inside[c]) continue; // indoors has a floor
        const mv = movementFor(m.cells[c]);
        cost = Math.max(cost, mv.cost);
        if (mv.hazard) danger = 1;
      }
      if (stop || (size > 1 && split(nx, ny))) continue;
      // Rank by feet, but avoid hazards first and break ties toward straight steps.
      const r = rank[i] + cost * FEET + danger * 1e6 + (dx && dy ? 0.001 : 0);
      if (r < rank[ni]) {
        rank[ni] = r;
        feet[ni] = feet[i] + cost * FEET;
        hazard[ni] = hazard[i] | danger;
        prev[ni] = i;
        push(r, ni);
      }
    }
  }
  return { w, h, from, feet, prev, hazard };
}

/* The route to (x, y) as [{x, y, feet}], start included, or null. */
function pathTo(r, x, y) {
  if (x < 0 || y < 0 || x >= r.w || y >= r.h) return null;
  let i = y * r.w + x;
  if (r.feet[i] === Infinity) return null;
  const out = [];
  for (; i >= 0; i = r.prev[i]) out.push({ x: i % r.w, y: Math.floor(i / r.w), feet: r.feet[i] });
  return out.reverse();
}

/* What slows a route down, in words, in the order it is met. */
function pathNotes(m, path) {
  const { inside } = obstacles(m);
  const out = [];
  for (const p of path.slice(1)) {
    const i = p.y * m.w + p.x;
    const note = inside[i] ? '' : movementFor(m.cells[i]).note;
    if (note && !out.includes(note)) out.push(note);
  }
  return out;
}

/* ---------- distance and sight between tokens ---------- */

/* Feet between two {x, y, size} footprints: 5 when they touch, 0 when they
 * overlap. */
function feetBetween(a, b) {
  const gap = (p, ps, q, qs) => Math.max(q - (p + ps) + 1, p - (q + qs) + 1, 0);
  return Math.max(gap(a.x, a.size, b.x, b.size), gap(a.y, a.size, b.y, b.size)) * FEET;
}

function circleHit(s, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay, len2 = dx * dx + dy * dy;
  const t = len2 ? Math.max(0, Math.min(1, ((s.x - ax) * dx + (s.y - ay) * dy) / len2)) : 0;
  return Math.hypot(ax + t * dx - s.x, ay + t * dy - s.y) < s.r - 0.05;
}
function solidHolds(s, x, y) {
  return s.kind === 'building' ? x > s.x && x < s.x + s.w && y > s.y && y < s.y + s.h : Math.hypot(x - s.x, y - s.y) < s.r - 0.05;
}
function solidHit(s, ax, ay, bx, by) {
  if (s.kind === 'tower') return circleHit(s, ax, ay, bx, by);
  const x0 = s.x + 0.01, y0 = s.y + 0.01, x1 = s.x + s.w - 0.01, y1 = s.y + s.h - 0.01;
  return segmentsTouch(ax, ay, bx, by, x0, y0, x1, y1) || segmentsTouch(ax, ay, bx, by, x1, y0, x0, y1);
}

const SPOTS = [[0.5, 0.5], [0.2, 0.2], [0.8, 0.2], [0.2, 0.8], [0.8, 0.8]];

/* Can a see b? Walls block. Buildings and towers block, except between two
 * tokens inside the same one, or across a doorway when they are next to each
 * other. One clear line from anywhere in one to anywhere in the other is
 * enough. cover is true when forest stands between them, or the target is
 * in it, and they are not adjacent. */
function sightline(m, a, b) {
  const adjacent = feetBetween(a, b) <= FEET;
  const walls = m.structures.filter((s) => s.kind === 'wall');
  const solids = m.structures.filter((s) => s.kind === 'building' || s.kind === 'tower');
  const open = (ax, ay, bx, by) => {
    if (walls.some((s) => segmentsTouch(ax, ay, bx, by, s.x1, s.y1, s.x2, s.y2))) return false;
    return !solids.some((s) => {
      const inA = solidHolds(s, ax, ay), inB = solidHolds(s, bx, by);
      if (inA && inB) return false;
      if (inA !== inB) return !(adjacent && s.kind === 'building');
      return solidHit(s, ax, ay, bx, by);
    });
  };
  const spots = (t) => {
    const out = [];
    for (let j = 0; j < t.size; j++) for (let i = 0; i < t.size; i++) for (const [u, v] of SPOTS) out.push([t.x + i + u, t.y + j + v]);
    return out;
  };
  const from = spots(a), to = spots(b);
  const clear = from.some(([ax, ay]) => to.some(([bx, by]) => open(ax, ay, bx, by)));
  let cover = false;
  if (clear && !adjacent) {
    const mid = (t) => [Math.floor(t.x + (t.size - 1) / 2), Math.floor(t.y + (t.size - 1) / 2)];
    const [ax, ay] = mid(a), [bx, by] = mid(b);
    const n = Math.max(Math.abs(bx - ax), Math.abs(by - ay));
    for (let i = 1; i <= n && !cover; i++) {
      const x = Math.round(ax + ((bx - ax) * i) / n), y = Math.round(ay + ((by - ay) * i) / n);
      const id = m.cells[y * m.w + x];
      cover = TERRAINS[id] && TERRAINS[id].key === 'forest';
    }
  }
  return { clear, cover: !!cover };
}

/* ---------- square names ---------- */

/* Columns are letters and rows are numbers from 1: (0, 0) is A1. */
const squareName = (x, y) => `${letters(x)}${y + 1}`;
function parseSquare(m, name) {
  const p = /^\s*([A-Za-z]{1,2})\s*(\d{1,3})\s*$/.exec(String(name || ''));
  if (!p) return null;
  let x = 0;
  for (const c of p[1].toUpperCase()) x = x * 26 + c.charCodeAt(0) - 64;
  const at = { x: x - 1, y: Number(p[2]) - 1 };
  return at.x < m.w && at.y >= 0 && at.y < m.h ? at : null;
}

module.exports = { FEET, SIDES, SIDE_NAMES, TOKEN_COLORS, MAX_TOKEN_SIZE, MAX_SPEED, MAX_TOKENS, letters, freeName, tokenTag, makeToken, clampToken, findToken, tokenAt, tokenNear, canPlace, addToken, copyToken, removeToken, cleanToken, squaresApart, feetApart, segmentsTouch, obstacles, reach, pathTo, pathNotes, feetBetween, sightline, squareName, parseSquare };
