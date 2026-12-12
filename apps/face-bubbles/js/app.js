/* Face Bubbles: screens, the camera, the play loop, recording and rooms. */

import * as G from './game.js';
import * as L from './lobby.js';
import * as sfx from './sfx.js';
import * as clips from './clips.js';
import * as T from './themes.js';
import { createRenderer } from './draw.js';

const $ = (id) => document.getElementById(id);
const el = {
  canvas: $('canvas'), cam: $('cam'), tiles: $('tiles'),
  startBtn: $('startBtn'), statusLine: $('statusLine'), codeChip: $('codeChip'),
  themeBtn: $('themeBtn'), micBtn: $('micBtn'), speakerBtn: $('speakerBtn'), flipBtn: $('flipBtn'), leaveBtn: $('leaveBtn'),
  review: $('review'), reviewTitle: $('reviewTitle'), reviewStats: $('reviewStats'), reviewVideo: $('reviewVideo'),
  reviewChoose: $('reviewChoose'), reviewKept: $('reviewKept'), board: $('board'),
  viewer: $('viewer'), viewerVideo: $('viewerVideo'), viewerTitle: $('viewerTitle'), viewerSub: $('viewerSub'),
  toast: $('toast'), clipCount: $('clipCount'), clipGrid: $('clipGrid'), clipsEmpty: $('clipsEmpty'),
  nameInput: $('nameInput'), codeInput: $('codeInput'), friendsErr: $('friendsErr'),
};

const renderer = createRenderer(el.canvas);

/* ---------------- settings ---------------- */

const SETTINGS_KEY = 'face-bubbles:settings';
const NAME_KEY = 'face-bubbles:name';
const settings = { secs: 30, bombs: 'on', distance: 'close', mic: 'on', theme: 'classic' };
try { Object.assign(settings, JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}')); } catch {}
settings.secs = G.ROUND_LENGTHS.includes(Number(settings.secs)) ? Number(settings.secs) : 30;
if (!T.THEMES[settings.theme]) settings.theme = 'classic';

/* The theme picker on the home screen. */
const themeGrid = $('themeGrid');
function paintThemes() {
  themeGrid.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.theme === settings.theme)));
}
themeGrid.innerHTML = T.THEME_IDS.map((id) => {
  const th = T.THEMES[id];
  return `<button class="theme" data-theme="${id}"><span class="emoji">${th.emoji}</span><b>${th.name}</b><small>${th.blurb}</small></button>`;
}).join('');
themeGrid.addEventListener('click', (e) => {
  const b = e.target.closest('button[data-theme]');
  if (!b) return;
  settings.theme = b.dataset.theme;
  saveSettings();
  paintThemes();
});
paintThemes();

function saveSettings() { try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings)); } catch {} }

document.querySelectorAll('.seg').forEach((seg) => {
  const key = seg.dataset.key;
  const paint = () => seg.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(String(settings[key]) === b.dataset.v)));
  seg.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    settings[key] = key === 'secs' ? Number(b.dataset.v) : b.dataset.v;
    saveSettings();
    paint();
  });
  paint();
});

/* ---------------- screens ---------------- */

function show(id) {
  for (const s of document.querySelectorAll('.screen')) s.hidden = s.id !== id;
  document.body.classList.toggle('playing', id === 'play');
  if (id === 'clips') renderClips();
  if (id === 'home') refreshClipCount();
  window.scrollTo(0, 0);
}
document.querySelectorAll('[data-go]').forEach((b) => b.addEventListener('click', () => show(b.dataset.go)));

let toastTimer = 0;
function toast(msg, ms = 3200) {
  el.toast.textContent = msg;
  el.toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.toast.hidden = true; }, ms);
}

/* ---------------- state ---------------- */

const S = {
  mode: null,          // 'solo' | 'room'
  stream: null,        // camera (+ mic)
  facing: 'user',
  detector: null,
  detectorKind: null,
  loading: '',
  faces: [],
  game: null,
  phase: 'idle',       // idle | countdown | playing | ending | review
  countdownEnd: 0,     // in clock() time
  goAt: 0,
  endAt: 0,
  lastCount: 0,
  streak: 0,
  lastPopAt: 0,
  recorder: null,
  lastClip: null,
  roundSecs: 30,
  roundBombs: true,
  theme: 'classic',    // what is showing now: your pick, or the round's
  // rooms
  net: null, room: null, uid: null, sid: L.makeSid(), name: '', seenN: 0, myRoundN: 0,
  outgoing: null, friendsMuted: false, micOn: true, peerViews: new Map(), lastResultsN: 0,
  wake: null,
  running: false,
};

/* Solo rounds run on this phone's clock; rooms on the server's, so every
 * phone hits "GO" together. */
const clock = () => (S.mode === 'room' && S.net ? S.net.serverNow() : performance.now());

/* ---------------- camera ---------------- */

async function startCamera() {
  const wantMic = settings.mic === 'on';
  const video = { facingMode: S.facing, width: { ideal: 1280 }, height: { ideal: 720 } };
  const audio = wantMic ? { echoCancellation: true, noiseSuppression: true, autoGainControl: true } : false;
  try {
    S.stream = await navigator.mediaDevices.getUserMedia({ video, audio });
  } catch (err) {
    if (wantMic && err && err.name !== 'NotAllowedError') throw err;
    if (!wantMic) throw err;
    // Camera yes, microphone no: carry on without sound from the room.
    S.stream = await navigator.mediaDevices.getUserMedia({ video, audio: false });
    toast('No microphone, so clips will have the game sounds only.');
  }
  el.cam.srcObject = S.stream;
  el.cam.muted = true;
  await el.cam.play().catch(() => {});
  await new Promise((res) => {
    if (el.cam.videoWidth) return res();
    el.cam.addEventListener('loadedmetadata', res, { once: true });
  });
  sizeCanvas();
  sfx.attachMic(S.stream);
}

function stopCamera() {
  if (S.stream) S.stream.getTracks().forEach((t) => t.stop());
  S.stream = null;
  sfx.detachMic();
  el.cam.srcObject = null;
}

async function flipCamera() {
  if (!S.stream || S.phase === 'playing' || S.phase === 'countdown') { toast('Switch cameras between rounds.'); return; }
  S.facing = S.facing === 'user' ? 'environment' : 'user';
  try {
    const fresh = await navigator.mediaDevices.getUserMedia({ video: { facingMode: S.facing, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false });
    for (const t of S.stream.getVideoTracks()) { S.stream.removeTrack(t); t.stop(); }
    S.stream.addTrack(fresh.getVideoTracks()[0]);
    el.cam.srcObject = S.stream;
    await el.cam.play().catch(() => {});
  } catch {
    S.facing = S.facing === 'user' ? 'environment' : 'user';
    toast('Could not switch cameras.');
  }
}

const mirror = () => S.facing === 'user';

function sizeCanvas() {
  const vw = el.cam.videoWidth || 1280, vh = el.cam.videoHeight || 720;
  const scale = Math.min(1, 960 / Math.max(vw, vh));
  const w = Math.round(vw * scale), h = Math.round(vh * scale);
  if (w !== renderer.width || h !== renderer.height) {
    renderer.size(w, h);
    if (S.game) G.resize(S.game, w, h);
    fitCanvas();
  }
}

/* Show the canvas as big as the stage allows, keeping its shape. */
const stage = el.canvas.parentElement;
function fitCanvas() {
  const r = stage.getBoundingClientRect();
  if (!r.width || !r.height) return;
  const k = Math.min(r.width / renderer.width, r.height / renderer.height);
  el.canvas.style.width = `${Math.floor(renderer.width * k)}px`;
  el.canvas.style.height = `${Math.floor(renderer.height * k)}px`;
}
if ('ResizeObserver' in window) new ResizeObserver(fitCanvas).observe(stage);
window.addEventListener('resize', fitCanvas);

/* Costumes need the face mesh; plain bubbles use the lighter face finder,
 * or the body tracker from across the room. */
const detectorKind = (theme) => (T.themeOf(theme).mesh ? 'mesh' : settings.distance === 'far' ? 'far' : 'close');

let loadingKind = null;
async function loadDetector(theme = S.theme) {
  const kind = detectorKind(theme);
  if (S.detector && S.detectorKind === kind) return;
  if (loadingKind === kind) return;
  loadingKind = kind;
  S.loading = kind === 'far' ? 'Loading the body tracker…' : kind === 'mesh' ? 'Loading the costume tracker…' : 'Loading the face finder…';
  try {
    const { loadDetector: load } = await import('./vision.js');
    const det = await load(kind);
    // Only switch if this is still the one we want.
    if (detectorKind(S.theme) === kind) {
      S.detector = det;
      S.detectorKind = kind;
      S.faces = [];
    }
  } finally {
    if (loadingKind === kind) loadingKind = null;
    S.loading = '';
  }
}

function setTheme(theme) {
  S.theme = T.THEMES[theme] ? theme : 'classic';
  paintThemeBtn();
  if (S.stream) loadDetector(S.theme).then(updateStartButton).catch(() => toast('Could not load the tracker for that theme.'));
}

function paintThemeBtn() {
  el.themeBtn.textContent = T.themeOf(S.theme).emoji;
  el.themeBtn.title = `Theme: ${T.themeOf(S.theme).name}. Tap to change.`;
}

async function keepAwake() {
  try { if ('wakeLock' in navigator && !S.wake) S.wake = await navigator.wakeLock.request('screen'); } catch {}
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && S.running) { S.wake = null; keepAwake(); }
});

/* ---------------- the loop ---------------- */

let lastFrame = 0;
let lastDetect = 0;

function loop(now) {
  if (!S.running) return;
  requestAnimationFrame(loop);
  const dt = Math.min(0.1, lastFrame ? (now - lastFrame) / 1000 : 1 / 60);
  lastFrame = now;
  sizeCanvas();

  // Find faces.
  let seen = [];
  if (S.detector && el.cam.readyState >= 2 && now - lastDetect > 12) {
    lastDetect = now;
    try {
      seen = S.detector.detect(el.cam, now).map((f) => (mirror() ? T.mirrorFace(f) : f));
    } catch (e) { console.warn(e); }
    const { fw, fh } = G.frameUnits(renderer.width, renderer.height);
    S.faces = G.smoothFaces(S.faces, seen, { fw, fh });
  }

  const t = clock();
  let overlay = null;

  if (S.phase === 'countdown') {
    const left = S.countdownEnd - t;
    const n = Math.ceil(left / 1000);
    if (n !== S.lastCount && n >= 1 && n <= 3) { sfx.beep(false); S.lastCount = n; }
    if (left <= 0) beginPlaying();
    else if (n > 3) overlay = { dim: 0.3, big: 'Ready?', small: T.themeOf(S.theme).countdown, tiny: S.mode === 'room' ? 'Everyone plays at once' : '' };
    else overlay = { dim: 0.25, big: String(n), pop: (left % 1000) / 1000, small: 'Get ready!' };
  }

  const { fw, fh } = G.frameUnits(renderer.width, renderer.height);
  const hitters = T.hitters(S.theme, G.liveFaces(S.faces), fw, fh);
  let events = [];
  if (S.phase === 'playing' && S.game) {
    events = G.step(S.game, dt, hitters);
    for (const ev of events) handleEvent(ev);
    if (t < S.goAt + 700) overlay = { big: 'GO!', color: '#3ddc97', pop: (t - S.goAt) / 700 };
    const left = G.timeLeft(S.game);
    if (left <= 5 && left > 0 && Math.ceil(left) !== S.lastCount) { S.lastCount = Math.ceil(left); sfx.tick(); }
  }

  if (S.phase === 'ending' || S.phase === 'review') {
    if (S.phase === 'ending') {
      const g = S.game;
      overlay = { dim: 0.45, big: String(g ? g.score : 0), small: g && g.score === 1 ? 'point!' : 'points!', tiny: endLine(g, S.theme) };
      if (t >= S.endAt) finishRound();
    }
  }

  if (S.phase === 'idle') {
    if (S.loading) overlay = { dim: 0.35, small: S.loading };
    else if (!S.faces.some((f) => !f.missing) && S.detector) overlay = { tiny: S.detectorKind === 'far' ? 'Step back so your whole upper body shows' : 'Get your face in the picture' };
    else if (S.theme === 'elf' && S.faces.some((f) => !f.missing && f.w && !T.mouthIsOpen(f))) overlay = { tiny: 'Open wide! Your mouth glows when it can eat' };
  }

  const hot = new Set();
  if (S.game && S.phase === 'playing') {
    for (const f of hitters) if (S.game.bubbles.some((b) => G.touches(f, b, S.game.fw, S.game.fh))) hot.add(f.id);
  }

  renderer.frame({
    video: el.cam,
    mirror: mirror(),
    game: S.phase === 'playing' || S.phase === 'ending' ? S.game : null,
    faces: S.faces,
    hot,
    hud: {
      score: S.game && S.phase !== 'idle' ? S.game.score : 0,
      left: S.game ? G.timeLeft(S.game) : S.roundSecs,
      secs: S.game ? S.game.secs : S.roundSecs,
      name: S.mode === 'room' ? S.name : '',
      mode: S.phase,
    },
    overlay,
    dt,
    theme: S.theme,
  });
}

function endLine(g, theme = 'classic') {
  if (!g) return '';
  const th = T.themeOf(theme);
  const name = (kind, n) => (n === 1 ? th.items[kind] : th.plural[kind]);
  const bits = [`${g.pops} ${name('bubble', g.pops)}`];
  if (g.golds) bits.push(`${g.golds} ${name('gold', g.golds)}`);
  if (g.bombsHit) bits.push(`${g.bombsHit} ${name('bomb', g.bombsHit)}`);
  return bits.join(' · ');
}

function handleEvent(ev) {
  if (ev.type === 'pop') {
    renderer.burst(ev);
    if (ev.kind === 'bomb') { sfx.grab(S.theme, 'bomb'); S.streak = 0; vibrate(80); }
    else if (ev.kind === 'gold') { sfx.grab(S.theme, 'gold'); vibrate(25); }
    else {
      const now = performance.now();
      S.streak = now - S.lastPopAt < 2500 ? S.streak + 1 : 0;
      S.lastPopAt = now;
      sfx.grab(S.theme, 'bubble', S.streak);
      vibrate(12);
    }
  } else if (ev.type === 'spawn' && ev.kind === 'gold') sfx.spawnGold();
  else if (ev.type === 'expire') renderer.fizzle(ev);
  else if (ev.type === 'end') {
    sfx.horn();
    S.phase = 'ending';
    S.endAt = clock() + L.END_CARD_MS;
  }
}

const vibrate = (ms) => { try { navigator.vibrate && navigator.vibrate(ms); } catch {} };

/* ---------------- a round ---------------- */

function beginCountdown({ seed, secs, bombs, startAt, theme = 'classic' }) {
  if (theme !== S.theme) setTheme(theme);
  S.roundSecs = secs;
  S.roundBombs = bombs;
  S.countdownEnd = startAt;
  S.lastCount = 0;
  S.streak = 0;
  S.phase = 'countdown';
  S.game = null;
  S.pendingSeed = seed;
  renderer.clearEffects();
  el.startBtn.disabled = true;
  el.startBtn.style.visibility = 'hidden';
  setStatus('');
  S.recorder = clips.canRecord() ? clips.startRecording(el.canvas, sfx.recordTrack()) : null;
}

function beginPlaying() {
  // Someone who joins a room round late plays what is left of it.
  const late = Math.max(0, (clock() - S.countdownEnd) / 1000);
  const secs = Math.max(3, S.roundSecs - late);
  S.game = G.newGame({ seed: S.pendingSeed, secs, bombs: S.roundBombs, w: renderer.width, h: renderer.height });
  S.phase = 'playing';
  S.goAt = clock();
  S.lastCount = 0;
  sfx.beep(true);
}

async function finishRound() {
  S.phase = 'review';
  const g = S.game;
  const score = g ? g.score : 0;
  const blob = S.recorder ? await S.recorder.stop() : null;
  const type = S.recorder ? S.recorder.type : '';
  S.recorder = null;
  const n = S.myRoundN;
  S.lastClip = blob ? {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    created: Date.now(), score, type: blob.type || type, blob,
    secs: S.roundSecs, pops: g ? g.pops : 0, golds: g ? g.golds : 0, bombs: g ? g.bombsHit : 0, theme: S.theme,
    room: S.mode === 'room' ? S.room.code : null, round: S.mode === 'room' ? n : null,
  } : null;

  if (S.mode === 'room' && S.room) {
    S.room.postResult(n, S.name, score).catch(() => {});
    S.room.setStatus('review').catch(() => {});
  }
  openReview(g);
}

function openReview(g) {
  const score = g ? g.score : 0;
  el.reviewTitle.textContent = `${score} point${score === 1 ? '' : 's'}!`;
  el.reviewStats.textContent = endLine(g, S.theme) || 'Nothing popped this time.';
  el.reviewChoose.hidden = false;
  el.reviewKept.hidden = true;
  if (S.lastClip) {
    el.reviewVideo.hidden = false;
    el.reviewVideo.src = URL.createObjectURL(S.lastClip.blob);
    el.reviewVideo.muted = false;
    el.reviewVideo.play().catch(() => { el.reviewVideo.muted = true; el.reviewVideo.play().catch(() => {}); });
    $('keepBtn').disabled = false;
  } else {
    el.reviewVideo.hidden = true;
    $('keepBtn').disabled = true;
    el.reviewStats.textContent += ' (This browser cannot record, so there is no clip.)';
  }
  el.board.hidden = S.mode !== 'room';
  renderBoard();
  el.review.hidden = false;
}

function closeReview() {
  el.review.hidden = true;
  el.reviewVideo.pause();
  if (el.reviewVideo.src) URL.revokeObjectURL(el.reviewVideo.src);
  el.reviewVideo.removeAttribute('src');
  el.reviewVideo.load();
  S.lastClip = null;
  S.phase = 'idle';
  S.game = null;
  renderer.clearEffects();
  if (S.mode === 'room' && S.room) S.room.setStatus('lobby').catch(() => {});
  if (S.theme !== settings.theme) setTheme(settings.theme);
  updateStartButton();
}

$('tossBtn').addEventListener('click', closeReview);
$('keepBtn').addEventListener('click', async () => {
  if (!S.lastClip) return closeReview();
  try {
    await clips.keep(S.lastClip);
    el.reviewChoose.hidden = true;
    el.reviewKept.hidden = false;
    refreshClipCount();
  } catch (e) {
    toast('Could not keep that one: this browser is out of room for clips. Try saving it to your phone instead.');
    el.reviewChoose.hidden = true;
    el.reviewKept.hidden = false;
  }
});
$('saveKeptBtn').addEventListener('click', async () => {
  if (!S.lastClip) return;
  const how = await clips.saveToDevice(S.lastClip);
  if (how === 'downloaded') toast('Downloaded.');
});
$('doneBtn').addEventListener('click', closeReview);

/* ---------------- solo ---------------- */

$('soloBtn').addEventListener('click', async () => {
  sfx.unlock();
  S.mode = 'solo';
  await enterPlay();
});

async function enterPlay() {
  show('play');
  requestAnimationFrame(fitCanvas);
  el.tiles.hidden = S.mode !== 'room';
  el.codeChip.hidden = S.mode !== 'room';
  el.micBtn.hidden = S.mode !== 'room';
  el.speakerBtn.hidden = S.mode !== 'room';
  el.startBtn.disabled = true;
  S.phase = 'idle';
  S.game = null;
  S.faces = [];
  S.roundSecs = settings.secs;
  S.theme = settings.theme;
  paintThemeBtn();
  setStatus('Starting the camera…');
  S.running = true;
  lastFrame = 0;
  requestAnimationFrame(loop);
  keepAwake();
  try {
    if (!S.stream) await startCamera();
  } catch (err) {
    setStatus(err && err.name === 'NotAllowedError'
      ? 'The browser blocked the camera. Allow the camera for this site, then come back.'
      : `Could not start the camera: ${(err && err.message) || err}`);
    return false;
  }
  setStatus('Loading the face tracker…');
  try {
    await loadDetector(S.theme);
  } catch (err) {
    setStatus(`Could not load the face finder. Check the connection and try again. (${(err && err.message) || err})`);
    return false;
  }
  updateStartButton();
  return true;
}

function setStatus(text) { el.statusLine.textContent = text; }

el.startBtn.addEventListener('click', async () => {
  sfx.unlock();
  if (S.phase !== 'idle' || !S.detector) return;
  if (S.mode === 'solo') {
    S.myRoundN++;
    beginCountdown({ seed: G.newSeed(), secs: settings.secs, bombs: settings.bombs === 'on', startAt: clock() + 3200, theme: S.theme });
    return;
  }
  if (!S.room) return;
  if (!L.canStart(S.room.round, S.net.serverNow())) { toast('A round is already going.'); return; }
  el.startBtn.disabled = true;
  try {
    await S.room.startRound({ seed: G.newSeed(), secs: settings.secs, bombs: settings.bombs === 'on', now: S.net.serverNow(), theme: S.theme });
  } catch (e) {
    toast('Could not start the round. Check the connection.');
    updateStartButton();
  }
});

function updateStartButton() {
  el.startBtn.style.visibility = S.phase === 'idle' ? '' : 'hidden';
  if (S.phase !== 'idle' || !S.detector) { el.startBtn.disabled = true; return; }
  if (S.detectorKind !== detectorKind(S.theme)) { el.startBtn.disabled = true; setStatus(S.loading || 'Loading…'); return; }
  if (S.mode === 'solo') {
    el.startBtn.disabled = false;
    const th = T.themeOf(S.theme);
    const far = th.mesh && settings.distance === 'far' ? ' Costumes work best close up.' : '';
    setStatus(`${th.name}: ${th.blurb.toLowerCase()}. ${settings.secs} seconds.${far}`);
    return;
  }
  if (!S.room) return;
  const now = S.net.serverNow();
  const running = !L.canStart(S.room.round, now);
  el.startBtn.disabled = running;
  const others = L.online(S.room.players).filter((p) => p.uid !== S.uid);
  const waiting = L.waitingLine(L.stillChoosing(S.room.players, S.uid));
  if (running) setStatus('A round is going. You will be in the next one.');
  else if (!others.length) setStatus(`Waiting for friends. Room code ${S.room.code}: tap it to invite. Or start without them.`);
  else if (waiting) setStatus(`${waiting}. Starting now leaves them out of this round.`);
  else setStatus(lastRoundLine() || `${others.length + 1} in the room. Anyone can start. Next round: ${T.themeOf(S.theme).name}.`);
}

el.leaveBtn.addEventListener('click', leavePlay);
el.themeBtn.addEventListener('click', () => {
  if (S.phase !== 'idle') { toast('Change themes between rounds.'); return; }
  const ids = T.THEME_IDS;
  settings.theme = ids[(ids.indexOf(S.theme) + 1) % ids.length];
  saveSettings();
  paintThemes();
  setTheme(settings.theme);
  toast(`${T.themeOf(settings.theme).emoji} ${T.themeOf(settings.theme).name}: ${T.themeOf(settings.theme).blurb.toLowerCase()}`, 2200);
  updateStartButton();
});
el.flipBtn.addEventListener('click', flipCamera);

async function leavePlay() {
  if (S.recorder) { try { await S.recorder.stop(); } catch {} S.recorder = null; }
  S.running = false;
  S.phase = 'idle';
  S.game = null;
  el.review.hidden = true;
  if (S.room) { await S.room.leave(); S.room = null; }
  for (const v of S.peerViews.values()) v.tile.remove();
  S.peerViews.clear();
  if (S.outgoing) { S.outgoing.getVideoTracks().forEach((t) => t.stop()); S.outgoing = null; }
  stopCamera();
  try { if (S.wake) await S.wake.release(); } catch {}
  S.wake = null;
  S.mode = null;
  if (new URLSearchParams(location.search).has('room')) history.replaceState(null, '', location.pathname);
  show('home');
}

/* ---------------- rooms ---------------- */

el.nameInput.value = (() => { try { return localStorage.getItem(NAME_KEY) || ''; } catch { return ''; } })();

$('friendsBtn').addEventListener('click', () => { show('friends'); el.friendsErr.textContent = ''; });

function readName() {
  const problem = L.nameProblem(el.nameInput.value);
  if (problem) { el.friendsErr.textContent = problem; el.nameInput.focus(); return null; }
  const name = L.cleanName(el.nameInput.value);
  try { localStorage.setItem(NAME_KEY, name); } catch {}
  return name;
}

async function getNet() {
  if (!S.net) S.net = await import('./net.js');
  if (!S.uid) S.uid = await S.net.signIn();
  return S.net;
}

$('createBtn').addEventListener('click', async () => {
  const name = readName();
  if (!name) return;
  sfx.unlock();
  const btn = $('createBtn');
  btn.disabled = true;
  el.friendsErr.textContent = '';
  try {
    const net = await getNet();
    const code = await net.createRoom(S.uid);
    await joinRoom(code, name);
  } catch (e) {
    el.friendsErr.textContent = e.message || String(e);
  } finally { btn.disabled = false; }
});

$('joinBtn').addEventListener('click', joinFromInput);
el.codeInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') joinFromInput(); });

async function joinFromInput() {
  const name = readName();
  if (!name) return;
  const problem = L.codeProblem(el.codeInput.value);
  if (problem) { el.friendsErr.textContent = problem; return; }
  sfx.unlock();
  const btn = $('joinBtn');
  btn.disabled = true;
  el.friendsErr.textContent = '';
  try {
    await getNet();
    await joinRoom(L.normaliseCode(el.codeInput.value), name);
  } catch (e) {
    el.friendsErr.textContent = e.message || String(e);
  } finally { btn.disabled = false; }
}

async function joinRoom(code, name) {
  S.mode = 'room';
  S.name = name;
  S.seenN = 0;
  S.lastResultsN = 0;
  const ok = await enterPlay();
  if (!ok) return;

  // What friends get: this canvas, live, and the microphone.
  const canvasTrack = el.canvas.captureStream(24).getVideoTracks()[0];
  const tracks = [canvasTrack];
  const mic = S.stream && S.stream.getAudioTracks()[0];
  if (mic) tracks.push(mic);
  S.outgoing = new MediaStream(tracks);
  S.micOn = !!mic;
  paintMic();

  const room = S.net.openRoom(code, S.uid, S.sid, S.outgoing);
  room.onChange = (what) => onRoomChange(what);
  room.onPeer = (uid, info) => onPeer(uid, info);
  room.onLive = (live) => { if (!live) setStatus('Connection lost. Trying to get back…'); else updateStartButton(); };
  try {
    await room.join(name);
  } catch (e) {
    await room.leave();
    await leavePlay();
    show('friends');
    el.friendsErr.textContent = e.message || String(e);
    return;
  }
  S.room = room;
  el.codeChip.textContent = code;
  history.replaceState(null, '', `?room=${code}`);
  // A round already under way when you arrive is not yours to join halfway.
  if (room.round) S.seenN = room.round.n;
  updateStartButton();
  renderTiles();
}

function onRoomChange(what) {
  const room = S.room;
  if (!room) return;
  if (what === 'players') renderTiles();
  if (what === 'round' && room.round) {
    const r = room.round;
    const now = S.net.serverNow();
    if (L.shouldJoin(r, { status: S.phase === 'idle' ? 'lobby' : 'busy', seenN: S.seenN, now })) {
      S.seenN = r.n;
      S.myRoundN = r.n;
      room.setStatus('playing', r.n).catch(() => {});
      beginCountdown({ seed: r.seed, secs: r.secs, bombs: r.bombs, startAt: r.startAt, theme: T.THEMES[r.theme] ? r.theme : 'classic' });
      const by = room.players[r.by];
      if (r.by !== S.uid && by) toast(`${by.name} started round ${r.n}: ${T.themeOf(r.theme).emoji} ${T.themeOf(r.theme).name}!`, 2600);
    } else if (r.n > S.seenN) {
      S.seenN = r.n;
      if (S.phase === 'review') toast(`Round ${r.n} started without you. Keep or toss your clip to be in the next one.`, 4000);
    }
  }
  if (what === 'results' && !el.review.hidden) renderBoard();
  updateStartButton();
}

// The start button and status line depend on the clock as well as the room.
setInterval(() => { if (S.mode === 'room' && S.phase === 'idle') updateStartButton(); }, 1000);

function lastRoundLine() {
  const room = S.room;
  if (!room || !room.round) return '';
  const res = room.results && room.results[room.round.n];
  if (!res) return '';
  const ranked = G.rank(Object.entries(res).map(([uid, r]) => ({ uid, name: r.name, score: r.score })));
  if (!ranked.length) return '';
  const top = ranked.filter((r) => r.place === 1);
  if (ranked.length === 1) return `Last round: ${top[0].name} got ${top[0].score}.`;
  if (top.length > 1) return `Last round: a tie at ${top[0].score} between ${top.map((r) => r.name).join(' and ')}!`;
  return `Last round: ${top[0].name} won with ${top[0].score}!`;
}

function renderBoard() {
  if (S.mode !== 'room' || !S.room) { el.board.hidden = true; return; }
  const n = S.myRoundN;
  const res = (S.room.results && S.room.results[n]) || {};
  const ranked = G.rank(Object.entries(res).map(([uid, r]) => ({ uid, name: r.name, score: r.score })));
  const playing = L.online(S.room.players).filter((p) => p.round === n && p.status === 'playing' && !res[p.uid]);
  const totals = G.totals(S.room.results);
  const rows = ranked.map((r) => {
    const t = totals.find((x) => x.uid === r.uid);
    const wins = t && t.wins ? ` · ${t.wins} win${t.wins === 1 ? '' : 's'}` : '';
    return `<div class="line${r.uid === S.uid ? ' me' : ''}${r.place === 1 ? ' first' : ''}"><span class="place">${G.ordinal(r.place)}</span><span class="who">${esc(r.name)}<small style="color:var(--muted);font-weight:500">${wins}</small></span><span class="pts">${r.score}</span></div>`;
  });
  if (playing.length) rows.push(`<div class="wait">Waiting on ${esc(playing.map((p) => p.name).join(', '))}…</div>`);
  el.board.innerHTML = `<div class="wait">Round ${n}</div>` + rows.join('');
  el.board.hidden = false;
  if (ranked.length > 1 && !playing.length) {
    const me = ranked.find((r) => r.uid === S.uid);
    const firsts = ranked.filter((r) => r.place === 1).length;
    const pts = me ? `${me.score} point${me.score === 1 ? '' : 's'}` : '';
    if (me && me.place === 1) el.reviewTitle.textContent = firsts > 1 ? `A tie for first! ${pts}` : `You won! ${pts}`;
    else if (me) el.reviewTitle.textContent = `${G.ordinal(me.place)} place! ${pts}`;
  }
}

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/* ---------------- friends' tiles ---------------- */

function renderTiles() {
  const room = S.room;
  if (!room) return;
  const others = L.online(room.players).filter((p) => p.uid !== S.uid);
  el.tiles.hidden = false;
  const keep = new Set(others.map((p) => p.uid));
  for (const [uid, v] of S.peerViews) if (!keep.has(uid)) { v.tile.remove(); S.peerViews.delete(uid); }
  for (const p of others) {
    let v = S.peerViews.get(p.uid);
    if (!v) {
      const tile = document.createElement('div');
      tile.className = 'tile';
      tile.innerHTML = '<video playsinline autoplay></video><span class="name"></span><span class="mute" hidden>🔇</span><div class="state">Connecting…</div>';
      const video = tile.querySelector('video');
      video.addEventListener('loadedmetadata', () => tile.classList.toggle('wide', video.videoWidth > video.videoHeight));
      video.addEventListener('resize', () => tile.classList.toggle('wide', video.videoWidth > video.videoHeight));
      tile.addEventListener('click', () => {
        v.muted = !v.muted;
        applyAudio(v);
        if (video.paused) video.play().catch(() => {});
      });
      v = { tile, video, muted: false, stream: null, state: 'connecting' };
      S.peerViews.set(p.uid, v);
      el.tiles.appendChild(tile);
      const peer = room.peers.get(p.uid);
      if (peer) onPeer(p.uid, { stream: peer.stream, state: peer.state });
    }
    v.tile.querySelector('.name').textContent = p.name + (p.status === 'review' ? ' · choosing' : '');
    paintTileState(v);
  }
  if (!others.length) {
    el.tiles.innerHTML = '';
    S.peerViews.clear();
    const hint = document.createElement('div');
    hint.className = 'tile';
    hint.innerHTML = `<div class="state">Friends show up here.<br>Tap the code above to invite.</div>`;
    el.tiles.appendChild(hint);
  } else {
    for (const node of [...el.tiles.children]) if (![...S.peerViews.values()].some((v) => v.tile === node)) node.remove();
  }
}

function onPeer(uid, info) {
  const v = S.peerViews.get(uid);
  if (!v) return;
  if (!info) { v.state = 'connecting'; v.stream = null; v.video.srcObject = null; paintTileState(v); return; }
  v.state = info.state;
  if (info.stream && v.stream !== info.stream) {
    v.stream = info.stream;
    v.video.srcObject = info.stream;
    applyAudio(v);
    v.video.play().catch(() => {
      // Sound before a tap is not allowed on some phones: start muted.
      v.video.muted = true;
      v.video.play().catch(() => {});
      v.tile.querySelector('.mute').hidden = false;
    });
  }
  paintTileState(v);
}

function paintTileState(v) {
  const s = v.tile.querySelector('.state');
  const label = v.state === 'live' && v.stream ? '' : v.state === 'failed' ? 'Could not connect video. Some mobile networks block this; try wifi.' : v.state === 'lost' ? 'Reconnecting…' : 'Connecting…';
  s.textContent = label;
  s.hidden = !label;
}

function applyAudio(v) {
  v.video.muted = S.friendsMuted || v.muted;
  v.tile.querySelector('.mute').hidden = !v.video.muted;
}

el.speakerBtn.addEventListener('click', () => {
  S.friendsMuted = !S.friendsMuted;
  el.speakerBtn.textContent = S.friendsMuted ? '🔇' : '🔊';
  el.speakerBtn.classList.toggle('off', S.friendsMuted);
  for (const v of S.peerViews.values()) { applyAudio(v); if (v.video.paused) v.video.play().catch(() => {}); }
});

el.micBtn.addEventListener('click', () => {
  const mic = S.outgoing && S.outgoing.getAudioTracks()[0];
  if (!mic) { toast('The microphone is off. Turn it on from the home screen.'); return; }
  S.micOn = !S.micOn;
  mic.enabled = S.micOn;
  paintMic();
  toast(S.micOn ? 'Friends can hear you.' : 'You are muted for friends. Clips still record sound.', 2200);
});

function paintMic() {
  el.micBtn.classList.toggle('off', !S.micOn);
  el.micBtn.title = S.micOn ? 'Mute your microphone for friends' : 'Unmute your microphone';
}

el.codeChip.addEventListener('click', async () => {
  if (!S.room) return;
  const url = L.inviteLink(location.href, S.room.code);
  const text = `Come play Face Bubbles with me! Room code ${S.room.code}`;
  if (navigator.share) {
    try { await navigator.share({ title: 'Face Bubbles', text, url }); return; } catch (e) { if (e && e.name === 'AbortError') return; }
  }
  try { await navigator.clipboard.writeText(`${text}\n${url}`); toast('Invite link copied.'); }
  catch { toast(`Room code: ${S.room.code}`); }
});

/* ---------------- clips ---------------- */

$('clipsBtn').addEventListener('click', () => show('clips'));

async function refreshClipCount() {
  try { const all = await clips.all(); el.clipCount.textContent = all.length ? String(all.length) : ''; }
  catch { el.clipCount.textContent = ''; }
}

const clipUrls = [];
async function renderClips() {
  clipUrls.splice(0).forEach((u) => URL.revokeObjectURL(u));
  let all = [];
  try { all = await clips.all(); } catch {}
  el.clipGrid.innerHTML = '';
  el.clipsEmpty.hidden = all.length > 0;
  for (const c of all) {
    const url = URL.createObjectURL(c.blob);
    clipUrls.push(url);
    const b = document.createElement('button');
    b.className = 'clip';
    b.innerHTML = `<video muted playsinline preload="metadata"></video><div class="meta">${T.themeOf(c.theme).emoji} ${c.score} point${c.score === 1 ? '' : 's'}<small>${when(c.created)}${c.room ? ' · with friends' : ''}</small></div>`;
    b.querySelector('video').src = url + '#t=0.5';
    b.addEventListener('click', () => openViewer(c, url));
    el.clipGrid.appendChild(b);
  }
}

function when(ts) {
  const d = new Date(ts);
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) + ', ' + d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
}

let viewing = null;
function openViewer(clip, url) {
  viewing = clip;
  el.viewerTitle.textContent = `${clip.score} point${clip.score === 1 ? '' : 's'}`;
  el.viewerSub.textContent = when(clip.created) + (clip.secs ? ` · ${clip.secs} second round` : '');
  el.viewerVideo.src = url;
  el.viewer.hidden = false;
  el.viewerVideo.play().catch(() => {});
}
function closeViewer() {
  el.viewer.hidden = true;
  el.viewerVideo.pause();
  el.viewerVideo.removeAttribute('src');
  el.viewerVideo.load();
  viewing = null;
}
$('viewerClose').addEventListener('click', closeViewer);
$('viewerSave').addEventListener('click', async () => { if (viewing) { const how = await clips.saveToDevice(viewing); if (how === 'downloaded') toast('Downloaded.'); } });
$('viewerDelete').addEventListener('click', async () => {
  if (!viewing) return;
  if (!confirm('Delete this clip? It cannot be undone.')) return;
  await clips.remove(viewing.id).catch(() => {});
  closeViewer();
  renderClips();
  refreshClipCount();
});

/* ---------------- start up ---------------- */

refreshClipCount();
{
  const code = new URLSearchParams(location.search).get('room');
  if (code) {
    show('friends');
    el.codeInput.value = L.normaliseCode(code);
    if (!el.nameInput.value) el.nameInput.focus();
  }
}
if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
  toast('This browser cannot use the camera. Try Safari on iPhone or Chrome on Android or a laptop.', 8000);
}
