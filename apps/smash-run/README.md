# Smash Run

Turn big and green, then march in place to stomp down a city road. Jump,
duck and dodge with your whole body and punch crates, cars and robots to
bits. Live at `/projects/smash-run` (short link: `/smash`). A camera game for
the family, on a laptop, a phone propped up, or a TV with screen mirroring.

The hero, art and name are original. No characters, art or sounds from
anyone else's games or comics.

## Playing

1. Prop the camera up at about waist height and step back until the picture
   shows you from head to knees (about two big steps).
2. **Flex**: raise both fists above your shoulders and hold for half a
   second. The game roars, shakes and turns you green.
3. **March in place** to run. Speed comes from how fast your knees go
   (3+ steps a second is flat out). If your legs are out of the picture,
   pumping your arms works too.

| On the road | Do this | |
|---|---|---|
| Crate / car / robot | **Punch** when it is close (within 6 or 7 m) | 100 / 150 / 250 points |
| Striped barrier | **Jump** | across the whole road |
| Red girder | **Duck** | across the whole road |
| Boulder | **Step or lean** into another lane | later, two lanes at once |

Running into anything costs a heart (5 on Easy, 3 on Normal), then you
flash for a moment and cannot be hit again. Score is metres run plus smash
points. Nothing comes at you while you stand still, on purpose, so little
kids can stop, look and then act. Every run starts with one of each move,
with a hint, before the road gets random and busier.

**Keyboard** (no camera, or for testing): arrows or WASD for lanes, up/space
to jump, down to duck, F or Enter to punch. You run on your own.
`?keys` starts straight into keyboard mode.

## How it works

- MediaPipe's pose landmarker (full model on computers, lite on phones)
  finds 33 body points and a person mask, on the device. The mask cuts you
  out of the room; each pixel of you is tinted green, with a green glow and
  big fists drawn on your wrists. If the mask is not available the game shows
  the whole camera picture, tinted, in a frame in the corner.
- Moves are measured in torso lengths, so the same thresholds fit a parent
  and a six-year-old at any distance. The standing pose is captured when the
  run starts; the standing height then follows slow drift.
  - Jump: hips and shoulders up by a tenth of a torso.
  - Duck: shoulders down by 0.28 of a torso.
  - Lane: shoulders more than 0.55 shoulder-widths off where you started.
  - Punch: a fist moving faster than 4 torsos a second, outward or toward
    the camera, between just above your head and just below your chest.
    Arm swings down by your hips do not count, so marching does not punch.
  - Steps: one knee passing the other by 0.07 of a torso, then back.
  All of these are in `TUNING` in `js/moves.js`.
- Camera video is never uploaded or recorded.

`?debug` draws the skeleton and the live readings. `?nomask` turns the
cut-out off. In setup, `T` skips the flex.

## Code

| File | What |
|---|---|
| `js/moves.js` | Pose landmarks in, moves out: speed, lane, jump, duck, punches, flex. Pure. |
| `js/world.js` | The road, the things on it, lessons, hits, hearts and score. Pure and seeded. |
| `js/vision.js` | MediaPipe pose landmarker with segmentation. |
| `js/draw.js` | The road, the things, the green cut-out, fists, chunks and HUD. |
| `js/sfx.js` | Synthesized sounds (steps, roar, smash, hit). |
| `js/app.js` | Screens, the phases (setup, flex, transform, run, over) and the loop. |

Tests: `node apps/portfolio/test/smash-run.test.mjs` (pure modules, no
install).
