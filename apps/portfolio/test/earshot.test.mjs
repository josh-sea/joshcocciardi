/* Earshot: levels, questions, progress, and whether the notes are in tune.
 *
 * Run: node apps/portfolio/test/earshot.test.mjs
 */
import * as E from '../../earshot/js/engine.js';
import { render, freq, VOICES } from '../../earshot/js/synth.js';

let failures = 0, passes = 0;
const ok = (name, cond, extra) => {
  if (cond) { passes++; console.log(`  ok   ${name}`); }
  else { failures++; console.log(`  FAIL ${name}${extra !== undefined ? ' : ' + JSON.stringify(extra) : ''}`); }
};
const seeded = (s) => () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646;
const every = (track, f, times = 60) => {
  const rng = seeded(7);
  return E.TRACKS[track].levels.every((l) => Array.from({ length: times }, (_, turn) => E.question(l, { rng, turn })).every((q) => f(q, l)));
};

console.log('\nquestions');
{
  ok('the answer is always on offer', ['notes', 'intervals', 'chords'].every((t) => every(t, (q) => q.options.includes(q.item))));
  ok('notes: what sounds is what is asked', every('notes', (q, l) => q.events.at(-1).m % 12 === q.item && q.events.at(-1).m >= l.range[0] && q.events.at(-1).m <= l.range[1]));
  ok('notes: C comes first, and can be left out', every('notes', (q) => q.events[0].m === 60 && q.events[0].ref)
    && E.question(E.TRACKS.notes.levels[0], { ref: false }).events.length === 1);
  ok('intervals: the gap is what is asked', every('intervals', (q) => {
    const gap = q.events[1].m - q.events[0].m;
    return gap === (q.dir === 'down' ? -q.item : q.item) && (q.dir === 'both') === (q.events[1].t === 0);
  }));
  ok('chords: right notes, whichever is lowest', every('chords', (q) => {
    const last = Math.max(...q.events.map((e) => e.t));
    const got = q.events.filter((e) => e.t === last).map((e) => (e.m - q.root) % 12).sort((a, b) => a - b);
    return got.join() === E.CHORDS[q.item][1].join();
  }));
  ok('everything stays where a phone speaker can reach', Object.keys(E.TRACKS).every((t) => every(t, (q) => q.events.every((e) => e.m >= 48 && e.m <= 88))));
  ok('tunes fit the thirteen keys', every('tunes', (q) => q.answer.every((s) => s >= 0 && s <= 12) && q.answer.length === q.events.length));
  ok('song levels play each song once', new Set(E.TRACKS.tunes.levels[4].songs.map((_, turn) => E.question(E.TRACKS.tunes.levels[4], { turn }).song)).size === E.rounds(E.TRACKS.tunes.levels[4]));
}

console.log('\ncomparing a wrong answer');
{
  const q = { track: 'notes', item: 0, midi: 72, ref: false };
  ok('uses the nearest note: B just under a high C', E.eventsFor(q, 11)[0].m === 71);
  ok('the right answer is the note that sounded', E.eventsFor(q, 0)[0].m === 72);
  ok('interval keeps its first note', E.eventsFor({ track: 'intervals', root: 60, dir: 'up' }, 7)[0].m === 60);
}

console.log('\nchoosing');
{
  const rng = seeded(3), count = { a: 0, b: 0 };
  for (let i = 0; i < 4000; i++) count[E.choose(['a', 'b'], { a: { ew: 0 }, b: { ew: 1 } }, [], rng)]++;
  ok('missed items come up about four times as often', count.a / count.b > 3.4 && count.a / count.b < 4.6, count);
  ok('never three in a row', Array.from({ length: 200 }, () => E.choose(['a', 'b'], {}, ['a', 'a'], rng)).every((x) => x === 'b'));
}

console.log('\nprogress');
{
  const p = E.fresh(), L = E.TRACKS.notes.levels, cp = L.findIndex((l) => l.check);
  ok('starts with level one and the checkpoints', E.isOpen(p, 'notes', 0) && !E.isOpen(p, 'notes', 1) && E.isOpen(p, 'notes', cp));
  ok('7 of 10 does not pass', E.finish(p, L[0], 7, 10) === 0 && !E.isOpen(p, 'notes', 1));
  ok('8 of 10 does', E.finish(p, L[0], 8, 10) === 1 && E.isOpen(p, 'notes', 1));
  E.finish(p, L[0], 10, 10); E.finish(p, L[0], 8, 10);
  ok('best stars are kept', p.stars.notes[0] === 3);
  E.finish(p, L[cp], 15, 15);
  ok('a checkpoint opens everything before it', [...Array(cp + 2).keys()].every((i) => E.isOpen(p, 'notes', i)) && !E.isOpen(p, 'notes', cp + 2));
  E.finish(p, L.at(-1), 15, 15);
  ok('finishing the last level is fine', E.frontier(p, 'notes') === L.length - 1);
  ok('junk in storage is survivable', E.frontier(E.repair({ stars: 4, stats: null, days: [] }), 'notes') === 0 && E.frontier(E.repair(null), 'tunes') === 0);
}

console.log('\nweak spots');
{
  const p = E.fresh();
  ok('needs something to go on', E.weakLevel(p, 'notes') === null && E.weakLevel(p, 'tunes') === null);
  for (const x of [0, 2, 4, 7, 9]) for (let i = 0; i < 5; i++) E.record(p, 'notes', x, x);
  for (let i = 0; i < 5; i++) E.record(p, 'notes', 9, 7);
  const w = E.weakLevel(p, 'notes');
  ok('holds the hard one and what it is mistaken for', w.pool.includes(9) && w.pool.includes(7) && w.i === -1, w);
  ok('its questions work', E.question(w).options.length === w.pool.length);
  const c = E.fresh();
  for (const x of ['maj', 'min', 'dim']) E.record(c, 'chords', x, 'maj');
  ok('works for chords', E.weakLevel(c, 'chords').pool.length === 3);
}

console.log('\nstreak');
{
  const now = new Date(2026, 2, 9, 0, 30); // the day after US clocks change
  const days = { '2026-03-06': 5, '2026-03-07': 20, '2026-03-08': 25 };
  ok('today still open does not break it', E.streak(days, 20, now) === 2);
  ok('today counts once the goal is met', E.streak({ ...days, '2026-03-09': 20 }, 20, now) === 3);
  ok('a missed day ends it', E.streak({ '2026-03-07': 20 }, 20, now) === 0);
}

console.log('\ntuning');
{
  // How strongly a frequency is present.
  const power = (x, f, rate) => {
    let re = 0, im = 0;
    for (let i = 0; i < x.length; i++) { re += x[i] * Math.cos((2 * Math.PI * f * i) / rate); im += x[i] * Math.sin((2 * Math.PI * f * i) / rate); }
    return Math.hypot(re, im);
  };
  const rate = 22050;
  for (const v of Object.keys(VOICES)) {
    const off = [48, 60, 69, 83].map((m) => {
      const x = render(m, v, rate, 1);
      let best = 0, top = -1;
      for (let c = -30; c <= 30; c += 2) { const p = power(x, freq(m) * 2 ** (c / 1200), rate); if (p > top) { top = p; best = c; } }
      return best;
    });
    ok(`${v} is within 2 cents`, off.every((c) => Math.abs(c) <= 2), off);
    ok(`${v} never clips`, render(60, v, rate, 1).every((s) => Math.abs(s) <= 1));
  }
}

console.log(`\n${passes} passed, ${failures} failed`);
process.exit(failures ? 1 : 0);
