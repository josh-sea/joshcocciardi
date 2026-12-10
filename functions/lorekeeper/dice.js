// ---------------------------------------------------------------------------
// Lorekeeper: dice.
//
// Every roll in a game is made here, on the server, with crypto.randomInt.
// The model never rolls and never sees a roll before it happens: it asks the
// engine for a check or an attack, and the engine rolls, records every die in
// the event log, and hands back the result. A roll returns all of its dice,
// what was kept, and the modifier, so the log can show exactly how a total
// was reached and anyone can add it up again.
//
// The random source is a parameter so the tests can rig the dice. The
// default is the only one the functions ever use.
// ---------------------------------------------------------------------------

const crypto = require('crypto');

class DiceError extends Error {}

/* A uniform integer in [1, sides]. */
const cryptoRng = (sides) => crypto.randomInt(1, sides + 1);

/* A rigged source for tests: hands out the given faces in order. Throws if a
   test asks for more dice than it planned, or a face the die cannot show. */
const riggedRng = (faces) => {
  const queue = [...faces];
  const rng = (sides) => {
    if (!queue.length) throw new Error(`rigged dice ran out (wanted a d${sides})`);
    const face = queue.shift();
    if (face < 1 || face > sides) throw new Error(`rigged face ${face} is not on a d${sides}`);
    return face;
  };
  rng.left = () => queue.length;
  return rng;
};

/* A seeded source (mulberry32), for reproducible simulations in tests. */
const seededRng = (seed) => {
  let a = seed >>> 0;
  return (sides) => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    const r = ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    return 1 + Math.floor(r * sides);
  };
};

const ALLOWED_SIDES = new Set([2, 4, 6, 8, 10, 12, 20, 100]);
const MAX_DICE = 40;
const MAX_MOD = 100;

/* Parses "2d6+3", "1d20", "d8-1", "4d6kh3" or a flat number like "5".
   Returns { count, sides, mod, keepHighest }. Rejects anything outside a
   plain table's dice so a confused request cannot roll 1000d1000. */
const parse = (notation) => {
  if (typeof notation === 'number' && Number.isInteger(notation)) {
    return { count: 0, sides: 0, mod: notation, keepHighest: null };
  }
  const s = String(notation || '').replace(/\s+/g, '').toLowerCase();
  if (/^[+-]?\d+$/.test(s)) {
    const mod = Number(s);
    if (Math.abs(mod) > MAX_MOD) throw new DiceError(`Modifier ${mod} is out of range.`);
    return { count: 0, sides: 0, mod, keepHighest: null };
  }
  const m = s.match(/^(\d*)d(\d+)(?:kh(\d+))?([+-]\d+)?$/);
  if (!m) throw new DiceError(`"${notation}" is not dice notation (try 2d6+3).`);
  const count = m[1] === '' ? 1 : Number(m[1]);
  const sides = Number(m[2]);
  const keepHighest = m[3] ? Number(m[3]) : null;
  const mod = m[4] ? Number(m[4]) : 0;
  if (!ALLOWED_SIDES.has(sides)) throw new DiceError(`There is no d${sides}.`);
  if (count < 1 || count > MAX_DICE) throw new DiceError(`${count} dice is out of range (1 to ${MAX_DICE}).`);
  if (keepHighest !== null && (keepHighest < 1 || keepHighest > count)) throw new DiceError('Cannot keep more dice than were rolled.');
  if (Math.abs(mod) > MAX_MOD) throw new DiceError(`Modifier ${mod} is out of range.`);
  return { count, sides, mod, keepHighest };
};

const fmtMod = (n) => (n === 0 ? '' : n > 0 ? `+${n}` : `${n}`);

const notationOf = ({ count, sides, mod, keepHighest }) =>
  count ? `${count}d${sides}${keepHighest ? `kh${keepHighest}` : ''}${fmtMod(mod)}` : `${mod}`;

/* Rolls notation. `extraDice` adds dice of the same size (a critical hit
   doubles the dice, not the modifier). Never returns below `min` (damage
   from a hit is at least 0; 5e has no negative damage). */
const roll = (notation, rng = cryptoRng, { extraDice = 0, min = null } = {}) => {
  const p = parse(notation);
  const count = p.count + (p.count ? extraDice : 0);
  const rolls = [];
  for (let i = 0; i < count; i++) rolls.push(rng(p.sides));
  let kept = rolls;
  if (p.keepHighest) kept = [...rolls].sort((a, b) => b - a).slice(0, p.keepHighest);
  let total = kept.reduce((a, b) => a + b, 0) + p.mod;
  if (min !== null && total < min) total = min;
  return {
    notation: notationOf({ ...p, count }),
    sides: p.sides,
    rolls,
    kept: p.keepHighest ? kept : undefined,
    mod: p.mod,
    total,
  };
};

/* One d20 with advantage, disadvantage or neither. Both dice are kept in the
   record. Advantage and disadvantage cancel, however many of each. */
const d20 = (rng = cryptoRng, adv = 'none') => {
  if (adv === 'advantage' || adv === 'disadvantage') {
    const a = rng(20);
    const b = rng(20);
    const natural = adv === 'advantage' ? Math.max(a, b) : Math.min(a, b);
    return { rolls: [a, b], adv, natural };
  }
  const n = rng(20);
  return { rolls: [n], adv: 'none', natural: n };
};

/* Folds a list of advantage sources into one state, as the rules do: any
   advantage plus any disadvantage is a straight roll. */
const combineAdv = (sources) => {
  const hasAdv = sources.includes('advantage');
  const hasDis = sources.includes('disadvantage');
  if (hasAdv && hasDis) return 'none';
  if (hasAdv) return 'advantage';
  if (hasDis) return 'disadvantage';
  return 'none';
};

/* The most a notation can roll and the least, for sanity checks. */
const range = (notation) => {
  const p = parse(notation);
  const n = p.keepHighest || p.count;
  return { min: n + p.mod, max: n * p.sides + p.mod };
};

module.exports = { DiceError, cryptoRng, riggedRng, seededRng, parse, roll, d20, combineAdv, range, fmtMod };
