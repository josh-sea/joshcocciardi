// Generated from apps/battle-map/js/prompt.js by scripts/sync-battlemap.mjs.
// Do not edit: change the original and run the script.

/* Battle Map: writing the AI render prompt from the map.
 *
 * Pure functions, no DOM. The map's own picture goes to the image model as
 * a layout reference, and this prompt tells it what that picture means:
 * what each colour and symbol stands for, what the named buildings are and
 * where they sit, and the look to aim for.
 */

const { TERRAINS, TERRAIN_BY_KEY } = require('./terrain');

/* What each terrain looks like in our flat picture, and what it should
 * become in the render. */
const LEGEND = {
  grass: 'plain green with small tufts is open grassland',
  forest: 'dark green with clustered round tree crowns is dense forest',
  dirt: 'light brown is a packed dirt road or path',
  mud: 'dark brown with puddles is churned mud',
  hill: 'pale green with curved ring marks is gently rolling hills',
  mountain: 'grey with pointed peaks is rocky mountain and cliffs',
  swamp: 'olive green with reeds and dark pools is marshy swamp',
  sand: 'tan is sand or a sandy bank',
  shallow: 'light blue is shallow water',
  deep: 'dark blue is deep water',
  snow: 'white is snow',
  lava: 'orange with black crust is molten lava',
  stone: 'grey square tiles are paved stone ground or a courtyard',
  wood: 'brown planks are a wooden deck or floor',
};

const MATERIAL_WORDS = {
  building: {
    wood: 'timber-framed building with a brown shingle roof',
    stone: 'stone building with a slate roof',
    thatch: 'cottage with a thatched straw roof',
    tent: 'canvas tent',
  },
  tower: { stone: 'round stone tower with battlements', wood: 'wooden watchtower' },
  wall: { stone: 'stone castle wall', wood: 'wooden palisade wall' },
};

const ASPECTS = ['1:1', '5:4', '4:3', '3:2', '16:9', '21:9', '4:5', '3:4', '2:3', '9:16'];

/* The supported output aspect ratio closest to the map's own shape. */
function closestAspect(w, h) {
  const target = Math.log(w / h);
  let best = ASPECTS[0], bestD = Infinity;
  for (const a of ASPECTS) {
    const [x, y] = a.split(':').map(Number);
    const d = Math.abs(Math.log(x / y) - target);
    if (d < bestD) { bestD = d; best = a; }
  }
  return best;
}

/* "top left", "center", "bottom" and so on for a point on the map. */
function region(m, x, y) {
  const col = x < m.w / 3 ? 'left' : x > (m.w * 2) / 3 ? 'right' : '';
  const row = y < m.h / 3 ? 'top' : y > (m.h * 2) / 3 ? 'bottom' : '';
  if (!row && !col) return 'center';
  return [row, col].filter(Boolean).join(' ');
}

/* How much of the map each terrain covers, and where it mostly is: the
 * thirds of the map holding at least a quarter of it, or "spread across the map". */
function terrainSummary(m) {
  const n = TERRAINS.map(() => ({ count: 0, regions: new Map() }));
  for (let y = 0; y < m.h; y++) for (let x = 0; x < m.w; x++) {
    const t = n[m.cells[y * m.w + x]];
    const r = region(m, x + 0.5, y + 0.5);
    t.count++;
    t.regions.set(r, (t.regions.get(r) || 0) + 1);
  }
  const total = m.w * m.h;
  return n.map((t, id) => {
    const main = [...t.regions].filter(([, c]) => c >= t.count * 0.25).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([r]) => r);
    const where = t.count === total ? 'everywhere' : main.length ? main.join(' and ') : 'spread across the map';
    return { id, key: TERRAINS[id].key, name: TERRAINS[id].name, share: t.count / total, where };
  }).filter((t) => t.share > 0).sort((a, b) => b.share - a.share);
}

/* Wood floor squares touching water read as a bridge or dock. */
function hasBridge(m) {
  const W = new Set([TERRAIN_BY_KEY.shallow, TERRAIN_BY_KEY.deep]);
  for (let y = 0; y < m.h; y++) for (let x = 0; x < m.w; x++) {
    if (m.cells[y * m.w + x] !== TERRAIN_BY_KEY.wood) continue;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx, ny = y + dy;
      if (nx >= 0 && ny >= 0 && nx < m.w && ny < m.h && W.has(m.cells[ny * m.w + nx])) return true;
    }
  }
  return false;
}

const clean = (s) => String(s || '').replace(/["\n\r]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60);

/* One line per structure worth naming. Unnamed towers that cap walls are
 * folded into the wall line instead of listed one by one. */
function structureLines(m) {
  const lines = [];
  const walls = m.structures.filter((s) => s.kind === 'wall');
  for (const s of m.structures) {
    if (s.kind === 'building') {
      const what = MATERIAL_WORDS.building[s.material] || 'building';
      const name = clean(s.label);
      lines.push(`- ${name ? `"${name}": a` : 'A'} ${what}, ${s.w}x${s.h} squares, at the ${region(m, s.x + s.w / 2, s.y + s.h / 2)}`);
    } else if (s.kind === 'tower') {
      const onWall = walls.some((w) => (w.x1 === s.x && w.y1 === s.y) || (w.x2 === s.x && w.y2 === s.y));
      if (onWall && !clean(s.label)) continue;
      const what = MATERIAL_WORDS.tower[s.material] || 'tower';
      const name = clean(s.label);
      lines.push(`- ${name ? `"${name}": a` : 'A'} ${what} at the ${region(m, s.x, s.y)}`);
    } else if (s.kind === 'label' && clean(s.label)) {
      lines.push(`- The place marked "${clean(s.label)}" is at the ${region(m, s.x, s.y)} (a place name, do not write it on the image)`);
    }
  }
  for (const mat of ['stone', 'wood']) {
    const ws = walls.filter((w) => w.material === mat);
    if (!ws.length) continue;
    const towers = m.structures.filter((t) => t.kind === 'tower' && ws.some((w) => (w.x1 === t.x && w.y1 === t.y) || (w.x2 === t.x && w.y2 === t.y)));
    const names = ws.map((w) => clean(w.label)).filter(Boolean);
    const cx = ws.reduce((a, w) => a + (w.x1 + w.x2) / 2, 0) / ws.length;
    const cy = ws.reduce((a, w) => a + (w.y1 + w.y2) / 2, 0) / ws.length;
    lines.push(`- ${ws.length} ${MATERIAL_WORDS.wall[mat]} section${ws.length > 1 ? 's' : ''}${towers.length ? ` joined by ${towers.length} ${mat === 'stone' ? 'round stone towers' : 'wooden towers'}` : ''}${names.length ? ` (${names.join(', ')})` : ''}, around the ${region(m, cx, cy)}. Gaps between wall sections are gates or openings`);
  }
  return lines;
}

const STYLES = {
  topdown: 'Top-down battle map',
  aerial: 'Aerial view',
};

/* Build the full prompt.
 * opts: { style: 'topdown' | 'aerial', time: 'day' | 'dusk' | 'night',
 *         season: 'summer' | 'autumn' | 'winter', notes: string } */
function buildPrompt(m, opts = {}) {
  const style = opts.style === 'aerial' ? 'aerial' : 'topdown';
  const terrains = terrainSummary(m);
  const legend = terrains.map((t) => LEGEND[t.key]).filter(Boolean);
  const cover = terrains.filter((t) => t.share >= 0.03)
    .map((t) => `${t.name.toLowerCase()} ${Math.round(t.share * 100)}% (${t.where === 'everywhere' || t.where.startsWith('spread') ? t.where : 'mostly ' + t.where})`);
  const shapes = structureLines(m);

  const out = [];
  if (style === 'topdown') {
    out.push(
      'Turn the attached map layout into a finished, richly detailed tabletop RPG battle map.',
      'View: straight down, top-down orthographic, as seen from directly above. No perspective, no horizon, no tilt.',
      `The map is ${m.w} by ${m.h} squares, each square 5 feet. Keep the exact same layout and proportions as the attached image: every road, river, forest edge, building and wall stays in the same place, at the same size, filling the whole frame edge to edge.`,
      'Style: hand-painted digital battle map, crisp and readable at small size, soft natural shadows, rich ground texture, small details like rocks, bushes, flowers, fences, crates and footpaths.',
      'Do NOT draw a grid, text, labels, names, a border, a compass, a legend or any user interface.',
    );
  } else {
    out.push(
      'Turn the attached map layout into a detailed aerial illustration of the same place.',
      'View: high three-quarter bird\'s-eye view, about 45 degrees, like a beautiful fantasy game diorama. The top of the attached image is the far side of the scene and the bottom is the near side.',
      `Keep the same layout as the attached map (${m.w} by ${m.h} squares of 5 feet): every road, river, forest, building and wall stays in the same arrangement and relative size.`,
      'Style: lush, realistic painterly rendering with warm natural light and soft shadows. Buildings show their walls, doors, windows and chimneys; towers have conical or crenellated roofs; add small life like fences, carts, smoke from chimneys and birds.',
      'Do NOT write any text, labels or names on the image, and do not add a grid, border or user interface.',
    );
  }

  if (legend.length) out.push('', 'How to read the attached layout: ' + legend.join('; ') + '.');
  if (hasBridge(m)) out.push('Wooden planks crossing water are a wooden bridge.');
  if (m.structures.some((s) => s.kind === 'building')) out.push('Each roof shape seen from above is a building; ridge lines show the roof.');
  if (cover.length) out.push('Ground cover: ' + cover.join(', ') + '.');
  if (shapes.length) out.push('', 'Structures:', ...shapes);

  const time = { day: 'bright midday sun', dusk: 'golden late-afternoon light with long shadows', night: 'moonlit night with warm lantern and window light' }[opts.time] || 'bright midday sun';
  const season = { summer: 'summer, green and lush', autumn: 'autumn, with orange and red leaves', winter: 'winter, with a light dusting of snow on roofs and ground (water stays unfrozen unless it is marked as snow)' }[opts.season] || 'summer, green and lush';
  out.push('', `Lighting and season: ${time}; ${season}.`);
  const notes = String(opts.notes || '').trim().slice(0, 300);
  if (notes) out.push(`Extra details: ${notes}`);
  if (m.name) out.push(`The place is called "${clean(m.name)}" (for mood only, do not write it).`);
  return out.join('\n');
}

module.exports = { ASPECTS, closestAspect, region, terrainSummary, hasBridge, structureLines, STYLES, buildPrompt };
