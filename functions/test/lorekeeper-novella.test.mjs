// Lorekeeper's novella: which turns make a chapter, what the writer is shown
// (and never shown), reading its answer, and the files the page saves. A fake
// client stands in for the Claude API. No install, no network.
//
//   node functions/test/lorekeeper-novella.test.mjs
//   node functions/test/lorekeeper-novella.test.mjs --epub out.epub   save a sample

import { createRequire } from 'module';
import fs from 'fs';
import * as Book from '../../apps/lorekeeper/js/book.js';

const require = createRequire(import.meta.url);
const N = require('../lorekeeper/novella');

let failures = 0, passes = 0;
const ok = (name, cond, extra = '') => {
  if (cond) { passes++; console.log(`  ok   ${name}`); }
  else { failures++; console.log(`  FAIL ${name}${extra ? ` (${extra})` : ''}`); }
};

const T0 = 1_700_000_000_000;
const log = () => {
  const ev = [];
  let at = T0;
  const add = (type, summary, data = {}) => ev.push({ seq: ev.length + 1, type, summary, data, at });
  return {
    ev, add,
    wait: (ms) => { at += ms; },
    turn: (say, told, mid = []) => {
      at += 60_000;
      add('say', `Bram: ${say}`, { text: say });
      for (const [t, s, d] of mid) add(t, s, d);
      add('narration', told.slice(0, 280), { text: told, model: 'm' });
    },
  };
};

console.log('what the writer reads:');
{
  const l = log();
  l.add('session', 'Session zero: the Dungeon Master sets the scene.');
  l.add('fact', 'The DM notes a secret about something (sealed).', { sealed: 'abc' });
  l.add('narration', 'x', { text: '(The DM was interrupted: boom)', model: null });
  l.turn('I swing at the goblin', 'Your blade bites.', [['step', 'Bram walks from C4 to D4'], ['attack', 'Bram hits Goblin for 9'], ['gold', 'Bram gains 5 gp'], ['turn', "Round 1: Goblin's turn"]]);
  const s = N.nextSpan(l.ev);
  ok('what the player typed', s.log.includes('PLAYER Bram: I swing at the goblin'));
  ok('what the engine decided', s.log.includes('RESULT: Bram hits Goblin for 9'));
  ok('what the DM narrated', s.log.includes('DM: Your blade bites.'));
  ok('not the bookkeeping', !/C4|5 gp|Round 1|sealed|Session zero/.test(s.log), s.log);
  ok('not an interrupted turn', !s.log.includes('interrupted'));
  ok('the chapter ends on the last narration', s.fromSeq === 1 && s.toSeq === l.ev.length && s.open);
  l.add('step', 'Bram walks from D4 to E4');
  ok('steps after it wait for the next turn', N.nextSpan(l.ev).toSeq === l.ev.length - 1);
  ok('nothing narrated, nothing to write', N.nextSpan(l.ev.slice(0, 3)) === null && N.nextSpan([]) === null);
}

console.log('chapters:');
const long = 'The road goes on. '.repeat(150);
{
  const l = log();
  for (let i = 0; i < 20; i++) l.turn(`step ${i}`, long);
  const done = [];
  for (let p; (p = N.plan(done, l.ev));) {
    done.push({ n: p.n, voice: 'narrator', title: 't', text: 'x', ...p.span });
    if (p.span.open || done.length > 50) break;
  }
  ok('a long log makes several', done.length > 2 && done.length < 10, String(done.length));
  ok('they join up with no gap or overlap', done.every((c, i) => c.fromSeq === (i ? done[i - 1].toSeq + 1 : 1)) && done.at(-1).toSeq === l.ev.length);
  ok('numbered in order', done.every((c, i) => c.n === i + 1));
  ok('only the last is open', done.every((c, i) => c.open === (i === done.length - 1)));
  ok('up to date: nothing to write', N.plan(done, l.ev) === null);
  l.turn('and then', 'More.');
  const again = N.plan(done, l.ev);
  ok('more play rewrites the open chapter from its start', again.n === done.at(-1).n && again.span.fromSeq === done.at(-1).fromSeq && again.span.toSeq === l.ev.length);
  ok('closed chapters are left alone', N.fromSeqOf(done) > done.at(-2).toSeq);
}
{
  const l = log();
  l.turn('a', long); l.wait(N.SESSION_GAP_MS); l.turn('b', long);
  const s = N.nextSpan(l.ev);
  ok('a break in play ends a chapter', !s.open && s.toSeq === 2);
  const f = log();
  f.turn('go', long, [['combat', 'Roll for initiative', { start: true }]]);
  for (let i = 0; i < 6; i++) f.turn('hit', long);
  f.turn('hit', long, [['combat', 'Combat over', { end: true }]]);
  f.turn('rest', long);
  ok('a fight is not cut in two', N.nextSpan(f.ev).toSeq === f.ev.length - 2 || N.nextSpan(f.ev).toSeq === f.ev.length, String(N.nextSpan(f.ev).toSeq));
  const e = log();
  e.turn('go', long, [['combat', 'start', { start: true }]]);
  for (let i = 0; i < 30; i++) e.turn('hit', long);
  ok('unless it is endless', !N.nextSpan(e.ev).open && N.nextSpan(e.ev).log.length < N.LONGEST + 2 * long.length);
}

console.log('the prompt:');
const pcs = [
  { id: 'p1', kind: 'pc', name: 'Bram', race: 'human', cls: 'fighter', description: 'A retired soldier', hp: 12, gold: 40 },
  { id: 'p2', kind: 'pc', name: 'Clarion', race: 'elf', cls: 'wizard' },
];
const pages = [{ slug: 'marta', title: 'Marta', kind: 'person', facts: [
  { id: 'f1', text: 'Keeps [[The Inn|the inn]].', visibility: 'party', seq: 2 },
  { id: 'f2', text: 'Is the smuggler.', visibility: 'party', seq: 90 },
  { id: 'f3', text: 'Poisoned the well.', visibility: 'dm', seq: 1 }] }];
const campaign = { id: 'c1', name: 'Vanquished <Memories>', premise: 'A mill.', tone: 'wry' };
const span = { fromSeq: 1, toSeq: 10, open: true, log: 'PLAYER Bram: hi' };
{
  const p = N.buildPrompt({ campaign, pcs, pages, voice: 'narrator', chapters: [], n: 1, span });
  ok('what the party knows, links as words', p.includes('Keeps the inn.'));
  ok('not what they learn later', !p.includes('smuggler'));
  ok('never a DM secret', !p.includes('Poisoned'));
  ok('no hit points or gold', !/\b(12|40)\b/.test(p));
  ok('third person by default', p.includes('Third person'));
  const first = N.buildPrompt({ campaign, pcs, pages, voice: 'p2', chapters: [{ n: 1, title: 'Mist', text: 'The mill stood still.' }], n: 2, span });
  ok('a character can tell it', first.includes('Clarion tells the story as "I"'));
  ok('carries on from the last chapter', first.includes('1. Mist') && first.includes('The mill stood still.'));
  const redo = N.buildPrompt({ campaign, pcs, pages, voice: 'narrator', chapters: [{ n: 1, title: 'Old draft', text: 'Old.' }], n: 1, span });
  ok('a chapter written again does not see its old draft', !redo.includes('Old'));
}

console.log('the answer:');
{
  const c = N.parseChapter('# Chapter One: **The Quiet Mill**\n\nBram looked up\nat the wheel.\n\n* * *\n\n[[Marta]] said nothing.', 1);
  ok('title cleaned', c.title === 'The Quiet Mill', c.title);
  ok('paragraphs, scene breaks and links cleaned', c.text === 'Bram looked up at the wheel.\n\n***\n\nMarta said nothing.', c.text);
  const u = N.parseChapter(`${'Bram walked a long way that day. '.repeat(5)}\n\nThen he slept.`, 3);
  ok('prose with no title keeps its first paragraph', u.title === 'Chapter 3' && u.text.startsWith('Bram walked'));

  const requests = [];
  const client = (msg) => { const stream = (r) => { requests.push(r); return { finalMessage: async () => ({ model: r.model, usage: { input_tokens: 5000, output_tokens: 3000 }, stop_reason: 'end_turn', ...msg }) }; }; return { messages: { stream }, beta: { messages: { stream } } }; };
  const book = { campaign, pcs, pages, voice: 'narrator', chapters: [], n: 1, span };
  const r = await N.writeChapter({ client: client({ content: [{ type: 'thinking', thinking: 'hm' }, { type: 'text', text: 'Mist\n\nIt rained.' }] }), ...book });
  ok('a chapter to store', r.chapter.title === 'Mist' && r.chapter.text === 'It rained.' && r.chapter.toSeq === 10 && r.chapter.open && r.chapter.voice === 'narrator');
  ok('cost counted', r.cost > 0);
  ok('no tools, effort set, fallbacks on', !requests[0].tools && requests[0].output_config.effort === 'medium' && requests[0].fallbacks === 'default');
  for (const [name, msg] of [['refused', { stop_reason: 'refusal', content: [] }], ['cut off', { stop_reason: 'max_tokens', content: [{ type: 'text', text: 'Mist\n\nIt ra' }] }], ['empty', { content: [] }]]) {
    let e = null;
    try { await N.writeChapter({ client: client(msg), ...book }); } catch (err) { e = err; }
    ok(`${name}: an error that still counts its cost`, e instanceof N.NovellaError && e.cost > 0);
  }
}

console.log('the book on the page:');
{
  const chapters = [
    { n: 2, voice: 'narrator', title: 'Fire & Ash', text: 'He said "no".\n\n***\n\n<script>alert(1)</script>', toSeq: 20 },
    { n: 1, voice: 'narrator', title: 'Mist', text: 'It rained.\u0007', toSeq: 10 },
    { n: 1, voice: 'p1', title: 'Mine', text: 'I ran.', toSeq: 5 },
  ];
  const actors = { p1: pcs[0], p2: pcs[1] };
  const b = Book.bookOf({ campaign, actors, chapters, voice: 'narrator' });
  ok('one voice, in order', b.chapters.map((c) => c.title).join() === 'Mist,Fire & Ash' && b.subtitle === 'The adventures of Bram and Clarion');
  ok('told by a character', Book.bookOf({ campaign, actors, chapters, voice: 'p1' }).subtitle === 'As told by Bram');
  ok('prose is escaped', !Book.proseHtml(chapters[0].text).includes('<script>') && Book.proseHtml(chapters[0].text).includes('* * *'));
  const nar = (seq, model = 'm') => ({ type: 'narration', seq, data: { model } });
  ok('knows when it is behind', Book.behind(b.chapters, [nar(21)]) && !Book.behind(b.chapters, [nar(20), { type: 'step', seq: 25 }, nar(26, null)]) && Book.behind([], [nar(1)]));
  ok('a safe file name', Book.fileName(b, 'epub') === 'Vanquished-Memories.epub' && Book.fileName({ title: '龍' }, 'txt') === 'novella.txt');
  ok('text file', Book.bookText(b).startsWith('Vanquished <Memories>') && Book.bookText(b).includes('2. Fire & Ash'));
  const jpg = Uint8Array.from(Buffer.from('/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAAA//EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AN//Z', 'base64'));
  const z = Buffer.from(Book.bookEpub(b, { cover: jpg }));
  ok('an EPUB: the type comes first, unpacked', z.readUInt32LE(0) === 0x04034b50 && z.subarray(30, 58).toString() === 'mimetypeapplication/epub+zip');
  ok('every chapter is in it, escaped', z.includes('book/ch1.xhtml') && z.includes('book/ch2.xhtml') && z.includes('Fire &amp; Ash') && !z.includes('<script>') && z.includes('<p>It rained.</p>'));
  const out = process.argv.indexOf('--epub');
  if (out > 0) fs.writeFileSync(process.argv[out + 1], z);
}

console.log(`\n${passes} passed, ${failures} failed`);
process.exit(failures ? 1 : 0);
