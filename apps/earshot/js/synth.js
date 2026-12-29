/* Earshot: one struck, plucked or blown note as samples. Pure, so it can be tested. */
export const VOICES = {
  piano: { name: 'Piano', parts: 14, amp: (k) => k ** -1.25 * (k % 7 ? 1 : 0.3), ring: 2.4, damp: 0.38, attack: 0.004, stretch: 0.0003 },
  guitar: { name: 'Guitar', parts: 16, amp: (k) => Math.abs(Math.sin(k * Math.PI * 0.19)) / k ** 0.95, ring: 1.5, damp: 0.5, attack: 0.002, stretch: 0.00005 },
  flute: { name: 'Flute', parts: 4, amp: (k) => [1, 0.35, 0.12, 0.04][k - 1], ring: 0, damp: 0, attack: 0.05, stretch: 0 },
};
export const freq = (midi) => 440 * 2 ** ((midi - 69) / 12);

export function render(midi, voice = 'piano', rate = 44100, secs = 3) {
  const v = VOICES[voice] || VOICES.piano, f0 = freq(midi), out = new Float32Array(Math.round(rate * secs));
  let total = 0;
  for (let k = 1; k <= v.parts; k++) {
    const f = f0 * k * Math.sqrt((1 + v.stretch * k * k) / (1 + v.stretch));
    if (f > rate * 0.4 || f > 9000) break;
    const a = v.amp(k), ring = v.ring && (v.ring * 2 ** ((60 - midi) / 30)) / (1 + v.damp * (k - 1));
    total += a;
    // A two-term recurrence is far quicker than a sine per sample.
    const w = (2 * Math.PI * f) / rate, c = 2 * Math.cos(w), fall = ring ? Math.exp(-1 / (ring * rate)) : 1;
    let s1 = 0, s2 = -Math.sin(w), env = a;
    for (let i = 0; i < out.length; i++) {
      out[i] += s1 * env; env *= fall;
      const s = c * s1 - s2; s2 = s1; s1 = s;
    }
  }
  const attack = v.attack * rate, tail = 0.05 * rate;
  for (let i = 0; i < out.length; i++) out[i] *= (Math.min(1, i / attack) * Math.min(1, (out.length - i) / tail)) / total;
  return out;
}
