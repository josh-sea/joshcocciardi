# WOD Clock

A gym clock for a phone or a TV. Served at `/projects/wod-clock` (short link
`/wod`). Static, no build step, no account. Everything is kept on the device.

- **EMOM:** a new round every 1:00, 2:00, 3:00 or any length, for a set number
  of rounds or until stopped. Optional movements rotate round by round.
- **Timer:** count down (AMRAP) or up (for time), with or without a cap.
  Tap to count rounds and keep splits.
- **HIIT:** work, rest, rounds, sets, rest between sets.
- **Custom:** a list of countdown, count up, rest, EMOM and interval blocks,
  repeated as many times as you like.
- **Saved:** your workouts, some classics, and a log.

Keys while running: space pauses, arrows skip, Enter counts a round.

## How it works

`js/engine.js` is pure. `compile()` flattens a config into segments with start
times; `at(plan, ms)` and `cues(plan, from, to)` answer what to show and what
to sound. Position comes from wall-clock timestamps, so a sleeping phone or a
reload never loses time. A locked phone does silence the page, so the app
holds a screen wake lock while running.

`sw.js` keeps an offline copy: network first, cached copy after three seconds.
Add new files to its `SHELL` list.

## Tests

    node apps/portfolio/test/wod-clock.test.mjs
