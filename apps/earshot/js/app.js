/* Earshot: screens. The rules live in engine.js, the audio in sound.js. */
import * as E from './engine.js';
import * as S from './sound.js';
import { VOICES } from './synth.js';

const $ = (s, el = document) => el.querySelector(s);
const app = $('#app');
const load = (k, d) => { try { return JSON.parse(localStorage.getItem('earshot:' + k)) ?? d; } catch { return d; } };
const save = (k, v) => { try { localStorage.setItem('earshot:' + k, JSON.stringify(v)); } catch { /* private mode */ } };

let prog = E.repair(load('progress', null));
const set = { voice: 'piano', volume: 80, goal: 20, ref: true, auto: true, ...load('settings', {}) };
S.configure(set);
const calm = matchMedia('(prefers-reduced-motion: reduce)');
const announce = (t) => { $('#say').textContent = t; };

const ICON = {
  back: '<path d="M15 5l-7 7 7 7"/>', close: '<path d="M6 6l12 12M18 6L6 18"/>',
  gear: '<path d="M4 7h9M19 7h1M4 17h1M11 17h9"/><circle cx="16" cy="7" r="3"/><circle cx="8" cy="17" r="3"/>',
  lock: '<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>', flag: '<path d="M6 21V4h12l-3 4 3 4H6"/>',
};
const svg = (n) => `<svg viewBox="0 0 24 24" aria-hidden="true">${ICON[n]}</svg>`;
const icon = (n, act, name) => `<button class="icon" data-act="${act}" aria-label="${name}">${svg(n)}</button>`;
const starText = (n) => '★'.repeat(n) + '☆'.repeat(3 - n);
const today = () => prog.days[E.dayKey()] || 0;

/* ---------- home ---------- */
// Each field shows its own sound: one wave, two in a 3:2 ratio, three at 4:5:6, and a stepped tune.
function art(id) {
  const line = (f) => `<path d="M${Array.from({ length: 121 }, (_, i) => `${i * 2.5} ${f(i / 120).toFixed(1)}`).join('L')}"/>`;
  const sine = (cycles, y, a) => line((x) => y + a * Math.sin(x * cycles * 2 * Math.PI));
  const body = {
    notes: () => sine(2, 100, 62),
    intervals: () => sine(2, 100, 62) + sine(3, 100, 62),
    chords: () => sine(2, 100, 62) + sine(2.5, 100, 62) + sine(3, 100, 62),
    tunes: () => '<path d="M0 150H50V110H100V70H150V40H200V90H250V60H300"/>',
  }[id]();
  return `<svg viewBox="0 0 300 200" preserveAspectRatio="none" aria-hidden="true">${body}</svg>`;
}

function home() {
  const run = E.streak(prog.days, set.goal), done = today();
  app.innerHTML = `<header class="top pad"><h1>Earshot</h1>
    <p class="day">${run ? `${run} day${run > 1 ? 's' : ''} in a row` : 'Today'}<small>${done >= set.goal ? `Goal met, ${done} answered` : `${done} of ${set.goal} questions`}</small></p>
    ${icon('gear', 'settings', 'Settings')}</header>
    <div class="goal"><i style="width:${Math.min(100, (done / set.goal) * 100)}%"></i></div>
    <main class="fields">${Object.entries(E.TRACKS).map(([id, t]) => `
      <button class="field-btn ${id}" data-act="open" data-track="${id}">${art(id)}
        <div><h2>${t.name}</h2><p>${t.blurb}</p></div>
        <span class="next">Next: ${t.levels[E.frontier(prog, id)].name}</span></button>`).join('')}</main>`;
}

/* ---------- levels ---------- */
const side = (i) => Math.sin(i * 0.9);
function track(id) {
  const t = E.TRACKS[id], now = E.frontier(prog, id), H = 84;
  const pts = Array.from({ length: (t.levels.length - 1) * 8 + 1 }, (_, k) => `${66 + side(k / 8) * 38} ${H / 2 + (k / 8) * H}`);
  const rows = t.levels.map((l, i) => {
    const s = prog.stars[id]?.[i] || 0, open = E.isOpen(prog, id, i);
    const note = s ? `<small class="stars" role="img" aria-label="${s} of 3 stars">${starText(s)}</small>`
      : l.check ? `<small>${i > now ? 'Checkpoint. Pass to skip ahead' : 'Checkpoint'}</small>` : i === now ? '<small>Up next</small>' : '';
    return `<li><button class="level ${l.check ? 'check' : ''} ${i === now ? 'now' : ''}" data-act="play" data-i="${i}" ${open ? '' : 'disabled'} style="--x:${side(i).toFixed(3)}">
      <span class="dot">${l.check ? svg('flag') : open ? i + 1 : svg('lock')}</span><span><b>${l.name}</b>${note}</span></button></li>`;
  }).join('');
  app.innerHTML = `<main class="track ${id}"><div class="pad"><div class="bar">${icon('back', 'home', 'All trainers')}<span style="flex:1"></span>${icon('gear', 'settings', 'Settings')}</div>
    <div class="intro"><h1>${t.name}</h1><p>${t.blurb}</p>
    <button class="btn" data-act="play" data-i="${now}">Play: ${t.levels[now].name}</button></div>
    <div class="split"><ol class="path"><svg aria-hidden="true"><path d="M${pts.join('L')}"/></svg>${rows}</ol>${heard(id)}</div></div></main>`;
  scrollTo(0, 0);
}

function heard(id) {
  const stats = prog.stats[id] || {}, items = id === 'chords' ? Object.keys(E.CHORDS) : Object.keys(stats).map(Number).sort((a, b) => a - b);
  const seen = items.filter((x) => stats[x]);
  if (!seen.length) return '';
  const weak = E.weakLevel(prog, id);
  return `<section class="heard"><h2>What you hear well</h2><p>Right answers so far.</p><ul>${seen.map((x) => {
    const p = Math.round((stats[x].ok / stats[x].n) * 100);
    return `<li><span>${E.label(id, x).main}</span><span class="meter"><i style="width:${p}%"></i></span><span>${p}%</span></li>`;
  }).join('')}</ul>${weak ? '<button class="btn" data-act="weak">Practice weak spots</button>' : ''}</section>`;
}

/* ---------- a round ---------- */
let g = null, timer = 0;
const later = (f, ms) => { clearTimeout(timer); timer = setTimeout(f, ms); };

async function begin(level) {
  const mine = (g = { level, total: E.rounds(level), n: 0, right: 0, recent: [], mixed: {} });
  // The phone's back button leaves the round, not the site.
  if (!history.state?.round) history.pushState({ round: true }, '');
  app.innerHTML = `<main class="quiz ${level.track}"><div class="bar pad">${icon('close', 'quit', 'Leave this round')}
    <div class="prog" role="progressbar" aria-label="Round progress" aria-valuemin="0" aria-valuemax="${g.total}"><i></i></div><span id="count"></span></div>
    <button class="replay" data-act="replay" aria-label="Play it again"><canvas></canvas><span>Tap to hear it again</span></button>
    <div class="ask"><h1></h1><p></p></div><div class="deck"></div></main>`;
  scrollTo(0, 0);
  sizeCanvas();
  await S.unlock();
  if (g === mine) ask();
}

function ask() {
  const { level } = g;
  g.q = E.question(level, { stats: prog.stats[level.track], recent: g.recent, ref: set.ref, turn: g.n });
  Object.assign(g, { done: false, typed: 0, wrong: 0, miss: 0, picked: null });
  if (g.q.track !== 'tunes') g.recent.push(g.q.item);
  progress();
  const how = g.q.track === 'notes' ? (set.ref ? 'C sounds first, softly.' : '')
    : g.q.track === 'tunes' ? 'The first note is filled in for you.' : level.i < 0 ? 'Weak spots' : level.name;
  say(E.TRACKS[level.track].ask, how);
  $('.deck').innerHTML = g.q.track === 'tunes' ? keyboard() : options();
  if (g.q.track === 'tunes') { g.typed = 1; slots(); }
  hear(g.q.events);
}
function progress() {
  const at = g.n + (g.done ? 1 : 0);
  $('.prog i').style.width = `${(at / g.total) * 100}%`;
  $('.prog').setAttribute('aria-valuenow', at);
  $('#count').textContent = `${Math.min(g.n + 1, g.total)}/${g.total}`;
}
const say = (h, p) => { $('.ask h1').textContent = h; $('.ask p').textContent = p; };

function options() {
  const { track: t, options: o } = g.q;
  const cols = o.length <= 4 ? (o.length === 4 ? 2 : o.length) : t === 'notes' ? 4 : 3;
  return `<div class="opts" style="--n:${cols}">${o.map((x, i) => {
    const l = E.label(t, x);
    return `<button class="opt" data-act="pick" data-n="${i}">${l.main}${l.sub ? `<small>${l.sub}</small>` : ''}</button>`;
  }).join('')}</div><div class="after"></div>`;
}

function answer(i) {
  const { q } = g, item = q.options[i];
  if (g.done || item === undefined) return;
  g.done = true; g.picked = item;
  const right = item === q.item;
  E.record(prog, q.track, q.item, item);
  tally(right);
  document.querySelectorAll('.opt').forEach((b, k) => {
    b.disabled = true;
    b.classList.add(q.options[k] === q.item ? 'yes' : k === i ? 'no' : 'off');
  });
  const name = E.label(q.track, q.item).main;
  if (right) {
    say('Yes!', E.hint(q) || `That was ${name}.`);
    announce(`Right, ${name}`);
    moveOn('');
  } else {
    const pair = [q.item, item].join(); g.mixed[pair] = (g.mixed[pair] || 0) + 1;
    say(`It was ${name}`, E.hint(q) || 'Compare the two before you move on.');
    announce(`It was ${name}, not ${E.label(q.track, item).main}`);
    moveOn(`<button class="btn line" data-act="yours">Hear ${E.label(q.track, item).main}</button><button class="btn line" data-act="real">Hear ${name}</button>`);
  }
}

function tally(right) {
  if (right) g.right++;
  const k = E.dayKey();
  prog.days[k] = (prog.days[k] || 0) + 1;
  save('progress', prog);
  progress();
}
/** Right answers move on by themselves; anything else waits, so there is time to listen. */
function moveOn(extra, wait = !!extra) {
  const last = g.n + 1 >= g.total;
  if (!wait && set.auto) return later(next, g.q.track === 'tunes' ? 2200 : E.hint(g.q) ? 1900 : 1100);
  $('.after').innerHTML = `${extra}<button class="btn wide" data-act="next">${last ? 'See your score' : 'Next'}</button>`;
}
function next() {
  clearTimeout(timer);
  g.n++;
  if (g.n >= g.total) result(); else ask();
}

/* ---------- tunes ---------- */
const WHITES = [0, 2, 4, 5, 7, 9, 11, 12], BLACKS = [[1, 1], [3, 2], [6, 4], [8, 5], [10, 6]];
const keyName = (s) => E.NOTES[s % 12];
function keyboard() {
  return `<div class="slots"></div><div class="keys">${WHITES.map((s) => `<button class="key w" data-key="${s}">${keyName(s)}</button>`).join('')}
    ${BLACKS.map(([s, at]) => `<button class="key b" data-key="${s}" aria-label="${keyName(s)}" style="left:${at * 12.5}%"></button>`).join('')}</div><div class="after"></div>`;
}
function slots() {
  $('.slots').innerHTML = g.q.answer.map((s, i) => (i < g.typed ? `<i class="in">${keyName(s)}</i>` : '<i></i>')).join('');
}
function flash(s, cls, ms = 260) {
  const k = $(`.key[data-key="${s}"]`);
  if (!k) return;
  k.classList.add(cls); setTimeout(() => k.classList.remove(cls), ms);
}
function press(s) {
  const { q } = g;
  if (!g.q || q.track !== 'tunes') return;
  // Playing over the phrase would muddy it, so the first key press ends it.
  if (!g.quiet) { S.stop(); g.quiet = true; }
  S.play([{ m: 60 + s, t: 0, d: 0.5 }], { keep: true }); draw();
  if (g.done) return flash(s, 'hit');
  const want = q.answer[g.typed];
  if (s !== want) {
    g.wrong++; g.miss++;
    flash(s, 'no');
    say('Not that one', g.miss > 1 ? 'The green key is the one.' : `Try ${want > s ? 'higher' : 'lower'}.`);
    if (g.miss > 1) flash(want, 'yes', 900);
    return;
  }
  flash(s, 'hit'); g.typed++; g.miss = 0; slots();
  if (g.typed < q.answer.length) return say(E.TRACKS.tunes.ask, `${q.answer.length - g.typed} to go`);
  g.done = true;
  const right = g.wrong <= q.slips;
  tally(right);
  const slips = `${g.wrong} slip${g.wrong === 1 ? '' : 's'}`;
  say(q.song || (right ? 'You got it' : 'You found it'), right ? (g.wrong ? `Counts, with ${slips}.` : 'Not one wrong note.') : `${slips}, so no point this time.`);
  announce(right ? 'Right' : 'Finished, with too many slips');
  moveOn('', !right);
}

/* ---------- sound and picture ---------- */
function hear(events) {
  g.quiet = false;
  S.play(events);
  draw();
}
let pen = null, frame = 0;
function sizeCanvas() {
  const c = $('.replay canvas');
  if (!c) { pen = null; return; }
  const d = Math.min(devicePixelRatio || 1, 2);
  c.width = c.clientWidth * d; c.height = c.clientHeight * d;
  pen = c.getContext('2d');
  pen.lineWidth = 4 * d; pen.lineJoin = 'round'; pen.strokeStyle = '#241436';
  paint(new Float32Array(160));
}
function paint(pts) {
  const { width: w, height: h } = pen.canvas;
  pen.clearRect(0, 0, w, h);
  pen.beginPath();
  pts.forEach((y, i) => {
    const x = i / (pts.length - 1), hold = Math.sin(x * Math.PI) ** 0.5; // pinned at both ends, like a string
    pen.lineTo(x * w, h / 2 - Math.tanh(y * 2.6) * hold * h * 0.42);
  });
  pen.stroke();
}
let shown = new Float32Array(160);
function draw() {
  if (frame || !pen || calm.matches) return;
  const step = () => {
    frame = 0;
    if (!pen || !g) return;
    const w = S.wave(160);
    let size = 0;
    shown = shown.map((v, i) => { const y = v + (w[i] - v) * 0.35; size = Math.max(size, Math.abs(y)); return y; });
    paint(shown);
    if (S.sounding() || size > 0.004) frame = requestAnimationFrame(step);
  };
  frame = requestAnimationFrame(step);
}
addEventListener('resize', () => { if (g) sizeCanvas(); });

/* ---------- the end of a round ---------- */
function result() {
  const { level, right, total, mixed } = g, t = E.TRACKS[level.track], practice = level.i < 0;
  const s = practice ? E.stars(right, total) : E.finish(prog, level, right, total);
  save('progress', prog);
  const up = t.levels[level.i + 1], need = Math.ceil(total * E.PASS);
  const head = practice ? 'Good practice' : s === 3 ? 'Perfect' : s ? (level.check ? 'Checkpoint passed' : 'Level passed') : 'Not yet';
  const line = !practice && !s ? `${need} of ${total} passes. You can go again right away.` : today() >= set.goal && today() - total < set.goal ? "That's your goal for today." : '';
  const list = Object.entries(mixed).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([k]) => {
    const [a, b] = k.split(',').map((x) => E.label(level.track, level.track === 'chords' ? x : Number(x)).main);
    return `<li>${a}, which you heard as ${b}</li>`;
  }).join('');
  const again = `<button class="btn ${s && !practice && up ? 'line' : ''}" data-act="again">Play again</button>`;
  app.innerHTML = `<main class="result pad ${level.track}"><p class="score">${right}<small>/${total}</small></p>
    <div><p class="big" role="img" aria-label="${s} of 3 stars">${starText(s)}</p></div>
    <div><h1>${head}</h1>${line ? `<p>${line}</p>` : ''}${list ? `<ul class="mixed">${list}</ul>` : ''}</div>
    <div class="acts">${s && !practice && up ? `<button class="btn" data-act="play" data-i="${level.i + 1}">Next: ${up.name}</button>` : ''}${again}
    <button class="link" data-act="quit">Back to ${t.name.toLowerCase()}</button></div></main>`;
  announce(`${head}. ${right} of ${total}.`);
  g = { level, over: true };
  pen = null;
}

/* ---------- moving around ---------- */
const here = () => (Object.hasOwn(E.TRACKS, location.hash.slice(2)) ? location.hash.slice(2) : '');
function show() {
  clearTimeout(timer); S.stop(); g = null; pen = null;
  const id = here();
  $('meta[name=theme-color]').content = id ? { notes: '#ff6a45', intervals: '#ffcf3f', chords: '#3ecfc0', tunes: '#c3a6ff' }[id] : '#241436';
  if (id) track(id); else home();
}
addEventListener('popstate', show);

const acts = {
  home: () => { location.hash = '#/'; },
  open: (b) => { location.hash = `#/${b.dataset.track}`; },
  play: (b) => begin(E.TRACKS[here()].levels[Number(b.dataset.i)]),
  weak: () => begin(E.weakLevel(prog, here())),
  again: () => begin(g.level),
  quit: () => history.back(),
  replay: () => { if (g?.q) hear(g.q.events); },
  pick: (b) => answer(Number(b.dataset.n)),
  yours: () => hear(E.eventsFor(g.q, g.picked)),
  real: () => hear(E.eventsFor(g.q, g.q.item)),
  next,
  settings: openSettings,
};
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-act]');
  if (b && !b.disabled) acts[b.dataset.act](b);
  // Keys answer on touch; this is for a keyboard or screen reader, whose clicks have no pointer.
  const k = e.target.closest('[data-key]');
  if (k && e.detail === 0) press(Number(k.dataset.key));
});
document.addEventListener('pointerdown', (e) => {
  const k = e.target.closest?.('[data-key]');
  if (k) press(Number(k.dataset.key));
});
document.addEventListener('keydown', (e) => {
  if (!g || g.over || !g.q || $('dialog[open]') || e.metaKey || e.ctrlKey || e.altKey || e.repeat) return;
  const piano = 'awsedftgyhujk'.indexOf(e.key.toLowerCase());
  if (e.key === 'Escape') acts.quit();
  else if (e.key === ' ' && !e.target.closest?.('button:not(.replay)')) { e.preventDefault(); acts.replay(); }
  else if (e.key === 'Enter' && $('[data-act=next]') && !e.target.closest?.('button')) next();
  else if (g.q.track === 'tunes' && piano >= 0) press(piano);
  else if (/^[1-9]$/.test(e.key) && g.q.options) answer(Number(e.key) - 1);
});
document.addEventListener('visibilitychange', () => { if (document.hidden) S.stop(); else if (g) S.unlock(); });

/* ---------- settings ---------- */
const dlg = $('#settings');
$('#set-voice').innerHTML = Object.entries(VOICES).map(([k, v]) => `<option value="${k}">${v.name}</option>`).join('');
function openSettings() {
  $('#set-voice').value = set.voice; $('#set-volume').value = set.volume; $('#set-goal').value = set.goal;
  $('#set-ref').checked = set.ref; $('#set-auto').checked = set.auto;
  dlg.showModal();
}
const tryOut = async () => { await S.unlock(); S.play([0, 4, 7, 12].map((s, i) => ({ m: 60 + s, t: i * 0.22, d: 0.8 }))); };
dlg.addEventListener('change', (e) => {
  Object.assign(set, { voice: $('#set-voice').value, volume: Number($('#set-volume').value), goal: Number($('#set-goal').value), ref: $('#set-ref').checked, auto: $('#set-auto').checked });
  S.configure(set); save('settings', set);
  if (['set-voice', 'set-volume'].includes(e.target.id)) tryOut();
});
$('#set-test').addEventListener('click', tryOut);
$('#set-reset').addEventListener('click', () => {
  if (!confirm('Erase all stars, streaks and scores on this device?')) return;
  prog = E.fresh(); save('progress', prog); dlg.close();
});
dlg.addEventListener('close', () => { if (!g) show(); });

show();
if ('serviceWorker' in navigator && window.isSecureContext) navigator.serviceWorker.register('sw.js').catch(() => {});
