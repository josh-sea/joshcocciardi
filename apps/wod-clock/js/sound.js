/* WOD Clock: beeps, voice and vibration. */
let ctx = null, out = null;
let opts = { volume: 80, voice: true, buzz: true, loud: false };

export function configure(o) {
  opts = { ...opts, ...o };
  if (out) out.gain.value = level();
  if (navigator.audioSession) {
    // 'playback' ignores the silent switch on iPhone but takes over from music.
    try { navigator.audioSession.type = opts.loud ? 'playback' : 'auto'; } catch { /* older Safari */ }
  }
}
const level = () => (opts.volume / 100) ** 1.5;

/** Browsers only allow sound after a tap, so call this from one. */
export function unlock() {
  try {
    if (!ctx) {
      ctx = new (window.AudioContext || window.webkitAudioContext)();
      const squash = ctx.createDynamicsCompressor();
      out = ctx.createGain();
      out.gain.value = level();
      out.connect(squash).connect(ctx.destination);
    }
    if (ctx.state !== 'running') ctx.resume().catch(() => {});
  } catch { ctx = null; }
}

let primed = false;
export function primeVoice() {
  if (primed || !window.speechSynthesis) return;
  primed = true;
  const u = new SpeechSynthesisUtterance(' ');
  u.volume = 0;
  speechSynthesis.speak(u);
}

// A square wave through a low-pass cuts through gym noise without being shrill.
function tone(freq, start, length, gain = 0.6) {
  if (!ctx || ctx.state !== 'running') return;
  const t = ctx.currentTime + start;
  const o = ctx.createOscillator(), g = ctx.createGain(), f = ctx.createBiquadFilter();
  o.type = 'square'; o.frequency.value = freq;
  f.type = 'lowpass'; f.frequency.value = freq * 3.5;
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(gain, t + 0.008);
  g.gain.setValueAtTime(gain, t + length - 0.03);
  g.gain.linearRampToValueAtTime(0, t + length);
  o.connect(f).connect(g).connect(out);
  o.start(t); o.stop(t + length + 0.02);
}
const buzz = (p) => { if (opts.buzz) navigator.vibrate?.(p); };

export const tick = () => { tone(660, 0, 0.14); buzz(60); };
export const go = () => { tone(1040, 0, 0.65, 0.75); buzz(400); };
export const rest = () => { tone(440, 0, 0.28); tone(330, 0.3, 0.45); buzz([200, 100, 200]); };
export const warn = () => { tone(880, 0, 0.09, 0.4); tone(880, 0.15, 0.09, 0.4); };
export const finish = () => { [0, 0.42, 0.84].forEach((s, i) => tone(784, s, i === 2 ? 1.1 : 0.3, 0.8)); buzz([300, 120, 300, 120, 700]); };

export function say(words, delay = 0) {
  if (!opts.voice || !opts.volume || !words || !window.speechSynthesis) return;
  setTimeout(() => {
    speechSynthesis.cancel(); // a stale call is worse than none
    const u = new SpeechSynthesisUtterance(words);
    u.rate = 1.05; u.volume = Math.min(1, opts.volume / 80);
    speechSynthesis.speak(u);
  }, delay);
}
export const hush = () => window.speechSynthesis?.cancel();
