// ---------------------------------------------------------------------------
// Lorekeeper: universes, the level above campaigns.
//
//   lk_universes/{id}      name, laws, hostUid, code, members, banned,
//                          campaigns (what the members' page lists), struck
//                          and settings (one daily budget for every campaign)
//     /canon/{cid__slug}   what one campaign contributes to one page
//     /spend/{day}         API spend per day, all campaigns together
//
// Whoever made the universe is its host. Members play in its campaigns and
// start their own. The host edits the laws, sets the budget, strikes canon
// and removes people.
// ---------------------------------------------------------------------------

const { HttpsError } = require('firebase-functions/v2/https');
const S = require('./store');
const C = require('./canon');

const MAX_MEMBERS = 50;
const MAX_CAMPAIGNS = 60;
const MAX_PER_MEMBER = 5;
const NO = (code, msg) => new HttpsError(code, msg);

const idOf = (v) => {
  const id = String(v || '');
  if (!/^[A-Za-z0-9]{10,40}$/.test(id)) throw NO('invalid-argument', 'Bad universe id.');
  return id;
};

const readMember = (snap, uid) => {
  if (!snap.exists) throw NO('not-found', 'No such universe.');
  const u = snap.data();
  if (!u.members?.[uid]) throw NO('permission-denied', 'You are not in this universe.');
  return u;
};
const readHost = (snap, uid) => {
  const u = readMember(snap, uid);
  if (u.hostUid !== uid) throw NO('permission-denied', 'Only the universe’s host can do that.');
  return u;
};

/* The change that lets someone in, or null if they already are. */
const admit = (u, uid, name) => {
  if (u.banned?.[uid]) throw NO('permission-denied', 'The host has removed you from this universe.');
  if (u.members?.[uid]) return null;
  if ((u.memberUids || []).length >= MAX_MEMBERS) throw NO('resource-exhausted', `That universe is full (${MAX_MEMBERS} people).`);
  return { [`members.${uid}`]: { name, joinedAt: Date.now() }, memberUids: S.FieldValue.arrayUnion(uid) };
};

const listing = (c) => ({
  name: c.name, ownerUid: c.ownerUid, ownerName: c.members[c.ownerUid]?.name || 'Someone', era: c.era || '',
  open: !!c.open, players: (c.memberUids || []).length, canon: c.canon !== false,
});

const checkRoom = (u, uid) => {
  const all = Object.values(u.campaigns || {});
  if (all.length >= MAX_CAMPAIGNS) throw NO('resource-exhausted', `A universe holds ${MAX_CAMPAIGNS} campaigns.`);
  if (u.hostUid !== uid && all.filter((c) => c.ownerUid === uid).length >= MAX_PER_MEMBER) throw NO('resource-exhausted', `You can run ${MAX_PER_MEMBER} campaigns in one universe.`);
};

/* Puts a campaign into a universe, or changes how it sits there: its era,
   whether members may walk in, and whether its story becomes canon. Its whole
   wiki goes in or comes out with that last one. */
const place = (cid, uid, change) =>
  S.db().runTransaction(async (tx) => {
    const ref = S.campaignRef(cid);
    const c = (await tx.get(ref)).data();
    if (!c || c.ownerUid !== uid) throw NO('permission-denied', 'Only the campaign owner can do that.');
    if (change.universeId && c.universeId) throw NO('failed-precondition', 'That campaign already belongs to a universe.');
    const next = { ...c, ...change };
    if (!next.universeId) throw NO('failed-precondition', 'Put the campaign in a universe first.');
    const uRef = S.universeRef(next.universeId);
    const u = readMember(await tx.get(uRef), uid);
    const entering = !c.universeId;
    if (entering) checkRoom(u, uid);
    const flows = next.canon !== false;
    const moved = entering || flows !== (c.canon !== false);
    const wiki = moved ? (await tx.get(S.sub(cid, 'wiki'))).docs.map((d) => d.data()) : [];

    const add = {};
    if (entering) {
      // Everyone at the table comes along, except anyone the host removed.
      const newcomers = (c.memberUids || []).filter((m) => !u.members[m] && !u.banned?.[m]);
      for (const m of newcomers) add[`members.${m}`] = { name: c.members[m].name, joinedAt: Date.now() };
      if (newcomers.length) add.memberUids = S.FieldValue.arrayUnion(...newcomers);
    }
    tx.update(ref, change);
    tx.update(uRef, { ...add, [`campaigns.${cid}`]: listing(next) });
    for (const page of wiki) {
      const doc = uRef.collection('canon').doc(C.contributionId(cid, page.slug));
      if (flows) tx.set(doc, { ...C.contribution(cid, page), at: Date.now() }); else tx.delete(doc);
    }
    return { universe: next.universeId };
  });

/* Takes someone out of one campaign: off the map, out of the fight, and out
   of the party. Their character's past stays in the log and the story. */
const unseat = (w, uid, host) => {
  const c = w.campaign;
  const m = c.members[uid];
  const a = m?.characterId ? w.actors[m.characterId] : null;
  if (a) {
    a.left = true;
    w.touch(a);
    if (c.board?.tokens) delete c.board.tokens[a.id];
    if (c.board?.trail) delete c.board.trail[a.id];
    const i = c.combat ? c.combat.order.findIndex((o) => o.id === a.id) : -1;
    if (i >= 0) {
      c.combat.order.splice(i, 1);
      if (i < c.combat.turn) c.combat.turn -= 1;
      else if (i === c.combat.turn) {
        c.combat.used = { attacks: 0, action: false };
        if (c.combat.turn >= c.combat.order.length) { c.combat.turn = 0; c.combat.round += 1; }
      }
      if (!w.pcs().length) c.combat = null;
    }
    if (!a.arriving) w.log('leave', `${a.name} leaves the party.`, {}, a.id);
  }
  w.extra = { [`members.${uid}`]: S.FieldValue.delete(), memberUids: S.FieldValue.arrayRemove(uid) };
  let owner = null;
  if (c.ownerUid === uid) {
    owner = host;
    w.extra.ownerUid = host.uid;
    if (!c.members[host.uid]) {
      w.extra[`members.${host.uid}`] = { name: host.name, characterId: null, joinedAt: Date.now() };
      // One field cannot be added to and taken from in one update.
      w.extra.memberUids = [...c.memberUids.filter((x) => x !== uid), host.uid];
    }
  }
  return { owner, players: c.memberUids.filter((x) => x !== uid).length + (owner && !c.members[host.uid] ? 1 : 0) };
};

/* Removes someone from the universe and from every campaign in it. The
   campaigns come first: if a turn is running in one, this stops there and can
   simply be asked for again. */
const removeMember = async (id, uid, target, World) => {
  const uRef = S.universeRef(id);
  const u = readHost(await uRef.get(), uid);
  if (target === uid) throw NO('failed-precondition', 'The host cannot be removed.');
  if (!u.members[target]) throw NO('not-found', 'They are not in this universe.');
  const host = { uid, name: u.members[uid].name };
  // Barred first, so they cannot walk into another table meanwhile.
  await uRef.update({ [`banned.${target}`]: u.members[target].name });
  const tables = await S.db().collection('lk_campaigns').where('universeId', '==', id).get();
  const busy = [];
  for (const d of tables.docs) {
    if (!(d.data().memberUids || []).includes(target)) continue;
    const r = await S.boardChange(d.id, { uid, World }, (w) => (w.campaign.members[target] ? unseat(w, target, host) : null));
    if (!r.ok) { busy.push(d.data().name); continue; }
    if (r.result) {
      await uRef.update({
        [`campaigns.${d.id}.players`]: r.result.players,
        ...(r.result.owner ? { [`campaigns.${d.id}.ownerUid`]: host.uid, [`campaigns.${d.id}.ownerName`]: host.name } : {}),
      });
    }
  }
  if (busy.length) throw NO('aborted', `The DM is mid-turn in ${busy.join(' and ')}. Wait a moment, then remove them again to finish.`);
  await uRef.update({ [`members.${target}`]: S.FieldValue.delete(), memberUids: S.FieldValue.arrayRemove(target) });
  return { ok: true };
};

/* The host strikes canon, or puts it back. */
const strike = async (id, uid, key, on) => {
  if (!/^[A-Za-z0-9]{10,40}(\/[a-z0-9-]{1,60}\/f\d{1,5})?$/.test(key)) throw NO('invalid-argument', 'No such canon.');
  const uRef = S.universeRef(id);
  readHost(await uRef.get(), uid);
  await uRef.update({ struck: on ? S.FieldValue.arrayUnion(key) : S.FieldValue.arrayRemove(key) });
  return { ok: true };
};

module.exports = { idOf, readMember, readHost, admit, listing, checkRoom, place, removeMember, strike };
