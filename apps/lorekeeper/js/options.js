/* What the character builder offers. Names only: every number is decided by
 * the rules engine on the server (functions/lorekeeper/srd.js), which also
 * re-checks every choice. functions/test/lorekeeper-pure.test.mjs fails if
 * these lists drift from the engine's.
 */

export const RACE_KEYS = ['human', 'dwarf', 'elf', 'halfling'];
export const CLASS_KEYS = ['fighter', 'rogue', 'wizard', 'cleric'];
export const STANDARD_ARRAY = [15, 14, 13, 12, 10, 8];
export const ABILITIES = ['str', 'dex', 'con', 'int', 'wis', 'cha'];

export const SKILLS_FIGHTER = ['acrobatics', 'animal_handling', 'athletics', 'history', 'insight', 'intimidation', 'perception', 'survival'];
export const SKILLS_ROGUE = ['acrobatics', 'athletics', 'deception', 'insight', 'intimidation', 'investigation', 'perception', 'performance', 'persuasion', 'sleight_of_hand', 'stealth'];
export const SKILLS_WIZARD = ['arcana', 'history', 'insight', 'investigation', 'medicine', 'religion'];
export const SKILLS_CLERIC = ['history', 'insight', 'medicine', 'persuasion', 'religion'];

export const RACES = {
  human: { name: 'Human', blurb: '+1 to every ability. Adaptable and everywhere.' },
  dwarf: { name: 'Hill Dwarf', blurb: '+2 Con, +1 Wis. Tough, sees in the dark, shrugs off poison.' },
  elf: { name: 'High Elf', blurb: '+2 Dex, +1 Int. Keen senses, sees in the dark.' },
  halfling: { name: 'Lightfoot Halfling', blurb: '+2 Dex, +1 Cha. Lucky: rerolls natural 1s.' },
};

export const CLASSES = {
  fighter: { name: 'Fighter', blurb: 'Chain mail, shield and longsword. Hard to kill.', picks: 2, skills: SKILLS_FIGHTER, suggest: { str: 15, con: 14, dex: 13, wis: 12, int: 10, cha: 8 } },
  rogue: { name: 'Rogue', blurb: 'Rapier and shortbow. Sneak attack and a skill for everything.', picks: 4, skills: SKILLS_ROGUE, suggest: { dex: 15, con: 14, wis: 13, int: 12, cha: 10, str: 8 } },
  wizard: { name: 'Wizard', blurb: 'Fire bolt, magic missile, burning hands. Fragile and powerful.', picks: 2, skills: SKILLS_WIZARD, suggest: { int: 15, con: 14, dex: 13, wis: 12, cha: 10, str: 8 } },
  cleric: { name: 'Cleric', blurb: 'Scale mail and mace. Heals friends, smites foes.', picks: 2, skills: SKILLS_CLERIC, suggest: { wis: 15, con: 14, str: 13, cha: 12, int: 10, dex: 8 } },
};

export const ABILITY_NAMES = { str: 'Strength', dex: 'Dexterity', con: 'Constitution', int: 'Intelligence', wis: 'Wisdom', cha: 'Charisma' };

export const skillName = (s) => s.replace(/_/g, ' ');
