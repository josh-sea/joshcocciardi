/* Face Bubbles: the round, the bubbles, face smoothing, rooms and rankings.
 *
 * Run: node apps/portfolio/test/face-bubbles.test.mjs
 */
import * as G from '../../face-bubbles/js/game.js';
import * as L from '../../face-bubbles/js/lobby.js';
import * as T from '../../face-bubbles/js/themes.js';

let failures = 0, passes = 0;
const ok = (name, cond, extra) => {
  if (cond) { passes++; console.log(`  ok   ${name}`); }
  else { failures++; console.log(`  FAIL ${name}${extra !== undefined ? ' — ' + JSON.stringify(extra) : ''}`); }
};

/* Play a round by steering one face to wherever the white bubble is, a set
 * number of frames after it appears. */
function play(seed, { secs = 30, bombs = true, w = 1280, h = 720, reactFrames = 20, faceR = 0.18 } = {}) {
  const g = G.newGame({ seed, secs, bombs, w, h });
  const events = [];
  let waited = 0, target = null;
  for (let i = 0; i < secs * 60 + 5 && !g.done; i++) {
    const main = g.bubbles.find((b) => b.kind === 'bubble');
    if (main && main !== target) { target = main; waited = 0; }
    waited++;
    const faces = waited > reactFrames && target ? [{ x: target.x, y: target.y, r: faceR }] : [];
    events.push(...G.step(g, 1 / 60, faces));
  }
  return { g, events };
}

console.log('\nrandom numbers');
{
  const a = G.rng(42), b = G.rng(42), c = G.rng(43);
  const sa = Array.from({ length: 50 }, a), sb = Array.from({ length: 50 }, b), sc = Array.from({ length: 50 }, c);
  ok('the same seed gives the same numbers', sa.every((v, i) => v === sb[i]));
  ok('a different seed gives different numbers', sa.some((v, i) => v !== sc[i]));
  ok('always between 0 and 1', sa.concat(sc).every((v) => v >= 0 && v < 1));
  const seeds = Array.from({ length: 500 }, () => G.newSeed());
  ok('seeds are positive whole numbers', seeds.every((s) => Number.isInteger(s) && s > 0));
}

console.log('\nthe frame');
{
  const land = G.frameUnits(1280, 720), port = G.frameUnits(720, 1280);
  ok('landscape is wider than tall', Math.abs(land.fw - 1280 / 720) < 1e-9 && land.fh === 1);
  ok('portrait is taller than wide', port.fw === 1 && Math.abs(port.fh - 1280 / 720) < 1e-9);
  // A move across the whole width of a landscape frame is longer than one
  // down its whole height.
  ok('distance respects the frame shape', G.dist({ x: 0, y: 0 }, { x: 1, y: 0 }, land.fw, land.fh) > G.dist({ x: 0, y: 0 }, { x: 0, y: 1 }, land.fw, land.fh));

  const rand = G.rng(7);
  let inside = true, clearOfHud = true;
  for (const [w, h] of [[1280, 720], [720, 1280], [640, 640]]) {
    const { fw, fh } = G.frameUnits(w, h);
    for (let i = 0; i < 2000; i++) {
      const r = 0.11;
      const p = G.spot(rand, r, fw, fh);
      if (p.x * fw - r < 0 || p.x * fw + r > fw || p.y * fh - r < 0 || p.y * fh + r > fh) inside = false;
      if (p.y < G.TUNING.hudBand) clearOfHud = false;
    }
  }
  ok('bubbles always fit inside the frame', inside);
  ok('bubbles never sit under the score bar', clearOfHud);
}

console.log('\na round');
{
  const g = G.newGame({ seed: 5 });
  ok('starts with one white bubble out', g.bubbles.length === 1 && g.bubbles[0].kind === 'bubble');
  ok('starts at zero', g.score === 0 && g.t === 0 && !g.done);

  const before = g.bubbles[0];
  const ev = G.step(g, 1 / 60, [{ x: before.x, y: before.y, r: 0.15 }]);
  const pop = ev.find((e) => e.type === 'pop');
  ok('a face on the bubble pops it', pop && pop.kind === 'bubble' && pop.points === 1);
  ok('popping scores a point', g.score === 1 && g.pops === 1);
  const after = g.bubbles.find((b) => b.kind === 'bubble');
  ok('the next white bubble appears straight away', !!after && after.id !== before.id);

  const far = { x: after.x > 0.5 ? 0.05 : 0.95, y: after.y > 0.5 ? 0.15 : 0.95, r: 0.15 };
  G.step(g, 1 / 60, [far]);
  ok('a face far away pops nothing', g.score === 1);
  G.step(g, 1 / 60, []);
  ok('no faces, no pops', g.score === 1);
}
{
  // The jump rule over many pops.
  const g = G.newGame({ seed: 99, secs: 600, bombs: false, w: 1280, h: 720 });
  let jumps = 0, farEnough = 0;
  for (let i = 0; i < 200; i++) {
    const b = g.bubbles.find((x) => x.kind === 'bubble');
    G.step(g, 0.01, [{ x: b.x, y: b.y, r: 0.15 }]);
    const n = g.bubbles.find((x) => x.kind === 'bubble');
    jumps++;
    if (G.dist(b, n, g.fw, g.fh) >= G.TUNING.minJump) farEnough++;
  }
  ok('nearly every new bubble is a real move away', farEnough / jumps > 0.97, { farEnough, jumps });
  const r = g.bubbles.find((x) => x.kind === 'bubble').r;
  ok('bubbles shrink as you score, but not forever', r === G.TUNING.bubbleMinR, r);
}
{
  const { g, events } = play(1234);
  ok('the round ends on time', g.done && g.t === 30 && events.filter((e) => e.type === 'end').length === 1);
  ok('the bubbles clear at the end', g.bubbles.length === 0);
  ok('a quick player pops a good number', g.pops >= 20, g.pops);
  ok('gold bubbles show up', events.some((e) => e.type === 'spawn' && e.kind === 'gold'));
  ok('bombs show up', events.some((e) => e.type === 'spawn' && e.kind === 'bomb'));
  ok('gold that is not popped goes away', events.some((e) => e.type === 'expire' && e.kind === 'gold'));
  ok('nothing happens after the end', G.step(g, 1, [{ x: 0.5, y: 0.5, r: 1 }]).length === 0 && g.t === 30);
  ok('time left is never negative', G.timeLeft(g) === 0);
}
{
  const { events } = play(1234, { bombs: false });
  ok('bombs off means no bombs', !events.some((e) => e.kind === 'bomb'));
}
{
  const g = G.newGame({ seed: 3, secs: 60, bombs: true });
  while (!g.bubbles.some((b) => b.kind === 'gold')) G.step(g, 0.05, []);
  const gold = g.bubbles.find((b) => b.kind === 'gold');
  G.step(g, 0.01, [{ x: gold.x, y: gold.y, r: 0.1 }]);
  ok('gold is worth three', g.score >= 3 && g.golds === 1);

  // Wait for a bomb to appear this very step, so it is brand new.
  let fresh = null;
  while (!fresh) {
    const ev = G.step(g, 0.05, []);
    if (ev.some((e) => e.type === 'spawn' && e.kind === 'bomb')) fresh = g.bubbles[g.bubbles.length - 1];
  }
  const bomb = fresh;
  G.step(g, 0.01, [{ x: bomb.x, y: bomb.y, r: 0.1 }]);
  ok('a fresh bomb cannot hurt you yet', g.bombsHit === 0 && g.bubbles.includes(bomb));
  G.step(g, G.TUNING.bombArm, []);
  g.bubbles = g.bubbles.filter((b) => b.kind === 'bomb');
  const s2 = g.score;
  G.step(g, 0.01, [{ x: bomb.x, y: bomb.y, r: 0.1 }]);
  ok('an armed bomb costs two', g.score === Math.max(0, s2 - 2) && g.bombsHit === 1);
}
{
  const g = G.newGame({ seed: 8, secs: 60 });
  while (!g.bubbles.some((b) => b.kind === 'bomb')) G.step(g, 0.05, []);
  G.step(g, 1, []);
  const bomb = g.bubbles.find((b) => b.kind === 'bomb');
  G.step(g, 0.01, [{ x: bomb.x, y: bomb.y, r: 0.1 }]);
  ok('the score never goes below zero', g.score === 0);
}
{
  // Two faces in one frame: either can pop.
  const g = G.newGame({ seed: 11 });
  const b = g.bubbles[0];
  G.step(g, 0.01, [{ x: 0.02, y: 0.98, r: 0.1 }, { x: b.x, y: b.y, r: 0.1 }]);
  ok('a second face in the frame can pop too', g.score === 1);
}

console.log('\nfair races');
{
  // Two players on the same seed, one fast and one slow: the white bubbles
  // come in the same places in the same order.
  const fast = play(777, { reactFrames: 10 }), slow = play(777, { reactFrames: 45 });
  const spots = (r) => r.events.filter((e) => e.type === 'spawn' && e.kind === 'bubble').map((e) => `${e.x.toFixed(6)},${e.y.toFixed(6)}`);
  const a = spots(fast), b = spots(slow);
  ok('the fast player gets further', a.length > b.length, [a.length, b.length]);
  ok('the white bubbles appear in the same places, in the same order', b.every((p, i) => p === a[i]));
  const golds = (r) => r.events.filter((e) => e.type === 'spawn' && e.kind === 'gold').map((e) => `${e.x.toFixed(6)},${e.y.toFixed(6)}`);
  ok('the gold bubbles are the same for both', JSON.stringify(golds(fast)) === JSON.stringify(golds(slow)));
  const other = play(778, { reactFrames: 10 });
  ok('a different seed is a different round', spots(other)[0] !== a[0]);
}
{
  // Turning the phone mid-round keeps it playable.
  const g = G.newGame({ seed: 4, w: 720, h: 1280 });
  G.resize(g, 1280, 720);
  ok('turning the phone changes the frame shape', Math.abs(g.fw - 1280 / 720) < 1e-9);
  const b = g.bubbles[0];
  G.step(g, 0.01, [{ x: b.x, y: b.y, r: 0.15 }]);
  ok('and you can still pop', g.score === 1);
}

console.log('\nface rings');
{
  let faces = G.smoothFaces([], [{ x: 0.5, y: 0.5, r: 0.2 }]);
  ok('a new face starts where it is', faces.length === 1 && faces[0].x === 0.5);
  const id = faces[0].id;
  faces = G.smoothFaces(faces, [{ x: 0.6, y: 0.5, r: 0.2 }]);
  ok('the ring glides toward the face', faces[0].x > 0.5 && faces[0].x < 0.6 && faces[0].id === id);
  faces = G.smoothFaces(faces, []);
  ok('a ring is held for a moment when the face drops out', faces.length === 1 && faces[0].missing === 1);
  ok('a held ring cannot pop anything', G.liveFaces(faces).length === 0);
  for (let i = 0; i < 5; i++) faces = G.smoothFaces(faces, []);
  ok('and then let go', faces.length === 0);

  let two = G.smoothFaces([], [{ x: 0.2, y: 0.5, r: 0.15 }, { x: 0.8, y: 0.5, r: 0.15 }]);
  const [left, right] = two;
  two = G.smoothFaces(two, [{ x: 0.82, y: 0.5, r: 0.15 }, { x: 0.18, y: 0.5, r: 0.15 }]);
  ok('two faces keep their own rings', two.find((f) => f.id === left.id).x < 0.3 && two.find((f) => f.id === right.id).x > 0.7);
}

console.log('\nrankings');
{
  const r = G.rank([{ uid: 'a', name: 'Cam', score: 5 }, { uid: 'b', name: 'Bo', score: 9 }, { uid: 'c', name: 'Ash', score: 5 }]);
  ok('highest score first', r[0].name === 'Bo' && r[0].place === 1);
  ok('ties share a place', r[1].place === 2 && r[2].place === 2);
  ok('places skip after a tie', G.rank([{ uid: 'a', name: 'a', score: 3 }, { uid: 'b', name: 'b', score: 3 }, { uid: 'c', name: 'c', score: 1 }])[2].place === 3);
  ok('ordinals', ['1st', '2nd', '3rd', '4th', '11th', '12th', '13th', '21st', '22nd'].join() === [1, 2, 3, 4, 11, 12, 13, 21, 22].map(G.ordinal).join());

  const t = G.totals({
    1: { a: { name: 'Cam', score: 5 }, b: { name: 'Bo', score: 7 } },
    2: { a: { name: 'Cam', score: 9 }, b: { name: 'Bo', score: 2 } },
    3: { a: { name: 'Cam', score: 4 } },
  });
  const cam = t.find((x) => x.uid === 'a'), bo = t.find((x) => x.uid === 'b');
  ok('totals add up', cam.score === 18 && bo.score === 9 && cam.rounds === 3 && bo.rounds === 2);
  ok('wins count only rounds with more than one player', cam.wins === 1 && bo.wins === 1);
}

console.log('\nrooms');
{
  const codes = Array.from({ length: 2000 }, () => L.makeCode());
  ok('codes are the right length', codes.every((c) => c.length === L.CODE_LENGTH));
  ok('codes use only the safe letters', codes.every(L.isValidCode));
  ok('codes have real spread', new Set(codes).size > 1900);
  ok('no lookalikes in any code', codes.every((c) => !/[O0I1L]/.test(c)));
  ok('the database rule matches the alphabet', codes.every((c) => /^[A-HJKMNP-Z2-9]{5}$/.test(c)) && !/^[A-HJKMNP-Z2-9]{5}$/.test('ABCDO'));
  ok('codes are tidied up', L.normaliseCode(' ab-cde ') === 'ABCDE');
  ok('a lookalike is explained', /0/.test(L.codeProblem('AB0DE')));
  ok('a short code is explained', /5 characters/.test(L.codeProblem('ABC')));
  ok('a good code has no problem', L.codeProblem('abcde') === null);

  ok('names are trimmed and capped', L.cleanName('  Cam   the   Man  ') === 'Cam the Man' && L.cleanName('x'.repeat(40)).length === L.MAX_NAME);
  ok('names lose markup', L.cleanName('<b>Bo</b>') === 'bBo/b');
  ok('a blank name is a problem', !!L.nameProblem('   ') && !L.nameProblem('Ash'));

  const sids = Array.from({ length: 500 }, () => L.makeSid());
  ok('page ids are unique enough', new Set(sids).size === 500 && sids.every((s) => s.length === 10));

  ok('exactly one of two phones makes the call', L.iCall('a', 'b') !== L.iCall('b', 'a'));

  const players = {};
  for (let i = 0; i < L.MAX_PLAYERS; i++) players['u' + i] = { name: 'P' + i, online: true, joined: i };
  ok('a full room says so', L.roomFull(players, 'new'));
  ok('someone already in a full room gets back in', !L.roomFull(players, 'u3'));
  players.u2.online = false;
  ok('a player who left frees a spot', !L.roomFull(players, 'new'));
  ok('players are listed in join order', L.list(players).map((p) => p.uid).join() === 'u0,u1,u2,u3,u4,u5');
}

console.log('\nrounds');
{
  const now = 1_000_000;
  const r1 = L.nextRound(null, { seed: 5, secs: 30, bombs: true, by: 'a', now });
  ok('the first round is round 1', r1.n === 1);
  ok('it starts after a countdown', r1.startAt === now + L.COUNTDOWN_MS);
  ok('the next round is one more', L.nextRound(r1, { seed: 6, secs: 30, bombs: false, by: 'b', now }).n === 2);

  ok('no round yet', L.roundPhase(null, now) === 'none');
  ok('counting down', L.roundPhase(r1, now + 1000) === 'countdown');
  ok('playing', L.roundPhase(r1, r1.startAt + 1000) === 'playing');
  ok('over', L.roundPhase(r1, r1.startAt + 30_000) === 'over');
  ok('cannot start over a running round', !L.canStart(r1, r1.startAt + 5000) && !L.canStart(r1, now));
  ok('can start once it is over', L.canStart(r1, r1.startAt + 31_000) && L.canStart(null, now));

  ok('someone in the room jumps in', L.shouldJoin(r1, { status: 'lobby', seenN: 0, now }));
  ok('someone choosing keep or toss sits it out', !L.shouldJoin(r1, { status: 'review', seenN: 0, now }));
  ok('a round already seen is not joined twice', !L.shouldJoin(r1, { status: 'lobby', seenN: 1, now }));
  ok('a round nearly over is not worth joining', !L.shouldJoin(r1, { status: 'lobby', seenN: 0, now: r1.startAt + 28_000 }));
  ok('a round with time left can still be joined late', L.shouldJoin(r1, { status: 'lobby', seenN: 0, now: r1.startAt + 10_000 }));

  const players = {
    a: { name: 'Josh', online: true, status: 'lobby', joined: 1 },
    b: { name: 'Ash', online: true, status: 'review', joined: 2 },
    c: { name: 'Cam', online: true, status: 'review', joined: 3 },
    d: { name: 'Bo', online: false, status: 'review', joined: 4 },
  };
  const names = L.stillChoosing(players, 'a');
  ok('the start button knows who is still choosing', names.join() === 'Ash,Cam');
  ok('and says it nicely', L.waitingLine(names) === 'Ash and Cam are still choosing keep or toss');
  ok('nothing to wait on', L.waitingLine([]) === '');

  const playing = {
    a: { name: 'Josh', online: true, status: 'playing', round: 1, joined: 1 },
    b: { name: 'Ash', online: true, status: 'playing', round: 1, joined: 2 },
  };
  const end = r1.startAt + 30_000;
  ok('results are not settled mid-round', !L.resultsSettled(r1, {}, playing, end - 1));
  ok('not settled until everyone has posted', !L.resultsSettled(r1, { a: { score: 3 } }, playing, end + 100));
  ok('settled once everyone has posted', L.resultsSettled(r1, { a: { score: 3 }, b: { score: 4 } }, playing, end + 100));
  ok('settled anyway after a while', L.resultsSettled(r1, { a: { score: 3 } }, playing, end + 9000));

  ok('invite links carry the code', L.inviteLink('https://joshcocciardi.com/projects/face-bubbles/?x=1#y', 'ABCDE') === 'https://joshcocciardi.com/projects/face-bubbles/?room=ABCDE');
}


console.log('\nthemes');
{
  // A face from the mesh, upright, in the middle of a landscape frame.
  const { fw, fh } = G.frameUnits(1280, 720);
  const face = (over = {}) => ({
    id: 1, x: 0.5, y: 0.5, r: 0.3, w: 0.36, roll: 0,
    top: { x: 0.5, y: 0.25 }, nose: { x: 0.5, y: 0.5 }, mouth: { x: 0.5, y: 0.62 },
    earL: { x: 0.4, y: 0.5 }, earR: { x: 0.6, y: 0.5 }, cheekL: { x: 0.44, y: 0.55 }, cheekR: { x: 0.56, y: 0.55 },
    mouthOpen: 0.05, mouthW: 0.1, ...over,
  });

  ok('every theme has names for all three targets', T.THEME_IDS.every((id) => ['bubble', 'gold', 'bomb'].every((k) => T.THEMES[id].items[k] && T.THEMES[id].plural[k])));
  ok('an unknown theme falls back to bubbles', T.themeOf('dragon').id === 'classic');
  ok('costume themes need the face mesh', T.THEME_IDS.every((id) => T.THEMES[id].mesh === (id !== 'classic')));

  // Classic: the face itself.
  ok('bubbles: the whole face pops', T.hitters('classic', [face()], fw, fh).length === 1 && T.hitters('classic', [face()], fw, fh)[0].reach === undefined);

  // Elf: only an open mouth eats.
  ok('elf: a closed mouth eats nothing', T.hitters('elf', [face()], fw, fh).length === 0);
  const open = T.hitters('elf', [face({ mouthOpen: 0.5 })], fw, fh);
  ok('elf: an open mouth eats', open.length === 1 && open[0].x === 0.5 && open[0].y === 0.62);
  ok('elf: just past the line counts', T.hitters('elf', [face({ mouthOpen: T.MOUTH_OPEN })], fw, fh).length === 1);
  ok('elf: a ring without mesh points cannot eat', T.hitters('elf', [{ id: 2, x: 0.5, y: 0.5, r: 0.2 }], fw, fh).length === 0);

  // Rhino and unicorn: the horn tip.
  const rh = T.horn('rhino', face(), fw, fh);
  ok('rhino: the horn starts at the nose', rh.base.x === 0.5 && rh.base.y === 0.5);
  ok('rhino: the horn points up from an upright head', rh.tip.y < rh.base.y && Math.abs(rh.tip.x - rh.base.x) < 1e-9);
  const turned = T.horn('rhino', face({ nose: { x: 0.57, y: 0.5 } }), fw, fh);
  ok('rhino: turning the head swings the horn the same way', turned.tip.x > turned.base.x);
  const uni = T.horn('unicorn', face(), fw, fh);
  ok('unicorn: the horn starts at the top of the head and goes higher', uni.base.y < 0.25 && uni.tip.y < uni.base.y);
  ok('unicorn: the tip is well above the head, so you reach for stars', G.dist(uni.tip, face().top, fw, fh) > face().w * 0.7);
  const tilted = T.horn('unicorn', face({ roll: 0.4 }), fw, fh);
  ok('tilting your head tips the horn', tilted.tip.x > uni.tip.x);

  const hs = T.hitters('unicorn', [face()], fw, fh);
  ok('the horn tip is what pops', hs.length === 1 && Math.abs(hs[0].x - uni.tip.x) < 1e-12 && hs[0].reach === T.HORN_REACH);

  // In a round, the horn tip pops and the face itself does not.
  const g = G.newGame({ seed: 21, w: 1280, h: 720 });
  const b = g.bubbles[0];
  G.step(g, 0.01, [{ id: 1, x: b.x, y: b.y, r: T.HORN_REACH, reach: T.HORN_REACH }]);
  ok('a horn tip on a bubble pops it', g.score === 1);
  const b2 = g.bubbles.find((x) => x.kind === 'bubble');
  const nearby = { x: b2.x + (b2.r + 0.06) / g.fw, y: b2.y, r: T.HORN_REACH, reach: T.HORN_REACH };
  G.step(g, 0.01, [nearby]);
  ok('a horn tip just off the edge misses (a face there would not)', g.score === 1 && G.touches({ ...nearby, reach: undefined, r: 0.3 }, b2, g.fw, g.fh));

  // Mirroring for the selfie view.
  const m = T.mirrorFace(face({ roll: 0.2, earL: { x: 0.3, y: 0.5 }, earR: { x: 0.6, y: 0.5 }, nose: { x: 0.42, y: 0.5 } }));
  ok('mirroring flips every point', Math.abs(m.nose.x - 0.58) < 1e-12 && Math.abs(m.top.x - 0.5) < 1e-12);
  ok('mirroring flips the tilt', m.roll === -0.2);
  ok('the left ear stays the one on the left of the picture', m.earL.x < m.earR.x && Math.abs(m.earL.x - 0.4) < 1e-12);
  ok('mirroring a plain face ring works too', T.mirrorFace({ x: 0.2, y: 0.3, r: 0.1 }).x === 0.8);

  // Smoothing carries costume points along.
  let sm = G.smoothFaces([], [face()]);
  sm = G.smoothFaces(sm, [face({ nose: { x: 0.6, y: 0.5 }, x: 0.52, mouthOpen: 0.5 })], { fw, fh });
  ok('the nose glides with the face', sm[0].nose.x > 0.5 && sm[0].nose.x < 0.6);
  ok('mouth open-ness glides too', sm[0].mouthOpen > 0.05 && sm[0].mouthOpen < 0.5);

  ok('a round remembers its theme', L.nextRound(null, { seed: 1, secs: 30, bombs: true, by: 'a', now: 0, theme: 'elf' }).theme === 'elf');
  ok('a round with no theme is bubbles', L.nextRound(null, { seed: 1, secs: 30, bombs: true, by: 'a', now: 0 }).theme === 'classic');
  ok('the rules list every theme', T.THEME_IDS.every((id) => /^(classic|elf|rhino|unicorn)$/.test(id)));
}

console.log(`\n${passes} passed, ${failures} failed`);
process.exit(failures ? 1 : 0);
