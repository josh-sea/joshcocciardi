/* Themes: what you wear, what you chase, and what you chase it with.
 * Pure: no DOM, so the geometry is tested in node.
 *
 *   classic  bubbles, popped with your whole face
 *   elf      an elf hat and ears; open your mouth to eat cookies
 *   rhino    a rhino horn on your nose; pop balloons with the tip
 *   unicorn  a horn on your forehead; pop stars with the tip
 *
 * Every theme uses the same round underneath (game.js): one plain target
 * always out, a gold one now and then, a bad one to avoid. Only the look
 * and the part of you that counts change.
 *
 * Costume themes need the face mesh (478 points), which knows where your
 * mouth, nose and forehead are and how your head is tilted. A face from the
 * mesh, in view space (mirrored the way you see it), looks like:
 *   { x, y, r,               centre of the head and ring size, as in game.js
 *     w,                     face width, in short-side units
 *     roll,                  head tilt in radians (0 upright, + clockwise)
 *     top, nose, mouth,      points as frame fractions { x, y }
 *     earL, earR, cheekL, cheekR,
 *     mouthOpen, mouthW }    open-ness (lip gap / mouth width), mouth width
 */

export const THEMES = {
  classic: {
    id: 'classic', name: 'Bubbles', emoji: '🫧', hit: 'face', mesh: false,
    items: { bubble: 'bubble', gold: 'gold bubble', bomb: 'bomb' },
    plural: { bubble: 'bubbles', gold: 'gold', bomb: 'bombs' },
    blurb: 'Pop bubbles with your face',
    countdown: 'Find the bubbles with your face',
  },
  elf: {
    id: 'elf', name: 'Elf Snack', emoji: '🧝', hit: 'mouth', mesh: true,
    items: { bubble: 'cookie', gold: 'candy cane', bomb: 'coal' },
    plural: { bubble: 'cookies', gold: 'candy canes', bomb: 'coal' },
    blurb: 'Open wide and eat the cookies',
    countdown: 'Open your mouth to eat the cookies!',
  },
  rhino: {
    id: 'rhino', name: 'Rhino', emoji: '🦏', hit: 'horn', mesh: true,
    items: { bubble: 'balloon', gold: 'gold balloon', bomb: 'cactus' },
    plural: { bubble: 'balloons', gold: 'gold balloons', bomb: 'cactuses' },
    blurb: 'Pop balloons with your horn',
    countdown: 'Pop the balloons with the tip of your horn!',
  },
  unicorn: {
    id: 'unicorn', name: 'Unicorn', emoji: '🦄', hit: 'horn', mesh: true,
    items: { bubble: 'star', gold: 'rainbow star', bomb: 'storm cloud' },
    plural: { bubble: 'stars', gold: 'rainbow stars', bomb: 'storm clouds' },
    blurb: 'Pop stars with your horn',
    countdown: 'Reach up and pop the stars with your horn!',
  },
};

export const THEME_IDS = Object.keys(THEMES);
export const themeOf = (id) => THEMES[id] || THEMES.classic;

/* A mouth counts as open when the gap between the lips is at least this
 * share of the mouth's width. A relaxed closed mouth is under 0.1, a
 * proper "aaah" is 0.4 and more. */
export const MOUTH_OPEN = 0.22;

export const HORN_REACH = 0.035;

/* ---------------- geometry in short-side units ---------------- */

const toU = (p, fw, fh) => ({ x: p.x * fw, y: p.y * fh });
const fromU = (u, fw, fh) => ({ x: u.x / fw, y: u.y / fh });

/* Up out of the top of the head, and to the head's right, as unit vectors
 * in short-side space. With the head upright, up is (0, -1). */
export const upOf = (roll) => ({ x: Math.sin(roll), y: -Math.cos(roll) });
export const rightOf = (roll) => ({ x: Math.cos(roll), y: Math.sin(roll) });

/* Where along the face the nose sits, -1 (turned fully to the viewer's
 * left) to +1. Used to swing a rhino horn the way the head is turned. */
export function turn(face) {
  if (!face.earL || !face.earR || !face.nose) return 0;
  const l = face.earL.x, r = face.earR.x;
  const span = r - l;
  if (Math.abs(span) < 1e-6) return 0;
  return Math.max(-1, Math.min(1, ((face.nose.x - l) / span) * 2 - 1));
}

/**
 * Horn base and tip for a horned theme, as frame fractions.
 * Rhino: from the nose, curving up and swinging the way the head turns.
 * Unicorn: from the top of the forehead, straight up past the hairline.
 */
export function horn(theme, face, fw, fh) {
  const up = upOf(face.roll || 0), right = rightOf(face.roll || 0);
  if (theme === 'rhino') {
    const base = toU(face.nose, fw, fh);
    const t = turn(face);
    const len = face.w * 0.85;
    const tip = {
      x: base.x + up.x * len + right.x * t * face.w * 0.35,
      y: base.y + up.y * len + right.y * t * face.w * 0.35,
    };
    return { base: fromU(base, fw, fh), tip: fromU(tip, fw, fh), len };
  }
  const top = toU(face.top, fw, fh);
  const base = { x: top.x + up.x * face.w * 0.04, y: top.y + up.y * face.w * 0.04 };
  const len = face.w * 0.85;
  const tip = { x: base.x + up.x * len, y: base.y + up.y * len };
  return { base: fromU(base, fw, fh), tip: fromU(tip, fw, fh), len };
}

export const mouthIsOpen = (face) => (face.mouthOpen || 0) >= MOUTH_OPEN;

/**
 * The points that can grab targets this frame, for game.step: each is
 * { x, y, r, reach } where reach is how far past a target's edge it still
 * counts (game.touches uses reach when given).
 */
export function hitters(themeId, faces, fw, fh) {
  const theme = themeOf(themeId);
  const out = [];
  for (const f of faces) {
    if (theme.hit === 'face') { out.push(f); continue; }
    if (!f.w) continue; // a ring without mesh points cannot wear a costume
    if (theme.hit === 'mouth') {
      if (mouthIsOpen(f) && f.mouth) out.push({ id: f.id, x: f.mouth.x, y: f.mouth.y, r: f.mouthW, reach: f.mouthW * 0.6 });
    } else if (theme.hit === 'horn') {
      const h = horn(theme.id, f, fw, fh);
      out.push({ id: f.id, x: h.tip.x, y: h.tip.y, r: HORN_REACH, reach: HORN_REACH });
    }
  }
  return out;
}

/* Bend every point of a camera-space face into view space. */
export function mirrorFace(f) {
  const out = {};
  for (const [k, v] of Object.entries(f)) {
    if (v && typeof v === 'object' && 'x' in v) out[k] = { x: 1 - v.x, y: v.y };
    else if (k === 'x') out.x = 1 - v;
    else if (k === 'roll') out.roll = -v;
    else out[k] = v;
  }
  // Mirroring swaps which ear is on the left of the picture.
  if (out.earL && out.earR) [out.earL, out.earR] = [out.earR, out.earL];
  if (out.cheekL && out.cheekR) [out.cheekL, out.cheekR] = [out.cheekR, out.cheekL];
  return out;
}
