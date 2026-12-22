// ---------------------------------------------------------------------------
// Lorekeeper: the battle map on the table.
//
// The engine owns the map the way it owns the dice. Where everyone stands is
// engine state; the model and the players ask to move and the engine decides
// how far they get, by the same code the players' browsers use to draw the
// ruler (battlemap/, copied from apps/battle-map by scripts/sync-battlemap).
//
//   lk_campaigns/{cid}/maps/{id}   the drawn maps: terrain and structures,
//                                  and the wiki place each belongs to
//   campaign.board                 { mapId, tokens: { actorId: {x, y, size} },
//                                    trail: { actorId: {x, y} } }, or null
//
// trail is where a token stood when the DM last looked. Players may walk
// around freely between turns; when the next turn starts those walks are
// logged once and the DM reads them.
//
// Everything works without a map too: no board, no distances, as before.
// ---------------------------------------------------------------------------

const M = require('./battlemap/map');
const K = require('./battlemap/tokens');
const { terrainSummary } = require('./battlemap/prompt');
const { TERRAINS, movementFor } = require('./battlemap/terrain');
const SRD = require('./srd');
const R = require('./rules');

const MAX_MAPS = 12;
const MAX_STRUCTURES = 300;
const NO_MOVE = ['grappled', 'restrained', 'paralyzed', 'petrified', 'stunned', 'unconscious'];

const fail = (msg) => { throw new R.RuleError(msg); };

// ── Maps ──────────────────────────────────────────────────────────────────

/* A saved Battle Map file, cleaned for storage. Its placeholder tokens are
   dropped: here the tokens are the real characters and creatures. */
const cleanMap = (raw) => {
  let m;
  try { m = M.deserialize(raw); } catch { fail('That is not a Battle Map file.'); }
  if (m.structures.length > MAX_STRUCTURES) fail(`That map has more than ${MAX_STRUCTURES} shapes.`);
  m.tokens = [];
  m.name = m.name.replace(/\s+/g, ' ').trim().slice(0, 60) || 'Untitled map';
  const { tokens, ...out } = M.serialize(m);
  return out;
};

const doc = (w) => (w.campaign.board && w.maps[w.campaign.board.mapId]) || null;

/* The current map as a model, without tokens. Parsed once per world. */
const model = (w) => {
  const d = doc(w);
  if (!d) return null;
  if (!w.mapModel || w.mapModel.id !== d.id) w.mapModel = { id: d.id, m: M.deserialize(d.map) };
  return w.mapModel.m;
};

const sizeOf = (a) => (a.kind === 'npc' ? SRD.MONSTERS[a.monster]?.size || 1 : 1);
const gone = (a) => !a || (a.kind === 'npc' && a.dead);

/* The model with everyone who still takes up space on it. */
const withTokens = (w) => {
  const m = model(w);
  if (!m) return null;
  const tokens = Object.entries(w.campaign.board.tokens)
    .filter(([id]) => !gone(w.actors[id]))
    .map(([id, t]) => ({ id, ...t, side: w.actors[id].kind === 'npc' ? 'foe' : 'hero', name: w.actors[id].name }));
  return { ...m, tokens };
};

const tokenOf = (w, a) => (doc(w) && w.campaign.board.tokens[a.id]) || null;
const place = (t) => K.squareName(t.x, t.y);

// ── Putting tokens down ───────────────────────────────────────────────────

const standable = (m, inside, size, x, y) => {
  for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) {
    const c = (y + j) * m.w + x + i;
    const key = TERRAINS[m.cells[c]]?.key;
    if (inside[c] || key === 'lava' || key === 'deep') return false;
  }
  return true;
};

/* The free square nearest (x, y), on open ground if there is any, and out of
   mud and water if dry land is close. */
const nearestFree = (m, size, x, y) => {
  const { inside } = K.obstacles(m);
  let best = null;
  for (let cy = 0; cy + size <= m.h; cy++) for (let cx = 0; cx + size <= m.w; cx++) {
    if (!K.canPlace(m, size, cx, cy)) continue;
    const d = Math.hypot(cx - x, cy - y) + (standable(m, inside, size, cx, cy) ? 0 : 1000) + (movementFor(m.cells[cy * m.w + cx]).cost > 1 ? 4 : 0);
    if (!best || d < best.d) best = { x: cx, y: cy, d };
  }
  return best && { x: best.x, y: best.y };
};

/* A square named by the model, or a refusal it can act on. */
const parse = (m, name) => K.parseSquare(m, name) || fail(`There is no square "${name}" on this map (A1 to ${K.squareName(m.w - 1, m.h - 1)}).`);
const fits = (m, a, at) => K.canPlace(m, sizeOf(a), at.x, at.y, a.id);

const put = (w, a, x, y) => {
  w.campaign.board.tokens[a.id] = { x, y, size: sizeOf(a) };
  w.campaignDirty = true;
};

/* Gives a token to any living character without one, beside the others or
   at the bottom middle of the map. */
const seatParty = (w) => {
  if (!doc(w)) return;
  for (const p of w.pcs()) {
    if (R.isDead(p) || tokenOf(w, p)) continue;
    const m = withTokens(w);
    const mate = w.pcs().map((o) => tokenOf(w, o)).find(Boolean);
    const at = nearestFree(m, 1, mate ? mate.x : Math.floor(m.w / 2), mate ? mate.y : m.h - 2);
    if (at) put(w, p, at.x, at.y);
  }
};

const showMap = (w, id) => {
  if (!w.maps[id]) fail('No such map.');
  const here = w.campaign.scene?.location || null;
  if (!w.maps[id].place && here) { w.maps[id].place = here; w.dirtyMaps.add(id); }
  w.campaign.board = { mapId: id, tokens: {}, trail: {} };
  w.campaignDirty = true;
  seatParty(w);
};

const hideMap = (w) => { w.campaign.board = null; w.campaignDirty = true; };

/* The party arrives somewhere. A map drawn before the story had a place
   belongs to the first place they reach; otherwise the place's own map comes
   out, or none. */
const arrive = (w, slug) => {
  const cur = doc(w);
  if (cur && !cur.place) { cur.place = slug; w.dirtyMaps.add(cur.id); return cur; }
  if (cur && cur.place === slug) return cur;
  // Newest first, so a redrawn map replaces the old one.
  const next = Object.values(w.maps).filter((d) => d.place === slug).sort((a, b) => b.addedAt - a.addedAt)[0];
  if (next) showMap(w, next.id); else if (cur) hideMap(w);
  return next || null;
};

/* Brings creatures on: at the squares named, or together about 30 feet from
   the party where the party can walk to them. */
const seatCreatures = (w, list) => {
  if (!doc(w)) return;
  seatParty(w);
  let cluster = null;
  for (const { actor, square } of list) {
    const m = withTokens(w);
    const size = sizeOf(actor);
    let want = null;
    if (square) {
      want = parse(m, square);
    }
    if (!want && !cluster) {
      const pcs = w.pcs().filter((p) => !R.isDead(p)).map((p) => tokenOf(w, p)).filter(Boolean);
      if (pcs.length) {
        const r = K.reach({ ...m, tokens: [] }, { id: null, side: 'hero', ...pcs[0], size: 1 });
        const { inside } = K.obstacles(m);
        let best = null;
        for (let y = 0; y + size <= m.h; y++) for (let x = 0; x + size <= m.w; x++) {
          const i = y * m.w + x;
          if (r.feet[i] === Infinity || r.hazard[i] || !K.canPlace(m, size, x, y) || !standable(m, inside, size, x, y)) continue;
          const near = Math.min(...pcs.map((p) => K.feetBetween(p, { x, y, size })));
          const score = Math.abs(near - 30) * 10 + r.feet[i];
          if (!best || score < best.score) best = { x, y, score };
        }
        cluster = best;
      }
      cluster = cluster || { x: Math.floor(m.w / 2), y: 1 };
    }
    const at = nearestFree(m, size, (want || cluster).x, (want || cluster).y);
    if (at) put(w, actor, at.x, at.y);
  }
};

const clearCreatures = (w, ids) => {
  if (!w.campaign.board) return;
  for (const id of ids) delete w.campaign.board.tokens[id];
  w.campaignDirty = true;
};

// ── Moving ────────────────────────────────────────────────────────────────

const speedOf = (a) => {
  if ((a.conditions || []).some((c) => NO_MOVE.includes(c))) return 0;
  const base = a.kind === 'npc' ? SRD.MONSTERS[a.monster]?.speed || 30 : a.speed || 30;
  return (a.conditions || []).includes('prone') ? Math.floor(base / 10) * 5 : base; // crawling
};

/* Feet left this turn in a fight; Infinity outside one. */
const movementLeft = (w, a) => {
  const c = w.campaign.combat;
  if (!c) return speedOf(a) ? Infinity : 0;
  return Math.max(0, speedOf(a) * (c.used?.dash ? 2 : 1) - (c.used?.moved || 0));
};

const goalBox = (w, m, ref) => {
  const low = String(ref).trim().toLowerCase();
  const s = m.structures.find((x) => x.label && x.label.toLowerCase() === low);
  if (s) {
    const b = M.structureBounds(s);
    const cx = Math.max(0, Math.min(m.w - 1, Math.floor((b.x0 + b.x1) / 2))), cy = Math.max(0, Math.min(m.h - 1, Math.floor((b.y0 + b.y1) / 2)));
    return { name: s.label, box: { x: cx, y: cy, size: 1 }, spot: true };
  }
  const t = w.actor(ref);
  if (!tokenOf(w, t)) fail(`${t.name} is not on the map.`);
  return { name: t.name, box: tokenOf(w, t) };
};

/* Moves a creature by its own legs. Give a square to go exactly there, or
   `toward` a creature or a named place to get within `within` feet of it (or
   as near as movement allows). Logs the step and returns what happened. */
const walk = (w, a, { square = null, toward = null, within = 5 }) => {
  const m = withTokens(w);
  if (!m) fail('There is no map on the table.');
  const at = tokenOf(w, a);
  if (!at) fail(`${a.name} is not on the map.`);
  R.assertCanAct(a);
  const left = movementLeft(w, a);
  if (left <= 0) fail(speedOf(a) ? `${a.name} has no movement left this turn.` : `${a.name} cannot move (${a.conditions.join(', ')}).`);
  const self = { id: a.id, side: a.kind === 'npc' ? 'foe' : 'hero', ...at };
  const r = K.reach(m, self);
  const free = (x, y) => K.canPlace(m, at.size, x, y, a.id);

  let path;
  if (square) {
    if (!free(square.x, square.y)) fail(`${K.squareName(square.x, square.y)} is taken or off the map.`);
    path = K.pathTo(r, square.x, square.y);
    if (!path) fail(`There is no way through to ${K.squareName(square.x, square.y)} from ${place(at)}.`);
    const need = path[path.length - 1].feet;
    if (need > left) fail(`${K.squareName(square.x, square.y)} is ${need} ft of movement away and ${a.name} has ${left} ft left. A dash (their action) adds ${speedOf(a)} ft.`);
  } else {
    const goal = goalBox(w, m, toward);
    let best = null;
    for (let i = 0; i < r.feet.length; i++) {
      if (r.feet[i] === Infinity) continue;
      const x = i % m.w, y = (i - x) / m.w;
      if (!(x === at.x && y === at.y) && !free(x, y)) continue;
      const here = { x, y, size: at.size };
      const d = K.feetBetween(here, goal.box);
      const ok = d <= within && (goal.spot || K.sightline(m, here, goal.box).clear);
      // In range by the shortest walk; failing that, as near as can be.
      const score = (ok ? 0 : 1e7 + d * 1e4) + (r.hazard[i] ? 1e6 : 0) + r.feet[i];
      if (!best || score < best.score) best = { x, y, score };
    }
    path = K.pathTo(r, best.x, best.y);
    // Stop where movement runs out, on a square nobody is standing in.
    while (path.length > 1) {
      const end = path[path.length - 1];
      if (end.feet <= left && free(end.x, end.y)) break;
      path.pop();
    }
  }
  const end = path[path.length - 1];
  if (path.length === 1) return { moved_feet: 0, square: place(at), note: toward ? `Already as near to ${toward} as they can get this turn.` : 'Already there.', ...around(w, a) };

  const from = place(at);
  const notes = K.pathNotes(m, path);
  put(w, a, end.x, end.y);
  if (w.campaign.combat) {
    w.campaign.combat.used = { attacks: 0, action: false, ...w.campaign.combat.used };
    w.campaign.combat.used.moved = (w.campaign.combat.used.moved || 0) + end.feet;
  }
  const to = K.squareName(end.x, end.y);
  w.log('step', `${a.name} moves from ${from} to ${to}, ${end.feet} ft${notes.length ? ` (${notes.join(', ')})` : ''}`, { from, to, feet: end.feet, notes }, a.id);
  return {
    moved_feet: end.feet, square: to, slowed_by: notes,
    ...(w.campaign.combat ? { movement_left: movementLeft(w, a) } : {}),
    ...(r.hazard[end.y * m.w + end.x] ? { note: 'The way crossed lava. Resolve the harm with environmental_damage.' } : {}),
    ...around(w, a),
  };
};

/* A player's own drag between turns. In a fight it is a real move, on their
   turn, logged. Outside one it is free, and the DM hears about it next turn. */
const drag = (w, a, x, y, { arrange = false } = {}) => {
  const at = tokenOf(w, a);
  const m = withTokens(w);
  if (!m || !at) fail(`${a.name} is not on the map.`);
  if (!Number.isInteger(x) || !Number.isInteger(y)) fail('That is not a square.');
  if (w.campaign.combat) { w.requireTurn(a); return walk(w, a, { square: { x, y } }); }
  if (!K.canPlace(m, at.size, x, y, a.id)) fail('That square is taken or off the map.');
  if (!arrange) {
    R.assertCanAct(a);
    if (!speedOf(a)) fail(`${a.name} cannot move (${a.conditions.join(', ')}).`);
    if (!K.pathTo(K.reach(m, { id: a.id, side: 'hero', ...at }), x, y)) fail('There is no way through to that square.');
  }
  const b = w.campaign.board;
  b.trail = b.trail || {};
  if (!b.trail[a.id]) b.trail[a.id] = { x: at.x, y: at.y };
  if (b.trail[a.id].x === x && b.trail[a.id].y === y) delete b.trail[a.id];
  put(w, a, x, y);
  return { square: K.squareName(x, y) };
};

/* Logs the walking players did since the last turn. */
const flushTrail = (w) => {
  const b = w.campaign.board;
  if (!b) return;
  for (const [id, from] of Object.entries(b.trail || {})) {
    const a = w.actors[id], t = b.tokens[id];
    if (!a || !t || (t.x === from.x && t.y === from.y)) continue;
    const f = K.squareName(from.x, from.y), to = place(t);
    w.log('step', `${a.name} walks from ${f} to ${to}`, { from: f, to, feet: K.feetBetween({ ...from, size: t.size }, t) }, id);
  }
  b.trail = {};
  w.campaignDirty = true;
};

// ── Range, sight and who is next to whom ──────────────────────────────────

const others = (w, a) => Object.values(w.actors).filter((o) => o !== a && !gone(o) && tokenOf(w, o));
const hostile = (a, b) => (a.kind === 'npc') !== (b.kind === 'npc');
const threatens = (o) => !R.isDown(o) && !(o.conditions || []).some((c) => ['incapacitated', 'paralyzed', 'petrified', 'stunned', 'unconscious'].includes(c));

/* Everyone else on the map as seen from one creature, nearest first. */
const around = (w, a) => {
  const t = tokenOf(w, a), m = model(w);
  if (!t || !m) return {};
  const list = others(w, a).map((o) => {
    const ot = tokenOf(w, o);
    const s = K.sightline(m, t, ot);
    return { name: o.name, feet: K.feetBetween(t, ot), at: place(ot), ...(s.clear ? (s.cover ? { cover: 'half (trees)' } : {}) : { sight: 'blocked' }) };
  }).sort((p, q) => p.feet - q.feet);
  return { distances: list };
};

const crowded = (w, a) => others(w, a).some((o) => hostile(a, o) && threatens(o) && K.feetBetween(tokenOf(w, a), tokenOf(w, o)) <= 5 && K.sightline(model(w), tokenOf(w, a), tokenOf(w, o)).clear);

/* What the map says about an attack, or null when either is not on it.
   Refuses one that cannot reach. */
const attackFrom = (w, a, t, weapon) => {
  const p = tokenOf(w, a), q = tokenOf(w, t);
  if (!p || !q) return null;
  let name, range = null, thrown = false;
  if (a.kind === 'npc') {
    const key = weapon || a.attacks[0].key;
    const mine = a.attacks.find((x) => x.key === key);
    if (!mine) return null; // the rules engine refuses it with a better message
    name = mine.name;
    if (mine.ranged) range = SRD.MONSTERS[a.monster]?.attacks.find((x) => x.key === key)?.range || SRD.RANGES[key] || [80, 320];
  } else {
    const key = weapon || a.weapons[0] || 'unarmed';
    const W = SRD.WEAPONS[key];
    if (!W) return null;
    name = W.name;
    if (W.props.includes('ranged')) range = SRD.RANGES[key];
    else if (W.props.includes('thrown') && K.feetBetween(p, q) > 5) { range = SRD.RANGES[key]; thrown = true; }
  }
  const feet = K.feetBetween(p, q);
  const s = K.sightline(model(w), p, q);
  if (!s.clear) fail(`${a.name} at ${place(p)} has no clear line to ${t.name} at ${place(q)}: something solid is in the way.`);
  if (!range && feet > 5) fail(`${t.name} is ${feet} ft away and ${name} reaches 5 ft. Move closer first (move_token).`);
  if (range && feet > range[1]) fail(`${t.name} is ${feet} ft away, past ${name}'s ${range[1]} ft long range.`);
  const why = [];
  if (range && feet > range[0]) why.push('long range');
  if (range && crowded(w, a)) why.push('enemy adjacent');
  const ally = others(w, t).some((o) => o !== a && !hostile(a, o) && threatens(o) && K.feetBetween(tokenOf(w, o), q) <= 5);
  return { feet, thrown, disadvantage: why.length > 0, why, cover: s.cover ? 2 : 0, ally };
};

/* The same for a spell. */
const spellFrom = (w, c, targets, key) => {
  const p = tokenOf(w, c);
  const S = SRD.SPELLS[key];
  if (!p || !S) return null;
  const range = S.range || 60;
  const seen = targets.map((t) => [t, tokenOf(w, t)]).filter(([, q]) => q);
  for (const [t, q] of seen) {
    const feet = K.feetBetween(p, q);
    if (feet > range) fail(`${t.name} is ${feet} ft away; ${S.name} reaches ${range === 5 ? 'by touch (5 ft)' : `${range} ft`}.`);
    if (t !== c && !K.sightline(model(w), p, q).clear) fail(`${c.name} has no clear line to ${t.name}.`);
  }
  if (S.spread) for (const [t, q] of seen) for (const [u, v] of seen) {
    if (K.feetBetween(q, v) > S.spread) fail(`${t.name} and ${u.name} are too far apart for one ${S.name} (${S.spread} ft across).`);
  }
  const first = tokenOf(w, targets[0]);
  const cover = S.kind === 'attack' && first && targets[0] !== c && K.sightline(model(w), p, first).cover ? 2 : 0;
  return { disadvantage: S.kind === 'attack' && !S.melee && crowded(w, c), cover };
};

// ── Describing it to the model ────────────────────────────────────────────

const GLYPH = { grass: '.', forest: 'f', dirt: ':', mud: 'm', hill: 'h', mountain: '^', swamp: 's', sand: ',', shallow: '~', deep: 'w', snow: '*', lava: '!', stone: '_', wood: '=' };

const span = (s, m) => {
  const b = M.structureBounds(s);
  const lo = (v, max) => Math.max(0, Math.min(max - 1, Math.floor(v + 0.01)));
  const hi = (v, max) => Math.max(0, Math.min(max - 1, Math.ceil(v - 0.01) - 1));
  const p = K.squareName(lo(b.x0, m.w), lo(b.y0, m.h)), q = K.squareName(hi(b.x1, m.w), hi(b.y1, m.h));
  return p === q ? p : `${p} to ${q}`;
};

/* A small drawing of the squares around everyone, letters for columns. */
const sketch = (w, m) => {
  const all = m.tokens;
  if (!all.length) return '';
  const fit = (lo, hi, max, cap) => {
    lo = Math.max(0, lo - 4); hi = Math.min(max - 1, hi + 4);
    if (hi - lo + 1 > cap) { lo = Math.max(0, Math.round((lo + hi - cap) / 2)); hi = lo + cap - 1; }
    return [lo, Math.min(max - 1, hi)];
  };
  const [x0, x1] = fit(Math.min(...all.map((t) => t.x)), Math.max(...all.map((t) => t.x + t.size - 1)), m.w, 32);
  const [y0, y1] = fit(Math.min(...all.map((t) => t.y)), Math.max(...all.map((t) => t.y + t.size - 1)), m.h, 24);
  const { inside } = K.obstacles(m);
  const used = new Set();
  const cell = (x, y) => {
    const t = K.tokenAt(m, x, y);
    if (t) return t.id.padEnd(3);
    const g = inside[y * m.w + x] ? 'B' : GLYPH[TERRAINS[m.cells[y * m.w + x]].key];
    used.add(g);
    return g.padEnd(3);
  };
  const cols = Array.from({ length: x1 - x0 + 1 }, (_, i) => x0 + i);
  const rows = [`    ${cols.map((x) => K.letters(x).padEnd(3)).join('')}`.trimEnd()];
  for (let y = y0; y <= y1; y++) rows.push(`${String(y + 1).padStart(3)} ${cols.map((x) => cell(x, y)).join('')}`.trimEnd());
  const key = TERRAINS.filter((t) => used.has(GLYPH[t.key])).map((t) => `${GLYPH[t.key]} ${t.name.toLowerCase()}`);
  if (used.has('B')) key.push('B inside a building');
  return `${rows.join('\n')}\nKey: ${[...key, 'ids are creatures'].join(', ')}.`;
};

const describe = (w, actorId) => {
  const d = doc(w);
  const m = withTokens(w);
  if (!m) return '';
  const out = [`# Map on the table: ${d.name}`, `${m.w} by ${m.h} squares of 5 ft, A1 (top left) to ${K.squareName(m.w - 1, m.h - 1)} (bottom right). North is up.`];
  out.push(`Ground: ${terrainSummary(m).filter((t) => t.share >= 0.01).map((t) => `${t.name.toLowerCase()} ${Math.round(t.share * 100)}% (${t.where})${movementFor(t.id).cost > 1 ? ', slow' : ''}`).join('; ')}.`);
  const named = m.structures.filter((s) => s.label || s.kind === 'building').slice(0, 30);
  if (named.length) out.push(`Places: ${named.map((s) => `${s.label || 'building'} (${s.kind === 'label' ? 'area' : `${s.material} ${s.kind}`}) ${span(s, m)}`).join('; ')}.`);
  const walls = m.structures.filter((s) => s.kind === 'wall').slice(0, 20);
  if (walls.length) out.push(`Walls along: ${walls.map((s) => span(s, m)).join('; ')}.`);
  out.push('Positions:');
  for (const t of m.tokens) out.push(`- ${t.name} (${t.id}) at ${place(t)}${t.size > 1 ? `, ${t.size}x${t.size} squares` : ''}, on ${TERRAINS[m.cells[t.y * m.w + t.x]].name.toLowerCase()}`);
  const c = w.campaign.combat;
  const eye = w.actors[c ? c.order[c.turn].id : actorId];
  const near = eye && around(w, eye).distances;
  if (near?.length) out.push(`From ${eye.name}: ${near.map((o) => `${o.name} ${o.feet} ft${o.sight ? ', out of sight' : o.cover ? ', half cover' : ''}`).join('; ')}.${c ? ` ${movementLeft(w, eye)} ft of movement left.` : ''}`);
  out.push(sketch(w, m));
  return out.join('\n');
};

module.exports = {
  MAX_MAPS, cleanMap, model, tokenOf, sizeOf, speedOf, movementLeft, seatParty, seatCreatures, clearCreatures, showMap, hideMap,
  parse, fits, arrive, walk, drag, flushTrail, around, attackFrom, spellFrom, describe, put, nearestFree, withTokens, place,
};
