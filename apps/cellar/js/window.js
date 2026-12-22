// When to drink it. Pure functions over a wine's drinkFrom and drinkTo years.

import { onHand, title } from './wine.js';

// In the order a person should act on them.
export const STATUSES = [
  { key: 'soon', label: 'Drink soon', blurb: 'Near the end of their best years.' },
  { key: 'past', label: 'Past its best', heading: 'Past their best', blurb: 'Open these next, with something else on standby.' },
  { key: 'ready', label: 'Ready to drink', blurb: 'In their best years, with time to spare.' },
  { key: 'hold', label: 'Hold', heading: 'Coming up', blurb: 'Better with more time.' },
  { key: 'gone', label: 'Likely too old', blurb: 'Years past their best. Unlikely to be worth serving, though a taste will tell you.' },
];
export const statusOf = (key) => STATUSES.find((s) => s.key === key);
export const thisYear = () => new Date().getFullYear();

export function windowStatus(w, year = thisYear()) {
  const { drinkFrom: from, drinkTo: to } = w;
  if (!from && !to) return null;
  if (from && year < from) return 'hold';
  if (!to) return 'ready';
  if (year <= to) return to - year <= 1 ? 'soon' : 'ready';
  // Long-lived wines fade slowly, so they get longer before being written off.
  const span = from ? to - from : 0;
  return year - to > Math.max(3, Math.round(span / 2)) ? 'gone' : 'past';
}

export function windowText(w) {
  const { drinkFrom: from, drinkTo: to } = w;
  if (from && to) return from === to ? `${from}` : `${from} to ${to}`;
  return from ? `from ${from}` : to ? `by ${to}` : '';
}

// Bottles at home, grouped by what to do about them.
export function drinkList(wines, year = thisYear()) {
  const home = wines.filter((w) => onHand(w));
  const groups = Object.fromEntries(STATUSES.map((s) => [s.key, []]));
  const unknown = [];
  for (const w of home) (groups[windowStatus(w, year)] || unknown).push(w);
  const by = (k) => (a, b) => (a[k] || 9999) - (b[k] || 9999) || title(a).localeCompare(title(b));
  for (const k of ['soon', 'past', 'ready', 'gone']) groups[k].sort(by('drinkTo'));
  groups.hold.sort(by('drinkFrom'));
  return { groups, unknown };
}
