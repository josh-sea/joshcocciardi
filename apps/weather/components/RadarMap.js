import React, { useEffect, useMemo, useRef, useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { SIZE, TILE, indexToDbz } from '../utils/radar';

// The radar map: the last 50 minutes of NEXRAD reflectivity, then the next
// hour projected along the measured motion, on a dark basemap. Drawn on one
// <canvas> (web only), 512 mosaic pixels across (~470 km), centred on the
// place, at 2x for sharp screens.
//
// The basemap is OpenStreetMap's standard tiles (no key; one load of 9 tiles
// per place, per their tile usage policy), turned dark in the canvas.

const VIEW = 512;
const SCALE = 2;
const OSM = 'https://tile.openstreetmap.org';

// Reflectivity → colour: blues for light rain through violet to hot pink and
// near-white in the strongest cores.
const STOPS = [
  [15, [40, 90, 255, 0.35]],
  [20, [50, 115, 255, 0.55]],
  [30, [75, 145, 255, 0.78]],
  [38, [125, 95, 255, 0.88]],
  [45, [200, 60, 255, 0.94]],
  [52, [255, 50, 200, 1]],
  [60, [255, 125, 220, 1]],
  [68, [255, 232, 250, 1]],
];
const LUT = (() => {
  const lut = new Uint8ClampedArray(256 * 4);
  for (let i = 1; i < 256; i += 1) {
    const dbz = indexToDbz(i);
    if (dbz < STOPS[0][0]) continue;
    let k = 0;
    while (k < STOPS.length - 2 && dbz > STOPS[k + 1][0]) k += 1;
    const [d0, c0] = STOPS[k];
    const [d1, c1] = STOPS[k + 1];
    const f = Math.max(0, Math.min(1, (dbz - d0) / (d1 - d0)));
    const c = c0.map((v, j) => v + (c1[j] - v) * f);
    lut.set([c[0], c[1], c[2], c[3] * 255], i * 4);
  }
  return lut;
})();

const loadImage = (src) =>
  new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });

// OSM tiles for the whole mosaic, inverted to a dark grey-blue: land goes
// near black, water a little lighter, labels and borders light.
const drawBasemap = async (mosaic) => {
  const canvas = document.createElement('canvas');
  canvas.width = SIZE;
  canvas.height = SIZE;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.fillStyle = '#16181c';
  ctx.fillRect(0, 0, SIZE, SIZE);
  const imgs = await Promise.all(mosaic.tiles.map((t) => loadImage(`${OSM}/${mosaic.zoom}/${t.x}/${t.y}.png`)));
  imgs.forEach((img, k) => {
    const t = mosaic.tiles[k];
    if (img) ctx.drawImage(img, t.col * TILE, t.row * TILE);
  });
  try {
    const img = ctx.getImageData(0, 0, SIZE, SIZE);
    const d = img.data;
    for (let i = 0; i < d.length; i += 4) {
      const v = 255 - (0.3 * d[i] + 0.59 * d[i + 1] + 0.11 * d[i + 2]);
      const g = 16 + v * 0.42;
      d[i] = g * 0.92;
      d[i + 1] = g * 0.97;
      d[i + 2] = g * 1.08;
    }
    ctx.putImageData(img, 0, 0);
  } catch (e) {
    // A tile without CORS taints the canvas; leave it undarkened.
  }
  return canvas;
};

const frameCanvas = (idx) => {
  const canvas = document.createElement('canvas');
  canvas.width = SIZE;
  canvas.height = SIZE;
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(SIZE, SIZE);
  for (let i = 0; i < idx.length; i += 1) {
    const v = idx[i];
    if (v) img.data.set(LUT.subarray(v * 4, v * 4 + 4), i * 4);
  }
  ctx.putImageData(img, 0, 0);
  return canvas;
};

const arrow = (ctx, x, y, u, v, colour, width) => {
  const len = Math.hypot(u, v);
  if (len < 4) return;
  const ax = x + u;
  const ay = y + v;
  const ux = u / len;
  const uy = v / len;
  ctx.strokeStyle = colour;
  ctx.lineWidth = width;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(ax, ay);
  ctx.moveTo(ax, ay);
  ctx.lineTo(ax - ux * 9 + uy * 6, ay - uy * 9 - ux * 6);
  ctx.moveTo(ax, ay);
  ctx.lineTo(ax - ux * 9 - uy * 6, ay - uy * 9 + ux * 6);
  ctx.stroke();
};

const clock = (t, tz) => {
  try {
    return new Intl.DateTimeFormat('en-US', { timeZone: tz, hour: 'numeric', minute: '2-digit' })
      .format(new Date(t * 1000))
      .replace(' ', '')
      .toLowerCase();
  } catch (e) {
    return '';
  }
};

const RadarMap = ({ radar, width, tz }) => {
  const canvasRef = useRef(null);
  const [layers, setLayers] = useState(null);
  const [frame, setFrame] = useState(5);
  const [playing, setPlaying] = useState(true);

  const { mosaic, past, future, result, validTime } = radar;
  const frames = useMemo(
    () => [
      ...past.map((f) => ({ key: `p${f.minutesAgo}`, offset: -f.minutesAgo, idx: f.idx })),
      ...future.map((f) => ({ key: `f${f.minutesAhead}`, offset: f.minutesAhead, idx: f.idx })),
    ],
    [past, future],
  );
  const nowIndex = frames.findIndex((f) => f.offset === 0);

  // Basemaps and coloured frames, built once per radar load.
  useEffect(() => {
    let live = true;
    setLayers(null);
    drawBasemap(mosaic).then((base) => {
      if (!live) return;
      setLayers({ base, frames: frames.map((f) => frameCanvas(f.idx)) });
      setFrame(nowIndex);
    });
    return () => {
      live = false;
    };
  }, [mosaic, frames, nowIndex]);

  // Animation: loop through the frames, pausing a beat on "now" and at the end.
  useEffect(() => {
    if (!playing || !layers) return undefined;
    const hold = frame === nowIndex || frame === frames.length - 1 ? 1300 : 550;
    const timer = setTimeout(() => setFrame((f) => (f + 1) % frames.length), hold);
    return () => clearTimeout(timer);
  }, [playing, layers, frame, frames.length, nowIndex]);

  // Draw.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !layers) return;
    const ctx = canvas.getContext('2d');
    const ox = Math.max(0, Math.min(SIZE - VIEW, mosaic.px - VIEW / 2));
    const oy = Math.max(0, Math.min(SIZE - VIEW, mosaic.py - VIEW / 2));
    const W = VIEW * SCALE;
    ctx.fillStyle = '#0e0f12';
    ctx.fillRect(0, 0, W, W);
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(layers.base, ox, oy, VIEW, VIEW, 0, 0, W, W);
    ctx.globalAlpha = frames[frame].offset > 0 ? 0.85 : 1;
    ctx.drawImage(layers.frames[frame], ox, oy, VIEW, VIEW, 0, 0, W, W);
    ctx.globalAlpha = 1;

    // Motion field, sparsely: where rain near each arrow will be in 20
    // minutes. Only near places the motion was actually measured.
    if (result.motion) {
      const gap = VIEW / 6;
      for (let gy = gap / 2; gy < VIEW; gy += gap) {
        for (let gx = gap / 2; gx < VIEW; gx += gap) {
          const x = ox + gx;
          const y = oy + gy;
          if (!result.motion.blocks.some((b) => Math.hypot(b.x - x, b.y - y) < 70)) continue;
          const { u, v } = result.motion.at(x, y);
          arrow(ctx, gx * SCALE, gy * SCALE, u * 20 * SCALE, v * 20 * SCALE, 'rgba(255,255,255,0.45)', 2.5);
        }
      }
    }

    // The place.
    const mx = (mosaic.px - ox) * SCALE;
    const my = (mosaic.py - oy) * SCALE;
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = '#0e0f12';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(mx, my, 9, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }, [layers, frame, frames, mosaic, result]);

  const current = frames[frame] || frames[nowIndex];
  const label = !current
    ? ''
    : current.offset === 0
      ? `Now · ${clock(validTime, tz)}`
      : current.offset < 0
        ? clock(validTime + current.offset * 60, tz)
        : `+${current.offset} min · projected`;

  return (
    <View style={[styles.wrap, { width }]}>
      <View style={[styles.mapBox, { width, height: width }]}>
        {React.createElement('canvas', {
          ref: canvasRef,
          width: VIEW * SCALE,
          height: VIEW * SCALE,
          'aria-label': 'Radar map',
          style: { width, height: width, display: 'block' },
        })}
        {!layers && <Text style={styles.loading}>Loading map…</Text>}
        <Text style={[styles.badge, current?.offset > 0 && styles.badgeFuture]}>{label}</Text>
      </View>
      <View style={styles.controls}>
        <TouchableOpacity
          style={styles.play}
          onPress={() => setPlaying((p) => !p)}
          accessibilityLabel={playing ? 'Pause radar' : 'Play radar'}
        >
          <Text style={styles.playText}>{playing ? '❚❚' : '▶'}</Text>
        </TouchableOpacity>
        <View style={styles.timeline}>
          {frames.map((f, i) => (
            <TouchableOpacity
              key={f.key}
              style={styles.segHit}
              onPress={() => {
                setPlaying(false);
                setFrame(i);
              }}
              accessibilityLabel={f.offset === 0 ? 'Now' : f.offset < 0 ? `${-f.offset} minutes ago` : `${f.offset} minutes ahead`}
            >
              <View style={[styles.seg, f.offset > 0 && styles.segFuture, i === frame && styles.segOn]} />
            </TouchableOpacity>
          ))}
        </View>
      </View>
      <View style={styles.scale}>
        <Text style={styles.scaleText}>-50 min</Text>
        <Text style={styles.scaleText}>Now</Text>
        <Text style={styles.scaleText}>+60 min</Text>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  wrap: { alignSelf: 'center' },
  mapBox: { borderRadius: 10, overflow: 'hidden', backgroundColor: '#0e0f12', position: 'relative' },
  loading: { position: 'absolute', top: '48%', width: '100%', textAlign: 'center', color: '#9aa0a8', fontSize: 13 },
  badge: {
    position: 'absolute',
    top: 10,
    left: 10,
    backgroundColor: 'rgba(14,15,18,0.75)',
    color: '#fff',
    fontSize: 13,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
    overflow: 'hidden',
  },
  badgeFuture: { color: '#e9b8ff' },
  controls: { flexDirection: 'row', alignItems: 'center', marginTop: 10 },
  play: { width: 34, height: 34, borderRadius: 17, backgroundColor: '#333', alignItems: 'center', justifyContent: 'center', marginRight: 10 },
  playText: { color: '#fff', fontSize: 12 },
  timeline: { flex: 1, flexDirection: 'row' },
  segHit: { flex: 1, paddingVertical: 10, paddingHorizontal: 1 },
  seg: { height: 6, borderRadius: 3, backgroundColor: '#c9ced4' },
  segFuture: { backgroundColor: '#dcc6ef' },
  segOn: { backgroundColor: '#333' },
  scale: { flexDirection: 'row', justifyContent: 'space-between', marginLeft: 44 },
  scaleText: { fontSize: 11, color: '#8a8f96' },
});

export default RadarMap;
