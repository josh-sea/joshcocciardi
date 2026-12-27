/* WOD Clock: the timing engine. Pure, no DOM.
 *
 * A config is what the person set up. compile() turns it into a plan: a flat
 * list of segments with start times. Everything on screen is then a function
 * of one number, the position in ms. Below zero is the lead-in. Because the
 * position comes from wall-clock timestamps, a phone that sleeps or a tab
 * that is throttled is still on the right second when it wakes.
 */

export const LIMITS = { secs: [5, 5 * 3600], rounds: [1, 200], sets: [1, 50], blocks: 40 };

const clamp = (v, lo, hi, dflt) => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : dflt;
};
const secs = (v, dflt) => clamp(v, ...LIMITS.secs, dflt);
// Zero is allowed: it means "no rest" or "no limit".
const secs0 = (v, dflt) => (Number(v) === 0 ? 0 : secs(v, dflt));
const text = (v, max) => String(v ?? '').slice(0, max);
const dir = (v, dflt) => (v === 'up' || v === 'down' ? v : dflt);

export const DEFAULTS = {
  emom: { mode: 'emom', every: 60, rounds: 10, dir: 'down', moves: '' },
  timer: { mode: 'timer', dir: 'down', secs: 720 },
  hiit: { mode: 'hiit', work: 40, rest: 20, rounds: 8, sets: 1, setRest: 60, skipLast: true, moves: '' },
  custom: {
    mode: 'custom',
    blocks: [{ type: 'down', secs: 300, label: '' }, { type: 'rest', secs: 180, label: '' }],
    repeat: 2,
    skipLast: false,
  },
};

export const BLOCK_DEFAULTS = {
  down: { type: 'down', secs: 300, label: '' },
  up: { type: 'up', secs: 300, label: '' },
  rest: { type: 'rest', secs: 180, label: '' },
  emom: { type: 'emom', every: 60, rounds: 5, label: '' },
  hiit: { type: 'hiit', work: 20, rest: 10, rounds: 8, label: '' },
};

function normalizeBlock(b) {
  const type = BLOCK_DEFAULTS[b?.type] ? b.type : 'down';
  const d = BLOCK_DEFAULTS[type];
  const label = text(b?.label, 60);
  if (type === 'emom') return { type, every: secs(b.every, d.every), rounds: clamp(b.rounds, ...LIMITS.rounds, d.rounds), label };
  if (type === 'hiit') {
    return { type, work: secs(b.work, d.work), rest: secs0(b.rest, d.rest), rounds: clamp(b.rounds, ...LIMITS.rounds, d.rounds), label };
  }
  return { type, secs: secs(b?.secs, d.secs), label };
}

/** Any object in, a safe config out. Saved data and form input both pass here. */
export function normalize(cfg) {
  const mode = DEFAULTS[cfg?.mode] ? cfg.mode : 'emom';
  const d = DEFAULTS[mode];
  const c = { ...d, ...cfg };
  if (mode === 'emom') {
    return {
      mode, every: secs(c.every, d.every), dir: dir(c.dir, d.dir), moves: text(c.moves, 600),
      rounds: Number(c.rounds) === 0 ? 0 : clamp(c.rounds, ...LIMITS.rounds, d.rounds),
    };
  }
  if (mode === 'timer') {
    const way = dir(c.dir, d.dir);
    const s = secs0(c.secs, d.secs);
    return { mode, dir: way, secs: way === 'down' && s === 0 ? d.secs : s }; // a countdown needs a length
  }
  if (mode === 'hiit') {
    return {
      mode, work: secs(c.work, d.work), rest: secs0(c.rest, d.rest),
      rounds: clamp(c.rounds, ...LIMITS.rounds, d.rounds), sets: clamp(c.sets, ...LIMITS.sets, d.sets),
      setRest: secs0(c.setRest, d.setRest), skipLast: !!c.skipLast, moves: text(c.moves, 600),
    };
  }
  const blocks = (Array.isArray(c.blocks) ? c.blocks : []).slice(0, LIMITS.blocks).map(normalizeBlock);
  return {
    mode, blocks: blocks.length ? blocks : [{ ...BLOCK_DEFAULTS.down }],
    repeat: clamp(c.repeat, ...LIMITS.sets, 1), skipLast: !!c.skipLast,
  };
}

const moveList = (s) => s.split('\n').map((x) => x.trim()).filter(Boolean);

/**
 * plan = { segs, starts, total, loop, tally, prep }
 * seg  = { kind: work|rest, ms, dir, label, round, of, set, sets, unit, half }
 * total is Infinity for a clock that runs until stopped. With loop, segs is
 * one cycle that repeats and round numbers carry on counting.
 */
export function compile(config, prepSecs = 10) {
  const c = normalize(config);
  const segs = [];
  let loop = false;
  const add = (kind, s, extra) => {
    if (s > 0) segs.push({ kind, ms: s * 1000, dir: 'down', label: '', round: 0, of: 0, set: 0, sets: 0, unit: 'Set', ...extra });
  };

  if (c.mode === 'emom') {
    const moves = moveList(c.moves);
    loop = c.rounds === 0;
    const n = loop ? Math.max(1, moves.length) : c.rounds;
    for (let i = 0; i < n; i++) {
      add('work', c.every, { dir: c.dir, label: moves.length ? moves[i % moves.length] : '', round: i + 1, of: c.rounds });
    }
  } else if (c.mode === 'timer') {
    segs.push({ kind: 'work', ms: c.secs ? c.secs * 1000 : Infinity, dir: c.dir, label: '', round: 0, of: 0, set: 0, sets: 0, half: true });
  } else if (c.mode === 'hiit') {
    const moves = moveList(c.moves);
    for (let s = 1; s <= c.sets; s++) {
      for (let r = 1; r <= c.rounds; r++) {
        const at = { round: r, of: c.rounds, set: c.sets > 1 ? s : 0, sets: c.sets > 1 ? c.sets : 0 };
        add('work', c.work, { ...at, label: moves.length ? moves[(r - 1) % moves.length] : '' });
        const betweenSets = r === c.rounds && s < c.sets;
        add('rest', betweenSets ? c.setRest : c.rest, { ...at, label: betweenSets ? 'Rest between sets' : '' });
      }
    }
  } else {
    // Working blocks are numbered straight through, so five on, three off
    // written twice and written once with a repeat both read "Round 1 of 2".
    const perPass = c.blocks.filter((b) => b.type !== 'rest').length;
    const parts = perPass * c.repeat;
    const nested = c.blocks.some((b) => b.type === 'emom' || b.type === 'hiit');
    let part = 0;
    for (let pass = 0; pass < c.repeat; pass++) {
      for (const b of c.blocks) {
        if (b.type !== 'rest') part++;
        const outer = nested ? { set: part, sets: parts, unit: 'Part' } : { round: part, of: parts };
        if (b.type === 'emom') {
          for (let r = 1; r <= b.rounds; r++) add('work', b.every, { ...outer, round: r, of: b.rounds, label: b.label });
        } else if (b.type === 'hiit') {
          for (let r = 1; r <= b.rounds; r++) {
            add('work', b.work, { ...outer, round: r, of: b.rounds, label: b.label });
            add('rest', b.rest, { ...outer, round: r, of: b.rounds });
          }
        } else if (b.type === 'rest') add('rest', b.secs, { ...outer, label: b.label });
        else add('work', b.secs, { ...outer, dir: b.type, label: b.label, half: true });
      }
    }
  }

  if (c.skipLast) while (segs.length > 1 && segs.at(-1).kind === 'rest') segs.pop();

  const starts = [];
  let cycle = 0;
  for (const s of segs) { starts.push(cycle); cycle += s.ms; }
  return {
    config: c, segs, starts, cycle, loop,
    total: loop ? Infinity : cycle,
    tally: c.mode === 'timer',
    prep: Math.max(0, prepSecs) * 1000,
  };
}

/** The nth segment played, counting through loops. */
export function segment(plan, i) {
  const n = plan.segs.length;
  if (i < 0 || (!plan.loop && i >= n)) return null;
  const lap = Math.floor(i / n);
  const s = plan.segs[i % n];
  const start = plan.starts[i % n] + lap * (plan.loop ? plan.cycle : 0);
  return { ...s, round: plan.loop ? i + 1 : s.round, index: i, start, end: start + s.ms };
}

export function indexAt(plan, pos) {
  if (pos < 0) return -1;
  const n = plan.segs.length;
  const lap = plan.loop ? Math.floor(pos / plan.cycle) : 0;
  const into = pos - lap * (plan.loop ? plan.cycle : 0);
  let lo = 0, hi = n - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (plan.starts[mid] <= into) lo = mid; else hi = mid - 1;
  }
  return lap * n + lo;
}

/** Everything the screen needs at a position. */
export function at(plan, pos) {
  if (pos < 0) return { phase: 'prep', secs: Math.ceil(-pos / 1000), progress: plan.prep ? 1 + pos / plan.prep : 1, seg: null, next: segment(plan, 0) };
  if (pos >= plan.total) {
    const seg = segment(plan, plan.segs.length - 1);
    return { phase: 'done', secs: Math.round(plan.total / 1000), progress: 1, seg, next: null };
  }
  const seg = segment(plan, indexAt(plan, pos));
  const into = pos - seg.start;
  return {
    phase: seg.kind,
    secs: seg.dir === 'up' ? Math.floor(into / 1000) : Math.ceil((seg.end - pos) / 1000),
    progress: seg.ms === Infinity ? 0 : into / seg.ms,
    seg,
    next: segment(plan, seg.index + 1),
  };
}

/** Sounds due in (from, to], in order. */
export function cues(plan, from, to) {
  const out = [];
  const push = (t, type, extra) => { if (t > from && t <= to) out.push({ t, type, ...extra }); };
  if (from < 0) for (const n of [3, 2, 1]) if (n * 1000 <= plan.prep) push(-n * 1000, 'tick', { n });
  if (to >= 0) {
    for (let i = Math.max(0, indexAt(plan, Math.max(0, from))); ; i++) {
      const s = segment(plan, i);
      if (!s || s.start > to) break;
      push(s.start, 'start', { seg: s });
      if (s.ms === Infinity) break;
      if (s.half && s.ms >= 120000) push(s.start + s.ms / 2, 'half');
      if (s.ms >= 30000) push(s.end - 10000, 'ten');
      for (const n of [3, 2, 1]) if (s.ms > n * 1000) push(s.end - n * 1000, 'tick', { n });
    }
    if (plan.total !== Infinity) push(plan.total, 'finish');
  }
  return out.sort((a, b) => a.t - b.t);
}

export function skipNext(plan, pos) {
  if (pos < 0) return 0;
  const s = segment(plan, indexAt(plan, pos) + 1);
  return s ? s.start : plan.total === Infinity ? pos : plan.total;
}

/** Back to the start of this segment, or the one before if it only just began. */
export function skipBack(plan, pos) {
  const i = indexAt(plan, Math.min(pos, plan.total - 1));
  if (i < 0) return -plan.prep;
  const s = segment(plan, i);
  if (pos - s.start > 3000 || i === 0) return s.start;
  return segment(plan, i - 1).start;
}

/** Working segments finished by a position. */
export function workDone(plan, pos) {
  if (pos <= 0) return 0;
  if (plan.segs.length === 1 && plan.segs[0].ms === Infinity) return 0;
  const works = (list) => list.filter((s) => s.kind === 'work').length;
  if (pos >= plan.total) return works(plan.segs);
  const i = indexAt(plan, pos);
  const n = plan.segs.length;
  return Math.floor(i / n) * works(plan.segs) + works(plan.segs.slice(0, i % n));
}

export function workTotal(plan) {
  return plan.loop ? 0 : plan.segs.filter((s) => s.kind === 'work').length;
}

export function fmt(totalSecs) {
  const s = Math.max(0, Math.round(totalSecs));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60);
  const p = (n) => String(n).padStart(2, '0');
  return h ? `${h}:${p(m)}:${p(s % 60)}` : `${m}:${p(s % 60)}`;
}

/** E2MOM and friends: the name a coach would write on the board. */
export function emomName(every) {
  if (every === 60) return 'EMOM';
  if (every % 60 === 0) return `E${every / 60}MOM`;
  if (every % 30 === 0 && every > 60) return `E${every / 60}MOM`;
  return `Every ${fmt(every)}`;
}

export function describe(config) {
  const c = normalize(config);
  if (c.mode === 'emom') return `${emomName(c.every)} ${c.rounds ? `x ${c.rounds}` : 'until stopped'}`;
  if (c.mode === 'timer') return c.secs ? `${fmt(c.secs)} count ${c.dir}` : 'Stopwatch';
  if (c.mode === 'hiit') return `${fmt(c.work)} on, ${c.rest ? `${fmt(c.rest)} off` : 'no rest'} x ${c.rounds}${c.sets > 1 ? `, ${c.sets} sets` : ''}`;
  const one = c.blocks.map((b) => {
    if (b.type === 'emom') return `${emomName(b.every)} x ${b.rounds}`;
    if (b.type === 'hiit') return `${b.work}/${b.rest} x ${b.rounds}`;
    return b.type === 'rest' ? `rest ${fmt(b.secs)}` : fmt(b.secs);
  });
  const shown = one.length > 5 ? `${one.slice(0, 5).join(', ')} and ${one.length - 5} more` : one.join(', ');
  return c.repeat > 1 ? `(${shown}) x ${c.repeat}` : shown;
}

const work = (label) => ({ type: 'down', secs: 60, label });
export const BENCHMARKS = [
  { name: 'Tabata', about: '20 seconds on, 10 off, 8 rounds', config: { mode: 'hiit', work: 20, rest: 10, rounds: 8, sets: 1, skipLast: false } },
  { name: 'Cindy', about: 'AMRAP 20: 5 pull-ups, 10 push-ups, 15 squats', config: { mode: 'timer', dir: 'down', secs: 1200 } },
  { name: 'Chelsea', about: 'EMOM 30: 5 pull-ups, 10 push-ups, 15 squats', config: { mode: 'emom', every: 60, rounds: 30 } },
  {
    name: 'Fight Gone Bad', about: '3 rounds, 5 stations, a minute each, a minute off',
    config: {
      mode: 'custom', repeat: 3, skipLast: true,
      blocks: [work('Wall balls'), work('Sumo deadlift high pull'), work('Box jumps'), work('Push press'), work('Row'), { type: 'rest', secs: 60, label: '' }],
    },
  },
  { name: 'Death by', about: 'EMOM until you miss: 1 rep, then 2, then 3', config: { mode: 'emom', every: 60, rounds: 0 } },
  { name: 'For time', about: 'Counts up with no cap. Fran, Grace, Murph', config: { mode: 'timer', dir: 'up', secs: 0 } },
];
