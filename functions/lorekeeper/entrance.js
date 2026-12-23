// ---------------------------------------------------------------------------
// Lorekeeper: a character who joins after the adventure has begun.
//
// They are made like any other, but wait outside the story (`arriving`) until
// their player's first turn. That turn is their entrance: the engine brings
// them up to the party's experience, puts them on the map and, in a fight, in
// the turn order, and the DM writes how they arrive.
// ---------------------------------------------------------------------------

const R = require('./rules');

/* Characters made before `arriving` existed carry no flag. One counts as
   waiting if its player joined after the opening scene and has not acted.
   The page asks the same question: apps/lorekeeper/js/entrance.js. */
const isWaiting = (actor, member, events) => {
  if (!actor || actor.kind !== 'pc') return false;
  if (typeof actor.arriving === 'boolean') return actor.arriving;
  const opening = events.find((e) => e.type === 'narration' && e.data?.model);
  return !!opening && (member?.joinedAt || 0) > opening.at && !events.some((e) => e.type === 'say' && e.actor === actor.id);
};

/* Brings a waiting character into the world. */
const enter = (w, actor) => {
  const party = w.pcs().filter((p) => p.id !== actor.id && !R.isDead(p));
  actor.arriving = false;
  const behind = party.length ? Math.min(...party.map((p) => p.xp)) - actor.xp : 0;
  if (behind > 0) R.awardXp(actor, behind);
  let fight = '';
  if (w.campaign.combat && !w.campaign.combat.order.some((o) => o.id === actor.id)) {
    const roll = R.joinFight(w.campaign.combat, actor, w.rng);
    w.campaignDirty = true;
    fight = ` Initiative ${roll.total}.`;
  }
  w.touch(actor);
  w.log('join', `${actor.name} joins the party${actor.level > 1 ? ` at level ${actor.level}` : ''}.${fight}`, { level: actor.level, xp: actor.xp }, actor.id);
};

/* What the DM is asked for, in place of the usual "acting now". */
const brief = ({ actor, playerName, text, fighting }) => `# An entrance
${actor.name} (${actor.id}), played by ${playerName || 'a player'}, joins the adventure now. They have not been part of it until this moment, and the party does not know them unless their player says so.${actor.description ? `\nAbout them: ${actor.description}` : ''}
${text ? `Their player says how they arrive:\n"""\n${text}\n"""` : 'Their player leaves the manner of it to you.'}

Bring them into the scene the party is in. Use what is already true: the place, the hour, the quest, people the party has met. Give them a reason to be here and a reason to fall in with the party. If what their player says does not fit the rules or the place, keep its spirit and make it fit.
- record_fact one party-visible fact about who they are and how they came to the party.
- ${fighting ? 'A fight is on. They reach its edge now and act when their turn comes: the engine has put them in the order. Do not act for them, and do not call next_turn.' : 'This turn is only the entrance. Do not move the party, pass time, start a fight or call for rolls.'}
- Narrate to the whole table, naming ${actor.name} instead of saying "you". Show what the party sees and hears as they arrive. Do not decide what any other player's character says, does or thinks of them, and give ${actor.name} no words or feelings beyond what their player offered.
- End with the newcomer and the party face to face${fighting ? ' in the thick of it, and say whose turn it is' : ', the next move open to all of them'}.`;

module.exports = { isWaiting, enter, brief };
