/* Reading the player's body: pose landmarks in, game moves out. Pure.
 *
 * Everything is measured in "torso lengths" (shoulders to hips), so the
 * same thresholds work for a parent or a six-year-old, near the camera or
 * across the room.
 *
 * Moves:
 *   speed    0..1, from how fast you march (knees, then ankles, then arms)
 *   lane     -1, 0 or 1, from where your shoulders are against where you
 *            stood when the run started (step or lean to dodge)
 *   airborne hips and shoulders both well above where you stand (jump)
 *   ducking  shoulders well below where you stand (duck)
 *   punches  a fast fist at chest or face height, outward or toward the
 *            camera. Arm swings down by your hips do not count.
 *   flex     both fists up above your shoulders (the transformation pose)
 *
 * Landmarks are MediaPipe Pose's 33 points, x and y as fractions of the
 * frame, already mirrored so that x grows to the player's right on screen.
 */

export const P = {
  nose: 0, shL: 11, shR: 12, elL: 13, elR: 14, wrL: 15, wrR: 16,
  hipL: 23, hipR: 24, kneeL: 25, kneeR: 26, ankL: 27, ankR: 28,
};

export const TUNING = {
  seen: 0.5,          // landmark visibility that counts as seen
  laneIn: 0.55,       // shoulder widths off centre to move a lane
  laneOut: 0.4,       // ...and back under this to come back
  duckIn: 0.28,       // torso lengths the shoulders drop to duck
  duckOut: 0.18,
  jumpIn: 0.1,        // torso lengths the hips rise to be in the air
  jumpOut: 0.05,
  stepKnee: 0.07,     // torso lengths one knee must pass the other
  stepAnkle: 0.07,
  stepArm: 0.22,      // arm pumping, when the legs are out of the picture
  fullCadence: 3.2,   // steps a second that count as flat out
  cadenceWindow: 1.5, // seconds of steps the speed is read from
  punchSpeed: 4,      // torso lengths a second a fist must move
  punchCooldown: 0.3, // seconds between punches from the same hand
  punchTop: 0.7,      // fist no higher than this above the shoulders...
  punchBottom: 0.45,  // ...and no lower than this below them
  flexAbove: 0.08,    // fists this far above the shoulders to flex
  baseTau: 5,         // seconds for the standing height to follow you
};

/** Copy MediaPipe landmarks, mirrored left to right. */
export function mirror(lm) {
  return lm.map((p) => ({ x: 1 - p.x, y: p.y, z: p.z ?? 0, visibility: p.visibility ?? 1 }));
}

export function newTracker(tuning = {}) {
  return {
    k: { ...TUNING, ...tuning },
    base: null,      // standing pose, set by calibrate()
    ema: null,       // fast running average while not calibrated
    lane: 0, ducking: false, airborne: false,
    stepSide: 0, stepSource: null, steps: [], totalSteps: 0,
    wrist: { L: null, R: null }, lastPunch: { L: -9, R: -9 },
    flexSince: null, lastT: null, speed: 0,
  };
}

const vis = (k, p) => p && (p.visibility ?? 1) >= k.seen;
const mid = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, z: ((a.z ?? 0) + (b.z ?? 0)) / 2 });
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

/* Points in a frame where one unit across equals one unit down. */
function body(lm, aspect) {
  const q = (i) => {
    const p = lm[i];
    return p ? { x: p.x * aspect, y: p.y, z: (p.z ?? 0) * aspect, visibility: p.visibility ?? 1 } : null;
  };
  const out = {};
  for (const [name, i] of Object.entries(P)) out[name] = q(i);
  return out;
}

/** Is enough of the body in the picture to play? */
export function checkBody(lm, k = TUNING) {
  if (!lm || lm.length < 29) return { ok: false, legs: false, why: 'nobody' };
  const inFrame = (p) => p.y > 0.01 && p.y < 0.99 && p.x > 0.01 && p.x < 0.99;
  const core = [P.nose, P.shL, P.shR, P.hipL, P.hipR].map((i) => lm[i]);
  if (!core.every((p) => vis(k, p))) {
    const hipsMissing = !vis(k, lm[P.hipL]) || !vis(k, lm[P.hipR]);
    return { ok: false, legs: false, why: hipsMissing ? 'back' : 'nobody' };
  }
  if (!core.every(inFrame)) return { ok: false, legs: false, why: 'centre' };
  const knees = [lm[P.kneeL], lm[P.kneeR]];
  const legs = knees.every((p) => vis(k, p) && p.y < 0.99);
  return { ok: true, legs, why: legs ? '' : 'knees' };
}

/* The numbers the moves are read from, for one frame. */
function measure(b) {
  const sh = mid(b.shL, b.shR), hip = mid(b.hipL, b.hipR);
  return { shY: sh.y, hipY: hip.y, x: sh.x, torso: Math.max(1e-3, dist(sh, hip)), shW: Math.max(1e-3, dist(b.shL, b.shR)), sh };
}

/** Remember how the player stands. Call while they stand still. */
export function calibrate(tr) {
  if (!tr.ema) return false;
  tr.base = { ...tr.ema };
  tr.lane = 0; tr.ducking = false; tr.airborne = false;
  return true;
}

/**
 * One frame. lm: mirrored landmarks (or null when nobody is seen), t in
 * seconds, aspect = frame width / height. Returns this frame's moves.
 */
export function update(tr, lm, t, aspect = 4 / 3) {
  const k = tr.k;
  const dt = tr.lastT == null ? 1 / 30 : Math.min(0.25, Math.max(1e-3, t - tr.lastT));
  tr.lastT = t;
  const out = { present: false, legs: false, speed: 0, lane: tr.lane, airborne: false, ducking: false, punches: [], flex: 0, stepped: false };

  // Steps older than the window stop counting toward speed.
  tr.steps = tr.steps.filter((s) => t - s <= k.cadenceWindow);
  const rate = tr.steps.length / k.cadenceWindow;
  const target = Math.min(1, rate / k.fullCadence);
  tr.speed += (target - tr.speed) * Math.min(1, dt / 0.25);
  out.speed = tr.speed;

  const check = checkBody(lm, k);
  if (!check.ok) { tr.flexSince = null; tr.wrist = { L: null, R: null }; return out; }
  out.present = true; out.legs = check.legs;
  const b = body(lm, aspect);
  const m = measure(b);

  // Fast average while waiting to start, so calibrate() has a steady pose.
  if (!tr.ema) tr.ema = { shY: m.shY, hipY: m.hipY, x: m.x, torso: m.torso, shW: m.shW };
  else {
    const a = Math.min(1, dt / 0.3);
    for (const key of ['shY', 'hipY', 'x', 'torso', 'shW']) tr.ema[key] += (m[key] - tr.ema[key]) * a;
  }

  // Flex: both fists above the shoulders.
  const up = (w) => vis(k, w) && w.y < m.shY - k.flexAbove * m.torso;
  if (up(b.wrL) && up(b.wrR)) { if (tr.flexSince == null) tr.flexSince = t; out.flex = t - tr.flexSince; }
  else tr.flexSince = null;

  // Steps, from whichever pair of limbs is in the picture.
  let source = null, diff = 0, need = 0;
  if (vis(k, b.kneeL) && vis(k, b.kneeR) && lm[P.kneeL].y < 0.99 && lm[P.kneeR].y < 0.99) { source = 'knees'; diff = b.kneeL.y - b.kneeR.y; need = k.stepKnee; }
  else if (vis(k, b.ankL) && vis(k, b.ankR) && lm[P.ankL].y < 0.99 && lm[P.ankR].y < 0.99) { source = 'ankles'; diff = b.ankL.y - b.ankR.y; need = k.stepAnkle; }
  else if (vis(k, b.wrL) && vis(k, b.wrR)) { source = 'arms'; diff = b.wrL.y - b.wrR.y; need = k.stepArm; }
  if (source !== tr.stepSource) { tr.stepSource = source; tr.stepSide = 0; }
  if (source) {
    const n = diff / m.torso;
    const side = n > need ? 1 : n < -need ? -1 : 0;
    if (side !== 0 && side !== tr.stepSide) {
      if (tr.stepSide !== 0) { tr.steps.push(t); tr.totalSteps++; out.stepped = true; }
      tr.stepSide = side;
    }
  }
  out.stepSource = source;

  const base = tr.base;
  if (!base) return out;

  // How much nearer or further the player is than at the start.
  const scale = m.torso / base.torso;
  const torso = base.torso * scale;

  // Duck and jump, with a little hysteresis so they do not flicker.
  const drop = (m.shY - base.shY) / torso;
  const rise = (base.hipY - m.hipY) / torso;
  const shRise = (base.shY - m.shY) / torso;
  tr.ducking = tr.ducking ? drop > k.duckOut : drop > k.duckIn;
  tr.airborne = tr.airborne ? rise > k.jumpOut : rise > k.jumpIn && shRise > k.jumpIn * 0.8;
  if (tr.ducking) tr.airborne = false;
  out.ducking = tr.ducking; out.airborne = tr.airborne;

  // Standing height follows slow drift (stepping nearer, a tired squat).
  if (!tr.ducking && !tr.airborne) {
    const a = Math.min(1, dt / k.baseTau);
    base.shY += (m.shY - base.shY) * a;
    base.hipY += (m.hipY - base.hipY) * a;
    base.torso += (m.torso - base.torso) * a;
  }

  // Lane, against where they stood at the start.
  const off = (m.x - base.x) / (base.shW * scale);
  if (tr.lane === 0) { if (off > k.laneIn) tr.lane = 1; else if (off < -k.laneIn) tr.lane = -1; }
  else if (tr.lane === 1) { if (off < k.laneOut) tr.lane = off < -k.laneIn ? -1 : 0; }
  else if (off > -k.laneOut) tr.lane = off > k.laneIn ? 1 : 0;
  out.lane = tr.lane;

  // Punches.
  for (const [hand, w, sh] of [['L', b.wrL, b.shL], ['R', b.wrR, b.shR]]) {
    const prev = tr.wrist[hand];
    if (!vis(k, w)) { tr.wrist[hand] = null; continue; }
    const cur = { x: w.x, y: w.y, z: w.z };
    tr.wrist[hand] = cur;
    if (!prev) continue;
    const vx = (cur.x - prev.x) / dt, vy = (cur.y - prev.y) / dt, vz = (cur.z - prev.z) / dt;
    const planar = Math.hypot(vx, vy) / torso;
    const outward = (cur.x - sh.x) * vx + (cur.y - sh.y) * vy > 0;
    const forward = -vz / torso;
    const high = cur.y > m.shY - k.punchTop * torso && cur.y < m.shY + k.punchBottom * torso;
    const fast = (planar > k.punchSpeed && outward) || forward > k.punchSpeed;
    if (high && fast && t - tr.lastPunch[hand] >= k.punchCooldown && !tr.airborne) {
      tr.lastPunch[hand] = t;
      out.punches.push({ hand, x: cur.x / aspect, y: cur.y, power: Math.max(planar, forward) / k.punchSpeed });
    }
  }
  return out;
}
