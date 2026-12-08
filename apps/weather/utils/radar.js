// Radar nowcasting, the way Dark Sky described it in 2011: take the last few
// radar frames, measure how the precipitation is moving between them, slide
// the newest frame forward along that motion, and read off what will pass
// over one spot minute by minute. No physics, just image motion, which holds
// up well for about an hour and poorly for storms that grow or collapse.
//
// This file is pure math on plain arrays so it can be tested under Node. The
// browser side (fetching tiles, drawing) is in utils/radarSource.js and
// components/RadarMap.js.
//
// Data: NOAA's NEXRAD base reflectivity composite (product N0Q) for the
// continental US, as 256 px web-map tiles from the Iowa Environmental
// Mesonet. Every pixel is one of 256 palette colours, and palette index i
// means i * 0.5 - 32.5 dBZ (0 is "no data").

// ── Palette → reflectivity ──────────────────────────────────────────────────
// IEM's N0Q colour table, index 0..255, as rgb hex.
const PALETTE_HEX = [
  '00000085718f85728f86738d87758b87768b887789897987897a878a7b858b7d848b7e848c7f828d81808d82808e837e',
  '8f847c8f857c90877b918879918979928b77938d759691539894579b975b9d9a60a09d64a3a068a5a36da8a671aaa976',
  'adac7ab0af7eb2b283b7b88cbabb90bdbe94bfc199c2c49dc4c7a2c7caa6cacdaaccd0afd2d4b4cfd2b4c9ccb4c6c9b4',
  'c3c7b4c0c4b4bdc1b4b9beb4b6bbb4b3b9b4b0b6b4adb3b4aab0b4a4abb4a0a8b49da5b49aa2b497a0b4949db4919ab4',
  '949bb59098b48c95b38892b2808cb07c89af7886ae7483ac7080ab6c7daa6779a96376a85f73a75b70a6576da44f67a2',
  '4b64a14761a0435e9f415b9e4361a24568a6486faa4a76ae4d7db24f84b6518bbb5699c3599fc75ba6cb5eadcf60b4d4',
  '62bbd865c2dc67c9e06ad0e46fd6e868d6d759d6b352d6a24bd69043d67e3cd66d35d65b11d51811d11710cd1710c816',
  '10c4160fbc150fb7140eb3140eaf130eab130da6120da2120d9e110c99110c95100c91100b880f0b840e0a800e0a7c0d',
  '0a770d09730c096f0c096b0b08660b08620a095e09327308467d085b88076f9207849d0698a806adb205c1bd05d6c704',
  'ead204ffe200ffd800ffd300ffce00ffc900ffc400ffc000ffbb00ffb600ffb100ffac00ffa700ffa200ff9900ff9400',
  'ff8f00ff8a00ff8500ff8000ff0000f80000f10000ea0000e30000d50000cd0000c60000bf0000b80000b10000aa0000',
  'a300009b00009400008d00007f0000780000710000fffffffff5ffffeaffffdfffffd4ffffc9ffffbeffffb3ffff9dff',
  'ff92ffff75fffc6bfdf960faf656f7f34bf4f040f1ed36efea2bece720e9e10be3b200ffac00fca400f79b00f49300ef',
  '8800ea8300e87900e27200dd6900db05ecf005ebf005eaf005dde005dce005dbe005cdd005ccd004bdc004bcc004bbc0',
  '04aeb004adb0049ea0049da0049ca0038e90038d90038c90037e80037d80036f70036e70036d70025f60025e60024f50',
  '024e50024d50023f40023e40023d40013030012f30012020011f20011e203a67b53a66b53a65b53a64b53a63b53a62b5',].join('');

export const TILE = 256;
export const ZOOM = 7;
export const GRID = 3; // tiles per side of the mosaic
export const SIZE = TILE * GRID; // mosaic pixels per side

export const indexToDbz = (i) => (i === 0 ? -Infinity : i * 0.5 - 32.5);

let colourIndex = null;
const rgbKey = (r, g, b) => (r << 16) | (g << 8) | b;
const paletteColour = (i) => [
  parseInt(PALETTE_HEX.slice(i * 6, i * 6 + 2), 16),
  parseInt(PALETTE_HEX.slice(i * 6 + 2, i * 6 + 4), 16),
  parseInt(PALETTE_HEX.slice(i * 6 + 4, i * 6 + 6), 16),
];
export const paletteRgb = paletteColour;

// RGBA pixels (a tile or a mosaic of tiles) → palette indices. Transparent
// pixels are "no echo". A colour that isn't in the table (shouldn't happen,
// but tiles are resampled images) takes the nearest one.
export const decodeRgba = (rgba, out = new Uint8Array(rgba.length / 4)) => {
  if (!colourIndex) {
    colourIndex = new Map();
    for (let i = 1; i < 256; i += 1) colourIndex.set(rgbKey(...paletteColour(i)), i);
  }
  for (let p = 0, q = 0; q < out.length; p += 4, q += 1) {
    if (rgba[p + 3] < 128) {
      out[q] = 0;
      continue;
    }
    const key = rgbKey(rgba[p], rgba[p + 1], rgba[p + 2]);
    let idx = colourIndex.get(key);
    if (idx === undefined) {
      let best = Infinity;
      for (let i = 1; i < 256; i += 1) {
        const [r, g, b] = paletteColour(i);
        const d = (r - rgba[p]) ** 2 + (g - rgba[p + 1]) ** 2 + (b - rgba[p + 2]) ** 2;
        if (d < best) {
          best = d;
          idx = i;
        }
      }
      colourIndex.set(key, idx);
    }
    out[q] = idx;
  }
  return out;
};

// ── Map geometry (Web Mercator, as the tiles use) ───────────────────────────
export const COVERAGE = { west: -126, east: -65, south: 23, north: 50 };
export const covers = (lat, lon) =>
  lat > COVERAGE.south + 1 && lat < COVERAGE.north - 1 && lon > COVERAGE.west + 1 && lon < COVERAGE.east - 1;

// Fractional tile coordinates of a point at `zoom`.
export const toTile = (lat, lon, zoom = ZOOM) => {
  const n = 2 ** zoom;
  const x = ((lon + 180) / 360) * n;
  const rad = (lat * Math.PI) / 180;
  const y = ((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) * n;
  return { x, y };
};

// The 3x3 block of tiles around a point, and where the point sits in it.
export const mosaicFor = (lat, lon, zoom = ZOOM) => {
  const { x, y } = toTile(lat, lon, zoom);
  const x0 = Math.floor(x) - 1;
  const y0 = Math.floor(y) - 1;
  const tiles = [];
  for (let row = 0; row < GRID; row += 1) {
    for (let col = 0; col < GRID; col += 1) tiles.push({ x: x0 + col, y: y0 + row, col, row });
  }
  // Metres per pixel at this latitude.
  const metresPerPx = (156543.034 * Math.cos((lat * Math.PI) / 180)) / 2 ** zoom;
  return { zoom, tiles, px: (x - x0) * TILE, py: (y - y0) * TILE, metresPerPx };
};

// ── Cleaning ────────────────────────────────────────────────────────────────
// Below about 15 dBZ the composite is mostly clear-air return, bugs, birds
// and ground clutter rather than precipitation reaching the ground.
export const MIN_DBZ = 15;
const MIN_INDEX = Math.ceil((MIN_DBZ + 32.5) / 0.5);

// Drops weak returns, then isolated specks: an echo pixel needs at least 3
// echo neighbours out of 8. Dark Sky used a trained classifier here; this is
// the cheap version, and it removes most of the single-pixel noise.
export const clean = (idx, size = SIZE) => {
  const out = new Uint8Array(idx.length);
  for (let i = 0; i < idx.length; i += 1) out[i] = idx[i] >= MIN_INDEX ? idx[i] : 0;
  const kept = new Uint8Array(out);
  for (let y = 1; y < size - 1; y += 1) {
    for (let x = 1; x < size - 1; x += 1) {
      const i = y * size + x;
      if (!out[i]) continue;
      let n = 0;
      for (let dy = -1; dy <= 1; dy += 1) {
        for (let dx = -1; dx <= 1; dx += 1) if ((dx || dy) && out[i + dy * size + dx]) n += 1;
      }
      if (n < 3) kept[i] = 0;
    }
  }
  return kept;
};

// ── Reflectivity → rain rate ────────────────────────────────────────────────
// Marshall-Palmer, Z = 200 R^1.6. Capped at 55 dBZ, above which hail makes
// the estimate meaningless. Returns inches per hour.
export const dbzToInchesPerHour = (dbz) => {
  if (!(dbz >= MIN_DBZ)) return 0;
  const z = 10 ** (Math.min(dbz, 55) / 10);
  return (z / 200) ** (1 / 1.6) / 25.4;
};

// ── Motion ──────────────────────────────────────────────────────────────────
// Intensity field at 1/factor resolution (dBZ above the threshold, 0 elsewhere).
const FACTOR = 2;
const shrink = (idx, size, factor = FACTOR) => {
  const s = size / factor;
  const out = new Float32Array(s * s);
  for (let y = 0; y < s; y += 1) {
    for (let x = 0; x < s; x += 1) {
      let sum = 0;
      for (let dy = 0; dy < factor; dy += 1) {
        for (let dx = 0; dx < factor; dx += 1) {
          const v = idx[(y * factor + dy) * size + x * factor + dx];
          if (v) sum += indexToDbz(v) - MIN_DBZ + 5;
        }
      }
      out[y * s + x] = sum / (factor * factor);
    }
  }
  return out;
};

// Best whole-picture shift between two coarse fields (coarse-to-fine step
// one), so the block search below only has to look near it.
const COARSE = 8;
const COARSE_SEARCH = 5; // 40 px each way
const globalShift = (a, b, s) => {
  let best = { dx: 0, dy: 0, c: Infinity };
  const m = COARSE_SEARCH;
  for (let dy = -m; dy <= m; dy += 1) {
    for (let dx = -m; dx <= m; dx += 1) {
      let sum = 0;
      let n = 0;
      for (let y = m; y < s - m; y += 1) {
        for (let x = m; x < s - m; x += 1) {
          const va = a[y * s + x];
          const vb = b[(y + dy) * s + x + dx];
          if (va || vb) {
            sum += Math.abs(va - vb);
            n += 1;
          }
        }
      }
      const c = n ? sum / n : Infinity;
      if (c < best.c - 1e-9 || (Math.abs(c - best.c) < 1e-9 && dx * dx + dy * dy < best.dx ** 2 + best.dy ** 2)) best = { dx, dy, c };
    }
  }
  return best;
};

const BLOCK = 32; // cells (64 px, about 60 km)
const STRIDE = 16;
const SEARCH = 4; // cells each way around the whole-picture shift

// Where did each block of `a` go in `b`? Classic block matching: try every
// shift near the whole-picture one, keep the smallest mean absolute
// difference, then refine to a fraction of a cell with a parabola.
const matchBlocks = (a, b, s, gx, gy) => {
  const blocks = [];
  const margin = Math.max(Math.abs(gx), Math.abs(gy)) + SEARCH + 1;
  for (let by = margin; by + BLOCK + margin <= s; by += STRIDE) {
    for (let bx = margin; bx + BLOCK + margin <= s; bx += STRIDE) {
      let wet = 0;
      for (let y = by; y < by + BLOCK; y += 1) for (let x = bx; x < bx + BLOCK; x += 1) if (a[y * s + x] > 0) wet += 1;
      if (wet < BLOCK * BLOCK * 0.08) continue;

      const cost = (dx, dy) => {
        let sum = 0;
        for (let y = by; y < by + BLOCK; y += 1) {
          const ra = y * s;
          const rb = (y + dy) * s + dx;
          for (let x = bx; x < bx + BLOCK; x += 1) sum += Math.abs(a[ra + x] - b[rb + x]);
        }
        return sum;
      };
      let best = { dx: gx, dy: gy, c: Infinity };
      const costs = new Map();
      const at = (dx, dy) => {
        const k = `${dx},${dy}`;
        if (!costs.has(k)) costs.set(k, cost(dx, dy));
        return costs.get(k);
      };
      for (let dy = gy - SEARCH; dy <= gy + SEARCH; dy += 1) {
        for (let dx = gx - SEARCH; dx <= gx + SEARCH; dx += 1) {
          const c = at(dx, dy);
          if (c < best.c) best = { dx, dy, c };
        }
      }
      // A match no better than "it didn't move" carries no information.
      if (!(best.dx === 0 && best.dy === 0) && best.c > at(0, 0) * 0.97) continue;
      const sub = (cm, c0, cp) => {
        const d = cm - 2 * c0 + cp;
        return d > 0 ? Math.max(-0.5, Math.min(0.5, (cm - cp) / (2 * d))) : 0;
      };
      const fx = sub(at(best.dx - 1, best.dy), best.c, at(best.dx + 1, best.dy));
      const fy = sub(at(best.dx, best.dy - 1), best.c, at(best.dx, best.dy + 1));
      blocks.push({
        x: (bx + BLOCK / 2) * FACTOR,
        y: (by + BLOCK / 2) * FACTOR,
        u: (best.dx + fx) * FACTOR,
        v: (best.dy + fy) * FACTOR,
        weight: wet,
      });
    }
  }
  return blocks;
};

const median = (xs) => {
  if (!xs.length) return 0;
  const s = [...xs].sort((p, q) => p - q);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

// A motion field: pixels moved per `minutes`, defined everywhere by
// inverse-distance weighting of the block vectors around each point (blocks
// that disagree badly with their neighbours are dropped first).
export const estimateMotion = (frames, minutesApart, size = SIZE) => {
  // frames: oldest first, each a cleaned index grid, all `minutesApart` apart.
  const s = size / FACTOR;
  const sc = size / COARSE;
  const small = frames.map((f) => shrink(f, size));
  const coarse = frames.map((f) => shrink(f, size, COARSE));
  let blocks = [];
  for (let k = 0; k + 1 < small.length; k += 1) {
    const g = globalShift(coarse[k], coarse[k + 1], sc);
    const scale = COARSE / FACTOR;
    blocks = blocks.concat(matchBlocks(small[k], small[k + 1], s, g.dx * scale, g.dy * scale));
  }
  if (!blocks.length) return null;

  const robust = blocks.filter((b) => {
    const near = blocks.filter((o) => o !== b && Math.hypot(o.x - b.x, o.y - b.y) < 160);
    if (near.length < 2) return true;
    const mu = median(near.map((o) => o.u));
    const mv = median(near.map((o) => o.v));
    return Math.hypot(b.u - mu, b.v - mv) < 6;
  });
  const used = robust.length ? robust : blocks;
  const total = used.reduce((t, b) => t + b.weight, 0);
  const mean = {
    u: used.reduce((t, b) => t + b.u * b.weight, 0) / total / minutesApart,
    v: used.reduce((t, b) => t + b.v * b.weight, 0) / total / minutesApart,
  };

  // Per-minute velocity at any pixel.
  const at = (x, y) => {
    let wu = 0;
    let wv = 0;
    let w = 0;
    for (const b of used) {
      const d2 = (b.x - x) ** 2 + (b.y - y) ** 2;
      const k = b.weight / (d2 + 64 * 64);
      wu += b.u * k;
      wv += b.v * k;
      w += k;
    }
    return { u: wu / w / minutesApart, v: wv / w / minutesApart };
  };
  return { blocks: used, mean, at, size };
};

// Where a parcel that ends up at (x, y) after `minutes` was at the start,
// following the motion field backwards in 5-minute steps.
export const backtrack = (motion, x, y, minutes) => {
  let px = x;
  let py = y;
  let left = minutes;
  while (left > 0) {
    const step = Math.min(5, left);
    const { u, v } = motion.at(px, py);
    px -= u * step;
    py -= v * step;
    left -= step;
  }
  return { x: px, y: py };
};

// ── Forecast frames and the point forecast ──────────────────────────────────
// A whole future frame: each pixel takes the value its parcel had in the
// newest frame. The backtrack is done on a coarse grid and interpolated.
export const advectFrame = (motion, idx, minutes, size = SIZE) => {
  const out = new Uint8Array(size * size);
  if (!motion) {
    out.set(idx);
    return out;
  }
  const step = 16;
  const n = size / step + 1;
  const dx = new Float32Array(n * n);
  const dy = new Float32Array(n * n);
  for (let j = 0; j < n; j += 1) {
    for (let i = 0; i < n; i += 1) {
      const p = backtrack(motion, i * step, j * step, minutes);
      dx[j * n + i] = p.x - i * step;
      dy[j * n + i] = p.y - j * step;
    }
  }
  for (let y = 0; y < size; y += 1) {
    const gj = Math.min(n - 2, Math.floor(y / step));
    const fy = y / step - gj;
    for (let x = 0; x < size; x += 1) {
      const gi = Math.min(n - 2, Math.floor(x / step));
      const fx = x / step - gi;
      const a = gj * n + gi;
      const ox = (dx[a] * (1 - fx) + dx[a + 1] * fx) * (1 - fy) + (dx[a + n] * (1 - fx) + dx[a + n + 1] * fx) * fy;
      const oy = (dy[a] * (1 - fx) + dy[a + 1] * fx) * (1 - fy) + (dy[a + n] * (1 - fx) + dy[a + n + 1] * fx) * fy;
      const sx = Math.round(x + ox);
      const sy = Math.round(y + oy);
      if (sx >= 0 && sy >= 0 && sx < size && sy < size) out[y * size + x] = idx[sy * size + sx];
    }
  }
  return out;
};

// Minute-by-minute precipitation at one pixel for the next `horizon`
// minutes. The spot is traced back along the motion and read from the newest
// frame over a disc that widens with lead time, because position errors grow
// the further out we go. Probability is the wet share of the disc; intensity
// is the mean rate over its wet part.
export const pointForecast = (motion, idx, px, py, metresPerPx, horizon = 60, size = SIZE) => {
  const out = [];
  for (let t = 0; t <= horizon; t += 1) {
    const p = motion ? backtrack(motion, px, py, t) : { x: px, y: py };
    const radius = Math.max(1, (1500 + 200 * t) / metresPerPx);
    const r2 = radius * radius;
    let cells = 0;
    let wet = 0;
    let rate = 0;
    const x0 = Math.max(0, Math.floor(p.x - radius));
    const x1 = Math.min(size - 1, Math.ceil(p.x + radius));
    const y0 = Math.max(0, Math.floor(p.y - radius));
    const y1 = Math.min(size - 1, Math.ceil(p.y + radius));
    for (let y = y0; y <= y1; y += 1) {
      for (let x = x0; x <= x1; x += 1) {
        if ((x - p.x) ** 2 + (y - p.y) ** 2 > r2) continue;
        cells += 1;
        const v = idx[y * size + x];
        if (v) {
          wet += 1;
          rate += dbzToInchesPerHour(indexToDbz(v));
        }
      }
    }
    const probability = cells ? wet / cells : 0;
    out.push({
      minute: t,
      probability,
      intensity: wet ? rate / wet : 0,
      // What the chart draws: expected rate, intensity scaled by the chance.
      precipIntensity: wet ? (rate / wet) * Math.min(1, probability * 1.5) : 0,
    });
  }
  return out;
};

// ── Checking ourselves ──────────────────────────────────────────────────────
// Dark Sky's accuracy check: project an older frame forward to "now" and
// compare it with the frame that actually arrived. Reported as the critical
// success index over rain areas (hits / (hits + misses + false alarms)),
// alongside the same score for simply assuming nothing moved.
export const csi = (forecast, actual) => {
  let hits = 0;
  let misses = 0;
  let falses = 0;
  for (let i = 0; i < actual.length; i += 1) {
    const f = forecast[i] > 0;
    const a = actual[i] > 0;
    if (f && a) hits += 1;
    else if (a) misses += 1;
    else if (f) falses += 1;
  }
  const d = hits + misses + falses;
  return d ? hits / d : null;
};

// ── Storm cells ─────────────────────────────────────────────────────────────
// Where to draw motion arrows: connected areas of heavier echo (30+ dBZ),
// split into ~50 km pieces so a long line of storms gets several arrows.
export const stormCells = (idx, size = SIZE, { minDbz = 30, minPixels = 25, piece = 48, max = 80 } = {}) => {
  const thr = Math.ceil((minDbz + 32.5) / 0.5);
  const label = new Int32Array(idx.length).fill(-1);
  const stack = new Int32Array(idx.length);
  const parts = new Map();
  let comp = 0;
  for (let start = 0; start < idx.length; start += 1) {
    if (idx[start] < thr || label[start] !== -1) continue;
    let top = 0;
    stack[top++] = start;
    label[start] = comp;
    while (top) {
      const i = stack[--top];
      const x = i % size;
      const y = (i / size) | 0;
      const key = `${comp}:${Math.floor(x / piece)}:${Math.floor(y / piece)}`;
      const p = parts.get(key) || { sx: 0, sy: 0, n: 0, peak: 0 };
      p.sx += x;
      p.sy += y;
      p.n += 1;
      p.peak = Math.max(p.peak, idx[i]);
      parts.set(key, p);
      const next = [x > 0 ? i - 1 : -1, x < size - 1 ? i + 1 : -1, y > 0 ? i - size : -1, y < size - 1 ? i + size : -1];
      for (const j of next) {
        if (j >= 0 && label[j] === -1 && idx[j] >= thr) {
          label[j] = comp;
          stack[top++] = j;
        }
      }
    }
    comp += 1;
  }
  return [...parts.values()]
    .filter((p) => p.n >= minPixels)
    .sort((a, b) => b.n - a.n)
    .slice(0, max)
    .map((p) => ({ x: p.sx / p.n, y: p.sy / p.n, pixels: p.n, maxDbz: indexToDbz(p.peak) }));
};

// ── Words ───────────────────────────────────────────────────────────────────
const COMPASS = ['north', 'northeast', 'east', 'southeast', 'south', 'southwest', 'west', 'northwest'];
// Pixel motion (x east, y south) → "moving northeast at 31 mph".
export const describeMotion = (mean, metresPerPx) => {
  if (!mean) return null;
  const mph = (Math.hypot(mean.u, mean.v) * metresPerPx * 60) / 1609.344;
  if (mph < 3) return { mph: 0, heading: null, text: 'Precipitation is nearly stationary' };
  const bearing = ((Math.atan2(mean.u, -mean.v) * 180) / Math.PI + 360) % 360;
  const heading = COMPASS[Math.round(bearing / 45) % 8];
  return { mph: Math.round(mph), bearing, heading, text: `Precipitation moving ${heading} at ${Math.round(mph)} mph` };
};

const strength = (inPerHr) => {
  if (inPerHr >= 0.3) return 'heavy';
  if (inPerHr >= 0.08) return 'moderate';
  return 'light';
};

// A Dark Sky style one-liner for the next hour.
export const describeNextHour = (minutes, noun = 'precipitation') => {
  const cap = (w) => `${w[0].toUpperCase()}${w.slice(1)}`;
  const wetAt = (m) => m.probability >= 0.4 && m.intensity > 0;
  const firstWet = minutes.findIndex(wetAt);
  const nowWet = wetAt(minutes[0]);
  const peak = minutes.reduce((p, m) => Math.max(p, m.precipIntensity), 0);
  if (firstWet === -1) {
    const maybe = minutes.some((m) => m.probability >= 0.15);
    return maybe ? `${cap(noun)} nearby on radar, but none expected here in the next hour.` : `No ${noun} on radar for the next hour.`;
  }
  if (nowWet) {
    const dry = minutes.findIndex((m, i) => i > 0 && !wetAt(m) && minutes.slice(i, i + 5).every((n) => !wetAt(n)));
    const kind = strength(minutes[0].intensity);
    if (dry === -1) return `${cap(kind)} ${noun} for the hour${peak >= 0.3 && kind !== 'heavy' ? ', heavy at times' : ''}.`;
    return `${cap(kind)} ${noun} stopping in about ${dry} min.`;
  }
  const kind = strength(minutes[firstWet].intensity);
  return `${cap(kind)} ${noun} starting in about ${firstWet} min${peak >= 0.3 && kind !== 'heavy' ? ', heavy at times' : ''}.`;
};

// ── The whole pipeline ──────────────────────────────────────────────────────
// frames: [{ minutesAgo, idx }] (raw palette indices, any order).
export const nowcast = (frames, px, py, metresPerPx, { horizon = 60, size = SIZE, noun } = {}) => {
  const ordered = [...frames].sort((a, b) => b.minutesAgo - a.minutesAgo).map((f) => ({ ...f, idx: clean(f.idx, size) }));
  const latest = ordered[ordered.length - 1];
  const apart = ordered.length > 1 ? ordered[ordered.length - 2].minutesAgo - latest.minutesAgo : 10;

  // Motion from the three newest frames.
  const recent = ordered.slice(-3).map((f) => f.idx);
  const motion = recent.length > 1 ? estimateMotion(recent, apart, size) : null;

  // Self-check: motion from the frames before T-20, applied to T-20, scored
  // against now.
  let skill = null;
  const back = Math.round(20 / apart);
  if (ordered.length >= back + 3) {
    const base = ordered[ordered.length - 1 - back];
    const earlier = ordered.slice(ordered.length - 3 - back, ordered.length - back).map((f) => f.idx);
    const old = estimateMotion(earlier, apart, size);
    if (old) {
      const projected = advectFrame(old, base.idx, base.minutesAgo - latest.minutesAgo, size);
      const model = csi(projected, latest.idx);
      const persistence = csi(base.idx, latest.idx);
      if (model !== null) skill = { minutes: base.minutesAgo - latest.minutesAgo, model, persistence };
    }
  }

  const minutes = pointForecast(motion, latest.idx, px, py, metresPerPx, horizon, size);
  return {
    motion,
    movement: motion ? describeMotion(motion.mean, metresPerPx) : null,
    minutes,
    summary: describeNextHour(minutes, noun),
    skill,
    cells: motion ? stormCells(latest.idx, size) : [],
    latest: latest.idx,
  };
};
