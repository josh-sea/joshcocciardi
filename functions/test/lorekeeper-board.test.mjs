// Lorekeeper's battle map: the engine's half (functions/lorekeeper/board.js)
// and what the page offers (apps/lorekeeper/js/board.js). Rigged dice, no
// install, no network.
//
//   node functions/test/lorekeeper-board.test.mjs

import { createRequire } from 'module';
import { stale } from '../../scripts/sync-battlemap.mjs';
import * as M from '../../apps/battle-map/js/map.js';
import * as Page from '../../apps/lorekeeper/js/board.js';

const require = createRequire(import.meta.url);
const T = require('../lorekeeper/tools');
const B = require('../lorekeeper/board');
const R = require('../lorekeeper/rules');
const K = require('../lorekeeper/battlemap/tokens');
const { TERRAIN_BY_KEY } = require('../lorekeeper/battlemap/terrain');
const { riggedRng, seededRng } = require('../lorekeeper/dice');
const { buildContext } = require('../lorekeeper/context');

let failures = 0, passes = 0;
const ok = (name, cond, extra = '') => {
  if (cond) { passes++; console.log(`  ok   ${name}`); }
  else { failures++; console.log(`  FAIL ${name}${extra ? ` (${extra})` : ''}`); }
};
const eq = (name, a, b) => ok(name, JSON.stringify(a) === JSON.stringify(b), `${JSON.stringify(a)} vs ${JSON.stringify(b)}`);
const throws = (name, fn, re) => { try { fn(); ok(name, false, 'did not throw'); } catch (e) { ok(name, re.test(e.message), e.message); } };

const scores = { str: 15, dex: 14, con: 13, int: 12, wis: 10, cha: 8 };
const id = (k) => TERRAIN_BY_KEY[k].id ?? TERRAIN_BY_KEY[k];
const drawn = (paint = () => {}, w = 24, h = 18) => { const m = M.createMap(w, h, 0, 'Mill Ford'); paint(m); return M.serialize(m); };

const mk = ({ faces, paint, w, h, at = {} } = {}) => {
  const actors = {
    p1: R.createCharacter({ id: 'p1', ownerUid: 'u1', name: 'Bram', race: 'human', cls: 'fighter', scores, skills: ['athletics', 'perception'] }),
    p2: R.createCharacter({ id: 'p2', ownerUid: 'u2', name: 'Pip', race: 'halfling', cls: 'rogue', scores: { ...scores, str: 8, dex: 15, cha: 14 }, skills: ['stealth', 'acrobatics', 'perception', 'deception'] }),
    p3: R.createCharacter({ id: 'p3', ownerUid: 'u3', name: 'Ilse', race: 'human', cls: 'wizard', scores: { ...scores, str: 8, int: 15, cha: 12 }, skills: ['arcana', 'history'] }),
  };
  const maps = { map1: { id: 'map1', name: 'Mill Ford', map: B.cleanMap(drawn(paint, w, h)), place: null, addedAt: 1 } };
  const world = new T.World({
    campaign: { id: 'c', ownerUid: 'u1', name: 'T', scene: { location: null, day: 1, hour: 8 }, combat: null, board: null, idCounter: 4 },
    actors, pages: {}, maps, rng: faces ? riggedRng(faces) : seededRng(3), uid: 'u1', turnId: 't', now: () => 1000,
  });
  B.showMap(world, 'map1');
  for (const [who, sq] of Object.entries(at)) Object.assign(world.campaign.board.tokens[who], K.parseSquare(B.model(world), sq));
  return world;
};
const say = (w, name, input) => { const r = T.dispatch(w, name, input); return { ...r, data: r.isError ? null : JSON.parse(r.content) }; };
const fight = (w, square = null, monster = 'goblin') => say(w, 'start_combat', { creatures: [{ monster, name: null, count: 1, square }], reason: 'ambush' });
const turnTo = (w, who) => { const c = w.campaign.combat; c.turn = c.order.findIndex((o) => o.id === who); c.used = { attacks: 0, action: false }; };
const swing = (attacker, target, weapon = null) => ({ attacker, target, weapon, advantage: 'none', two_handed: false, ally_adjacent: false, reason: '' });
const go = (actor, o) => ({ actor, square: null, toward: null, within_feet: null, dash: false, ...o });

console.log('shared code:');
eq('the engine copy of Battle Map is up to date', stale(), []);

console.log('squares and sight:');
{
  const m = M.createMap(30, 10);
  eq('square names', [K.squareName(0, 0), K.squareName(26, 9)], ['A1', 'AA10']);
  eq('and back', [K.parseSquare(m, 'aa10'), K.parseSquare(m, 'AF1'), K.parseSquare(m, 'A0')], [{ x: 26, y: 9 }, null, null]);
  const t = (x, y, size = 1) => ({ x, y, size });
  eq('feet between footprints', [K.feetBetween(t(0, 0), t(1, 1)), K.feetBetween(t(0, 0), t(4, 0)), K.feetBetween(t(0, 0, 2), t(2, 0))], [5, 20, 5]);
  M.addStructure(m, M.makeStructure('wall', { x1: 5, y1: 0, x2: 5, y2: 10 }));
  ok('a full wall blocks', !K.sightline(m, t(2, 5), t(8, 5)).clear);
  ok('same side is clear', K.sightline(m, t(2, 5), t(3, 9)).clear);
  const b = M.createMap(20, 10);
  M.addStructure(b, M.makeStructure('building', { x: 5, y: 3, w: 4, h: 4 }));
  ok('a building blocks', !K.sightline(b, t(3, 4), t(11, 4)).clear);
  ok('inside sees inside', K.sightline(b, t(5, 3), t(8, 6)).clear);
  ok('outside does not see in from afar', !K.sightline(b, t(1, 4), t(6, 4)).clear);
  ok('but across the threshold it does', K.sightline(b, t(4, 4), t(5, 4)).clear);
  const f = M.createMap(20, 10);
  M.setCell(f, 6, 4, id('forest'));
  ok('trees between give cover', K.sightline(f, t(3, 4), t(9, 4)).cover && K.sightline(f, t(3, 4), t(9, 4)).clear);
  ok('open ground does not', !K.sightline(f, t(3, 7), t(9, 7)).cover);
}

console.log('laying out:');
{
  const w = mk();
  const spots = Object.values(w.campaign.board.tokens);
  eq('the whole party has a token', Object.keys(w.campaign.board.tokens), ['p1', 'p2', 'p3']);
  eq('on separate squares', new Set(spots.map((t) => `${t.x},${t.y}`)).size, 3);
  const lake = mk({ paint: (m) => { M.fillRect(m, 0, 12, 23, 17, id('deep')); } });
  ok('nobody starts in deep water', Object.values(lake.campaign.board.tokens).every((t) => t.y < 12));
  const river = mk({ paint: (m) => { M.fillRect(m, 10, 0, 12, 17, id('shallow')); } });
  ok('or in a river with a bank beside it', Object.values(river.campaign.board.tokens).every((t) => t.x < 10 || t.x > 12));
  throws('junk is not a map', () => B.cleanMap({ hello: 1 }), /not a Battle Map/);
  ok('placeholder tokens are dropped', !('tokens' in B.cleanMap({ ...drawn(), tokens: [{ side: 'foe', name: 'X', x: 1, y: 1 }] })));
  const s = fight(w);
  const m1 = Object.keys(w.actors).find((k) => k.startsWith('m'));
  ok('creatures arrive on the map', !s.isError && !!w.campaign.board.tokens[m1], s.content);
  const near = Math.min(...['p1', 'p2', 'p3'].map((p) => K.feetBetween(w.campaign.board.tokens[p], w.campaign.board.tokens[m1])));
  ok('about 30 ft away', near >= 25 && near <= 35, String(near));
  say(w, 'end_combat', { outcome: 'fled' });
  ok('and leave with the fight', !w.campaign.board.tokens[m1]);
  const big = mk();
  fight(big, 'C3', 'ogre');
  const ogre = Object.keys(big.actors).find((k) => k.startsWith('m'));
  eq('an ogre takes four squares, where asked', big.campaign.board.tokens[ogre], { x: 2, y: 2, size: 2 });
  const bad = mk();
  const r = fight(bad, 'ZZ99');
  ok('a bad square refuses the whole fight', r.isError && bad.campaign.combat === null && Object.keys(bad.actors).length === 3);
}

console.log('walking:');
{
  const w = mk({ at: { p1: 'B2', p2: 'B10', p3: 'A17' } });
  const r = say(w, 'move_token', go('Bram', { square: 'L2' }));
  ok('out of a fight distance is free', r.data?.moved_feet === 50 && r.data.square === 'L2', r.content);
  ok('the step is logged', w.events.at(-1).type === 'step' && /B2 to L2, 50 ft/.test(w.events.at(-1).summary));
  ok('square and toward together are refused', say(w, 'move_token', go('Bram', { square: 'A1', toward: 'Pip' })).isError);
  ok('a taken square is refused', say(w, 'move_token', go('Bram', { square: 'B10' })).isError);

  const f = mk({ at: { p1: 'B2', p2: 'B10', p3: 'A17' } });
  fight(f, 'K2');
  turnTo(f, 'p1');
  const far = say(f, 'attack', swing('Bram', 'Goblin', 'longsword'));
  ok('a sword does not reach 45 ft', far.isError && /45 ft away/.test(far.content), far.content);
  ok('and the refusal keeps the attack', !f.campaign.combat.used.attacks);
  ok('others may not move', say(f, 'move_token', go('Pip', { square: 'B9' })).isError);
  const past = say(f, 'move_token', go('Bram', { square: 'J2' }));
  ok('past speed is refused with the numbers', past.isError && /40 ft.*30 ft left/.test(past.content), past.content);
  const near = say(f, 'move_token', go('Bram', { toward: 'Goblin' }));
  eq('toward goes as far as speed allows', [near.data.moved_feet, near.data.movement_left], [30, 0]);
  ok('then there is none left', say(f, 'move_token', go('Bram', { toward: 'Goblin' })).isError);
  const dash = say(f, 'move_token', go('Bram', { toward: 'Goblin', dash: true }));
  eq('a dash gets there', [dash.data?.moved_feet, dash.data?.distances.find((d) => d.name === 'Goblin').feet], [10, 5]);
  ok('and costs the action', say(f, 'attack', swing('Bram', 'Goblin', 'longsword')).isError);
  turnTo(f, 'p1');
  f.actors.p1.conditions = ['grappled'];
  ok('the grappled go nowhere', say(f, 'move_token', go('Bram', { square: 'H2' })).isError);

  const mud = mk({ at: { p1: 'B2', p2: 'B17', p3: 'A17' }, paint: (m) => M.fillRect(m, 2, 0, 23, 17, id('swamp')) });
  fight(mud, 'T2');
  turnTo(mud, 'p1');
  eq('swamp halves it', say(mud, 'move_token', go('Bram', { toward: 'Goblin' })).data.square, 'E2');

  const wall = mk({ at: { p1: 'B2', p2: 'B17', p3: 'A17' }, paint: (m) => M.addStructure(m, M.makeStructure('wall', { x1: 5, y1: 0, x2: 5, y2: 18 })) });
  ok('no way through a wall', /no way through/.test(say(wall, 'move_token', go('Bram', { square: 'H2' })).content));
  const put = say(wall, 'place_token', { actor: 'Bram', square: 'H2', reason: 'the gate swings open' });
  ok('unless the DM puts them there', put.data?.square === 'H2', put.content);
  const inn = mk({ at: { p1: 'B2', p2: 'B17', p3: 'A17' }, paint: (m) => M.addStructure(m, M.makeStructure('building', { x: 10, y: 4, w: 4, h: 3, label: 'The Inn' })) });
  const toInn = say(inn, 'move_token', go('Bram', { toward: 'the inn' }));
  ok('can walk to a named place', toInn.data && K.feetBetween(inn.campaign.board.tokens.p1, { x: 12, y: 5, size: 1 }) <= 5, toInn.content);
}

console.log('attacks on the map:');
{
  const w = mk({ faces: [3, 3, 10, 10, 10, 10, 15, 15, 4, 4, 4, 4], at: { p1: 'J2', p2: 'B2', p3: 'A17' } });
  fight(w, 'K2');
  turnTo(w, 'p2');
  w.rng = riggedRng([15, 4, 5]);
  const shot = say(w, 'attack', swing('Pip', 'Goblin', w.actors.p2.weapons.find((k) => k === 'shortbow') || 'dagger'));
  ok('a bow reaches', shot.data, shot.content);
  const e = w.events.at(-1);
  ok('Bram beside it earns sneak attack without being told', !!e.data.sneakAttack, e.summary);

  const n = mk({ at: { p1: 'J2', p2: 'L2', p3: 'A17' } });
  fight(n, 'K2');
  const gob = Object.keys(n.actors).find((k) => k.startsWith('m'));
  turnTo(n, gob);
  n.rng = riggedRng([15, 3, 2, 2]);
  const crowd = say(n, 'attack', swing(gob, 'Bram', 'shortbow'));
  ok('shooting with an enemy adjacent is at disadvantage', n.events.at(-1).data.adv === 'disadvantage' && n.events.at(-1).data.natural === 3, crowd.content);

  const c = mk({ at: { p1: 'B2', p2: 'A17', p3: 'B4' }, paint: (m) => M.fillRect(m, 5, 0, 7, 17, id('forest')) });
  fight(c, 'K4');
  const g2 = Object.keys(c.actors).find((k) => k.startsWith('m'));
  turnTo(c, 'p3');
  c.rng = riggedRng([10, 3]);
  say(c, 'cast_spell', { caster: 'Ilse', spell: 'fire_bolt', targets: [g2], slot_level: null, advantage: 'none', reason: '' });
  const bolt = c.events.find((x) => x.type === 'spell');
  eq('trees add 2 to armour against a spell attack', bolt?.data.results[0].ac, 17);
  turnTo(c, 'p3');
  const burn = say(c, 'cast_spell', { caster: 'Ilse', spell: 'burning_hands', targets: [g2], slot_level: null, advantage: 'none', reason: '' });
  ok('burning hands does not reach 45 ft', burn.isError && /15 ft/.test(burn.content), burn.content);
  eq('and the slot is kept', c.actors.p3.slots.used[0], 0);

  const none = mk({ faces: [3, 3, 13, 1, 8, 8] });
  B.hideMap(none);
  fight(none);
  turnTo(none, 'p1');
  none.rng = riggedRng([15, 5]);
  ok('without a map everything works as before', say(none, 'attack', swing('Bram', 'Goblin', 'longsword')).data);
}

console.log('players dragging:');
{
  const w = mk({ at: { p1: 'B2', p2: 'B10', p3: 'A17' } });
  B.drag(w, w.actors.p1, 5, 5);
  B.drag(w, w.actors.p1, 8, 5);
  eq('drags log nothing', w.events.length, 0);
  eq('the trail keeps where they began', w.campaign.board.trail.p1, { x: 1, y: 1 });
  B.flushTrail(w);
  eq('the DM hears of it once', w.events.map((e) => e.summary), ['Bram walks from B2 to I6']);
  B.flushTrail(w);
  eq('and only once', w.events.length, 1);
  B.drag(w, w.actors.p1, 9, 5); B.drag(w, w.actors.p1, 8, 5);
  eq('there and back is nothing', w.campaign.board.trail, {});
  throws('fractions are refused', () => B.drag(w, w.actors.p1, 1.5, 2), /not a square/);
  throws('so is off the map', () => B.drag(w, w.actors.p1, 99, 2), /off the map/);
  fight(w, 'T2');
  turnTo(w, 'p1');
  throws('in a fight not out of turn', () => B.drag(w, w.actors.p2, 2, 9), /turn/);
  B.drag(w, w.actors.p1, 10, 5);
  eq('and it spends movement', w.campaign.combat.used.moved, 10);
}

console.log('places:');
{
  const w = mk();
  for (const t of ['Ford', 'Tower']) say(w, 'record_fact', { title: t, kind: 'place', text: 'Here.', visibility: 'party', supersedes: null, aliases: [] });
  const r = say(w, 'move_party', { place: 'Ford' });
  ok('the first place reached claims the map', w.maps.map1.place === 'ford' && w.dirtyMaps.has('map1') && /Map on the table/.test(r.data.map));
  say(w, 'move_party', { place: 'Tower' });
  eq('leaving puts it away', w.campaign.board, null);
  say(w, 'move_party', { place: 'Ford' });
  eq('returning brings it back', w.campaign.board?.mapId, 'map1');
}

console.log('what the DM reads:');
{
  const w = mk({ at: { p1: 'B2', p2: 'B10', p3: 'A17' }, paint: (m) => { M.fillRect(m, 6, 0, 7, 17, id('shallow')); M.addStructure(m, M.makeStructure('building', { x: 10, y: 4, w: 4, h: 3, label: 'The Inn' })); } });
  const text = buildContext({ campaign: { ...w.campaign, name: 'T', premise: 'P' }, actors: w.actors, pages: {}, recent: [], narrations: [], actorId: 'p1', playerName: 'J', text: 'look', world: w });
  ok('the map is in the context', /# Map on the table: Mill Ford/.test(text));
  ok('with places and positions', /The Inn \(\w+ building\) K5 to N7/.test(text) && /Bram \(p1\) at B2, on grass/.test(text), text);
  ok('and distances', /From Bram: Pip 40 ft/.test(text));
  ok('and a drawing', /  2 \.  p1 /.test(text));
  const huge = mk({ w: 100, h: 100, at: { p1: 'A1', p2: 'CV100', p3: 'AX50' } });
  ok('even a huge map stays short', B.describe(huge, 'p1').length < 6000, String(B.describe(huge, 'p1').length));
  if (process.argv.includes('--show')) console.log(B.describe(w, 'p1'));
}

console.log('the page agrees with the engine:');
{
  const w = mk({ at: { p1: 'B2', p2: 'B10', p3: 'A17' } });
  const same = (label) => eq(label, Object.values(w.actors).filter((a) => a.kind === 'pc').map((a) => String(Page.movementLeft(w.campaign, a))), Object.values(w.actors).filter((a) => a.kind === 'pc').map((a) => String(B.movementLeft(w, a))));
  same('exploring');
  eq('a player moves their own', Page.cannotMove(w.campaign, w.actors, 'u2', 'p2'), null);
  ok('not another’s', !!Page.cannotMove(w.campaign, w.actors, 'u2', 'p1'));
  eq('the owner sets out anyone', Page.cannotMove(w.campaign, w.actors, 'u1', 'p2'), null);
  fight(w, 'T2');
  turnTo(w, 'p1');
  w.campaign.combat.used = { moved: 10, dash: true };
  same('part way through a dash');
  w.actors.p1.conditions = ['prone']; w.actors.p2.conditions = ['grappled'];
  same('prone and grappled');
  w.actors.p1.conditions = [];
  ok('in a fight the owner does not move others', !!Page.cannotMove(w.campaign, w.actors, 'u1', 'p2'));
  eq('the one whose turn it is moves', Page.cannotMove(w.campaign, w.actors, 'u1', 'p1'), null);
  const m1 = Object.keys(w.actors).find((k) => k.startsWith('m'));
  const pcs = Object.fromEntries(Object.entries(w.actors).filter(([k]) => k[0] === 'p'));
  const pub = (status) => ({ ...w.campaign, public: { creatures: [{ id: m1, name: 'Goblin', status }] } });
  eq('creatures are drawn', Page.tokensOf(pub('unhurt'), pcs).length, 4);
  eq('dead ones are not', Page.tokensOf(pub('dead'), pcs).length, 3);
}

console.log(`\n${passes} passed, ${failures} failed`);
process.exit(failures ? 1 : 0);
