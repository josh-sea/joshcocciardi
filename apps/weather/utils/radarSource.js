// Browser side of the radar: fetch the NEXRAD composite tiles around a place
// for the last 50 minutes, decode them to reflectivity, run the nowcast, and
// build the projected frames for the next hour. Web only (needs <canvas>).
import { Platform } from 'react-native';
import { SIZE, TILE, ZOOM, covers, decodeRgba, mosaicFor, nowcast, advectFrame, clean } from './radar';

const IEM = 'https://mesonet.agron.iastate.edu';
export const PAST = [50, 40, 30, 20, 10, 0];
export const FUTURE = [10, 20, 30, 40, 50, 60];

export const radarSupported = (lat, lon) => Platform.OS === 'web' && typeof document !== 'undefined' && covers(lat, lon);

const layer = (ago) => `nexrad-n0q-900913${ago ? `-m${String(ago).padStart(2, '0')}m` : ''}`;
export const radarTileUrl = (ago, z, x, y) => `${IEM}/cache/tile.py/1.0.0/${layer(ago)}/${z}/${x}/${y}.png`;

const loadImage = (src) =>
  new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });

// One frame: the 3x3 tiles drawn into a canvas, read back as pixels.
const loadFrame = async (mosaic, ago) => {
  const canvas = document.createElement('canvas');
  canvas.width = SIZE;
  canvas.height = SIZE;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const imgs = await Promise.all(mosaic.tiles.map((t) => loadImage(radarTileUrl(ago, mosaic.zoom, t.x, t.y))));
  if (imgs.every((i) => !i)) return null;
  imgs.forEach((img, k) => {
    const t = mosaic.tiles[k];
    if (img) ctx.drawImage(img, t.col * TILE, t.row * TILE);
  });
  return decodeRgba(ctx.getImageData(0, 0, SIZE, SIZE).data);
};

// When the newest composite was made (UTC seconds), or null.
const latestTime = async () => {
  try {
    const res = await fetch(`${IEM}/data/gis/images/4326/USCOMP/n0q_0.json`, { cache: 'no-store' });
    const json = await res.json();
    const t = Date.parse(json?.meta?.valid);
    return Number.isFinite(t) ? t / 1000 : null;
  } catch (e) {
    return null;
  }
};

const yieldToBrowser = () => new Promise((r) => setTimeout(r, 0));

export const loadRadar = async (lat, lon, { noun } = {}) => {
  const mosaic = mosaicFor(lat, lon, ZOOM);
  const [validTime, ...raw] = await Promise.all([latestTime(), ...PAST.map((ago) => loadFrame(mosaic, ago))]);
  if (!raw[raw.length - 1]) throw new Error('radar_unavailable');
  const frames = PAST.map((ago, i) => ({ minutesAgo: ago, idx: raw[i] })).filter((f) => f.idx);

  await yieldToBrowser();
  const result = nowcast(frames, mosaic.px, mosaic.py, mosaic.metresPerPx, { noun });
  await yieldToBrowser();
  const future = FUTURE.map((m) => ({ minutesAhead: m, idx: advectFrame(result.motion, result.latest, m) }));

  return {
    mosaic,
    validTime: validTime || Math.floor(Date.now() / 1000 / 300) * 300,
    past: frames.map((f) => ({ minutesAgo: f.minutesAgo, idx: clean(f.idx) })),
    future,
    result,
  };
};
