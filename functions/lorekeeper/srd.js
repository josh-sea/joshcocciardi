// ---------------------------------------------------------------------------
// Lorekeeper: the rules data the engine plays by.
//
// A small subset of the System Reference Document 5.1 (Wizards of the Coast,
// CC-BY-4.0): six abilities, eighteen skills, four classes, four races, the
// common weapons and armour, a handful of spells, and a short bestiary. The
// engine reads only this file for numbers. The model never supplies a stat:
// it names a weapon, a spell or a creature from these tables and the engine
// looks up what that means.
//
// The browser keeps its own copy of the names for the character builder
// (apps/lorekeeper/js/options.js); functions/test/lorekeeper-pure.test.mjs
// fails if the two drift apart.
// ---------------------------------------------------------------------------

const ABILITIES = ['str', 'dex', 'con', 'int', 'wis', 'cha'];

const ABILITY_NAMES = {
  str: 'Strength', dex: 'Dexterity', con: 'Constitution',
  int: 'Intelligence', wis: 'Wisdom', cha: 'Charisma',
};

const SKILLS = {
  acrobatics: 'dex', animal_handling: 'wis', arcana: 'int', athletics: 'str',
  deception: 'cha', history: 'int', insight: 'wis', intimidation: 'cha',
  investigation: 'int', medicine: 'wis', nature: 'int', perception: 'wis',
  performance: 'cha', persuasion: 'cha', religion: 'int', sleight_of_hand: 'dex',
  stealth: 'dex', survival: 'wis',
};

const STANDARD_ARRAY = [15, 14, 13, 12, 10, 8];

// Proficiency bonus by level, index 0 unused.
const PROFICIENCY = [0, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 6, 6, 6, 6];

// Total XP needed to reach each level, index 0 unused.
const XP_FOR_LEVEL = [
  0, 0, 300, 900, 2700, 6500, 14000, 23000, 34000, 48000, 64000,
  85000, 100000, 120000, 140000, 165000, 195000, 225000, 265000, 305000, 355000,
];

const MAX_LEVEL = 20;

const RACES = {
  human: { name: 'Human', speed: 30, asi: { str: 1, dex: 1, con: 1, int: 1, wis: 1, cha: 1 }, traits: [] },
  dwarf: { name: 'Hill Dwarf', speed: 25, asi: { con: 2, wis: 1 }, traits: ['darkvision', 'poison_resilience', 'dwarven_toughness'], resist: ['poison'] },
  elf: { name: 'High Elf', speed: 30, asi: { dex: 2, int: 1 }, traits: ['darkvision', 'keen_senses', 'fey_ancestry'], skills: ['perception'] },
  halfling: { name: 'Lightfoot Halfling', speed: 25, asi: { dex: 2, cha: 1 }, traits: ['lucky', 'brave', 'nimble'] },
};

const WEAPONS = {
  unarmed: { name: 'Unarmed strike', damage: '1', type: 'bludgeoning', props: [], simple: true },
  club: { name: 'Club', damage: '1d4', type: 'bludgeoning', props: ['light'], simple: true },
  dagger: { name: 'Dagger', damage: '1d4', type: 'piercing', props: ['finesse', 'light', 'thrown'], simple: true },
  handaxe: { name: 'Handaxe', damage: '1d6', type: 'slashing', props: ['light', 'thrown'], simple: true },
  mace: { name: 'Mace', damage: '1d6', type: 'bludgeoning', props: [], simple: true },
  quarterstaff: { name: 'Quarterstaff', damage: '1d6', type: 'bludgeoning', props: ['versatile'], versatile: '1d8', simple: true },
  spear: { name: 'Spear', damage: '1d6', type: 'piercing', props: ['thrown', 'versatile'], versatile: '1d8', simple: true },
  light_crossbow: { name: 'Light crossbow', damage: '1d8', type: 'piercing', props: ['ranged', 'loading', 'two_handed'], simple: true },
  shortbow: { name: 'Shortbow', damage: '1d6', type: 'piercing', props: ['ranged', 'two_handed'], simple: true },
  battleaxe: { name: 'Battleaxe', damage: '1d8', type: 'slashing', props: ['versatile'], versatile: '1d10', simple: false },
  greataxe: { name: 'Greataxe', damage: '1d12', type: 'slashing', props: ['heavy', 'two_handed'], simple: false },
  longsword: { name: 'Longsword', damage: '1d8', type: 'slashing', props: ['versatile'], versatile: '1d10', simple: false },
  rapier: { name: 'Rapier', damage: '1d8', type: 'piercing', props: ['finesse'], simple: false },
  shortsword: { name: 'Shortsword', damage: '1d6', type: 'piercing', props: ['finesse', 'light'], simple: false },
  warhammer: { name: 'Warhammer', damage: '1d8', type: 'bludgeoning', props: ['versatile'], versatile: '1d10', simple: false },
  longbow: { name: 'Longbow', damage: '1d8', type: 'piercing', props: ['ranged', 'heavy', 'two_handed'], simple: false },
};

// Normal and long range in feet, used when there is a battle map. Past the
// normal range an attack has disadvantage; past the long one it cannot be made.
const RANGES = {
  dagger: [20, 60], handaxe: [20, 60], spear: [20, 60], javelin: [30, 120], sling: [30, 120],
  light_crossbow: [80, 320], shortbow: [80, 320], longbow: [150, 600],
};

// base AC, whether Dexterity adds, and the cap on it.
const ARMOR = {
  none: { name: 'No armour', base: 10, dex: true, maxDex: null },
  leather: { name: 'Leather armour', base: 11, dex: true, maxDex: null },
  studded_leather: { name: 'Studded leather', base: 12, dex: true, maxDex: null },
  chain_shirt: { name: 'Chain shirt', base: 13, dex: true, maxDex: 2 },
  scale_mail: { name: 'Scale mail', base: 14, dex: true, maxDex: 2 },
  chain_mail: { name: 'Chain mail', base: 16, dex: false, maxDex: 0 },
};

// Spells as data the engine can resolve. kind:
//   attack  spell attack roll against AC
//   save    target saves against the caster's DC, half damage on success if `half`
//   heal    restores hit points
//   auto    always hits (magic missile)
// `scale` is extra dice per slot above the spell's level; cantrips scale with
// character level at 5, 11 and 17.
const SPELLS = {
  fire_bolt: { name: 'Fire Bolt', level: 0, range: 120, kind: 'attack', dice: '1d10', type: 'fire', classes: ['wizard'] },
  ray_of_frost: { name: 'Ray of Frost', level: 0, range: 60, kind: 'attack', dice: '1d8', type: 'cold', classes: ['wizard'] },
  sacred_flame: { name: 'Sacred Flame', level: 0, range: 60, kind: 'save', save: 'dex', dice: '1d8', type: 'radiant', half: false, classes: ['cleric'] },
  magic_missile: { name: 'Magic Missile', level: 1, range: 120, kind: 'auto', dice: '1d4+1', darts: 3, type: 'force', scale: 'dart', classes: ['wizard'] },
  burning_hands: { name: 'Burning Hands', level: 1, range: 15, kind: 'save', save: 'dex', dice: '3d6', type: 'fire', half: true, scale: '1d6', classes: ['wizard'] },
  guiding_bolt: { name: 'Guiding Bolt', level: 1, range: 120, kind: 'attack', dice: '4d6', type: 'radiant', scale: '1d6', classes: ['cleric'] },
  cure_wounds: { name: 'Cure Wounds', level: 1, range: 5, kind: 'heal', dice: '1d8', addMod: true, scale: '1d8', classes: ['cleric'] },
  healing_word: { name: 'Healing Word', level: 1, range: 60, kind: 'heal', dice: '1d4', addMod: true, scale: '1d4', classes: ['cleric'] },
  shatter: { name: 'Shatter', level: 2, range: 60, spread: 20, kind: 'save', save: 'con', dice: '3d8', type: 'thunder', half: true, scale: '1d8', classes: ['wizard'] },
  inflict_wounds: { name: 'Inflict Wounds', level: 1, range: 5, kind: 'attack', melee: true, dice: '3d10', type: 'necrotic', scale: '1d10', classes: ['cleric'] },
};

// Full-caster slots by level (wizard and cleric share the table). Index is
// character level; each entry lists slots for spell levels 1..5.
const FULL_CASTER_SLOTS = [
  [], [2], [3], [4, 2], [4, 3], [4, 3, 2], [4, 3, 3], [4, 3, 3, 1], [4, 3, 3, 2], [4, 3, 3, 3, 1],
  [4, 3, 3, 3, 2], [4, 3, 3, 3, 2], [4, 3, 3, 3, 2], [4, 3, 3, 3, 2], [4, 3, 3, 3, 2],
  [4, 3, 3, 3, 2], [4, 3, 3, 3, 2], [4, 3, 3, 3, 2], [4, 3, 3, 3, 3], [4, 3, 3, 3, 3], [4, 3, 3, 3, 3],
];

const CLASSES = {
  fighter: {
    name: 'Fighter', hitDie: 10, saves: ['str', 'con'], skillChoices: 2,
    skills: ['acrobatics', 'animal_handling', 'athletics', 'history', 'insight', 'intimidation', 'perception', 'survival'],
    martial: true, armor: 'chain_mail', shield: true, weapons: ['longsword', 'handaxe', 'light_crossbow'],
    caster: null,
  },
  rogue: {
    name: 'Rogue', hitDie: 8, saves: ['dex', 'int'], skillChoices: 4,
    skills: ['acrobatics', 'athletics', 'deception', 'insight', 'intimidation', 'investigation', 'perception', 'performance', 'persuasion', 'sleight_of_hand', 'stealth'],
    martial: false, armor: 'leather', shield: false, weapons: ['rapier', 'shortbow', 'dagger'],
    caster: null, sneakAttack: true,
  },
  wizard: {
    name: 'Wizard', hitDie: 6, saves: ['int', 'wis'], skillChoices: 2,
    skills: ['arcana', 'history', 'insight', 'investigation', 'medicine', 'religion'],
    martial: false, armor: 'none', shield: false, weapons: ['quarterstaff', 'dagger'],
    caster: 'int', spells: ['fire_bolt', 'ray_of_frost', 'magic_missile', 'burning_hands', 'shatter'],
  },
  cleric: {
    name: 'Cleric', hitDie: 8, saves: ['wis', 'cha'], skillChoices: 2,
    skills: ['history', 'insight', 'medicine', 'persuasion', 'religion'],
    martial: false, armor: 'scale_mail', shield: true, weapons: ['mace', 'light_crossbow'],
    caster: 'wis', spells: ['sacred_flame', 'guiding_bolt', 'cure_wounds', 'healing_word', 'inflict_wounds'],
  },
};

const STARTING_GEAR = {
  fighter: ['backpack', 'bedroll', 'rations (5 days)', 'waterskin', 'torch (3)', 'rope, hempen (50 ft)'],
  rogue: ['backpack', 'thieves’ tools', 'crowbar', 'rations (5 days)', 'waterskin', 'hooded lantern'],
  wizard: ['spellbook', 'component pouch', 'backpack', 'ink and quill', 'rations (5 days)', 'waterskin'],
  cleric: ['holy symbol', 'backpack', 'prayer book', 'rations (5 days)', 'waterskin', 'blanket'],
};

const STARTING_GOLD = { fighter: 10, rogue: 15, wizard: 10, cleric: 15 };

const CONDITIONS = [
  'blinded', 'charmed', 'deafened', 'frightened', 'grappled', 'incapacitated',
  'invisible', 'paralyzed', 'petrified', 'poisoned', 'prone', 'restrained',
  'stunned', 'unconscious',
];

const DAMAGE_TYPES = [
  'acid', 'bludgeoning', 'cold', 'fire', 'force', 'lightning', 'necrotic',
  'piercing', 'poison', 'psychic', 'radiant', 'slashing', 'thunder',
];

// Creatures the model can bring on stage. Their numbers come from here, never
// from the model. hp is the dice; spawning rolls it.
const MONSTERS = {
  commoner: { name: 'Commoner', cr: 0, xp: 10, ac: 10, speed: 30, hp: '1d8', abilities: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 }, attacks: [{ key: 'club', name: 'Club', toHit: 2, damage: '1d4', type: 'bludgeoning' }] },
  giant_rat: { name: 'Giant rat', cr: 0.125, xp: 25, ac: 12, speed: 30, hp: '2d6', abilities: { str: 7, dex: 15, con: 11, int: 2, wis: 10, cha: 4 }, attacks: [{ key: 'bite', name: 'Bite', toHit: 4, damage: '1d4+2', type: 'piercing' }] },
  kobold: { name: 'Kobold', cr: 0.125, xp: 25, ac: 12, speed: 30, hp: '2d6-2', abilities: { str: 7, dex: 15, con: 9, int: 8, wis: 7, cha: 8 }, attacks: [{ key: 'dagger', name: 'Dagger', toHit: 4, damage: '1d4+2', type: 'piercing' }, { key: 'sling', name: 'Sling', toHit: 4, damage: '1d4+2', type: 'bludgeoning', ranged: true }] },
  bandit: { name: 'Bandit', cr: 0.125, xp: 25, ac: 12, speed: 30, hp: '2d8+2', abilities: { str: 11, dex: 12, con: 12, int: 10, wis: 10, cha: 10 }, attacks: [{ key: 'scimitar', name: 'Scimitar', toHit: 3, damage: '1d6+1', type: 'slashing' }, { key: 'light_crossbow', name: 'Light crossbow', toHit: 3, damage: '1d8+1', type: 'piercing', ranged: true }] },
  guard: { name: 'Guard', cr: 0.125, xp: 25, ac: 16, speed: 30, hp: '2d8+2', abilities: { str: 13, dex: 12, con: 12, int: 10, wis: 11, cha: 10 }, attacks: [{ key: 'spear', name: 'Spear', toHit: 3, damage: '1d6+1', type: 'piercing' }] },
  goblin: { name: 'Goblin', cr: 0.25, xp: 50, ac: 15, speed: 30, hp: '2d6', abilities: { str: 8, dex: 14, con: 10, int: 10, wis: 8, cha: 8 }, attacks: [{ key: 'scimitar', name: 'Scimitar', toHit: 4, damage: '1d6+2', type: 'slashing' }, { key: 'shortbow', name: 'Shortbow', toHit: 4, damage: '1d6+2', type: 'piercing', ranged: true }] },
  wolf: { name: 'Wolf', cr: 0.25, xp: 50, ac: 13, speed: 40, hp: '2d8+2', abilities: { str: 12, dex: 15, con: 12, int: 3, wis: 12, cha: 6 }, attacks: [{ key: 'bite', name: 'Bite', toHit: 4, damage: '2d4+2', type: 'piercing' }] },
  skeleton: { name: 'Skeleton', cr: 0.25, xp: 50, ac: 13, speed: 30, hp: '2d8+4', abilities: { str: 10, dex: 14, con: 15, int: 6, wis: 8, cha: 5 }, attacks: [{ key: 'shortsword', name: 'Shortsword', toHit: 4, damage: '1d6+2', type: 'piercing' }, { key: 'shortbow', name: 'Shortbow', toHit: 4, damage: '1d6+2', type: 'piercing', ranged: true }], vulnerable: ['bludgeoning'], immune: ['poison'] },
  zombie: { name: 'Zombie', cr: 0.25, xp: 50, ac: 8, speed: 20, hp: '3d8+9', abilities: { str: 13, dex: 6, con: 16, int: 3, wis: 6, cha: 5 }, attacks: [{ key: 'slam', name: 'Slam', toHit: 3, damage: '1d6+1', type: 'bludgeoning' }], immune: ['poison'] },
  orc: { name: 'Orc', cr: 0.5, xp: 100, ac: 13, speed: 30, hp: '2d8+6', abilities: { str: 16, dex: 12, con: 16, int: 7, wis: 11, cha: 10 }, attacks: [{ key: 'greataxe', name: 'Greataxe', toHit: 5, damage: '1d12+3', type: 'slashing' }, { key: 'javelin', name: 'Javelin', toHit: 5, damage: '1d6+3', type: 'piercing', ranged: true }] },
  bandit_captain: { name: 'Bandit captain', cr: 2, xp: 450, ac: 15, speed: 30, hp: '10d8+20', abilities: { str: 15, dex: 16, con: 14, int: 14, wis: 11, cha: 14 }, attacks: [{ key: 'scimitar', name: 'Scimitar', toHit: 5, damage: '1d6+3', type: 'slashing' }, { key: 'dagger', name: 'Dagger', toHit: 5, damage: '1d4+3', type: 'piercing' }] },
  ogre: { name: 'Ogre', cr: 2, xp: 450, ac: 11, speed: 40, size: 2, hp: '7d10+21', abilities: { str: 19, dex: 8, con: 16, int: 5, wis: 7, cha: 7 }, attacks: [{ key: 'greatclub', name: 'Greatclub', toHit: 6, damage: '2d8+4', type: 'bludgeoning' }] },
};

module.exports = {
  ABILITIES, ABILITY_NAMES, SKILLS, STANDARD_ARRAY, PROFICIENCY, XP_FOR_LEVEL, MAX_LEVEL,
  RACES, WEAPONS, RANGES, ARMOR, SPELLS, FULL_CASTER_SLOTS, CLASSES, STARTING_GEAR, STARTING_GOLD,
  CONDITIONS, DAMAGE_TYPES, MONSTERS,
};
