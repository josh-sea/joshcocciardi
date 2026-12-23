// ---------------------------------------------------------------------------
// Lorekeeper: the tools the Dungeon Master model may call.
//
// This is the only door between the model and the game. The model has no
// tool that sets a hit point, a stat, a roll or an XP total; it can only ask
// the rules engine to do something the rules allow (make a check, attack
// with a weapon the character carries, cast a spell they know with a slot
// they have) and read back what happened. Every tool that changes the world
// appends an event, and the event, not the model's description, is what the
// players see in the log.
//
// The one thing the model does write is canon: record_fact adds a fact to
// the wiki. Facts are words, not numbers, and they too are logged.
//
// A World is the working copy of one campaign for one turn. Tools change it
// in memory; the turn runner commits it, with its events, in one
// transaction at the end.
// ---------------------------------------------------------------------------

const SRD = require('./srd');
const dice = require('./dice');
const R = require('./rules');
const W = require('./wiki');
const C = require('./canon');
const B = require('./board');
const { hashOf } = require('./ledger');

class ToolError extends Error {}

const ADV = ['none', 'advantage', 'disadvantage'];

const str = (description) => ({ type: 'string', description });
// null sits beside the type in anyOf, not inside the enum: the API rejects an
// enum whose values do not all match one declared type.
const nullable = ({ description, ...schema }) => ({ anyOf: [schema, { type: 'null' }], description });
// Ranges go in the description for the model and the handlers enforce them.
const int = (description, min, max) => ({ type: 'integer', description: `${description} (${min} to ${max})` });
const inRange = (v, min, max, what) => {
  if (!Number.isInteger(v) || v < min || v > max) throw new ToolError(`${what} must be a whole number from ${min} to ${max}.`);
  return v;
};
const enumOf = (values, description) => ({ type: 'string', enum: values, description });
const obj = (properties) => ({ type: 'object', properties, required: Object.keys(properties), additionalProperties: false });
const advantage = enumOf(ADV, 'Advantage or disadvantage from the situation. Conditions (poisoned, prone, invisible...) are applied by the engine automatically; do not add them again here.');
const reason = str('A few words on why, shown in the log ("pick the lock", "goblin ambush").');

const TOOL_DEFS = [
  {
    name: 'roll_check',
    description: 'Ability check for one creature when the outcome is uncertain and failure matters. Give a skill (preferred) or a bare ability. The engine rolls and adds the modifiers; you get pass or fail.',
    input_schema: obj({
      actor: str('Id or name of the creature making the check.'),
      skill: nullable(enumOf(Object.keys(SRD.SKILLS), 'Skill, or null for a bare ability check.')),
      ability: nullable(enumOf(SRD.ABILITIES, 'Ability when skill is null; ignored when a skill is given.')),
      dc: int('Difficulty: 5 very easy, 10 easy, 15 medium, 20 hard, 25 very hard.', 1, 35),
      advantage, reason,
    }),
  },
  {
    name: 'saving_throw',
    description: 'A saving throw against a trap, poison, spell or effect. For damage that a save halves, use environmental_damage instead, which rolls both.',
    input_schema: obj({
      actor: str('Id or name.'),
      ability: enumOf(SRD.ABILITIES, 'Which save.'),
      dc: int('Save DC.', 1, 35),
      advantage, reason,
    }),
  },
  {
    name: 'attack',
    description: 'One weapon attack (or a creature’s stat-block attack). The engine rolls to hit against the target’s AC, rolls damage on a hit, doubles dice on a critical, adds sneak attack when it applies, and applies the damage. In combat only the creature whose turn it is may attack.',
    input_schema: obj({
      attacker: str('Id or name of the attacker.'),
      target: str('Id or name of the target.'),
      weapon: nullable(str('Weapon key the character carries (e.g. longsword), or the creature’s attack key (e.g. scimitar). Null uses their first.')),
      advantage,
      two_handed: { type: 'boolean', description: 'Swing a versatile weapon in two hands.' },
      ally_adjacent: { type: 'boolean', description: 'An ally of the attacker stands next to the target (matters for sneak attack).' },
      reason,
    }),
  },
  {
    name: 'cast_spell',
    description: 'Cast a spell the caster knows. The engine checks and spends the slot, rolls the attack or the targets’ saves, and applies damage or healing.',
    input_schema: obj({
      caster: str('Id or name.'),
      spell: enumOf(Object.keys(SRD.SPELLS), 'Spell key.'),
      targets: { type: 'array', items: str('Id or name.'), description: 'One or more targets.' },
      slot_level: nullable(int('Slot level to cast with; null for the spell’s own level (cantrips use none).', 1, 9)),
      advantage, reason,
    }),
  },
  {
    name: 'environmental_damage',
    description: 'Damage from the world: a trap, a fall, fire, a collapsing ceiling. Optionally each target first makes a saving throw. Keep dice to the scale of the danger (a fall is 1d6 per 10 feet).',
    input_schema: obj({
      targets: { type: 'array', items: str('Id or name.') },
      dice: str('Dice notation, e.g. 2d10 or 1d6+2. At most 20d10.'),
      damage_type: enumOf(SRD.DAMAGE_TYPES, 'Damage type.'),
      save_ability: nullable(enumOf(SRD.ABILITIES, 'Save to resist, or null for none.')),
      save_dc: nullable(int('Save DC when there is a save.', 1, 35)),
      half_on_save: { type: 'boolean', description: 'A successful save halves the damage (otherwise it negates it).' },
      reason,
    }),
  },
  {
    name: 'use_healing_potion',
    description: 'Drink (or pour for an ally) a potion of healing from someone’s inventory: 2d4+2 hit points.',
    input_schema: obj({ user: str('Who has the potion.'), target: str('Who drinks it.') }),
  },
  {
    name: 'set_condition',
    description: 'Add or remove a condition (prone, poisoned, restrained...).',
    input_schema: obj({
      actor: str('Id or name.'),
      condition: enumOf(SRD.CONDITIONS, 'Condition.'),
      on: { type: 'boolean', description: 'true to add, false to remove.' },
      reason,
    }),
  },
  {
    name: 'death_save',
    description: 'A dying character (0 hit points, not stable) rolls a death saving throw on their turn.',
    input_schema: obj({ actor: str('Id or name.') }),
  },
  {
    name: 'stabilize',
    description: 'Someone tends a dying ally: a DC 10 Medicine check that stabilises them on a success.',
    input_schema: obj({ helper: str('Id or name.'), target: str('Id or name.') }),
  },
  {
    name: 'start_combat',
    description: 'Start a fight. Brings the named creatures from the bestiary on stage (hit points rolled), rolls initiative for them and every conscious character, and sets the turn order.',
    input_schema: obj({
      creatures: {
        type: 'array',
        items: obj({
          monster: enumOf(Object.keys(SRD.MONSTERS), 'Bestiary key.'),
          name: nullable(str('A name for this one (e.g. "Snaggletooth"), or null for a numbered default.')),
          count: int('How many.', 1, 8),
          square: nullable(str('With a map on the table: the square the first one appears at (e.g. "M7"); the rest stand beside it. Null puts them about 30 ft from the party.')),
        }),
      },
      reason,
    }),
  },
  {
    name: 'move_token',
    description: 'With a map on the table: a creature moves on its own legs. Give a square to go exactly there, or toward a creature or named place to get as near as within_feet (or as near as its movement allows). The engine finds the way round walls and water, charges difficult terrain double, holds creatures to their speed in a fight, and returns where they stand and how far everyone is. In a fight only the creature whose turn it is moves.',
    input_schema: obj({
      actor: str('Id or name of the creature moving.'),
      square: nullable(str('Exact square to reach, e.g. "F12", or null.')),
      toward: nullable(str('Creature id or name, or the name of a place on the map, or null.')),
      within_feet: nullable(int('With toward: how near to get. 5 is next to them; use a weapon’s range to shoot from a distance. Null means 5.', 0, 600)),
      dash: { type: 'boolean', description: 'In a fight: spend the action to double movement this turn.' },
    }),
  },
  {
    name: 'place_token',
    description: 'With a map on the table: put a creature on a square without it walking there: shoved, teleported, dropped through a trapdoor, let through a gate. Not for ordinary movement; use move_token for that.',
    input_schema: obj({ actor: str('Id or name.'), square: str('Square, e.g. "F12".'), reason }),
  },
  {
    name: 'next_turn',
    description: 'End the current creature’s turn and move to the next in initiative. Call it after each turn; run creatures’ turns yourself until it is a player character’s turn.',
    input_schema: obj({}),
  },
  {
    name: 'end_combat',
    description: 'End the fight (enemies dead, fled or surrendered). Splits experience for defeated creatures among the characters.',
    input_schema: obj({ outcome: str('How it ended, in a few words.') }),
  },
  {
    name: 'rest',
    description: 'A short rest (one hour; each character may spend hit dice) or a long rest (eight hours; full recovery, next day). Not during a fight.',
    input_schema: obj({
      kind: enumOf(['short', 'long'], 'Kind of rest.'),
      hit_dice_each: int('Short rest only: hit dice each character spends, if they have them.', 0, 20),
    }),
  },
  {
    name: 'give_item',
    description: 'A creature gains an item (loot, a purchase, a gift). Weapons from the rules become usable for attacks.',
    input_schema: obj({ actor: str('Id or name.'), item: str('Item name.'), qty: int('Quantity.', 1, 999) }),
  },
  {
    name: 'take_item',
    description: 'A creature loses or uses up an item it carries.',
    input_schema: obj({ actor: str('Id or name.'), item: str('Item name as carried.'), qty: int('Quantity.', 1, 999) }),
  },
  {
    name: 'change_gold',
    description: 'Add or spend gold pieces. Spending more than they have is refused.',
    input_schema: obj({ actor: str('Id or name.'), amount: int('Positive to gain, negative to spend.', -100000, 100000), reason }),
  },
  {
    name: 'award_xp',
    description: 'Milestone experience for every character (a quest done, a puzzle solved). Combat experience is awarded by end_combat.',
    input_schema: obj({ amount_each: int('XP per character.', 1, 5000), reason }),
  },
  {
    name: 'move_party',
    description: 'The party arrives somewhere. The place must already have a wiki page (record_fact it first).',
    input_schema: obj({ place: str('Title of the place’s wiki page.') }),
  },
  {
    name: 'advance_time',
    description: 'Time passes (travel, waiting, searching).',
    input_schema: obj({ hours: int('Hours.', 1, 240), reason }),
  },
  {
    name: 'record_fact',
    description: 'Make something canon. Call this the first time you describe a new place, person, item, faction, event or secret, BEFORE narrating it, so it never changes later. Link related pages with [[Page Title]]. Use visibility dm for secrets the players have not discovered.',
    input_schema: obj({
      title: str('Page title, e.g. "The Rusty Lantern" or "Mayor Odile Varr".'),
      kind: enumOf(W.KINDS, 'What the page is about (used when the page is new).'),
      text: str('One fact, one or two sentences, with [[links]].'),
      visibility: enumOf(W.VISIBILITY, 'party: the players know this. dm: hidden until discovered.'),
      supersedes: nullable(str('Id of a fact this one replaces (e.g. f3), or null.')),
      aliases: { type: 'array', items: str('Other name.'), description: 'Other names for the page.' },
    }),
  },
  {
    name: 'reveal_fact',
    description: 'The players discover a DM-only fact. Records it again as party-visible so they can read it.',
    input_schema: obj({ title: str('Page title.'), fact_id: str('Id of the DM fact, e.g. f2.') }),
  },
  {
    name: 'wiki_lookup',
    description: 'Search the campaign wiki for pages not already in your context.',
    input_schema: obj({ query: str('Words to search for.') }),
  },
  {
    name: 'get_sheet',
    description: 'Full current numbers for one creature.',
    input_schema: obj({ actor: str('Id or name.') }),
  },
// Not `strict`: the API compiles strict schemas into a grammar and allows at
// most 20 strict tools and 16 nullable parameters in one request, fewer than a
// Dungeon Master needs. checkInput below holds every call to its schema instead.
].map((t) => ({ ...t, eager_input_streaming: true }));

const TOOL_NAMES = TOOL_DEFS.map((t) => t.name);

// ── World ─────────────────────────────────────────────────────────────────

class World {
  constructor({ campaign, actors, pages, maps = {}, universe = null, rng = dice.cryptoRng, uid = null, turnId = null, now = Date.now }) {
    this.campaign = campaign;
    this.actors = actors;
    this.pages = pages;
    this.maps = maps;
    this.canon = universe?.pages || {}; // what other campaigns in this universe made true
    this.universe = universe;
    this.dirtyMaps = new Set();
    this.rng = rng;
    this.uid = uid;
    this.turnId = turnId;
    this.now = now;
    this.events = [];
    this.dirtyActors = new Set();
    this.dirtyPages = new Set();
    this.campaignDirty = false;
    this.pendingFacts = []; // facts recorded this turn, paired with the event that recorded them
    this.counter = campaign.idCounter || 0;
  }

  nextId(prefix) {
    this.counter += 1;
    this.campaign.idCounter = this.counter;
    this.campaignDirty = true;
    return `${prefix}${this.counter}`;
  }

  /* Looks a creature up by id, then by exact name, then by unique prefix. */
  actor(ref) {
    const key = String(ref || '').trim();
    if (this.actors[key]) return this.actors[key];
    const low = key.toLowerCase();
    const all = Object.values(this.actors);
    const exact = all.filter((a) => a.name.toLowerCase() === low && !(a.kind === 'npc' && a.dead && all.some((b) => b !== a && b.name.toLowerCase() === low && !b.dead)));
    if (exact.length === 1) return exact[0];
    const living = exact.filter((a) => !R.isDead(a));
    if (living.length === 1) return living[0];
    const pre = all.filter((a) => a.name.toLowerCase().startsWith(low) && !R.isDead(a));
    if (pre.length === 1) return pre[0];
    throw new ToolError(`No single creature matches "${ref}". On stage: ${all.filter((a) => !(a.kind === 'npc' && a.dead)).map((a) => `${a.id} (${a.name})`).join(', ')}.`);
  }

  touch(...actors) { for (const a of actors) this.dirtyActors.add(a.id); }

  log(type, summary, data, actor = null) {
    this.events.push({ type, at: this.now(), uid: this.uid, turnId: this.turnId, actor, summary, data });
  }

  /* The party: characters still waiting to enter the story, or whose
     player has gone, are not in it. */
  pcs() { return Object.values(this.actors).filter((a) => a.kind === 'pc' && !a.arriving && !a.left); }

  /* In a fight, only the creature whose turn it is may act. */
  requireTurn(actor) {
    const c = this.campaign.combat;
    if (!c) return;
    const cur = c.order[c.turn];
    if (cur.id !== actor.id) {
      throw new ToolError(`It is ${this.actors[cur.id]?.name || cur.id}'s turn, not ${actor.name}'s. Finish their turn or call next_turn.`);
    }
  }

  /* One action per turn; fighters from level 5 attack twice with it. */
  spendAction(actor, kind) {
    const c = this.campaign.combat;
    if (!c) return;
    const attacks = actor.kind === 'pc' && actor.cls === 'fighter' && actor.level >= 5 ? 2 : 1;
    c.used = c.used || { attacks: 0, action: false };
    if (kind === 'attack') {
      if (c.used.action && c.used.attacks === 0) throw new ToolError(`${actor.name} has already used their action this turn.`);
      if (c.used.attacks >= attacks) throw new ToolError(`${actor.name} has no attacks left this turn.`);
      c.used.attacks += 1;
      c.used.action = true;
    } else {
      if (c.used.action) throw new ToolError(`${actor.name} has already used their action this turn.`);
      c.used.action = true;
    }
    this.campaignDirty = true;
  }

  turnKey() {
    const c = this.campaign.combat;
    return c ? `${c.id}:${c.round}:${c.turn}` : `${this.turnId}`;
  }
}

// ── Formatting what happened, for the log and for the model ───────────────

const nm = (w, id) => w.actors[id]?.name || id;

const d20Text = (r) => {
  const dice20 = r.d20.length > 1 ? `d20 ${r.adv === 'advantage' ? 'adv' : 'dis'} [${r.d20.join(', ')}] → ${r.natural}` : `d20 ${r.natural}`;
  const lucky = r.lucky ? ` (lucky reroll ${r.lucky})` : '';
  const mods = (r.parts || []).filter((p) => p.value).map((p) => ` ${R.signed(p.value)} ${p.label}`).join('');
  return `${dice20}${lucky}${mods} = ${r.total}`;
};

const hpText = (w, a) => {
  const t = w.actors[a.target];
  const tag = a.died ? `, ${a.died === 'killed' ? 'dies' : `dies (${a.died})`}` : a.dropped ? ', falls unconscious' : '';
  const note = a.note ? ` (${a.note})` : '';
  return `${t.name} takes ${a.amount} ${a.type || ''}${note}, HP ${a.before.hp}→${a.after.hp}${tag}`.replace(/  +/g, ' ');
};

const rollText = (r) => `${r.notation} [${r.rolls.join(', ')}]${r.mod ? ` ${R.signed(r.mod)}` : ''} = ${r.total}`;

// ── Handlers ──────────────────────────────────────────────────────────────

const H = {};

H.roll_check = (w, i) => {
  const a = w.actor(i.actor);
  const r = R.abilityCheck(a, { skill: i.skill, ability: i.ability, dc: i.dc, adv: i.advantage, reason: i.reason }, w.rng);
  const what = r.skill ? r.skill.replace(/_/g, ' ') : SRD.ABILITY_NAMES[r.ability];
  w.log('check', `${a.name} rolls ${what} (DC ${r.dc}): ${d20Text(r)} → ${r.success ? 'success' : 'failure'}`, r, a.id);
  return { success: r.success, total: r.total, natural: r.natural, dc: r.dc, margin: r.total - r.dc };
};

H.saving_throw = (w, i) => {
  const a = w.actor(i.actor);
  const r = R.savingThrow(a, { ability: i.ability, dc: i.dc, adv: i.advantage, reason: i.reason }, w.rng);
  const text = r.autoFail ? r.note : d20Text(r);
  w.log('save', `${a.name} rolls a ${SRD.ABILITY_NAMES[i.ability]} save (DC ${i.dc}): ${text} → ${r.success ? 'success' : 'failure'}`, r, a.id);
  return { success: r.success, total: r.total, natural: r.natural ?? null, dc: i.dc };
};

H.attack = (w, i) => {
  const a = w.actor(i.attacker);
  const t = w.actor(i.target);
  w.requireTurn(a);
  w.spendAction(a, 'attack');
  // With a map, range, sight, cover and who stands where are the engine's to say.
  const at = B.attackFrom(w, a, t, i.weapon);
  const adv = at?.disadvantage ? dice.combineAdv([i.advantage, 'disadvantage']) : i.advantage;
  const r = R.attack(a, t, { with: i.weapon, adv, twoHanded: i.two_handed, allyAdjacent: at ? at.ally : i.ally_adjacent, thrown: !!at?.thrown, cover: at?.cover || 0, reason: i.reason }, w.rng, { turnKey: w.turnKey() });
  w.touch(a, t);
  let s = `${a.name} attacks ${t.name} with ${r.with}${at && at.feet > 5 ? ` from ${at.feet} ft` : ''}${at?.why.length ? ` (${at.why.join(', ')})` : ''}: ${d20Text(r)} vs AC ${r.ac}${at?.cover ? ' in cover' : ''} → ${r.crit ? 'CRITICAL HIT' : r.hit ? 'hit' : 'miss'}`;
  if (r.hit) {
    s += `; damage ${rollText(r.damage)}`;
    if (r.sneakAttack) s += ` + sneak attack ${rollText(r.sneakAttack)}`;
    s += `. ${hpText(w, r.applied)}`;
  }
  w.log('attack', s, r, a.id);
  return {
    hit: r.hit, critical: r.crit, natural: r.natural, total: r.total, target_ac: r.ac,
    damage: r.hit ? r.applied.amount : 0, target_hp: `${t.hp}/${t.maxHp}`,
    target_down: R.isDown(t), target_dead: R.isDead(t),
  };
};

H.cast_spell = (w, i) => {
  const c = w.actor(i.caster);
  const targets = i.targets.map((x) => w.actor(x));
  w.requireTurn(c);
  w.spendAction(c, 'spell');
  const at = B.spellFrom(w, c, targets, i.spell);
  const adv = at?.disadvantage ? dice.combineAdv([i.advantage, 'disadvantage']) : i.advantage;
  const r = R.castSpell(c, targets, { spell: i.spell, slotLevel: i.slot_level, adv, cover: at?.cover || 0, reason: i.reason }, w.rng);
  w.touch(c, ...targets);
  const parts = [];
  if (r.damage && r.dc) parts.push(`damage ${rollText(r.damage)}, DC ${r.dc} ${SRD.ABILITY_NAMES[SRD.SPELLS[i.spell].save]} save`);
  for (const x of r.results) {
    if (x.healed) parts.push(`${nm(w, x.target)} heals ${rollText(x.roll)}${x.mod ? ` ${R.signed(x.mod)}` : ''}: HP ${x.healed.before}→${x.healed.after}`);
    else if (x.dart) parts.push(`dart ${x.dart}: ${hpText(w, x.applied)}`);
    else if (x.save) parts.push(`${nm(w, x.target)} ${x.save.autoFail ? 'auto-fails' : `${d20Text(x.save)} → ${x.save.success ? 'saves' : 'fails'}`}; ${hpText(w, x.applied)}`);
    else parts.push(`${d20Text(x)} vs AC ${x.ac} → ${x.crit ? 'CRITICAL HIT' : x.hit ? 'hit' : 'miss'}${x.hit ? `; ${rollText(x.damage)}. ${hpText(w, x.applied)}` : ''}`);
  }
  const slot = r.slot ? ` (level ${r.slot} slot)` : '';
  w.log('spell', `${c.name} casts ${r.name}${slot}: ${parts.join('; ')}`, r, c.id);
  return {
    results: r.results.map((x) => ({
      target: nm(w, x.target),
      ...(x.healed ? { healed: x.healed.after - x.healed.before } : {}),
      ...(x.save ? { saved: x.save.success } : {}),
      ...(x.hit !== undefined ? { hit: x.hit, critical: x.crit } : {}),
      ...(x.applied ? { damage: x.applied.amount } : {}),
      hp: `${w.actors[x.target].hp}/${w.actors[x.target].maxHp}`,
      down: R.isDown(w.actors[x.target]),
    })),
    slots_left: c.slots ? c.slots.max.map((m, k) => m - c.slots.used[k]) : null,
  };
};

H.environmental_damage = (w, i) => {
  const targets = i.targets.map((x) => w.actor(x));
  const rng = dice.range(i.dice);
  if (rng.max > 200) throw new ToolError('That is more damage than any trap in the rules (keep it under 20d10).');
  if (i.save_ability && !i.save_dc) throw new ToolError('A save needs a save_dc.');
  const dmg = dice.roll(i.dice, w.rng, { min: 0 });
  const results = [];
  for (const t of targets) {
    let amount = dmg.total;
    let save = null;
    if (i.save_ability) {
      save = R.savingThrow(t, { ability: i.save_ability, dc: i.save_dc, reason: i.reason }, w.rng);
      if (save.success) amount = i.half_on_save ? Math.floor(amount / 2) : 0;
    }
    const applied = R.applyDamage(t, amount, i.damage_type);
    w.touch(t);
    results.push({ t, save, applied });
  }
  const s = `${i.reason || 'Danger'}: ${rollText(dmg)} ${i.damage_type}. ` + results.map(({ t, save, applied }) =>
    `${save ? `${t.name} ${save.autoFail ? 'auto-fails' : `${d20Text(save)} vs DC ${i.save_dc} → ${save.success ? 'saves' : 'fails'}`}; ` : ''}${hpText(w, applied)}`).join('; ');
  w.log('damage', s, { roll: dmg, damageType: i.damage_type, saveAbility: i.save_ability, saveDc: i.save_dc, results: results.map((x) => ({ save: x.save, applied: x.applied })), reason: i.reason });
  return { results: results.map(({ t, save, applied }) => ({ target: t.name, saved: save ? save.success : null, damage: applied.amount, hp: `${t.hp}/${t.maxHp}`, down: R.isDown(t) })) };
};

H.use_healing_potion = (w, i) => {
  const u = w.actor(i.user);
  const t = w.actor(i.target);
  const potion = (u.inventory || []).find((x) => /potion of healing/i.test(x.name));
  if (!potion) throw new ToolError(`${u.name} has no potion of healing.`);
  R.takeItem(u, potion.name, 1);
  const r = dice.roll('2d4+2', w.rng);
  const h = R.heal(t, r.total);
  w.touch(u, t);
  w.log('heal', `${t.name} drinks a potion of healing: ${rollText(r)}, HP ${h.before}→${h.after}${h.revived ? ' (back on their feet)' : ''}`, { roll: r, healed: h }, u.id);
  return { healed: h.after - h.before, hp: `${t.hp}/${t.maxHp}` };
};

H.set_condition = (w, i) => {
  const a = w.actor(i.actor);
  const r = R.setCondition(a, i.condition, i.on);
  w.touch(a);
  w.log('condition', `${a.name} ${i.on ? 'is now' : 'is no longer'} ${i.condition}${i.reason ? ` (${i.reason})` : ''}`, r, a.id);
  return { conditions: a.conditions };
};

H.death_save = (w, i) => {
  const a = w.actor(i.actor);
  if (w.campaign.combat) w.requireTurn(a);
  const r = R.deathSave(a, w.rng);
  w.touch(a);
  const tail = r.died ? '; DIES' : r.stable ? '; stable' : r.result === 'revived' ? '; back up with 1 HP' : '';
  w.log('death_save', `${a.name} death save: d20 ${r.natural} → ${r.result} (${r.death.successes} successes, ${r.death.failures} failures)${tail}`, r, a.id);
  return { result: r.result, successes: r.death.successes, failures: r.death.failures, stable: !!r.stable, dead: !!r.died };
};

H.stabilize = (w, i) => {
  const h = w.actor(i.helper);
  const t = w.actor(i.target);
  w.requireTurn(h);
  w.spendAction(h, 'other');
  const r = R.stabilize(h, t, w.rng);
  w.touch(t);
  w.log('check', `${h.name} tends to ${t.name}, medicine (DC 10): ${d20Text(r)} → ${r.stabilized ? 'stabilised' : 'not yet'}`, r, h.id);
  return { stabilized: r.stabilized };
};

H.start_combat = (w, i) => {
  if (w.campaign.combat) throw new ToolError('A fight is already on. Use next_turn, or end_combat first.');
  if (!i.creatures.length) throw new ToolError('A fight needs at least one creature.');
  const spawned = [];
  const total = i.creatures.reduce((a, c) => a + c.count, 0);
  if (total > 12) throw new ToolError('At most 12 creatures in one fight.');
  for (const c of i.creatures) inRange(c.count, 1, 8, 'count');
  for (const c of i.creatures) {
    const M = SRD.MONSTERS[c.monster];
    if (!M) throw new ToolError(`There is no "${c.monster}" in the bestiary.`);
    for (let k = 0; k < c.count; k++) {
      const id = w.nextId('m');
      const name = c.count > 1 ? `${c.name || M.name} ${k + 1}` : (c.name || M.name);
      const { sheet, hpRoll } = R.spawnMonster(c.monster, { id, name }, w.rng);
      w.actors[id] = sheet;
      w.touch(sheet);
      spawned.push({ sheet, hpRoll, square: c.square || null });
    }
  }
  B.seatCreatures(w, spawned.map((s) => ({ actor: s.sheet, square: s.square })));
  const fighters = [...w.pcs().filter((p) => !R.isDead(p)), ...spawned.map((s) => s.sheet)];
  const order = R.rollInitiative(fighters, w.rng);
  const id = w.nextId('c');
  w.campaign.combat = { id, round: 1, turn: 0, order: order.map((o) => ({ id: o.id, total: o.total })), spawned: spawned.map((s) => s.sheet.id), used: { attacks: 0, action: false } };
  w.campaignDirty = true;
  const s = `Combat! ${spawned.map((x) => `${x.sheet.name} (HP ${rollText(x.hpRoll)})`).join(', ')}. Initiative: ${order.map((o) => `${o.name} ${o.total}`).join(', ')}`;
  w.log('combat', s, { start: true, spawned: spawned.map((x) => ({ id: x.sheet.id, monster: x.sheet.monster, hpRoll: x.hpRoll })), initiative: order, reason: i.reason });
  return {
    order: order.map((o) => ({ id: o.id, name: o.name, initiative: o.total })),
    creatures: spawned.map((x) => ({ id: x.sheet.id, name: x.sheet.name, ac: x.sheet.ac, hp: x.sheet.hp, attacks: x.sheet.attacks.map((a) => a.key) })),
    first: order[0].name,
    ...(w.campaign.board ? { positions: spawned.map((s) => ({ name: s.sheet.name, at: B.tokenOf(w, s.sheet) ? B.place(B.tokenOf(w, s.sheet)) : null })), from_first: B.around(w, w.actors[order[0].id]).distances } : {}),
  };
};

H.next_turn = (w) => {
  const c = w.campaign.combat;
  if (!c) throw new ToolError('There is no fight going on.');
  const r = R.nextTurn(c, w.actors);
  c.used = { attacks: 0, action: false };
  w.campaignDirty = true;
  const a = w.actors[r.actor];
  w.log('turn', `Round ${r.round}: ${a.name}'s turn`, r, a.id);
  return {
    round: r.round, turn_of: a.name, id: a.id, kind: a.kind,
    hp: `${a.hp}/${a.maxHp}`, dying: a.kind === 'pc' && a.hp <= 0 && !a.death.stable,
    note: a.kind === 'pc' ? 'A player character: stop and ask that player what they do.' : 'A creature: play its turn, then call next_turn.',
    ...B.around(w, a),
  };
};

H.end_combat = (w, i) => {
  const c = w.campaign.combat;
  if (!c) throw new ToolError('There is no fight going on.');
  const defeated = c.spawned.map((id) => w.actors[id]).filter((m) => m && m.dead);
  const pcs = w.pcs().filter((p) => !R.isDead(p));
  const xp = R.encounterXp(defeated, pcs.length);
  const levels = [];
  for (const p of pcs) {
    if (!xp.each) break;
    const r = R.awardXp(p, xp.each);
    w.touch(p);
    if (r.levels.length) levels.push(`${p.name} reaches level ${p.level}`);
  }
  B.clearCreatures(w, c.spawned);
  w.campaign.combat = null;
  w.campaignDirty = true;
  w.log('combat', `Combat over (${i.outcome}). ${xp.each ? `${xp.total} XP shared: ${xp.each} each.` : 'No experience.'}${levels.length ? ` ${levels.join('; ')}!` : ''}`, { end: true, outcome: i.outcome, xp, defeated: defeated.map((d) => d.id) });
  return { xp_each: xp.each, level_ups: levels };
};

H.rest = (w, i) => {
  if (w.campaign.combat) throw new ToolError('No resting in the middle of a fight.');
  inRange(i.hit_dice_each, 0, 20, 'hit_dice_each');
  const out = [];
  if (i.kind === 'long') {
    for (const p of w.pcs().filter((x) => !R.isDead(x))) { R.longRest(p); w.touch(p); out.push(p.name); }
    advance(w, 8);
    w.log('rest', `Long rest. ${out.join(', ')} recover fully. Day ${w.campaign.scene.day}, ${hourText(w.campaign.scene.hour)}.`, { kind: 'long', who: out });
  } else {
    const rolls = [];
    for (const p of w.pcs().filter((x) => !R.isDead(x))) {
      const r = R.shortRest(p, i.hit_dice_each, w.rng);
      w.touch(p);
      rolls.push(`${p.name}${r.spent ? ` spends ${r.spent} hit ${r.spent > 1 ? 'dice' : 'die'} [${r.rolls.map((x) => x.healed).join(', ')}], HP ${r.healed.before}→${r.healed.after}` : ' rests'}`);
    }
    advance(w, 1);
    w.log('rest', `Short rest. ${rolls.join('; ')}.`, { kind: 'short' });
  }
  return { party: w.pcs().map((p) => ({ name: p.name, hp: `${p.hp}/${p.maxHp}`, hit_dice_left: p.hitDice.left })) };
};

H.give_item = (w, i) => {
  const a = w.actor(i.actor);
  const r = R.giveItem(a, i.item, i.qty);
  w.touch(a);
  w.log('item', `${a.name} gains ${i.qty > 1 ? `${i.qty} × ` : ''}${r.name}`, r, a.id);
  return { inventory: a.inventory };
};

H.take_item = (w, i) => {
  const a = w.actor(i.actor);
  const r = R.takeItem(a, i.item, i.qty);
  w.touch(a);
  w.log('item', `${a.name} loses ${i.qty > 1 ? `${i.qty} × ` : ''}${r.name}`, r, a.id);
  return { inventory: a.inventory };
};

H.change_gold = (w, i) => {
  const a = w.actor(i.actor);
  const r = R.changeGold(a, i.amount);
  w.touch(a);
  w.log('gold', `${a.name} ${i.amount >= 0 ? 'gains' : 'spends'} ${Math.abs(i.amount)} gp${i.reason ? ` (${i.reason})` : ''}: ${r.before}→${r.after} gp`, r, a.id);
  return { gold: a.gold };
};

H.award_xp = (w, i) => {
  inRange(i.amount_each, 1, 5000, 'amount_each');
  const ups = [];
  for (const p of w.pcs().filter((x) => !R.isDead(x))) {
    const r = R.awardXp(p, i.amount_each);
    w.touch(p);
    if (r.levels.length) ups.push(`${p.name} reaches level ${p.level}`);
  }
  w.log('xp', `${i.amount_each} XP each (${i.reason}).${ups.length ? ` ${ups.join('; ')}!` : ''}`, { amount: i.amount_each, reason: i.reason });
  return { level_ups: ups };
};

H.move_party = (w, i) => {
  const slug = W.slugify(i.place);
  const page = w.pages[slug];
  if (!page && w.canon[slug]) throw new ToolError(`${w.canon[slug].title} is canon in this universe, but new to this party. record_fact how they find it now, true to that canon, then move_party.`);
  if (!page) throw new ToolError(`There is no wiki page "${i.place}". Record it with record_fact first.`);
  if (page.kind !== 'place') throw new ToolError(`"${page.title}" is not a place.`);
  const from = w.campaign.scene.location;
  w.campaign.scene.location = slug;
  const map = B.arrive(w, slug);
  w.campaignDirty = true;
  w.log('move', `The party arrives at ${page.title}.`, { from, to: slug });
  return { location: page.title, ...(map ? { map: B.describe(w, null) } : {}) };
};

H.move_token = (w, i) => {
  const a = w.actor(i.actor);
  if (!i.square === !i.toward) throw new ToolError('Give either a square or something to move toward, not both.');
  if (i.within_feet !== null) inRange(i.within_feet, 0, 600, 'within_feet');
  w.requireTurn(a);
  if (i.dash) {
    if (!w.campaign.combat) throw new ToolError('No need to dash outside a fight.');
    w.spendAction(a, 'other');
    w.campaign.combat.used.dash = true;
    w.log('step', `${a.name} dashes.`, { dash: true }, a.id);
  }
  let square = null;
  if (i.square) {
    const m = B.model(w);
    if (!m) throw new ToolError('There is no map on the table.');
    square = B.parse(m, i.square);
  }
  return B.walk(w, a, { square, toward: i.toward, within: i.within_feet ?? 5 });
};

H.place_token = (w, i) => {
  const a = w.actor(i.actor);
  const m = B.withTokens(w);
  if (!m) throw new ToolError('There is no map on the table.');
  const s = B.parse(m, i.square);
  if (!B.fits(m, a, s)) throw new ToolError(`${i.square} is taken or off the map.`);
  B.put(w, a, s.x, s.y);
  const at = B.place(B.tokenOf(w, a));
  w.log('step', `${a.name} is now at ${at}${i.reason ? ` (${i.reason})` : ''}`, { to: at, placed: true }, a.id);
  return { square: at, ...B.around(w, a) };
};

const hourText = (h) => `${String(h).padStart(2, '0')}:00`;

const advance = (w, hours) => {
  const s = w.campaign.scene;
  const total = s.hour + hours;
  s.day += Math.floor(total / 24);
  s.hour = total % 24;
  w.campaignDirty = true;
};

H.advance_time = (w, i) => {
  if (w.campaign.combat) throw new ToolError('Time does not skip during a fight.');
  inRange(i.hours, 1, 240, 'hours');
  advance(w, i.hours);
  w.log('time', `${i.hours} hour${i.hours > 1 ? 's' : ''} pass${i.hours > 1 ? '' : 'es'}${i.reason ? ` (${i.reason})` : ''}. Day ${w.campaign.scene.day}, ${hourText(w.campaign.scene.hour)}.`, { hours: i.hours });
  return { day: w.campaign.scene.day, hour: w.campaign.scene.hour };
};

const factIdFor = (page) => `f${page.facts.length + 1}`;

/* The log is readable by every player, so a DM-only fact goes in as a
   commitment: the hash of the fact, not its words. Once revealed, anyone can
   check the reveal matches what was committed. */
const commitment = (slug, fact) => hashOf(slug, { id: fact.id, text: fact.text });

H.record_fact = (w, i) => {
  try {
    // A page this party opens on something canon keeps its name and kind.
    const slug = W.slugify(i.title);
    const known = !w.pages[slug] && Object.hasOwn(w.canon, slug) ? w.canon[slug] : null;
    const { page, fact } = W.addFact(w.pages, {
      title: known?.title || i.title, kind: known?.kind || i.kind, text: i.text, visibility: i.visibility, supersedes: i.supersedes, aliases: i.aliases,
    }, { seq: null, day: w.campaign.scene.day, idFor: factIdFor });
    w.dirtyPages.add(page.slug);
    if (fact.visibility === 'party') {
      w.log('fact', `${page.title}: ${fact.text}`, { page: page.slug, fact });
    } else {
      w.log('fact', `The DM notes a secret about something (sealed).`, { page: null, sealed: commitment(page.slug, fact) });
    }
    w.pendingFacts.push({ fact, index: w.events.length - 1 });
    return { page: page.title, fact_id: fact.id, links: fact.links, missing_pages: fact.links.filter((l) => !w.pages[l] && !w.canon[l]) };
  } catch (e) {
    if (e instanceof W.WikiError) throw new ToolError(e.message);
    throw e;
  }
};

H.reveal_fact = (w, i) => {
  const page = w.pages[W.slugify(i.title)];
  if (!page) throw new ToolError(`No page "${i.title}".`);
  const f = page.facts.find((x) => x.id === i.fact_id);
  if (!f) throw new ToolError(`"${page.title}" has no fact ${i.fact_id}.`);
  if (f.visibility !== 'dm') throw new ToolError('That fact is already known to the party.');
  if (W.isSuperseded(page, f.id)) throw new ToolError('That fact is no longer true.');
  const { fact } = W.addFact(w.pages, { title: page.title, text: f.text, visibility: 'party', supersedes: f.id }, { day: w.campaign.scene.day, idFor: factIdFor });
  w.dirtyPages.add(page.slug);
  w.log('fact', `${page.title} (discovered): ${f.text}`, { page: page.slug, fact, revealed: { id: f.id, sealed: commitment(page.slug, f) } });
  w.pendingFacts.push({ fact, index: w.events.length - 1 });
  return { revealed: fact.id };
};

H.wiki_lookup = (w, i) => {
  const hits = W.search(w.pages, i.query, 'dm');
  const canon = W.search(w.canon, i.query, 'party').map((s) => C.render(w.canon[s], w.universe));
  if (!hits.length && !canon.length) return { pages: [], note: 'Nothing recorded. If you invent it now, record_fact it.' };
  return { pages: hits.map((s) => W.render(w.pages[s], 'dm')), ...(canon.length ? { canon_from_other_campaigns: canon } : {}) };
};

H.get_sheet = (w, i) => R.sheetSummary(w.actor(i.actor));

/* Runs one tool call. Returns { content, isError } for the tool_result.
   Rule refusals come back as errors the model can read and correct;
   anything else is a bug and is rethrown. */
const typeOk = {
  string: (v) => typeof v === 'string', integer: Number.isInteger, boolean: (v) => typeof v === 'boolean',
  null: (v) => v === null, array: Array.isArray, object: (v) => !!v && typeof v === 'object' && !Array.isArray(v),
};

/* The input with only the keys its schema names, or a ToolError saying what is
   wrong in words the model can act on. A left-out nullable value is null. */
const checkInput = (schema, v, at = 'input') => {
  if (schema.anyOf) {
    if (v === null || v === undefined) return null;
    return checkInput(schema.anyOf[0], v, at);
  }
  if (v === undefined) throw new ToolError(`${at} is missing.`);
  if (!typeOk[schema.type](v)) throw new ToolError(`${at} must be ${schema.type === 'integer' ? 'a whole number' : `of type ${schema.type}`}.`);
  if (schema.enum && !schema.enum.includes(v)) throw new ToolError(`${at} must be one of: ${schema.enum.join(', ')}.`);
  if (schema.type === 'array') return v.map((x, i) => checkInput(schema.items, x, `${at}[${i}]`));
  if (schema.type === 'object') return Object.fromEntries(Object.keys(schema.properties).map((k) => [k, checkInput(schema.properties[k], v[k], at === 'input' ? k : `${at}.${k}`)]));
  return v;
};
const SCHEMAS = Object.fromEntries(TOOL_DEFS.map((t) => [t.name, t.input_schema]));

const dispatch = (world, name, input) => {
  const h = H[name];
  if (!h) return { content: `Unknown tool ${name}.`, isError: true };
  if (!input || typeof input !== 'object') return { content: 'Tool input was not an object.', isError: true };
  try {
    input = checkInput(SCHEMAS[name], input);
  } catch (e) {
    if (e instanceof ToolError) return { content: `Refused: ${e.message}`, isError: true };
    throw e;
  }
  const snapshot = {
    actors: JSON.stringify(world.actors), campaign: JSON.stringify(world.campaign), pages: JSON.stringify(world.pages),
    events: world.events.length, counter: world.counter, pendingFacts: world.pendingFacts.length,
    dirtyActors: [...world.dirtyActors], dirtyPages: [...world.dirtyPages], maps: JSON.stringify(Object.entries(world.maps).map(([id, d]) => [id, d.place])), dirtyMaps: [...world.dirtyMaps], campaignDirty: world.campaignDirty,
  };
  try {
    return { content: JSON.stringify(h(world, input)), isError: false };
  } catch (e) {
    // A refused call changes nothing: put back anything it touched first.
    const actors = JSON.parse(snapshot.actors);
    for (const k of Object.keys(world.actors)) if (!(k in actors)) delete world.actors[k];
    Object.assign(world.actors, actors);
    const campaign = JSON.parse(snapshot.campaign);
    for (const k of Object.keys(world.campaign)) if (!(k in campaign)) delete world.campaign[k];
    Object.assign(world.campaign, campaign);
    const pages = JSON.parse(snapshot.pages);
    for (const k of Object.keys(world.pages)) if (!(k in pages)) delete world.pages[k];
    Object.assign(world.pages, pages);
    world.events.length = snapshot.events;
    world.counter = snapshot.counter;
    world.pendingFacts.length = snapshot.pendingFacts;
    world.dirtyActors = new Set(snapshot.dirtyActors);
    world.dirtyPages = new Set(snapshot.dirtyPages);
    for (const [id, place] of JSON.parse(snapshot.maps)) world.maps[id].place = place;
    world.dirtyMaps = new Set(snapshot.dirtyMaps);
    world.campaignDirty = snapshot.campaignDirty;
    if (e instanceof ToolError || e instanceof R.RuleError || e instanceof dice.DiceError || e instanceof W.WikiError) {
      return { content: `Refused: ${e.message}`, isError: true };
    }
    throw e;
  }
};

module.exports = { TOOL_DEFS, TOOL_NAMES, World, dispatch, ToolError, commitment, hourText };
