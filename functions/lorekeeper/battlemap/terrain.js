// Generated from apps/battle-map/js/terrain.js by scripts/sync-battlemap.mjs.
// Do not edit: change the original and run the script.

/* Battle Map: the terrain types.
 *
 * Plain data, no DOM. Each terrain has a base colour, a darker and lighter
 * shade for its texture, a texture style the renderer knows how to draw, and
 * a bleed priority: where two terrains meet, the one with the higher number
 * spills a little over the border so edges look organic instead of square.
 * Built floors (bleed: null) keep crisp edges and are never bled onto.
 *
 * The id is the index in this list and is what gets saved, so only ever add
 * new terrains at the end.
 */

const TERRAINS = [
  { key: 'grass',   name: 'Grass',         base: '#6fa046', dark: '#527c30', light: '#8cbc5c', style: 'grass',    bleed: 7 },
  { key: 'forest',  name: 'Forest',        base: '#3f6e2c', dark: '#1f3d17', light: '#5c8f3c', style: 'forest',   bleed: 10 },
  { key: 'dirt',    name: 'Dirt',          base: '#9a7148', dark: '#765333', light: '#b58b5f', style: 'dirt',     bleed: 4 },
  { key: 'mud',     name: 'Mud',           base: '#6b4f33', dark: '#4a3521', light: '#83664a', style: 'mud',      bleed: 5 },
  { key: 'hill',    name: 'Hill',          base: '#8aac55', dark: '#647f3a', light: '#a9c875', style: 'hill',     bleed: 8 },
  { key: 'mountain',name: 'Mountain',      base: '#8a8a86', dark: '#55554f', light: '#b4b4ae', style: 'mountain', bleed: 11 },
  { key: 'swamp',   name: 'Swamp',         base: '#8fa86a', dark: '#5d7448', light: '#a9bf85', style: 'swamp',    bleed: 6 },
  { key: 'sand',    name: 'Sand',          base: '#dcc58e', dark: '#bfa66d', light: '#efdcaa', style: 'sand',     bleed: 3 },
  { key: 'shallow', name: 'Shallow water', base: '#5fa3c8', dark: '#4686ab', light: '#8cc4e0', style: 'water',    bleed: 1 },
  { key: 'deep',    name: 'Deep water',    base: '#2f6497', dark: '#1f4a75', light: '#4f82b5', style: 'water',    bleed: 0 },
  { key: 'snow',    name: 'Snow',          base: '#eef2f5', dark: '#c9d5de', light: '#ffffff', style: 'snow',     bleed: 9 },
  { key: 'lava',    name: 'Lava',          base: '#d4501f', dark: '#3a1d14', light: '#ffb03a', style: 'lava',     bleed: 2 },
  { key: 'stone',   name: 'Stone floor',   base: '#a5a29a', dark: '#77746c', light: '#bfbcb3', style: 'flagstone',bleed: null },
  { key: 'wood',    name: 'Wood floor',    base: '#a8743f', dark: '#7a5129', light: '#c08c55', style: 'planks',   bleed: null },
];

const TERRAIN_BY_KEY = Object.fromEntries(TERRAINS.map((t, i) => [t.key, i]));

/* Should terrain a spill over its border onto neighbour b? */
function bleedsOnto(a, b) {
  if (a === b) return false;
  const ta = TERRAINS[a], tb = TERRAINS[b];
  if (!ta || !tb || ta.bleed == null || tb.bleed == null) return false;
  return ta.bleed > tb.bleed;
}

/* Moving over terrain, for tokens. cost is the multiplier per square (2 is
 * difficult terrain), note says why, and hazard marks squares a route should
 * go around whenever it can. Anything not listed is easy going. */
const MOVEMENT = {
  forest:   { cost: 2, note: 'undergrowth' },
  mud:      { cost: 2, note: 'mud' },
  hill:     { cost: 2, note: 'steep ground' },
  mountain: { cost: 2, note: 'climbing' },
  swamp:    { cost: 2, note: 'swamp' },
  shallow:  { cost: 2, note: 'wading' },
  deep:     { cost: 2, note: 'swimming' },
  snow:     { cost: 2, note: 'snow' },
  lava:     { cost: 2, note: 'lava', hazard: true },
};
const EASY = { cost: 1, note: '' };
const movementFor = (id) => (TERRAINS[id] && MOVEMENT[TERRAINS[id].key]) || EASY;

module.exports = { TERRAINS, TERRAIN_BY_KEY, bleedsOnto, MOVEMENT, movementFor };
