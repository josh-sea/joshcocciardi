# Face Bubbles

Pop bubbles with your face. Live at `/projects/face-bubbles` (short link:
`/bubbles`). A silly camera game for the family, alone or with friends on
their own phones. Every round is recorded so you can watch it back, then
keep it or toss it.

## Playing

- **White bubbles** are worth 1. Pop one and the next appears somewhere
  else, far enough away that you have to move. They get a little smaller as
  you score.
- **Gold bubbles** flash up for under three seconds and are worth 3.
- **Spiky red bombs** take 2 away (the score never goes below zero). A bomb
  cannot hurt you while it is still growing in, so one never lands on your
  face out of nowhere.
- More than one face in the picture? Everyone can pop.
- Rounds are 30 or 60 seconds. Bombs can be turned off.
- **Close up** uses MediaPipe's face detector, for a phone or laptop at arm's
  length. **Across the room** uses the body pose model instead and finds
  your head from your nose and ears, for playing from the couch with the
  screen on a TV (AirPlay mirroring, or a laptop on HDMI).

## Themes

Pick one on the home screen, or tap the theme button in the play bar
between rounds. Everything else (scoring, gold, bombs, rooms) works the same.

| Theme | You wear | You hit with | Targets (1 / 3 / -2) |
|---|---|---|---|
| 🫧 Classic | a face ring | your whole face | bubble / gold bubble / bomb |
| 🧝 Elf Snack | elf hat, pointy ears, rosy cheeks (it snows) | your **open mouth** | cookie / candy cane / coal |
| 🦏 Rhino | grey ears and a big horn | the **horn tip** | balloon / gold balloon / cactus |
| 🦄 Unicorn | rainbow mane, ears, golden horn | the **horn tip** | star / rainbow star / storm cloud |

The costume themes use MediaPipe's face landmarker (478 points) so the hat,
ears and horn follow your head as it tilts and turns, and the rhino horn
swings sideways when you turn. Elf Snack only counts a hit while your mouth
is open: the lip gap has to be at least 0.22 of the mouth's width
(`MOUTH_OPEN` in `js/themes.js`), and the mouth glows when it can eat. In a
room, whoever starts the round picks the theme for everyone. Costumes work
best close up.

## Clips

Each round is recorded straight off the play canvas (camera, bubbles,
score, the countdown and the end card) with the game sounds and the
microphone mixed in. iPhones record mp4; Chrome records mp4 where it can
and webm otherwise. After the round you **Keep** or **Toss** it. Kept clips
live in this browser (IndexedDB) under **My clips**, and **Save to phone**
opens the share sheet (which has Save Video) or downloads the file.

## With friends

One person makes a room and shares the five-character code or the link.
Up to six phones. Anyone in the room can start the next round; every
phone counts down to the same moment on the server's clock and plays the
**same bubbles in the same places** (one shared seed), so it is a fair race.
You see your own screen big and everyone else's screen live in tiles,
bubbles and all, with sound. Someone still deciding keep or toss sits that
round out. Scores, places and wins show after each round.

How it works:

- Firebase Realtime Database under `bubbles/rooms/{code}` holds who is in
  the room, the current round, results and the call setup messages. Rules
  are in `database.rules.json`: codes must match the safe alphabet, you can
  only write your own player record and results, only someone in the room
  can start a round and only as round n + 1, and call setup messages can
  only be read by the phone they are addressed to.
- The video goes directly between phones over WebRTC (a full mesh). Each
  phone sends its play canvas at about half size and under a megabit, plus
  its microphone. Between each pair the lower uid places the call; each page
  load has its own id so a reload gets a fresh connection.
- There is no relay (TURN) server, only public STUN. Phones on the same wifi
  and most home networks connect; some mobile carrier networks will not,
  and that friend's tile says so.

## Privacy

Face finding runs in the browser. Camera video is never uploaded. Clips stay
on the device until you save or share one. With friends, video goes phone to
phone; the server only introduces the phones and keeps names and scores.

## Code

| File | What |
|---|---|
| `js/game.js` | The round: bubbles, timing, hits, scoring, shared seeds, face smoothing, rankings. Pure. |
| `js/lobby.js` | Room codes, names, who calls whom, round phases, who is still choosing. Pure. |
| `js/themes.js` | The themes, what hits in each (face, open mouth or horn tip), horn geometry, mirroring. Pure. |
| `js/costumes.js` | Costumes and themed targets drawn on the canvas. |
| `js/vision.js` | MediaPipe face detector, pose landmarker and face landmarker, returning faces. |
| `js/draw.js` | Everything drawn on the canvas, plus the sparkles. |
| `js/sfx.js` | Synthesized sounds, and the mix of sounds and mic for recording. |
| `js/clips.js` | MediaRecorder, the kept-clips store, saving to the device. |
| `js/net.js` | Firebase room and the WebRTC mesh. |
| `js/app.js` | Screens and the play loop. |

Tests: `node apps/portfolio/test/face-bubbles.test.mjs` (pure modules, no
install). Local multiplayer against the emulators: start
`npx firebase-tools@13 emulators:start --only auth,database --project demo-bubbles`,
serve the folder on localhost and open it with `?emu` in two tabs.
