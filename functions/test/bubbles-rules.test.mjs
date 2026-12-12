/* Face Bubbles: the Realtime Database rules, tested against the emulator.
 *
 * A room holds who is in it, the round, the scores and the messages phones
 * use to set up video calls with each other. Checked here:
 *   1. rooms cannot be listed, so a code is the only way in
 *   2. you can only write your own player record and your own score
 *   3. only someone in the room can start a round, and only the next one
 *   4. call setup messages can only be read by the phone they are for, and
 *      only sent as yourself by someone in the room
 *
 * Run (from the repo root):
 *   npx firebase-tools@13 emulators:start --only database --project bubbles-rules-test
 *   node functions/test/bubbles-rules.test.mjs
 */
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { ref, get, set, update, push, remove } from 'firebase/database';
import { readFileSync } from 'node:fs';

const PORT = Number(process.env.DATABASE_EMULATOR_PORT || 9000);
const JOSH = 'uid_josh', ASH = 'uid_ash', STRANGER = 'uid_stranger';
const CODE = 'ABCDE';
const room = (p = '') => `bubbles/rooms/${CODE}${p ? '/' + p : ''}`;

let failures = 0, passes = 0;
const check = async (name, promise) => {
  try { await promise; console.log(`  ok   ${name}`); passes++; }
  catch (e) { console.log(`  FAIL ${name} — ${String(e.message).split('\n')[0]}`); failures++; }
};

const env = await initializeTestEnvironment({
  projectId: 'bubbles-rules-test',
  database: { rules: readFileSync('database.rules.json', 'utf8'), host: '127.0.0.1', port: PORT },
});
const db = (uid) => env.authenticatedContext(uid).database();
const anon = () => env.unauthenticatedContext().database();
const player = (name, extra = {}) => ({ name, sid: 'sid' + name, joined: 1, online: true, status: 'lobby', round: 0, ...extra });

async function seed({ round = null } = {}) {
  await env.clearDatabase();
  await env.withSecurityRulesDisabled(async (ctx) => {
    await set(ref(ctx.database(), room()), {
      meta: { created: 1, by: JOSH },
      players: { [JOSH]: player('Josh'), [ASH]: player('Ash') },
      ...(round ? { round } : {}),
      signal: { [ASH]: { m1: { from: JOSH, sid: 'sidJosh', toSid: 'sidAsh', kind: 'offer', data: '{}' } } },
    });
  });
}

console.log('\nreading');
await seed();
await check('nobody can list rooms', assertFails(get(ref(db(STRANGER), 'bubbles/rooms'))));
await check('nobody can read a whole room at once', assertFails(get(ref(db(ASH), room()))));
await check('signed out, nothing is readable', assertFails(get(ref(anon(), room('players')))));
await check('anyone with the code sees who is in it', assertSucceeds(get(ref(db(STRANGER), room('players')))));
await check('and the round', assertSucceeds(get(ref(db(STRANGER), room('round')))));
await check('a bad code reads nothing', assertFails(get(ref(db(ASH), 'bubbles/rooms/ABCD0/players'))));
await check('you read call messages sent to you', assertSucceeds(get(ref(db(ASH), room(`signal/${ASH}`)))));
await check('but not anyone else\'s', assertFails(get(ref(db(STRANGER), room(`signal/${ASH}`)))));
await check('not even a roommate\'s', assertFails(get(ref(db(JOSH), room(`signal/${ASH}`)))));

console.log('\nmaking a room');
await env.clearDatabase();
await check('a new room can be made', assertSucceeds(set(ref(db(JOSH), 'bubbles/rooms/FGHJK/meta'), { created: 1, by: JOSH })));
await check('but not taken over', assertFails(set(ref(db(STRANGER), 'bubbles/rooms/FGHJK/meta'), { created: 2, by: STRANGER })));
await check('a room must be made as yourself', assertFails(set(ref(db(STRANGER), 'bubbles/rooms/MNPQR/meta'), { created: 1, by: JOSH })));
await check('codes with lookalikes are refused', assertFails(set(ref(db(JOSH), 'bubbles/rooms/OOOOO/meta'), { created: 1, by: JOSH })));
await check('nothing else goes at the top of a room', assertFails(set(ref(db(JOSH), 'bubbles/rooms/FGHJK/junk'), 1)));

console.log('\nplayers');
await seed();
await check('you can join', assertSucceeds(set(ref(db(STRANGER), room(`players/${STRANGER}`)), player('Bo'))));
await check('you can change your own status', assertSucceeds(update(ref(db(ASH), room(`players/${ASH}`)), { status: 'review' })));
await check('but not someone else\'s', assertFails(update(ref(db(ASH), room(`players/${JOSH}`)), { status: 'review' })));
await check('statuses are a short list', assertFails(update(ref(db(ASH), room(`players/${ASH}`)), { status: 'winner' })));
await check('names have a length limit', assertFails(update(ref(db(ASH), room(`players/${ASH}`)), { name: 'x'.repeat(40) })));
await check('no extra fields', assertFails(update(ref(db(ASH), room(`players/${ASH}`)), { admin: true })));
await check('you cannot join a room that was never made', assertFails(set(ref(db(ASH), `bubbles/rooms/ZZZZZ/players/${ASH}`), player('Ash'))));

console.log('\nrounds');
await seed();
const r1 = { n: 1, seed: 42, secs: 30, bombs: true, by: ASH, startAt: 1000 };
await check('someone in the room starts round 1', assertSucceeds(set(ref(db(ASH), room('round')), r1)));
await check('a stranger cannot start a round', assertFails(set(ref(db(STRANGER), room('round')), { ...r1, n: 2, by: STRANGER })));
await check('a round must say who started it truthfully', assertFails(set(ref(db(JOSH), room('round')), { ...r1, n: 2, by: ASH })));
await check('rounds cannot be skipped', assertFails(set(ref(db(JOSH), room('round')), { ...r1, n: 5, by: JOSH })));
await check('or replayed', assertFails(set(ref(db(JOSH), room('round')), { ...r1, n: 1, by: JOSH })));
await check('round lengths are 30 or 60', assertFails(set(ref(db(JOSH), room('round')), { ...r1, n: 2, by: JOSH, secs: 600 })));
await check('the next round is fine', assertSucceeds(set(ref(db(JOSH), room('round')), { ...r1, n: 2, by: JOSH })));
await check('a round can carry a theme', assertSucceeds(set(ref(db(ASH), room('round')), { ...r1, n: 3, by: ASH, theme: 'elf' })));
await check('only themes the game knows', assertFails(set(ref(db(JOSH), room('round')), { ...r1, n: 4, by: JOSH, theme: 'dragon' })));

console.log('\nscores');
await seed();
await check('you post your own score', assertSucceeds(set(ref(db(ASH), room(`results/1/${ASH}`)), { name: 'Ash', score: 12 })));
await check('not someone else\'s', assertFails(set(ref(db(ASH), room(`results/1/${JOSH}`)), { name: 'Josh', score: 0 })));
await check('not if you are not in the room', assertFails(set(ref(db(STRANGER), room(`results/1/${STRANGER}`)), { name: 'X', score: 3 })));
await check('scores are sane', assertFails(set(ref(db(ASH), room(`results/1/${ASH}`)), { name: 'Ash', score: 100000 })));
await check('everyone with the code reads the scores', assertSucceeds(get(ref(db(STRANGER), room('results')))));

console.log('\ncall setup');
await seed();
const msg = (from, kind = 'answer') => ({ from, sid: 'sid' + from, toSid: 'sidX', kind, data: '{"sdp":"v=0"}' });
await check('a roommate can send you a message', assertSucceeds(push(ref(db(ASH), room(`signal/${JOSH}`)), msg(ASH))));
await check('only as themselves', assertFails(push(ref(db(ASH), room(`signal/${JOSH}`)), msg(JOSH))));
await check('strangers cannot send any', assertFails(push(ref(db(STRANGER), room(`signal/${JOSH}`)), msg(STRANGER))));
await check('only offers, answers and ice', assertFails(push(ref(db(ASH), room(`signal/${JOSH}`)), msg(ASH, 'shout'))));
await check('messages have a size limit', assertFails(push(ref(db(ASH), room(`signal/${JOSH}`)), { ...msg(ASH), data: 'x'.repeat(30000) })));
await check('you can clear a message sent to you', assertSucceeds(remove(ref(db(ASH), room(`signal/${ASH}/m1`)))));
await seed();
await check('the sender cannot edit it once sent', assertFails(set(ref(db(JOSH), room(`signal/${ASH}/m1`)), msg(JOSH))));
await check('nobody else can delete it', assertFails(remove(ref(db(STRANGER), room(`signal/${ASH}/m1`)))));
await check('you can clear your whole inbox', assertSucceeds(remove(ref(db(ASH), room(`signal/${ASH}`)))));
await seed();
await check('but not someone else\'s', assertFails(remove(ref(db(JOSH), room(`signal/${ASH}`)))));

await env.cleanup();
console.log(`\n${passes} passed, ${failures} failed`);
process.exit(failures ? 1 : 0);
