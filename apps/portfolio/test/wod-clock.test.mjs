/* WOD Clock: the timing engine.
 *
 * Run: node apps/portfolio/test/wod-clock.test.mjs
 */
import * as E from '../../wod-clock/js/engine.js';

let failures = 0, passes = 0;
const ok = (name, cond, extra) => {
  if (cond) { passes++; console.log(`  ok   ${name}`); }
  else { failures++; console.log(`  FAIL ${name}${extra !== undefined ? ' : ' + JSON.stringify(extra) : ''}`); }
};
const shape = (p) => p.segs.map((s) => `${s.kind[0]}${s.ms / 1000}`).join(' ');
const types = (list) => list.map((c) => (c.type === 'tick' ? c.n : c.type)).join(' ');

console.log('\nEMOM');
{
  const p = E.compile({ mode: 'emom', every: 120, rounds: 5 });
  ok('E2MOM x 5 is ten minutes', p.total === 600000 && p.segs.length === 5);
  const a = E.at(p, 121000);
  ok('round 2 counts down from 2:00', a.seg.round === 2 && a.secs === 119, a);
  ok('the boundary belongs to the new round', E.at(p, 120000).seg.round === 2 && E.at(p, 119999).secs === 1);
  ok('done at the end', E.at(p, 600000).phase === 'done' && E.at(p, 599999).phase === 'work');
  const up = E.compile({ mode: 'emom', every: 60, rounds: 3, dir: 'up' });
  ok('can count up inside each round', E.at(up, 65000).secs === 5);
}

console.log('\nEMOM until stopped');
{
  const p = E.compile({ mode: 'emom', every: 60, rounds: 0, moves: 'Row\n\n Burpees ' });
  ok('never ends', p.total === Infinity && E.at(p, 1e8).phase === 'work');
  const a = E.at(p, 6 * 60000 + 1000);
  ok('keeps counting rounds', a.seg.round === 7, a.seg);
  ok('movements rotate', a.seg.label === 'Row' && E.at(p, 7 * 60000).seg.label === 'Burpees');
  ok('rounds finished', E.workDone(p, 6 * 60000 + 1000) === 6);
  ok('cues work far into a loop', types(E.cues(p, 41 * 60000 - 3500, 41 * 60000)) === '3 2 1 start');
}

console.log('\ntimers');
{
  const down = E.compile({ mode: 'timer', dir: 'down', secs: 720 });
  ok('12:00 down', E.at(down, 0).secs === 720 && E.at(down, 1000).secs === 719);
  const up = E.compile({ mode: 'timer', dir: 'up', secs: 720 });
  ok('12:00 up stops at 12:00', E.at(up, 61500).secs === 61 && E.at(up, 720000).phase === 'done' && E.at(up, 720000).secs === 720);
  const open = E.compile({ mode: 'timer', dir: 'up', secs: 0 });
  ok('stopwatch runs on', open.total === Infinity && E.at(open, 4000000).secs === 4000);
  ok('stopwatch cues are only the start', types(E.cues(open, -1, 5e6)) === 'start');
  ok('stopwatch skip stays put', E.skipNext(open, 5000) === 5000);
  ok('a countdown always has a length', E.normalize({ mode: 'timer', dir: 'down', secs: 0 }).secs > 0);
  ok('halfway is called', types(E.cues(down, 1, 400000)) === 'half');
}

console.log('\nHIIT');
{
  const t = { mode: 'hiit', work: 20, rest: 10, rounds: 8, sets: 1 };
  ok('Tabata is four minutes', E.compile({ ...t, skipLast: false }).total === 240000);
  ok('last rest can be dropped', E.compile({ ...t, skipLast: true }).total === 230000);
  const s = E.compile({ ...t, rounds: 2, sets: 2, setRest: 60, skipLast: true });
  ok('set rest replaces the last rest of a set', shape(s) === 'w20 r10 w20 r60 w20 r10 w20', shape(s));
  ok('no rest means no rest segments', shape(E.compile({ ...t, rest: 0, rounds: 2 })) === 'w20 w20');
}

console.log('\ncustom');
{
  const b = [{ type: 'down', secs: 300 }, { type: 'rest', secs: 180 }];
  const twice = E.compile({ mode: 'custom', blocks: [...b, ...b], repeat: 1 });
  const rep = E.compile({ mode: 'custom', blocks: b, repeat: 2 });
  ok('5 on, 3 off, twice', shape(rep) === 'w300 r180 w300 r180' && shape(twice) === shape(rep));
  ok('both ways of writing it number rounds the same', [twice, rep].every((p) => p.segs.map((s) => `${s.round}/${s.of}`).join() === '1/2,1/2,2/2,2/2'));
  const mix = E.compile({ mode: 'custom', repeat: 1, blocks: [{ type: 'emom', every: 60, rounds: 2 }, { type: 'rest', secs: 60 }, { type: 'up', secs: 90 }] });
  ok('EMOM inside a program', shape(mix) === 'w60 w60 r60 w90' && mix.segs[1].round === 2 && mix.segs[3].set === 2);
  ok('count-up block counts up', E.at(mix, 185000).secs === 5);
}

console.log('\ncues');
{
  const p = E.compile({ mode: 'hiit', work: 40, rest: 20, rounds: 2, skipLast: true }, 10);
  ok('whole workout', types(E.cues(p, -10001, p.total)) === '3 2 1 start ten 3 2 1 start 3 2 1 start ten 3 2 1 finish', types(E.cues(p, -10001, p.total)));
  // Ticking in uneven steps must fire each cue exactly once.
  const all = [];
  for (let a = -10001, step = 37; a < p.total; step = (step * 7) % 211 + 13) { all.push(...E.cues(p, a, a + step)); a += step; }
  ok('no cue is lost or doubled across ticks', types(all) === types(E.cues(p, -10001, p.total)));
  ok('no lead-in still starts', types(E.cues(E.compile({ mode: 'emom' }, 0), -1, 10)) === 'start');
}

console.log('\nskipping');
{
  const p = E.compile({ mode: 'emom', every: 60, rounds: 3 }, 10);
  ok('next', E.skipNext(p, -5000) === 0 && E.skipNext(p, 5000) === 60000 && E.skipNext(p, 170000) === 180000);
  ok('back restarts, then goes back', E.skipBack(p, 90000) === 60000 && E.skipBack(p, 61000) === 0);
}

console.log('\nbad input and names');
{
  const c = E.normalize({ mode: 'custom', blocks: [{ type: 'nope', secs: 'x' }, null], repeat: -4 });
  ok('junk becomes something runnable', c.blocks.length === 2 && c.blocks[0].secs === 300 && c.repeat === 1, c);
  ok('no config at all', E.compile(undefined).total === 600000);
  ok('clamped', E.normalize({ mode: 'emom', every: 1, rounds: 9999 }).every === 5 && E.normalize({ mode: 'emom', rounds: 9999 }).rounds === 200);
  ok('names', E.emomName(60) === 'EMOM' && E.emomName(180) === 'E3MOM' && E.emomName(90) === 'E1.5MOM' && E.emomName(45) === 'Every 0:45');
  ok('fmt', E.fmt(720) === '12:00' && E.fmt(3723) === '1:02:03' && E.fmt(9) === '0:09');
  ok('benchmarks all compile', E.BENCHMARKS.every((b) => E.compile(b.config).segs.length > 0));
  const fgb = E.compile(E.BENCHMARKS.find((b) => b.name === 'Fight Gone Bad').config);
  ok('Fight Gone Bad is 17 minutes', fgb.total === 17 * 60000);
}

console.log(`\n${passes} passed, ${failures} failed`);
process.exit(failures ? 1 : 0);
