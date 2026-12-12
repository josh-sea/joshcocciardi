/* Face Bubbles: the game itself. Pure: no DOM, no camera, no network.
 *
 * Bubbles appear on the screen and you pop them by moving your face into
 * them. One white bubble is always out; pop it and the next one appears
 * somewhere else, far enough away that you have to really move. Gold
 * bubbles flash up for a moment and are worth three. Spiky bombs cost two.
 *
 * Positions are fractions of the frame (x and y from 0 to 1). Sizes are
 * fractions of the frame's short side, so a bubble is round on any screen
 * and the game plays the same in portrait and landscape.
 *
 * Every player in a room gets the same seed, so everyone sees the same
 * bubbles in the same places: the round is a fair race. Each kind of
 * bubble draws from its own random stream, so popping faster or slower
 * never changes where the next one of another kind appears.
 */

export const ROUND_LENGTHS = [30, 60];
export const DEFAULT_SECS = 30;

export const POINTS = { bubble: 1, gold: 3, bomb: -2 };

export const TUNING = {
  bubbleR: 0.11,      // first white bubble
  bubbleMinR: 0.075,  // they shrink as you score, down to this
  shrinkPerPop: 0.0018,
  minJump: 0.38,      // the next white bubble is at least this far away
  goldR: 0.075,
  goldLife: 2.8,
  goldFirst: [5, 9],  // first gold between 5 and 9 seconds in
  goldGap: [6, 11],
  bombR: 0.085,
  bombLife: 4.5,
  bombFirst: [4, 7],
  bombGap: [5, 9],
  bombArm: 0.6,       // a bomb cannot hurt you until it has grown in
  hitReach: 0.35,     // how much of your face ring counts as touching
  edge: 0.03,         // gap kept between a bubble and the frame's edge
  hudBand: 0.1,       // keep bubbles out from under the score and timer
};

/* mulberry32: small, fast and the same on every device. */
export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const newSeed = (rand = Math.random) => Math.floor(rand() * 0x7fffffff) + 1;

const between = (rand, [lo, hi]) => lo + rand() * (hi - lo);

/* The frame in short-side units: a 16:9 landscape frame is 1.78 wide and 1
 * tall, a portrait phone is 1 wide and 1.78 tall. */
export function frameUnits(w, h) {
  const s = Math.min(w, h) || 1;
  return { fw: w / s, fh: h / s };
}

/* Distance between two points given as frame fractions, in short-side units. */
export function dist(a, b, fw, fh) {
  return Math.hypot((a.x - b.x) * fw, (a.y - b.y) * fh);
}

/* A random spot where a bubble of radius r fits inside the frame and clear
 * of the score bar along the top. */
export function spot(rand, r, fw, fh) {
  const padX = (r + TUNING.edge) / fw;
  const padTop = (r + TUNING.edge) / fh + TUNING.hudBand;
  const padBottom = (r + TUNING.edge) / fh;
  const x = padX + rand() * Math.max(0, 1 - 2 * padX);
  const y = padTop + rand() * Math.max(0, 1 - padTop - padBottom);
  return { x, y };
}

export function bubbleRadius(pops) {
  return Math.max(TUNING.bubbleMinR, TUNING.bubbleR - pops * TUNING.shrinkPerPop);
}

/**
 * A new round.
 * @param {object} o
 * @param {number} o.seed   everyone in a room uses the same one
 * @param {number} o.secs   round length
 * @param {boolean} o.bombs whether spiky bombs appear
 * @param {number} o.w, o.h the frame size in pixels (only the shape matters)
 */
export function newGame({ seed = 1, secs = DEFAULT_SECS, bombs = true, w = 16, h = 9 } = {}) {
  const { fw, fh } = frameUnits(w, h);
  const streams = {
    bubble: rng(seed),
    gold: rng(seed ^ 0x9e3779b9),
    bomb: rng(seed ^ 0x85ebca6b),
  };
  const g = {
    seed, secs, bombs, fw, fh, streams,
    t: 0,
    score: 0,
    pops: 0,
    golds: 0,
    bombsHit: 0,
    bubbles: [],
    nextId: 1,
    lastMain: null,
    nextGold: between(streams.gold, TUNING.goldFirst),
    nextBomb: bombs ? between(streams.bomb, TUNING.bombFirst) : Infinity,
    done: false,
  };
  spawnMain(g);
  return g;
}

/* The frame changed shape (the phone turned). Bubbles stay where they are
 * as fractions of the frame; only the distance maths changes. */
export function resize(g, w, h) {
  const { fw, fh } = frameUnits(w, h);
  g.fw = fw;
  g.fh = fh;
}

function spawnMain(g) {
  const rand = g.streams.bubble;
  const r = bubbleRadius(g.pops);
  let p = spot(rand, r, g.fw, g.fh);
  // Re-roll a few times so the next one is a real move away. Only this
  // stream's own history decides how many rolls, so every player in a room
  // still gets the same sequence.
  for (let i = 0; i < 8 && g.lastMain && dist(p, g.lastMain, g.fw, g.fh) < TUNING.minJump; i++) {
    p = spot(rand, r, g.fw, g.fh);
  }
  g.lastMain = p;
  g.bubbles.push({ id: g.nextId++, kind: 'bubble', x: p.x, y: p.y, r, born: g.t, life: Infinity });
}

function spawnTimed(g, kind) {
  const rand = g.streams[kind];
  const r = kind === 'gold' ? TUNING.goldR : TUNING.bombR;
  const life = kind === 'gold' ? TUNING.goldLife : TUNING.bombLife;
  const p = spot(rand, r, g.fw, g.fh);
  g.bubbles.push({ id: g.nextId++, kind, x: p.x, y: p.y, r, born: g.t, life });
  if (kind === 'gold') g.nextGold = g.t + between(rand, TUNING.goldGap);
  else g.nextBomb = g.t + between(rand, TUNING.bombGap);
}

/* Does this face ring touch this bubble? The centre of your face has to get
 * close: inside the bubble plus a third of your face's radius. A hitter
 * with its own reach (an open mouth, a horn tip) uses that instead. */
export function touches(face, b, fw, fh) {
  const reach = face.reach != null ? face.reach : face.r * TUNING.hitReach;
  return dist(face, b, fw, fh) < b.r + reach;
}

const armed = (g, b) => b.kind !== 'bomb' || g.t - b.born >= TUNING.bombArm;

/**
 * Advance the round by dt seconds with the faces seen this frame.
 * Faces are { x, y, r } with x and y as frame fractions (already mirrored
 * the way the player sees them) and r in short-side units.
 * Returns what happened, for the sounds and the sparkles:
 *   { type: 'pop', kind, x, y, r, points }
 *   { type: 'spawn', kind, x, y }
 *   { type: 'expire', kind, x, y }
 *   { type: 'end' }
 */
export function step(g, dt, faces = []) {
  const events = [];
  if (g.done) return events;
  g.t = Math.min(g.secs, g.t + Math.max(0, dt));

  if (g.t >= g.nextGold) { spawnTimed(g, 'gold'); const b = g.bubbles[g.bubbles.length - 1]; events.push({ type: 'spawn', kind: 'gold', x: b.x, y: b.y }); }
  if (g.t >= g.nextBomb) { spawnTimed(g, 'bomb'); const b = g.bubbles[g.bubbles.length - 1]; events.push({ type: 'spawn', kind: 'bomb', x: b.x, y: b.y }); }

  const keep = [];
  let mainPopped = false;
  for (const b of g.bubbles) {
    if (g.t - b.born >= b.life) {
      events.push({ type: 'expire', kind: b.kind, x: b.x, y: b.y });
      continue;
    }
    const hit = armed(g, b) && faces.some((f) => touches(f, b, g.fw, g.fh));
    if (!hit) { keep.push(b); continue; }
    const points = POINTS[b.kind];
    g.score = Math.max(0, g.score + points);
    if (b.kind === 'bubble') { g.pops++; mainPopped = true; }
    if (b.kind === 'gold') g.golds++;
    if (b.kind === 'bomb') g.bombsHit++;
    events.push({ type: 'pop', kind: b.kind, x: b.x, y: b.y, r: b.r, points });
  }
  g.bubbles = keep;
  if (mainPopped) {
    spawnMain(g);
    const b = g.bubbles[g.bubbles.length - 1];
    events.push({ type: 'spawn', kind: 'bubble', x: b.x, y: b.y });
  }

  if (g.t >= g.secs) {
    g.done = true;
    g.bubbles = [];
    events.push({ type: 'end' });
  }
  return events;
}

export const timeLeft = (g) => Math.max(0, g.secs - g.t);

/* ---------------- faces ---------------- */

/**
 * Smooth the face rings from frame to frame so they glide instead of
 * jittering. Each new face is matched to the nearest ring from the last
 * frame; a face with no match starts fresh. A ring that loses its face is
 * kept for a few frames so a blink of the detector does not flicker it.
 */
export function smoothFaces(prev, next, { alpha = 0.55, hold = 4, fw = 1, fh = 1 } = {}) {
  const used = new Set();
  const out = [];
  for (const f of next) {
    let best = -1, bestD = Infinity;
    prev.forEach((p, i) => {
      if (used.has(i)) return;
      const d = dist(p, f, fw, fh);
      if (d < bestD) { bestD = d; best = i; }
    });
    if (best >= 0 && bestD < Math.max(0.25, prev[best].r * 1.5)) {
      used.add(best);
      out.push({ ...glide(prev[best], f, alpha), id: prev[best].id, missing: 0 });
    } else {
      out.push({ ...f, id: nextFaceId(), missing: 0 });
    }
  }
  prev.forEach((p, i) => {
    if (used.has(i)) return;
    if ((p.missing || 0) + 1 <= hold) out.push({ ...p, missing: (p.missing || 0) + 1 });
  });
  return out;
}

/* Ease every number and every { x, y } point of a face toward the new
 * reading. Costume faces carry many points (nose, mouth, ears); they all
 * glide together so a hat never lags behind the ears. */
function glide(p, f, a) {
  const out = {};
  for (const [k, v] of Object.entries(f)) {
    const o = p[k];
    if (typeof v === 'number' && typeof o === 'number') out[k] = o + (v - o) * a;
    else if (v && typeof v === 'object' && o && typeof o === 'object' && 'x' in v && 'x' in o) out[k] = { x: o.x + (v.x - o.x) * a, y: o.y + (v.y - o.y) * a };
    else out[k] = v;
  }
  return out;
}

let faceIds = 0;
const nextFaceId = () => ++faceIds;

/* Only faces actually seen this frame can pop anything. */
export const liveFaces = (faces) => faces.filter((f) => !f.missing);

/* ---------------- results ---------------- */

/**
 * Rank a round's scores. Ties share a place: 5, 5, 3 is 1st, 1st, 3rd.
 * @param {Array<{uid:string,name:string,score:number}>} rows
 */
export function rank(rows) {
  const sorted = rows.slice().sort((a, b) => b.score - a.score || String(a.name).localeCompare(String(b.name)));
  let place = 0, last = null;
  return sorted.map((r, i) => {
    if (r.score !== last) { place = i + 1; last = r.score; }
    return { ...r, place };
  });
}

export const ordinal = (n) => {
  const s = ['th', 'st', 'nd', 'rd'], v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
};

/* Running totals across every round in a room. */
export function totals(results) {
  const out = {};
  for (const round of Object.values(results || {})) {
    for (const [uid, r] of Object.entries(round || {})) {
      if (!out[uid]) out[uid] = { uid, name: r.name, score: 0, rounds: 0, wins: 0 };
      out[uid].score += r.score || 0;
      out[uid].rounds++;
      out[uid].name = r.name || out[uid].name;
    }
    const ranked = rank(Object.entries(round || {}).map(([uid, r]) => ({ uid, name: r.name, score: r.score || 0 })));
    if (ranked.length > 1) for (const r of ranked) if (r.place === 1 && r.score > 0) out[r.uid].wins++;
  }
  return Object.values(out);
}
