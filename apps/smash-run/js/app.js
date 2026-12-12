/* Screens and the play loop.
 *
 * Phases on the play screen:
 *   loading    camera and body tracker starting
 *   setup      waiting until we can see you, head to knees
 *   flex       "raise both fists" to transform
 *   transform  the green-up, with a roar and a shake
 *   run        the road
 *   over       the end card
 */

import * as M from './moves.js';
import * as R from './world.js';
import * as D from './draw.js';
import * as sfx from './sfx.js';

const $ = (id) => document.getElementById(id);
const el = {
  home: $('home'), play: $('play'), error: $('error'), errorText: $('errorText'),
  stage: $('stage'), cam: $('cam'), over: $('over'),
  best: $('best'), oScore: $('oScore'), oDist: $('oDist'), oSmash: $('oSmash'), oBest: $('oBest'), overTitle: $('overTitle'),
  mute: $('muteBtn'),
};
const ctx = el.stage.getContext('2d');
const params = new URLSearchParams(location.search);
const DEBUG = params.has('debug');

/* ---------------- settings ---------------- */

const SETTINGS_KEY = 'smashrun.settings';
const settings = Object.assign({ level: 'easy', sound: 'on' }, JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}'));
const saveSettings = () => localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
const bestKey = () => `smashrun.best.${settings.level}`;
const getBest = () => Number(localStorage.getItem(bestKey()) || 0);

function paintSettings() {
  for (const seg of document.querySelectorAll('.seg')) {
    for (const b of seg.querySelectorAll('button')) b.classList.toggle('on', settings[seg.dataset.key] === b.dataset.v);
  }
  const best = getBest();
  el.best.textContent = best ? `Best on ${settings.level}: ${best}` : '';
  sfx.setMuted(settings.sound === 'off');
  el.mute.textContent = settings.sound === 'off' ? '🔇' : '🔊';
}
for (const seg of document.querySelectorAll('.seg')) {
  seg.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    settings[seg.dataset.key] = b.dataset.v;
    saveSettings(); paintSettings();
  });
}

/* ---------------- state ---------------- */

const S = {
  phase: 'home', keys: false, stream: null, detector: null, wake: null,
  tracker: null, moves: null, lm: null, mask: null, lastVT: -1,
  hero: D.newHero(), heroAmt: 0,
  run: null, camX: 0, shake: 0, flash: 0, chunks: [], pops: [],
  flashes: { L: 0, R: 0 }, pendingPunch: 0,
  okSince: null, phaseAt: 0, msg: '',
  key: { lane: 0, jumpUntil: 0, duckUntil: 0, duckHeld: false },
  taught: new Set(), last: 0, raf: 0,
};

function show(screen) {
  for (const s of [el.home, el.play, el.error]) s.hidden = s !== screen;
}

function fail(msg) {
  stop();
  el.errorText.textContent = msg;
  show(el.error);
}

/* ---------------- camera and tracker ---------------- */

async function startCamera() {
  S.stream = await navigator.mediaDevices.getUserMedia({
    video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 30 } },
    audio: false,
  });
  el.cam.srcObject = S.stream;
  await el.cam.play().catch(() => {});
  await new Promise((res) => { if (el.cam.videoWidth) res(); else el.cam.addEventListener('loadedmetadata', res, { once: true }); });
}

function stopCamera() {
  if (S.stream) S.stream.getTracks().forEach((t) => t.stop());
  S.stream = null;
  el.cam.srcObject = null;
}

/* ---------------- flow ---------------- */

function setPhase(p) { S.phase = p; S.phaseAt = performance.now(); }

async function start(keys) {
  sfx.unlock();
  S.keys = keys;
  show(el.play);
  el.over.hidden = true;
  sizeCanvas();
  S.tracker = M.newTracker();
  S.moves = null; S.lm = null; S.mask = null; S.okSince = null;
  S.heroAmt = 0; S.hero.ready = false;
  S.run = null; S.chunks = []; S.pops = []; S.camX = 0; S.taught = new Set();
  S.key = { lane: 0, jumpUntil: 0, duckUntil: 0, duckHeld: false };
  try { if ('wakeLock' in navigator && !S.wake) S.wake = await navigator.wakeLock.request('screen'); } catch {}
  if (!S.raf) { S.last = performance.now(); S.raf = requestAnimationFrame(loop); }
  if (keys) { transform(); return; }
  setPhase('loading');
  S.msg = 'Waking up the camera…';
  try { await startCamera(); }
  catch (err) {
    fail(err && err.name === 'NotAllowedError'
      ? 'The camera is blocked. Allow the camera for this site in your browser settings, then try again. Or play with the keyboard.'
      : 'Could not start the camera. Is another app using it?');
    return;
  }
  S.msg = 'Loading the body tracker…';
  try { S.detector = await M_load(); }
  catch (err) { console.error(err); fail('The body tracker would not load. Check the connection and try again, or play with the keyboard.'); return; }
  if (S.phase === 'loading') setPhase('setup');
}

/* Loaded on demand so the keyboard game works with no network for the model. */
async function M_load() {
  const vision = await import('./vision.js');
  return vision.loadDetector({ masks: !params.has('nomask') });
}

function transform() {
  setPhase('transform');
  sfx.roar();
  S.shake = 22;
}

function beginRun() {
  if (S.tracker && !S.keys) M.calibrate(S.tracker);
  S.run = R.newRun({ level: settings.level });
  S.heroAmt = 1;
  setPhase('run');
}

function endRun() {
  setPhase('over');
  sfx.over();
  const score = R.score(S.run);
  const best = getBest();
  const isBest = score > best;
  if (isBest) localStorage.setItem(bestKey(), String(score));
  el.overTitle.textContent = isBest ? 'New best!' : 'Smashed it!';
  el.oScore.textContent = score;
  el.oDist.textContent = `${Math.floor(S.run.d)} m`;
  el.oSmash.textContent = S.run.smashed;
  el.oBest.textContent = isBest ? '' : `Best on ${settings.level}: ${best}`;
  setTimeout(() => { if (S.phase === 'over') el.over.hidden = false; }, 900);
}

function stop() {
  stopCamera();
  if (S.wake) { S.wake.release().catch(() => {}); S.wake = null; }
  if (S.raf) cancelAnimationFrame(S.raf);
  S.raf = 0;
  setPhase('home');
}

function goHome() { stop(); show(el.home); paintSettings(); }

$('playBtn').addEventListener('click', () => start(false));
$('keysBtn').addEventListener('click', () => start(true));
$('quitBtn').addEventListener('click', goHome);
$('homeBtn').addEventListener('click', goHome);
$('errorBack').addEventListener('click', goHome);
$('againBtn').addEventListener('click', () => {
  el.over.hidden = true;
  sfx.unlock();
  if (S.keys) { beginRun(); return; }
  S.okSince = null;
  setPhase('flex');
});
el.mute.addEventListener('click', () => { settings.sound = settings.sound === 'off' ? 'on' : 'off'; saveSettings(); paintSettings(); sfx.unlock(); });

/* ---------------- keyboard ---------------- */

addEventListener('keydown', (e) => {
  if (S.phase === 'home' || e.repeat) return;
  const k = e.key.toLowerCase();
  const now = performance.now();
  if (k === 'arrowleft' || k === 'a') S.key.lane = Math.max(-1, S.key.lane - 1);
  else if (k === 'arrowright' || k === 'd') S.key.lane = Math.min(1, S.key.lane + 1);
  else if (k === 'arrowup' || k === 'w' || k === ' ') { if (now > S.key.jumpUntil) { S.key.jumpUntil = now + 480; sfx.whoosh(); } }
  else if (k === 'arrowdown' || k === 's') { S.key.duckHeld = true; S.key.duckUntil = now + 500; }
  else if (k === 't' && (S.phase === 'setup' || S.phase === 'flex')) transform();
  else if (k === 'f' || k === 'enter' || k === 'j') { S.pendingPunch++; S.flashes[Math.random() < 0.5 ? 'L' : 'R'] = now; }
  else return;
  e.preventDefault();
});
addEventListener('keyup', (e) => {
  const k = e.key.toLowerCase();
  if (k === 'arrowdown' || k === 's') S.key.duckHeld = false;
});

/* ---------------- canvas ---------------- */

let W_ = 0, H_ = 0, dpr = 1;
function sizeCanvas() {
  dpr = Math.min(2, devicePixelRatio || 1);
  W_ = el.stage.clientWidth || innerWidth;
  H_ = el.stage.clientHeight || innerHeight;
  el.stage.width = Math.round(W_ * dpr);
  el.stage.height = Math.round(H_ * dpr);
}
addEventListener('resize', () => { if (S.phase !== 'home') sizeCanvas(); });

/* ---------------- the loop ---------------- */

const HINTS = {
  smash: 'Punch it when it gets close',
  jump: 'Jump over the barrier',
  duck: 'Crouch down under the girder',
  dodge: 'Step or lean to the side',
};
const PROMPT_COLOR = { smash: '#ff9a3d', jump: '#ffe14a', duck: '#6fd3ff', dodge: '#ff7ad1' };
const SETUP_TEXT = {
  nobody: 'Step into the picture',
  back: 'Step back so we can see your hips',
  centre: 'Move to the middle of the picture',
};

function sense(now) {
  const v = el.cam;
  if (!S.detector || !S.stream || v.readyState < 2 || v.currentTime === S.lastVT) return;
  S.lastVT = v.currentTime;
  let res;
  try { res = S.detector.detect(v, now); } catch (err) { console.warn(err); return; }
  S.lm = res.lm ? M.mirror(res.lm) : null;
  S.mask = res.mask;
  const aspect = v.videoWidth / v.videoHeight;
  const out = M.update(S.tracker, S.lm, now / 1000, aspect);
  S.moves = out;
  if (S.phase === 'run') {
    if (out.stepped) sfx.step();
    for (const p of out.punches) { S.pendingPunch++; S.flashes[p.hand] = now; }
  }
  D.paintHero(S.hero, v, S.mask, S.heroAmt);
}

/* The moves this frame: from the body, from the keys, or both. */
function inputs(now) {
  const m = S.moves || {};
  const k = S.key;
  const keyDuck = k.duckHeld || now < k.duckUntil;
  const keyJump = now < k.jumpUntil;
  const punches = S.pendingPunch; S.pendingPunch = 0;
  if (S.keys) return { speed: 0.75, lane: k.lane, airborne: keyJump, ducking: keyDuck && !keyJump, punches };
  return {
    speed: m.speed || 0, lane: m.lane || 0,
    airborne: !!m.airborne || keyJump, ducking: !!m.ducking || keyDuck,
    punches,
  };
}

function loop(now) {
  S.raf = requestAnimationFrame(loop);
  const dt = Math.min(0.05, (now - S.last) / 1000);
  S.last = now;
  if (!S.keys) sense(now);

  const W = W_, H = H_;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.save();
  if (S.shake > 0.3) { ctx.translate((Math.random() - 0.5) * S.shake, (Math.random() - 0.5) * S.shake); S.shake *= Math.pow(0.02, dt); }
  else S.shake = 0;

  const inp = inputs(now);
  const lane = S.phase === 'run' ? inp.lane : 0;
  S.camX += (lane * D.LANE_W * 0.55 - S.camX) * Math.min(1, dt * 6);
  const view = D.view(W, H, S.camX);
  const since = (now - S.phaseAt) / 1000;

  // Phase logic.
  if (S.phase === 'setup' || S.phase === 'flex') {
    const check = M.checkBody(S.lm);
    if (S.phase === 'setup') {
      if (check.ok) { if (S.okSince == null) S.okSince = now; if (now - S.okSince > 900) { setPhase('flex'); sfx.beep(); } }
      else S.okSince = null;
      S.msg = check.ok ? 'Hold still…' : SETUP_TEXT[check.why] || SETUP_TEXT.nobody;
    } else {
      if (S.moves && S.moves.flex > 0.45) transform();
    }
  }
  if (S.phase === 'transform') {
    S.heroAmt = Math.min(1, since / 1.4);
    if (since > 1.9) beginRun();
  }
  let events = [];
  if (S.phase === 'run') {
    events = R.step(S.run, dt, inp);
    if (inp.airborne && !S.wasAir && !S.keys) sfx.whoosh();
    S.wasAir = inp.airborne;
  }

  // Draw the world.
  D.drawSky(ctx, view, now / 1000, S.phase === 'transform' ? 1 - Math.abs(since - 0.9) : 0);
  D.drawRoad(ctx, view, S.run ? S.run.d : 0);
  if (S.phase === 'run' || S.phase === 'over') D.drawLanes(ctx, view, lane);
  const things = S.run ? R.visible(S.run).filter((th) => !th.smashed && !(th.done && th.need !== 'jump' && th.need !== 'duck')) : [];
  for (let i = things.length - 1; i >= 0; i--) if (things[i].ahead > 0.4) D.drawThing(ctx, view, things[i], S.run.d);

  // React to what happened.
  for (const e of events) {
    if (e.type === 'smash') {
      const lane0 = e.thing.lanes ? e.thing.lanes[0] : 0;
      const p = D.project(view, lane0 * D.LANE_W, 0.8, Math.max(0.5, e.thing.at - S.run.d));
      D.spawnChunks(S.chunks, p.x, p.y, p.s, e.thing.kind);
      S.pops.push({ x: p.x, y: p.y - p.s, text: `+${e.pts}`, color: '#ffe14a', size: Math.max(22, p.s * 0.8), t: 0 });
      sfx.smash(e.thing.kind);
      S.shake = Math.max(S.shake, 12);
    } else if (e.type === 'hit') {
      sfx.hit(); S.flash = 1; S.shake = 26;
    } else if (e.type === 'clear') {
      sfx.clear();
    } else if (e.type === 'over') {
      endRun();
    }
  }

  // The hero.
  let rect = null;
  if (S.keys) drawCartoon(ctx, W, H, inp, now);
  else if (S.hero.ready) {
    rect = D.heroRect(W, H, S.hero, !!S.mask);
    const hurt = S.run && S.run.invuln > 0 && Math.floor(now / 90) % 2 === 0;
    if (!hurt) D.drawHero(ctx, S.hero, rect, S.heroAmt, S.phase === 'transform' ? 6 : 0);
    D.drawFists(ctx, S.lm, rect, S.heroAmt, S.flashes, now);
    if (DEBUG) D.drawSkeleton(ctx, S.lm, rect);
  }
  if (S.keys && S.run && S.run.invuln > 0) { /* cartoon blinks itself */ }

  D.drawChunks(ctx, S.chunks, dt, H);
  D.drawPops(ctx, S.pops, dt);
  ctx.restore();

  // Flashes over everything.
  if (S.flash > 0) { ctx.fillStyle = `rgba(255, 40, 70, ${0.4 * S.flash})`; ctx.fillRect(0, 0, W, H); S.flash = Math.max(0, S.flash - dt * 2.5); }
  if (S.phase === 'transform') {
    const g = Math.max(0, 1 - Math.abs(since - 1.2) * 2.2);
    if (g > 0) { ctx.fillStyle = `rgba(150, 255, 110, ${0.6 * g})`; ctx.fillRect(0, 0, W, H); }
  }

  // Words.
  if (S.phase === 'loading') D.bigText(ctx, W, H, 'Smash Run', { y: 0.3, sub: S.msg });
  else if (S.phase === 'setup') D.bigText(ctx, W, H, S.msg, { y: 0.2, size: 0.07, color: '#ffffff', sub: 'Head to knees in the picture, about two big steps back' });
  else if (S.phase === 'flex') {
    const f = S.moves ? S.moves.flex : 0;
    D.bigText(ctx, W, H, 'FLEX!', { y: 0.2, sub: f > 0 ? 'Hold it…' : 'Make two fists and raise them up high' });
  } else if (S.phase === 'transform') D.bigText(ctx, W, H, 'SMASH TIME!', { y: 0.25, size: 0.12 * Math.min(1, since * 1.5), color: '#9dff6a' });
  else if (S.phase === 'run') runWords(ctx, W, H, inp, since);

  if (S.run && (S.phase === 'run' || S.phase === 'over')) {
    D.drawHud(ctx, W, H, S.run, {
      top: 0, bottom: 56, score: R.score(S.run), speed: S.run.v / S.run.L.maxSpeed,
      speedLabel: S.keys ? 'Running' : S.moves && S.moves.stepSource === 'arms' ? 'Pump your arms!' : 'March!',
    });
  }
  if (DEBUG && S.moves) {
    ctx.fillStyle = '#fff'; ctx.font = '12px monospace'; ctx.textAlign = 'left'; ctx.textBaseline = 'top';
    const m = S.moves;
    ctx.fillText(`spd ${m.speed.toFixed(2)} lane ${m.lane} air ${m.airborne} duck ${m.ducking} src ${m.stepSource} steps ${S.tracker.totalSteps} mask ${!!S.mask}`, 8, H - 18);
  }
}

function runWords(ctx, W, H, inp, since) {
  const run = S.run;
  if (since < 2.5 && run.d < 5) {
    D.bigText(ctx, W, H, S.keys ? 'GO!' : 'MARCH!', { y: 0.3, sub: S.keys ? 'Arrows to move, F to punch' : 'March in place to run' });
    return;
  }
  if (!S.keys && S.moves && !S.moves.present) { D.bigText(ctx, W, H, 'Where did you go?', { y: 0.3, size: 0.07, color: '#ffffff', sub: 'Step back into the picture' }); return; }
  const n = R.nextNeed(run);
  if (!n || n.ahead > 16) return;
  const inYourWay = !n.lanes || n.lanes.includes(inp.lane);
  if (!inYourWay) return;
  const first = !S.taught.has(n.need) || n.id <= R.LESSONS.length;
  if (n.ahead < 2) S.taught.add(n.need);
  D.bigText(ctx, W, H, D.promptFor(n.need), { y: 0.26, size: 0.1, color: PROMPT_COLOR[n.need], sub: first ? HINTS[n.need] : '' });
}

/* The keyboard hero: a cartoon from behind, since there is no camera. */
function drawCartoon(ctx, W, H, inp, now) {
  const run = S.run;
  if (run && run.invuln > 0 && Math.floor(now / 90) % 2 === 0) return;
  const s = (H * 0.36 / 230) * (0.75 + 0.25 * S.heroAmt);
  const lane = S.phase === 'run' ? inp.lane : 0;
  const cx = W / 2 + (lane * D.LANE_W - S.camX) * W * 0.06;
  const bob = run && run.v > 0.5 ? Math.abs(Math.sin(now / 120)) * 6 * s : 0;
  let base = H - 10 * s - bob;
  if (inp.airborne) base -= 40 * s;
  const squash = inp.ducking ? 0.6 : 1;
  ctx.save();
  ctx.translate(cx, base);
  ctx.scale(s, s * squash);
  const g = S.heroAmt;
  const skin = `rgb(${Math.round(230 - 150 * g)}, ${Math.round(190 + 20 * g)}, ${Math.round(160 - 110 * g)})`;
  ctx.fillStyle = 'rgba(0,0,0,0.3)';
  ctx.beginPath(); ctx.ellipse(0, 0, 60, 10, 0, 0, 7); ctx.fill();
  ctx.fillStyle = '#5b3f8c';
  ctx.fillRect(-38, -70, 30, 70); ctx.fillRect(8, -70, 30, 70);
  ctx.fillStyle = skin; ctx.strokeStyle = '#1d4a12'; ctx.lineWidth = 4;
  ctx.beginPath(); ctx.roundRect(-55, -175, 110, 115, 30); ctx.fill(); ctx.stroke();
  ctx.beginPath(); ctx.arc(0, -195, 30, 0, 7); ctx.fill(); ctx.stroke();
  ctx.fillStyle = '#2a2a2a'; ctx.beginPath(); ctx.arc(0, -205, 30, Math.PI, 0); ctx.fill();
  const punch = Math.max(S.flashes.L, S.flashes.R);
  const reach = now - punch < 160 ? 1 - (now - punch) / 160 : 0;
  for (const side of [-1, 1]) {
    const flashing = now - S.flashes[side < 0 ? 'L' : 'R'] < 160;
    const fx = side * (70 - (flashing ? 40 * reach : 0)), fy = flashing ? -170 - 40 * reach : -110;
    ctx.fillStyle = skin;
    ctx.beginPath(); ctx.arc(fx, fy, flashing ? 30 - 10 * reach : 28, 0, 7); ctx.fill(); ctx.stroke();
  }
  ctx.restore();
}

/* ---------------- boot ---------------- */

paintSettings();
if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) $('playBtn').textContent = 'Play (needs a camera)';
if (params.has('keys')) start(true);
