/* Smash Run: reading moves from a body, and the run itself.
 *
 * Run: node apps/portfolio/test/smash-run.test.mjs
 */
import * as M from '../../smash-run/js/moves.js';
import * as W from '../../smash-run/js/world.js';

let failures = 0, passes = 0;
const ok = (name, cond, extra) => {
  if (cond) { passes++; console.log(`  ok   ${name}`); }
  else { failures++; console.log(`  FAIL ${name}${extra !== undefined ? ' — ' + JSON.stringify(extra) : ''}`); }
};

/* A standing body, already mirrored, in a 4:3 frame. Shoulders at y 0.35,
 * hips at 0.6 (torso 0.25 high), shoulders 0.12 wide. Options move it. */
function pose({ dx = 0, dy = 0, kneeL = 0, kneeR = 0, wrL = null, wrR = null, hideLegs = false, hideHips = false } = {}) {
  const lm = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, z: 0, visibility: 0.9 }));
  const set = (i, x, y, z = 0, v = 0.95) => { lm[i] = { x: x + dx, y: y + dy, z, visibility: v }; };
  set(M.P.nose, 0.5, 0.22);
  set(M.P.shL, 0.44, 0.35); set(M.P.shR, 0.56, 0.35);
  set(M.P.elL, 0.42, 0.47); set(M.P.elR, 0.58, 0.47);
  set(M.P.wrL, ...(wrL || [0.43, 0.58])); set(M.P.wrR, ...(wrR || [0.57, 0.58]));
  set(M.P.hipL, 0.46, 0.6, 0, hideHips ? 0.1 : 0.95); set(M.P.hipR, 0.54, 0.6, 0, hideHips ? 0.1 : 0.95);
  set(M.P.kneeL, 0.46, 0.75 - kneeL, 0, hideLegs ? 0.1 : 0.95); set(M.P.kneeR, 0.54, 0.75 - kneeR, 0, hideLegs ? 0.1 : 0.95);
  set(M.P.ankL, 0.46, 0.9 - kneeL, 0, hideLegs ? 0.1 : 0.95); set(M.P.ankR, 0.54, 0.9 - kneeR, 0, hideLegs ? 0.1 : 0.95);
  return lm;
}

/* A tracker that has watched you stand still and been calibrated. */
function ready() {
  const tr = M.newTracker();
  let t = 0;
  for (let i = 0; i < 30; i++) { M.update(tr, pose(), t); t += 1 / 30; }
  M.calibrate(tr);
  return { tr, t };
}

console.log('\nbody check');
{
  ok('a whole body is fine to play', M.checkBody(pose()).ok && M.checkBody(pose()).legs);
  ok('no knees still plays, with arm pumping', M.checkBody(pose({ hideLegs: true })).ok && !M.checkBody(pose({ hideLegs: true })).legs);
  ok('no hips asks you to step back', M.checkBody(pose({ hideHips: true })).why === 'back');
  ok('nobody is nobody', M.checkBody(null).why === 'nobody');
  const m = M.mirror([{ x: 0.2, y: 0.3 }]);
  ok('mirroring flips left and right only', Math.abs(m[0].x - 0.8) < 1e-9 && m[0].y === 0.3 && m[0].visibility === 1);
}

console.log('\nmarching');
{
  const { tr } = ready();
  let t = 1, out;
  // Knees up and down at 3 steps a second for 2 seconds.
  for (let i = 0; i < 60; i++) {
    const phase = Math.sin((t * 3 * Math.PI));
    out = M.update(tr, pose({ kneeL: phase > 0 ? 0.06 * phase : 0, kneeR: phase < 0 ? -0.06 * phase : 0 }), t);
    t += 1 / 30;
  }
  ok('marching counts steps', tr.totalSteps >= 4, tr.totalSteps);
  ok('marching makes you go', out.speed > 0.5, out.speed);
  ok('the steps come from the knees', out.stepSource === 'knees');
  for (let i = 0; i < 90; i++) { out = M.update(tr, pose(), t); t += 1 / 30; }
  ok('standing still slows you to a stop', out.speed < 0.05, out.speed);
  const before = tr.totalSteps;
  for (let i = 0; i < 60; i++) { out = M.update(tr, pose({ kneeL: Math.random() * 0.004, kneeR: Math.random() * 0.004 }), t); t += 1 / 30; }
  ok('a wobble is not a step', tr.totalSteps === before);
}
{
  const { tr } = ready();
  let t = 1, out;
  for (let i = 0; i < 60; i++) {
    const s = Math.sin(t * 3 * Math.PI) * 0.06;
    out = M.update(tr, pose({ hideLegs: true, wrL: [0.43, 0.55 + s], wrR: [0.57, 0.55 - s] }), t);
    t += 1 / 30;
  }
  ok('with no legs in the picture, pumping your arms runs', out.speed > 0.4 && out.stepSource === 'arms', { speed: out.speed, src: out.stepSource });
}

console.log('\njump, duck, dodge');
{
  const { tr } = ready();
  let t = 1;
  let out = M.update(tr, pose({ dy: -0.04 }), t);
  ok('rising a sixth of your torso is a jump', out.airborne && !out.ducking);
  out = M.update(tr, pose(), t += 0.05);
  ok('landing ends it', !out.airborne);
  out = M.update(tr, pose({ dy: 0.09 }), t += 0.05);
  ok('dropping your shoulders is a duck', out.ducking && !out.airborne);
  out = M.update(tr, pose({ dy: 0.055 }), t += 0.05);
  ok('a duck holds a little as you come up', out.ducking);
  out = M.update(tr, pose(), t += 0.05);
  ok('standing ends the duck', !out.ducking);
  out = M.update(tr, pose({ dx: 0.08 }), t += 0.05);
  ok('stepping right moves a lane right', out.lane === 1);
  out = M.update(tr, pose({ dx: 0.055 }), t += 0.05);
  ok('a lane holds near its edge', out.lane === 1);
  out = M.update(tr, pose({ dx: 0 }), t += 0.05);
  ok('back to the middle', out.lane === 0);
  out = M.update(tr, pose({ dx: -0.09 }), t += 0.05);
  ok('stepping left moves a lane left', out.lane === -1);
  out = M.update(tr, pose({ dx: 0.09 }), t += 0.05);
  ok('a big step across goes straight to the far lane', out.lane === 1);
}

console.log('\npunches');
{
  const { tr } = ready();
  let t = 1;
  M.update(tr, pose({ wrR: [0.58, 0.36] }), t);
  let out = M.update(tr, pose({ wrR: [0.7, 0.34] }), t += 1 / 30);
  ok('a fast fist out at chest height is a punch', out.punches.length === 1 && out.punches[0].hand === 'R', out.punches);
  out = M.update(tr, pose({ wrR: [0.58, 0.36] }), t += 1 / 30);
  out = M.update(tr, pose({ wrR: [0.7, 0.34] }), t += 1 / 30);
  ok('not twice from the same hand in a blink', out.punches.length === 0);
  M.update(tr, pose({ wrL: [0.44, 0.36, 0] }), t += 0.5);
  out = M.update(tr, pose({ wrL: [0.45, 0.35, -0.08] }), t += 1 / 30);
  ok('a fist straight at the camera is a punch', out.punches.length === 1 && out.punches[0].hand === 'L', out.punches);
  M.update(tr, pose({ wrL: [0.43, 0.62] }), t += 0.5);
  out = M.update(tr, pose({ wrL: [0.33, 0.66] }), t += 1 / 30);
  ok('a swing down by your hips is not a punch', out.punches.length === 0);
  M.update(tr, pose({ wrR: [0.6, 0.36] }), t += 0.5);
  out = M.update(tr, pose({ wrR: [0.605, 0.362] }), t += 1 / 30);
  ok('a slow fist is not a punch', out.punches.length === 0);
}

console.log('\nflex');
{
  const tr = M.newTracker();
  let t = 0, out;
  for (let i = 0; i < 20; i++) { out = M.update(tr, pose({ wrL: [0.4, 0.2], wrR: [0.6, 0.2] }), t); t += 1 / 30; }
  ok('both fists up counts how long you have flexed', out.flex > 0.5, out.flex);
  out = M.update(tr, pose(), t);
  ok('dropping them stops it', out.flex === 0);
  ok('calibrate needs to have seen you first', M.calibrate(M.newTracker()) === false);
}

/* ---------------- the run ---------------- */

/* Play a run with a bot that does the right thing `skill` of the time. */
function bot(seed, { level = 'normal', secs = 120, skill = 1, dt = 1 / 30 } = {}) {
  const run = W.newRun({ seed, level });
  const r = W.rng(seed + 1);
  const events = [];
  const plan = new Map(); // thing id -> will the bot get it right?
  let lane = 0, jumpLeft = 0;
  for (let i = 0; i < secs / dt && !run.done; i++) {
    const n = W.nextNeed(run);
    let airborne = false, ducking = false, punches = 0;
    if (n) {
      if (!plan.has(n.id)) plan.set(n.id, r() < skill);
      const good = plan.get(n.id);
      if (good) {
        if (n.need === 'dodge' && n.lanes.includes(lane)) lane = [-1, 0, 1].find((x) => !n.lanes.includes(x));
        if (n.need === 'smash' && n.ahead < 4 && n.lanes.includes(lane)) punches = 1;
        if (n.need === 'jump' && n.ahead < 2 && jumpLeft <= 0) jumpLeft = 0.4;
        if (n.need === 'duck' && Math.abs(n.ahead) < 1.5) ducking = true;
      } else if (n.lanes) lane = n.lanes[0];
    }
    if (jumpLeft > 0) { airborne = true; jumpLeft -= dt; }
    events.push(...W.step(run, dt, { speed: 0.8, lane, airborne, ducking, punches }));
  }
  return { run, events };
}

console.log('\nrandom numbers');
{
  const a = W.rng(7), b = W.rng(7);
  const sa = Array.from({ length: 30 }, a), sb = Array.from({ length: 30 }, b);
  ok('the same seed gives the same numbers', sa.every((v, i) => v === sb[i]));
  ok('between 0 and 1', sa.every((v) => v >= 0 && v < 1));
}

console.log('\nlessons');
{
  const run = W.newRun({ seed: 5 });
  const seen = new Map();
  const probe = W.newRun({ seed: 5 });
  while (probe.d < 200) { for (const th of probe.things) seen.set(th.id, th.kind); W.step(probe, 0.1, { speed: 1 }); probe.hearts = 99; probe.done = false; }
  const firsts = [...seen.entries()].sort((a, b) => a[0] - b[0]).slice(0, W.LESSONS.length).map((e) => e[1]);
  ok('every run starts with one of each move', firsts.join() === W.LESSONS.map((l) => l.kind).join(), firsts);
  ok('nothing in the first stretch of road', run.things.every((th) => th.at >= W.FIRST_AT));
  const again = W.newRun({ seed: 5 });
  ok('the same seed lays out the same road', JSON.stringify(run.things.map((t) => [t.kind, Math.round(t.at), t.lanes])) === JSON.stringify(again.things.map((t) => [t.kind, Math.round(t.at), t.lanes])));
}

console.log('\nstanding still');
{
  const run = W.newRun({ seed: 3 });
  let ev = [];
  for (let i = 0; i < 600; i++) ev.push(...W.step(run, 1 / 30, { speed: 0 }));
  ok('nothing reaches you while you stand still', run.d === 0 && run.hearts === run.L.hearts && ev.length === 0);
}

console.log('\na perfect run');
{
  const { run, events } = bot(11, { secs: 90 });
  ok('a perfect player never gets hit', run.hits === 0, events.filter((e) => e.type === 'hit').map((e) => e.thing.kind));
  ok('and smashes things', run.smashed >= 3, run.smashed);
  ok('and clears jumps, ducks and dodges', run.cleared >= 5, run.cleared);
  ok('score is metres plus smash points', W.score(run) === Math.floor(run.d) + run.pts);
  ok('the road keeps coming', run.d > 300, run.d);
}

console.log('\nmistakes');
{
  const run = W.newRun({ seed: 2 });
  // Walk straight into the lesson crate without punching.
  let ev = [];
  for (let i = 0; i < 400 && !ev.some((e) => e.type === 'hit'); i++) ev.push(...W.step(run, 1 / 30, { speed: 0.6, lane: 0 }));
  const hit = ev.find((e) => e.type === 'hit');
  ok('running into a crate costs a heart', hit && hit.thing.kind === 'crate' && run.hearts === run.L.hearts - 1, hit);
  // The hurdle is next; walking into it straight after is a graze (still flashing).
  ok('a hit gives a moment of safety', run.invuln > 1);
}
{
  const run = W.newRun({ seed: 2 });
  let ev = [];
  for (let i = 0; i < 400 && !ev.some((e) => e.type === 'smash' || e.type === 'whiff'); i++) {
    const n = W.nextNeed(run);
    ev.push(...W.step(run, 1 / 30, { speed: 0.6, lane: 0, punches: n && n.ahead < 5 ? 1 : 0 }));
  }
  ok('punching a crate in reach smashes it', ev.some((e) => e.type === 'smash' && e.pts === 100));
}
{
  const run = W.newRun({ seed: 2 });
  const ev = W.step(run, 1 / 30, { speed: 0, punches: 1 });
  ok('punching thin air is a whiff', ev.length === 1 && ev[0].type === 'whiff');
}
{
  const run = W.newRun({ seed: 2 });
  let ev = [];
  for (let i = 0; i < 400 && !ev.some((e) => e.type === 'clear' || e.type === 'hit'); i++) ev.push(...W.step(run, 1 / 30, { speed: 0.6, lane: 1 }));
  ok('stepping out of a crate\'s lane gets you past it', ev.some((e) => e.type === 'clear' && e.thing.kind === 'crate'));
}

console.log('\ngame over');
{
  const { run, events } = bot(9, { skill: 0, secs: 300 });
  ok('a player who never reacts runs out of hearts', run.done && run.hearts === 0);
  ok('and gets a game over with the score', events.at(-1).type === 'over' && events.at(-1).score === W.score(run));
  ok('every lost heart was a hit', events.filter((e) => e.type === 'hit').length === run.L.hearts);
  const after = W.step(run, 1, { speed: 1 });
  ok('nothing happens after the end', after.length === 0);
}
{
  const { run } = bot(9, { skill: 0, secs: 300, level: 'easy' });
  ok('easy gives five hearts', run.L.hearts === 5 && run.hits === 5);
}

console.log('\nbusier further on');
{
  const run = W.newRun({ seed: 21 });
  const early = run.things.filter((th) => th.at < 200);
  let x = 0;
  while (run.d < 1400) { W.step(run, 1 / 10, { speed: 1, lane: x++ % 3 - 1, airborne: true }); run.hearts = 99; run.done = false; }
  const late = run.things.filter((th) => th.at > run.d);
  const spacing = (list) => { const at = [...new Set(list.map((t) => t.at))].sort((a, b) => a - b); return (at.at(-1) - at[0]) / (at.length - 1); };
  ok('things come closer together the further you run', spacing(late) < spacing(early), { early: spacing(early), late: spacing(late) });
}

console.log(`\n${passes} passed, ${failures} failed`);
process.exit(failures ? 1 : 0);
