# Earshot

Ear training in short rounds. Served at `/projects/earshot` (short link
`/ear`). Static, no build step, no account. Progress stays on the device.

- **Notes:** C sounds, then a mystery note. Name it. (C can be turned off.)
- **Intervals:** the jump between two notes, rising, falling or together.
- **Chords:** major, minor, sus, 7ths and friends, some turned over.
- **Tunes:** hear a phrase, play it back on a keyboard. Includes old songs.

A level passes at 80%. Checkpoints are always open, and passing one opens
everything before it. A wrong answer can be compared with the right one.
"Practice weak spots" builds a round from what you miss most.

Keys: space replays, 1 to 9 answer, Enter moves on, Esc leaves. In Tunes the
row A W S E D F T G Y H U J K is the piano.

## How it works

`js/engine.js` is pure: the levels, the questions (as lists of notes to
sound), weighting toward missed items, stars, unlocking and streaks. To add a
level, add a line to `TRACKS`; add new levels at the end of a trainer, since
stars are saved by position.

`js/synth.js` makes each note from its overtones, so there are no samples to
download. `js/sound.js` schedules them and feeds the waveform on screen.

`sw.js` keeps an offline copy. Add new files to its `SHELL` list.

## Tests

    node apps/portfolio/test/earshot.test.mjs
