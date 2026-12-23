// ---------------------------------------------------------------------------
// Lorekeeper: where a campaign lives.
//
// Firestore (exact state, written only by these functions):
//   lk_campaigns/{cid}               name, premise, members, scene, combat,
//                                    the log's head (headSeq, headHash),
//                                    a turn lock, settings, and `public`:
//                                    what players may see of the creatures
//     /actors/{id}                   player characters (members may read)
//     /npcs/{id}                     creatures' full sheets (no client read:
//                                    players see only `public.creatures`)
//     /events/{seq}                  the hash-chained log (members may read)
//     /maps/{id}                     drawn battle maps (members may read); who
//                                    stands where is `board` on the campaign
//     /wiki/{slug}                   party-visible facts (members may read)
//     /wiki_dm/{slug}                DM-only facts (no client read)
//     /novella/{voice-n}             chapters of the story as prose (members may
//                                    read)
//     /spend/{day}                   API spend per day, for the budget
//   lk_universes/{id}                the world campaigns share; see universe.js
//   lk_codes/{code}                  join code → campaign or universe (no client
//                                    read)
//   lk_secrets/anthropic             the API key (no client read or write)
//
// Realtime Database (live play):
//   lorekeeper/live/{cid}            status and the narration as it streams
//
// Clients never write any of it; see the lk_ block in firestore.rules.
// ---------------------------------------------------------------------------

const { getFirestore, FieldValue } = require('firebase-admin/firestore');
const { getDatabase } = require('firebase-admin/database');
const W = require('./wiki');
const C = require('./canon');
const ledger = require('./ledger');

const RTDB_URL = process.env.LK_DATABASE_URL || 'https://josh-cocciardi-default-rtdb.firebaseio.com';

const db = () => getFirestore();
const rtdb = () => getDatabase(undefined, RTDB_URL);

const campaignRef = (cid) => db().collection('lk_campaigns').doc(cid);
const sub = (cid, name) => campaignRef(cid).collection(name);
const universeRef = (id) => db().collection('lk_universes').doc(id);
const liveRef = (cid) => rtdb().ref(`lorekeeper/live/${cid}`);

const readApiKey = async () => {
  const snap = await db().collection('lk_secrets').doc('anthropic').get();
  const key = snap.exists ? snap.data().apiKey : null;
  return typeof key === 'string' && key.trim() ? key.trim() : null;
};

const dayKey = (d = new Date()) => d.toISOString().slice(0, 10);

/* Everything a turn needs, read once. The wiki is read whole: a campaign's
   wiki is hundreds of short pages at most, and reading it whole keeps the
   graph walk in memory. */
const loadWorldData = async (cid) => {
  const [camp, pcs, npcs, wiki, wikiDm, recent, mapDocs] = await Promise.all([
    campaignRef(cid).get(),
    sub(cid, 'actors').get(),
    sub(cid, 'npcs').get(),
    sub(cid, 'wiki').get(),
    sub(cid, 'wiki_dm').get(),
    sub(cid, 'events').orderBy('seq', 'desc').limit(40).get(),
    sub(cid, 'maps').get(),
  ]);
  if (!camp.exists) return null;
  const actors = {};
  for (const d of pcs.docs) actors[d.id] = d.data();
  for (const d of npcs.docs) actors[d.id] = d.data();
  const party = Object.fromEntries(wiki.docs.map((d) => [d.id, d.data()]));
  const dm = Object.fromEntries(wikiDm.docs.map((d) => [d.id, d.data()]));
  const pages = {};
  for (const slug of new Set([...Object.keys(party), ...Object.keys(dm)])) pages[slug] = W.merge(party[slug], dm[slug]);
  const events = recent.docs.map((d) => d.data()).reverse();
  const maps = Object.fromEntries(mapDocs.docs.map((d) => [d.id, d.data()]));
  const campaign = { id: cid, ...camp.data() };
  return { campaign, actors, pages, events, maps, universe: await loadUniverse(campaign) };
};

/* The world a campaign is set in, with the canon its other campaigns made. */
const loadUniverse = async (campaign) => {
  if (!campaign.universeId) return null;
  const ref = universeRef(campaign.universeId);
  const [snap, canon] = await Promise.all([ref.get(), ref.collection('canon').get()]);
  if (!snap.exists) return null;
  const u = snap.data();
  return { name: u.name, laws: u.laws || '', era: campaign.era || '', campaigns: u.campaigns || {}, pages: C.fold(canon.docs.map((d) => d.data()), u.struck, { except: campaign.id }) };
};

const status = (a) => {
  if (a.dead) return 'dead';
  const f = a.hp / a.maxHp;
  return f >= 1 ? 'unhurt' : f > 0.5 ? 'wounded' : 'bloodied';
};

/* What the table may see of creatures in the current fight. */
const publicCreatures = (campaign, actors) => {
  const ids = campaign.combat?.spawned || [];
  return ids.map((id) => actors[id]).filter(Boolean).map((a) => ({ id: a.id, name: a.name, status: status(a), conditions: a.conditions || [] }));
};

/* Commits a turn: seals the world's events onto the log and writes every
   changed sheet, page and the campaign in one transaction, checking that the
   turn still holds the lock and the log has not moved under it. */
const commitTurn = async (cid, world, { turnId }) => {
  const ref = campaignRef(cid);
  return db().runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const cur = snap.data();
    if (!cur.lock || cur.lock.turnId !== turnId) throw new Error('lost the turn lock');
    if ((cur.headSeq || 0) !== (world.campaign.headSeq || 0)) throw new Error('the log moved during the turn');

    // Facts get the sequence number of the event that recorded them.
    const base = cur.headSeq || 0;
    for (const { fact, index } of world.pendingFacts) fact.seq = base + index + 1;

    const sealed = ledger.seal(world.events, { headSeq: base, headHash: cur.headHash || ledger.GENESIS });
    for (const e of sealed.events) tx.set(sub(cid, 'events').doc(ledger.docId(e.seq)), e);

    for (const id of world.dirtyActors) {
      const a = world.actors[id];
      if (!a) continue;
      tx.set(sub(cid, a.kind === 'pc' ? 'actors' : 'npcs').doc(id), JSON.parse(JSON.stringify(a)));
    }
    for (const slug of world.dirtyPages) {
      const { party, dm } = W.split(world.pages[slug]);
      if (party) tx.set(sub(cid, 'wiki').doc(slug), party); else tx.delete(sub(cid, 'wiki').doc(slug));
      if (dm) tx.set(sub(cid, 'wiki_dm').doc(slug), dm); else tx.delete(sub(cid, 'wiki_dm').doc(slug));
      if (party && cur.universeId && cur.canon !== false) {
        tx.set(universeRef(cur.universeId).collection('canon').doc(C.contributionId(cid, slug)), { ...C.contribution(cid, world.pages[slug]), at: Date.now() });
      }
    }

    for (const id of world.dirtyMaps) tx.update(sub(cid, 'maps').doc(id), { place: world.maps[id].place });

    const recentPages = [...new Set([...world.dirtyPages, ...(cur.recentPages || [])])].slice(0, 8);
    tx.update(ref, {
      scene: world.campaign.scene,
      combat: world.campaign.combat ? JSON.parse(JSON.stringify(world.campaign.combat)) : null,
      board: world.campaign.board ? JSON.parse(JSON.stringify(world.campaign.board)) : null,
      // Someone may have made a character while this turn ran: never step back.
      idCounter: Math.max(world.counter, cur.idCounter || 0),
      headSeq: sealed.headSeq,
      headHash: sealed.headHash,
      recentPages,
      public: { creatures: publicCreatures(world.campaign, world.actors), turnOf: turnOfName(world) },
      lock: null,
      started: world.campaign.started || cur.started || false,
      updatedAt: Date.now(),
    });
    return { headSeq: sealed.headSeq, events: sealed.events.length };
  });
};

const turnOfName = (world) => {
  const c = world.campaign.combat;
  if (!c) return null;
  const a = world.actors[c.order[c.turn].id];
  return a ? { id: a.id, name: a.name, kind: a.kind, ownerUid: a.ownerUid || null } : null;
};

/* A change to the board between turns (a player walking, the owner laying out
   a map): no model, one short transaction. Refused while a turn is running,
   because that turn has already read where everyone stands. fn gets a World
   and may log events, which are sealed onto the chain like any other. */
const boardChange = async (cid, { uid, World, now = Date.now() }, fn) => {
  const ref = campaignRef(cid);
  return db().runTransaction(async (tx) => {
    const [snap, pcs, npcs, mapDocs] = await Promise.all([tx.get(ref), tx.get(sub(cid, 'actors')), tx.get(sub(cid, 'npcs')), tx.get(sub(cid, 'maps'))]);
    if (!snap.exists) return { ok: false, reason: 'not-found' };
    const cur = snap.data();
    if (cur.lock && cur.lock.until > now) return { ok: false, reason: 'busy' };
    const actors = Object.fromEntries([...pcs.docs, ...npcs.docs].map((d) => [d.id, d.data()]));
    const maps = Object.fromEntries(mapDocs.docs.map((d) => [d.id, d.data()]));
    const had = new Set(Object.keys(maps));
    const world = new World({ campaign: { id: cid, ...cur }, actors, pages: {}, maps, uid });
    const result = fn(world);
    const sealed = ledger.seal(world.events, { headSeq: cur.headSeq || 0, headHash: cur.headHash || ledger.GENESIS });
    for (const e of sealed.events) tx.set(sub(cid, 'events').doc(ledger.docId(e.seq)), e);
    for (const id of world.dirtyActors) if (actors[id]?.kind === 'pc') tx.set(sub(cid, 'actors').doc(id), JSON.parse(JSON.stringify(actors[id])));
    for (const id of Object.keys(maps)) if (!had.has(id)) tx.set(sub(cid, 'maps').doc(id), maps[id]);
    for (const id of world.dirtyMaps) if (had.has(id) && maps[id]) tx.update(sub(cid, 'maps').doc(id), { place: maps[id].place });
    for (const id of had) if (!maps[id]) tx.delete(sub(cid, 'maps').doc(id));
    tx.update(ref, {
      board: world.campaign.board ? JSON.parse(JSON.stringify(world.campaign.board)) : null,
      combat: world.campaign.combat ? JSON.parse(JSON.stringify(world.campaign.combat)) : null,
      idCounter: world.counter, headSeq: sealed.headSeq, headHash: sealed.headHash, updatedAt: now,
      ...(world.extra ? { ...world.extra, 'public.turnOf': turnOfName(world) } : {}),
    });
    return { ok: true, result };
  });
};

const LOCK_MS = 5 * 60 * 1000;

/* Takes the campaign's turn lock, or refuses if another turn holds it. */
const acquireLock = async (cid, { uid, turnId, now = Date.now() }) =>
  db().runTransaction(async (tx) => {
    const ref = campaignRef(cid);
    const snap = await tx.get(ref);
    if (!snap.exists) return { ok: false, reason: 'not-found' };
    const c = snap.data();
    if (c.lock && c.lock.until > now) return { ok: false, reason: 'busy', holder: c.lock.uid };
    tx.update(ref, { lock: { uid, turnId, until: now + LOCK_MS } });
    return { ok: true };
  });

const releaseLock = async (cid, turnId) =>
  db().runTransaction(async (tx) => {
    const ref = campaignRef(cid);
    const snap = await tx.get(ref);
    if (snap.exists && snap.data().lock?.turnId === turnId) tx.update(ref, { lock: null });
  });

const addSpend = async (cid, usd, universeId = null) => {
  const add = { usd: FieldValue.increment(usd), turns: FieldValue.increment(1) };
  await Promise.all([sub(cid, 'spend'), ...(universeId ? [universeRef(universeId).collection('spend')] : [])]
    .map((c) => c.doc(dayKey()).set(add, { merge: true })));
};

/* Why no more may be spent today, or null. A campaign has its own limit, and
   a universe has one for all its campaigns, set by the host who pays. */
const overBudget = async (cid, c) => {
  const own = c.settings?.dailyBudgetUsd ?? 3;
  if ((await spentToday(cid)) >= own) return `Today's DM budget ($${own}) is used up. The campaign's owner can raise it in settings.`;
  if (!c.universeId) return null;
  const ref = universeRef(c.universeId);
  const [u, spent] = await Promise.all([ref.get(), ref.collection('spend').doc(dayKey()).get()]);
  const all = u.data()?.settings?.dailyBudgetUsd ?? 5;
  return (spent.data()?.usd || 0) >= all ? `Today's budget for the whole universe ($${all}) is used up. Its host can raise it.` : null;
};

const spentToday = async (cid) => {
  const s = await sub(cid, 'spend').doc(dayKey()).get();
  return s.exists ? s.data().usd || 0 : 0;
};

const allEvents = async (cid) => {
  const snap = await sub(cid, 'events').orderBy('seq').get();
  return snap.docs.map((d) => d.data());
};

// ── The novella ───────────────────────────────────────────────────────────

const chapterId = (voice, n) => `${voice}-${String(n).padStart(4, '0')}`;

const loadChapters = async (cid, voice) => {
  const snap = await sub(cid, 'novella').where('voice', '==', voice).get();
  return snap.docs.map((d) => d.data()).sort((a, b) => a.n - b.n);
};

const saveChapter = async (cid, chapter) => {
  await sub(cid, 'novella').doc(chapterId(chapter.voice, chapter.n)).set({ ...chapter, at: Date.now() });
};

const eventsFrom = async (cid, seq) => {
  const snap = await sub(cid, 'events').where('seq', '>=', seq).orderBy('seq').get();
  return snap.docs.map((d) => d.data());
};

/* One chapter is written at a time. Play goes on meanwhile: this is not the
   turn lock. Takes it when `until` is a time, lets it go when null. */
const novellaLock = async (cid, until, now = Date.now()) =>
  db().runTransaction(async (tx) => {
    const ref = campaignRef(cid);
    const held = (await tx.get(ref)).data()?.novellaUntil || 0;
    if (until && held > now) return false;
    tx.update(ref, { novellaUntil: until });
    return true;
  });

module.exports = {
  loadChapters, saveChapter, eventsFrom, novellaLock,
  universeRef, overBudget,
  db, rtdb, campaignRef, sub, liveRef, readApiKey, loadWorldData, commitTurn, boardChange, acquireLock, releaseLock,
  addSpend, spentToday, allEvents, publicCreatures, dayKey, FieldValue, status,
};
