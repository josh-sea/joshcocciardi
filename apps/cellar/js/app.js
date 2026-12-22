// The screens. Data rules live in wine.js, taste maths in taste.js, Firebase
// in store.js and the label reader in ai.js (loaded on first use).

import * as Store from './store.js';
import {
  TYPES, TRAITS, typeLabel, cleanWine, title, place, onHand, avgPaid, findMatches, filterWines, plain, purchase,
} from './wine.js';
import { analyze, headline, predict, DIMENSIONS, MIN_RATED } from './taste.js';

const $ = (sel, el = document) => el.querySelector(sel);
const view = $('#view');
const MAX_PHOTOS = 6;

const state = {
  user: undefined, wines: null, unsub: null, error: '',
  filter: { show: 'all', type: '', q: '', sort: 'newest' },
  add: null,     // { step: 'reading' | 'form', photos, queue, at, note }
};

// ── Safe templating: every value is escaped unless it came from html`` ──────
class Safe { constructor(s) { this.s = s; } toString() { return this.s; } }
const esc = (v) => String(v).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const show = (v) => (v instanceof Safe ? v.s : Array.isArray(v) ? v.map(show).join('') : v === null || v === undefined || v === false ? '' : esc(v));
const html = (s, ...v) => new Safe(s.reduce((out, part, i) => out + show(v[i - 1]) + part));

const dollars = (n) => (n === null || n === undefined ? '' : `$${n.toLocaleString('en-US', Number.isInteger(n) ? {} : { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);
const about = (n) => dollars(Math.round(n));
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const niceDate = (s) => new Date(`${s}T12:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
const find = (id) => state.wines?.find((w) => w.id === id);
const dot = (w) => w.type && html`<span class="dot ${w.type}"></span>`;

const UP = 'M7 11v9H3v-9zM7 11l4-8a2.5 2.5 0 0 1 2.5 2.5V9H19a2 2 0 0 1 2 2.3l-1.2 7A2 2 0 0 1 17.8 20H7';
const thumb = (dir, on) => html`<svg class="thumb-icon ${on ? 'on' : ''}" viewBox="0 0 24 24" aria-hidden="true"><path d="${UP}" ${dir === 'down' ? new Safe('transform="rotate(180 12 12)"') : ''}/></svg>`;
const bottle = html`<svg viewBox="0 0 24 64" aria-hidden="true"><path d="M9 2h6v14c0 5 6 7 6 14v29a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3V30c0-7 6-9 6-14z" fill="none" stroke="var(--down)" stroke-width="1.5"/></svg>`;
const pic = (src) => (src ? html`<img class="pic" src="${src}" alt="" loading="lazy">` : html`<span class="pic">${bottle}</span>`);

let toastTimer;
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg; t.classList.add('show');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('show'), 4500);
}

// Writes land on the device at once and sync when they can, so nothing waits
// for them; only a refusal is worth interrupting for.
const background = (promise) => promise.catch((e) => {
  console.error('[cellar]', e);
  toast(e.code === 'permission-denied' ? 'That was not saved: the database refused it.' : 'That did not save. Try again.');
});

// ── Photos ──────────────────────────────────────────────────────────────────
async function jpeg(file, edge, quality) {
  const bmp = await createImageBitmap(file);
  const k = Math.min(1, edge / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(bmp.width * k)); c.height = Math.max(1, Math.round(bmp.height * k));
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
  bmp.close();
  return { canvas: c, blob: await new Promise((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error('encode'))), 'image/jpeg', quality)) };
}
// `thumb` goes in the wine document itself, so the list shows pictures at once
// and offline without downloading every full photo.
async function preparePhoto(file) {
  const { blob } = await jpeg(file, 1600, 0.85);
  const { canvas } = await jpeg(blob, 280, 0.7);
  return { blob, thumb: canvas.toDataURL('image/jpeg', 0.7), url: URL.createObjectURL(blob) };
}

async function attachPhoto(id, photo, oldPath) {
  try {
    const up = await Store.uploadPhoto(id, photo.blob);
    await Store.patchWine(id, up);
    if (oldPath) Store.removePhoto(oldPath);
  } catch (e) {
    console.error('[cellar] photo', e);
    toast('The wine is saved, but only a small copy of its photo.');
  }
}

// ── Adding ──────────────────────────────────────────────────────────────────
let readRun = 0;
function clearAdd() {
  readRun++;
  state.add?.photos.forEach((p) => URL.revokeObjectURL(p.url));
  state.add = null;
}

async function startPhotos(files) {
  const picked = [...files].slice(0, MAX_PHOTOS);
  if (!picked.length) return;
  clearAdd();
  const run = readRun;
  const add = { step: 'reading', photos: [], queue: [], at: 0, note: '' };
  state.add = add;
  if (location.hash === '#/add') render(); else location.hash = '#/add';
  if (files.length > MAX_PHOTOS) toast(`Reading the first ${MAX_PHOTOS} photos.`);
  for (const f of picked) {
    try {
      const p = await preparePhoto(f);
      if (run !== readRun) return URL.revokeObjectURL(p.url);
      add.photos.push(p);
    } catch (e) { console.warn('[cellar] unreadable photo', e); }
  }
  if (!add.photos.length) { state.add = null; render(); toast('That photo could not be opened. Try another.'); return; }
  render();
  let found = [];
  try {
    const { readLabels } = await import('./ai.js');
    found = await readLabels(add.photos.map((p) => p.blob));
    if (!found.length) add.note = 'No label could be read in that photo. Fill in what you know, or try a closer shot.';
  } catch (e) { add.note = e.message || 'The label could not be read.'; }
  if (run !== readRun || add.step !== 'reading') return;
  openForm(add, found);
}

function openForm(add, found) {
  add.queue = found.length ? found : [{ wine: cleanWine(), photo: 0, inferred: [] }];
  add.step = 'form';
  if (location.hash === '#/add') render(true);
}

function nextInQueue(savedId) {
  const a = state.add;
  if (a && a.at + 1 < a.queue.length) { a.at++; render(true); scrollTo(0, 0); return; }
  const many = a?.queue.length > 1;
  clearAdd();
  location.hash = many || !savedId ? '#/' : `#/wine/${savedId}`;
}

// ── Screens ─────────────────────────────────────────────────────────────────
function viewHello() {
  return html`<section class="hello">
    <h1>Every bottle you try, and what you thought of it.</h1>
    <p class="quiet">Photograph the label and the details fill themselves in. Give it a thumbs up or down, add what you paid, and Cellar works out which grapes, regions and styles you like.</p>
    <button class="btn main" data-act="signin">Sign in with Google</button>
  </section>`;
}

const SHOWS = [['all', 'All'], ['home', 'At home'], ['up', 'Liked'], ['down', 'Not for me'], ['unrated', 'Not rated']];
function viewCellar() {
  if (!state.wines.length) {
    return html`<section class="hello"><h1>Nothing in here yet.</h1>
      <p class="quiet">Start with whatever is on the counter. One photo can hold several bottles.</p>
      <a class="btn main" href="#/add">Add your first bottle</a></section>`;
  }
  const f = state.filter;
  const types = TYPES.filter((t) => state.wines.some((w) => w.type === t.key));
  return html`<h1 hidden>Wines</h1><div class="controls">
      <div class="chips" role="group" aria-label="Show">${SHOWS.map(([k, l]) => html`<button data-act="show" value="${k}" aria-pressed="${f.show === k}">${l}</button>`)}</div>
      <div class="row">
        <input type="search" id="q" value="${f.q}" placeholder="Grape, region, store, flavor" aria-label="Search wines">
        <select id="type" aria-label="Type"><option value="">Every type</option>${types.map((t) => html`<option value="${t.key}" ${f.type === t.key ? 'selected' : ''}>${t.label}</option>`)}</select>
        <select id="sort" aria-label="Sort">${[['newest', 'Newest first'], ['name', 'Name'], ['oldest', 'Oldest vintage'], ['priceHigh', 'Price, high to low'], ['priceLow', 'Price, low to high']].map(([k, l]) => html`<option value="${k}" ${f.sort === k ? 'selected' : ''}>${l}</option>`)}</select>
      </div></div>
    <div id="list">${wineList()}</div>`;
}
function wineList() {
  const wines = filterWines(state.wines, state.filter);
  const bottles = wines.reduce((n, w) => n + onHand(w), 0);
  if (!wines.length) return html`<p class="quiet center">No wines match. <button class="link" data-act="clear">Show them all</button></p>`;
  return html`<p class="quiet small" style="margin-bottom:.6rem">${plural(wines.length, 'wine')}, ${plural(bottles, 'bottle')} at home</p>
    <ul class="wines">${wines.map((w) => html`<li><a href="#/wine/${w.id}">
      ${pic(w.thumb)}
      <div><h3>${title(w)}</h3>
        <p class="meta">${w.name && w.producer ? html`${w.producer}<br>` : ''}${dot(w)}${[w.vintage, place(w) || typeLabel(w.type)].filter(Boolean).join(' · ')}</p></div>
      <div class="side">
        ${w.rating === 'up' ? html`<span class="up" role="img" aria-label="Liked">${thumb('up', true)}</span>` : w.rating === 'down' ? html`<span class="downed" role="img" aria-label="Not for me">${thumb('down')}</span>` : ''}
        ${avgPaid(w) !== null ? html`<span>${dollars(Math.round(avgPaid(w) * 100) / 100)}</span>` : ''}
        ${onHand(w) ? html`<span class="quiet">${onHand(w)} left</span>` : ''}
      </div></a></li>`)}</ul>`;
}

const verdictButtons = (rating, attr) => html`<div class="verdict" role="group" aria-label="Your verdict">
  <button type="button" class="btn" data-act="${attr}" value="up" aria-pressed="${rating === 'up'}">${thumb('up')} I like it</button>
  <button type="button" class="btn" data-act="${attr}" value="down" aria-pressed="${rating === 'down'}">${thumb('down')} Not for me</button></div>`;

const CALL = { likely: 'This looks like your kind of wine.', unsure: 'This one could go either way for you.', unlikely: 'Going by your thumbs, this may not be for you.' };
function prediction(w) {
  const p = !w.rating && predict(w, state.wines);
  return p && html`<div class="callout"><strong>${CALL[p.verdict]}</strong><p class="small">${p.reasons.map((r) => `${r.label}: liked ${r.up} of ${r.n}`).join(' · ')}</p></div>`;
}

function viewWine(id) {
  const w = find(id);
  if (!w) return html`<p class="quiet center">That wine is not in your cellar. <a href="#/">Back to your wines</a></p>`;
  const left = onHand(w), avg = avgPaid(w);
  const facts = [['Type', w.type && html`${dot(w)}${typeLabel(w.type)}`], ['Grapes', w.grapes.join(', ')], ['Region', w.region], ['Appellation', plain(w.appellation) !== plain(w.region) && w.appellation],
    ['Country', w.country], ['Alcohol', w.abv && `${w.abv}%`], ['Flavors', w.flavors.join(', ')]].filter(([, v]) => v);
  const traits = TRAITS.filter((t) => w[t.key] && !(t.key === 'tannin' && ['white', 'sparkling', 'rose'].includes(w.type)));
  return html`<article class="detail">
    ${w.photoUrl || w.thumb ? html`<img class="photo" src="${w.photoUrl || w.thumb}" alt="Photo of ${title(w)}">` : ''}
    <div class="stack">
      <div><h1>${title(w)}</h1><p class="quiet">${[w.name && w.producer, w.vintage].filter(Boolean).join(' · ')}</p></div>
      ${verdictButtons(w.rating, 'rate')}
      ${prediction(w)}
      ${w.description ? html`<p>${w.description}</p>` : ''}
      <div class="panel"><h2>${left ? `${plural(left, 'bottle')} at home` : 'None at home'}</h2>
        ${avg !== null ? html`<p class="quiet">${dollars(Math.round(avg * 100) / 100)} a bottle${w.purchases.length > 1 ? ' on average' : ''}</p>` : ''}
        <div class="row">${left ? html`<button class="btn" data-act="drink">Open one</button>` : ''}${w.drunk ? html`<button class="btn" data-act="undrink">Put one back</button>` : ''}</div>
        ${w.purchases.length ? html`<ul class="buys">${w.purchases.map((p, i) => html`<li><span>${p.qty ? plural(p.qty, 'bottle') : 'Had it out'}${p.price !== null ? `, ${dollars(p.price)}${p.qty > 1 ? ' each' : ''}` : ''}<br><span class="quiet small">${[p.date && niceDate(p.date), p.store].filter(Boolean).join(' · ')}</span></span><button class="link small" data-act="unbuy" value="${i}" aria-label="Remove this purchase">Remove</button></li>`)}</ul>` : ''}
        <details id="buy"><summary>Bought it again</summary>
          <form id="buy-form" style="margin-top:.8rem">${purchaseFields({ qty: 1, date: today() })}<button class="btn">Add purchase</button></form></details>
      </div>
      ${facts.length ? html`<dl class="facts">${facts.map(([k, v]) => html`<dt>${k}</dt><dd>${v}</dd>`)}</dl>` : ''}
      ${traits.length ? html`<div class="traits">${traits.map((t) => html`<div class="trait"><span>${t.label}</span><span class="pips" role="img" aria-label="${w[t.key]} of 5">${[1, 2, 3, 4, 5].map((n) => html`<i class="${n <= w[t.key] ? 'on' : ''}"></i>`)}</span><span class="quiet">${w[t.key] <= 2 ? t.low : w[t.key] >= 4 ? t.high : 'Medium'}</span></div>`)}</div>` : ''}
      ${w.notes ? html`<div><h2>Your notes</h2><p class="notes">${w.notes}</p></div>` : ''}
      <div class="row"><a class="btn" href="#/edit/${w.id}">Edit</a><button class="btn" data-act="delete">Delete</button></div>
    </div></article>`;
}

const purchaseFields = (p) => html`<fieldset>
  <label>Price per bottle<input name="price" inputmode="decimal" placeholder="$" value="${p.price ?? ''}"></label>
  <label>Bottles<input name="qty" type="number" min="0" max="9999" step="1" inputmode="numeric" value="${p.qty}"></label>
  <label>Where from<input name="store" value="${p.store || ''}" list="stores" autocomplete="off"></label>
  <label>Date<input name="date" type="date" value="${p.date || ''}"></label>
  <p class="full quiet small">Had it at a restaurant? Set bottles to 0 and the price still counts.</p>
  <datalist id="stores">${[...new Set(state.wines.flatMap((w) => w.purchases.map((x) => x.store)).filter(Boolean))].map((s) => html`<option value="${s}">`)}</datalist></fieldset>`;

function wineForm(w, { inferred = [], isNew }) {
  const input = (name, label, extra = '', cls = '') => html`<label class="${cls}">${html`<span>${label} ${inferred.includes(name) && w[name]?.length ? html`<em>best guess</em>` : ''}</span>`}<input name="${name}" value="${Array.isArray(w[name]) ? w[name].join(', ') : w[name] ?? ''}" autocomplete="off" ${new Safe(extra)}></label>`;
  return html`<form id="wine-form" data-rating="${w.rating || ''}">
    <fieldset><legend>The bottle</legend>
      ${input('name', 'Wine', '', 'full')}${input('producer', 'Producer', '', 'full')}
      ${input('vintage', 'Vintage', 'placeholder="Year or NV"')}
      <label>Type<select name="type"><option value="">Not sure</option>${TYPES.map((t) => html`<option value="${t.key}" ${w.type === t.key ? 'selected' : ''}>${t.label}</option>`)}</select></label>
      ${input('grapes', 'Grapes', 'placeholder="Separate with commas"', 'full')}
      ${input('region', 'Region')}${input('country', 'Country')}
      ${input('appellation', 'Appellation')}${input('abv', 'Alcohol %', 'inputmode="decimal"')}</fieldset>
    <div><h2 style="margin-bottom:.6rem">Your verdict</h2>${verdictButtons(w.rating, 'draft-rate')}<p class="quiet small" style="margin-top:.4rem">Not opened yet? Leave this for later.</p></div>
    ${isNew ? html`<div><h2 style="margin-bottom:.6rem">What you paid</h2>${purchaseFields({ qty: 1, date: today() })}</div>`
      : html`<fieldset><label>Bottles you have opened<input name="drunk" type="number" min="0" max="9999" step="1" value="${w.drunk}"></label></fieldset>`}
    <label>Notes<textarea name="notes" placeholder="Who you had it with, what you ate, what stood out">${w.notes}</textarea></label>
    <details><summary>How it tastes</summary><fieldset style="margin-top:.8rem">
      ${TRAITS.map((t) => html`<label>${t.label}<select name="${t.key}">${['Not sure', `1, ${t.low.toLowerCase()}`, '2', '3', '4', `5, ${t.high.toLowerCase()}`].map((l, i) => html`<option value="${i}" ${w[t.key] === i ? 'selected' : ''}>${l}</option>`)}</select></label>`)}
      ${input('flavors', 'Flavors', '', 'full')}<label class="full">Description<textarea name="description">${w.description}</textarea></label></fieldset></details>
    <div class="savebar"><button class="btn main">${isNew ? 'Save this wine' : 'Save changes'}</button><button type="button" class="btn" data-act="${isNew ? 'skip' : 'back'}">${isNew ? (state.add?.queue.length > 1 ? 'Skip' : 'Discard') : 'Cancel'}</button></div>
  </form>`;
}

function viewAdd() {
  const a = state.add;
  if (!a) {
    return html`<section class="hello"><h1>Add a bottle</h1>
      <p class="quiet">Get the front label, straight on. Add the back label for more detail, or fit several bottles in one shot.</p>
      <button class="btn main wide" data-act="camera">Take a photo</button>
      <button class="btn wide" data-act="library">Choose photos</button>
      <button class="link" data-act="manual">Type it in instead</button></section>`;
  }
  const shots = html`<div class="shots">${a.photos.map((p) => html`<img src="${p.url}" alt="Your photo">`)}</div>`;
  if (a.step === 'reading') return html`<section class="reading">${shots}<h1>Reading the label…</h1><div class="bar"></div><button class="link" data-act="manual">Skip and type it in</button></section>`;

  const item = a.queue[a.at], w = item.wine;
  const { same, others } = findMatches(w, state.wines);
  const rated = others.find((o) => o.rating);
  return html`<div class="stack">
    <div class="head">${pic(a.photos[item.photo]?.thumb)}<div><h1>${title(w) === 'Unnamed wine' ? 'New wine' : title(w)}</h1>
      ${a.queue.length > 1 ? html`<p class="quiet">Bottle ${a.at + 1} of ${a.queue.length}</p>` : ''}</div></div>
    ${a.note ? html`<div class="callout" role="alert"><p>${a.note}</p></div>` : ''}
    ${same ? html`<div class="callout"><strong>You already have this one.</strong><p>${[same.rating === 'up' ? 'You liked it.' : same.rating === 'down' ? 'It was not for you.' : 'You have not rated it yet.', avgPaid(same) !== null && `You paid ${dollars(Math.round(avgPaid(same) * 100) / 100)}.`, `${plural(onHand(same), 'bottle')} at home.`].filter(Boolean).join(' ')}</p>
      <div><button class="btn" data-act="use-existing" value="${same.id}">Add to that wine</button></div></div>`
      : rated ? html`<div class="callout"><strong>You ${rated.rating === 'up' ? 'liked' : 'did not like'} the ${rated.vintage || 'other year'} of this.</strong></div>`
        : prediction(w)}
    ${wineForm(w, { inferred: item.inferred, isNew: true })}</div>`;
}

function viewEdit(id) {
  const w = find(id);
  if (!w) return viewWine(id);
  return html`<div class="stack"><div class="head">${pic(w.thumb)}<div><h1>${title(w)}</h1><button class="link small" data-act="new-photo">${w.thumb ? 'Change photo' : 'Add a photo'}</button></div></div>${wineForm(w, { isNew: false })}</div>`;
}

const join = (a) => (a.length < 2 ? a : a.length === 2 ? [a[0], ' and ', a[1]] : [a[0], ', ', a[1], ' and ', a[2]]);
// Styles are adjectives that need a noun; grapes and regions stand alone.
const STYLE_WORDS = { 'Full-bodied': 'full-bodied wines', 'Medium-bodied': 'medium-bodied wines', 'Light-bodied': 'light-bodied wines', Sweeter: 'sweeter wines', 'Crisp and bright': 'crisp, bright wines', 'Soft and round': 'soft, round wines', 'Grippy tannins': 'grippy tannins', 'Silky tannins': 'silky tannins' };
const names = (gs) => join(gs.map((g) => html`<b>${STYLE_WORDS[g.label] || g.label}</b>`));

function viewTaste() {
  const a = analyze(state.wines), h = headline(a);
  let lead;
  if (!h) lead = html`Rate ${plural(MIN_RATED - a.rated, a.rated ? 'more wine' : 'wine')} and your taste starts to show here.`;
  else if (h.onlyUps) lead = html`So far you have liked everything${h.likes.length ? html`, most often ${names(h.likes)}` : ''}. A few thumbs down will sharpen this.`;
  else if (h.likes.length && h.avoids.length) lead = html`You go for ${names(h.likes)}. <span class="less">You are less keen on ${names(h.avoids)}.</span>`;
  else if (h.likes.length) lead = html`You go for ${names(h.likes)}.`;
  else if (h.avoids.length) lead = html`No clear favorite yet, <span class="less">but you are less keen on ${names(h.avoids)}.</span>`;
  else lead = 'No clear pattern yet. Your likes are spread across grapes, regions and styles.';

  const stats = [['Liked', a.rated ? `${a.up} of ${a.rated}` : ''], ['Typical price, liked', a.likedPrice !== null && about(a.likedPrice)], ['Typical price, not for me', a.dislikedPrice !== null && about(a.dislikedPrice)],
    ['Bottles at home', String(a.bottles)], ['Paid for those bottles', a.value ? `${about(a.value)}${a.unpriced ? '+' : ''}` : '']].filter(([, v]) => v);
  const charts = DIMENSIONS.map((d) => ({ ...d, rows: a.dims[d.key].slice(0, 8), total: a.dims[d.key].length })).filter((d) => d.rows.length);
  const max = Math.max(1, ...charts.flatMap((c) => c.rows.map((r) => r.n)));
  // Rows whose label can be searched for link to those wines.
  const linked = new Set(['grapes', 'regions', 'types', 'countries', 'flavors']);
  return html`<div class="taste"><h1 hidden>My taste</h1><p class="lead">${lead}</p>
    ${h && a.rated < 15 ? html`<p class="quiet">Based on ${a.rated} rated wines, so treat it as an early read.</p>` : ''}
    <dl class="stats">${stats.map(([k, v]) => html`<div><dt>${k}</dt><dd>${v}</dd></div>`)}</dl>
    ${a.bargain ? html`<p>Best value so far: <a href="#/wine/${a.bargain.id}">${title(a.bargain)}</a> at ${dollars(Math.round(avgPaid(a.bargain) * 100) / 100)}.</p>` : ''}
    ${charts.length ? html`<div class="legend"><span><i class="b-up"></i>Liked</span><span><i class="b-down"></i>Not for me</span></div>
    <div class="charts">${charts.map((c) => html`<section><h2>${c.title}</h2>${c.rows.map((r) => {
      const inner = html`<span>${r.label}</span><span class="bars" aria-hidden="true">${r.up ? html`<i class="b-up" style="width:${(r.up / max) * 100}%"></i>` : ''}${r.down ? html`<i class="b-down" style="width:${(r.down / max) * 100}%"></i>` : ''}</span><span>${r.up} of ${r.n}</span>`;
      const tip = `${r.label}: liked ${r.up} of ${r.n}`;
      return linked.has(c.key) ? html`<a class="chart-row" title="${tip}" href="#/find/${encodeURIComponent(r.label)}">${inner}</a>` : html`<div class="chart-row" title="${tip}">${inner}</div>`;
    })}${c.total > c.rows.length ? html`<p class="quiet small">and ${c.total - c.rows.length} more</p>` : ''}</section>`)}</div>` : ''}</div>`;
}

// ── Routing and drawing ─────────────────────────────────────────────────────
const route = () => { const [, a = '', b = ''] = location.hash.split('/'); return [a, decodeURIComponent(b)]; };

// `fresh` is a navigation. Otherwise the data changed underneath, and a screen
// with half-typed input is left alone.
function render(fresh = false) {
  const [page, id] = route();
  const signedIn = !!state.user;
  $('#nav').hidden = $('#out').hidden = !signedIn;
  const tab = page === 'taste' ? 'taste' : page === 'add' ? 'add' : 'cellar';
  document.querySelectorAll('#nav a').forEach((a) => (a.dataset.tab === tab ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current')));

  if (state.user === undefined) return;
  if (!signedIn) { view.innerHTML = viewHello(); return; }
  if (state.error) { view.innerHTML = html`<p class="center" role="alert">${state.error}</p>`; return; }
  if (!state.wines) { view.innerHTML = html`<p class="quiet center">Opening the cellar…</p>`; return; }
  if (!fresh) {
    if ($('#wine-form') || $('#buy')?.open) return;
    if ($('#list') && state.wines.length) { $('#list').innerHTML = wineList(); return; }
  }
  const screen = page === 'wine' ? viewWine(id) : page === 'edit' ? viewEdit(id) : page === 'add' ? viewAdd() : page === 'taste' ? viewTaste() : viewCellar();
  view.innerHTML = screen;
}

addEventListener('hashchange', () => {
  const [page, term] = route();
  if (page === 'find') {
    state.filter = { show: 'all', type: '', q: term, sort: 'newest' };
    history.replaceState(null, '', '#/');
  }
  if (page !== 'add' && state.add) clearAdd();
  render(true);
  scrollTo(0, 0);
});

// ── Actions ─────────────────────────────────────────────────────────────────
const patch = (id, fields) => background(Store.patchWine(id, { ...fields, updatedAt: Date.now() }));

const actions = {
  async signin() { try { await Store.signIn(); } catch (e) { console.error(e); toast('Sign-in did not work. Try again.'); } },
  camera() { $('#camera').click(); },
  library() { $('#library').click(); },
  manual() {
    readRun++; // an answer still on its way is ignored
    state.add ||= { photos: [], at: 0, note: '' };
    openForm(state.add, []);
  },
  show(b) { state.filter.show = b.value; render(true); },
  clear() { state.filter = { ...state.filter, show: 'all', type: '', q: '' }; render(true); },
  rate(b) { const w = find(route()[1]); patch(w.id, { rating: w.rating === b.value ? null : b.value }); },
  'draft-rate'(b) {
    const f = b.closest('form');
    f.dataset.rating = f.dataset.rating === b.value ? '' : b.value;
    f.querySelectorAll('[data-act=draft-rate]').forEach((x) => x.setAttribute('aria-pressed', x.value === f.dataset.rating));
  },
  drink() { const w = find(route()[1]); patch(w.id, { drunk: w.drunk + 1 }); toast(w.rating ? 'Enjoy it.' : 'Enjoy it, then give it a thumb.'); },
  undrink() { const w = find(route()[1]); patch(w.id, { drunk: Math.max(0, w.drunk - 1) }); },
  unbuy(b) {
    const w = find(route()[1]);
    if (confirm('Remove this purchase?')) patch(w.id, { purchases: w.purchases.filter((_, i) => i !== Number(b.value)) });
  },
  delete() {
    const w = find(route()[1]);
    if (!confirm(`Delete ${title(w)} and its photo? This cannot be undone.`)) return;
    background(Store.removeWine(w));
    location.hash = '#/';
  },
  skip() { nextInQueue(); },
  back() { location.hash = `#/wine/${route()[1]}`; },
  'use-existing'(b) {
    const w = find(b.value), f = new FormData($('#wine-form'));
    const rating = $('#wine-form').dataset.rating;
    patch(w.id, { purchases: [...w.purchases, purchase(Object.fromEntries(f))], ...(rating && { rating }), ...(String(f.get('notes')).trim() && { notes: [w.notes, String(f.get('notes')).trim()].filter(Boolean).join('\n\n') }) });
    toast(`Added to ${title(w)}.`);
    nextInQueue(w.id);
  },
  'new-photo'() { photoFor = route()[1]; $('#library').click(); },
};
let photoFor = null;

document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-act]');
  if (b) actions[b.dataset.act](b);
});
$('#out').addEventListener('click', () => { if (confirm('Sign out of Cellar?')) Store.logOut(); });

for (const input of [$('#camera'), $('#library')]) {
  input.addEventListener('cancel', () => { photoFor = null; });
  input.addEventListener('change', async () => {
    const files = [...input.files]; input.value = '';
    const id = photoFor; photoFor = null;
    if (!id) return startPhotos(files);
    if (!files[0]) return;
    try {
      const p = await preparePhoto(files[0]);
      URL.revokeObjectURL(p.url);
      const old = find(id);
      patch(id, { thumb: p.thumb });
      const img = $('.head .pic'); if (img && route()[1] === id) img.outerHTML = pic(p.thumb);
      attachPhoto(id, p, old.photoPath);
    } catch { toast('That photo could not be opened. Try another.'); }
  });
}

document.addEventListener('input', (e) => {
  if (e.target.id === 'q') state.filter.q = e.target.value;
  else if (e.target.id === 'type') state.filter.type = e.target.value;
  else if (e.target.id === 'sort') state.filter.sort = e.target.value;
  else return;
  $('#list').innerHTML = wineList();
});

document.addEventListener('submit', (e) => {
  e.preventDefault();
  const f = e.target, data = Object.fromEntries(new FormData(f));
  if (f.id === 'buy-form') {
    const w = find(route()[1]);
    $('#buy').open = false;
    patch(w.id, { purchases: [...w.purchases, purchase(data)] });
    return toast('Purchase added.');
  }
  data.rating = f.dataset.rating;
  if (!data.name.trim() && !data.producer.trim()) { f.elements.name.focus(); return toast('Give the wine a name or a producer.'); }
  const now = Date.now();

  if (route()[0] === 'edit') {
    const id = route()[1], old = find(id);
    const { purchases, ...fields } = cleanWine({ ...old, ...data });
    patch(id, fields);
    location.hash = `#/wine/${id}`;
    return;
  }
  const photo = state.add.photos[state.add.queue[state.add.at].photo];
  const id = Store.newId();
  const p = purchase(data);
  const wine = { ...cleanWine({ ...data, purchases: p.qty || p.price !== null || p.store ? [p] : [] }), thumb: photo?.thumb || '', photoUrl: '', photoPath: '', createdAt: now, updatedAt: now };
  background(Store.saveWine(id, wine));
  if (photo) attachPhoto(id, photo);
  toast('Saved.');
  nextInQueue(id);
});

Store.onAuth((user) => {
  state.unsub?.(); state.unsub = null;
  state.user = user; state.wines = null; state.error = '';
  if (user) {
    state.unsub = Store.watchWines((docs) => {
      state.wines = docs.map((d) => ({ ...cleanWine(d), id: d.id, thumb: d.thumb || '', photoUrl: d.photoUrl || '', photoPath: d.photoPath || '', createdAt: d.createdAt || 0 }));
      const first = !view.dataset.ready; view.dataset.ready = '1';
      render(first);
    }, (e) => {
      console.error('[cellar]', e);
      state.error = 'Your wines could not be loaded. Reload the page, or sign in again.';
      render(true);
    });
  } else { clearAdd(); delete view.dataset.ready; }
  render(true);
});
