// Lorekeeper's deterministic half: dice, the rules engine, the hash-chained
// event log, the wiki graph, the DM tools and the context builder. Rigged
// dice throughout, so every roll in here is known in advance and every
// number the engine produces can be checked by hand. No install, no
// emulator, no network. Runs in CI.
//
//   node functions/test/lorekeeper-pure.test.mjs

import { createRequire } from 'module';
import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import path from 'path';

const require = createRequire(import.meta.url);
const here = path.dirname(fileURLToPath(import.meta.url));
const SRD = require('../lorekeeper/srd');
const dice = require('../lorekeeper/dice');
const R = require('../lorekeeper/rules');
const L = require('../lorekeeper/ledger');
const W = require('../lorekeeper/wiki');
const T = require('../lorekeeper/tools');
const { buildContext } = require('../lorekeeper/context');
const P = require('../lorekeeper/prompts');

let failures = 0, passes = 0;
const ok = (name, cond, extra = '') => {
  if (cond) { passes++; console.log(`  ok   ${name}`); }
  else { failures++; console.log(`  FAIL ${name}${extra ? ` (${extra})` : ''}`); }
};
const eq = (name, a, b) => ok(name, JSON.stringify(a) === JSON.stringify(b), `got ${JSON.stringify(a)}, want ${JSON.stringify(b)}`);
const throws = (name, fn, re) => {
  try { fn(); ok(name, false, 'did not throw'); }
  catch (e) { ok(name, !re || re.test(e.message), e.message); }
};

const rig = (...faces) => dice.riggedRng(faces);

const scores = { str: 15, dex: 14, con: 13, int: 12, wis: 10, cha: 8 };
const fighter = () => R.createCharacter({ id: 'p1', ownerUid: 'u1', name: 'Bram', race: 'human', cls: 'fighter', scores, skills: ['athletics', 'perception'] });
const rogue = () => R.createCharacter({ id: 'p2', ownerUid: 'u2', name: 'Pip', race: 'halfling', cls: 'rogue', scores: { str: 8, dex: 15, con: 14, int: 12, wis: 13, cha: 10 }, skills: ['stealth', 'perception', 'deception', 'acrobatics'] });
const wizard = () => R.createCharacter({ id: 'p3', ownerUid: 'u3', name: 'Ilse', race: 'elf', cls: 'wizard', scores: { str: 8, dex: 14, con: 13, int: 15, wis: 12, cha: 10 }, skills: ['arcana', 'history'] });
const cleric = () => R.createCharacter({ id: 'p4', ownerUid: 'u4', name: 'Oswin', race: 'dwarf', cls: 'cleric', scores: { str: 14, dex: 8, con: 13, int: 10, wis: 15, cha: 12 }, skills: ['medicine', 'religion'] });
const goblin = (rng = rig(4, 3)) => R.spawnMonster('goblin', { id: 'm1', name: 'Goblin' }, rng).sheet;

// ── dice ──
console.log('dice:');
eq('parse 2d6+3', dice.parse('2d6+3'), { count: 2, sides: 6, mod: 3, keepHighest: null });
eq('parse d20', dice.parse('d20'), { count: 1, sides: 20, mod: 0, keepHighest: null });
eq('parse 4d6kh3', dice.parse('4d6kh3').keepHighest, 3);
eq('parse flat', dice.parse('5'), { count: 0, sides: 0, mod: 5, keepHighest: null });
throws('no d7', () => dice.parse('1d7'), /no d7/);
throws('no 1000 dice', () => dice.parse('1000d6'), /out of range/);
throws('not notation', () => dice.parse('fireball'), /not dice notation/);
eq('roll adds up', dice.roll('2d6+3', rig(4, 5)).total, 12);
eq('roll keeps every die', dice.roll('2d6+3', rig(4, 5)).rolls, [4, 5]);
eq('keep highest', dice.roll('4d6kh3', rig(1, 6, 3, 5)).total, 14);
eq('crit doubles dice not modifier', dice.roll('1d8+3', rig(5, 7), { extraDice: 1 }).total, 15);
eq('minimum floor', dice.roll('1d4-3', rig(1), { min: 0 }).total, 0);
eq('advantage keeps higher', dice.d20(rig(3, 17), 'advantage').natural, 17);
eq('disadvantage keeps lower', dice.d20(rig(3, 17), 'disadvantage').natural, 3);
eq('adv and dis cancel', dice.combineAdv(['advantage', 'disadvantage', 'advantage']), 'none');
throws('rigged dice refuse an impossible face', () => dice.roll('1d6', rig(7)), /not on a d6/);
{
  const counts = new Array(21).fill(0);
  for (let i = 0; i < 20000; i++) counts[dice.cryptoRng(20)]++;
  ok('crypto d20 hits every face, none outside', counts[0] === 0 && counts.slice(1).every((n) => n > 800 && n < 1200), counts.join(','));
}

// ── characters ──
console.log('characters:');
{
  const b = fighter();
  eq('human gets +1 everywhere', b.abilities, { str: 16, dex: 15, con: 14, int: 13, wis: 11, cha: 9 });
  eq('fighter hp = 10 + con', b.maxHp, 12);
  eq('chain mail and shield: AC 18', b.ac, 18);
  eq('fighter saves', b.saves, ['str', 'con']);
  const d = cleric();
  eq('hill dwarf: 8 + 2 con (13+2) + 1 toughness', d.maxHp, 11);
  eq('scale mail caps dex: 14 + min(-1,2) + 2', d.ac, 15);
  eq('dwarf resists poison', d.resist, ['poison']);
  const e = wizard();
  ok('elf gets perception', e.profSkills.includes('perception'));
  eq('wizard slots at level 1', e.slots, { max: [2], used: [0] });
  throws('scores must be the standard array', () => R.createCharacter({ name: 'X', race: 'human', cls: 'fighter', scores: { ...scores, str: 18 }, skills: ['athletics', 'perception'] }), /standard array/);
  throws('skill count enforced', () => R.createCharacter({ name: 'X', race: 'human', cls: 'fighter', scores, skills: ['athletics'] }), /exactly 2/);
  throws('class skill list enforced', () => R.createCharacter({ name: 'X', race: 'human', cls: 'fighter', scores, skills: ['arcana', 'athletics'] }), /cannot pick arcana/);
  throws('unknown class refused', () => R.createCharacter({ name: 'X', race: 'human', cls: 'bard', scores, skills: [] }), /Unknown class/);
}

// ── checks and saves ──
console.log('checks and saves:');
{
  const b = fighter();
  const r = R.abilityCheck(b, { skill: 'athletics', dc: 15 }, rig(10));
  eq('athletics: 10 + 3 str + 2 prof', r.total, 15);
  ok('meets DC succeeds', r.success);
  eq('breakdown lists both parts', r.parts.map((p) => p.label), ['Strength', 'proficiency']);
  const r2 = R.abilityCheck(b, { skill: 'stealth', dc: 15 }, rig(10));
  eq('not proficient: no bonus', r2.total, 12);
  b.conditions = ['poisoned'];
  const r3 = R.abilityCheck(b, { skill: 'athletics', dc: 10 }, rig(18, 4));
  ok('poisoned rolls with disadvantage', r3.adv === 'disadvantage' && r3.natural === 4);
  throws('DC range enforced', () => R.abilityCheck(b, { skill: 'athletics', dc: 50 }, rig(10)), /DC/);
  const h = rogue();
  const r4 = R.abilityCheck(h, { skill: 'stealth', dc: 10 }, rig(1, 12));
  ok('halfling rerolls a natural 1', r4.lucky === 12 && r4.natural === 12);
  const s = R.savingThrow(b, { ability: 'con', dc: 12 }, rig(8));
  eq('con save with proficiency: 8 + 2 + 2', s.total, 12);
  b.conditions = ['paralyzed'];
  ok('paralysed auto-fails dex save', R.savingThrow(b, { ability: 'dex', dc: 5 }, rig()).autoFail === true);
  const d = cleric();
  ok('dwarf has advantage on saves against poison', R.savingThrow(d, { ability: 'con', dc: 10, reason: 'poison needle' }, rig(2, 15)).adv === 'advantage');
}

// ── attacks and damage ──
console.log('attacks:');
{
  const b = fighter();
  const g = goblin();
  eq('goblin hp rolled from 2d6', g.hp, 7);
  const hit = R.attack(b, g, { with: 'longsword' }, rig(12, 6));
  eq('to hit: 12 + 3 + 2', hit.total, 17);
  ok('17 beats AC 15', hit.hit && !hit.crit);
  eq('damage 1d8+3', hit.damage.total, 9);
  ok('goblin dies at 0', g.hp === 0 && g.dead && hit.applied.died === 'killed');
  throws('cannot attack the dead', () => R.attack(b, g, { with: 'longsword' }, rig(12, 6)), /already dead/);

  const g2 = goblin();
  const miss = R.attack(b, g2, { with: 'longsword' }, rig(1));
  ok('natural 1 always misses', !miss.hit);
  const crit = R.attack(b, g2, { with: 'longsword' }, rig(20, 2, 3));
  ok('natural 20 crits', crit.crit);
  eq('crit doubles dice: 2 + 3 + 3', crit.damage.total, 8);
  throws('must carry the weapon', () => R.attack(b, goblin(), { with: 'greataxe' }, rig(10)), /not carrying/);
  throws('no two hands with a shield', () => R.attack(b, goblin(), { with: 'longsword', twoHanded: true }, rig(15, 3)), /shield/);

  const g3 = goblin();
  g3.conditions = ['prone'];
  const melee = R.attack(b, g3, { with: 'longsword' }, rig(2, 15, 4));
  ok('prone target: melee has advantage', melee.adv === 'advantage' && melee.natural === 15);
  const g4 = goblin();
  g4.conditions = ['unconscious'];
  const ko = R.attack(b, g4, { with: 'longsword' }, rig(10, 11, 1, 1));
  ok('melee hit on an unconscious target is a crit', ko.crit);

  const p = rogue();
  const g5 = goblin(rig(6, 6));
  const sneak = R.attack(p, g5, { with: 'rapier', allyAdjacent: true }, rig(14, 3, 4), { turnKey: 't1' });
  ok('sneak attack with an ally adjacent', !!sneak.sneakAttack && sneak.sneakAttack.total === 4);
  eq('rogue rapier: 3 + 3 dex (15+2) + 4 sneak', sneak.applied.amount, 10);
  const again = R.attack(p, g5, { with: 'rapier', allyAdjacent: true }, rig(14, 3), { turnKey: 't1' });
  ok('sneak attack only once per turn', !again.sneakAttack);

  const sk = R.spawnMonster('skeleton', { id: 'm9' }, rig(8, 8)).sheet;
  eq('skeleton hp 2d8+4', sk.hp, 20);
  const d = cleric();
  const smash = R.attack(d, sk, { with: 'mace' }, rig(15, 4));
  eq('skeleton vulnerable to bludgeoning: (4+2)*2', smash.applied.amount, 12);
  ok('vulnerability noted', smash.applied.note === 'vulnerable');
  eq('immune to poison', R.applyDamage(sk, 10, 'poison').amount, 0);
}

// ── dying ──
console.log('dying:');
{
  const b = fighter();
  const out = R.applyDamage(b, 15, 'slashing');
  ok('drops to 0 and falls unconscious', b.hp === 0 && out.dropped && b.conditions.includes('unconscious'));
  throws('a downed character cannot attack', () => R.attack(b, goblin(), { with: 'longsword' }, rig(10)), /0 hit points/);
  R.applyDamage(b, 3, 'slashing');
  eq('damage at 0 is a failed death save', b.death.failures, 1);
  R.applyDamage(b, 3, 'slashing', { crit: true });
  eq('a crit at 0 is two', b.death.failures, 3);
  ok('three failures is death', b.death.dead);
  throws('the dead cannot be healed', () => R.heal(b, 5), /dead/);

  const c = fighter();
  R.applyDamage(c, 12 + 12, 'bludgeoning');
  ok('massive damage kills outright', c.death.dead);

  const s = fighter();
  R.applyDamage(s, 12, 'fire');
  eq('death save 10+ is a success', R.deathSave(s, rig(10)).result, 'success');
  eq('death save 1 is two failures', R.deathSave(s, rig(1)).death.failures, 2);
  const up = R.deathSave(s, rig(20));
  ok('natural 20 gets back up with 1 hp', up.result === 'revived' && s.hp === 1 && !s.conditions.includes('unconscious'));

  const t = fighter();
  R.applyDamage(t, 12, 'fire');
  const healed = R.heal(t, 4);
  ok('healing from 0 revives and clears unconscious', healed.revived && t.hp === 4 && !t.conditions.includes('unconscious'));
  eq('healing caps at max', R.heal(t, 100).after, 12);
  const u = fighter();
  u.tempHp = 5;
  R.applyDamage(u, 7, 'slashing');
  ok('temp hp soak first', u.tempHp === 0 && u.hp === 10);
}

// ── spells ──
console.log('spells:');
{
  const z = wizard();
  const g = goblin(rig(6, 6));
  const bolt = R.castSpell(z, [g], { spell: 'fire_bolt' }, rig(14, 7));
  ok('fire bolt: spell attack 14 + 3 int + 2 prof hits AC 15', bolt.results[0].hit);
  eq('fire bolt damage', bolt.results[0].applied.amount, 7);
  eq('cantrip uses no slot', z.slots.used, [0]);
  const g2 = goblin(rig(1, 1));
  const g3 = goblin(rig(6, 6));
  g3.id = 'm2';
  const mm = R.castSpell(z, [g2, g3], { spell: 'magic_missile' }, rig(1, 3, 2));
  eq('three darts', mm.results.length, 3);
  eq('a dart meant for the dead goblin goes to the living one', mm.results.map((r) => r.target), ['m1', 'm2', 'm2']);
  eq('slot spent', z.slots.used, [1]);
  ok('first dart kills the 2-hp goblin', g2.dead);
  const bh = R.castSpell(z, [goblin(rig(6, 6))], { spell: 'burning_hands' }, rig(4, 4, 4, 18));
  eq('save DC = 8 + 2 prof + 3 int (15+1)', bh.dc, 13);
  eq('successful dex save halves 12 to 6', bh.results[0].applied.amount, 6);
  eq('both slots spent', z.slots.used, [2]);
  throws('no slots left', () => R.castSpell(z, [goblin()], { spell: 'magic_missile' }, rig()), /no level 1 slots left/);
  throws('cannot cast unknown spells', () => R.castSpell(z, [goblin()], { spell: 'cure_wounds' }, rig()), /does not know/);
  throws('a level 2 spell needs a level 2 slot', () => R.castSpell(z, [goblin()], { spell: 'shatter' }, rig()), /no level 2 slots/);
  const d = cleric();
  const b = fighter();
  R.applyDamage(b, 10, 'slashing');
  const cw = R.castSpell(d, [b], { spell: 'cure_wounds' }, rig(5));
  eq('cure wounds: 2 hp + 5 + 3 wis (15+1)', cw.results[0].healed.after, 10);
  throws('fighters cannot cast', () => R.castSpell(b, [d], { spell: 'cure_wounds' }, rig()), /cannot cast/);
}

// ── rests, xp, gear ──
console.log('rests, xp, gear:');
{
  const b = fighter();
  R.applyDamage(b, 8, 'slashing');
  const sr = R.shortRest(b, 5, rig(6));
  ok('short rest spends only the hit dice they have', sr.spent === 1 && b.hp === 4 + 6 + 2 && b.hitDice.left === 0);
  R.longRest(b);
  ok('long rest restores everything and half the hit dice (min 1)', b.hp === b.maxHp && b.hitDice.left === 1);
  const up = R.awardXp(b, 900);
  eq('900 xp is level 3', b.level, 3);
  eq('two level ups at fixed average 6 + 2 con', up.levels.map((l) => l.hpGain), [8, 8]);
  eq('max hp 12 + 16', b.maxHp, 28);
  const z = wizard();
  R.awardXp(z, 2700);
  eq('wizard level 4 slots', z.slots.max, [4, 3]);
  eq('proficiency at 5', R.profBonus(5), 3);
  R.giveItem(b, 'Potion of Healing', 2);
  eq('items stack', R.giveItem(b, 'potion of healing', 1) && b.inventory.find((i) => /potion/i.test(i.name)).qty, 3);
  throws('cannot lose what you do not have', () => R.takeItem(b, 'crown jewels'), /no "crown jewels"/);
  R.giveItem(b, 'Greataxe');
  ok('a rules weapon picked up becomes usable', b.weapons.includes('greataxe'));
  throws('cannot spend gold you lack', () => R.changeGold(b, -1000), /has only/);
  const order = R.rollInitiative([fighter(), goblin()], rig(10, 10));
  eq('initiative tie goes to higher dex (15 over 14)', order.map((o) => o.id), ['p1', 'm1']);
}

// ── ledger ──
console.log('ledger:');
{
  eq('canonical sorts keys', L.canonical({ b: 1, a: [1, { d: 2, c: undefined }] }), '{"a":[1,{"d":2}],"b":1}');
  const first = L.seal([{ type: 'say', at: 1, summary: 'a', data: { x: 1 } }, { type: 'attack', at: 2, summary: 'b', data: { y: [1, 2] } }], { headSeq: 0, headHash: L.GENESIS });
  eq('seq numbers', first.events.map((e) => e.seq), [1, 2]);
  ok('chained', first.events[1].prevHash === first.events[0].hash && first.events[0].prevHash === L.GENESIS);
  const second = L.seal([{ type: 'narration', at: 3, summary: 'c', data: { text: 'hi' } }], { headSeq: first.headSeq, headHash: first.headHash });
  const all = [...first.events, ...second.events];
  ok('a sealed log verifies', L.verify(all).ok);
  const viaDb = JSON.parse(JSON.stringify(all));
  ok('it still verifies after a round trip', L.verify(viaDb).ok);
  const edited = JSON.parse(JSON.stringify(all));
  edited[0].data.x = 2;
  eq('an edited event is caught', L.verify(edited).at, 1);
  const forged = JSON.parse(JSON.stringify(all));
  forged[1].summary = 'Bram hits for 99';
  forged[1].hash = L.hashOf(forged[1].prevHash, L.bodyOf(forged[1]));
  eq('re-hashing one event breaks the next link', L.verify(forged).at, 3);
  ok('a dropped event is caught', !L.verify([all[0], all[2]]).ok);
  eq('doc ids sort', [L.docId(9), L.docId(10)].sort(), ['00000009', '00000010']);
}

// ── wiki ──
console.log('wiki:');
{
  const pages = {};
  const idFor = (p) => `f${p.facts.length + 1}`;
  W.addFact(pages, { title: 'Thornwick', kind: 'place', text: 'A mill town on the [[River Sedge]]; the [[Rusty Lantern]] is its only inn.' }, { seq: 1, day: 1, idFor });
  W.addFact(pages, { title: 'Rusty Lantern', kind: 'place', text: 'Run by [[Marta Quill]], who never forgets a face.' }, { seq: 2, day: 1, idFor });
  W.addFact(pages, { title: 'Marta Quill', kind: 'npc', text: 'Marta is secretly a smuggler for the [[Grey Hand]].', visibility: 'dm' }, { seq: 3, day: 1, idFor });
  W.addFact(pages, { title: 'Marta Quill', text: 'A broad-shouldered innkeeper with flour on her sleeves.', aliases: ['Marta'] }, { seq: 4, day: 1, idFor });
  eq('slugify', W.slugify('Marta Quill’s Inn!'), 'marta-quills-inn');
  eq('links extracted', pages.thornwick.facts[0].links, ['river-sedge', 'rusty-lantern']);
  throws('a repeat fact is refused', () => W.addFact(pages, { title: 'Thornwick', text: 'A mill town on the [[River Sedge]]; the [[Rusty Lantern]] is its only inn.' }, { idFor }), /already records/);
  throws('a new page needs a kind', () => W.addFact(pages, { title: 'Nowhere', text: 'x' }, { idFor }), /kind/);
  const { party, dm } = W.split(pages['marta-quill']);
  ok('split keeps the secret out of the party copy', party.facts.length === 1 && !JSON.stringify(party).includes('smuggler'));
  ok('and in the DM copy', dm.facts.length === 1 && dm.facts[0].visibility === 'dm');
  ok('a DM-only page has no party copy', W.split({ slug: 's', title: 'S', kind: 'lore', aliases: [], facts: [{ id: 'f1', text: 'x', visibility: 'dm' }] }).party === null);
  eq('merge restores order', W.merge(party, dm).facts.map((f) => f.id), ['f1', 'f2']);
  eq('party view hides the dm fact', W.visibleFacts(pages['marta-quill'], 'party').length, 1);
  ok('party cannot follow a link that is only in a secret', !W.linksOf(pages['marta-quill'], 'party').includes('grey-hand'));
  eq('mentions by alias', W.mentioned(pages, 'I ask Marta about rooms'), ['marta-quill']);
  eq('neighbourhood follows links one hop', W.neighborhood(pages, ['thornwick'], 'dm').sort(), ['rusty-lantern', 'thornwick']);
  W.addFact(pages, { title: 'Rusty Lantern', text: 'The inn burned down in the night.', supersedes: 'f1' }, { seq: 5, day: 2, idFor });
  eq('superseded facts drop out of the present', W.visibleFacts(pages['rusty-lantern'], 'party').map((f) => f.id), ['f2']);
  eq('but stay in the history', W.visibleFacts(pages['rusty-lantern'], 'party', { includePast: true }).length, 2);
  eq('search', W.search(pages, 'innkeeper flour', 'party'), ['marta-quill']);
  eq('search never surfaces a secret to the party', W.search(pages, 'smuggler', 'party'), []);
}

// ── tools ──
console.log('tools:');
const mkWorld = (faces) => {
  const actors = { p1: fighter(), p2: rogue() };
  const campaign = { id: 'c', name: 'Test', scene: { location: null, day: 1, hour: 8 }, combat: null, idCounter: 4 };
  return new T.World({ campaign, actors, pages: {}, rng: rig(...faces), uid: 'u1', turnId: 't', now: () => 1000 });
};
{
  const w = mkWorld([12]);
  const r = T.dispatch(w, 'roll_check', { actor: 'Bram', skill: 'athletics', ability: null, dc: 15, advantage: 'none', reason: 'climb' });
  ok('check by name works: 12 + 5 = 17 beats 15', !r.isError && JSON.parse(r.content).success === true);
  ok('and is logged with the dice', w.events[0].type === 'check' && w.events[0].summary.includes('d20 12 +3 Strength +2 proficiency = 17'), w.events[0].summary);
}
{
  const w = mkWorld([]);
  const r = T.dispatch(w, 'attack', { attacker: 'Bram', target: 'Nobody', weapon: null, advantage: 'none', two_handed: false, ally_adjacent: false, reason: '' });
  ok('unknown target refused, readable', r.isError && /No single creature/.test(r.content));
  eq('a refusal logs nothing', w.events.length, 0);
}
{
  // Combat: goblin hp 3+3, initiative bram 15, pip 2, goblin 10.
  const w = mkWorld([3, 3, 13, 1, 8]);
  const s = T.dispatch(w, 'start_combat', { creatures: [{ monster: 'goblin', name: null, count: 1 }], reason: 'ambush' });
  ok('combat starts', !s.isError, s.content);
  const order = JSON.parse(s.content).order.map((o) => o.name);
  eq('initiative order', order, ['Bram', 'Goblin', 'Pip']);
  const wrong = T.dispatch(w, 'attack', { attacker: 'Pip', target: 'Goblin', weapon: 'rapier', advantage: 'none', two_handed: false, ally_adjacent: false, reason: '' });
  ok('acting out of turn is refused', wrong.isError && /Bram's turn/.test(wrong.content));
  w.rng = rig(15, 5);
  const hit = T.dispatch(w, 'attack', { attacker: 'Bram', target: 'Goblin', weapon: 'longsword', advantage: 'none', two_handed: false, ally_adjacent: false, reason: '' });
  ok('in-turn attack lands', JSON.parse(hit.content).target_dead);
  const twice = T.dispatch(w, 'attack', { attacker: 'Bram', target: 'Goblin', weapon: 'longsword', advantage: 'none', two_handed: false, ally_adjacent: false, reason: '' });
  ok('one attack per turn at level 1', twice.isError);
  const nt = JSON.parse(T.dispatch(w, 'next_turn', {}).content);
  eq('dead goblin is skipped', nt.turn_of, 'Pip');
  const nt2 = JSON.parse(T.dispatch(w, 'next_turn', {}).content);
  ok('wraps to a new round', nt2.turn_of === 'Bram' && nt2.round === 2);
  const end = JSON.parse(T.dispatch(w, 'end_combat', { outcome: 'goblin slain' }).content);
  eq('50 xp shared by two', end.xp_each, 25);
  ok('xp landed on the sheets', w.actors.p1.xp === 25 && w.actors.p2.xp === 25);
  ok('combat cleared', w.campaign.combat === null);
  ok('every change is in the log', ['combat', 'attack', 'turn', 'turn', 'combat'].every((t, i) => w.events[i].type === t));
}
{
  const w = mkWorld([]);
  const bad = T.dispatch(w, 'move_party', { place: 'Thornwick' });
  ok('cannot move to an unrecorded place', bad.isError && /record_fact/.test(bad.content));
  T.dispatch(w, 'record_fact', { title: 'Thornwick', kind: 'place', text: 'A mill town.', visibility: 'party', supersedes: null, aliases: [] });
  ok('move after recording', !T.dispatch(w, 'move_party', { place: 'Thornwick' }).isError && w.campaign.scene.location === 'thornwick');
  T.dispatch(w, 'record_fact', { title: 'Old Mill', kind: 'place', text: 'Bodies are buried under the wheel.', visibility: 'dm', supersedes: null, aliases: [] });
  const sealed = w.events.find((e) => e.data.sealed);
  ok('a DM fact is logged sealed, never in words', sealed && !JSON.stringify(sealed).includes('Bodies'));
  const rev = T.dispatch(w, 'reveal_fact', { title: 'Old Mill', fact_id: 'f1' });
  ok('reveal', !rev.isError);
  const last = w.events[w.events.length - 1];
  ok('the reveal matches the earlier commitment', last.data.revealed.sealed === sealed.data.sealed);
  eq('recorded facts remember the event that recorded them', w.pendingFacts.map((p) => p.index), [0, 2, 3]);
  T.dispatch(w, 'advance_time', { hours: 20, reason: 'travel' });
  eq('time rolls into the next day', [w.campaign.scene.day, w.campaign.scene.hour], [2, 4]);
  const g = T.dispatch(w, 'change_gold', { actor: 'Pip', amount: -500, reason: 'bribe' });
  ok('overspending refused', g.isError);
  const potionless = T.dispatch(w, 'use_healing_potion', { user: 'Pip', target: 'Pip' });
  ok('no potion, no healing', potionless.isError);
  const huge = T.dispatch(w, 'environmental_damage', { targets: ['Bram'], dice: '40d10', damage_type: 'fire', save_ability: null, save_dc: null, half_on_save: false, reason: 'lava' });
  ok('absurd trap damage refused', huge.isError);
  ok('a refused call leaves the sheets alone', w.actors.p1.hp === w.actors.p1.maxHp);
}
{
  // A refusal half way through a multi-target call leaves nothing behind.
  const w = mkWorld([4, 4]);
  const before = JSON.stringify(w.actors);
  const r = T.dispatch(w, 'environmental_damage', { targets: ['Bram', 'Ghost'], dice: '2d6', damage_type: 'fire', save_ability: null, save_dc: null, half_on_save: false, reason: 'fire' });
  ok('refused', r.isError);
  eq('and rolled back', JSON.stringify(w.actors), before);
}

// ── schemas ──
console.log('schemas:');
{
  const problems = [];
  const walk = (node, p) => {
    if (!node || typeof node !== 'object') return;
    if (node.anyOf) {
      const [a, b, ...more] = node.anyOf;
      if (node.type || more.length || b?.type !== 'null') problems.push(`${p}: anyOf must be one schema or null`);
      return walk(a, p);
    }
    const types = [].concat(node.type);
    if (Array.isArray(node.type)) problems.push(`${p}: a list of types`);
    // The API answers 400 when an enum value is not of the declared type.
    for (const v of node.enum || []) if (typeof v !== node.type) problems.push(`${p}: enum value ${v} is not a ${node.type}`);
    if (types.includes('object')) {
      if (node.additionalProperties !== false) problems.push(`${p}: additionalProperties`);
      const keys = Object.keys(node.properties || {});
      if (JSON.stringify([...(node.required || [])].sort()) !== JSON.stringify([...keys].sort())) problems.push(`${p}: required`);
      for (const k of keys) walk(node.properties[k], `${p}.${k}`);
    }
    if (types.includes('array')) walk(node.items, `${p}[]`);
    for (const banned of ['minimum', 'maximum', 'minLength', 'maxLength', 'minItems', 'maxItems', 'multipleOf']) if (banned in node) problems.push(`${p}: ${banned}`);
  };
  for (const t of T.TOOL_DEFS) walk(t.input_schema, t.name);
  eq('every tool schema is one the API accepts', problems, []);
  ok('no more strict tools than the API allows (20)', T.TOOL_DEFS.filter((t) => t.strict).length <= 20);
  const call = (input) => T.dispatch(mkWorld([12]), 'roll_check', { actor: 'Bram', skill: 'athletics', ability: null, dc: 15, advantage: 'none', reason: 'climb', ...input });
  ok('a value outside the list is refused in words', /^Refused: skill must be one of: .*athletics/.test(call({ skill: 'juggling' }).content));
  ok('a wrong type is refused', /dc must be a whole number/.test(call({ dc: '15' }).content));
  ok('a missing value is refused', /actor is missing/.test(call({ actor: undefined }).content));
  ok('a left-out nullable value means null', !call({ ability: undefined }).isError);
  const names = T.TOOL_DEFS.map((t) => t.name);
  ok('no tool sets a number directly', !names.some((n) => /set_hp|set_stat|roll_dice|set_xp/.test(n)));
  ok('system prompt is frozen (no template holes)', !/\$\{|undefined/.test(P.SYSTEM + P.SETUP));
}

// ── context ──
console.log('context:');
{
  const pages = {};
  const idFor = (p) => `f${p.facts.length + 1}`;
  W.addFact(pages, { title: 'Thornwick', kind: 'place', text: 'Home of [[Marta Quill]].' }, { idFor });
  W.addFact(pages, { title: 'Marta Quill', kind: 'npc', text: 'A smuggler.', visibility: 'dm' }, { idFor });
  const text = buildContext({
    campaign: { name: 'T', premise: 'P', scene: { location: 'thornwick', day: 3, hour: 21 }, combat: null },
    actors: { p1: fighter() }, pages, recent: [{ summary: 'Bram rolled' }], narrations: ['It rains.'],
    actorId: 'p1', playerName: 'Josh', text: 'I look around',
  });
  ok('has the scene', /Day 3, 21:00\. Location: Thornwick/.test(text));
  ok('has the party with ids', /p1: Bram, level 1 human fighter, HP 12\/12, AC 18/.test(text));
  ok('marks dm facts for the model', /DM ONLY/.test(text));
  ok('has the player line', /Bram \(p1\), played by Josh/.test(text));
}

// ── client copy of the option names ──
console.log('client options:');
{
  const src = readFileSync(path.join(here, '../../apps/lorekeeper/js/options.js'), 'utf8');
  const grab = (name) => JSON.parse(src.match(new RegExp(`export const ${name} = (\\[[^\\]]*\\]);`))[1].replace(/'/g, '"'));
  eq('races match', grab('RACE_KEYS'), Object.keys(SRD.RACES));
  eq('classes match', grab('CLASS_KEYS'), Object.keys(SRD.CLASSES));
  eq('standard array matches', grab('STANDARD_ARRAY'), SRD.STANDARD_ARRAY);
  for (const c of Object.keys(SRD.CLASSES)) eq(`${c} skills match`, grab(`SKILLS_${c.toUpperCase()}`), SRD.CLASSES[c].skills);
}


// ── the page's renderer ──
console.log('render:');
{
  const V = await import('../../apps/lorekeeper/js/render.js');
  ok('escapes html', V.esc('<script>&') === '&lt;script&gt;&amp;');
  const l = V.linkify('Meet [[Marta Quill|Marta]] at <b>dawn</b>');
  ok('linkify makes a wiki link with the shown text', l.includes('data-page="marta-quill">Marta</a>') && l.includes('&lt;b&gt;'));
  eq('client slugify matches the engine', V.slugify('Marta Quill\u2019s Inn!'), W.slugify('Marta Quill\u2019s Inn!'));
  const say = V.eventHtml({ seq: 1, type: 'say', actor: 'p1', summary: 'Bram: I <shout>' }, { myActorId: 'p1' });
  ok('player lines are escaped and marked mine', say.includes('mine') && say.includes('I &lt;shout&gt;'));
  const sealed = V.eventHtml({ seq: 2, type: 'fact', summary: 'x', data: { page: null, sealed: 'abc' } });
  ok('a sealed secret shows only that one exists', sealed.includes('records a secret') && !sealed.includes('data-page'));
  const atk = V.eventHtml({ seq: 3, type: 'attack', summary: 'Bram attacks', data: { natural: 20, hit: true } });
  ok('a natural 20 gets its badge', atk.includes('nat20') && atk.includes(' good'));
  const page = V.pageHtml({ title: 'Inn', kind: 'place', facts: [{ id: 'f1', text: 'Sound.' }, { id: 'f2', text: 'Burned.', supersedes: 'f1' }] });
  ok('superseded facts are struck through', /class="past">Sound/.test(page));
}

// ── joining late ──
console.log('joining late:');
{
  const E = require('../lorekeeper/entrance');
  const page = await import('../../apps/lorekeeper/js/entrance.js');
  const late = (o = {}) => ({ ...cleric(), ...o });
  const open = { type: 'narration', at: 100, data: { model: 'm' } };
  const said = { type: 'say', at: 200, actor: 'p4' };
  const cases = [
    ['flagged as waiting', late({ arriving: true }), { joinedAt: 1 }, [], true],
    ['flagged as entered', late({ arriving: false }), { joinedAt: 500 }, [open], false],
    ['old sheet, joined after the opening', late(), { joinedAt: 150 }, [open], true],
    ['old sheet, joined before it', late(), { joinedAt: 50 }, [open], false],
    ['old sheet, already acted', late(), { joinedAt: 150 }, [open, said], false],
    ['old sheet, not begun', late(), { joinedAt: 150 }, [], false],
    ['no character', null, {}, [open], false],
    ['a creature', goblin(), {}, [open], false],
  ];
  for (const [name, a, m, ev, want] of cases) {
    eq(name, E.isWaiting(a, m, ev), want);
    eq(`${name}, on the page`, page.isWaiting(a, m, ev), want);
  }

  const world = (combat = null, ...faces) => {
    const p1 = { ...fighter(), arriving: false }, p2 = { ...rogue(), arriving: false };
    R.awardXp(p1, 1000); R.awardXp(p2, 400);
    return new T.World({ campaign: { scene: { location: null, day: 1, hour: 8 }, combat, idCounter: 4 }, actors: { p1, p2, p4: late({ arriving: true }), m1: goblin() }, pages: {}, rng: rig(...faces), uid: 'u4', turnId: 't' });
  };
  const w = world();
  eq('waiting, they are not in the party', w.pcs().map((p) => p.id), ['p1', 'p2']);
  T.dispatch(w, 'award_xp', { amount_each: 10, reason: 'x' });
  eq('and earn nothing', w.actors.p4.xp, 0);
  const ctx = () => buildContext({ campaign: { ...w.campaign, name: 'T', premise: 'P' }, actors: w.actors, pages: {}, recent: [], narrations: [], actorId: 'p1', playerName: 'J', text: 'I wait' });
  ok('the DM is told to leave them out', /Not in the story yet, so leave them out: Oswin/.test(ctx()) && !/p4: Oswin/.test(ctx()));
  E.enter(w, w.actors.p4);
  eq('entering brings them to the lowest experience', [w.actors.p4.xp, w.actors.p4.level], [410, w.actors.p2.level]);
  eq('at full health for that level', w.actors.p4.hp, w.actors.p4.maxHp);
  ok('is logged', w.events.some((e) => e.type === 'join' && /Oswin joins the party at level 2/.test(e.summary)));
  ok('and puts them in the party', /p4: Oswin/.test(ctx()) && !/Not in the story yet/.test(ctx()));

  const fight = () => ({ id: 'c1', round: 2, turn: 1, order: [{ id: 'p1', total: 18 }, { id: 'm1', total: 12 }, { id: 'p2', total: 5 }], spawned: ['m1'], used: { attacks: 0, action: false } });
  for (const [face, at] of [[20, 0], [15, 1], [10, 2], [2, 3]]) {
    const f = world(fight(), face);
    E.enter(f, f.actors.p4);
    eq(`rolling ${face} puts them at place ${at}`, f.campaign.combat.order.findIndex((o) => o.id === 'p4'), at);
    eq('  and the turn stays with its owner', f.campaign.combat.order[f.campaign.combat.turn].id, 'm1');
  }
  const brief = (o) => E.brief({ actor: late({ description: 'A quiet dwarf.' }), playerName: 'Sam', text: '', fighting: false, ...o });
  ok('an empty arrival is left to the DM', /leaves the manner of it to you/.test(brief()) && /A quiet dwarf/.test(brief()));
  ok('a told arrival is passed on', /I fall from the roof/.test(brief({ text: 'I fall from the roof' })));
  ok('a fight changes what is asked', /do not call next_turn/.test(brief({ fighting: true })) && !/do not call next_turn/.test(brief()));
}

// ── canon ──
console.log('canon:');
{
  const C = require('../lorekeeper/canon');
  const page = await import('../../apps/lorekeeper/js/canon.js');
  const f = (id, text, o = {}) => ({ id, text, visibility: 'party', links: [], ...o });
  const docs = [
    { cid: 'bbbbbbbbbb', slug: 'mill', title: 'The Mill', kind: 'place', aliases: ['Old Mill'], at: 2, facts: [f('f1', 'Rebuilt in stone.')] },
    { cid: 'aaaaaaaaaa', slug: 'mill', title: 'Mill', kind: 'place', aliases: [], at: 1, facts: [f('f1', 'It stands.'), f('f3', 'It burned.', { supersedes: 'f1' })] },
    { cid: 'aaaaaaaaaa', slug: 'crow', title: 'Crow', kind: 'npc', aliases: [], at: 3, facts: [f('f1', 'Sings.')] },
  ];
  const texts = (p) => (p ? p.facts.map((x) => x.text) : null);
  eq('older tales first, replaced facts gone', texts(C.fold(docs).mill), ['It burned.', 'Rebuilt in stone.']);
  eq('a campaign does not hear itself', texts(C.fold(docs, [], { except: 'aaaaaaaaaa' }).mill), ['Rebuilt in stone.']);
  eq('striking a fact does not bring back what it replaced', texts(C.fold(docs, ['aaaaaaaaaa/mill/f3']).mill), ['Rebuilt in stone.']);
  eq('striking a campaign takes all of it', Object.keys(C.fold(docs, ['aaaaaaaaaa'])), ['mill']);
  for (const struck of [[], ['aaaaaaaaaa/mill/f3'], ['aaaaaaaaaa'], ['aaaaaaaaaa/crow/f1']]) eq(`the page agrees (${struck.join() || 'nothing struck'})`, page.fold(docs, struck), C.fold(docs, struck));
  eq('struck facts can be listed', page.struckFacts(docs, ['aaaaaaaaaa/crow/f1', 'aaaaaaaaaa', 'aaaaaaaaaa/x/f1']), [{ key: 'aaaaaaaaaa/crow/f1', title: 'Crow', text: 'Sings.' }]);
  eq('secrets are not contributed', C.contribution('aaaaaaaaaa', { slug: 'x', title: 'X', kind: 'npc', aliases: [], facts: [f('f1', 'secret', { visibility: 'dm' })] }), null);
  ok('a long canon is cut, not dumped', C.describe({ name: 'U', laws: '', campaigns: {}, pages: Object.fromEntries(Array.from({ length: 60 }, (_, i) => [`p${i}`, { slug: `p${i}`, title: `Page ${i}`, kind: 'lore', aliases: [], facts: [f('f1', 'z'.repeat(590))] }])) }, Array.from({ length: 60 }, (_, i) => `p${i}`), '').length < 8000);
}

console.log(`\n${passes} passed, ${failures} failed`);
process.exit(failures ? 1 : 0);
