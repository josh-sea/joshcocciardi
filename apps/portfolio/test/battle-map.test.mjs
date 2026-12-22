/* Battle Map: the map model.
 *
 * Run: node apps/portfolio/test/battle-map.test.mjs
 */
import * as M from '../../battle-map/js/map.js';
import { TERRAINS, TERRAIN_BY_KEY, bleedsOnto } from '../../battle-map/js/terrain.js';
import * as P from '../../battle-map/js/prompt.js';

let failures = 0, passes = 0;
const ok = (name, cond, extra) => {
  if (cond) { passes++; console.log(`  ok   ${name}`); }
  else { failures++; console.log(`  FAIL ${name}${extra !== undefined ? ' : ' + JSON.stringify(extra) : ''}`); }
};
const T = TERRAIN_BY_KEY;
const count = (m, t) => m.cells.reduce((n, c) => n + (c === t ? 1 : 0), 0);

console.log('\nterrain');
{
  ok('keys are unique', new Set(TERRAINS.map((t) => t.key)).size === TERRAINS.length);
  ok('fits the save alphabet', TERRAINS.length <= 52);
  ok('forest spills onto grass, not the other way', bleedsOnto(T.forest, T.grass) && !bleedsOnto(T.grass, T.forest));
  ok('built floors keep crisp edges', !bleedsOnto(T.grass, T.stone) && !bleedsOnto(T.stone, T.grass));
}

console.log('\ncreating');
{
  const m = M.createMap(10, 6, T.sand, 'Beach');
  ok('size and fill', m.w === 10 && m.h === 6 && count(m, T.sand) === 60);
  const tiny = M.createMap(1, 500);
  ok('sizes are clamped', tiny.w === M.MIN_SIZE && tiny.h === M.MAX_SIZE);
  ok('bad terrain falls back to grass', M.createMap(5, 5, 99).cells[0] === 0);
}

console.log('\npainting');
{
  const m = M.createMap(10, 10, T.grass);
  const d = M.setCell(m, 3, 4, T.dirt);
  ok('setCell returns the square it changed', d && d.x0 === 3 && d.y1 === 4);
  ok('setCell on the same terrain changes nothing', M.setCell(m, 3, 4, T.dirt) === null);
  ok('setCell off the map changes nothing', M.setCell(m, -1, 0, T.dirt) === null && M.setCell(m, 10, 0, T.dirt) === null);

  ok('brush 1 is one square', M.brushCells(5, 5, 1).length === 1);
  ok('brush 2 is a 2x2', M.brushCells(5, 5, 2).length === 4);
  ok('brush 3 is a 3x3 centred', M.brushCells(5, 5, 3).length === 9 && M.brushCells(5, 5, 3).some(([x, y]) => x === 4 && y === 4));
  const b5 = M.brushCells(5, 5, 5);
  ok('brush 5 trims its corners', b5.length > 9 && b5.length < 25 && !b5.some(([x, y]) => x === 3 && y === 3));

  const line = M.lineCells(0, 0, 5, 2);
  ok('lines have no gaps', line.every(([x, y], i) => i === 0 || Math.max(Math.abs(x - line[i - 1][0]), Math.abs(y - line[i - 1][1])) === 1));
  ok('lines include both ends', line[0][0] === 0 && line.at(-1)[0] === 5 && line.at(-1)[1] === 2);

  const m2 = M.createMap(10, 10, T.grass);
  const dl = M.paintLine(m2, 0, 0, 9, 9, 1, T.dirt);
  ok('a diagonal stroke paints its squares', count(m2, T.dirt) === 10 && dl.x0 === 0 && dl.x1 === 9);
  const edge = M.paintBrush(m2, 0, 0, 3, T.mud);
  ok('brush at the edge clips to the map', count(m2, T.mud) === 4 && edge.x0 === 0 && edge.y0 === 0);
}

console.log('\nfilling');
{
  const m = M.createMap(8, 8, T.grass);
  for (let y = 0; y < 8; y++) M.setCell(m, 4, y, T.deep); // a river splits the map
  const d = M.floodFill(m, 0, 0, T.forest);
  ok('fill stops at a different terrain', count(m, T.forest) === 32 && M.getCell(m, 6, 3) === T.grass);
  ok('fill reports its area', d.x0 === 0 && d.x1 === 3 && d.y1 === 7);
  ok('filling with the same terrain is a no-op', M.floodFill(m, 0, 0, T.forest) === null);
  ok('diagonals do not leak', (() => {
    const g = M.createMap(4, 4, T.grass);
    M.setCell(g, 1, 0, T.stone); M.setCell(g, 0, 1, T.stone);
    M.floodFill(g, 0, 0, T.lava);
    return count(g, T.lava) === 1;
  })());

  const r = M.createMap(10, 10, T.grass);
  M.fillRect(r, 7, 8, 2, 3, T.sand);
  ok('area fill works from any corner', count(r, T.sand) === 36);
  M.fillRect(r, -5, -5, 1, 1, T.snow);
  ok('area fill clips to the map', count(r, T.snow) === 4);
}

console.log('\nstructures');
{
  const b = M.buildingFromDrag(2.3, 3.8, 5.6, 6.2);
  ok('buildings snap to grid lines', b.x === 2 && b.y === 4 && b.w === 4 && b.h === 2);
  const tap = M.buildingFromDrag(3.4, 3.6, 3.4, 3.6);
  ok('a tap makes a 2x2 house on that square', tap.x === 3 && tap.y === 3 && tap.w === 2 && tap.h === 2);
  const thin = M.buildingFromDrag(2, 2, 6, 2.2);
  ok('buildings are at least one square deep', thin.h === 1 && thin.w === 4);

  const tw = M.towerFromDrag(4.2, 4.3, 4.2, 4.3);
  ok('a tapped tower sits on a half square, radius 1', tw.x === 4 && tw.y === 4.5 && tw.r === 1);
  ok('a dragged tower takes the drag as radius', M.towerFromDrag(4, 4, 6.1, 4).r === 2);

  const w = M.wallFromDrag(1.2, 1.9, 6.4, 2.1);
  ok('walls snap to grid corners', w.x1 === 1 && w.y1 === 2 && w.x2 === 6 && w.y2 === 2);

  const m = M.createMap(12, 12);
  const house = M.addStructure(m, M.makeStructure('building', { x: 2, y: 2, w: 4, h: 3 }));
  const wall = M.addStructure(m, M.makeStructure('wall', { x1: 0, y1: 3, x2: 10, y2: 3 }));
  const tower = M.addStructure(m, M.makeStructure('tower', { x: 4, y: 3, r: 1 }));
  ok('ids are unique', house.id !== wall.id && wall.id !== tower.id);
  ok('new houses get a default name', house.label === 'House' && house.material === 'wood');
  ok('a tower is above the wall it sits on', M.hitTest(m, 4, 3).id === tower.id);
  ok('the wall is above the house', M.hitTest(m, 5.6, 3.1).id === wall.id);
  ok('the house is hit inside', M.hitTest(m, 5.5, 4.5).id === house.id);
  ok('empty ground hits nothing', M.hitTest(m, 9, 9) === null);
  ok('draw order is buildings, walls, towers, labels',
    M.drawOrder([tower, M.makeStructure('label'), house, wall]).map((s) => s.kind).join() === 'building,wall,tower,label');

  M.moveStructure(wall, 1, 2);
  ok('moving a wall moves both ends', wall.x1 === 1 && wall.y1 === 5 && wall.x2 === 11 && wall.y2 === 5);

  M.dragHandle(house, 'se', 8.4, 3.2);
  ok('resizing keeps at least one square', house.x === 2 && house.w === 6 && house.h === 1);
  M.dragHandle(house, 'nw', 9, 0);
  ok('dragging a corner past the other stops one square short', house.x === 7 && house.w === 1 && house.y === 0 && house.h === 3);
  M.dragHandle(tower, 'r', 4.1, 3);
  ok('towers keep half a square of radius', tower.r === 0.5);
  M.dragHandle(wall, 'b', 3.4, 8.6);
  ok('wall ends snap when dragged', wall.x2 === 3 && wall.y2 === 9);

  const edge = M.makeStructure('building', { x: 10, y: -1, w: 3, h: 2 });
  M.keepInMap(m, edge);
  ok('a new building is slid back onto the map', edge.x === 9 && edge.y === 0);
  const huge = M.keepInMap(m, M.makeStructure('building', { x: -3, y: 0, w: 40, h: 2 }));
  ok('a building wider than the map is shrunk to fit', huge.x === 0 && huge.w === 12);
  const mv = M.clampMove(m, M.makeStructure('wall', { x1: 2, y1: 2, x2: 8, y2: 2 }), 10, -5);
  ok('moves stop at the edge', mv.dx === 4 && mv.dy === -2);
  ok('points are clamped to the map', M.clampPoint(m, -3, 20).x === 0 && M.clampPoint(m, -3, 20).y === 12);

  ok('removing a structure', M.removeStructure(m, house.id) && !M.findStructure(m, house.id) && !M.removeStructure(m, house.id));
}

console.log('\nsaving');
{
  const cells = new Uint8Array([0, 0, 0, 1, 1, 13, 0]);
  const enc = M.encodeCells(cells);
  ok('run-length encoding is short', enc === '3a2bna', enc);
  ok('decoding round-trips', M.decodeCells(enc, cells.length).join() === cells.join());
  ok('decoding pads short data with grass', M.decodeCells('2b', 4).join() === '1,1,0,0');
  ok('decoding never overruns', M.decodeCells('999c', 3).join() === '2,2,2');

  const m = M.createMap(20, 15, T.grass, 'Keep');
  M.paintLine(m, 0, 0, 19, 14, 3, T.forest);
  M.floodFill(m, 19, 0, T.shallow);
  M.addStructure(m, M.makeStructure('building', { x: 3, y: 3, w: 3, h: 2, material: 'stone', label: 'Chapel' }));
  M.addStructure(m, M.makeStructure('label', { x: 10, y: 10, label: 'Here be <dragons>', size: 0.9 }));
  const data = JSON.parse(JSON.stringify(M.serialize(m)));
  ok('saved data has no ids', data.structures.every((s) => !('id' in s)));
  const back = M.deserialize(data);
  ok('round trip keeps the squares', back.cells.join() === m.cells.join());
  ok('round trip keeps the structures', back.structures.length === 2 && back.structures[0].label === 'Chapel' && back.structures[0].material === 'stone');
  ok('round trip keeps the name and size', back.name === 'Keep' && back.w === 20 && back.h === 15);
  ok('loaded structures get fresh ids', back.nextId === 3);

  let threw = false;
  try { M.deserialize({ hello: 1 }); } catch { threw = true; }
  ok('other files are refused', threw);
  const junk = M.deserialize({ format: 'battle-map', w: 'x', h: 5000, cells: '%%%', structures: [{ kind: 'dragon' }, { kind: 'tower', r: -4, material: 'cheese', x: 'nope' }, null] });
  ok('junk is cleaned up', junk.w === M.MIN_SIZE && junk.h === M.MAX_SIZE && junk.structures.length === 1);
  ok('bad tower values are repaired', junk.structures[0].r === 0.5 && junk.structures[0].material === 'stone' && junk.structures[0].x === 0.5);
}

console.log('\nundo');
{
  const m = M.createMap(6, 6);
  const h = new M.History(3);
  let cur = m;
  const change = (fn) => { h.push(M.cloneMap(cur)); fn(cur); };
  change((x) => M.setCell(x, 0, 0, T.dirt));
  change((x) => M.setCell(x, 1, 0, T.dirt));
  ok('clones do not share squares', M.cloneMap(cur).cells !== cur.cells);
  cur = h.undo(M.cloneMap(cur));
  ok('undo goes back one step', M.getCell(cur, 1, 0) === T.grass && M.getCell(cur, 0, 0) === T.dirt);
  cur = h.redo(M.cloneMap(cur));
  ok('redo comes forward again', M.getCell(cur, 1, 0) === T.dirt);
  h.undo(M.cloneMap(cur));
  h.push(M.cloneMap(cur));
  ok('a new change clears redo', !h.canRedo);
  for (let i = 0; i < 5; i++) h.push(M.cloneMap(cur));
  ok('history is capped', h.undoStack.length === 3);
  ok('undo with nothing left returns null', new M.History().undo(cur) === null);
}

console.log('\nrender prompt');
{
  ok('square maps ask for 1:1', P.closestAspect(12, 12) === '1:1');
  ok('a 24x18 map asks for 4:3', P.closestAspect(24, 18) === '4:3');
  ok('a 40x24 map asks for 5:3-ish 16:9 or 3:2', ['3:2', '16:9'].includes(P.closestAspect(40, 24)), P.closestAspect(40, 24));
  ok('tall maps ask for portrait', P.closestAspect(10, 30) === '9:16' || P.closestAspect(10, 30) === '2:3');

  const m = M.createMap(30, 30, T.grass, 'Riverside');
  ok('regions name corners and centre', P.region(m, 1, 1) === 'top left' && P.region(m, 15, 15) === 'center' && P.region(m, 15, 29) === 'bottom' && P.region(m, 29, 15) === 'right');

  M.fillRect(m, 0, 0, 9, 9, T.forest);
  for (let y = 0; y < 30; y++) M.setCell(m, 15, y, T.shallow);
  M.setCell(m, 15, 12, T.wood);
  const sum = P.terrainSummary(m);
  ok('terrain summary is sorted by share', sum[0].key === 'grass' && sum[1].key === 'forest');
  ok('terrain summary says where it mostly is', sum.find((t) => t.key === 'forest').where === 'top left');
  ok('wood beside water reads as a bridge', P.hasBridge(m));
  const split = M.createMap(30, 30, T.grass);
  M.fillRect(split, 0, 0, 7, 7, T.forest); M.fillRect(split, 22, 22, 29, 29, T.forest);
  ok('terrain in two corners names both corners', P.terrainSummary(split).find((t) => t.key === 'forest').where === 'top left and bottom right');
  ok('a single terrain is everywhere', P.terrainSummary(M.createMap(6, 6))[0].where === 'everywhere');
  ok('no bridge on dry land', !P.hasBridge(M.createMap(6, 6)));

  M.addStructure(m, M.makeStructure('building', { x: 3, y: 3, w: 3, h: 2, label: 'Inn' }));
  M.addStructure(m, M.makeStructure('building', { x: 20, y: 20, w: 2, h: 2, material: 'thatch', label: '' }));
  M.addStructure(m, M.makeStructure('wall', { x1: 20, y1: 5, x2: 26, y2: 5 }));
  M.addStructure(m, M.makeStructure('tower', { x: 20, y: 5, r: 0.75, label: '' }));
  M.addStructure(m, M.makeStructure('tower', { x: 26, y: 5, r: 0.75, label: '' }));
  M.addStructure(m, M.makeStructure('tower', { x: 10, y: 25, r: 1, label: 'Watch "post"' }));
  M.addStructure(m, M.makeStructure('label', { x: 15, y: 28, label: 'Old River' }));
  const lines = P.structureLines(m);
  ok('named buildings are listed with their name and place', lines.some((l) => l.includes('"Inn"') && l.includes('3x2') && l.includes('top left')));
  ok('unnamed buildings are still listed', lines.some((l) => l.includes('thatched') && l.includes('bottom right')));
  ok('wall towers fold into the wall line', lines.filter((l) => l.includes('round stone tower with battlements')).length === 1 && lines.some((l) => l.includes('joined by 2 round stone towers')));
  ok('quotes in names are cleaned', lines.some((l) => l.includes('"Watch post"')));
  ok('place labels are named but not to be written', lines.some((l) => l.includes('"Old River"') && l.includes('do not write')));

  const top = P.buildPrompt(m, { style: 'topdown', time: 'night', season: 'winter', notes: 'light rain' });
  ok('top-down prompt asks for straight down', /top-down orthographic/.test(top) && /Do NOT draw a grid/.test(top));
  ok('prompt states the size', top.includes('30 by 30 squares'));
  ok('prompt only explains terrains on the map', top.includes('dense forest') && !top.includes('molten lava'));
  ok('prompt carries light, season and notes', top.includes('moonlit') && top.includes('winter') && top.includes('light rain'));
  ok('prompt mentions the bridge', top.includes('wooden bridge'));
  const aerial = P.buildPrompt(m, { style: 'aerial' });
  ok('aerial prompt asks for a bird\'s-eye view', /bird's-eye/.test(aerial) && /far side/.test(aerial));
  ok('defaults are day and summer', aerial.includes('midday') && aerial.includes('summer'));
  ok('long notes are cut', !P.buildPrompt(m, { notes: 'x'.repeat(1000) }).includes('x'.repeat(301)));
}

console.log(`\n${passes} passed, ${failures} failed`);
if (failures) process.exit(1);
