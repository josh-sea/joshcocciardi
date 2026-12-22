/* Lorekeeper: who stands where, and who may move whom. Pure, no DOM.
 *
 * The server decides every move (functions/lorekeeper/board.js). This only
 * works out what to draw and what to offer, so a drag that will be refused
 * is not offered. A test checks that the two agree.
 */

import { TOKEN_COLORS } from '../../battle-map/js/tokens.js';

const HERO_COLORS = TOKEN_COLORS.filter((c) => c !== '#c8443a');
const NO_MOVE = ['grappled', 'restrained', 'paralyzed', 'petrified', 'stunned', 'unconscious'];
const NO_ACT = ['incapacitated', 'paralyzed', 'petrified', 'stunned', 'unconscious'];

export const speedOf = (a) => {
  const c = a.conditions || [];
  if (c.some((x) => NO_MOVE.includes(x))) return 0;
  const base = a.speed || 30;
  return c.includes('prone') ? Math.floor(base / 10) * 5 : base;
};

export const movementLeft = (campaign, a) => {
  const c = campaign.combat;
  if (!c) return speedOf(a) ? Infinity : 0;
  return Math.max(0, speedOf(a) * (c.used?.dash ? 2 : 1) - (c.used?.moved || 0));
};

/* Tokens to draw. `pending` holds moves sent but not yet confirmed. */
export const tokensOf = (campaign, actors, pending = {}) => {
  const placed = campaign?.board?.tokens || {};
  const creatures = Object.fromEntries((campaign?.public?.creatures || []).map((c) => [c.id, c]));
  const heroes = Object.values(actors).filter((a) => a.kind === 'pc').map((a) => a.id).sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
  const out = [];
  for (const [id, t] of Object.entries(placed)) {
    const pc = actors[id], cr = creatures[id];
    if (!pc && (!cr || cr.status === 'dead')) continue;
    out.push({
      id, size: t.size, ...(pending[id] || { x: t.x, y: t.y }),
      side: pc ? 'hero' : 'foe', name: pc ? pc.name : cr.name,
      color: pc ? HERO_COLORS[heroes.indexOf(id) % HERO_COLORS.length] : '#c8443a',
      speed: pc ? speedOf(pc) : 0,
    });
  }
  return out;
};

/* Why this player cannot drag this token now, or null if they can. */
export const cannotMove = (campaign, actors, uid, id) => {
  const a = actors[id];
  if (!a) return 'The DM moves the creatures.';
  const owner = campaign.ownerUid === uid;
  const c = campaign.combat;
  if (a.ownerUid !== uid && (!owner || c)) return `Only ${a.name}'s player moves them${c && owner ? ' in a fight' : ''}.`;
  if (c && c.order[c.turn]?.id !== id) return `It is not ${a.name}'s turn.`;
  if (c || !owner) {
    if (a.death?.dead || a.hp <= 0 || (a.conditions || []).some((x) => NO_ACT.includes(x)) || !speedOf(a)) return `${a.name} cannot move.`;
    if (movementLeft(campaign, a) <= 0) return `${a.name} has no movement left this turn.`;
  }
  return null;
};
