// Which release lanes a firebase.json change touches.
// Usage: node scripts/firebase-json-lanes.mjs <old firebase.json> <new firebase.json>
// Prints lane names, one per line, or "all" when it cannot tell.
import { readFileSync } from 'node:fs';

const [a, b] = process.argv.slice(2).map((f) => JSON.parse(readFileSync(f, 'utf8')));
const same = (x, y) => JSON.stringify(x) === JSON.stringify(y);
const hostingLane = { ezpayze: 'ezpayze', roy: 'roy', weather: 'weather', notlightsky: 'weather', verdict: 'verdict' };
const fnLane = { default: 'functions', ezpayze: 'ezpayze', roy: 'roy', weather: 'weather', verdict: 'verdict' };
const out = new Set();

const byKey = (list, key) => Object.fromEntries((Array.isArray(list) ? list : [list]).filter(Boolean).map((e) => [e[key] || 'default', e]));
const diffKeys = (x, y) => [...new Set([...Object.keys(x), ...Object.keys(y)])].filter((k) => !same(x[k], y[k]));

for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) {
  if (same(a[key], b[key])) continue;
  if (key === 'hosting') {
    // Every other site (portfolio, gramandpops, igatekeeper, the subdomains) ships in the portfolio lane.
    for (const t of diffKeys(byKey(a.hosting, 'target'), byKey(b.hosting, 'target'))) out.add(hostingLane[t] || 'portfolio');
  } else if (key === 'functions') {
    for (const c of diffKeys(byKey(a.functions, 'codebase'), byKey(b.functions, 'codebase'))) out.add(fnLane[c] || 'all');
  } else if (key === 'firestore' || key === 'database' || key === 'storage') {
    out.add('rules');
  } else if (key === 'emulators') {
    // Local only.
  } else {
    out.add('all');
  }
}
console.log([...out].join('\n'));
