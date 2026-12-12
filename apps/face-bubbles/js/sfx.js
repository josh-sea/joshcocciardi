/* Sounds, made on the spot with Web Audio. No sound files to load.
 *
 * Everything plays to the speaker and also into a recording feed, along
 * with the microphone, so a saved clip has the pops, the countdown and
 * whoever is laughing. The microphone goes only into the recording, never
 * to the speaker, so there is no feedback squeal.
 */

let ctx = null;
let master = null;
let recordDest = null;
let micSource = null;
let muted = false;

/* Must be called from a tap: that is what lets iOS play sound at all. */
export function unlock() {
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = 0.7;
    master.connect(ctx.destination);
    recordDest = ctx.createMediaStreamDestination();
    master.connect(recordDest);
  }
  if (ctx.state === 'suspended') ctx.resume();
  // A silent blip inside the tap finishes the unlock on older iOS.
  const o = ctx.createOscillator(), g = ctx.createGain();
  g.gain.value = 0;
  o.connect(g).connect(ctx.destination);
  o.start(); o.stop(ctx.currentTime + 0.01);
}

export const setMuted = (m) => { muted = m; if (master) master.gain.value = m ? 0 : 0.7; };
export const isMuted = () => muted;

/* Mix the microphone into the recording feed. */
export function attachMic(stream) {
  if (!ctx || !stream || !stream.getAudioTracks().length) return;
  detachMic();
  micSource = ctx.createMediaStreamSource(stream);
  const g = ctx.createGain();
  g.gain.value = 1;
  micSource.connect(g).connect(recordDest);
}

export function detachMic() {
  if (micSource) { try { micSource.disconnect(); } catch {} micSource = null; }
}

/* The audio track a recording should use: sounds plus microphone. */
export const recordTrack = () => (recordDest ? recordDest.stream.getAudioTracks()[0] : null);

function tone({ type = 'sine', from, to = from, dur = 0.15, vol = 0.4, at = 0 }) {
  if (!ctx) return;
  const t0 = ctx.currentTime + at;
  const o = ctx.createOscillator(), g = ctx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(from, t0);
  o.frequency.exponentialRampToValueAtTime(Math.max(20, to), t0 + dur);
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(vol, t0 + 0.008);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  o.connect(g).connect(master);
  o.start(t0);
  o.stop(t0 + dur + 0.02);
}

function noise({ dur = 0.08, vol = 0.3, freq = 2000, q = 1, at = 0 }) {
  if (!ctx) return;
  const t0 = ctx.currentTime + at;
  const len = Math.max(1, Math.floor(ctx.sampleRate * dur));
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
  const src = ctx.createBufferSource();
  src.buffer = buf;
  const f = ctx.createBiquadFilter();
  f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = q;
  const g = ctx.createGain();
  g.gain.value = vol;
  src.connect(f).connect(g).connect(master);
  src.start(t0);
}

/* Each pop in a streak goes a little higher, up a major scale. */
const SCALE = [0, 2, 4, 5, 7, 9, 11, 12, 14, 16, 17, 19];
export function pop(streak = 0) {
  const semi = SCALE[Math.min(streak, SCALE.length - 1)];
  const f = 520 * Math.pow(2, semi / 12);
  noise({ dur: 0.05, vol: 0.35, freq: 3200, q: 0.8 });
  tone({ type: 'sine', from: f * 1.6, to: f, dur: 0.12, vol: 0.35 });
}

export function gold() {
  [0, 4, 7, 12].forEach((s, i) => tone({ type: 'triangle', from: 880 * Math.pow(2, s / 12), dur: 0.18, vol: 0.25, at: i * 0.055 }));
  noise({ dur: 0.12, vol: 0.15, freq: 6000, q: 2 });
}

export function bomb() {
  tone({ type: 'sawtooth', from: 180, to: 50, dur: 0.45, vol: 0.4 });
  noise({ dur: 0.35, vol: 0.45, freq: 300, q: 0.6 });
}

export function spawnGold() { tone({ type: 'sine', from: 1400, to: 1900, dur: 0.1, vol: 0.12 }); }

export function beep(high = false) {
  tone({ type: 'square', from: high ? 1046 : 523, dur: high ? 0.35 : 0.16, vol: 0.18 });
}

export function tick() { tone({ type: 'sine', from: 1200, dur: 0.05, vol: 0.12 }); }

export function horn() {
  tone({ type: 'sawtooth', from: 392, dur: 0.5, vol: 0.18 });
  tone({ type: 'sawtooth', from: 494, dur: 0.5, vol: 0.14 });
  tone({ type: 'sawtooth', from: 587, dur: 0.6, vol: 0.12 });
}

/* ---------------- themed sounds ---------------- */

/* Cookie: a few crunchy bites. */
export function crunch(streak = 0) {
  for (let i = 0; i < 3; i++) noise({ dur: 0.045, vol: 0.4, freq: 1800 + Math.random() * 1600, q: 1.2, at: i * 0.06 });
  const semi = SCALE[Math.min(streak, SCALE.length - 1)];
  tone({ type: 'triangle', from: 440 * Math.pow(2, semi / 12), dur: 0.1, vol: 0.15, at: 0.05 });
}

/* Balloon: a sharp bang. */
export function bang(streak = 0) {
  noise({ dur: 0.12, vol: 0.6, freq: 900, q: 0.5 });
  noise({ dur: 0.05, vol: 0.4, freq: 4000, q: 0.7 });
  const semi = SCALE[Math.min(streak, SCALE.length - 1)];
  tone({ type: 'sine', from: 300 * Math.pow(2, semi / 12), to: 120, dur: 0.12, vol: 0.25 });
}

/* Star: a little chime that climbs with a streak. */
export function chime(streak = 0) {
  const semi = SCALE[Math.min(streak, SCALE.length - 1)];
  const f = 784 * Math.pow(2, semi / 12);
  tone({ type: 'sine', from: f, dur: 0.35, vol: 0.25 });
  tone({ type: 'sine', from: f * 2, dur: 0.25, vol: 0.1, at: 0.03 });
}

/* Coal: blech. */
export function blech() {
  tone({ type: 'sawtooth', from: 220, to: 110, dur: 0.35, vol: 0.3 });
  tone({ type: 'square', from: 160, to: 90, dur: 0.35, vol: 0.12, at: 0.05 });
}

/* Cactus: ouch, a wobbly boing. */
export function boing() {
  tone({ type: 'triangle', from: 600, to: 150, dur: 0.4, vol: 0.35 });
  tone({ type: 'sine', from: 900, to: 200, dur: 0.3, vol: 0.15, at: 0.05 });
}

/* Storm cloud: a rumble. */
export function thunder() {
  noise({ dur: 0.6, vol: 0.55, freq: 120, q: 0.4 });
  noise({ dur: 0.15, vol: 0.35, freq: 2500, q: 0.6 });
}

/* The right sound for grabbing something in a theme. */
export function grab(theme, kind, streak) {
  if (kind === 'bomb') {
    if (theme === 'elf') return blech();
    if (theme === 'rhino') return boing();
    if (theme === 'unicorn') return thunder();
    return bomb();
  }
  if (kind === 'gold') return gold();
  if (theme === 'elf') return crunch(streak);
  if (theme === 'rhino') return bang(streak);
  if (theme === 'unicorn') return chime(streak);
  return pop(streak);
}
