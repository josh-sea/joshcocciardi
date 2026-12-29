/* Earshot: playing notes, and the live waveform the quiz screen draws. */
import { render } from './synth.js';

let ctx = null, out = null, scope = null, live = [], voice = 'piano', volume = 80;
const cache = new Map();

export function configure(o) {
  if (o.voice) voice = o.voice;
  if (o.volume !== undefined) volume = o.volume;
  if (out) out.gain.value = (volume / 100) ** 1.5;
}

/** Browsers only allow sound after a tap, so call this from one. */
export async function unlock() {
  if (!ctx) {
    // On an iPhone, 'playback' plays even with the silent switch on.
    try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch { /* older Safari */ }
    ctx = new (window.AudioContext || window.webkitAudioContext)();
    out = ctx.createGain();
    scope = ctx.createAnalyser(); scope.fftSize = 2048;
    out.connect(scope); scope.connect(ctx.createDynamicsCompressor()).connect(ctx.destination);
    configure({});
  }
  if (ctx.state !== 'running') await Promise.race([ctx.resume(), new Promise((r) => setTimeout(r, 600))]).catch(() => {});
}

function buffer(m) {
  const key = voice + m;
  if (!cache.has(key)) {
    const data = render(m, voice, ctx.sampleRate), b = ctx.createBuffer(1, data.length, ctx.sampleRate);
    b.copyToChannel(data, 0);
    cache.set(key, b);
  }
  return cache.get(key);
}

export function stop() {
  for (const { src, g } of live) {
    try { g.gain.cancelScheduledValues(ctx.currentTime); g.gain.setTargetAtTime(0, ctx.currentTime, 0.02); src.stop(ctx.currentTime + 0.15); } catch { /* already over */ }
  }
  live = [];
}

/** Plays events from engine.js. Returns how long they last, in ms. */
export function play(events, { keep = false } = {}) {
  if (!ctx) return 0;
  if (!keep) stop();
  const bufs = events.map((e) => buffer(e.m)); // first, so rendering cannot make a note late
  const t0 = ctx.currentTime + 0.06;
  let end = 0;
  events.forEach((e, i) => {
    const src = ctx.createBufferSource(), g = ctx.createGain(), t = t0 + e.t;
    const together = events.filter((x) => x.t === e.t).length;
    const loud = (e.ref ? 0.5 : 0.8) / Math.sqrt(together);
    src.buffer = bufs[i];
    g.gain.setValueAtTime(loud, t);
    g.gain.setValueAtTime(loud, t + e.d);
    g.gain.setTargetAtTime(0, t + e.d, 0.09);
    src.connect(g).connect(out);
    src.start(t); src.stop(t + e.d + 0.6);
    const one = { src, g };
    live.push(one);
    src.onended = () => { live = live.filter((x) => x !== one); };
    end = Math.max(end, e.t + e.d);
  });
  return (end + 0.06) * 1000;
}
export const sounding = () => live.length > 0;

const raw = new Uint8Array(2048);
/** A steady slice of the sound: `count` values from -1 to 1, starting at a rising zero crossing. */
export function wave(count) {
  const pts = new Float32Array(count);
  if (!scope) return pts;
  scope.getByteTimeDomainData(raw);
  const span = 900;
  let at = 0;
  for (let i = 1; i < raw.length - span; i++) if (raw[i - 1] < 128 && raw[i] >= 128) { at = i; break; }
  for (let i = 0; i < count; i++) pts[i] = (raw[at + Math.floor((i / count) * span)] - 128) / 128;
  return pts;
}
