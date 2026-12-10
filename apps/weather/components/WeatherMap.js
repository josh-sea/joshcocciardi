import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { View, Text, TouchableOpacity, ScrollView, StyleSheet } from 'react-native';
import { covers } from '../utils/radar';
import { latestTime } from '../utils/radarSource';
import {
  MIN_ZOOM,
  MAX_ZOOM,
  LAYERS,
  RADAR_STOPS,
  baseTile,
  cssColour,
  drawArrow,
  drawGrid,
  fetchGrid,
  gridPoints,
  layerById,
  onTileLoaded,
  project,
  projectedFrame,
  radarTile,
  tilesFor,
  standIn,
  baseKind,
  radarKind,
} from '../utils/mapLayers';

// The weather map, laid out like the classic one: a toolbar with a layer menu
// and a time menu, step and play buttons, a light/dark switch; a full-width
// map you can drag and zoom; and a timeline underneath.
//
// Radar: NEXRAD for the last two hours, then (when the nowcast is ready) the
// next hour projected along the measured motion, with an arrow on each storm
// cell. Other layers: Open-Meteo's hourly model fields from 3 hours ago to a
// day ahead. Drawn on one <canvas>, so web only.

const PAST = [120, 110, 100, 90, 80, 70, 60, 50, 40, 30, 20, 10, 0];
const FUTURE = [10, 20, 30, 40, 50, 60];
const STYLE_KEY = '@WeatherApp:map_style';

const readStyle = () => {
  try {
    return window.localStorage.getItem(STYLE_KEY) === 'dark' ? 'dark' : 'light';
  } catch (e) {
    return 'light';
  }
};

const fmt = (tz, opts, t) => {
  try {
    return new Intl.DateTimeFormat('en-US', { timeZone: tz, ...opts }).format(new Date(t * 1000));
  } catch (e) {
    return new Intl.DateTimeFormat('en-US', opts).format(new Date(t * 1000));
  }
};
const clock = (t, tz) => fmt(tz, { hour: 'numeric', minute: '2-digit' }, t).replace(' ', '').toLowerCase();
const hourOnly = (t, tz) => fmt(tz, { hour: 'numeric' }, t).replace(' ', '').toLowerCase();
const weekday = (t, tz) => fmt(tz, { weekday: 'short' }, t);

// ── Small pieces ────────────────────────────────────────────────────────────
const Dropdown = ({ label, open, onToggle, items, selected, onSelect, minWidth = 180, accessibilityLabel }) => (
  <View style={[styles.ddWrap, open && styles.ddWrapOpen]}>
    <TouchableOpacity style={styles.dd} onPress={onToggle} accessibilityLabel={accessibilityLabel}>
      <Text style={styles.ddText} numberOfLines={1}>{label}</Text>
      <Text style={styles.ddCaret}>▾</Text>
    </TouchableOpacity>
    {open && (
      <View style={[styles.menu, { minWidth }]}>
        <ScrollView style={styles.menuScroll}>
          {items.map((it) => (
            <TouchableOpacity
              key={it.value}
              style={[styles.menuItem, it.value === selected && styles.menuItemOn]}
              onPress={() => onSelect(it.value)}
            >
              <Text style={[styles.menuText, it.value === selected && styles.menuTextOn, it.muted && styles.menuMuted]}>{it.label}</Text>
            </TouchableOpacity>
          ))}
        </ScrollView>
      </View>
    )}
  </View>
);

const Pill = ({ label, onPress, on, accessibilityLabel, wide }) => (
  <TouchableOpacity style={[styles.pill, on && styles.pillOn, wide && styles.pillWide]} onPress={onPress} accessibilityLabel={accessibilityLabel || label}>
    <Text style={[styles.pillText, on && styles.pillTextOn]}>{label}</Text>
  </TouchableOpacity>
);

const MapButton = ({ label, onPress, accessibilityLabel, dark }) => (
  <TouchableOpacity style={[styles.mapBtn, dark && styles.mapBtnDark]} onPress={onPress} accessibilityLabel={accessibilityLabel}>
    <Text style={[styles.mapBtnText, dark && styles.mapBtnTextDark]}>{label}</Text>
  </TouchableOpacity>
);

const GradientBar = ({ stops, min, max }) => {
  const cells = 32;
  const colourAt = (v) => {
    for (let k = 0; k < stops.length - 1; k += 1) {
      if (v <= stops[k + 1][0]) {
        const f = (v - stops[k][0]) / (stops[k + 1][0] - stops[k][0]);
        return stops[k][1].map((c, j) => c + (stops[k + 1][1][j] - c) * Math.max(0, f));
      }
    }
    return stops[stops.length - 1][1];
  };
  return (
    <View style={styles.gradient}>
      {Array.from({ length: cells }, (_, i) => {
        const c = colourAt(min + ((max - min) * (i + 0.5)) / cells);
        return <View key={i} style={{ flex: 1, backgroundColor: cssColour([c[0], c[1], c[2], Math.min(1, (c[3] ?? 1) + 0.25)]) }} />;
      })}
    </View>
  );
};

// ── The map ─────────────────────────────────────────────────────────────────
const WeatherMap = ({ lat, lon, radar, tz, width }) => {
  const canvasRef = useRef(null);
  const w = Math.max(280, Math.round(width));
  const h = w < 600 ? 380 : Math.min(480, Math.max(400, Math.round(w * 0.36)));

  const inUS = covers(lat, lon);
  const [style, setStyle] = useState(readStyle);
  const [layerId, setLayerId] = useState(inUS ? 'radar' : 'temperature');
  const centre = (z) => {
    const p = project(lat, lon, z);
    return { cx: p.x, cy: p.y, z };
  };
  const [view, setView] = useState(() => centre(7));
  const [frame, setFrame] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [menu, setMenu] = useState(null);
  const [legend, setLegend] = useState(false);
  const [tick, setTick] = useState(0);
  const [validTime, setValidTime] = useState(null);
  const [gridState, setGridState] = useState({ status: 'idle' });
  const drag = useRef(null);
  const viewRef = useRef(view);
  viewRef.current = view;

  const layer = layerById(layerId);
  const home = useCallback((z = 7) => centre(z), [lat, lon]); // eslint-disable-line react-hooks/exhaustive-deps

  // New place: recentre.
  useEffect(() => {
    setView(home(7));
  }, [home]);

  useEffect(() => {
    try {
      window.localStorage.setItem(STYLE_KEY, style);
    } catch (e) {
      // private mode; not worth remembering
    }
  }, [style]);

  // Radar time base: the nowcast's, or ask IEM.
  useEffect(() => {
    if (radar?.validTime) {
      setValidTime(radar.validTime);
      return undefined;
    }
    let live = true;
    latestTime().then((t) => live && setValidTime((v) => v || t));
    return () => {
      live = false;
    };
  }, [radar]);

  // Redraw as tiles arrive (at most once a frame).
  useEffect(() => {
    let raf = null;
    const off = onTileLoaded(() => {
      if (raf == null) raf = requestAnimationFrame(() => {
        raf = null;
        setTick((t) => t + 1);
      });
    });
    return () => {
      off();
      if (raf != null) cancelAnimationFrame(raf);
    };
  }, []);

  // Gridded layers: fetch for the current view, half a second after it stops.
  useEffect(() => {
    if (layer.id === 'radar') return undefined;
    const key = `${view.z}:${Math.round(view.cx / 96)}:${Math.round(view.cy / 96)}:${w}x${h}`;
    if (gridState.key === key && gridState.status !== 'error') return undefined;
    const timer = setTimeout(() => {
      const grid = gridPoints(view, w, h);
      setGridState((s) => ({ ...s, status: 'loading', key }));
      fetchGrid(grid)
        .then((data) => setGridState({ status: 'ready', key, grid, data, z: view.z }))
        .catch((err) => {
          console.warn('Map layer failed', err?.message);
          setGridState((s) => ({ ...s, status: 'error', key }));
        });
    }, 450);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [layer.id, view, w, h]);

  // Frames for the current layer.
  const frames = useMemo(() => {
    if (layer.id === 'radar') {
      if (!validTime) return [];
      const past = PAST.map((ago) => ({ key: `p${ago}`, ago, offset: -ago, time: validTime - ago * 60 }));
      const future = radar?.result ? FUTURE.map((m) => ({ key: `f${m}`, offset: m, time: validTime + m * 60, projected: true })) : [];
      return [...past, ...future];
    }
    if (!gridState.data) return [];
    const now = Date.now() / 1000;
    return gridState.data.times.map((t, i) => ({ key: `h${t}`, hour: i, time: t, offset: Math.round((t - now) / 60) }));
  }, [layer.id, validTime, radar, gridState.data]);

  const nowIndex = useMemo(() => {
    if (!frames.length) return 0;
    if (layer.id === 'radar') return Math.max(0, frames.findIndex((f) => f.offset === 0));
    let best = 0;
    frames.forEach((f, i) => {
      if (f.offset <= 0) best = i;
    });
    return best;
  }, [frames, layer.id]);

  // Switching layer or new data: jump to now.
  const framesKey = `${layer.id}:${frames.length}:${nowIndex}`;
  useEffect(() => {
    setFrame(nowIndex);
  }, [framesKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const current = frames[Math.min(frame, frames.length - 1)];

  // Animation.
  useEffect(() => {
    if (!playing || frames.length < 2) return undefined;
    const pause = frame === nowIndex || frame === frames.length - 1;
    const timer = setTimeout(() => setFrame((f) => (f + 1) % frames.length), pause ? 1200 : layer.id === 'radar' ? 450 : 650);
    return () => clearTimeout(timer);
  }, [playing, frame, frames.length, nowIndex, layer.id]);

  // ── Drawing ───────────────────────────────────────────────────────────────
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }
    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = style === 'dark' ? '#16181c' : '#e9e8e4';
    ctx.fillRect(0, 0, w, h);
    ctx.imageSmoothingEnabled = true;

    const tiles = tilesFor(view, w, h);
    tiles.forEach((t) => {
      const b = baseTile(style, view.z, t.wx, t.y);
      if (b) ctx.drawImage(b, t.sx, t.sy);
      else standIn(baseKind(style), view.z, t.wx, t.y, (img, sx, sy, sw, sh, dx, dy, dw, dh) => ctx.drawImage(img, sx, sy, sw, sh, t.sx + dx, t.sy + dy, dw, dh));
    });

    const ox = view.cx - w / 2;
    const oy = view.cy - h / 2;
    const dragging = !!drag.current?.moved;

    if (layer.id === 'radar' && current && validTime) {
      if (!current.projected) {
        tiles.forEach((t) => {
          const r = radarTile(current.ago, validTime, view.z, t.wx, t.y);
          if (r?.canvas) ctx.drawImage(r.canvas, t.sx, t.sy);
          else if (r === undefined) standIn(radarKind(current.ago, validTime), view.z, t.wx, t.y, (img, sx, sy, sw, sh, dx, dy, dw, dh) => ctx.drawImage(img, sx, sy, sw, sh, t.sx + dx, t.sy + dy, dw, dh));
        });
      } else if (!dragging) {
        const pf = projectedFrame({ view, w, h, radar, minutes: current.offset });
        if (pf) {
          ctx.globalAlpha = 0.9;
          ctx.drawImage(pf, 0, 0, w, h);
          ctx.globalAlpha = 1;
        }
      }
      // Load the other frames in the background so playback is smooth.
      if (!dragging) {
        frames.forEach((f) => {
          if (!f.projected) tiles.forEach((t) => radarTile(f.ago, validTime, view.z, t.wx, t.y));
        });
      }

      // An arrow on each storm cell, carried along with it in time.
      const motion = radar?.result?.motion;
      if (motion && radar.result.cells?.length) {
        const s = 2 ** (view.z - radar.mosaic.zoom);
        const mx0 = radar.mosaic.tiles[0].x * 256;
        const my0 = radar.mosaic.tiles[0].y * 256;
        const ink = style === 'dark' ? 'rgba(255,255,255,0.92)' : 'rgba(20,22,26,0.88)';
        const placed = [];
        radar.result.cells.forEach((c) => {
          const { u, v } = motion.at(c.x, c.y);
          const speed = Math.hypot(u, v);
          if (speed < 0.05) return;
          const x = (c.x + u * current.offset + mx0) * s - ox;
          const y = (c.y + v * current.offset + my0) * s - oy;
          if (x < -20 || y < -20 || x > w + 20 || y > h + 20) return;
          // Biggest cells first; skip any arrow crowding one already drawn.
          if (placed.some((q) => Math.hypot(q.x - x, q.y - y) < 46)) return;
          placed.push({ x, y });
          const len = Math.max(14, Math.min(34, speed * 15 * s));
          drawArrow(ctx, x, y, (u / speed) * len, (v / speed) * len, ink, 2);
        });
      }
    }

    if (layer.id !== 'radar' && gridState.data && gridState.z === view.z && current) {
      drawGrid(ctx, { layer, grid: gridState.grid, data: gridState.data, hour: current.hour, view, w, h, style });
    }

    // The place.
    const p = project(lat, lon, view.z);
    const mx = p.x - ox;
    const my = p.y - oy;
    ctx.beginPath();
    ctx.arc(mx, my, 6.5, 0, Math.PI * 2);
    ctx.fillStyle = style === 'dark' ? '#ffffff' : '#ffffff';
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = style === 'dark' ? '#0e0f12' : '#2b2f36';
    ctx.stroke();
  }, [view, style, layer, current, frames, tick, gridState, w, h, radar, validTime, lat, lon]);

  // ── Interaction ───────────────────────────────────────────────────────────
  const zoomAt = useCallback(
    (dz, sx = w / 2, sy = h / 2) => {
      setView((v) => {
        const z = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, v.z + dz));
        if (z === v.z) return v;
        const f = 2 ** (z - v.z);
        const wx = v.cx - w / 2 + sx;
        const wy = v.cy - h / 2 + sy;
        return { z, cx: wx * f - sx + w / 2, cy: wy * f - sy + h / 2 };
      });
    },
    [w, h],
  );

  // Wheel zoom needs a non-passive listener so the page doesn't scroll too.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return undefined;
    let last = 0;
    let acc = 0;
    const onWheel = (e) => {
      e.preventDefault();
      acc += e.deltaY;
      const now = Date.now();
      if (Math.abs(acc) < 60 || now - last < 280) return;
      const rect = canvas.getBoundingClientRect();
      zoomAt(acc < 0 ? 1 : -1, e.clientX - rect.left, e.clientY - rect.top);
      acc = 0;
      last = now;
    };
    canvas.addEventListener('wheel', onWheel, { passive: false });
    return () => canvas.removeEventListener('wheel', onWheel);
  }, [zoomAt]);

  const pointer = {
    onPointerDown: (e) => {
      e.currentTarget.setPointerCapture?.(e.pointerId);
      drag.current = { x: e.clientX, y: e.clientY, cx: viewRef.current.cx, cy: viewRef.current.cy, moved: false };
      setMenu(null);
    },
    onPointerMove: (e) => {
      const d = drag.current;
      if (!d) return;
      const dx = e.clientX - d.x;
      const dy = e.clientY - d.y;
      if (!d.moved && Math.hypot(dx, dy) < 3) return;
      d.moved = true;
      setView((v) => ({ ...v, cx: d.cx - dx, cy: d.cy - dy }));
    },
    onPointerUp: () => {
      const moved = drag.current?.moved;
      drag.current = null;
      if (moved) setTick((t) => t + 1);
    },
    onDoubleClick: (e) => {
      const rect = e.currentTarget.getBoundingClientRect();
      zoomAt(1, e.clientX - rect.left, e.clientY - rect.top);
    },
  };
  pointer.onPointerCancel = pointer.onPointerUp;

  // ── Labels ────────────────────────────────────────────────────────────────
  const frameLabel = (f, long = false) => {
    if (!f) return '…';
    if (layer.id === 'radar') {
      if (f.offset === 0) return long ? `Now · ${clock(f.time, tz)}` : 'Now';
      if (f.projected) return long ? `+${f.offset} min · projected` : `+${f.offset} min`;
      return clock(f.time, tz);
    }
    const i = frames.indexOf(f);
    if (i === nowIndex) return long ? `Now · ${hourOnly(f.time, tz)}` : 'Now';
    const sameDay = weekday(f.time, tz) === weekday(Date.now() / 1000, tz);
    return sameDay ? hourOnly(f.time, tz) : `${weekday(f.time, tz)} ${hourOnly(f.time, tz)}`;
  };

  const step = (d) => {
    setPlaying(false);
    setFrame((f) => Math.max(0, Math.min(frames.length - 1, f + d)));
  };

  const dark = style === 'dark';
  const legendInfo = layer.id === 'radar'
    ? {
        title: 'Precipitation radar',
        bar: <GradientBar stops={RADAR_STOPS} min={15} max={65} />,
        scale: ['Light', 'Moderate', 'Heavy', 'Extreme'],
        text: 'NOAA NEXRAD reflectivity for the last two hours (US only). Frames after Now are a projection: the newest radar slid along the motion measured from the last 20 minutes. Arrows show where each storm cell is heading.',
      }
    : {
        title: layer.label,
        bar: <GradientBar stops={layer.legend.stops} min={layer.legend.stops[0][0]} max={layer.legend.stops[layer.legend.stops.length - 1][0]} />,
        scale: [`${layer.legend.stops[0][0]}${layer.legend.unit}`, `${layer.legend.stops[layer.legend.stops.length - 1][0]}${layer.legend.unit}`],
        text: 'Hourly model values from Open-Meteo, 3 hours ago to a day ahead, sampled across the map and blended between points.',
      };

  const pct = (i) => (frames.length > 1 ? (i / (frames.length - 1)) * 100 : 0);

  return (
    <View style={[styles.wrap, { width: w }]}>
      {/* Toolbar */}
      <View style={styles.toolbar}>
        <Dropdown
          label={layer.label}
          open={menu === 'layer'}
          onToggle={() => setMenu(menu === 'layer' ? null : 'layer')}
          items={LAYERS.map((l) => ({ value: l.id, label: l.label + (l.id === 'radar' && !inUS ? ' (US only)' : '') }))}
          selected={layer.id}
          onSelect={(id) => {
            setLayerId(id);
            setMenu(null);
            setPlaying(false);
          }}
          minWidth={200}
          accessibilityLabel="Map layer"
        />
        <Dropdown
          label={frameLabel(current, true)}
          open={menu === 'time'}
          onToggle={() => setMenu(menu === 'time' ? null : 'time')}
          items={frames.map((f, i) => ({ value: i, label: frameLabel(f, true), muted: i > nowIndex && layer.id === 'radar' }))}
          selected={frame}
          onSelect={(i) => {
            setFrame(i);
            setPlaying(false);
            setMenu(null);
          }}
          minWidth={190}
          accessibilityLabel="Map time"
        />
        <View style={styles.group}>
          <Pill label="‹" onPress={() => step(-1)} accessibilityLabel="Earlier" />
          <Pill label="Now" wide on={frame === nowIndex} onPress={() => { setPlaying(false); setFrame(nowIndex); }} />
          <Pill label="›" onPress={() => step(1)} accessibilityLabel="Later" />
          <Pill label={playing ? '❚❚' : '▶'} onPress={() => setPlaying((p) => !p)} accessibilityLabel={playing ? 'Pause map' : 'Play map'} />
        </View>
        <View style={styles.spacer} />
        <View style={styles.segment}>
          <TouchableOpacity style={[styles.segBtn, !dark && styles.segBtnOn]} onPress={() => setStyle('light')} accessibilityLabel="Light map">
            <Text style={[styles.segText, !dark && styles.segTextOn]}>Light</Text>
          </TouchableOpacity>
          <TouchableOpacity style={[styles.segBtn, dark && styles.segBtnOn]} onPress={() => setStyle('dark')} accessibilityLabel="Dark map">
            <Text style={[styles.segText, dark && styles.segTextOn]}>Dark</Text>
          </TouchableOpacity>
        </View>
      </View>

      {/* Map */}
      <View style={[styles.mapBox, { width: w, height: h }]}>
        {React.createElement('canvas', {
          ref: canvasRef,
          'aria-label': 'Weather map',
          style: { width: w, height: h, display: 'block', touchAction: 'none', cursor: 'grab' },
          ...pointer,
        })}
        <View style={styles.zoom}>
          <MapButton label="+" onPress={() => zoomAt(1)} accessibilityLabel="Zoom in" dark={dark} />
          <MapButton label="−" onPress={() => zoomAt(-1)} accessibilityLabel="Zoom out" dark={dark} />
          <MapButton label="◎" onPress={() => setView((v) => home(v.z))} accessibilityLabel="Recenter" dark={dark} />
        </View>
        {!!current && (
          <Text style={[styles.badge, dark && styles.badgeDark, current.projected && styles.badgeProjected]}>{frameLabel(current, true)}</Text>
        )}
        {layer.id !== 'radar' && gridState.status === 'loading' && !gridState.data && (
          <Text style={[styles.status, dark && styles.statusDark]}>{`Loading ${layer.label.toLowerCase()}…`}</Text>
        )}
        {layer.id !== 'radar' && gridState.status === 'error' && (
          <Text style={[styles.status, dark && styles.statusDark]}>{`${layer.label} is unavailable right now.`}</Text>
        )}
        {layer.id === 'radar' && !inUS && (
          <Text style={[styles.status, dark && styles.statusDark]}>Radar covers the US only. Try Temperature or Wind.</Text>
        )}
        <Text style={[styles.attrib, dark && styles.attribDark]}>
          {`© OpenStreetMap contributors · ${layer.id === 'radar' ? 'NOAA NEXRAD via IEM' : 'Open-Meteo'}`}
        </Text>
        <View style={styles.info}>
          <MapButton label="i" onPress={() => setLegend((l) => !l)} accessibilityLabel="Map legend" dark={dark} />
        </View>
        {legend && (
          <View style={[styles.legend, dark && styles.legendDark]}>
            <View style={styles.legendHead}>
              <Text style={[styles.legendTitle, dark && styles.legendTitleDark]}>{legendInfo.title}</Text>
              <TouchableOpacity onPress={() => setLegend(false)} accessibilityLabel="Close legend">
                <Text style={[styles.legendClose, dark && styles.legendTitleDark]}>×</Text>
              </TouchableOpacity>
            </View>
            {legendInfo.bar}
            <View style={styles.legendScale}>
              {legendInfo.scale.map((s) => (
                <Text key={s} style={[styles.legendScaleText, dark && styles.legendTextDark]}>{s}</Text>
              ))}
            </View>
            <Text style={[styles.legendText, dark && styles.legendTextDark]}>{legendInfo.text}</Text>
            <Text style={[styles.legendText, dark && styles.legendTextDark]}>Drag to move, scroll or double-click to zoom.</Text>
          </View>
        )}
      </View>

      {/* Timeline */}
      <View style={styles.timelineWrap}>
        <View style={styles.timeline}>
          {frames.map((f, i) => (
            <TouchableOpacity
              key={f.key}
              style={styles.segHit}
              onPress={() => {
                setPlaying(false);
                setFrame(i);
              }}
              accessibilityLabel={frameLabel(f, true)}
            >
              <View style={[styles.tseg, i > nowIndex && styles.tsegFuture, i === nowIndex && styles.tsegNow, i === frame && styles.tsegOn]} />
            </TouchableOpacity>
          ))}
        </View>
        {frames.length > 1 && (
          <View style={styles.scale}>
            <Text style={[styles.scaleText, { left: 0 }]}>{frameLabel(frames[0])}</Text>
            {nowIndex > 0 && nowIndex < frames.length - 1 && (
              <Text style={[styles.scaleText, styles.scaleMid, { left: `${pct(nowIndex)}%` }]}>Now</Text>
            )}
            <Text style={[styles.scaleText, { right: 0 }]}>{frameLabel(frames[frames.length - 1])}</Text>
          </View>
        )}
      </View>
    </View>
  );
};

const INK = '#333';
const styles = StyleSheet.create({
  wrap: { alignSelf: 'center' },
  toolbar: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
    backgroundColor: '#f3f4f5',
    borderTopWidth: 1,
    borderTopColor: '#e1e3e6',
    zIndex: 20,
    position: 'relative',
  },
  ddWrap: { position: 'relative', zIndex: 1 },
  ddWrapOpen: { zIndex: 40 },
  dd: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: '#d5d8dc',
    borderRadius: 4,
    paddingHorizontal: 10,
    height: 32,
    minWidth: 120,
  },
  ddText: { fontSize: 13, fontWeight: '600', color: INK, flexShrink: 1 },
  ddCaret: { fontSize: 11, color: '#666', marginLeft: 8 },
  menu: {
    position: 'absolute',
    top: 34,
    left: 0,
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: '#d5d8dc',
    borderRadius: 4,
    paddingVertical: 4,
    shadowColor: '#000',
    shadowOpacity: 0.15,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
  },
  menuScroll: { maxHeight: 280 },
  menuItem: { paddingHorizontal: 12, paddingVertical: 7 },
  menuItemOn: { backgroundColor: '#eef2f7' },
  menuText: { fontSize: 13, color: INK },
  menuTextOn: { fontWeight: '700' },
  menuMuted: { color: '#8a5fb0' },
  group: { flexDirection: 'row', gap: 4 },
  pill: {
    height: 32,
    minWidth: 32,
    paddingHorizontal: 8,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#d5d8dc',
    backgroundColor: '#fff',
    alignItems: 'center',
    justifyContent: 'center',
  },
  pillWide: { paddingHorizontal: 12 },
  pillOn: { backgroundColor: INK, borderColor: INK },
  pillText: { fontSize: 13, color: INK, fontWeight: '600' },
  pillTextOn: { color: '#fff' },
  spacer: { flex: 1 },
  segment: { flexDirection: 'row', borderWidth: 1, borderColor: '#d5d8dc', borderRadius: 16, overflow: 'hidden', backgroundColor: '#fff' },
  segBtn: { paddingHorizontal: 12, height: 30, justifyContent: 'center' },
  segBtnOn: { backgroundColor: INK },
  segText: { fontSize: 12, color: INK, fontWeight: '600' },
  segTextOn: { color: '#fff' },
  mapBox: { position: 'relative', overflow: 'hidden', backgroundColor: '#e9e8e4', zIndex: 1 },
  zoom: { position: 'absolute', top: 10, left: 10, gap: 6 },
  mapBtn: {
    width: 30,
    height: 30,
    borderRadius: 4,
    backgroundColor: 'rgba(255,255,255,0.95)',
    borderWidth: 1,
    borderColor: '#c9cdd2',
    alignItems: 'center',
    justifyContent: 'center',
  },
  mapBtnDark: { backgroundColor: 'rgba(30,32,37,0.92)', borderColor: '#454a52' },
  mapBtnText: { fontSize: 17, color: INK, fontWeight: '600', lineHeight: 20 },
  mapBtnTextDark: { color: '#f2f4f7' },
  badge: {
    position: 'absolute',
    top: 10,
    right: 10,
    backgroundColor: 'rgba(255,255,255,0.92)',
    color: INK,
    fontSize: 13,
    fontWeight: '600',
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 4,
    overflow: 'hidden',
  },
  badgeDark: { backgroundColor: 'rgba(20,22,26,0.85)', color: '#fff' },
  badgeProjected: { color: '#8a3fbf' },
  status: {
    position: 'absolute',
    top: 54,
    alignSelf: 'center',
    backgroundColor: 'rgba(255,255,255,0.92)',
    color: INK,
    fontSize: 13,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 4,
    overflow: 'hidden',
  },
  statusDark: { backgroundColor: 'rgba(20,22,26,0.85)', color: '#fff' },
  attrib: {
    position: 'absolute',
    bottom: 4,
    left: 8,
    fontSize: 10,
    color: '#555',
    backgroundColor: 'rgba(255,255,255,0.7)',
    paddingHorizontal: 4,
    borderRadius: 2,
  },
  attribDark: { color: '#c3c7cd', backgroundColor: 'rgba(14,15,18,0.6)' },
  info: { position: 'absolute', bottom: 10, right: 10 },
  legend: {
    position: 'absolute',
    bottom: 48,
    right: 10,
    width: 270,
    backgroundColor: 'rgba(255,255,255,0.97)',
    borderRadius: 6,
    padding: 12,
    borderWidth: 1,
    borderColor: '#d5d8dc',
  },
  legendDark: { backgroundColor: 'rgba(24,26,30,0.96)', borderColor: '#3a3f46' },
  legendHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 },
  legendTitle: { fontSize: 14, fontWeight: '700', color: INK },
  legendTitleDark: { color: '#f2f4f7' },
  legendClose: { fontSize: 20, color: INK, paddingHorizontal: 4 },
  gradient: { flexDirection: 'row', height: 10, borderRadius: 5, overflow: 'hidden' },
  legendScale: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 4, marginBottom: 6 },
  legendScaleText: { fontSize: 11, color: '#555' },
  legendText: { fontSize: 12, color: '#444', lineHeight: 17, marginTop: 4 },
  legendTextDark: { color: '#c3c7cd' },
  timelineWrap: { paddingHorizontal: 12, paddingTop: 6, paddingBottom: 4, backgroundColor: '#f3f4f5' },
  timeline: { flexDirection: 'row' },
  segHit: { flex: 1, paddingVertical: 8, paddingHorizontal: 1 },
  tseg: { height: 6, borderRadius: 3, backgroundColor: '#c9ced4' },
  tsegFuture: { backgroundColor: '#dcc6ef' },
  tsegNow: { backgroundColor: '#8f959c' },
  tsegOn: { backgroundColor: INK },
  scale: { height: 16, position: 'relative' },
  scaleText: { position: 'absolute', top: 0, fontSize: 11, color: '#8a8f96' },
  scaleMid: { width: 40, marginLeft: -20, textAlign: 'center' },
});

export default WeatherMap;
