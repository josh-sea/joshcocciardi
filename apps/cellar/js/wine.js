// The wine record: cleaning, stock, prices, matching and filtering.
// Pure functions with no DOM and no Firebase, so node can test them.

import { spotList } from './label.js';

export const TYPES = [
  { key: 'red', label: 'Red' },
  { key: 'white', label: 'White' },
  { key: 'rose', label: 'Rosé' },
  { key: 'orange', label: 'Orange' },
  { key: 'sparkling', label: 'Sparkling' },
  { key: 'dessert', label: 'Dessert' },
  { key: 'fortified', label: 'Fortified' },
];
const TYPE_KEYS = new Set(TYPES.map((t) => t.key));
export const typeLabel = (key) => TYPES.find((t) => t.key === key)?.label || '';

// 1 to 5 scales, 0 when unknown.
export const TRAITS = [
  { key: 'body', label: 'Body', low: 'Light', high: 'Full' },
  { key: 'sweetness', label: 'Sweetness', low: 'Dry', high: 'Sweet' },
  { key: 'acidity', label: 'Acidity', low: 'Soft', high: 'Crisp' },
  { key: 'tannin', label: 'Tannin', low: 'Silky', high: 'Grippy' },
];

const str = (v, max = 200) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);

export const plain = (v) => String(v ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

// "Syrah, Grenache" or an array, to unique trimmed entries.
export function list(v, max = 12) {
  const seen = new Set(), out = [];
  for (const item of Array.isArray(v) ? v : String(v ?? '').split(',')) {
    const s = str(item, 60);
    if (s && !seen.has(plain(s))) { seen.add(plain(s)); out.push(s); }
  }
  return out.slice(0, max);
}

// A dollar amount, or null. A blank price is unknown, which is not free.
export function money(v) {
  if (v === null || v === undefined || String(v).trim() === '') return null;
  const n = Number(String(v).replace(/[$,\s]/g, ''));
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : null;
}

export function count(v, fallback = 0) {
  const n = Math.floor(Number(v));
  return Number.isFinite(n) && n >= 0 ? Math.min(n, 9999) : fallback;
}

export function vintage(v) {
  const s = str(v, 20);
  if (/^n\.?v\.?$|non.?vintage/i.test(s)) return 'NV';
  return /\b(1[89]\d\d|20\d\d)\b/.exec(s)?.[1] || '';
}

export function typeKey(v) {
  const s = plain(v).trim();
  if (TYPE_KEYS.has(s)) return s;
  return ['sparkling', 'dessert', 'fortified', 'rose', 'orange', 'white', 'red'].find((k) => s.includes(k)) || '';
}

const year = (v) => { const n = Math.floor(Number(v)); return n >= 1900 && n <= 2150 ? n : null; };

export const COURSES = [['starter', 'To start'], ['main', 'Main'], ['side', 'Alongside'], ['finish', 'To finish']];
export function menu(m) {
  const out = { serve: str(m?.serve, 300), why: str(m?.why, 400) };
  for (const [k] of COURSES) out[k] = str(m?.[k], 200);
  return out.main ? out : null;
}

export function purchase(p) {
  return { price: money(p?.price), qty: count(p?.qty), store: str(p?.store, 80), date: /^\d{4}-\d\d-\d\d$/.test(p?.date) ? p.date : '' };
}

// Anything (a form, an AI answer, a stored document) to a complete record.
export function cleanWine(w = {}) {
  const abv = Number(w.abv);
  const out = {
    name: str(w.name),
    producer: str(w.producer),
    vintage: vintage(w.vintage),
    type: typeKey(w.type),
    grapes: list(w.grapes),
    country: str(w.country, 60),
    region: str(w.region, 80),
    appellation: str(w.appellation, 80),
    abv: Number.isFinite(abv) && abv > 0 && abv < 80 ? Math.round(abv * 10) / 10 : null,
    flavors: list(w.flavors).map((f) => f.toLowerCase()),
    description: str(w.description, 600),
    notes: String(w.notes ?? '').trim().slice(0, 4000),
    rating: w.rating === 'up' || w.rating === 'down' ? w.rating : null,
    purchases: (Array.isArray(w.purchases) ? w.purchases : []).map(purchase),
    drunk: count(w.drunk),
    drinkFrom: year(w.drinkFrom),
    drinkTo: year(w.drinkTo),
    windowBy: w.windowBy === 'you' ? 'you' : 'estimate',
    spots: spotList(w.spots),
    menu: menu(w.menu),
  };
  if (out.drinkFrom && out.drinkTo && out.drinkTo < out.drinkFrom) [out.drinkFrom, out.drinkTo] = [out.drinkTo, out.drinkFrom];
  for (const { key } of TRAITS) out[key] = Math.min(5, count(Math.round(Number(w[key]))));
  return out;
}

export const title = (w) => w.name || w.producer || 'Unnamed wine';
export const place = (w) => [w.appellation || w.region, w.country].filter(Boolean).join(', ');

export const bought = (w) => (w.purchases || []).reduce((n, p) => n + p.qty, 0);
export const onHand = (w) => Math.max(0, bought(w) - (w.drunk || 0));

// Average price per bottle. A purchase with no bottles is a glass or a bottle
// drunk out, so its price still counts once.
export function avgPaid(w) {
  let sum = 0, n = 0;
  for (const p of w.purchases || []) {
    if (p.price === null || p.price === undefined) continue;
    const q = Math.max(1, p.qty);
    sum += p.price * q; n += q;
  }
  return n ? sum / n : null;
}

// Worth planning a dinner around.
export const SPECIAL_PRICE = 50;
export const isSpecial = (w) => (avgPaid(w) ?? 0) >= SPECIAL_PRICE;

// The fields to change when a bottle is opened. `spot` is the shelf it came
// from, if known. A spot with nothing left in it is freed.
export function openOne(w, spot = '') {
  const drunk = (w.drunk || 0) + 1;
  const left = onHand({ ...w, drunk });
  let spots = w.spots || [];
  if (!left) spots = [];
  else if (spot && spots.length > left) spots = spots.filter((s) => s !== spot);
  return { drunk, spots };
}

const FILLER = new Set(['the', 'wine', 'wines', 'winery', 'vineyards', 'vineyard', 'estate', 'cellars', 'chateau', 'domaine', 'bodega', 'bodegas', 'tenuta', 'de', 'di', 'du', 'la', 'le', 'and', 'nv']);
export function nameTokens(w) {
  const words = plain(`${w.producer || ''} ${w.name || ''}`).split(/[^a-z0-9]+/).filter(Boolean);
  const kept = words.filter((t) => !FILLER.has(t) && !/^(1[89]|20)\d\d$/.test(t));
  return new Set(kept.length ? kept : words);
}

// Wines already in the cellar that are this one: `same` is the same bottling
// and year, `others` are other years of it.
export function findMatches(w, wines) {
  const a = nameTokens(w);
  const out = { same: null, others: [] };
  if (!a.size) return out;
  for (const c of wines) {
    if (c.id && c.id === w.id) continue;
    if (w.type && c.type && w.type !== c.type) continue;
    const b = nameTokens(c);
    const shared = [...a].filter((t) => b.has(t)).length;
    if (!shared || shared / new Set([...a, ...b]).size < 0.75) continue;
    if ((w.vintage || '') === (c.vintage || '')) out.same ||= c;
    else out.others.push(c);
  }
  return out;
}

const SORTS = {
  newest: (a, b) => (b.createdAt || 0) - (a.createdAt || 0),
  name: (a, b) => title(a).localeCompare(title(b)),
  priceHigh: (a, b) => (avgPaid(b) ?? -1) - (avgPaid(a) ?? -1),
  priceLow: (a, b) => (avgPaid(a) ?? Infinity) - (avgPaid(b) ?? Infinity),
  // No year sorts last.
  oldest: (a, b) => (Number(a.vintage) || 9999) - (Number(b.vintage) || 9999),
};

export function filterWines(wines, { show = 'all', type = '', q = '', sort = 'newest' } = {}) {
  const words = plain(q).split(/\s+/).filter(Boolean);
  return wines.filter((w) => {
    if (show === 'home' && !onHand(w)) return false;
    if (show === 'up' && w.rating !== 'up') return false;
    if (show === 'down' && w.rating !== 'down') return false;
    if (show === 'unrated' && w.rating) return false;
    if (type && w.type !== type) return false;
    if (!words.length) return true;
    const hay = plain([w.name, w.producer, w.vintage, typeLabel(w.type), w.country, w.region, w.appellation, w.notes,
      ...w.grapes, ...w.flavors, ...w.spots, ...w.purchases.map((p) => p.store)].join(' '));
    return words.every((t) => hay.includes(t));
  }).sort((a, b) => (SORTS[sort] || SORTS.newest)(a, b) || SORTS.newest(a, b));
}
