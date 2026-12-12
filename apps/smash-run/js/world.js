/* The run: a three-lane road, things on it, and what happens when you reach
 * them. Pure, seeded, and stepped with the moves from moves.js, so a test
 * can play a whole run without a camera.
 *
 * Distances are in metres along the road. `ahead` is how far a thing is in
 * front of the player; it reaches the player at 0.
 *
 * What each thing asks of you:
 *   crate, car, robot  punch it while it is in reach for points, or step
 *                      out of its lane. Run into it and you lose a heart.
 *   hurdle             a low barrier across the whole road: jump.
 *   beam               a girder across the road at head height: duck.
 *   boulder            fills one lane (later two): be in another lane.
 *
 * Things only come at you while you march, so standing still is always
 * safe. That is on purpose: little kids can stop, look and then act.
 */

export const KINDS = {
  crate:   { need: 'smash', pts: 100 },
  car:     { need: 'smash', pts: 150 },
  robot:   { need: 'smash', pts: 250 },
  hurdle:  { need: 'jump' },
  beam:    { need: 'duck' },
  boulder: { need: 'dodge' },
};

export const LEVELS = {
  easy:   { hearts: 5, maxSpeed: 6, reach: 7, gapStart: 26, gapEnd: 16, window: 1.2, rampAt: 1200 },
  normal: { hearts: 3, maxSpeed: 8, reach: 6, gapStart: 22, gapEnd: 11, window: 0.9, rampAt: 900 },
};

/* The first things on every run teach one move each, in this order. */
export const LESSONS = [
  { kind: 'crate', lanes: [0] },
  { kind: 'hurdle' },
  { kind: 'boulder', lanes: [0] },
  { kind: 'beam' },
  { kind: 'car', lanes: [-1] },
  { kind: 'robot', lanes: [1] },
];

export const PROMPT = { smash: 'SMASH!', jump: 'JUMP!', duck: 'DUCK!', dodge: 'DODGE!' };
export const FIRST_AT = 30;
export const SEEN = 90;           // how far ahead things exist
const INVULN = 1.5;

/** A small seeded random number generator (mulberry32). */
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

export const newSeed = () => 1 + Math.floor(Math.random() * 2 ** 31);

export function newRun({ seed = newSeed(), level = 'normal' } = {}) {
  const L = LEVELS[level] || LEVELS.normal;
  const run = {
    seed, level, L, rand: rng(seed),
    t: 0, d: 0, v: 0, hearts: L.hearts, invuln: 0,
    pts: 0, smashed: 0, cleared: 0, hits: 0,
    things: [], nextAt: FIRST_AT, lesson: 0, id: 0, done: false,
  };
  fill(run);
  return run;
}

export const score = (run) => Math.floor(run.d) + run.pts;

/* The gap to the next thing shrinks the further you get. */
function gap(run, at) {
  const { gapStart, gapEnd, rampAt } = run.L;
  const f = Math.min(1, at / rampAt);
  return gapStart + (gapEnd - gapStart) * f;
}

function place(run, at, kind, lanes) {
  const thing = { id: ++run.id, kind, need: KINDS[kind].need, at, lanes: lanes || null, done: false, smashed: false, ok: false, spin: run.rand() * 6.28 };
  run.things.push(thing);
  return thing;
}

function pickLane(run) { return Math.floor(run.rand() * 3) - 1; }

/* Make one row of things at `at`. */
function row(run, at) {
  if (run.lesson < LESSONS.length) {
    const l = LESSONS[run.lesson++];
    place(run, at, l.kind, l.lanes || null);
    return;
  }
  const r = run.rand();
  const far = at > run.L.rampAt * 0.5;
  if (r < 0.34) {
    const kind = run.rand() < 0.55 ? 'crate' : run.rand() < 0.7 ? 'car' : 'robot';
    const lane = pickLane(run);
    place(run, at, kind, [lane]);
    // Further on, a boulder sometimes shares the row, so you smash or dodge.
    if (far && run.rand() < 0.45) {
      const other = [-1, 0, 1].filter((x) => x !== lane);
      place(run, at, 'boulder', [other[Math.floor(run.rand() * 2)]]);
    }
  } else if (r < 0.54) place(run, at, 'hurdle');
  else if (r < 0.72) place(run, at, 'beam');
  else {
    const lane = pickLane(run);
    const lanes = far && run.level !== 'easy' && run.rand() < 0.4
      ? [-1, 0, 1].filter((x) => x !== lane)   // two lanes blocked, one open
      : [lane];
    place(run, at, 'boulder', lanes);
  }
}

function fill(run) {
  while (run.nextAt < run.d + SEEN) {
    row(run, run.nextAt);
    run.nextAt += gap(run, run.nextAt) * (0.85 + run.rand() * 0.3);
  }
}

/** The things in front of the player, nearest first, with `ahead` set. */
export function visible(run) {
  return run.things
    .map((th) => ({ ...th, ahead: th.at - run.d }))
    .filter((th) => th.ahead > -6 && th.ahead < SEEN)
    .sort((a, b) => a.ahead - b.ahead);
}

/** The next thing that still needs something from the player. */
export function nextNeed(run) {
  let best = null;
  for (const th of run.things) {
    if (th.done || th.smashed) continue;
    const ahead = th.at - run.d;
    if (ahead < -2) continue;
    if (!best || ahead < best.ahead) best = { ...th, ahead };
  }
  return best;
}

const inLane = (th, lane) => !th.lanes || th.lanes.includes(lane);

function hurt(run, th, events) {
  th.done = true;
  if (run.invuln > 0) { events.push({ type: 'graze', thing: th }); return; }
  run.hearts--; run.hits++;
  run.invuln = INVULN;
  run.v *= 0.3;
  events.push({ type: 'hit', thing: th, hearts: run.hearts });
  if (run.hearts <= 0) { run.done = true; events.push({ type: 'over', score: score(run) }); }
}

/**
 * Advance the run by dt seconds. input: { speed 0..1, lane, airborne,
 * ducking, punches: number of punches this frame }. Returns events.
 */
export function step(run, dt, input = {}) {
  const events = [];
  if (run.done) return events;
  const { speed = 0, lane = 0, airborne = false, ducking = false, punches = 0 } = input;
  run.t += dt;
  run.invuln = Math.max(0, run.invuln - dt);

  // Speed eases toward how fast you march.
  const want = Math.max(0, Math.min(1, speed)) * run.L.maxSpeed;
  run.v += (want - run.v) * Math.min(1, dt / 0.4);
  if (run.v < 0.05 && want === 0) run.v = 0;
  const before = run.d;
  run.d += run.v * dt;

  // Punches hit the nearest smashable thing in your lane within reach.
  for (let i = 0; i < punches; i++) {
    let target = null;
    for (const th of run.things) {
      if (th.need !== 'smash' || th.smashed || th.done) continue;
      const ahead = th.at - run.d;
      if (ahead < -0.5 || ahead > run.L.reach || !inLane(th, lane)) continue;
      if (!target || th.at < target.at) target = th;
    }
    if (target) {
      target.smashed = true; target.done = true;
      const pts = KINDS[target.kind].pts;
      run.pts += pts; run.smashed++;
      events.push({ type: 'smash', thing: target, pts });
    } else events.push({ type: 'whiff' });
  }

  // Reaching things.
  const w = Math.max(run.L.window, run.v * 0.3);
  for (const th of run.things) {
    if (th.done) continue;
    const ahead = th.at - run.d;
    const was = th.at - before;
    if (th.need === 'jump' || th.need === 'duck') {
      if (Math.abs(ahead) <= w && (th.need === 'jump' ? airborne : ducking)) th.ok = true;
      if (ahead < -w) {
        if (th.ok) { th.done = true; run.cleared++; events.push({ type: 'clear', thing: th }); }
        else hurt(run, th, events);
      }
    } else if (was > 0 && ahead <= 0) {
      // Smash things and boulders hurt only if you are in their lane as you reach them.
      if (inLane(th, lane)) hurt(run, th, events);
      else { th.done = true; run.cleared++; events.push({ type: 'clear', thing: th }); }
    }
    if (run.done) break;
  }

  run.things = run.things.filter((th) => th.at - run.d > -8);
  fill(run);
  return events;
}
