/* WOD Clock: setup screen, running screen, log. */
import * as E from './engine.js';
import * as snd from './sound.js';
import { load, save } from './store.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const list = (v) => (Array.isArray(v) ? v : []);
const digits = (el, str) => {
  if (el.dataset.v === str) return;
  el.dataset.v = str;
  el.style.setProperty('--em', [...str].reduce((n, c) => n + (c === ':' ? 0.25 : 0.5), 0));
  el.innerHTML = [...str].map((c) => `<i${c === ':' ? ' class="c"' : ''}>${c}</i>`).join('');
};
const put = (el, str) => { if (el.textContent !== str) el.textContent = str; };
let toastTimer;
const toast = (msg) => {
  put($('toast'), msg); $('toast').classList.add('on');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => $('toast').classList.remove('on'), 2200);
};

/* ── State ── */
const TABS = [['emom', 'EMOM'], ['timer', 'Timer'], ['hiit', 'HIIT'], ['custom', 'Custom'], ['saved', 'Saved']];
const settings = { prep: 10, volume: 80, voice: true, ten: true, buzz: true, loud: false, ...load('settings', {}) };
const drafts = load('drafts', {});
for (const m of Object.keys(E.DEFAULTS)) drafts[m] = E.normalize({ ...drafts[m], mode: m });
let tab = load('tab', 'emom');
if (!TABS.some(([t]) => t === tab)) tab = 'emom';
let mode = E.DEFAULTS[tab] ? tab : load('mode', 'emom');
if (!E.DEFAULTS[mode]) mode = 'emom';
let names = load('names', {}); // mode → name of the saved workout it was loaded from
let saved = list(load('saved', []));
let log = list(load('log', []));
const cfg = () => drafts[mode];
const nameOf = () => names[mode] || E.describe(cfg());
const keep = () => { save('drafts', drafts); save('tab', tab); save('mode', mode); save('names', names); };

/* ── Form pieces ── */
const stepper = (path, label, unit, by, opts = {}) => {
  const v = get(path);
  const inner = unit === 'time'
    ? `<input id="f-${path}-m" data-time="${path}" inputmode="numeric" maxlength="3" value="${Math.floor(v / 60)}" aria-label="${label}, minutes">:<input id="f-${path}-s" data-time="${path}" inputmode="numeric" maxlength="3" value="${String(v % 60).padStart(2, '0')}" aria-label="${label}, seconds">`
    : `<input id="f-${path}" data-num="${path}" inputmode="numeric" maxlength="3" value="${v}" aria-label="${label}">`;
  return `<fieldset><legend>${label}</legend><div class="step">
    <button type="button" id="f-${path}-less" data-step="${path}" data-by="${-by}" data-min="${opts.min ?? 1}" aria-label="Less ${label.toLowerCase()}">−</button>
    <div>${inner}</div>
    <button type="button" id="f-${path}-more" data-step="${path}" data-by="${by}" data-min="${opts.min ?? 1}" aria-label="More ${label.toLowerCase()}">+</button>
  </div></fieldset>`;
};
const chips = (legend, path, options) => `<fieldset><legend>${legend}</legend><div class="chips">${options.map(([v, l]) =>
  `<button type="button" id="c-${path}-${v}" data-set="${path}" data-value="${v}">${l}</button>`).join('')}</div></fieldset>`;
const check = (path, label) => `<label class="check"><input type="checkbox" id="k-${path}" data-check="${path}" ${get(path) ? 'checked' : ''}><span>${label}</span></label>`;
const moves = (hint) => `<label class="field"><span>Movements (optional)</span>
  <textarea id="f-moves" data-text="moves" rows="3" maxlength="600" placeholder="Row&#10;Burpees&#10;Rest">${esc(cfg().moves)}</textarea>
  <span class="hint">${hint}</span></label>`;

function get(path) { return path.split('.').reduce((o, k) => o?.[k], cfg()); }
function set(path, value, { redraw = true } = {}) {
  const copy = structuredClone(cfg());
  const keys = path.split('.');
  const last = keys.pop();
  keys.reduce((o, k) => o[k], copy)[last] = value;
  drafts[mode] = E.normalize(copy);
  delete names[mode];
  keep();
  if (redraw) drawForm(); else syncForm();
  drawFace();
}

const ICON = {
  up: '<svg viewBox="0 0 24 24"><path d="M6 15l6-6 6 6"/></svg>',
  down: '<svg viewBox="0 0 24 24"><path d="M6 9l6 6 6-6"/></svg>',
  copy: '<svg viewBox="0 0 24 24"><path d="M9 9h11v11H9zM5 15H4V4h11v1"/></svg>',
  del: '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg>',
};
const TYPES = [['down', 'Countdown'], ['up', 'Count up'], ['rest', 'Rest'], ['emom', 'EMOM'], ['hiit', 'Intervals']];

const forms = {
  emom: () => chips('New round every', 'every', [[60, '1:00'], [90, '1:30'], [120, '2:00'], [180, '3:00'], [240, '4:00'], [300, '5:00']])
    + stepper('every', 'Round length', 'time', 15, { min: 5 })
    + chips('Rounds', 'openRounds', [['set', 'Set number'], ['open', 'Until I stop']])
    + (cfg().rounds ? stepper('rounds', 'How many rounds', 'num', 1) : '')
    + chips('Inside each round, the clock counts', 'dir', [['down', 'Down'], ['up', 'Up']])
    + moves('One per line. Each round shows and calls the next one, then starts over.'),
  timer: () => chips('Direction', 'dir', [['down', 'Count down (AMRAP)'], ['up', 'Count up (for time)']])
    + chips('Minutes', 'secs', [...[5, 7, 10, 12, 15, 20, 30].map((m) => [m * 60, String(m)]), ...(cfg().dir === 'up' ? [[0, 'No cap']] : [])])
    + (cfg().secs ? stepper('secs', cfg().dir === 'up' ? 'Time cap' : 'Time', 'time', 60, { min: 5 }) : '')
    + '<p class="hint">Tap + Round while it runs to count rounds and keep the split for each.</p>',
  hiit: () => `<div class="chips">${[['20/10', 20, 10, 8], ['30/30', 30, 30, 10], ['40/20', 40, 20, 8], ['45/15', 45, 15, 10]].map(([l, w, r, n]) =>
      `<button type="button" id="p-${w}" data-hiit="${w},${r},${n}">${l}</button>`).join('')}</div>`
    + `<div class="pair">${stepper('work', 'Work', 'time', 5, { min: 5 })}${stepper('rest', 'Rest', 'time', 5, { min: 0 })}</div>`
    + `<div class="pair">${stepper('rounds', 'Rounds', 'num', 1)}${stepper('sets', 'Sets', 'num', 1)}</div>`
    + (cfg().sets > 1 ? stepper('setRest', 'Rest between sets', 'time', 15, { min: 0 }) : '')
    + check('skipLast', 'Finish on the last work round, with no rest after it')
    + moves('One per line, for circuits. Each work round shows and calls the next one.'),
  custom: () => `<ol class="blocks">${cfg().blocks.map(blockHtml).join('')}</ol>
    <fieldset><legend>Add a block</legend><div class="chips">${TYPES.map(([t, l]) => `<button type="button" id="add-${t}" data-add="${t}">${l}</button>`).join('')}</div></fieldset>`
    + stepper('repeat', 'Times through the whole list', 'num', 1)
    + check('skipLast', 'Finish after the last work block, with no rest after it'),
  saved: () => `<section><h2>Your workouts</h2>${saved.length
      ? `<ul class="list">${saved.map((w, i) => item(w.name, E.describe(w.config), `data-load="${i}"`, `data-unsave="${i}"`)).join('')}</ul>`
      : '<p class="hint">Set up any clock and press Save. It will be here next time.</p>'}</section>
    <section><h2>Classics</h2><ul class="list">${E.BENCHMARKS.map((b, i) => item(b.name, b.about, `data-bench="${i}"`)).join('')}</ul></section>
    <section><h2>Log</h2>${log.length
      ? `<ul class="list">${log.map((l, i) => `<li><div class="log"><b>${esc(l.name)}</b><span>${esc(new Date(l.at).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' }))}: ${esc(l.result)}${l.note ? `<br>${esc(l.note)}` : ''}</span></div>
        <button type="button" class="del" data-unlog="${i}" aria-label="Delete ${esc(l.name)} from the log">Delete</button></li>`).join('')}</ul>`
      : '<p class="hint">Finished workouts land here with your time, rounds and note.</p>'}</section>`,
};
const item = (name, about, pick, del) => `<li><button type="button" class="pick" ${pick}><b>${esc(name)}</b><span>${esc(about)}</span></button>${
  del ? `<button type="button" class="del" ${del} aria-label="Delete ${esc(name)}">Delete</button>` : ''}</li>`;

function blockHtml(b, i, all) {
  const p = `blocks.${i}`;
  const btn = (act, label, off) => `<button type="button" id="b-${i}-${act}" data-block="${i}" data-act="${act}" aria-label="${label}" ${off ? 'disabled' : ''}>${ICON[act]}</button>`;
  const body = b.type === 'emom' ? stepper(`${p}.every`, 'Round length', 'time', 15, { min: 5 }) + stepper(`${p}.rounds`, 'Rounds', 'num', 1)
    : b.type === 'hiit' ? stepper(`${p}.work`, 'Work', 'time', 5, { min: 5 }) + stepper(`${p}.rest`, 'Rest', 'time', 5, { min: 0 }) + stepper(`${p}.rounds`, 'Rounds', 'num', 1)
    : stepper(`${p}.secs`, 'Length', 'time', b.type === 'rest' ? 15 : 30, { min: 5 });
  return `<li class="block ${b.type}"><div class="block-head">
    <select id="b-${i}-type" data-type="${i}" aria-label="Block ${i + 1} type">${TYPES.map(([t, l]) => `<option value="${t}" ${t === b.type ? 'selected' : ''}>${l}</option>`).join('')}</select>
    ${btn('up', 'Move up', i === 0)}${btn('down', 'Move down', i === all.length - 1)}${btn('copy', 'Duplicate', all.length >= E.LIMITS.blocks)}${btn('del', 'Remove', all.length === 1)}</div>
    <div class="block-body"><div class="pair">${body}</div>
    <label class="field"><input id="b-${i}-label" data-text="${p}.label" maxlength="60" autocomplete="off" value="${esc(b.label)}" placeholder="Name it (optional)" aria-label="Block ${i + 1} name"></label></div></li>`;
}

/* ── Drawing the setup screen ── */
function drawForm() {
  const focus = document.activeElement?.id;
  $('tabs').innerHTML = TABS.map(([t, l]) => `<button type="button" id="tab-${t}" data-tab="${t}" aria-pressed="${t === tab}">${l}</button>`).join('');
  $('form').innerHTML = forms[tab]();
  syncForm();
  if (focus && document.activeElement?.id !== focus) $(focus)?.focus({ preventScroll: true });
}

/** Bring the controls up to date in place. Typed numbers use this: replacing
 *  the form as a field blurs would swallow the tap that blurred it. */
function syncForm() {
  for (const el of $('form').querySelectorAll('[data-time], [data-num], [data-set], [data-hiit]')) {
    const d = el.dataset, c = cfg();
    if (d.time) el.value = el.id.endsWith('-m') ? Math.floor(get(d.time) / 60) : String(get(d.time) % 60).padStart(2, '0');
    else if (d.num) el.value = get(d.num);
    else if (d.hiit) el.setAttribute('aria-pressed', d.hiit === `${c.work},${c.rest},${c.rounds}`);
    else el.setAttribute('aria-pressed', d.set === 'openRounds' ? (d.value === 'open') === (c.rounds === 0) : String(get(d.set)) === d.value);
  }
}

function stripHtml(plan) {
  if (plan.segs[0].ms === Infinity) return '<i></i>';
  const segs = plan.loop ? Array.from({ length: 12 }, () => plan.segs[0]) : plan.segs;
  return segs.map((s) => `<i class="${s.kind}" style="flex-grow:${s.ms / 1000}"></i>`).join('');
}
const dressStrip = (el, plan) => {
  el.innerHTML = stripHtml(plan);
  el.classList.toggle('dense', plan.segs.length > 45);
  el.classList.toggle('loop', plan.loop);
};

function drawFace() {
  const c = cfg(), plan = E.compile(c, settings.prep);
  put($('face-name'), nameOf());
  const open = plan.total === Infinity;
  digits($('face-time'), E.fmt(open ? (plan.loop ? c.every : 0) : c.mode === 'timer' && c.dir === 'up' ? 0 : plan.total / 1000));
  const works = E.workTotal(plan);
  put($('face-note'), names[mode] ? E.describe(c)
    : c.mode === 'timer' ? (c.dir === 'down' ? 'Counts down to zero' : c.secs ? `Counts up, stops at ${E.fmt(c.secs)}` : 'Counts up until you finish')
    : open ? 'Counts rounds until you stop it' : `${works} work ${works === 1 ? 'block' : c.mode === 'custom' ? 'blocks' : 'rounds'}, total time`);
  dressStrip($('face-strip'), plan);
}

/* ── Setup events ── */
$('tabs').addEventListener('click', (e) => {
  const t = e.target.closest('[data-tab]')?.dataset.tab;
  if (!t) return;
  tab = t;
  if (E.DEFAULTS[t]) mode = t;
  keep(); drawForm(); drawFace();
});

function useConfig(config, name) {
  const c = E.normalize(config);
  mode = tab = c.mode;
  drafts[mode] = c; names[mode] = name;
  keep(); drawForm(); drawFace();
  window.scrollTo(0, 0); document.querySelector('.panel').scrollTop = 0;
  toast(`${name} is ready`);
}

$('form').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  const d = b.dataset;
  if (d.step) {
    // Snap to the step, so 0:37 plus 15 lands on 0:45.
    const v = get(d.step), by = Number(d.by), size = Math.abs(by);
    const n = by > 0 ? (Math.floor(v / size) + 1) * size : (Math.ceil(v / size) - 1) * size;
    set(d.step, Math.max(Number(d.min), n));
  } else if (d.set === 'openRounds') set('rounds', d.value === 'open' ? 0 : cfg().rounds || 10);
  else if (d.set) set(d.set, d.set === 'dir' ? d.value : Number(d.value));
  else if (d.hiit) {
    const [work, rest, rounds] = d.hiit.split(',').map(Number);
    drafts.hiit = E.normalize({ ...cfg(), work, rest, rounds });
    delete names.hiit; keep(); drawForm(); drawFace();
  } else if (d.add) {
    if (cfg().blocks.length >= E.LIMITS.blocks) return toast(`${E.LIMITS.blocks} blocks is the most`);
    set('blocks', [...cfg().blocks, E.BLOCK_DEFAULTS[d.add]]);
  } else if (d.act) {
    const bs = [...cfg().blocks], i = Number(d.block);
    if (d.act === 'del') bs.splice(i, 1);
    if (d.act === 'copy') bs.splice(i + 1, 0, bs[i]);
    if (d.act === 'up') bs.splice(i - 1, 0, bs.splice(i, 1)[0]);
    if (d.act === 'down') bs.splice(i + 1, 0, bs.splice(i, 1)[0]);
    set('blocks', bs);
  } else if (d.load) useConfig(saved[d.load].config, saved[d.load].name);
  else if (d.bench) useConfig(E.BENCHMARKS[d.bench].config, E.BENCHMARKS[d.bench].name);
  else if (d.unsave && confirm(`Delete ${saved[d.unsave].name}?`)) { saved.splice(d.unsave, 1); save('saved', saved); drawForm(); }
  else if (d.unlog && confirm('Delete this log entry?')) { log.splice(d.unlog, 1); save('log', log); drawForm(); }
});

$('form').addEventListener('focusin', (e) => { if (e.target.matches('.step input')) e.target.select(); });
$('form').addEventListener('input', (e) => { if (e.target.dataset.text) set(e.target.dataset.text, e.target.value, { redraw: false }); });
$('form').addEventListener('change', (e) => {
  const d = e.target.dataset;
  const whole = (v) => Math.max(0, parseInt(v, 10) || 0);
  if (d.time) set(d.time, whole($(`f-${d.time}-m`).value) * 60 + whole($(`f-${d.time}-s`).value) || Number($(`f-${d.time}-less`).dataset.min), { redraw: false });
  else if (d.num) set(d.num, Math.max(1, whole(e.target.value)), { redraw: d.num === 'sets' });
  else if (d.check) set(d.check, e.target.checked);
  else if (d.type) {
    const bs = [...cfg().blocks], old = bs[d.type];
    bs[d.type] = { ...E.BLOCK_DEFAULTS[e.target.value], ...(old.secs ? { secs: old.secs } : {}), label: old.label };
    set('blocks', bs);
  }
});
$('form').addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.matches('input')) e.target.blur(); });

$('save').onclick = () => { $('namer-name').value = nameOf().slice(0, 50); $('namer').showModal(); $('namer-name').select(); };
$('namer-cancel').onclick = () => $('namer').close();
$('namer-form').addEventListener('submit', () => {
  const name = $('namer-name').value.trim();
  if (!name) return;
  const entry = { name, config: cfg() };
  const i = saved.findIndex((w) => w.name.toLowerCase() === name.toLowerCase());
  if (i >= 0) saved[i] = entry; else saved.unshift(entry);
  names[mode] = name;
  toast(save('saved', saved) ? (i >= 0 ? `${name} updated` : `${name} saved`) : 'This browser is blocking storage, so it was not saved');
  keep(); drawForm(); drawFace();
});

/* ── Settings ── */
const S = { prep: 's-prep', volume: 's-volume', voice: 's-voice', ten: 's-ten', buzz: 's-buzz', loud: 's-loud' };
$('s-buzz-row').hidden = !navigator.vibrate;
$('s-loud-row').hidden = !navigator.audioSession;
$('open-settings').onclick = () => {
  for (const [k, id] of Object.entries(S)) if ($(id).type === 'checkbox') $(id).checked = settings[k]; else $(id).value = settings[k];
  $('settings').showModal();
};
$('settings').addEventListener('input', () => {
  for (const [k, id] of Object.entries(S)) settings[k] = $(id).type === 'checkbox' ? $(id).checked : Number($(id).value);
  save('settings', settings); snd.configure(settings);
});
$('s-test').onclick = () => { snd.unlock(); setTimeout(() => { snd.go(); snd.say('Round 1', 700); }, 60); };
snd.configure(settings);

/* ── Running ── */
let run = null; // { name, config, plan, base, anchor, seen, splits }
const pos = () => run.base + (run.anchor ? Date.now() - run.anchor : 0);
const persist = () => save('run', run && { name: run.name, config: run.config, prep: run.plan.prep / 1000, base: run.base, anchor: run.anchor, splits: run.splits });

function start(config, name) {
  snd.unlock(); snd.primeVoice();
  const plan = E.compile(config, settings.prep);
  const base = plan.prep ? -plan.prep : 0;
  open({ name, config, plan, base, anchor: Date.now(), seen: base - 1, splits: [] });
  persist();
}

function open(r) {
  run = r;
  dressStrip($('run-strip'), run.plan);
  $('setup').hidden = true; $('done').hidden = true; $('run').hidden = false;
  $('tally').hidden = !run.plan.tally;
  const single = run.plan.segs.length === 1 && !run.plan.loop;
  $('back').hidden = $('next').hidden = single;
  put($('end'), run.plan.tally && run.config.dir === 'up' ? 'Finish' : 'End');
  awake();
  cancelAnimationFrame(raf);
  frame();
}

function announce(c) {
  const { plan } = run, s = c.seg;
  if (c.type === 'tick') return snd.tick();
  if (c.type === 'ten') { if (settings.ten) { snd.warn(); snd.say('Ten seconds', 350); } return; }
  if (c.type === 'half') { snd.warn(); return snd.say('Halfway', 350); }
  if (c.type === 'finish') { snd.finish(); return snd.say('Time', 2100); }
  if (s.kind === 'rest') { snd.rest(); return snd.say(s.label || 'Rest', 800); }
  snd.go();
  const lastRound = s.of > 1 && s.round === s.of && (!s.sets || s.set === s.sets);
  const bits = [lastRound ? 'Last round' : s.round && s.of !== 1 ? `Round ${s.round}` : '', s.label];
  if (plan.segs.length > 1 || plan.loop) snd.say(bits.filter(Boolean).join('. ') || 'Go', 700);
}

function tick() {
  if (!run?.anchor) return;
  const now = pos();
  // Anything due more than a moment ago was missed while the phone slept.
  const due = E.cues(run.plan, Math.max(run.seen, now - 1500), now);
  run.seen = Math.max(run.seen, now);
  due.forEach(announce);
  if (now >= run.plan.total) return finish(true);
}

let raf = 0;
function frame() {
  if (!run || $('run').hidden) return;
  const p = pos(), { plan } = run, a = E.at(plan, p), el = $('run');
  if (a.phase === 'done') return;
  const paused = !run.anchor;
  el.dataset.phase = a.phase;
  el.classList.toggle('paused', paused);
  digits($('run-time'), a.phase === 'prep' ? String(a.secs) : E.fmt(a.secs));
  $('fill').style.transform = `scaleY(${a.progress.toFixed(4)})`;
  const s = a.seg;
  const rounds = run.splits.length;
  put($('run-round'), plan.tally ? (rounds ? `${rounds} ${rounds === 1 ? 'round' : 'rounds'}` : run.name)
    : s?.round ? `Round ${s.round}${s.of ? ` of ${s.of}` : ''}` : run.name);
  put($('run-set'), plan.tally ? (rounds ? `Last round ${E.fmt(split(rounds - 1) / 1000)}` : '')
    : s?.sets ? `${s.unit} ${s.set} of ${s.sets}` : s ? run.name : '');
  put($('run-phase'), paused ? 'Paused' : a.phase === 'prep' ? 'Get ready' : a.phase === 'rest' ? s.label || 'Rest' : s.label || (plan.tally ? '' : 'Work'));
  const n = a.next;
  const upNext = n && (n.label || (n.kind === 'rest' ? 'Rest' : a.phase === 'prep' ? '' : n.round ? `Round ${n.round}` : 'Work'));
  put($('run-next'), n && (n.label || plan.segs.length > 1 || plan.loop) && upNext ? `Next: ${upNext}${n.label || n.kind === 'rest' || plan.config.mode === 'custom' ? `, ${E.fmt(n.ms / 1000)}` : ''}` : '');
  const i = s ? s.index : -1;
  if ($('run-strip').dataset.i !== String(i)) {
    $('run-strip').dataset.i = i;
    const cells = $('run-strip').children;
    const show = plan.loop && i >= 0 ? i % cells.length : i;
    for (let k = 0; k < cells.length; k++) { cells[k].classList.toggle('past', k < show); cells[k].classList.toggle('now', k === show); }
  }
  const el0 = Math.max(0, p);
  $('run-totals').innerHTML = `<span>Elapsed ${E.fmt(Math.floor(el0 / 1000))}</span><span>${plan.total === Infinity ? '' : `Left ${E.fmt(Math.ceil((plan.total - el0) / 1000))}`}</span>`;
  put($('pause'), paused ? 'Resume' : 'Pause');
  $('tally-more').disabled = p < 0; $('tally-less').disabled = !rounds;
  raf = requestAnimationFrame(frame);
}
const split = (i) => run.splits[i] - (i ? run.splits[i - 1] : 0);
setInterval(tick, 40); // keeps beeping when animation frames stop

function pause(on = !!run.anchor) {
  if (on && run.anchor) { run.base = pos(); run.anchor = null; snd.hush(); }
  else if (!on && !run.anchor) { snd.unlock(); run.anchor = Date.now(); awake(); }
  persist();
}
function jump(to) {
  run.base = to; run.seen = to - 1;
  if (run.anchor) run.anchor = Date.now();
  if (to >= run.plan.total) return finish(true);
  persist();
}
function addRound() {
  if (!run.plan.tally || pos() < 0) return;
  // A double tap is a mistake, not a one-second round.
  if (run.splits.length && pos() - run.splits.at(-1) < 1000) return;
  run.splits.push(pos()); navigator.vibrate?.(40); persist();
}

let result = null;
function finish(natural) {
  const p = Math.min(pos(), run.plan.total);
  if (p <= 0) return quit(); // ended in the lead-in: nothing happened
  run.base = p; run.anchor = null;
  save('run', null);
  const { plan, splits } = run;
  const time = E.fmt(Math.floor(p / 1000));
  const done = E.workDone(plan, p), of = E.workTotal(plan);
  const n = splits.length;
  const plural = (k, w) => `${k} ${w}${k === 1 ? '' : 's'}`;
  const detail = plan.tally ? (n ? plural(n, 'round') : natural ? 'Time is up' : '')
    : of ? `${done} of ${plural(of, 'work round')}` : `${plural(done, 'round')} done`;
  result = { at: Date.now(), name: run.name, result: [time, plan.tally && !n ? '' : detail].filter(Boolean).join(', ') };
  put($('done-title'), natural ? `${run.name}: done` : run.name);
  digits($('done-time'), time);
  put($('done-detail'), detail);
  $('done-splits').innerHTML = splits.map((_, i) => `<li><span>Round ${i + 1}</span><b>${E.fmt(split(i) / 1000)}</b></li>`).join('');
  $('done-note').value = '';
  $('resume').hidden = natural; $('again').style.gridColumn = natural ? '1 / -1' : '';
  $('run').hidden = true; $('done').hidden = false; $('done').scrollTop = 0;
  wake?.release().catch(() => {}); wake = null;
}
function quit() {
  run = null; result = null; save('run', null); snd.hush();
  wake?.release().catch(() => {}); wake = null;
  if (document.fullscreenElement) document.exitFullscreen();
  $('run').hidden = $('done').hidden = true; $('setup').hidden = false;
  drawForm(); drawFace();
}

$('start').onclick = () => start(cfg(), nameOf());
$('pause').onclick = () => pause();
$('back').onclick = () => jump(E.skipBack(run.plan, pos()));
$('next').onclick = () => jump(E.skipNext(run.plan, pos()));
$('end').onclick = () => { snd.hush(); finish(false); };
$('tally-more').onclick = addRound;
$('tally-less').onclick = () => { run.splits.pop(); persist(); };
$('resume').onclick = () => { snd.unlock(); run.anchor = Date.now(); run.seen = run.base; open(run); persist(); };
$('again').onclick = () => start(run.config, run.name);
$('discard').onclick = quit;
$('log-it').onclick = () => {
  log.unshift({ ...result, note: $('done-note').value.trim() });
  log = log.slice(0, 500);
  const kept = save('log', log);
  quit(); toast(kept ? 'Saved to your log' : 'This browser is blocking storage, so it was not logged');
};
$('full').hidden = !document.fullscreenEnabled;
$('full').onclick = () => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch?.(() => {});
document.addEventListener('fullscreenchange', () => put($('full'), document.fullscreenElement ? 'Exit full screen' : 'Full screen'));

document.addEventListener('keydown', (e) => {
  if ($('run').hidden || e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
  if (e.key === ' ') { e.preventDefault(); pause(); }
  else if (e.key === 'ArrowRight' && !$('next').hidden) $('next').click();
  else if (e.key === 'ArrowLeft' && !$('back').hidden) $('back').click();
  else if (e.key === 'Enter' || e.key === 'r') { e.preventDefault(); addRound(); }
});
// Space on a focused button would also click it on key-up.
document.addEventListener('keyup', (e) => { if (e.key === ' ' && !$('run').hidden) e.preventDefault(); });

/* ── Keep the screen on ── */
let wake = null;
async function awake() {
  if (!navigator.wakeLock || wake || document.hidden) return;
  try {
    const w = await navigator.wakeLock.request('screen');
    if (!run?.anchor) return w.release();
    wake = w; w.addEventListener('release', () => { if (wake === w) wake = null; });
  } catch { /* low battery mode refuses */ }
}
document.addEventListener('visibilitychange', () => { if (!document.hidden && run?.anchor) awake(); });
// Coming back to the page can leave sound suspended until the next tap.
document.addEventListener('pointerdown', () => { if (run) snd.unlock(); });

/* ── Boot ── */
drawForm(); drawFace();
{ // A reload mid-workout picks up where the clock would be.
  const r = load('run', null);
  if (r?.config && Number.isFinite(r.base)) {
    const plan = E.compile(r.config, Number(r.prep) || 0);
    const p = r.base + (r.anchor ? Date.now() - r.anchor : 0);
    if (p < plan.total && p < 4 * 3600 * 1000) {
      open({ name: String(r.name), config: plan.config, plan, base: r.base, anchor: r.anchor, seen: p, splits: list(r.splits) });
    } else save('run', null);
  }
}
if ('serviceWorker' in navigator && window.isSecureContext) navigator.serviceWorker.register('sw.js').catch(() => {});
