// node --test: the radar nowcast on synthetic storms.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SIZE, decodeRgba, paletteRgb, indexToDbz, nowcast, estimateMotion, clean, describeMotion, mosaicFor, toTile, dbzToInchesPerHour,
} from '../utils/radar.js';

// An index grid with a soft-edged storm cell (40 dBZ core) at (cx, cy).
const storm = (cx, cy, radius = 40) => {
  const g = new Uint8Array(SIZE * SIZE);
  for (let y = 0; y < SIZE; y += 1) {
    for (let x = 0; x < SIZE; x += 1) {
      const d = Math.hypot(x - cx, y - cy);
      if (d < radius) {
        const dbz = 45 - (d / radius) * 25 + ((x * 7 + y * 13) % 5); // 20..50 dBZ with texture
        g[y * SIZE + x] = Math.round((dbz + 32.5) / 0.5);
      }
    }
  }
  return g;
};

// Moving 2 px east and 1 px south per minute, frames every 10 minutes.
const frames = (x, y) => [50, 40, 30, 20, 10, 0].map((ago) => ({ minutesAgo: ago, idx: storm(x - 2 * ago, y - ago) }));

test('palette decodes back to its own indices', () => {
  const rgba = new Uint8Array(4 * 255);
  for (let i = 1; i < 256; i += 1) rgba.set([...paletteRgb(i), 255], (i - 1) * 4);
  const idx = decodeRgba(rgba);
  idx.forEach((v, k) => assert.equal(v, k + 1));
  assert.equal(indexToDbz(65), 0);
  assert.equal(decodeRgba(new Uint8Array([10, 20, 30, 0]))[0], 0);
});

test('block matching recovers the storm motion', () => {
  const m = estimateMotion([storm(300, 300), storm(320, 310), storm(340, 320)].map((g) => clean(g)), 10);
  assert.ok(m, 'motion found');
  assert.ok(Math.abs(m.mean.u - 2) < 0.3, `u=${m.mean.u}`);
  assert.ok(Math.abs(m.mean.v - 1) < 0.3, `v=${m.mean.v}`);
  const d = describeMotion(m.mean, 900);
  assert.equal(d.heading, 'southeast');
});

test('rain arrives at a spot downwind at the right time', () => {
  // Storm centre at (300, 300) now; the spot is 120 px east and 60 px south,
  // so the centre gets there in 60 minutes and the 40 px edge in ~42.
  const out = nowcast(frames(300, 300), 420, 360, 900);
  const first = out.minutes.findIndex((m) => m.probability >= 0.4);
  assert.ok(first > 28 && first < 48, `first wet minute ${first}`);
  assert.equal(out.minutes[0].probability, 0);
  assert.match(out.summary, /starting in about \d+ min/);
  assert.ok(out.skill && out.skill.model > out.skill.persistence, JSON.stringify(out.skill));
});

test('rain overhead that is moving away stops', () => {
  const out = nowcast(frames(300, 300), 300, 300, 900);
  assert.ok(out.minutes[0].probability > 0.9);
  assert.match(out.summary, /stopping in about \d+ min/);
});

test('dry sky stays dry', () => {
  const empty = [20, 10, 0].map((ago) => ({ minutesAgo: ago, idx: new Uint8Array(SIZE * SIZE) }));
  const out = nowcast(empty, 384, 384, 900);
  assert.equal(out.motion, null);
  assert.equal(out.summary, 'No precipitation on radar for the next hour.');
});

test('geometry and rain rates are sane', () => {
  const t = toTile(41.5, -73.97, 7);
  assert.equal(Math.floor(t.x), 37);
  assert.equal(Math.floor(t.y), 47);
  const m = mosaicFor(41.5, -73.97);
  assert.equal(m.tiles.length, 9);
  assert.ok(m.px >= 256 && m.px < 512 && m.py >= 256 && m.py < 512);
  assert.ok(m.metresPerPx > 900 && m.metresPerPx < 930);
  assert.equal(dbzToInchesPerHour(10), 0);
  const r30 = dbzToInchesPerHour(30);
  assert.ok(r30 > 0.08 && r30 < 0.12, `30 dBZ = ${r30} in/hr`);
});

test('storm cells: one arrow per compact cell, several along a long line', async () => {
  const { stormCells } = await import('../utils/radar.js');
  const cells = stormCells(storm(300, 300, 30));
  assert.ok(cells.length >= 1 && cells.length <= 4, `cells ${cells.length}`);
  const line = new Uint8Array(SIZE * SIZE);
  for (let y = 380; y < 392; y += 1) for (let x = 100; x < 600; x += 1) line[y * SIZE + x] = 150; // 42.5 dBZ
  const pieces = stormCells(line);
  assert.ok(pieces.length >= 9, `line pieces ${pieces.length}`);
  assert.equal(stormCells(new Uint8Array(SIZE * SIZE)).length, 0);
});
