// ---------------------------------------------------------------------------
// Lorekeeper: Cloud Functions entry points (the AI Dungeon Master at
// /projects/lorekeeper).
//
//   lkCreateCampaign  callable, member of a universe → a new campaign in it
//   lkUniverse        callable → make a universe (admin); add a campaign to it
//                     (its owner); edit laws and budget, strike canon, remove
//                     people or let them back (host)
//   lkJoin            callable, signed in → join a campaign or universe with a
//                     code, or an open campaign in your universe
//   lkCreateCharacter callable, member → build a level 1 character (engine
//                     validates every choice)
//   lkBegin           callable, owner → session zero: the DM builds the
//                     opening scene into the wiki and narrates it
//   lkTurn            callable, member with a character → one player turn. The
//                     first turn of someone who joined late is their entrance
//   lkMap             callable, owner → add, show, put away or delete a map
//   lkMove            callable, member → walk your own token (no model call)
//   lkNovella         callable, member with a character → write the next
//                     chapter of the story as prose
//   lkVerify          callable, member → walk the event log's hash chain
//   lkSettings        callable, owner → model, effort, daily budget, tone
//   lkSetKey          callable, admin → store the Anthropic API key
//   lkKeyStatus       callable, admin → is a key stored, and does it work
//
// A turn: take the campaign's lock, load it into a World, log what the
// player typed, run the DM model's tool loop against the World (streaming
// narration to the Realtime Database), log the narration, then commit the
// World and its sealed events in one transaction and release the lock.
// If the API fails partway, whatever the engine already resolved is still
// committed: a roll, once made, is never thrown away and re-rolled.
// ---------------------------------------------------------------------------

const crypto = require('crypto');
const { onCall, HttpsError } = require('firebase-functions/v2/https');
const { isAdminToken } = require('../seasonalbox/config');
const S = require('./store');
const R = require('./rules');
const B = require('./board');
const ledger = require('./ledger');
const { World, ToolError } = require('./tools');
const { buildContext } = require('./context');
const { SYSTEM, SETUP } = require('./prompts');
const E = require('./entrance');
const U = require('./universe');
const N = require('./novella');
const { runDm, clientFor, describeError, DEFAULT_MODEL, MODELS, EFFORTS } = require('./llm');

const OPTS = { cors: true, memory: '256MiB', timeoutSeconds: 60 };
const TURN_OPTS = { cors: true, memory: '512MiB', timeoutSeconds: 300, maxInstances: 10 };

const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

const requireAuth = (request) => {
  if (!request.auth) throw new HttpsError('unauthenticated', 'Sign in first.');
  return request.auth.uid;
};
const requireAdmin = (request) => {
  requireAuth(request);
  if (!isAdminToken(request.auth.token)) throw new HttpsError('permission-denied', 'Only the site owner can do that.');
};
const cleanText = (v, max) => String(v || '').replace(/\s+/g, ' ').trim().slice(0, max);
const cidOf = (data) => {
  const cid = String(data?.cid || '');
  if (!/^[A-Za-z0-9]{10,40}$/.test(cid)) throw new HttpsError('invalid-argument', 'Bad campaign id.');
  return cid;
};

const loadMember = async (cid, uid) => {
  const snap = await S.campaignRef(cid).get();
  if (!snap.exists) throw new HttpsError('not-found', 'No such campaign.');
  const c = snap.data();
  if (!c.members?.[uid]) throw new HttpsError('permission-denied', 'You are not in this campaign.');
  return c;
};

const newCode = async () => {
  for (let i = 0; i < 20; i++) {
    let code = '';
    for (let k = 0; k < 6; k++) code += CODE_ALPHABET[crypto.randomInt(CODE_ALPHABET.length)];
    const ref = S.db().collection('lk_codes').doc(code);
    if (!(await ref.get()).exists) return code;
  }
  throw new HttpsError('internal', 'Could not make a join code.');
};

exports.lkCreateCampaign = onCall(OPTS, async (request) => {
  const uid = requireAuth(request);
  const universeId = U.idOf(request.data?.universe);
  const era = cleanText(request.data?.era, 120);
  const open = request.data?.open === true;
  const name = cleanText(request.data?.name, 60);
  const premise = cleanText(request.data?.premise, 1200);
  const tone = cleanText(request.data?.tone, 200) || 'heroic adventure, light humour, PG';
  const playerName = cleanText(request.data?.playerName, 30) || 'Someone';
  if (!name) throw new HttpsError('invalid-argument', 'Give the campaign a name.');
  const code = await newCode();
  const ref = S.db().collection('lk_campaigns').doc();
  const now = Date.now();
  const campaign = {
    name, premise, tone, code, ownerUid: uid, universeId, era, open, canon: true,
    members: { [uid]: { name: playerName, characterId: null, joinedAt: now } },
    memberUids: [uid],
    scene: { location: null, day: 1, hour: 8 },
    combat: null, board: null, idCounter: 0, headSeq: 0, headHash: ledger.GENESIS,
    recentPages: [], public: { creatures: [], turnOf: null }, lock: null, started: false,
    settings: { model: DEFAULT_MODEL, effort: 'medium', dailyBudgetUsd: 3 },
    createdAt: now, updatedAt: now,
  };
  await S.db().runTransaction(async (tx) => {
    const uRef = S.universeRef(universeId);
    const u = U.readMember(await tx.get(uRef), uid);
    if (u.banned?.[uid]) throw new HttpsError('permission-denied', 'The host has removed you from this universe.');
    U.checkRoom(u, uid);
    tx.set(ref, campaign);
    tx.set(S.db().collection('lk_codes').doc(code), { cid: ref.id, createdAt: now });
    tx.update(uRef, { [`campaigns.${ref.id}`]: U.listing(campaign) });
  });
  return { cid: ref.id, code };
});

exports.lkJoin = onCall(OPTS, async (request) => {
  const uid = requireAuth(request);
  const code = cleanText(request.data?.code, 10).toUpperCase().replace(/[^A-Z0-9]/g, '');
  const name = cleanText(request.data?.name, 30);
  if (!name) throw new HttpsError('invalid-argument', 'Tell the table your name.');
  let cid;
  const walkIn = !!request.data?.cid;
  if (walkIn) cid = cidOf(request.data);
  else {
    const link = code ? await S.db().collection('lk_codes').doc(code).get() : null;
    if (!link?.exists) throw new HttpsError('not-found', 'Nothing has that code.');
    if (link.data().universe) {
      const universe = link.data().universe;
      await S.db().runTransaction(async (tx) => {
        const ref = S.universeRef(universe);
        const add = U.admit((await tx.get(ref)).data(), uid, name);
        if (add) tx.update(ref, add);
      });
      return { universe };
    }
    cid = link.data().cid;
  }
  await S.db().runTransaction(async (tx) => {
    const ref = S.campaignRef(cid);
    const c = (await tx.get(ref)).data();
    if (!c) throw new HttpsError('not-found', 'No such campaign.');
    if (c.members?.[uid]) return;
    // A table in a universe: whoever sits down is let into the universe too.
    const uRef = c.universeId ? S.universeRef(c.universeId) : null;
    const u = uRef ? (await tx.get(uRef)).data() : null;
    if (walkIn && !(c.open && u?.members?.[uid])) throw new HttpsError('permission-denied', 'That campaign needs a code.');
    const add = u ? U.admit(u, uid, name) : null;
    if ((c.memberUids || []).length >= 8) throw new HttpsError('resource-exhausted', 'That table is full (8 players).');
    tx.update(ref, {
      [`members.${uid}`]: { name, characterId: null, joinedAt: Date.now() },
      memberUids: S.FieldValue.arrayUnion(uid),
    });
    if (uRef) tx.update(uRef, { ...add, [`campaigns.${cid}.players`]: (c.memberUids || []).length + 1 });
  });
  return { cid };
});

const budgetOf = (v) => {
  const b = Number(v);
  if (!(b >= 0 && b <= 100)) throw new HttpsError('invalid-argument', 'Budget is 0 to 100 dollars a day.');
  return b;
};
const cleanLaws = (v) => String(v || '').replace(/\r/g, '').replace(/\n{3,}/g, '\n\n').trim().slice(0, 4000);

exports.lkUniverse = onCall(OPTS, async (request) => {
  const uid = requireAuth(request);
  const d = request.data || {};
  if (d.action === 'create') {
    // Everything played in a universe runs on the site owner's key.
    requireAdmin(request);
    const name = cleanText(d.name, 60);
    if (!name) throw new HttpsError('invalid-argument', 'Give the universe a name.');
    const code = await newCode();
    const ref = S.db().collection('lk_universes').doc();
    const now = Date.now();
    const batch = S.db().batch();
    batch.set(ref, {
      name, laws: cleanLaws(d.laws), hostUid: uid, code,
      members: { [uid]: { name: cleanText(d.playerName, 30) || 'Host', joinedAt: now } }, memberUids: [uid],
      banned: {}, campaigns: {}, struck: [], settings: { dailyBudgetUsd: 5 }, createdAt: now,
    });
    batch.set(S.db().collection('lk_codes').doc(code), { universe: ref.id, createdAt: now });
    await batch.commit();
    return { universe: ref.id, code };
  }
  const id = U.idOf(d.universe);
  if (d.action === 'adopt') return U.place(cidOf(d), uid, { universeId: id, era: cleanText(d.era, 120), canon: true, open: false });
  if (d.action === 'edit') {
    const ref = S.universeRef(id);
    U.readHost(await ref.get(), uid);
    const update = {};
    if (d.name !== undefined) { update.name = cleanText(d.name, 60); if (!update.name) throw new HttpsError('invalid-argument', 'Give the universe a name.'); }
    if (d.laws !== undefined) update.laws = cleanLaws(d.laws);
    if (d.dailyBudgetUsd !== undefined) update['settings.dailyBudgetUsd'] = budgetOf(d.dailyBudgetUsd);
    if (Object.keys(update).length) await ref.update(update);
    return { ok: true };
  }
  if (d.action === 'strike' || d.action === 'restore') return U.strike(id, uid, String(d.key || ''), d.action === 'strike');
  if (d.action === 'remove') return U.removeMember(id, uid, String(d.uid || ''), World);
  if (d.action === 'readmit') {
    const ref = S.universeRef(id);
    const u = U.readHost(await ref.get(), uid);
    const who = String(d.uid || '');
    if (!Object.hasOwn(u.banned || {}, who)) throw new HttpsError('not-found', 'They have not been removed.');
    await ref.update({ [`banned.${who}`]: S.FieldValue.delete() });
    return { ok: true };
  }
  throw new HttpsError('invalid-argument', 'Unknown universe action.');
});

exports.lkCreateCharacter = onCall(OPTS, async (request) => {
  const uid = requireAuth(request);
  const cid = cidOf(request.data);
  const d = request.data || {};
  return S.db().runTransaction(async (tx) => {
    const ref = S.campaignRef(cid);
    const snap = await tx.get(ref);
    if (!snap.exists) throw new HttpsError('not-found', 'No such campaign.');
    const c = snap.data();
    if (!c.members?.[uid]) throw new HttpsError('permission-denied', 'You are not in this campaign.');
    if (c.members[uid].characterId) throw new HttpsError('already-exists', 'You already have a character here.');
    const id = `p${(c.idCounter || 0) + 1}`;
    let sheet;
    try {
      sheet = R.createCharacter({ id, ownerUid: uid, name: d.name, race: d.race, cls: d.cls, scores: d.scores, skills: d.skills });
    } catch (e) {
      if (e instanceof R.RuleError) throw new HttpsError('invalid-argument', e.message);
      throw e;
    }
    sheet.description = cleanText(d.description, 300);
    // Made after the start, or while the opening is being written: they wait
    // outside the story for their entrance.
    sheet.arriving = !!c.started || (c.lock?.until || 0) > Date.now();
    tx.set(S.sub(cid, 'actors').doc(id), sheet);
    tx.update(ref, { idCounter: (c.idCounter || 0) + 1, [`members.${uid}.characterId`]: id });
    return { id };
  });
});

exports.lkSettings = onCall(OPTS, async (request) => {
  const uid = requireAuth(request);
  const cid = cidOf(request.data);
  const c = await loadMember(cid, uid);
  if (c.ownerUid !== uid) throw new HttpsError('permission-denied', 'Only the campaign owner can change settings.');
  const d = request.data || {};
  const settings = { ...c.settings };
  if (d.model !== undefined) { if (!MODELS.includes(d.model)) throw new HttpsError('invalid-argument', 'Unknown model.'); settings.model = d.model; }
  if (d.effort !== undefined) { if (!EFFORTS.includes(d.effort)) throw new HttpsError('invalid-argument', 'Unknown effort.'); settings.effort = d.effort; }
  if (d.dailyBudgetUsd !== undefined) settings.dailyBudgetUsd = budgetOf(d.dailyBudgetUsd);
  const update = { settings };
  if (d.tone !== undefined) update.tone = cleanText(d.tone, 200);
  await S.campaignRef(cid).update(update);
  if (c.universeId) {
    const sits = {};
    if (d.era !== undefined) sits.era = cleanText(d.era, 120);
    if (typeof d.open === 'boolean') sits.open = d.open;
    if (typeof d.canon === 'boolean') sits.canon = d.canon;
    if (Object.keys(sits).length) await U.place(cid, uid, sits);
  }
  return { settings };
});

exports.lkSetKey = onCall(OPTS, async (request) => {
  requireAdmin(request);
  const key = String(request.data?.apiKey || '').trim();
  if (!/^sk-ant-[A-Za-z0-9_-]{20,}$/.test(key)) throw new HttpsError('invalid-argument', 'That does not look like an Anthropic API key.');
  await S.db().collection('lk_secrets').doc('anthropic').set({ apiKey: key, setAt: Date.now() });
  return { ok: true };
});

exports.lkKeyStatus = onCall(OPTS, async (request) => {
  requireAdmin(request);
  const key = await S.readApiKey();
  if (!key) return { ok: false, message: 'No key saved yet.' };
  try {
    await clientFor(key).models.retrieve(DEFAULT_MODEL);
    return { ok: true, message: 'Key works.' };
  } catch (e) {
    return { ok: false, message: describeError(e) };
  }
});

exports.lkVerify = onCall({ ...OPTS, timeoutSeconds: 120 }, async (request) => {
  const uid = requireAuth(request);
  const cid = cidOf(request.data);
  const c = await loadMember(cid, uid);
  const events = await S.allEvents(cid);
  const r = ledger.verify(events);
  const headOk = r.ok && events.length === (c.headSeq || 0) && (events.length ? r.head === c.headHash : true);
  return { ...r, ok: r.ok && headOk, headMatches: headOk };
});

// ── The map ───────────────────────────────────────────────────────────────

const changeBoard = async (cid, uid, fn) => {
  let r;
  try {
    r = await S.boardChange(cid, { uid, World }, fn);
  } catch (e) {
    if (e instanceof R.RuleError || e instanceof ToolError) throw new HttpsError('failed-precondition', e.message);
    throw e;
  }
  if (!r.ok) throw new HttpsError(r.reason === 'busy' ? 'aborted' : 'not-found', r.reason === 'busy' ? 'The DM is resolving a turn. Try again in a moment.' : 'No such campaign.');
  return r.result;
};

exports.lkMap = onCall(OPTS, async (request) => {
  const uid = requireAuth(request);
  const cid = cidOf(request.data);
  const c = await loadMember(cid, uid);
  if (c.ownerUid !== uid) throw new HttpsError('permission-denied', 'Only the campaign owner sets out maps.');
  const { action, mapId, map } = request.data || {};
  if (action === 'add' && JSON.stringify(map ?? null).length > 200000) throw new HttpsError('invalid-argument', 'That map file is too big.');
  return changeBoard(cid, uid, (w) => {
    if (w.campaign.combat) throw new ToolError('Finish the fight before changing the map.');
    if (action === 'hide') { B.hideMap(w); return {}; }
    if (action === 'add') {
      if (Object.keys(w.maps).length >= B.MAX_MAPS) throw new ToolError(`A campaign holds ${B.MAX_MAPS} maps. Delete one first.`);
      const clean = B.cleanMap(map);
      const id = w.nextId('map');
      w.maps[id] = { id, name: clean.name, map: clean, place: null, addedAt: Date.now() };
      B.showMap(w, id);
      w.log('board', `A map is laid on the table: ${clean.name}.`, { map: id });
      return { mapId: id };
    }
    if (typeof mapId !== 'string' || !Object.hasOwn(w.maps, mapId)) throw new ToolError('No such map.');
    if (action === 'show') {
      B.showMap(w, mapId);
      w.log('board', `A map is laid on the table: ${w.maps[mapId].name}.`, { map: mapId });
      return { mapId };
    }
    if (action === 'delete') {
      if (w.campaign.board?.mapId === mapId) B.hideMap(w);
      delete w.maps[mapId];
      return {};
    }
    throw new ToolError('Unknown map action.');
  });
});

exports.lkMove = onCall(OPTS, async (request) => {
  const uid = requireAuth(request);
  const cid = cidOf(request.data);
  const c = await loadMember(cid, uid);
  const { actorId, x, y } = request.data || {};
  return changeBoard(cid, uid, (w) => {
    const a = typeof actorId === 'string' && Object.hasOwn(w.actors, actorId) ? w.actors[actorId] : null;
    if (!a || a.kind !== 'pc') throw new ToolError('That is not a character you can move.');
    const mine = a.ownerUid === uid;
    if (!mine && c.ownerUid !== uid) throw new ToolError(`Only ${a.name}'s player moves them.`);
    if (!mine && w.campaign.combat) throw new ToolError(`In a fight, only ${a.name}'s player moves them.`);
    // The owner laying out the table may set anyone anywhere.
    return B.drag(w, a, x, y, { arrange: c.ownerUid === uid });
  });
});

// ── Turns ─────────────────────────────────────────────────────────────────

/* Writes the live narration to the Realtime Database at most every 300ms. */
const liveWriter = (cid, base) => {
  const ref = S.liveRef(cid);
  let pending = null;
  let timer = null;
  let last = 0;
  const flush = async () => {
    timer = null;
    if (pending === null) return;
    const text = pending;
    pending = null;
    last = Date.now();
    await ref.update({ text, at: last }).catch(() => {});
  };
  return {
    start: () => ref.set({ ...base, status: 'thinking', text: '', at: Date.now() }).catch(() => {}),
    text: (t) => {
      pending = t;
      if (!timer) timer = setTimeout(flush, Math.max(0, 300 - (Date.now() - last)));
    },
    done: async (fields) => {
      if (timer) clearTimeout(timer);
      timer = null;
      pending = null;
      await ref.update({ ...fields, at: Date.now() }).catch(() => {});
    },
  };
};

const runTurn = async ({ cid, uid, mode, text }) => {
  const key = await S.readApiKey();
  if (!key) throw new HttpsError('failed-precondition', 'The site owner has not set an API key yet.');
  const c0 = await loadMember(cid, uid);
  const over = await S.overBudget(cid, c0);
  if (over) throw new HttpsError('resource-exhausted', over);

  const turnId = crypto.randomUUID();
  const lock = await S.acquireLock(cid, { uid, turnId });
  if (!lock.ok) throw new HttpsError(lock.reason === 'busy' ? 'aborted' : 'not-found', lock.reason === 'busy' ? 'The DM is still resolving another turn. Wait a moment.' : 'No such campaign.');

  let live = null;
  try {
    const data = await S.loadWorldData(cid);
    const member = data.campaign.members[uid];
    const actorId = member.characterId;
    const world = new World({ campaign: data.campaign, actors: data.actors, pages: data.pages, maps: data.maps, universe: data.universe, uid, turnId });
    B.flushTrail(world);
    const actor = actorId ? world.actors[actorId] : null;
    if (mode === 'setup') {
      // Everyone made by now is in the opening scene.
      for (const a of Object.values(world.actors)) if (a.kind === 'pc') { a.arriving = false; world.touch(a); }
    } else if (actor) {
      const old = Object.values(world.actors).filter((a) => a.kind === 'pc' && typeof a.arriving !== 'boolean');
      if (old.length) {
        const all = await S.allEvents(cid);
        for (const a of old) { a.arriving = E.isWaiting(a, data.campaign.members[a.ownerUid], all); world.touch(a); }
      }
      if (actor.arriving) mode = 'enter';
    }
    if (mode === 'turn' && !text) throw new HttpsError('invalid-argument', 'Say what you do.');
    if (mode === 'enter') E.enter(world, actor);
    B.seatParty(world);
    live = liveWriter(cid, { turnId, uid, who: actor?.name || member.name, mode });
    await live.start();

    if (mode === 'setup') {
      world.log('session', 'Session zero: the Dungeon Master sets the scene.', { premise: data.campaign.premise });
      world.campaign.started = true;
      world.campaignDirty = true;
    } else if (text) {
      world.log('say', `${actor ? actor.name : member.name}: ${text}`, { text, player: member.name }, actorId || null);
    }

    const userText = buildContext({
      campaign: data.campaign, actors: world.actors, pages: world.pages,
      // The steps players took since the last turn come in just before this one.
      recent: [...data.events, ...world.events.filter((e) => e.type === 'step')].filter((e) => e.type !== 'narration').slice(-20),
      narrations: data.events.filter((e) => e.type === 'narration').slice(-3).map((e) => e.data.text),
      actorId, playerName: member.name, text, mode, world,
    });
    const system = mode === 'setup' ? `${SYSTEM}\n\n${SETUP}` : SYSTEM;

    let result;
    let failure = null;
    try {
      result = await runDm({
        client: clientFor(key), model: data.campaign.settings?.model || DEFAULT_MODEL,
        effort: data.campaign.settings?.effort || 'medium', world, system, userText, onText: live.text,
      });
    } catch (e) {
      failure = describeError(e);
      // An opening or an entrance that fails saves nothing, so it can be tried again.
      if (mode === 'setup') throw new HttpsError('unavailable', `The DM could not start: ${failure}`);
      if (mode === 'enter') throw new HttpsError('unavailable', `The entrance could not be written: ${failure}`);
      result = { narration: `(The DM was interrupted: ${failure} Anything already rolled stands.)`, cost: 0, trace: [] };
    }
    world.log('narration', result.narration.slice(0, 280), { text: result.narration, model: result.servedBy || null });

    const committed = await S.commitTurn(cid, world, { turnId });
    if (result.cost) await S.addSpend(cid, result.cost, c0.universeId);
    await live.done({ status: failure ? 'error' : 'done', text: result.narration, error: failure });
    return { ok: !failure, narration: result.narration, headSeq: committed.headSeq, error: failure };
  } catch (e) {
    await S.releaseLock(cid, turnId).catch(() => {});
    if (live) await live.done({ status: 'error', error: e instanceof HttpsError ? e.message : 'The turn could not be saved. Try again.' });
    if (e instanceof HttpsError) throw e;
    console.error('lorekeeper turn failed', e);
    throw new HttpsError('internal', 'The turn could not be saved. Try again.');
  }
};

exports.lkBegin = onCall(TURN_OPTS, async (request) => {
  const uid = requireAuth(request);
  const cid = cidOf(request.data);
  const c = await loadMember(cid, uid);
  if (c.ownerUid !== uid) throw new HttpsError('permission-denied', 'Only the campaign owner starts the adventure.');
  // A campaign whose opening failed before the DM said anything may try again.
  if (c.started && (await S.allEvents(cid)).some((e) => e.type === 'narration' && e.data?.model)) throw new HttpsError('failed-precondition', 'This campaign has already begun.');
  const anyCharacter = Object.values(c.members || {}).some((m) => m.characterId);
  if (!anyCharacter) throw new HttpsError('failed-precondition', 'At least one player needs a character first.');
  return runTurn({ cid, uid, mode: 'setup', text: '' });
});

exports.lkTurn = onCall(TURN_OPTS, async (request) => {
  const uid = requireAuth(request);
  const cid = cidOf(request.data);
  const text = String(request.data?.text || '').trim().slice(0, 1500);
  const c = await loadMember(cid, uid);
  if (!c.started) throw new HttpsError('failed-precondition', 'The adventure has not begun yet.');
  if (!c.members[uid].characterId) throw new HttpsError('failed-precondition', 'Make a character first.');
  return runTurn({ cid, uid, mode: 'turn', text });
});

// ── The novella ───────────────────────────────────────────────────────────

/* Writes the next chapter in one voice and says whether more is waiting. The
   page calls it until `done`, so a long campaign never outlives one call. */
exports.lkNovella = onCall(TURN_OPTS, async (request) => {
  const uid = requireAuth(request);
  const cid = cidOf(request.data);
  const c = await loadMember(cid, uid);
  if (!c.members[uid].characterId) throw new HttpsError('failed-precondition', 'Make a character first.');
  const pcs = (await S.sub(cid, 'actors').get()).docs.map((d) => d.data()).filter((a) => a.kind === 'pc' && !a.arriving);
  const voice = String(request.data?.voice || N.NARRATOR);
  if (voice !== N.NARRATOR && !pcs.some((a) => a.id === voice)) throw new HttpsError('invalid-argument', 'No such storyteller.');
  const key = await S.readApiKey();
  if (!key) throw new HttpsError('failed-precondition', 'The site owner has not set an API key yet.');
  const over = await S.overBudget(cid, c);
  if (over) throw new HttpsError('resource-exhausted', over);

  if (!(await S.novellaLock(cid, Date.now() + 5 * 60 * 1000))) throw new HttpsError('aborted', 'A chapter is already being written. It will appear here when it is done.');
  try {
    const chapters = await S.loadChapters(cid, voice);
    const events = await S.eventsFrom(cid, N.fromSeqOf(chapters));
    const next = N.plan(chapters, events);
    if (!next) return { done: true, wrote: null };
    const pages = (await S.sub(cid, 'wiki').get()).docs.map((d) => d.data());
    const { chapter, cost } = await N.writeChapter({ client: clientFor(key), model: c.settings?.model || DEFAULT_MODEL, campaign: c, pcs, pages, voice, chapters, ...next });
    await S.saveChapter(cid, chapter);
    if (cost) await S.addSpend(cid, cost, c.universeId);
    return { done: chapter.open || !N.plan([...chapters.filter((x) => x.n < chapter.n), chapter], events), wrote: chapter.n };
  } catch (e) {
    if (e instanceof HttpsError) throw e;
    if (e.cost) await S.addSpend(cid, e.cost, c.universeId).catch(() => {});
    console.error('lorekeeper novella failed', e);
    throw new HttpsError('unavailable', e instanceof N.NovellaError ? e.message : `The chapter could not be written: ${describeError(e)}`);
  } finally {
    await S.novellaLock(cid, null).catch(() => {});
  }
});
