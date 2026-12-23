// ---------------------------------------------------------------------------
// Lorekeeper: assembling what the model sees on a turn.
//
// A turn is a fresh conversation: system prompt, tools, then one user
// message built here. Continuity comes from the wiki and the log, not from a
// growing chat transcript, so a campaign of a thousand turns costs the same
// per turn as its first.
//
// The message has, in order:
//   the campaign premise and tone
//   the universe it is set in: its laws, and canon from its other campaigns
//   where and when the party is, from the scene and the location's page
//   the party and anything else on stage, with ids, from the engine
//   the fight, if there is one: order, whose turn, what they have left
//   the battle map, if one is on the table: places, positions, distances
//   the wiki pages this moment touches: the location, pages named in what
//     the player typed, pages linked from those, and pages recorded lately
//   the recent log (rolls and events) and the last few narrations
//   who is acting and what they typed
//
// The model is the DM, so it sees DM-only facts, marked as such. Players
// never see this message.
// ---------------------------------------------------------------------------

const W = require('./wiki');
const R = require('./rules');
const { hourText } = require('./tools');
const B = require('./board');
const entrance = require('./entrance');
const C = require('./canon');

const MAX_PAGE_CHARS = 9000;

const statLine = (a) => {
  const s = R.sheetSummary(a);
  const hp = `HP ${s.hp}/${s.maxHp}${s.tempHp ? ` (+${s.tempHp} temp)` : ''}`;
  const cond = s.conditions.length ? `, ${s.conditions.join(', ')}` : '';
  if (a.kind === 'pc') {
    const dying = a.hp <= 0 ? (a.death.dead ? ', DEAD' : a.death.stable ? ', stable at 0' : `, DYING (${a.death.successes}S/${a.death.failures}F)`) : '';
    const slots = s.slotsLeft ? `, slots left ${s.slotsLeft.map((n, i) => `L${i + 1}:${n}`).join(' ')}` : '';
    const spells = s.spells?.length ? `, spells ${s.spells.join(', ')}` : '';
    return `- ${a.id}: ${a.name}, level ${a.level} ${a.race} ${a.cls}, ${hp}, AC ${s.ac}${cond}${dying}; weapons ${s.weapons.join(', ')}${spells}${slots}; ${a.gold} gp; carries ${(a.inventory || []).map((i) => (i.qty > 1 ? `${i.name} x${i.qty}` : i.name)).join(', ')}${a.description ? `; about them: ${a.description}` : ''}`;
  }
  return `- ${a.id}: ${a.name} (${a.monster}), ${a.dead ? 'DEAD' : `${hp}, AC ${s.ac}${cond}; attacks ${s.attacks.join(', ')}`}`;
};

const buildContext = ({ campaign, actors, pages, recent, narrations, actorId, playerName, text, mode = 'turn', world = null }) => {
  const out = [];
  out.push(`# Campaign: ${campaign.name}`);
  if (campaign.premise) out.push(`Premise: ${campaign.premise}`);
  out.push(`Tone: ${campaign.tone || 'heroic adventure, light humour, PG'}`);

  const sc = campaign.scene || {};
  const loc = sc.location && pages[sc.location];
  out.push(`\n# Now\nDay ${sc.day ?? 1}, ${hourText(sc.hour ?? 8)}. Location: ${loc ? loc.title : 'not yet set'}.`);

  const list = Object.values(actors);
  const pcs = list.filter((a) => a.kind === 'pc' && !a.arriving && !a.left);
  const waiting = list.filter((a) => a.kind === 'pc' && a.arriving && !a.left);
  const gone = list.filter((a) => a.kind === 'pc' && a.left && !a.arriving);
  const npcs = list.filter((a) => a.kind === 'npc' && (!a.dead || campaign.combat?.spawned?.includes(a.id)));
  out.push(`\n# Party\n${pcs.map(statLine).join('\n') || '(no characters yet)'}`);
  if (waiting.length) out.push(`Not in the story yet, so leave them out: ${waiting.map((a) => a.name).join(', ')}.`);
  if (gone.length) out.push(`Their player has left the table, so they are no longer with the party: ${gone.map((a) => a.name).join(', ')}.`);
  if (npcs.length) out.push(`\n# Creatures on stage\n${npcs.map(statLine).join('\n')}`);

  const c = campaign.combat;
  if (c) {
    const cur = c.order[c.turn];
    const order = c.order.map((o, i) => `${i === c.turn ? '>' : ' '} ${actors[o.id]?.name || o.id} (${o.id}) init ${o.total}${R.isDead(actors[o.id] || {}) ? ' [dead]' : ''}`).join('\n');
    const used = c.used?.action ? `has used their action${c.used.attacks ? ` (${c.used.attacks} attack${c.used.attacks > 1 ? 's' : ''})` : ''}` : 'has not acted yet';
    out.push(`\n# Combat: round ${c.round}\n${order}\nIt is ${actors[cur.id]?.name}'s turn; they ${used}.`);
  }

  const map = world && B.describe(world, actorId);
  if (map) out.push(`\n${map}`);

  // Which pages this moment touches.
  const starts = [];
  if (loc) starts.push(loc.slug);
  for (const s of W.mentioned(pages, text)) if (!starts.includes(s)) starts.push(s);
  for (const s of campaign.recentPages || []) if (!starts.includes(s)) starts.push(s);
  const slugs = W.neighborhood(pages, starts, 'dm', { depth: 1, cap: 14 });
  let budget = MAX_PAGE_CHARS;
  const rendered = [];
  for (const s of slugs) {
    const r = W.render(pages[s], 'dm');
    if (!r) continue;
    if (r.length > budget) break;
    budget -= r.length;
    rendered.push(r);
  }
  const others = Object.values(pages).filter((p) => !slugs.includes(p.slug)).map((p) => p.title);
  out.push(`\n# Wiki (canon)\n${rendered.join('\n\n') || '(empty: nothing has been recorded yet)'}`);
  if (others.length) out.push(`Other pages exist (use wiki_lookup): ${others.slice(0, 40).join(', ')}${others.length > 40 ? ', ...' : ''}`);

  if (world?.universe) out.push(`\n${C.describe(world.universe, starts, `${text || ''} ${mode === 'setup' ? campaign.premise || '' : ''}`)}`);

  if (recent.length) out.push(`\n# Recent log (oldest first)\n${recent.map((e) => `- ${e.summary}`).join('\n')}`);
  if (narrations.length) out.push(`\n# Recent narration (oldest first)\n${narrations.map((n) => `> ${n.replace(/\n+/g, ' ')}`).join('\n')}`);

  if (mode === 'setup') {
    out.push('\n# Session zero\nNo one has acted yet. Open the campaign.');
  } else if (mode === 'enter') {
    out.push(`\n${entrance.brief({ actor: actors[actorId], playerName, text: String(text || '').slice(0, 1500), fighting: !!campaign.combat })}`);
  } else {
    const who = actors[actorId];
    out.push(`\n# Acting now\n${who ? `${who.name} (${who.id})` : 'A player with no character'}, played by ${playerName || 'a player'}, says:\n"""\n${String(text).slice(0, 1500)}\n"""`);
  }
  return out.join('\n');
};

module.exports = { buildContext, statLine };
