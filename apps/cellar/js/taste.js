// What the thumbs add up to. Pure functions over wine records.
//
// Raw percentages mislead with small numbers: one thumbs up out of one is not
// a stronger signal than eight out of ten. So every group is pulled toward
// your overall hit rate, by as much as three extra average wines would, and
// groups are ranked on that pulled score. Counts shown on screen are raw.

import { avgPaid, onHand, plain, typeLabel } from './wine.js';

const PULL = 3;
export const MIN_RATED = 5; // below this, no conclusions
const MIN_GROUP = 2;        // a group of one is an anecdote

export const PRICE_BANDS = [
  { label: 'Under $15', max: 15 },
  { label: '$15 to $25', max: 25 },
  { label: '$25 to $40', max: 40 },
  { label: '$40 to $75', max: 75 },
  { label: '$75 and up', max: Infinity },
];
const band = (price) => PRICE_BANDS.find((b) => price < b.max).label;

function styles(w) {
  const out = [];
  if (w.body >= 4) out.push('Full-bodied');
  if (w.body === 3) out.push('Medium-bodied');
  if (w.body === 1 || w.body === 2) out.push('Light-bodied');
  if (w.sweetness >= 3) out.push('Sweeter');
  if (w.acidity >= 4) out.push('Crisp and bright');
  if (w.acidity === 1 || w.acidity === 2) out.push('Soft and round');
  if (w.tannin >= 4) out.push('Grippy tannins');
  if (w.type === 'red' && (w.tannin === 1 || w.tannin === 2)) out.push('Silky tannins');
  return out;
}

// weight is how much each kind of evidence says about the next bottle.
export const DIMENSIONS = [
  { key: 'grapes', title: 'Grapes', weight: 3, of: (w) => w.grapes },
  { key: 'regions', title: 'Regions', weight: 2, of: (w) => [w.region || w.appellation] },
  { key: 'styles', title: 'Style', weight: 2, of: styles },
  { key: 'types', title: 'Type', weight: 1, of: (w) => [typeLabel(w.type)] },
  { key: 'countries', title: 'Countries', weight: 1, of: (w) => [w.country] },
  { key: 'flavors', title: 'Flavors', weight: 1, of: (w) => w.flavors },
  { key: 'prices', title: 'What you paid', weight: 0, of: (w) => (avgPaid(w) === null ? [] : [band(avgPaid(w))]) },
];

function groups(rated, of, base) {
  const map = new Map();
  for (const w of rated) {
    const seen = new Set();
    for (const label of of(w)) {
      const id = plain(label);
      if (!id || seen.has(id)) continue;
      seen.add(id);
      const g = map.get(id) || { id, label, up: 0, down: 0 };
      g[w.rating] += 1;
      map.set(id, g);
    }
  }
  return [...map.values()].map((g) => {
    const n = g.up + g.down;
    const score = (g.up + PULL * base) / (n + PULL);
    return { ...g, n, score, lift: score - base };
  }).sort((a, b) => b.score - a.score || b.n - a.n || a.label.localeCompare(b.label));
}

const median = (a) => {
  if (!a.length) return null;
  const s = [...a].sort((x, y) => x - y), m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

export function analyze(wines) {
  const rated = wines.filter((w) => w.rating);
  const up = rated.filter((w) => w.rating === 'up');
  const down = rated.filter((w) => w.rating === 'down');
  const base = (up.length + 1) / (rated.length + 2);
  const dims = {};
  for (const d of DIMENSIONS) dims[d.key] = groups(rated, d.of, base);
  dims.prices.sort((a, b) => PRICE_BANDS.findIndex((x) => x.label === a.label) - PRICE_BANDS.findIndex((x) => x.label === b.label));

  const paid = (a) => a.map(avgPaid).filter((p) => p !== null);
  const bargains = up.filter((w) => avgPaid(w) !== null).sort((a, b) => avgPaid(a) - avgPaid(b));
  return {
    rated: rated.length, up: up.length, down: down.length, base, dims,
    ready: rated.length >= MIN_RATED,
    likedPrice: median(paid(up)),
    dislikedPrice: median(paid(down)),
    bargain: bargains[0] || null,
    bottles: wines.reduce((n, w) => n + onHand(w), 0),
    value: wines.reduce((n, w) => n + onHand(w) * (avgPaid(w) ?? 0), 0),
    unpriced: wines.filter((w) => onHand(w) && avgPaid(w) === null).length,
  };
}

// The two or three strongest patterns each way, for the summary at the top.
export function headline(a) {
  if (!a.ready) return null;
  const pick = (keys, test, order) => keys.flatMap((k) => a.dims[k].filter((g) => g.n >= MIN_GROUP && test(g)).sort(order).slice(0, 1));
  // With no thumbs down yet nothing can beat the average, so say what comes
  // up most among the likes instead.
  if (!a.down) {
    return { likes: pick(['grapes', 'regions', 'styles'], () => true, (x, y) => y.up - x.up), avoids: [], onlyUps: true };
  }
  return {
    likes: pick(['grapes', 'regions', 'styles'], (g) => g.lift > 0.04 && g.up > g.down, (x, y) => y.lift - x.lift),
    avoids: pick(['grapes', 'regions', 'styles'], (g) => g.lift < -0.04 && g.down >= g.up, (x, y) => x.lift - y.lift),
    onlyUps: false,
  };
}

// Is this bottle likely to be your kind of thing? Null when there is not
// enough to go on, which is the honest answer for a while.
export function predict(wine, wines) {
  const others = wines.filter((w) => !wine.id || w.id !== wine.id);
  const a = analyze(others);
  if (!a.ready) return null;
  let sum = 0, weight = 0;
  const reasons = [];
  for (const d of DIMENSIONS) {
    if (!d.weight) continue;
    const ids = new Set(d.of(wine).map(plain).filter(Boolean));
    const hits = a.dims[d.key].filter((g) => ids.has(g.id) && g.n >= MIN_GROUP);
    if (!hits.length) continue;
    sum += d.weight * hits.reduce((s, g) => s + g.lift, 0) / hits.length;
    weight += d.weight;
    for (const g of hits) reasons.push({ ...g, pull: d.weight * Math.abs(g.lift) });
  }
  // Type or country alone is too thin to call a wine on.
  if (weight < 3) return null;
  const chance = a.base + sum / weight;
  const verdict = chance >= 0.62 ? 'likely' : chance <= 0.42 ? 'unlikely' : 'unsure';
  reasons.sort((x, y) => y.pull - x.pull || y.n - x.n);
  return { verdict, chance, reasons: reasons.slice(0, 3) };
}
