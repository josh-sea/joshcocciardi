// Lorekeeper: a turn's commit against the Firestore emulator, through the
// Admin SDK exactly as the callables use it.
//
// Proves the storage half of the promise: the turn lock keeps two turns
// from interleaving, the log is sealed onto the previous head, a commit
// refuses if the lock was lost or the log moved, DM facts land only in
// wiki_dm, creature sheets only in npcs, the table sees creatures as status
// words and never hit points, and editing a stored event breaks the chain.
//
//   npx firebase-tools@13 emulators:exec --only firestore --project lk-store-test \
//     "node functions/test/lorekeeper-store.test.mjs"

import { createRequire } from 'module';
const require = createRequire(import.meta.url);

if (!process.env.FIRESTORE_EMULATOR_HOST) {
  console.error('FIRESTORE_EMULATOR_HOST is not set: run this under emulators:exec.');
  process.exit(1);
}

const { initializeApp } = require('firebase-admin/app');
initializeApp({ projectId: 'lk-store-test' });
const S = require('../lorekeeper/store');
const R = require('../lorekeeper/rules');
const T = require('../lorekeeper/tools');
const L = require('../lorekeeper/ledger');
const dice = require('../lorekeeper/dice');

let failures = 0, passes = 0;
const ok = (name, cond, extra = '') => {
  if (cond) { passes++; console.log(`  ok   ${name}`); }
  else { failures++; console.log(`  FAIL ${name}${extra ? ` (${extra})` : ''}`); }
};
const rejects = async (name, p, re) => {
  try { await p; ok(name, false, 'did not reject'); }
  catch (e) { ok(name, re.test(e.message), e.message); }
};

const CID = 'storetest0123456789a';
const scores = { str: 15, dex: 14, con: 13, int: 12, wis: 10, cha: 8 };
const bram = R.createCharacter({ id: 'p1', ownerUid: 'u1', name: 'Bram', race: 'human', cls: 'fighter', scores, skills: ['athletics', 'perception'] });

await S.campaignRef(CID).set({
  name: 'Store test', memberUids: ['u1'], ownerUid: 'u1',
  scene: { location: null, day: 1, hour: 8 }, combat: null, idCounter: 1, headSeq: 0, headHash: L.GENESIS, lock: null,
});
await S.sub(CID, 'actors').doc('p1').set(bram);

const turn = async (turnId, faces, steps) => {
  const data = await S.loadWorldData(CID);
  const world = new T.World({ campaign: data.campaign, actors: data.actors, pages: data.pages, rng: faces ? dice.riggedRng(faces) : dice.seededRng(7), uid: 'u1', turnId });
  const results = steps.map(([name, input]) => T.dispatch(world, name, input));
  return { world, results };
};

console.log('lock:');
ok('first turn takes the lock', (await S.acquireLock(CID, { uid: 'u1', turnId: 't1' })).ok);
const busy = await S.acquireLock(CID, { uid: 'u2', turnId: 'tX' });
ok('a second turn is refused while it is held', !busy.ok && busy.reason === 'busy');
ok('an expired lock can be taken over', (await S.acquireLock(CID, { uid: 'u1', turnId: 't1', now: Date.now() + 6 * 60 * 1000 })).ok);
// Put the lock back for t1 at the real time.
await S.campaignRef(CID).update({ lock: { uid: 'u1', turnId: 't1', until: Date.now() + 60000 } });

console.log('commit:');
const t1 = await turn('t1', null, [
  ['roll_check', { actor: 'Bram', skill: 'athletics', ability: null, dc: 15, advantage: 'none', reason: 'climb the mill wall' }],
  ['record_fact', { title: 'Thornwick', kind: 'place', text: 'A mill town on the [[Grey River]].', visibility: 'party', supersedes: null, aliases: [] }],
  ['record_fact', { title: 'Thornwick', kind: 'place', text: 'The miller pays the bandits.', visibility: 'dm', supersedes: null, aliases: [] }],
  ['start_combat', { creatures: [{ monster: 'goblin', name: null, count: 1 }], reason: 'ambush' }],
]);
ok('every tool call succeeded', t1.results.every((r) => !r.isError), t1.results.map((r) => r.content).join(' | '));
const c1 = await S.commitTurn(CID, t1.world, { turnId: 't1' });
ok('events sealed from seq 1', c1.headSeq === t1.world.events.length && c1.events === t1.world.events.length, JSON.stringify(c1));

const camp = (await S.campaignRef(CID).get()).data();
ok('lock released by the commit', camp.lock === null);
const events = await S.allEvents(CID);
const v = L.verify(events);
ok('stored log verifies', v.ok, v.problem);
ok('campaign head matches the chain', v.head === camp.headHash && camp.headSeq === events.length);

const party = (await S.sub(CID, 'wiki').doc('thornwick').get()).data();
const dm = (await S.sub(CID, 'wiki_dm').doc('thornwick').get()).data();
ok('party page holds only the party fact', party.facts.length === 1 && /mill town/.test(party.facts[0].text));
ok('DM page holds only the secret', dm.facts.length === 1 && /bandits/.test(dm.facts[0].text));
ok('facts carry the seq of the event that recorded them', party.facts[0].seq >= 1 && events.find((e) => e.seq === party.facts[0].seq)?.type === 'fact');
ok('the secret never appears in the log', !JSON.stringify(events).includes('bandits'));

const npcs = await S.sub(CID, 'npcs').get();
ok('the goblin sheet went to npcs', npcs.size === 1 && npcs.docs[0].data().monster === 'goblin');
ok('no creature in the members’ actors collection', (await S.sub(CID, 'actors').get()).docs.every((d) => d.data().kind === 'pc'));
const pub = camp.public.creatures;
ok('the table sees the goblin as a status word', pub.length === 1 && pub[0].status === 'unhurt' && !('hp' in pub[0]) && !('maxHp' in pub[0]));
ok('whose turn it is is public', camp.public.turnOf && typeof camp.public.turnOf.name === 'string');

console.log('refusals:');
await rejects('commit without the lock is refused', S.commitTurn(CID, (await turn('t2', [10], [])).world, { turnId: 't2' }), /lost the turn lock/);
await S.campaignRef(CID).update({ lock: { uid: 'u1', turnId: 't3', until: Date.now() + 60000 } });
const stale = await turn('t3', [10], [['roll_check', { actor: 'Bram', skill: 'perception', ability: null, dc: 10, advantage: 'none', reason: '' }]]);
await S.campaignRef(CID).update({ headSeq: camp.headSeq + 1 });
await rejects('commit after the log moved is refused', S.commitTurn(CID, stale.world, { turnId: 't3' }), /log moved/);
await S.campaignRef(CID).update({ headSeq: camp.headSeq });
ok('a refused commit wrote no events', (await S.allEvents(CID)).length === events.length);

console.log('the map:');
const B = require('../lorekeeper/board');
const M = require('../lorekeeper/battlemap/map');
await S.campaignRef(CID).update({ lock: null, combat: null });
const change = (uid, fn) => S.boardChange(CID, { uid, World: T.World }, fn);
const laid = await change('u1', (w) => {
  const id = w.nextId('map');
  const map = B.cleanMap(M.serialize(M.createMap(20, 12, 0, 'Mill Ford')));
  w.maps[id] = { id, name: map.name, map, place: null, addedAt: 1 };
  B.showMap(w, id);
  w.log('board', 'A map is laid on the table: Mill Ford.', { map: id });
  return id;
});
const mapDoc = (await S.sub(CID, 'maps').doc(laid.result).get()).data();
ok('the map is stored', laid.ok && mapDoc.map.format === 'battle-map');
const before = (await S.campaignRef(CID).get()).data();
ok('with a token for Bram on the campaign', !!before.board.tokens.p1 && before.board.mapId === laid.result);
const walked = await change('u1', (w) => B.drag(w, w.actors.p1, 2, 2));
const after = (await S.campaignRef(CID).get()).data();
ok('a walk is saved with its trail and no event', walked.ok && after.board.tokens.p1.x === 2 && !!after.board.trail.p1 && after.headSeq === before.headSeq);
await rejects('a refused move saves nothing', change('u1', (w) => B.drag(w, w.actors.p1, 99, 2)), /off the map/);
await S.campaignRef(CID).update({ lock: { uid: 'u1', turnId: 't4', until: Date.now() + 60000 } });
ok('no moves while the DM resolves a turn', (await change('u1', (w) => B.drag(w, w.actors.p1, 3, 3))).reason === 'busy');
const t4data = await S.loadWorldData(CID);
const w4 = new T.World({ ...t4data, rng: dice.seededRng(1), uid: 'u1', turnId: 't4' });
B.flushTrail(w4);
T.dispatch(w4, 'move_token', { actor: 'Bram', square: 'F3', toward: null, within_feet: null, dash: false });
await S.commitTurn(CID, w4, { turnId: 't4' });
const done = (await S.campaignRef(CID).get()).data();
ok('a turn saves the board and clears the trail', done.board.tokens.p1.x === 5 && Object.keys(done.board.trail).length === 0);
ok('the chain still holds', L.verify(await S.allEvents(CID)).ok);
await change('u1', (w) => { B.hideMap(w); delete w.maps[laid.result]; });
ok('a deleted map is gone', !(await S.sub(CID, 'maps').doc(laid.result).get()).exists && (await S.campaignRef(CID).get()).data().board === null);

console.log('tamper:');
const victim = events.find((e) => e.type === 'check');
await S.sub(CID, 'events').doc(L.docId(victim.seq)).update({ summary: victim.summary.replace(/\d+/, '20') });
const tampered = L.verify(await S.allEvents(CID));
ok('editing a stored roll breaks the chain at that event', !tampered.ok && tampered.at === victim.seq, JSON.stringify(tampered));

console.log('the novella:');
{
  const t = Date.now();
  ok('one chapter is written at a time', (await S.novellaLock(CID, t + 1000, t)) && !(await S.novellaLock(CID, t + 1000, t)));
  ok('and it does not hold up play', (await S.campaignRef(CID).get()).data().lock === null);
  await S.novellaLock(CID, null);
  ok('let go, it can be taken again', await S.novellaLock(CID, t + 1000, t));
  const ch = (voice, n, text) => S.saveChapter(CID, { voice, n, title: 'T', text, fromSeq: 1, toSeq: 2, open: true });
  for (const n of [10, 2, 1]) await ch('narrator', n, 'old');
  await ch('p1', 1, 'mine');
  await ch('narrator', 10, 'new');
  const got = await S.loadChapters(CID, 'narrator');
  ok('one voice, in order, the last one replaced', got.map((c) => c.n).join() === '1,2,10' && got[2].text === 'new');
  const all = await S.allEvents(CID);
  const from = await S.eventsFrom(CID, 3);
  ok('reads the log from an event on', from.length === all.length - 2 && from[0].seq === 3);
}

console.log('a character made while a turn runs:');
{
  await S.acquireLock(CID, { uid: 'u1', turnId: 'tid' });
  const { world } = await turn('tid', null, []);
  const next = world.counter + 1;
  await S.campaignRef(CID).update({ idCounter: next });
  await S.commitTurn(CID, world, { turnId: 'tid' });
  ok('the id they took is not handed out again', (await S.campaignRef(CID).get()).data().idCounter === next);
}

console.log(`\n${passes} passed, ${failures} failed`);
process.exit(failures ? 1 : 0);
