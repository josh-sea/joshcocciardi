/* Lorekeeper: the Firestore and Realtime Database rules, against the
 * emulators.
 *
 * The whole design rests on one promise: the numbers belong to the engine.
 * A player who opens the browser console must not be able to give
 * themselves hit points, rewrite a roll in the log, add a wiki fact, read
 * the DM's secrets, see a creature's real hit points, or read the API key.
 * Members read their own campaign; nobody writes anything.
 *
 * Verified by mutation: dropping lk_ from the catch-all's deny list, or
 * opening wiki_dm or npcs to members, makes cases here fail.
 *
 *   npm --prefix functions install --no-save @firebase/rules-unit-testing firebase
 *   npx firebase-tools@13 emulators:exec --only firestore,database --project lk-rules-test \
 *     "node functions/test/lorekeeper-rules.test.mjs"
 */
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { doc, getDoc, setDoc, updateDoc, deleteDoc, collection, getDocs, query, where } from 'firebase/firestore';
import { ref, get, set } from 'firebase/database';
import { readFileSync } from 'node:fs';

const MEMBER = 'uid_member', STRANGER = 'uid_stranger';
const CID = 'abcdefghij0123456789';

let failures = 0, passes = 0;
const check = async (name, promise) => {
  try { await promise; console.log(`  ok   ${name}`); passes++; }
  catch (e) { console.log(`  FAIL ${name} (${e.message.split('\n')[0]})`); failures++; }
};

const env = await initializeTestEnvironment({
  projectId: 'lk-rules-test',
  firestore: { rules: readFileSync('firestore.rules', 'utf8'), host: '127.0.0.1', port: 8080 },
  database: { rules: readFileSync('database.rules.json', 'utf8'), host: '127.0.0.1', port: 9000 },
});

await env.clearFirestore();
await env.clearDatabase();
await env.withSecurityRulesDisabled(async (ctx) => {
  const db = ctx.firestore();
  const c = `lk_campaigns/${CID}`;
  await setDoc(doc(db, c), { name: 'T', memberUids: [MEMBER], members: { [MEMBER]: { name: 'M', characterId: 'p1' } }, ownerUid: MEMBER });
  await setDoc(doc(db, `${c}/actors/p1`), { name: 'Bram', hp: 12, maxHp: 12 });
  await setDoc(doc(db, `${c}/npcs/m2`), { name: 'Goblin', hp: 7 });
  await setDoc(doc(db, `${c}/events/00000001`), { seq: 1, summary: 'Bram attacks', hash: 'h' });
  await setDoc(doc(db, `${c}/wiki/marta`), { title: 'Marta', facts: [{ text: 'innkeeper' }] });
  await setDoc(doc(db, `${c}/wiki_dm/marta`), { title: 'Marta', facts: [{ text: 'smuggler' }] });
  await setDoc(doc(db, `${c}/maps/map3`), { id: 'map3', name: 'Mill Ford', place: null });
  await setDoc(doc(db, `${c}/novella/narrator-0001`), { n: 1, voice: 'narrator', title: 'Mist', text: 'It rained.' });
  await setDoc(doc(db, `${c}/spend/2026-12-06`), { usd: 1 });
  await setDoc(doc(db, 'lk_universes/uni1'), { name: 'U', memberUids: [MEMBER], hostUid: MEMBER });
  await setDoc(doc(db, 'lk_universes/uni1/canon/a__mill'), { title: 'Mill', facts: [] });
  await setDoc(doc(db, 'lk_universes/uni1/spend/2026-12-06'), { usd: 1 });
  await setDoc(doc(db, 'lk_codes/ABC123'), { cid: CID });
  await setDoc(doc(db, 'lk_secrets/anthropic'), { apiKey: 'sk-ant-secret' });
  await set(ref(ctx.database(), `lorekeeper/live/${CID}`), { status: 'done', text: 'hi' });
});

const m = env.authenticatedContext(MEMBER).firestore();
const s = env.authenticatedContext(STRANGER).firestore();
const c = `lk_campaigns/${CID}`;

console.log('members read their campaign:');
await check('campaign', assertSucceeds(getDoc(doc(m, c))));
await check('list my campaigns', assertSucceeds(getDocs(query(collection(m, 'lk_campaigns'), where('memberUids', 'array-contains', MEMBER)))));
await check('character sheets', assertSucceeds(getDoc(doc(m, `${c}/actors/p1`))));
await check('the log', assertSucceeds(getDocs(collection(m, `${c}/events`))));
await check('the party wiki', assertSucceeds(getDoc(doc(m, `${c}/wiki/marta`))));

await check('the maps', assertSucceeds(getDocs(collection(m, `${c}/maps`))));
await check('the novella', assertSucceeds(getDocs(collection(m, `${c}/novella`))));

console.log('members write nothing:');
await check('cannot heal themselves', assertFails(updateDoc(doc(m, `${c}/actors/p1`), { hp: 99 })));
await check('cannot rewrite a roll', assertFails(updateDoc(doc(m, `${c}/events/00000001`), { summary: 'Bram crits for 99' })));
await check('cannot delete an event', assertFails(deleteDoc(doc(m, `${c}/events/00000001`))));
await check('cannot append an event', assertFails(setDoc(doc(m, `${c}/events/00000002`), { seq: 2 })));
await check('cannot add canon', assertFails(setDoc(doc(m, `${c}/wiki/castle`), { title: 'My castle' })));
await check('cannot edit the campaign', assertFails(updateDoc(doc(m, c), { combat: null })));
await check('cannot redraw a map', assertFails(updateDoc(doc(m, `${c}/maps/map3`), { name: 'Mine' })));
await check('cannot rewrite the novella', assertFails(updateDoc(doc(m, `${c}/novella/narrator-0001`), { text: 'I won.' })));
await check('cannot teleport on the board', assertFails(updateDoc(doc(m, c), { 'board.tokens.p1': { x: 0, y: 0, size: 1 } })));
await check('cannot make a character directly', assertFails(setDoc(doc(m, `${c}/actors/p9`), { name: 'Cheat', hp: 999 })));

console.log('secrets stay secret:');
await check('no DM wiki', assertFails(getDoc(doc(m, `${c}/wiki_dm/marta`))));
await check('no creature sheets', assertFails(getDoc(doc(m, `${c}/npcs/m2`))));
await check('no spend', assertFails(getDoc(doc(m, `${c}/spend/2026-12-06`))));
await check('no join codes', assertFails(getDoc(doc(m, 'lk_codes/ABC123'))));
await check('no API key', assertFails(getDoc(doc(m, 'lk_secrets/anthropic'))));

console.log('strangers see nothing:');
await check('campaign', assertFails(getDoc(doc(s, c))));
await check('list everyone’s campaigns', assertFails(getDocs(collection(s, 'lk_campaigns'))));
await check('sheets', assertFails(getDoc(doc(s, `${c}/actors/p1`))));
await check('log', assertFails(getDocs(collection(s, `${c}/events`))));
await check('maps', assertFails(getDocs(collection(s, `${c}/maps`))));
await check('novella', assertFails(getDocs(collection(s, `${c}/novella`))));
await check('wiki', assertFails(getDoc(doc(s, `${c}/wiki/marta`))));
await check('the catch-all does not reach lk_ collections', assertFails(setDoc(doc(s, 'lk_anything/x'), { a: 1 })));

console.log('live narration:');
console.log('universes:');
await check('members read theirs', assertSucceeds(getDoc(doc(m, 'lk_universes/uni1'))));
await check('and list theirs', assertSucceeds(getDocs(query(collection(m, 'lk_universes'), where('memberUids', 'array-contains', MEMBER)))));
await check('and its canon', assertSucceeds(getDocs(collection(m, 'lk_universes/uni1/canon'))));
await check('not its spend', assertFails(getDoc(doc(m, 'lk_universes/uni1/spend/2026-12-06'))));
await check('even the host writes nothing', assertFails(setDoc(doc(m, 'lk_universes/uni1'), { hostUid: MEMBER })));
await check('nor canon', assertFails(setDoc(doc(m, 'lk_universes/uni1/canon/a__mill'), { title: 'x' })));
await check('strangers cannot read one', assertFails(getDoc(doc(s, 'lk_universes/uni1'))));
await check('nor list them', assertFails(getDocs(collection(s, 'lk_universes'))));
await check('nor read canon', assertFails(getDocs(collection(s, 'lk_universes/uni1/canon'))));

const rm = env.authenticatedContext(MEMBER).database();
await check('signed-in players read the stream', assertSucceeds(get(ref(rm, `lorekeeper/live/${CID}`))));
await check('nobody writes it', assertFails(set(ref(rm, `lorekeeper/live/${CID}/text`), 'forged')));
await check('streams cannot be listed', assertFails(get(ref(rm, 'lorekeeper/live'))));
await check('signed-out readers refused', assertFails(get(ref(env.unauthenticatedContext().database(), `lorekeeper/live/${CID}`))));

await env.cleanup();
console.log(`\n${passes} passed, ${failures} failed`);
process.exit(failures ? 1 : 0);
