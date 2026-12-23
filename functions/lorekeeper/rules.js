// ---------------------------------------------------------------------------
// Lorekeeper: the rules engine.
//
// Pure functions over character sheets. Each one validates what it was asked,
// rolls through dice.js, changes the sheets it was handed, and returns a
// record of what happened: every die, every modifier and where it came from,
// the hit points before and after. That record is what goes into the event
// log and what the model is shown. The model can ask for an attack; it
// cannot say that the attack hit, how hard, or what the goblin's hit points
// are now.
//
// Anything the rules don't allow is refused with a RuleError whose message
// is written for the model to read and correct itself ("Mira is unconscious
// and cannot attack"), not a stack trace.
//
// Mutation is deliberate: the turn runner hands the engine a working copy of
// the campaign, lets a whole turn of tool calls play out on it, and then
// commits the copy and the log together. Nothing here touches Firestore.
// ---------------------------------------------------------------------------

const SRD = require('./srd');
const dice = require('./dice');

class RuleError extends Error {}

const fail = (msg) => { throw new RuleError(msg); };

const abilityMod = (score) => Math.floor((score - 10) / 2);
const profBonus = (level) => SRD.PROFICIENCY[Math.max(1, Math.min(SRD.MAX_LEVEL, level || 1))];
const signed = (n) => (n >= 0 ? `+${n}` : `${n}`);
const hpAverage = (die) => die / 2 + 1;

const has = (actor, cond) => (actor.conditions || []).includes(cond);
const anyOf = (actor, conds) => conds.some((c) => has(actor, c));

const INCAPACITATING = ['incapacitated', 'paralyzed', 'petrified', 'stunned', 'unconscious'];

const isDead = (a) => a.kind === 'npc' ? !!a.dead : !!a.death?.dead;
const isDown = (a) => isDead(a) || a.hp <= 0;

const assertCanAct = (actor) => {
  if (isDead(actor)) fail(`${actor.name} is dead.`);
  if (actor.hp <= 0) fail(`${actor.name} is at 0 hit points and cannot act (they make death saves instead).`);
  const c = (actor.conditions || []).find((x) => INCAPACITATING.includes(x));
  if (c) fail(`${actor.name} is ${c} and cannot take actions.`);
};

// ── Building a character ───────────────────────────────────────────────────

/* Builds a level 1 sheet from what a player chose, or refuses. `scores` is a
   base score per ability; it must be the standard array in some order. */
const createCharacter = ({ id, ownerUid, name, race, cls, scores, skills }) => {
  const nm = String(name || '').trim();
  if (!nm || nm.length > 40) fail('A character needs a name of 1 to 40 characters.');
  const R = SRD.RACES[race];
  if (!R) fail(`Unknown race "${race}".`);
  const C = SRD.CLASSES[cls];
  if (!C) fail(`Unknown class "${cls}".`);
  if (!scores || typeof scores !== 'object') fail('Ability scores are missing.');
  const base = SRD.ABILITIES.map((a) => scores[a]);
  if (base.some((v) => !Number.isInteger(v))) fail('Every ability needs a whole-number score.');
  const sorted = [...base].sort((a, b) => b - a);
  if (sorted.join() !== SRD.STANDARD_ARRAY.join()) {
    fail(`Scores must be the standard array (${SRD.STANDARD_ARRAY.join(', ')}) assigned once each.`);
  }
  const abilities = {};
  for (const a of SRD.ABILITIES) abilities[a] = scores[a] + (R.asi[a] || 0);

  const chosen = [...new Set(skills || [])];
  if (chosen.length !== C.skillChoices) fail(`A ${C.name} picks exactly ${C.skillChoices} skills.`);
  for (const s of chosen) if (!C.skills.includes(s)) fail(`${C.name}s cannot pick ${s.replace(/_/g, ' ')}.`);
  const profSkills = [...new Set([...chosen, ...(R.skills || [])])];

  const con = abilityMod(abilities.con);
  const toughness = R.traits.includes('dwarven_toughness') ? 1 : 0;
  const maxHp = C.hitDie + con + toughness;

  const sheet = {
    id, kind: 'pc', ownerUid: ownerUid || null, name: nm, race, cls, level: 1, xp: 0,
    abilities, profSkills, saves: [...C.saves],
    maxHp, hp: maxHp, tempHp: 0, speed: R.speed,
    armor: C.armor, shield: !!C.shield,
    weapons: [...C.weapons],
    spells: C.caster ? [...C.spells] : [],
    slots: C.caster ? { max: [...SRD.FULL_CASTER_SLOTS[1]], used: SRD.FULL_CASTER_SLOTS[1].map(() => 0) } : null,
    hitDice: { die: C.hitDie, max: 1, left: 1 },
    conditions: [], death: { successes: 0, failures: 0, stable: false, dead: false },
    inventory: SRD.STARTING_GEAR[cls].map((n) => ({ name: n, qty: 1 })),
    gold: SRD.STARTING_GOLD[cls],
    resist: [...(R.resist || [])], immune: [], vulnerable: [],
  };
  sheet.ac = armorClass(sheet);
  return sheet;
};

const armorClass = (sheet) => {
  if (sheet.kind === 'npc') return sheet.ac;
  const A = SRD.ARMOR[sheet.armor] || SRD.ARMOR.none;
  let dex = A.dex ? abilityMod(sheet.abilities.dex) : 0;
  if (A.maxDex !== null && A.maxDex !== undefined) dex = Math.min(dex, A.maxDex);
  return A.base + dex + (sheet.shield ? 2 : 0);
};

/* Puts a creature from the bestiary on stage. Hit points are rolled. */
const spawnMonster = (key, { id, name }, rng) => {
  const M = SRD.MONSTERS[key];
  if (!M) fail(`There is no "${key}" in the bestiary. Known creatures: ${Object.keys(SRD.MONSTERS).join(', ')}.`);
  const hpRoll = dice.roll(M.hp, rng, { min: 1 });
  const sheet = {
    id, kind: 'npc', monster: key, name: String(name || M.name).slice(0, 40),
    cr: M.cr, xpValue: M.xp, ac: M.ac, maxHp: hpRoll.total, hp: hpRoll.total, tempHp: 0,
    abilities: { ...M.abilities }, attacks: M.attacks.map((a) => ({ ...a })),
    conditions: [], dead: false, level: 1, saves: [], profSkills: [],
    resist: [...(M.resist || [])], immune: [...(M.immune || [])], vulnerable: [...(M.vulnerable || [])],
  };
  return { sheet, hpRoll };
};

// ── Checks and saves ──────────────────────────────────────────────────────

const checkAdvSources = (actor) => {
  const s = [];
  if (anyOf(actor, ['poisoned', 'frightened'])) s.push('disadvantage');
  return s;
};

/* An ability check, optionally with a skill. Returns the full record. */
const abilityCheck = (actor, { ability, skill, dc, adv = 'none', reason }, rng) => {
  if (isDead(actor)) fail(`${actor.name} is dead.`);
  if (skill && !SRD.SKILLS[skill]) fail(`Unknown skill "${skill}". Skills: ${Object.keys(SRD.SKILLS).join(', ')}.`);
  const ab = skill ? SRD.SKILLS[skill] : ability;
  if (!SRD.ABILITIES.includes(ab)) fail(`Unknown ability "${ability}".`);
  checkDc(dc);
  const parts = [{ label: SRD.ABILITY_NAMES[ab], value: abilityMod(actor.abilities[ab]) }];
  if (skill && (actor.profSkills || []).includes(skill)) parts.push({ label: 'proficiency', value: profBonus(actor.level) });
  const advState = dice.combineAdv([adv, ...checkAdvSources(actor)]);
  return resolveD20(actor, { kind: 'check', ability: ab, skill: skill || null, dc, adv: advState, parts, reason }, rng);
};

const savingThrow = (actor, { ability, dc, adv = 'none', reason }, rng) => {
  if (!SRD.ABILITIES.includes(ability)) fail(`Unknown ability "${ability}".`);
  checkDc(dc);
  if (isDead(actor)) fail(`${actor.name} is dead.`);
  if ((ability === 'str' || ability === 'dex') && anyOf(actor, ['paralyzed', 'stunned', 'unconscious', 'petrified'])) {
    return { kind: 'save', actor: actor.id, ability, dc, autoFail: true, success: false, total: null, reason: reason || null, note: `${actor.name} cannot move and fails automatically.` };
  }
  const parts = [{ label: SRD.ABILITY_NAMES[ability], value: abilityMod(actor.abilities[ability]) }];
  if ((actor.saves || []).includes(ability)) parts.push({ label: 'proficiency', value: profBonus(actor.level) });
  const sources = [adv];
  if (ability === 'dex' && has(actor, 'restrained')) sources.push('disadvantage');
  if (actor.race === 'dwarf' && reason && /poison/i.test(reason)) sources.push('advantage');
  return resolveD20(actor, { kind: 'save', ability, skill: null, dc, adv: dice.combineAdv(sources), parts, reason }, rng);
};

const checkDc = (dc) => {
  if (!Number.isInteger(dc) || dc < 1 || dc > 35) fail('A DC is a whole number from 1 to 35 (5 very easy, 10 easy, 15 medium, 20 hard, 25 very hard).');
};

/* Rolls a d20 for a check or save. Halflings reroll a natural 1 once. */
const resolveD20 = (actor, { kind, ability, skill, dc, adv, parts, reason }, rng) => {
  const d = dice.d20(rng, adv);
  let natural = d.natural;
  let lucky = null;
  if (natural === 1 && actor.race === 'halfling') {
    lucky = rng(20);
    natural = lucky;
  }
  const mod = parts.reduce((a, p) => a + p.value, 0);
  const total = natural + mod;
  return {
    kind, actor: actor.id, ability, skill, dc, adv, d20: d.rolls, natural, lucky,
    parts, mod, total, success: total >= dc, reason: reason || null,
  };
};

// ── Attacks ───────────────────────────────────────────────────────────────

const WEAPON_PROFS = {
  fighter: () => true,
  rogue: (w) => SRD.WEAPONS[w].simple || ['longsword', 'rapier', 'shortsword'].includes(w),
  wizard: (w) => ['dagger', 'quarterstaff', 'light_crossbow', 'unarmed'].includes(w),
  cleric: (w) => SRD.WEAPONS[w].simple,
};

const attackAdvSources = (attacker, target, ranged) => {
  const s = [];
  if (anyOf(attacker, ['poisoned', 'blinded', 'prone', 'restrained', 'frightened'])) s.push('disadvantage');
  if (has(attacker, 'invisible')) s.push('advantage');
  if (anyOf(target, ['blinded', 'restrained', 'stunned', 'paralyzed', 'unconscious', 'petrified'])) s.push('advantage');
  if (has(target, 'invisible')) s.push('disadvantage');
  if (has(target, 'prone')) s.push(ranged ? 'disadvantage' : 'advantage');
  return s;
};

/* A weapon attack by a character, or a stat-block attack by a creature.
   `with` is a weapon key (characters) or an attack key (creatures). */
const attack = (attacker, target, opts, rng, ctx = {}) => {
  const { adv = 'none', twoHanded = false, allyAdjacent = false, cover = 0, reason } = opts;
  assertCanAct(attacker);
  if (attacker.id === target.id) fail('A creature cannot attack itself.');
  if (isDead(target)) fail(`${target.name} is already dead.`);

  let ranged, toHitParts, damageNotation, damageType, label, finesse = false;
  if (attacker.kind === 'npc') {
    const key = opts.with || attacker.attacks[0].key;
    const A = attacker.attacks.find((a) => a.key === key);
    if (!A) fail(`${attacker.name} has no "${key}" attack. It has: ${attacker.attacks.map((a) => a.key).join(', ')}.`);
    ranged = !!A.ranged;
    toHitParts = [{ label: A.name, value: A.toHit }];
    damageNotation = A.damage;
    damageType = A.type;
    label = A.name;
  } else {
    const key = opts.with || attacker.weapons[0] || 'unarmed';
    const W = SRD.WEAPONS[key];
    if (!W) fail(`Unknown weapon "${key}".`);
    if (key !== 'unarmed' && !attacker.weapons.includes(key)) fail(`${attacker.name} is not carrying a ${W.name.toLowerCase()}. They carry: ${attacker.weapons.join(', ') || 'nothing'}.`);
    ranged = W.props.includes('ranged') || (!!opts.thrown && W.props.includes('thrown'));
    finesse = W.props.includes('finesse');
    const str = abilityMod(attacker.abilities.str);
    const dex = abilityMod(attacker.abilities.dex);
    const abMod = W.props.includes('ranged') ? dex : finesse ? Math.max(str, dex) : str;
    const abName = W.props.includes('ranged') || (finesse && dex > str) ? 'Dexterity' : 'Strength';
    toHitParts = [{ label: abName, value: abMod }];
    if (WEAPON_PROFS[attacker.cls]?.(key)) toHitParts.push({ label: 'proficiency', value: profBonus(attacker.level) });
    let base = W.damage;
    if (twoHanded && W.versatile) {
      if (attacker.shield) fail(`${attacker.name} has a shield and cannot swing the ${W.name.toLowerCase()} two-handed.`);
      base = W.versatile;
    }
    damageNotation = key === 'unarmed' ? `${1 + str}` : `${base}${dice.fmtMod(abMod)}`;
    damageType = W.type;
    label = W.name;
  }

  const advState = dice.combineAdv([adv, ...attackAdvSources(attacker, target, ranged)]);
  const d = dice.d20(rng, advState);
  const mod = toHitParts.reduce((a, p) => a + p.value, 0);
  const ac = armorClass(target) + cover;
  const autoCritMelee = !ranged && anyOf(target, ['paralyzed', 'unconscious']);
  const hit = d.natural !== 1 && (d.natural === 20 || d.natural + mod >= ac);
  const crit = hit && (d.natural === 20 || autoCritMelee);
  const record = {
    kind: 'attack', actor: attacker.id, target: target.id, with: label, ranged, adv: advState,
    d20: d.rolls, natural: d.natural, parts: toHitParts, mod, total: d.natural + mod, ac,
    hit, crit, reason: reason || null, ...(cover ? { cover } : {}),
  };
  if (!hit) return record;

  const p = dice.parse(damageNotation);
  const dmg = p.count ? dice.roll(damageNotation, rng, { extraDice: record.crit ? p.count : 0, min: 0 }) : { notation: damageNotation, rolls: [], mod: p.mod, total: Math.max(0, p.mod) };
  record.damage = { ...dmg, type: damageType };

  // Sneak attack: once per turn, finesse or ranged, and advantage or an ally
  // next to the target (the one positional fact the model may assert).
  if (attacker.cls === 'rogue' && (finesse || ranged) && advState !== 'disadvantage' && (advState === 'advantage' || allyAdjacent)) {
    const turnKey = ctx.turnKey || null;
    if (!turnKey || attacker.sneakUsedAt !== turnKey) {
      const n = Math.ceil(attacker.level / 2) * (record.crit ? 2 : 1);
      record.sneakAttack = dice.roll(`${n}d6`, rng);
      attacker.sneakUsedAt = turnKey;
    }
  }
  const amount = record.damage.total + (record.sneakAttack ? record.sneakAttack.total : 0);
  record.applied = applyDamage(target, amount, damageType, { crit: record.crit });
  return record;
};

// ── Hit points ────────────────────────────────────────────────────────────

/* Applies damage after resistances. Characters at 0 fall unconscious and
   start dying (or die outright from massive damage); creatures die at 0.
   Damage to a character already at 0 is a failed death save (two on a
   critical). */
const applyDamage = (target, raw, type, { crit = false } = {}) => {
  if (!Number.isInteger(raw) || raw < 0) fail('Damage must be a whole number of 0 or more.');
  if (type && !SRD.DAMAGE_TYPES.includes(type)) fail(`Unknown damage type "${type}".`);
  let amount = raw;
  let note = null;
  if (type && (target.immune || []).includes(type)) { amount = 0; note = 'immune'; }
  else if (type && (target.resist || []).includes(type)) { amount = Math.floor(amount / 2); note = 'resistant'; }
  else if (type && (target.vulnerable || []).includes(type)) { amount *= 2; note = 'vulnerable'; }

  const before = { hp: target.hp, tempHp: target.tempHp || 0 };
  const out = { target: target.id, raw, type: type || null, amount, note, before };

  if (target.kind === 'pc' && target.hp <= 0 && !target.death.dead) {
    if (amount > 0) {
      if (amount >= target.maxHp) { target.death.dead = true; out.died = 'massive damage'; }
      else {
        target.death.failures = Math.min(3, target.death.failures + (crit ? 2 : 1));
        target.death.stable = false;
        if (target.death.failures >= 3) { target.death.dead = true; out.died = 'death saves'; }
      }
    }
    out.after = { hp: target.hp, tempHp: target.tempHp || 0 };
    return out;
  }

  let left = amount;
  const temp = target.tempHp || 0;
  const absorbed = Math.min(temp, left);
  target.tempHp = temp - absorbed;
  left -= absorbed;
  const overflow = left - target.hp;
  target.hp = Math.max(0, target.hp - left);

  if (target.hp === 0) {
    if (target.kind === 'npc') { target.dead = true; out.died = 'killed'; }
    else if (overflow >= target.maxHp) { target.death.dead = true; out.died = 'massive damage'; }
    else {
      out.dropped = true;
      target.death = { successes: 0, failures: 0, stable: false, dead: false };
      if (!has(target, 'unconscious')) target.conditions = [...target.conditions, 'unconscious'];
    }
  }
  out.after = { hp: target.hp, tempHp: target.tempHp };
  return out;
};

const heal = (target, amount) => {
  if (!Number.isInteger(amount) || amount < 0) fail('Healing must be a whole number of 0 or more.');
  if (isDead(target)) fail(`${target.name} is dead; healing cannot help.`);
  const before = target.hp;
  target.hp = Math.min(target.maxHp, target.hp + amount);
  const out = { target: target.id, amount, before, after: target.hp };
  if (before === 0 && target.hp > 0 && target.kind === 'pc') {
    target.death = { successes: 0, failures: 0, stable: false, dead: false };
    target.conditions = target.conditions.filter((c) => c !== 'unconscious');
    out.revived = true;
  }
  return out;
};

const deathSave = (actor, rng) => {
  if (actor.kind !== 'pc') fail('Only player characters make death saves.');
  if (actor.hp > 0) fail(`${actor.name} is not dying.`);
  if (actor.death.dead) fail(`${actor.name} is dead.`);
  if (actor.death.stable) fail(`${actor.name} is stable and does not roll.`);
  const n = rng(20);
  const out = { kind: 'death_save', actor: actor.id, d20: [n], natural: n };
  if (n === 20) {
    actor.hp = 1;
    actor.death = { successes: 0, failures: 0, stable: false, dead: false };
    actor.conditions = actor.conditions.filter((c) => c !== 'unconscious');
    out.result = 'revived';
  } else if (n === 1) {
    actor.death.failures = Math.min(3, actor.death.failures + 2);
    out.result = 'two failures';
  } else if (n >= 10) {
    actor.death.successes += 1;
    out.result = 'success';
  } else {
    actor.death.failures += 1;
    out.result = 'failure';
  }
  if (actor.death.successes >= 3) { actor.death.stable = true; out.stable = true; }
  if (actor.death.failures >= 3) { actor.death.dead = true; out.died = true; }
  out.death = { ...actor.death };
  return out;
};

/* Stabilising a dying ally: a DC 10 Wisdom (Medicine) check by the helper. */
const stabilize = (helper, target, rng) => {
  if (target.kind !== 'pc' || target.hp > 0 || target.death.dead) fail(`${target.name} is not dying.`);
  assertCanAct(helper);
  const check = abilityCheck(helper, { skill: 'medicine', dc: 10, reason: `stabilise ${target.name}` }, rng);
  if (check.success) target.death.stable = true;
  return { ...check, kind: 'stabilize', target: target.id, stabilized: check.success };
};

// ── Spells ────────────────────────────────────────────────────────────────

const castingMod = (caster) => abilityMod(caster.abilities[SRD.CLASSES[caster.cls].caster]);
const spellDc = (caster) => 8 + profBonus(caster.level) + castingMod(caster);
const cantripDice = (level) => (level >= 17 ? 4 : level >= 11 ? 3 : level >= 5 ? 2 : 1);

/* Adds `extra` copies of a "NdS" to a notation that shares the die size. */
const upcast = (notation, scale, extra) => {
  if (!extra || !scale) return notation;
  const base = dice.parse(notation);
  const add = dice.parse(scale);
  return `${base.count + add.count * extra}d${base.sides}${dice.fmtMod(base.mod)}`;
};

const castSpell = (caster, targets, { spell, slotLevel, adv = 'none', cover = 0, reason }, rng) => {
  assertCanAct(caster);
  if (caster.kind !== 'pc' || !SRD.CLASSES[caster.cls]?.caster) fail(`${caster.name} cannot cast spells.`);
  const S = SRD.SPELLS[spell];
  if (!S) fail(`Unknown spell "${spell}".`);
  if (!caster.spells.includes(spell)) fail(`${caster.name} does not know ${S.name}. They know: ${caster.spells.join(', ')}.`);
  if (!targets.length) fail(`${S.name} needs a target.`);

  let slot = 0;
  if (S.level > 0) {
    slot = slotLevel || S.level;
    if (slot < S.level) fail(`${S.name} needs a level ${S.level} slot or higher.`);
    const i = slot - 1;
    if (!caster.slots || i >= caster.slots.max.length) fail(`${caster.name} has no level ${slot} slots.`);
    if (caster.slots.used[i] >= caster.slots.max[i]) fail(`${caster.name} has no level ${slot} slots left.`);
    caster.slots.used[i] += 1;
  }
  const extra = S.level > 0 ? slot - S.level : cantripDice(caster.level) - 1;
  const record = { kind: 'spell', actor: caster.id, spell, name: S.name, slot, reason: reason || null, results: [] };

  if (S.kind === 'heal') {
    const notation = upcast(S.dice, S.scale, extra);
    for (const t of targets) {
      const r = dice.roll(notation, rng);
      const amount = r.total + (S.addMod ? castingMod(caster) : 0);
      record.results.push({ target: t.id, roll: r, mod: S.addMod ? castingMod(caster) : 0, healed: heal(t, Math.max(0, amount)) });
    }
    return record;
  }

  for (const t of targets) if (isDead(t)) fail(`${t.name} is already dead.`);

  if (S.kind === 'auto') {
    const darts = S.darts + Math.max(0, extra);
    // Darts go round the targets in turn; a dart meant for a creature that
    // has already died goes to the next one still standing.
    let next = 0;
    for (let k = 0; k < darts; k++) {
      let t = null;
      for (let tries = 0; tries < targets.length && !t; tries++) {
        const c = targets[(next + tries) % targets.length];
        if (!isDead(c)) { t = c; next = (next + tries + 1) % targets.length; }
      }
      if (!t) break;
      const r = dice.roll(S.dice, rng);
      record.results.push({ target: t.id, dart: k + 1, roll: r, applied: applyDamage(t, r.total, S.type) });
    }
    return record;
  }

  const notation = S.level === 0 ? `${cantripDice(caster.level) * dice.parse(S.dice).count}d${dice.parse(S.dice).sides}` : upcast(S.dice, S.scale, extra);

  if (S.kind === 'attack') {
    const parts = [{ label: SRD.ABILITY_NAMES[SRD.CLASSES[caster.cls].caster], value: castingMod(caster) }, { label: 'proficiency', value: profBonus(caster.level) }];
    const mod = parts.reduce((a, p) => a + p.value, 0);
    for (const t of targets.slice(0, 1)) {
      const advState = dice.combineAdv([adv, ...attackAdvSources(caster, t, !S.melee)]);
      const d = dice.d20(rng, advState);
      const ac = armorClass(t) + cover;
      const hit = d.natural !== 1 && (d.natural === 20 || d.natural + mod >= ac);
      const crit = hit && d.natural === 20;
      const res = { target: t.id, d20: d.rolls, natural: d.natural, adv: advState, parts, mod, total: d.natural + mod, ac, hit, crit };
      if (hit) {
        const r = dice.roll(notation, rng, { extraDice: crit ? dice.parse(notation).count : 0 });
        res.damage = { ...r, type: S.type };
        res.applied = applyDamage(t, r.total, S.type, { crit });
      }
      record.results.push(res);
    }
    return record;
  }

  // Save spells roll damage once and every target saves against it.
  const dc = spellDc(caster);
  const dmg = dice.roll(notation, rng);
  record.damage = { ...dmg, type: S.type };
  record.dc = dc;
  for (const t of targets) {
    const save = savingThrow(t, { ability: S.save, dc, reason: S.name }, rng);
    const amount = save.success ? (S.half ? Math.floor(dmg.total / 2) : 0) : dmg.total;
    record.results.push({ target: t.id, save, applied: applyDamage(t, amount, S.type) });
  }
  return record;
};

// ── Conditions, rests, experience, gear ───────────────────────────────────

const setCondition = (actor, condition, on) => {
  if (!SRD.CONDITIONS.includes(condition)) fail(`Unknown condition "${condition}". Conditions: ${SRD.CONDITIONS.join(', ')}.`);
  if (condition === 'unconscious' && !on && actor.hp <= 0) fail(`${actor.name} is at 0 hit points; only healing wakes them.`);
  const before = [...(actor.conditions || [])];
  const set = new Set(before);
  if (on) set.add(condition); else set.delete(condition);
  actor.conditions = [...set];
  return { kind: 'condition', actor: actor.id, condition, on, before, after: [...actor.conditions] };
};

/* Spends up to `spend` hit dice, each healing die + Constitution modifier. */
const shortRest = (actor, spend, rng) => {
  if (actor.kind !== 'pc') fail('Only characters rest.');
  if (isDead(actor)) fail(`${actor.name} is dead.`);
  const n = Math.max(0, Math.min(Number(spend) || 0, actor.hitDice.left));
  const con = abilityMod(actor.abilities.con);
  const rolls = [];
  let total = 0;
  for (let i = 0; i < n; i++) {
    const r = dice.roll(`1d${actor.hitDice.die}`, rng);
    const v = Math.max(0, r.total + con);
    rolls.push({ ...r, con, healed: v });
    total += v;
  }
  actor.hitDice.left -= n;
  const healed = actor.hp > 0 ? heal(actor, total) : { before: actor.hp, after: actor.hp, amount: 0 };
  return { kind: 'short_rest', actor: actor.id, spent: n, rolls, healed };
};

const longRest = (actor) => {
  if (actor.kind !== 'pc') fail('Only characters rest.');
  if (isDead(actor)) fail(`${actor.name} is dead.`);
  const before = actor.hp;
  actor.hp = actor.maxHp;
  actor.tempHp = 0;
  actor.death = { successes: 0, failures: 0, stable: false, dead: false };
  actor.conditions = actor.conditions.filter((c) => !['unconscious', 'prone'].includes(c));
  if (actor.slots) actor.slots.used = actor.slots.max.map(() => 0);
  const regain = Math.max(1, Math.floor(actor.hitDice.max / 2));
  actor.hitDice.left = Math.min(actor.hitDice.max, actor.hitDice.left + regain);
  return { kind: 'long_rest', actor: actor.id, hp: { before, after: actor.hp }, hitDiceLeft: actor.hitDice.left };
};

const levelForXp = (xp) => {
  let lvl = 1;
  for (let l = 2; l <= SRD.MAX_LEVEL; l++) if (xp >= SRD.XP_FOR_LEVEL[l]) lvl = l;
  return lvl;
};

/* Adds experience and levels up as many times as it pays for. Hit points
   go up by the hit die's fixed average, so a level never depends on luck
   the player didn't get to see. */
const awardXp = (actor, amount) => {
  if (actor.kind !== 'pc') fail('Only characters earn experience.');
  if (!Number.isInteger(amount) || amount < 0 || amount > 100000) fail('Experience is a whole number from 0 to 100000.');
  const out = { kind: 'xp', actor: actor.id, amount, before: { xp: actor.xp, level: actor.level }, levels: [] };
  actor.xp += amount;
  const target = levelForXp(actor.xp);
  while (actor.level < target) {
    actor.level += 1;
    const gain = Math.max(1, hpAverage(actor.hitDice.die) + abilityMod(actor.abilities.con) + (actor.race === 'dwarf' ? 1 : 0));
    actor.maxHp += gain;
    actor.hp += gain;
    actor.hitDice.max += 1;
    actor.hitDice.left += 1;
    if (actor.slots) {
      const max = SRD.FULL_CASTER_SLOTS[actor.level];
      actor.slots = { max: [...max], used: max.map((_, i) => actor.slots.used[i] || 0) };
    }
    out.levels.push({ level: actor.level, hpGain: gain });
  }
  out.after = { xp: actor.xp, level: actor.level };
  return out;
};

/* Experience for a fight: each defeated creature's value, shared evenly. */
const encounterXp = (defeated, partySize) => {
  const total = defeated.reduce((a, m) => a + (m.xpValue || 0), 0);
  return { total, each: partySize ? Math.floor(total / partySize) : 0 };
};

const cleanItem = (name) => {
  const s = String(name || '').trim().replace(/\s+/g, ' ');
  if (!s || s.length > 60) fail('An item name is 1 to 60 characters.');
  return s;
};

const giveItem = (actor, name, qty = 1) => {
  const n = cleanItem(name);
  if (!Number.isInteger(qty) || qty < 1 || qty > 999) fail('Quantity is a whole number from 1 to 999.');
  const key = n.toLowerCase();
  const weaponKey = Object.keys(SRD.WEAPONS).find((k) => SRD.WEAPONS[k].name.toLowerCase() === key || k === key.replace(/ /g, '_'));
  if (weaponKey && actor.kind === 'pc' && !actor.weapons.includes(weaponKey)) actor.weapons = [...actor.weapons, weaponKey];
  const inv = actor.inventory || (actor.inventory = []);
  const found = inv.find((i) => i.name.toLowerCase() === key);
  if (found) found.qty += qty; else inv.push({ name: n, qty });
  return { kind: 'item', actor: actor.id, name: n, qty, change: 'gain', weapon: weaponKey || null };
};

const takeItem = (actor, name, qty = 1) => {
  const key = cleanItem(name).toLowerCase();
  if (!Number.isInteger(qty) || qty < 1) fail('Quantity is a whole number of 1 or more.');
  const inv = actor.inventory || [];
  const found = inv.find((i) => i.name.toLowerCase() === key);
  if (!found) fail(`${actor.name} has no "${name}". They carry: ${inv.map((i) => i.name).join(', ') || 'nothing'}.`);
  if (found.qty < qty) fail(`${actor.name} only has ${found.qty} ${found.name}.`);
  found.qty -= qty;
  if (found.qty === 0) actor.inventory = inv.filter((i) => i !== found);
  return { kind: 'item', actor: actor.id, name: found.name, qty, change: 'lose' };
};

const changeGold = (actor, delta) => {
  if (!Number.isInteger(delta) || Math.abs(delta) > 100000) fail('Gold change is a whole number up to 100000 either way.');
  if ((actor.gold || 0) + delta < 0) fail(`${actor.name} has only ${actor.gold || 0} gp.`);
  const before = actor.gold || 0;
  actor.gold = before + delta;
  return { kind: 'gold', actor: actor.id, delta, before, after: actor.gold };
};

// ── Combat order ──────────────────────────────────────────────────────────

/* Rolls initiative for everyone and sorts: total, then Dexterity, then
   characters before creatures, then by id so the order is total. */
const rollInitiative = (actors, rng) => {
  const rolls = actors.map((a) => {
    const n = rng(20);
    const mod = abilityMod(a.abilities.dex);
    return { id: a.id, name: a.name, d20: [n], mod, total: n + mod, dex: a.abilities.dex, pc: a.kind === 'pc' };
  });
  rolls.sort((x, y) => y.total - x.total || y.dex - x.dex || (y.pc - x.pc) || (x.id < y.id ? -1 : 1));
  return rolls;
};

/* Someone joins a fight under way: they roll, take their place in the order,
   and whoever's turn it is keeps it. */
const joinFight = (combat, actor, rng) => {
  const [roll] = rollInitiative([actor], rng);
  const at = combat.order.findIndex((o) => o.total < roll.total);
  const i = at < 0 ? combat.order.length : at;
  combat.order.splice(i, 0, { id: actor.id, total: roll.total });
  if (i <= combat.turn) combat.turn += 1;
  return roll;
};

/* Advances a combat object to the next creature still standing (or dying
   characters, who still take turns to roll death saves). */
const nextTurn = (combat, actorsById) => {
  if (!combat || !combat.order?.length) fail('There is no fight going on.');
  const n = combat.order.length;
  for (let step = 1; step <= n; step++) {
    const idx = (combat.turn + step) % n;
    const a = actorsById[combat.order[idx].id];
    if (!a || isDead(a)) continue;
    if (combat.turn + step >= n) combat.round += 1;
    combat.turn = idx;
    return { kind: 'turn', round: combat.round, actor: a.id, name: a.name };
  }
  fail('Everyone in the fight is dead.');
};

const sheetSummary = (a) => ({
  id: a.id, name: a.name, kind: a.kind,
  ...(a.kind === 'pc' ? { race: a.race, cls: a.cls, level: a.level } : { monster: a.monster }),
  hp: a.hp, maxHp: a.maxHp, tempHp: a.tempHp || 0, ac: armorClass(a),
  conditions: a.conditions || [],
  ...(a.kind === 'pc' ? { death: a.death, slotsLeft: a.slots ? a.slots.max.map((m, i) => m - a.slots.used[i]) : null, weapons: a.weapons, spells: a.spells } : { dead: !!a.dead, attacks: a.attacks.map((x) => x.key) }),
});

module.exports = {
  RuleError, abilityMod, profBonus, signed, armorClass, createCharacter, spawnMonster,
  abilityCheck, savingThrow, attack, applyDamage, heal, deathSave, stabilize, castSpell, spellDc,
  setCondition, shortRest, longRest, awardXp, levelForXp, encounterXp, giveItem, takeItem, changeGold,
  rollInitiative, joinFight, nextTurn, isDead, isDown, assertCanAct, sheetSummary,
};
