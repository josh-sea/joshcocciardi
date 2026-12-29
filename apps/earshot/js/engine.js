/* Earshot: levels, questions, scoring and progress. No DOM, no audio.
 *
 * A question carries `events`, the notes to sound: { m: midi, t: start in
 * seconds, d: length, ref: true for the home note that sets the key }.
 */
export const NOTES = ['C', 'D♭', 'D', 'E♭', 'E', 'F', 'G♭', 'G', 'A♭', 'A', 'B♭', 'B'];
const SHARPS = { 1: 'C♯', 3: 'D♯', 6: 'F♯', 8: 'G♯', 10: 'A♯' };
const HOME = 60; // middle C

export const INTERVALS = {
  1: ['Minor 2nd', 'Jaws', 'Für Elise'],
  2: ['Major 2nd', 'Frère Jacques', 'Mary Had a Little Lamb'],
  3: ['Minor 3rd', 'Smoke on the Water', 'Hey Jude'],
  4: ['Major 3rd', 'When the Saints Go Marching In', 'Swing Low, Sweet Chariot'],
  5: ['Perfect 4th', 'Here Comes the Bride', 'Eine kleine Nachtmusik'],
  6: ['Tritone', 'Maria (West Side Story)', ''],
  7: ['Perfect 5th', 'the jump in Twinkle Twinkle', 'The Flintstones'],
  8: ['Minor 6th', '', 'Love Story'],
  9: ['Major 6th', 'My Bonnie', "Nobody Knows the Trouble I've Seen"],
  10: ['Minor 7th', 'Somewhere (West Side Story)', ''],
  11: ['Major 7th', 'Take On Me, the chorus', ''],
  12: ['Octave', 'Over the Rainbow', ''],
};
export const CHORDS = {
  maj: ['Major', [0, 4, 7], 'bright and settled'],
  min: ['Minor', [0, 3, 7], 'darker, still settled'],
  dim: ['Diminished', [0, 3, 6], 'tight and uneasy'],
  aug: ['Augmented', [0, 4, 8], 'dreamy, floating upward'],
  sus2: ['Sus 2', [0, 2, 7], 'open and airy'],
  sus4: ['Sus 4', [0, 5, 7], 'leaning, wants to fall back to major'],
  maj7: ['Major 7', [0, 4, 7, 11], 'warm and wistful'],
  dom7: ['Dominant 7', [0, 4, 7, 10], 'bluesy, wants to move on'],
  min7: ['Minor 7', [0, 3, 7, 10], 'mellow and smoky'],
  hdim: ['Half-dim 7', [0, 3, 6, 10], 'uneasy but soft'],
  dim7: ['Dim 7', [0, 3, 6, 9], 'silent-film suspense'],
};

// Old tunes, all out of copyright, in C. Each entry: semitones above middle C, beats.
const tune = (name, s) => ({ name, notes: s.split(' ').map((x) => x.split(':').map(Number)) });
export const SONGS = [
  tune('Mary Had a Little Lamb', '4:1 2:1 0:1 2:1 4:1 4:1 4:2'),
  tune('Twinkle Twinkle Little Star', '0:1 0:1 7:1 7:1 9:1 9:1 7:2'),
  tune('When the Saints Go Marching In', '0:1 4:1 5:1 7:3 0:1 4:1 5:1 7:3'),
  tune('Frère Jacques', '0:1 2:1 4:1 0:1 0:1 2:1 4:1 0:1'),
  tune('London Bridge', '7:1.5 9:.5 7:1 5:1 4:1 5:1 7:2'),
  tune('Row, Row, Row Your Boat', '0:1.5 0:1.5 0:1 2:.5 4:1.5 4:1 2:.5 4:1 5:.5 7:2'),
  tune('Ode to Joy', '4:1 4:1 5:1 7:1 7:1 5:1 4:1 2:1 0:1 0:1 2:1 4:1 4:1.5 2:.5 2:2'),
  tune('Jingle Bells', '4:1 4:1 4:2 4:1 4:1 4:2 4:1 7:1 0:1.5 2:.5 4:3'),
  tune('Au clair de la lune', '0:1 0:1 0:1 2:1 4:2 2:2 0:1 4:1 2:1 2:1 0:3'),
];

const WHITE = [0, 2, 4, 5, 7, 9, 11], BLACK = [1, 3, 6, 8, 10], ALL = [...Array(12).keys()];
const ONE = [60, 71], LOW = [48, 71], HIGH = [60, 83], WIDE = [48, 83];
const n = (name, pool, range = ONE) => ({ name, pool, range });
const iv = (name, pool, dir = 'up') => ({ name, pool, dir });
const ch = (name, pool, how = 'both', inv = false) => ({ name, pool, how, inv });
const tn = (name, len, scale, more) => ({ name, len, scale, ...more });
const check = (l) => ({ ...l, check: true });
const FIVE = [0, 2, 4, 5, 7], OCT = [...WHITE, 12];

export const TRACKS = {
  notes: {
    name: 'Notes', ask: 'Which note is this?', blurb: 'Hear C, then name the note that follows.',
    levels: [
      n('C or G', [0, 7]), n('C, E and G', [0, 4, 7]), n('Five friendly notes', [0, 2, 4, 7, 9]),
      n('E, F and G', [4, 5, 7]), n('A, B and C', [9, 11, 0]), check(n('Every white key', WHITE)),
      n('Around C', [0, 1, 2]), n('Around E', [3, 4, 5]), n('Around G', [6, 7, 8]), n('Around B', [9, 10, 11]),
      n('Black keys only', BLACK), check(n('All twelve', ALL)),
      n('C, E and G, lower too', [0, 4, 7], LOW), n('C, E and G, higher too', [0, 4, 7], HIGH),
      n('White keys, lower too', WHITE, LOW), n('White keys, higher too', WHITE, HIGH),
      check(n('White keys, three octaves', WHITE, WIDE)), n('Black keys, three octaves', BLACK, WIDE),
      n('All twelve, lower too', ALL, LOW), check(n('All twelve, three octaves', ALL, WIDE)),
    ],
  },
  intervals: {
    name: 'Intervals', ask: 'How far apart are they?', blurb: 'The jumps between notes. This is what lets you work out a song.',
    levels: [
      iv('Step or leap', [2, 7]), iv('Step, leap, octave', [2, 7, 12]), iv('The two 3rds', [3, 4]),
      iv('The two 2nds', [1, 2]), iv('4th or 5th', [5, 7]), check(iv('Going up, the basics', [1, 2, 3, 4, 5, 7, 12])),
      iv('Falling: step, leap, octave', [2, 7, 12], 'down'), iv('Falling 3rds', [3, 4], 'down'), iv('Falling 4th or 5th', [5, 7], 'down'),
      check(iv('Up or down, the basics', [1, 2, 3, 4, 5, 7, 12], 'any')),
      iv('The two 6ths', [8, 9]), iv('The two 7ths', [10, 11]), iv('The tritone', [5, 6, 7]),
      iv('The wide ones', [7, 8, 9, 10, 11, 12]), check(iv('All twelve, going up', ALL.map((x) => x + 1))),
      iv('Together: 3rds', [3, 4], 'both'), iv('Together: 4th, 5th, octave', [5, 7, 12], 'both'),
      iv('Together: the basics', [1, 2, 3, 4, 5, 7, 12], 'both'),
      check(iv('All twelve, any way', ALL.map((x) => x + 1), 'mix')),
    ],
  },
  chords: {
    name: 'Chords', ask: 'What kind of chord?', blurb: 'Several notes at once, and the mood they make.',
    levels: [
      ch('Major or minor', ['maj', 'min']), ch('Major or minor, all at once', ['maj', 'min'], 'block'),
      ch('Minor or diminished', ['min', 'dim']), ch('Major or augmented', ['maj', 'aug']),
      check(ch('The four triads', ['maj', 'min', 'dim', 'aug'])),
      ch('Major or sus 4', ['maj', 'sus4']), ch('The two sus chords', ['sus2', 'sus4']),
      check(ch('Triads and sus chords', ['maj', 'min', 'dim', 'aug', 'sus2', 'sus4'], 'block')),
      ch('Major 7 or dominant 7', ['maj7', 'dom7']), ch('Three common 7ths', ['maj7', 'dom7', 'min7']),
      ch('The two dim 7ths', ['hdim', 'dim7']), check(ch('Every 7th chord', ['maj7', 'dom7', 'min7', 'hdim', 'dim7'])),
      ch('Turned over: major or minor', ['maj', 'min'], 'both', true),
      ch('Turned over: four triads', ['maj', 'min', 'dim', 'aug'], 'both', true),
      check(ch('All eleven', Object.keys(CHORDS), 'block')),
    ],
  },
  tunes: {
    name: 'Tunes', ask: 'Play it back', blurb: 'Hear a phrase, then find it on the keys.',
    levels: [
      tn('Three notes, C D E', 3, [0, 2, 4]), tn('Three notes, C to G', 3, FIVE), tn('Four notes, C to G', 4, FIVE),
      check(tn('Five notes, C to G', 5, FIVE)), { name: 'Songs you know', songs: [0, 1, 2, 3, 4] },
      tn('Leaps: C, E, G, C', 4, [0, 4, 7, 12], { leap: 3 }), tn('Four notes, full octave', 4, OCT),
      tn('Six notes, full octave', 6, OCT), check(tn('Seven notes, full octave', 7, OCT)),
      { name: 'Longer songs', songs: [5, 6, 7, 8] },
      tn('In a minor mood', 5, [0, 2, 3, 5, 7, 8, 11, 12]), tn('Any key, four notes', 4, [...ALL, 12], { leap: 4 }),
      check(tn('Any key, seven notes', 7, [...ALL, 12], { leap: 5 })),
    ],
  },
};
for (const [id, t] of Object.entries(TRACKS)) t.levels.forEach((l, i) => Object.assign(l, { track: id, i }));

export const rounds = (l) => (l.track === 'tunes' ? (l.songs ? l.songs.length : l.check ? 8 : 6) : l.check ? 15 : 10);

export function label(track, item) {
  if (track === 'notes') return { main: NOTES[item], sub: SHARPS[item] || '' };
  if (track === 'intervals') return { main: INTERVALS[item][0], sub: '' };
  return { main: CHORDS[item][0], sub: '' };
}

/* ---------- questions ---------- */
const pick = (list, rng) => list[Math.floor(rng() * list.length)];
const between = (lo, hi, rng) => lo + Math.floor(rng() * (hi - lo + 1));

/** Items you miss come up more; the same answer never comes three times running. */
export function choose(pool, stats = {}, recent = [], rng = Math.random) {
  const [a, b] = recent.slice(-2);
  const open = pool.length > 1 && recent.length > 1 && a === b ? pool.filter((x) => x !== a) : pool;
  const w = open.map((x) => 1 + 3 * (1 - (stats[x]?.ew ?? 0.7)));
  let r = rng() * w.reduce((s, x) => s + x, 0);
  for (let i = 0; i < open.length; i++) if ((r -= w[i]) < 0) return open[i];
  return open[open.length - 1];
}

/** The notes for `item`, on the same footing as question q. Also used to compare a wrong answer. */
export function eventsFor(q, item, ref = q.ref) {
  if (q.track === 'notes') {
    // For a comparison, the picked note nearest the one that sounded.
    const near = [-12, 0, 12].map((o) => q.midi - (q.midi % 12) + item + o).sort((x, y) => Math.abs(x - q.midi) - Math.abs(y - q.midi))[0];
    const m = item === q.item ? q.midi : near;
    return ref ? [{ m: HOME, t: 0, d: 0.8, ref: true }, { m, t: 1, d: 1.8 }] : [{ m, t: 0, d: 1.8 }];
  }
  if (q.track === 'intervals') {
    const other = q.dir === 'down' ? q.root - item : q.root + item;
    if (q.dir === 'both') return [{ m: q.root, t: 0, d: 1.9 }, { m: other, t: 0, d: 1.9 }];
    return [{ m: q.root, t: 0, d: 0.75 }, { m: other, t: 0.75, d: 1.6 }];
  }
  let notes = CHORDS[item][1].map((s) => q.root + s);
  for (let i = 0; i < q.inv; i++) notes = [...notes.slice(1), notes[0] + 12];
  const roll = q.how === 'both' ? notes.map((m, i) => ({ m, t: i * 0.42, d: 0.6 })) : [];
  const t = roll.length ? roll.length * 0.42 + 0.25 : 0;
  return [...roll, ...notes.map((m) => ({ m, t, d: 2 }))];
}

function phrase(level, rng) {
  const { len, scale, leap = 2 } = level;
  for (;;) {
    let i = between(0, Math.min(scale.length - 1, 4), rng);
    const at = [i];
    while (at.length < len) {
      const next = i + between(-leap, leap, rng);
      // No repeats longer than two, and stay on the keyboard.
      if (next < 0 || next >= scale.length || (next === i && at[at.length - 2] === i)) continue;
      at.push(i = next);
    }
    if (new Set(at).size > 1) return at.map((x, k) => [scale[x], k === len - 1 ? 2 : 1]);
  }
}

export function question(level, { stats = {}, recent = [], ref = true, rng = Math.random, turn = 0 } = {}) {
  const { track, pool } = level;
  if (track === 'tunes') {
    const song = level.songs ? SONGS[level.songs[turn % level.songs.length]] : null;
    const notes = song ? song.notes : phrase(level, rng);
    const beat = 0.5;
    const events = [];
    let t = 0;
    for (const [s, b] of notes) { events.push({ m: HOME + s, t, d: b * beat * 1.1 }); t += b * beat; }
    return { track, song: song?.name || '', answer: notes.map(([s]) => s), events, slips: Math.floor(notes.length / 5) };
  }
  const item = choose(pool, stats, recent, rng);
  const q = { track, item, options: [...pool].sort((a, b) => (track === 'chords' ? 0 : a - b)) };
  if (track === 'notes') {
    const all = [];
    for (let m = level.range[0]; m <= level.range[1]; m++) if (m % 12 === item) all.push(m);
    Object.assign(q, { midi: pick(all, rng), ref });
  } else if (track === 'intervals') {
    const dirs = { any: ['up', 'down'], mix: ['up', 'down', 'both'] }[level.dir] || [level.dir];
    q.dir = pick(dirs, rng);
    // One root range for every item, so the register gives nothing away.
    q.root = q.dir === 'down' ? between(64, 76, rng) : between(55, 67, rng);
  } else {
    Object.assign(q, { how: level.how, inv: level.inv && !item.startsWith('sus') ? between(0, 2, rng) : 0, root: between(53, 64, rng) });
  }
  q.events = eventsFor(q, item);
  return q;
}

export function hint(q) {
  if (q.track === 'intervals') {
    const song = q.dir === 'both' ? '' : INTERVALS[q.item][q.dir === 'down' ? 2 : 1];
    return song ? `Think of ${song}.` : '';
  }
  return q.track === 'chords' ? `Listen for: ${CHORDS[q.item][2]}.` : '';
}

/* ---------- progress ---------- */
export const PASS = 0.8;
export const stars = (right, total) => { const s = right / total; return s >= 1 ? 3 : s >= 0.9 ? 2 : s >= PASS ? 1 : 0; };

export const fresh = () => ({ stars: {}, stats: {}, days: {} });
const obj = (x) => (x && typeof x === 'object' && !Array.isArray(x) ? x : {});
export function repair(p) {
  p = obj(p);
  return { stars: obj(p.stars), stats: obj(p.stats), days: obj(p.days) };
}
const starsOf = (p, track, i) => p.stars[track]?.[i] || 0;

/** The next level to play: one past the furthest pass. */
export function frontier(p, track) {
  const { levels } = TRACKS[track];
  for (let i = levels.length - 1; i >= 0; i--) if (starsOf(p, track, i)) return Math.min(i + 1, levels.length - 1);
  return 0;
}
/** Checkpoints are always open: pass one and everything before it opens too. */
export const isOpen = (p, track, i) => i <= frontier(p, track) || !!TRACKS[track].levels[i]?.check;

export function finish(p, level, right, total) {
  const s = stars(right, total), had = starsOf(p, level.track, level.i);
  if (s > had) (p.stars[level.track] ||= {})[level.i] = s;
  return s;
}

/** `ew` leans on recent answers; `mix` counts what an item gets mistaken for. */
export function record(p, track, item, picked) {
  const all = (p.stats[track] ||= {}), s = (all[item] ||= { n: 0, ok: 0, ew: 0.7, mix: {} });
  const ok = item === picked;
  s.n++; if (ok) s.ok++; else s.mix[picked] = (s.mix[picked] || 0) + 1;
  s.ew += 0.2 * ((ok ? 1 : 0) - s.ew);
}

/** A level made of the items you find hardest and what you mix them up with. */
export function weakLevel(p, track) {
  const { levels } = TRACKS[track], stats = p.stats[track] || {};
  if (track === 'tunes') return null;
  const base = levels[frontier(p, track)];
  const seen = [...new Set(levels.flatMap((l) => l.pool))].filter((x) => stats[x]).sort((a, b) => stats[a].ew - stats[b].ew);
  if (seen.length < 3) return null;
  const pool = new Set();
  for (const x of seen.slice(0, 3)) {
    pool.add(x);
    const [worst] = Object.entries(stats[x].mix).sort((a, b) => b[1] - a[1]);
    if (worst) pool.add(seen.find((y) => String(y) === worst[0]) ?? x);
  }
  const { check: _, ...rest } = base;
  return { ...rest, i: -1, name: 'Weak spots', pool: [...pool], range: base.range, dir: base.dir };
}

/* ---------- days ---------- */
export const dayKey = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export function streak(days, goal, today = new Date()) {
  const d = new Date(today.getFullYear(), today.getMonth(), today.getDate(), 12);
  const met = () => (days[dayKey(d)] || 0) >= goal;
  let run = 0;
  if (!met()) d.setDate(d.getDate() - 1); // today is not over yet
  while (met()) { run++; d.setDate(d.getDate() - 1); }
  return run;
}
