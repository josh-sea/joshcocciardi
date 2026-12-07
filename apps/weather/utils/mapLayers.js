// Everything the weather map draws, apart from the React component itself
// (components/WeatherMap.js): Web Mercator maths, a small tile cache, the
// basemap in light or dark, radar tiles recoloured, projected radar frames for
// whatever is on screen, and the gridded layers (temperature, wind, clouds)
// from Open-Meteo. Web only.
import { TILE, MIN_DBZ, decodeRgba, indexToDbz, backtrack } from './radar';
import { radarLayer, radarTileUrl } from './radarSource';

export const MIN_ZOOM = 4;
export const MAX_ZOOM = 10;

// ── Projection (world pixels at zoom z) ─────────────────────────────────────
export const project = (lat, lon, z) => {
  const n = TILE * 2 ** z;
  const rad = (Math.max(-85, Math.min(85, lat)) * Math.PI) / 180;
  return {
    x: ((lon + 180) / 360) * n,
    y: ((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) * n,
  };
};

export const unproject = (x, y, z) => {
  const n = TILE * 2 ** z;
  const lon = (x / n) * 360 - 180;
  const lat = (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / n))) * 180) / Math.PI;
  return { lat, lon };
};

// Tiles covering a w x h view centred on world pixel (cx, cy), plus `pad`
// extra tiles on every side.
export const tilesFor = (view, w, h, pad = 0) => {
  const ox = view.cx - w / 2;
  const oy = view.cy - h / 2;
  const n = 2 ** view.z;
  const out = [];
  for (let ty = Math.floor(oy / TILE) - pad; ty <= Math.floor((oy + h) / TILE) + pad; ty += 1) {
    if (ty < 0 || ty >= n) continue;
    for (let tx = Math.floor(ox / TILE) - pad; tx <= Math.floor((ox + w) / TILE) + pad; tx += 1) {
      out.push({ x: tx, y: ty, wx: ((tx % n) + n) % n, sx: tx * TILE - ox, sy: ty * TILE - oy });
    }
  }
  return out;
};

// ── Tile cache ──────────────────────────────────────────────────────────────
// get() returns a finished value or undefined; a load that finishes calls
// every listener, which the map uses to redraw.
const ready = new Map();
const pending = new Set();
const listeners = new Set();
export const onTileLoaded = (fn) => {
  listeners.add(fn);
  return () => listeners.delete(fn);
};
const notify = () => listeners.forEach((fn) => fn());

// Least recently used tiles go first, so the ones on screen stay cached.
const get = (key, loader) => {
  if (ready.has(key)) {
    const value = ready.get(key);
    ready.delete(key);
    ready.set(key, value);
    return value;
  }
  if (!pending.has(key)) {
    pending.add(key);
    loader()
      .catch(() => null)
      .then((value) => {
        pending.delete(key);
        ready.set(key, value);
        if (ready.size > 1500) ready.delete(ready.keys().next().value);
        notify();
      });
  }
  return undefined;
};

// A finished tile at another zoom, without starting a load (for stand-ins).
export const peek = (key) => ready.get(key);

const loadImage = (src) =>
  new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });

const tileCanvas = () => {
  const c = document.createElement('canvas');
  c.width = TILE;
  c.height = TILE;
  return c;
};

// ── Basemap ─────────────────────────────────────────────────────────────────
// OpenStreetMap's standard tiles, toned down so the weather reads first:
// "light" is a soft grey map with a hint of colour, "dark" inverts it.
const TONE = {
  light: (d) => {
    for (let i = 0; i < d.length; i += 4) {
      const l = 0.3 * d[i] + 0.59 * d[i + 1] + 0.11 * d[i + 2];
      for (let k = 0; k < 3; k += 1) d[i + k] = 52 + (0.3 * d[i + k] + 0.7 * l) * 0.8;
    }
  },
  dark: (d) => {
    for (let i = 0; i < d.length; i += 4) {
      const v = 255 - (0.3 * d[i] + 0.59 * d[i + 1] + 0.11 * d[i + 2]);
      const g = 16 + v * 0.42;
      d[i] = g * 0.92;
      d[i + 1] = g * 0.97;
      d[i + 2] = g * 1.08;
    }
  },
};

// While a tile loads, the same area cut from a cached tile one zoom out
// (scaled up) or the four from one zoom in (scaled down).
const imageOf = (v) => (v && typeof v.getContext === 'function' ? v : v?.canvas || null);
export const standIn = (kind, z, x, y, draw) => {
  const pc = imageOf(peek(`${kind}:${z - 1}:${x >> 1}:${y >> 1}`));
  if (pc) {
    draw(pc, (x & 1) * 128, (y & 1) * 128, 128, 128, 0, 0, TILE, TILE);
    return;
  }
  for (let k = 0; k < 4; k += 1) {
    const cc = imageOf(peek(`${kind}:${z + 1}:${x * 2 + (k & 1)}:${y * 2 + (k >> 1)}`));
    if (cc) draw(cc, 0, 0, TILE, TILE, (k & 1) * 128, (k >> 1) * 128, 128, 128);
  }
};
export const baseKind = (style) => `base:${style}`;
export const radarKind = (ago, validTime) => `radar:${radarLayer(ago, validTime)}:${ago > 50 ? '' : validTime}`;

export const baseTile = (style, z, x, y) =>
  get(`base:${style}:${z}:${x}:${y}`, async () => {
    const img = await loadImage(`https://tile.openstreetmap.org/${z}/${x}/${y}.png`);
    if (!img) return null;
    const c = tileCanvas();
    const ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(img, 0, 0);
    try {
      const data = ctx.getImageData(0, 0, TILE, TILE);
      TONE[style](data.data);
      ctx.putImageData(data, 0, 0);
    } catch (e) {
      // No CORS on this tile: leave it as it came.
    }
    return c;
  });

// ── Radar ───────────────────────────────────────────────────────────────────
// Blue for light rain, through violet and pink, to orange and yellow in the
// heaviest cores.
export const RADAR_STOPS = [
  [15, [96, 160, 250, 0.5]],
  [22, [70, 125, 240, 0.72]],
  [30, [105, 90, 225, 0.84]],
  [38, [170, 65, 210, 0.92]],
  [45, [232, 58, 150, 0.96]],
  [52, [255, 115, 55, 1]],
  [60, [255, 210, 60, 1]],
  [68, [255, 250, 205, 1]],
];
const lerpStops = (stops, v) => {
  if (v <= stops[0][0]) return stops[0][1];
  for (let k = 0; k < stops.length - 1; k += 1) {
    const [v0, c0] = stops[k];
    const [v1, c1] = stops[k + 1];
    if (v <= v1) {
      const f = (v - v0) / (v1 - v0);
      return c0.map((c, j) => c + (c1[j] - c) * f);
    }
  }
  return stops[stops.length - 1][1];
};
export const RADAR_LUT = (() => {
  const lut = new Uint8ClampedArray(256 * 4);
  for (let i = 1; i < 256; i += 1) {
    const dbz = indexToDbz(i);
    if (dbz < MIN_DBZ) continue;
    const c = lerpStops(RADAR_STOPS, dbz);
    lut.set([c[0], c[1], c[2], c[3] * 255], i * 4);
  }
  return lut;
})();
export const cssColour = (c) => `rgba(${Math.round(c[0])},${Math.round(c[1])},${Math.round(c[2])},${c[3] ?? 1})`;

const paint = (idx, w, h) => {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(w, h);
  for (let i = 0; i < idx.length; i += 1) if (idx[i]) img.data.set(RADAR_LUT.subarray(idx[i] * 4, idx[i] * 4 + 4), i * 4);
  ctx.putImageData(img, 0, 0);
  return c;
};

// A radar tile, decoded (weak returns dropped) and recoloured.
export const radarTile = (ago, validTime, z, x, y) => {
  const layer = radarLayer(ago, validTime);
  return get(`${radarKind(ago, validTime)}:${z}:${x}:${y}`, async () => {
    const img = await loadImage(radarTileUrl(layer, z, x, y));
    if (!img) return { canvas: null, idx: null };
    const c = tileCanvas();
    const ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(img, 0, 0);
    const idx = decodeRgba(ctx.getImageData(0, 0, TILE, TILE).data);
    const minIndex = Math.ceil((MIN_DBZ + 32.5) / 0.5);
    let any = false;
    for (let i = 0; i < idx.length; i += 1) {
      if (idx[i] < minIndex) idx[i] = 0;
      else any = true;
    }
    // Only the newest frame's pixels are needed later (for projections).
    return { canvas: any ? paint(idx, TILE, TILE) : null, idx: any && ago === 0 ? idx : null };
  });
};

// ── Projected radar for the view ────────────────────────────────────────────
// The nowcast's motion field lives on its own zoom-7 mosaic. For any view we
// map each screen point into that mosaic, trace it back `minutes` along the
// motion, and read the newest radar tile at the place it came from. Returns
// a canvas the size of the view, or undefined while tiles are still loading.
const projected = new Map();
export const projectedFrame = ({ view, w, h, radar, minutes }) => {
  const key = `${view.z}:${Math.round(view.cx)}:${Math.round(view.cy)}:${w}x${h}:${radar.validTime}:${minutes}`;
  if (projected.has(key)) return projected.get(key);
  const { motion, } = radar.result;
  const { mosaic } = radar;
  const s = 2 ** (view.z - mosaic.zoom);
  const mx0 = mosaic.tiles[0].x * TILE;
  const my0 = mosaic.tiles[0].y * TILE;
  const ox = view.cx - w / 2;
  const oy = view.cy - h / 2;

  // Displacements on a coarse grid of the screen.
  const step = 16;
  const gw = Math.ceil(w / step) + 2;
  const gh = Math.ceil(h / step) + 2;
  const dx = new Float32Array(gw * gh);
  const dy = new Float32Array(gw * gh);
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (let j = 0; j < gh; j += 1) {
    for (let i = 0; i < gw; i += 1) {
      const X = ox + i * step;
      const Y = oy + j * step;
      let sx = X;
      let sy = Y;
      if (motion) {
        const p = backtrack(motion, X / s - mx0, Y / s - my0, minutes);
        sx = (p.x + mx0) * s;
        sy = (p.y + my0) * s;
      }
      dx[j * gw + i] = sx - X;
      dy[j * gw + i] = sy - Y;
      minX = Math.min(minX, sx);
      minY = Math.min(minY, sy);
      maxX = Math.max(maxX, sx);
      maxY = Math.max(maxY, sy);
    }
  }

  // The newest radar tiles that those source points fall in.
  const n = 2 ** view.z;
  const tiles = new Map();
  let waiting = false;
  for (let ty = Math.floor(minY / TILE); ty <= Math.floor(maxY / TILE); ty += 1) {
    if (ty < 0 || ty >= n) continue;
    for (let tx = Math.floor(minX / TILE); tx <= Math.floor(maxX / TILE); tx += 1) {
      const t = radarTile(0, radar.validTime, view.z, ((tx % n) + n) % n, ty);
      if (t === undefined) waiting = true;
      else tiles.set(`${tx}:${ty}`, t.idx);
    }
  }
  if (waiting) return undefined;

  const out = new Uint8Array(w * h);
  for (let y = 0; y < h; y += 1) {
    const gj = Math.floor(y / step);
    const fy = y / step - gj;
    for (let x = 0; x < w; x += 1) {
      const gi = Math.floor(x / step);
      const fx = x / step - gi;
      const a = gj * gw + gi;
      const ddx = (dx[a] * (1 - fx) + dx[a + 1] * fx) * (1 - fy) + (dx[a + gw] * (1 - fx) + dx[a + gw + 1] * fx) * fy;
      const ddy = (dy[a] * (1 - fx) + dy[a + 1] * fx) * (1 - fy) + (dy[a + gw] * (1 - fx) + dy[a + gw + 1] * fx) * fy;
      const sx = Math.floor(ox + x + ddx);
      const sy = Math.floor(oy + y + ddy);
      const idx = tiles.get(`${Math.floor(sx / TILE)}:${Math.floor(sy / TILE)}`);
      if (idx) {
        const px = ((sx % TILE) + TILE) % TILE;
        const py = ((sy % TILE) + TILE) % TILE;
        out[y * w + x] = idx[py * TILE + px];
      }
    }
  }
  const canvas = paint(out, w, h);
  projected.set(key, canvas);
  if (projected.size > 40) projected.delete(projected.keys().next().value);
  return canvas;
};

// ── Gridded layers (Open-Meteo) ─────────────────────────────────────────────
const TEMP_STOPS = [
  [-10, [92, 44, 140, 0.6]],
  [10, [64, 108, 216, 0.6]],
  [32, [72, 178, 228, 0.6]],
  [50, [104, 200, 110, 0.6]],
  [65, [232, 214, 74, 0.6]],
  [80, [243, 155, 58, 0.62]],
  [95, [216, 70, 48, 0.65]],
  [110, [140, 28, 28, 0.7]],
];
const WIND_STOPS = [
  [0, [150, 200, 230, 0.15]],
  [8, [120, 200, 170, 0.45]],
  [16, [232, 214, 74, 0.55]],
  [25, [243, 155, 58, 0.62]],
  [40, [216, 70, 48, 0.68]],
  [60, [150, 40, 160, 0.72]],
];

export const LAYERS = [
  { id: 'radar', label: 'Precipitation Radar' },
  {
    id: 'temperature',
    label: 'Temperature',
    vars: ['temperature_2m'],
    colour: (v) => lerpStops(TEMP_STOPS, v.temperature_2m),
    text: (v) => `${Math.round(v.temperature_2m)}°`,
    legend: { stops: TEMP_STOPS, unit: '°F' },
  },
  {
    id: 'feels',
    label: 'Feels Like',
    vars: ['apparent_temperature'],
    colour: (v) => lerpStops(TEMP_STOPS, v.apparent_temperature),
    text: (v) => `${Math.round(v.apparent_temperature)}°`,
    legend: { stops: TEMP_STOPS, unit: '°F' },
  },
  {
    id: 'wind',
    label: 'Wind Speed',
    vars: ['wind_speed_10m', 'wind_direction_10m'],
    colour: (v) => lerpStops(WIND_STOPS, v.wind_speed_10m),
    text: (v) => `${Math.round(v.wind_speed_10m)}`,
    arrows: true,
    legend: { stops: WIND_STOPS, unit: 'mph' },
  },
  {
    id: 'clouds',
    label: 'Cloud Cover',
    vars: ['cloud_cover'],
    colour: (v, style) => (style === 'dark' ? [235, 240, 248, (v.cloud_cover / 100) * 0.7] : [92, 104, 122, (v.cloud_cover / 100) * 0.6]),
    text: (v) => `${Math.round(v.cloud_cover)}%`,
    legend: {
      stops: [
        [0, [92, 104, 122, 0]],
        [100, [92, 104, 122, 0.6]],
      ],
      unit: '%',
    },
  },
];
export const layerById = (id) => LAYERS.find((l) => l.id === id) || LAYERS[0];

// Sample points: an even grid across the view (with a margin), as lat/lon.
export const gridPoints = (view, w, h) => {
  const cols = Math.max(5, Math.min(12, Math.round(w / 110)));
  const rows = Math.max(4, Math.min(8, Math.round((cols * h) / w)));
  const ox = view.cx - w / 2;
  const oy = view.cy - h / 2;
  const pts = [];
  for (let j = 0; j < rows; j += 1) {
    for (let i = 0; i < cols; i += 1) {
      const sx = ((i + 0.5) / cols) * w;
      const sy = ((j + 0.5) / rows) * h;
      const { lat, lon } = unproject(ox + sx, oy + sy, view.z);
      pts.push({ lat: Number(lat.toFixed(2)), lon: Number((((lon + 540) % 360) - 180).toFixed(2)), wx: ox + sx, wy: oy + sy });
    }
  }
  return { cols, rows, pts };
};

const VARS = ['temperature_2m', 'apparent_temperature', 'wind_speed_10m', 'wind_direction_10m', 'cloud_cover'];

// Hourly values from 3 hours ago to 24 hours ahead, for every grid point, in
// one request. Resolves to { times: [epoch s], values: [point][hour]{var} }.
export const fetchGrid = async (grid) => {
  const q = new URLSearchParams({
    latitude: grid.pts.map((p) => p.lat).join(','),
    longitude: grid.pts.map((p) => p.lon).join(','),
    hourly: VARS.join(','),
    temperature_unit: 'fahrenheit',
    wind_speed_unit: 'mph',
    past_hours: '3',
    forecast_hours: '25',
    timezone: 'GMT',
  });
  const res = await fetch(`https://api.open-meteo.com/v1/forecast?${q}`);
  if (!res.ok) throw new Error(`open_meteo_${res.status}`);
  const json = await res.json();
  const list = Array.isArray(json) ? json : [json];
  const times = (list[0]?.hourly?.time || []).map((t) => Date.parse(`${t}Z`) / 1000);
  const values = list.map((loc) => times.map((_, k) => Object.fromEntries(VARS.map((v) => [v, loc.hourly?.[v]?.[k] ?? null]))));
  return { times, values };
};

// Paints one hour of a gridded layer: a smooth colour field, plus numbers
// (and wind arrows) at the sample points.
export const drawGrid = (ctx, { layer, grid, data, hour, view, w, h, style }) => {
  const { cols, rows, pts } = grid;
  const field = document.createElement('canvas');
  field.width = cols;
  field.height = rows;
  const fctx = field.getContext('2d');
  const img = fctx.createImageData(cols, rows);
  pts.forEach((p, k) => {
    const v = data.values[k]?.[hour];
    if (!v || v[layer.vars[0]] == null) return;
    const c = layer.colour(v, style);
    img.data.set([c[0], c[1], c[2], (c[3] ?? 1) * 255], k * 4);
  });
  fctx.putImageData(img, 0, 0);
  ctx.save();
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(field, 0, 0, w, h);
  ctx.restore();

  const ox = view.cx - w / 2;
  const oy = view.cy - h / 2;
  const ink = style === 'dark' ? '#f2f4f7' : '#22262b';
  const halo = style === 'dark' ? 'rgba(14,15,18,0.85)' : 'rgba(255,255,255,0.9)';
  ctx.font = '600 13px system-ui, -apple-system, Segoe UI, Roboto, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  pts.forEach((p, k) => {
    const v = data.values[k]?.[hour];
    if (!v || v[layer.vars[0]] == null) return;
    const x = p.wx - ox;
    const y = p.wy - oy;
    if (layer.arrows && v.wind_direction_10m != null) {
      // Pointing where the wind is going, longer when stronger.
      const a = ((v.wind_direction_10m + 180) * Math.PI) / 180;
      const len = 10 + Math.min(26, v.wind_speed_10m);
      drawArrow(ctx, x - (Math.sin(a) * len) / 2, y + 10 + (Math.cos(a) * len) / 2, Math.sin(a) * len, -Math.cos(a) * len, ink, 2);
    }
    const label = layer.text(v);
    ctx.lineWidth = 3;
    ctx.strokeStyle = halo;
    ctx.strokeText(label, x, layer.arrows ? y - 8 : y);
    ctx.fillStyle = ink;
    ctx.fillText(label, x, layer.arrows ? y - 8 : y);
  });
};

export const drawArrow = (ctx, x, y, u, v, colour, width = 2) => {
  const len = Math.hypot(u, v);
  if (len < 3) return;
  const ax = x + u;
  const ay = y + v;
  const ux = u / len;
  const uy = v / len;
  const head = Math.min(7, len * 0.45);
  ctx.strokeStyle = colour;
  ctx.lineWidth = width;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(ax, ay);
  ctx.moveTo(ax - ux * head + uy * head * 0.7, ay - uy * head - ux * head * 0.7);
  ctx.lineTo(ax, ay);
  ctx.lineTo(ax - ux * head - uy * head * 0.7, ay - uy * head + ux * head * 0.7);
  ctx.stroke();
};
