/* Sounds, made on the spot with Web Audio. No sound files to load. */

let ctx = null;
let master = null;
let muted = false;

/* Must be called from a tap: that is what lets iOS play sound at all. */
export function unlock() {
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = muted ? 0 : 0.7;
    master.connect(ctx.destination);
  }
  if (ctx.state === 'suspended') ctx.resume();
}

export const setMuted = (m) => { muted = m; if (master) master.gain.value = m ? 0 : 0.7; };
export const isMuted = () => muted;

function tone({ type = 'sine', from, to = from, dur = 0.15, vol = 0.4, at = 0 }) {
  if (!ctx) return;
  const t0 = ctx.currentTime + at;
  const o = ctx.createOscillator(), g = ctx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(from, t0);
  o.frequency.exponentialRampToValueAtTime(Math.max(20, to), t0 + dur);
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(vol, t0 + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  o.connect(g).connect(master);
  o.start(t0);
  o.stop(t0 + dur + 0.02);
}

function noise({ dur = 0.08, vol = 0.3, freq = 2000, q = 1, at = 0, type = 'bandpass' }) {
  if (!ctx) return;
  const t0 = ctx.currentTime + at;
  const len = Math.max(1, Math.floor(ctx.sampleRate * dur));
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
  const src = ctx.createBufferSource();
  src.buffer = buf;
  const f = ctx.createBiquadFilter();
  f.type = type; f.frequency.value = freq; f.Q.value = q;
  const g = ctx.createGain();
  g.gain.value = vol;
  src.connect(f).connect(g).connect(master);
  src.start(t0);
}

/* A footstep thud, a touch lower on alternate feet. */
let foot = 0;
export function step() {
  foot ^= 1;
  noise({ dur: 0.09, vol: 0.35, freq: foot ? 140 : 110, q: 0.7, type: 'lowpass' });
}

/* The transformation: a rising growl into a roar. */
export function roar() {
  tone({ type: 'sawtooth', from: 55, to: 110, dur: 1.2, vol: 0.35 });
  tone({ type: 'sawtooth', from: 82, to: 150, dur: 1.2, vol: 0.2, at: 0.05 });
  noise({ dur: 1.4, vol: 0.5, freq: 380, q: 0.5 });
  noise({ dur: 0.9, vol: 0.4, freq: 900, q: 0.7, at: 0.5 });
  tone({ type: 'square', from: 140, to: 60, dur: 0.7, vol: 0.18, at: 0.9 });
}

export function smash(kind = 'crate') {
  const f = kind === 'robot' ? 900 : kind === 'car' ? 500 : 300;
  noise({ dur: 0.25, vol: 0.7, freq: f, q: 0.5 });
  noise({ dur: 0.12, vol: 0.4, freq: 3500, q: 0.8, at: 0.03 });
  tone({ type: 'square', from: 180, to: 50, dur: 0.25, vol: 0.25 });
  if (kind === 'robot') tone({ type: 'sine', from: 1200, to: 300, dur: 0.3, vol: 0.12, at: 0.05 });
  if (kind === 'car') [0, 0.06, 0.12].forEach((at) => noise({ dur: 0.05, vol: 0.3, freq: 5000, q: 2, at }));
}

export function whoosh() { noise({ dur: 0.18, vol: 0.25, freq: 1200, q: 0.6 }); }

export function hit() {
  tone({ type: 'sawtooth', from: 200, to: 40, dur: 0.5, vol: 0.4 });
  noise({ dur: 0.4, vol: 0.6, freq: 160, q: 0.5 });
}

export function clear() { tone({ type: 'triangle', from: 660, to: 990, dur: 0.12, vol: 0.18 }); }

export function beep(high = false) { tone({ type: 'square', from: high ? 1046 : 523, dur: high ? 0.35 : 0.16, vol: 0.18 }); }

export function over() {
  [392, 330, 262, 196].forEach((f, i) => tone({ type: 'triangle', from: f, dur: 0.3, vol: 0.25, at: i * 0.18 }));
}
