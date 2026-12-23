// Lorekeeper: universes end to end, through the real callables with a
// scripted DM, against the Firestore and Realtime Database emulators.
//
// Proves that canon flows between campaigns of one universe and never into
// another, that a DM's secrets stay home, that strikes and leaving canon
// hold, who may join and start what, the shared budget, and that removing
// someone gets them out of every table without breaking a fight or a log.
//
//   npx firebase-tools@13 emulators:exec --only firestore,database --project lk-universe-test \
//     "node functions/test/lorekeeper-universe.test.cjs"

process.env.GCLOUD_PROJECT = 'lk-universe-test';
process.env.FIREBASE_CONFIG = JSON.stringify({
  projectId: 'lk-universe-test',
  databaseURL: 'http://' + process.env.FIREBASE_DATABASE_EMULATOR_HOST + '?ns=lk-universe-test',
});
const llm = require('../lorekeeper/llm'),
  T = require('../lorekeeper/tools');
let seen = '',
  tools = [],
  last = [],
  cost = 0.01,
  during = null;
llm.runDm = async (o) => {
  seen = o.userText;
  last = tools.map(([n, i]) => T.dispatch(o.world, n, i));
  tools = [];
  if (during) {
    const f = during;
    during = null;
    await f();
  }
  return { narration: 'Told.', cost, trace: [], servedBy: 'fake' };
};
require('firebase-admin/app').initializeApp(JSON.parse(process.env.FIREBASE_CONFIG));
const F = require('../lorekeeper/index'),
  S = require('../lorekeeper/store');
const { readFileSync } = require('fs');
const AE = (readFileSync(require.resolve('../seasonalbox/config'), 'utf8').match(/[\w.]+@[\w.]+/) || [])[0];
const call = (n, uid, data) =>
  F[n].run({ auth: { uid, token: { email: uid === 'h' ? AE : uid + '@x.test', email_verified: true } }, data, rawRequest: { headers: {} } });
let pass = 0,
  fail = 0;
const ok = (k, c, x) => {
  c ? pass++ : fail++;
  if (!c) console.log('FAIL', k, JSON.stringify(x));
};
const no = async (k, p, re) => {
  try {
    const r = await p;
    ok(k, false, r);
  } catch (e) {
    ok(k, re.test(e.message), e.message);
  }
};
const scores = { str: 15, dex: 14, con: 13, int: 12, wis: 10, cha: 8 };
const mk = (u, cid, n) => call('lkCreateCharacter', u, { cid, name: n, race: 'human', cls: 'fighter', scores, skills: ['athletics', 'perception'] });
const fact = (title, kind, text, visibility = 'party') => ['record_fact', { title, kind, text, visibility, supersedes: null, aliases: [] }];
const uni = async (id) => (await S.universeRef(id).get()).data(),
  camp = async (c) => (await S.campaignRef(c).get()).data();
(async () => {
  await S.db().doc('lk_secrets/anthropic').set({ apiKey: 'k' });
  await no('only the admin makes a universe', call('lkUniverse', 'f', { action: 'create', name: 'X' }), /site owner/);
  const { universe: A, code } = await call('lkUniverse', 'h', { action: 'create', name: 'Drowned', laws: 'Magic fails inland.', playerName: 'Host' });
  const { universe: B } = await call('lkUniverse', 'h', { action: 'create', name: 'Stars', laws: 'No magic at all.', playerName: 'Host' });
  await no('strangers start nothing', call('lkCreateCampaign', 'f', { universe: A, name: 'N', playerName: 'F' }), /not in this universe/);
  ok('universe code', (await call('lkJoin', 'f', { code, name: 'Fay' })).universe === A);
  const { cid: c1 } = await call('lkCreateCampaign', 'f', { universe: A, name: 'Fay tale', era: 'the year 300', playerName: 'Fay' });
  await mk('f', c1, 'Rook');
  await call('lkBegin', 'f', { cid: c1 });
  ok('laws reach the DM', /Magic fails inland/.test(seen) && /the year 300/.test(seen));
  tools = [fact('Thornwick', 'place', '[[Rook]] burned the mill at Thornwick.'), fact('Thornwick', 'place', 'The mayor set it.', 'dm')];
  await call('lkTurn', 'f', { cid: c1, text: 'burn it' });
  const { cid: c2, code: cc2 } = await call('lkCreateCampaign', 'h', { universe: A, name: 'Host tale', era: 'the year 340', playerName: 'Host' });
  await mk('h', c2, 'Ash');
  await call('lkBegin', 'h', { cid: c2 });
  tools = [
    ['move_party', { place: 'Thornwick' }],
    ['wiki_lookup', { query: 'burned mill' }],
    fact('thornwick', 'lore', 'Ash finds black stones.'),
    ['move_party', { place: 'Thornwick' }],
  ];
  await call('lkTurn', 'h', { cid: c2, text: 'I ride to Thornwick' });
  ok('another table canon reaches the DM', /from "Fay tale", the year 300\) \[\[Rook\]\] burned/.test(seen), seen);
  ok('its secrets do not', !/mayor/.test(seen) && !/mayor/.test(JSON.stringify(last)));
  ok('move needs its own page', last[0].isError && /canon in this universe/.test(last[0].content), last[0]);
  ok('lookup finds canon', /burned the mill/.test(JSON.stringify(last[1])));
  ok('then arrives, kind and name kept', !last[3].isError && JSON.parse(last[2].content).page === 'Thornwick', last);
  await call('lkTurn', 'f', { cid: c1, text: 'Thornwick' });
  ok('and flows the other way', /from "Host tale", the year 340\) Ash finds/.test(seen));
  ok('own facts not repeated as canon', !/from "Fay tale"/.test(seen));
  const { cid: c3 } = await call('lkCreateCampaign', 'h', { universe: B, name: 'Ship', playerName: 'Host' });
  await mk('h', c3, 'Zed');
  await call('lkBegin', 'h', { cid: c3 });
  await call('lkTurn', 'h', { cid: c3, text: 'Thornwick' });
  ok('universes do not mix', !/burned|Drowned|inland/.test(seen) && /No magic at all/.test(seen), seen);
  await no('members cannot strike', call('lkUniverse', 'f', { action: 'strike', universe: A, key: c2 }), /host/);
  await call('lkUniverse', 'h', { action: 'strike', universe: A, key: `${c1}/thornwick/f1` });
  tools = [fact('Thornwick', 'place', 'Rain fell.')];
  await call('lkTurn', 'f', { cid: c1, text: 'x' });
  await call('lkTurn', 'h', { cid: c2, text: 'Thornwick' });
  ok('a struck fact stays struck', !/burned/.test(seen) && /Rain fell/.test(seen));
  await call('lkUniverse', 'h', { action: 'restore', universe: A, key: `${c1}/thornwick/f1` });
  await call('lkTurn', 'h', { cid: c2, text: 'Thornwick' });
  ok('and can be put back', /burned/.test(seen));
  await call('lkSettings', 'f', { cid: c1, canon: false });
  await call('lkTurn', 'h', { cid: c2, text: 'Thornwick' });
  ok('out of canon, all of it goes', !/burned|Rain/.test(seen));
  tools = [fact('Moor', 'place', 'Quiet.')];
  await call('lkTurn', 'f', { cid: c1, text: 'x' });
  ok(
    'nothing new flows',
    (await S.universeRef(A).collection('canon').get()).docs.every((d) => d.data().cid !== c1),
  );
  await call('lkSettings', 'f', { cid: c1, canon: true });
  ok('back in, all of it returns', (await S.universeRef(A).collection('canon').get()).docs.filter((d) => d.data().cid === c1).length === 2);
  await no('closed table needs a code', call('lkJoin', 'f', { cid: c2, name: 'Fay' }), /needs a code/);
  await call('lkSettings', 'h', { cid: c2, open: true });
  ok('open table does not', (await call('lkJoin', 'f', { cid: c2, name: 'Fay' })).cid === c2);
  ok('listing', (await uni(A)).campaigns[c2].players === 2 && (await uni(A)).campaigns[c2].open);
  await no('nor from outside', call('lkJoin', 's', { cid: c2, name: 'S' }), /needs a code/);
  await call('lkJoin', 'g', { code: cc2, name: 'Gil' });
  ok('a table code lets them into the universe', !!(await uni(A)).members.g);
  // adoption of an old campaign
  const { cid: c4 } = await call('lkCreateCampaign', 'h', { universe: B, name: 'Old', playerName: 'Host' });
  await mk('h', c4, 'Clarion');
  await call('lkBegin', 'h', { cid: c4 });
  tools = [fact('Ford', 'place', 'Clarion built a bridge.')];
  await call('lkTurn', 'h', { cid: c4, text: 'x' });
  await S.campaignRef(c4).update({
    universeId: S.FieldValue.delete(),
    era: S.FieldValue.delete(),
    canon: S.FieldValue.delete(),
    open: S.FieldValue.delete(),
    'members.z': { name: 'Zoe', characterId: null },
    memberUids: S.FieldValue.arrayUnion('z'),
  });
  await call('lkTurn', 'h', { cid: c4, text: 'x' });
  ok('an old campaign still plays', !/# Universe/.test(seen));
  await no('only its owner places it', call('lkUniverse', 'f', { action: 'adopt', universe: A, cid: c4 }), /campaign owner/);
  await call('lkUniverse', 'h', { action: 'adopt', universe: A, cid: c4, era: 'long ago' });
  ok('its players come along', !!(await uni(A)).members.z);
  await call('lkTurn', 'h', { cid: c2, text: 'the Ford' });
  ok('its history is canon', /from "Old", long ago\) Clarion built/.test(seen));
  await no('once only', call('lkUniverse', 'h', { action: 'adopt', universe: B, cid: c4 }), /already belongs/);
  // budget
  await call('lkUniverse', 'h', { action: 'edit', universe: A, dailyBudgetUsd: 0.01 });
  await no('one budget for all', call('lkTurn', 'f', { cid: c1, text: 'x' }), /whole universe/);
  await call('lkTurn', 'h', { cid: c3, text: 'x' });
  await call('lkUniverse', 'h', { action: 'edit', universe: A, dailyBudgetUsd: 50 });
  // removal
  await mk('f', c2, 'Fern');
  await call('lkTurn', 'f', { cid: c2, text: '' });
  tools = [['start_combat', { creatures: [{ monster: 'goblin', count: 1, name: null, square: null }], reason: 'x' }]];
  await call('lkTurn', 'h', { cid: c2, text: 'x' });
  ok('fight on', (await camp(c2)).combat?.order.length === 3, last);
  await no('members cannot remove', call('lkUniverse', 'f', { action: 'remove', universe: A, uid: 'h' }), /host/);
  await no('nor the host themselves', call('lkUniverse', 'h', { action: 'remove', universe: A, uid: 'h' }), /cannot be removed/);
  let mid;
  during = async () => {
    mid = await call('lkUniverse', 'h', { action: 'remove', universe: A, uid: 'f' }).then(
      () => 'ok',
      (e) => e.message,
    );
  };
  await call('lkTurn', 'h', { cid: c2, text: 'x' });
  ok('a running turn is waited for', /mid-turn in Host tale/.test(mid), mid);
  await call('lkUniverse', 'h', { action: 'remove', universe: A, uid: 'f' });
  const a = await camp(c2),
    b = await camp(c1),
    un = await uni(A);
  ok('out of the fight and table', a.combat.order.length === 2 && !a.members.f && !a.memberUids.includes('f') && a.combat.turn < 2, a.combat);
  ok('their campaign passes to the host', b.ownerUid === 'h' && b.memberUids.join() === 'h' && b.members.h.name === 'Host', b);
  ok('out of the universe', !un.members.f && !un.memberUids.includes('f') && un.campaigns[c1].ownerName === 'Host' && un.campaigns[c2].players === 2, un);
  await no('cannot return by universe code', call('lkJoin', 'f', { code, name: 'F' }), /removed you/);
  await no('or table code', call('lkJoin', 'f', { code: cc2, name: 'F' }), /removed you/);
  await no('or play', call('lkTurn', 'f', { cid: c2, text: 'x' }), /not in this campaign/);
  await call('lkTurn', 'h', { cid: c2, text: 'x' });
  ok('DM told they left', /no longer with the party: Fern/.test(seen) && !/: Fern, level/.test(seen));
  for (const c of [c1, c2, c4]) ok('log chain intact', (await call('lkVerify', 'h', { cid: c })).ok);
  await call('lkUniverse', 'h', { action: 'readmit', universe: A, uid: 'f' });
  ok('let back in', (await call('lkJoin', 'f', { code, name: 'Fay' })).universe === A);
  console.log('universe e2e', pass, 'passed', fail, 'failed');
  process.exit(fail ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
