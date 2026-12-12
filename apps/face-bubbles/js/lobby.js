/* Rooms with friends: codes, names, who calls whom, and when a round is on.
 * Pure: no DOM, no Firebase, no WebRTC, so all of it is tested in node.
 *
 * A room is a five-character code. Anyone in the room can start the next
 * round. Every phone counts down to the same moment on the server's clock,
 * then everyone plays at once on the same bubbles while watching each
 * other's screens.
 */

/* No O/0, no I/1/L, so a code read out loud is never ambiguous.
 * The database rules check codes against this same set. */
export const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const CODE_LENGTH = 5;
export const MAX_PLAYERS = 6;
export const COUNTDOWN_MS = 4000;
export const END_CARD_MS = 1800;

export function makeCode(rand = Math.random) {
  let out = '';
  for (let i = 0; i < CODE_LENGTH; i++) out += CODE_ALPHABET[Math.floor(rand() * CODE_ALPHABET.length)];
  return out;
}

export const normaliseCode = (input) => String(input || '').toUpperCase().replace(/[^A-Z0-9]+/g, '');

export const isValidCode = (code) =>
  typeof code === 'string' && code.length === CODE_LENGTH && [...code].every((c) => CODE_ALPHABET.includes(c));

export function codeProblem(input) {
  const code = normaliseCode(input);
  if (!code) return 'Type the room code.';
  const bad = [...new Set([...code].filter((c) => !CODE_ALPHABET.includes(c)))];
  if (bad.length) return `Room codes never have ${bad.join(', ')} in them. Check for a 0 that is really a Q.`;
  if (code.length !== CODE_LENGTH) return `Room codes are ${CODE_LENGTH} characters.`;
  return null;
}

export const MAX_NAME = 16;

export const cleanName = (input) =>
  String(input || '').replace(/[\u0000-\u001f<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, MAX_NAME).trim();

export const nameProblem = (input) => (cleanName(input) ? null : 'Pick a name so everyone knows who you are.');

/* A random id for this page load. A reload gets a new one, which is how the
 * others know to set up a fresh video connection to you. */
export const makeSid = (rand = Math.random) =>
  Array.from({ length: 10 }, () => 'abcdefghijkmnpqrstuvwxyz23456789'[Math.floor(rand() * 32)]).join('');

/* Players in the order they joined, with their uid alongside. */
export const list = (players) =>
  Object.entries(players || {})
    .map(([uid, p]) => ({ uid, ...p }))
    .sort((a, b) => (a.joined || 0) - (b.joined || 0) || (a.uid < b.uid ? -1 : 1));

export const online = (players) => list(players).filter((p) => p.online);

/* Between any two phones exactly one makes the video call, so the two never
 * both ring each other at once. The lower uid calls. */
export const iCall = (myUid, theirUid) => myUid < theirUid;

/* Is there room for one more? Someone already in the room always fits back
 * in, so a reload never locks you out. */
export function roomFull(players, uid) {
  if (players && players[uid]) return false;
  return online(players).length >= MAX_PLAYERS;
}

/**
 * Where a round is, by the server's clock.
 *   'none'      no round yet
 *   'countdown' 3, 2, 1
 *   'playing'   bubbles are out
 *   'over'      finished
 */
export function roundPhase(round, now) {
  if (!round) return 'none';
  if (now < round.startAt) return 'countdown';
  if (now < round.startAt + round.secs * 1000) return 'playing';
  return 'over';
}

/* Can a new round start right now? Not while one is still running. */
export function canStart(round, now) {
  const phase = roundPhase(round, now);
  return phase === 'none' || phase === 'over';
}

/* The next round, as the database rules expect it: n goes up by exactly one. */
export function nextRound(prev, { seed, secs, bombs, by, now, theme = 'classic' }) {
  return {
    n: (prev && prev.n ? prev.n : 0) + 1,
    seed,
    secs,
    bombs: !!bombs,
    theme,
    by,
    startAt: Math.round(now + COUNTDOWN_MS),
  };
}

/* Should this phone jump into a round it has just heard about? Only if the
 * player is sitting in the room with the camera on, and only if there is
 * still some round left to play. Someone still deciding whether to keep
 * their last clip sits this one out. */
export function shouldJoin(round, { status, seenN, now }) {
  if (!round || round.n <= (seenN || 0)) return false;
  if (status !== 'lobby') return false;
  return now < round.startAt + round.secs * 1000 - 3000;
}

/* Who the start button is waiting on. */
export function stillChoosing(players, myUid) {
  return online(players).filter((p) => p.uid !== myUid && p.status === 'review').map((p) => p.name);
}

export function waitingLine(names) {
  if (!names.length) return '';
  if (names.length === 1) return `${names[0]} is still choosing keep or toss`;
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]} are still choosing keep or toss`;
}

/* Everyone who played this round has posted a score, or the round has been
 * over long enough that whoever has not is not going to. */
export function resultsSettled(round, results, players, now) {
  if (!round) return false;
  const end = round.startAt + round.secs * 1000;
  if (now > end + 8000) return true;
  const posted = results || {};
  const playing = online(players).filter((p) => p.status === 'playing' && p.round === round.n);
  return now > end && playing.every((p) => posted[p.uid]);
}

export const inviteLink = (base, code) => {
  const u = new URL(base);
  u.search = '';
  u.hash = '';
  u.searchParams.set('room', code);
  return u.toString();
};
