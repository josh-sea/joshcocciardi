// Shelf spots and the QR labels that point at them. Pure functions.

// Printed on labels stuck to shelves, so this address must keep working.
export const BASE = 'https://www.joshcocciardi.com/cellar';

export const spotName = (v) => String(v ?? '').toUpperCase().replace(/[^A-Z0-9 -]/g, '').replace(/\s+/g, ' ').trim().slice(0, 12);

export function spotList(v) {
  return [...new Set((Array.isArray(v) ? v : String(v ?? '').split(',')).map(spotName).filter(Boolean))].slice(0, 60);
}

// Enough of the account id to tell one cellar's A1 from another's.
export const ownerTag = (uid) => String(uid || '').slice(0, 8);

export const spotUrl = (spot, uid) => `${BASE}#/spot/${encodeURIComponent(spot)}/${ownerTag(uid)}`;
export const wineUrl = (id) => `${BASE}#/wine/${id}`;

export function spotRange(prefix, from, to) {
  const a = Math.floor(Number(from)), b = Math.floor(Number(to));
  if (!Number.isFinite(a) || !Number.isFinite(b) || a < 0 || b < a) return [];
  return Array.from({ length: Math.min(b - a + 1, 300) }, (_, i) => spotName(`${prefix}${a + i}`));
}

// The in-app route for a scanned code, or null if it is not one of ours.
export function readCode(text) {
  let u;
  try { u = new URL(String(text)); } catch { return null; }
  if (!/^(www\.)?joshcocciardi\.com$/.test(u.hostname) || !/^\/(projects\/)?cellar\/?$/.test(u.pathname)) return null;
  return /^#\/(spot|wine)\/[^/]+(\/[^/]*)?$/.test(u.hash) ? u.hash : null;
}
