#!/usr/bin/env bash
# The fast regression suites: plain node, no installs, about a minute in all.
# CI runs every one of them on every push and pull request, whatever changed,
# before any lane deploys (see .github/workflows/deploy.yml). Run it locally
# from the repo root the same way: scripts/fast-tests.sh
#
# To add a suite, add a run line here. Editing this file starts no deploy lane.
set -uo pipefail
cd "$(dirname "$0")/.."

failed=()
run() { # run <name> [dir] -- <command...>
  local name=$1; shift
  local dir=.
  if [ "$1" != -- ]; then dir=$1; shift; fi
  shift
  echo "::group::$name"
  if (cd "$dir" && "$@"); then echo "::endgroup::"; else echo "::endgroup::"; echo "::error::$name failed"; failed+=("$name"); fi
}

# Solra ships its own dependency-free round-trip suite: it renders every
# word in the lexicon and decodes the samples back. No install needed.
run "Test Solra" apps/solra -- node test/roundtrip.mjs

# The peephole must never open past its ceiling, and a pin must be
# judged the same way on a square map and a panoramic one. Pure maths,
# no emulator. The security rules have their own suite that needs the
# Firestore emulator — see functions/test/README.md.
run "Test Where Am I" -- node apps/portfolio/test/whereami.test.mjs

# The planner routes a family round a park on a day that cannot be
# repeated: a suggestion that makes you late for a Lightning Lane, or
# a wait read off the wrong hour of the forecast, costs real time.
# Pure maths on fixtures, no network.
run "Test Park Planner" -- node apps/portfolio/test/park.test.mjs

# The per-ride day curve, and the claim that a ride is posting well
# under what it usually does. Getting that wrong sends a family across
# a park for nothing.
run "Test the wait curves" -- node apps/portfolio/test/curve.test.mjs

# What else is on in a given hour. The claims are specific enough to
# be wrong: a parade at two, a park shutting at six for a party.
run "Test what's on" -- node apps/portfolio/test/whatson.test.mjs

# The wait-time archive. Written once per park-day and then kept for
# years, so a shaping mistake is not a bug you notice: it is a year of
# data that means something other than you think. The date arithmetic
# is re-run in four timezones, because CI is UTC and the mistake this
# guards against is invisible there.
run "Test the wait archive" -- node apps/portfolio/test/parkdaily.test.mjs

# The history screen. Two implementations meet here: the function
# encodes a year of waits into a string and the browser decodes it and
# indexes into it by date. Disagree about where day N sits and every
# chart is silently shifted while still looking plausible, so the suite
# checks them against each other rather than each against a fixture.
# The screen itself is driven in a real browser by
# apps/portfolio/test/history-render.mjs, which needs Chromium and the
# live archive and so is not run here.
run "Test the history screen" -- node apps/portfolio/test/hist.test.mjs

# Reducing a day of raw change rows to 24 numbers. The raw feed returns
# changes, not readings, and most of a ride's rows move a Lightning Lane
# return time while the standby wait sits still. Count rows instead of
# replaying them and a quiet hour with ten Lightning Lane updates reads
# as the busiest of the day. Re-run in four timezones, because the
# weekday split is silently rotated by a day in any negative-offset zone
# and CI is UTC.
run "Test the hourly reducer" -- node apps/portfolio/test/parkhours.test.mjs

# The topic builder composes the line you read out loud, which is
# exactly the sort of thing that rots into "Desserts in in any park"
# unless something checks every subject against every place.
run "Test 1 to 10" -- node apps/portfolio/test/scale.test.mjs

# Rooms, roles and turn order. The whole game is "only one person
# knows the number", so who may act when is worth proving. The
# security rules behind it have their own emulator suite, which CI
# does not run — see functions/test/scale-rules.test.mjs.
run "Test 1 to 10 rooms" -- node apps/portfolio/test/room.test.mjs

# Party Room: all four games played start to finish in node, through a
# fake database round trip at every step, plus the host hand-over. The
# rules behind it have an emulator suite CI does not run; see
# functions/test/party-rules.test.mjs.
run "Test Party Room" -- node apps/portfolio/test/party-room.test.mjs

# Swing Coach's geometry engine is inlined in its static page; the suite
# lifts it out of the shipped HTML and runs synthetic swings through it.
# No install needed.
run "Test Swing Coach" apps/portfolio -- node test/swing-coach.test.mjs

# The caddy's distance model, geometry and recommendation engine are
# plain modules with no DOM, so they run the same way.
run "Test Golf Caddy" apps/portfolio -- node test/caddy.test.mjs

# Meal Planner week math and inventory splitting. Pure functions, no
# install needed.
run "Test Meal Planner helpers" apps/portfolio -- node test/meal-planner.test.mjs

# My Reading Buddy's recording-format choice, spread sizing, and page
# order helpers. Pure functions, no install needed.
run "Test My Reading Buddy helpers" apps/portfolio -- node test/readingbuddy.test.mjs

# Seasonal Box HQ's date math, inbox order, seed agents, and the check
# that the client's stage machine and action registry match the copy the
# Cloud Functions enforce. Pure functions, no install needed.
run "Test Seasonal Box helpers" apps/portfolio -- node test/seasonal-box.test.mjs

# Narrative Lab: page capture, the blind-pass mask, quote location, the
# four scores, and that every model output schema stays inside the
# structured-outputs subset; then the browser side (highlight segments,
# cascades, the Markdown vault and its zip). Pure functions, no install
# needed. The pipeline and rules suites need the Firestore emulator;
# see functions/test/README.md and apps/portfolio/test/README.md.
run "Test Narrative Lab scoring and capture" -- node functions/test/narrative-pure.test.mjs

run "Test Narrative Lab browser helpers" apps/portfolio -- node test/narrative-lab.test.mjs

# Tophat & Spears: the match simulation and lobby seat rules are pure
# modules shared by every player's browser. No install needed.
run "Test Tophat & Spears" -- node apps/portfolio/test/tophat-spears.test.mjs

# Swarmbreak: level generation (every deck reachable, same map from the
# same seed), the match rules, the wire format and lobby seats. Plain
# modules, no install needed.
run "Test Swarmbreak" -- node apps/portfolio/test/swarmbreak.test.mjs

# Casino: the blackjack engine through rigged shoes (payouts, insurance,
# splits, doubles, surrender, timeouts, host hand-over), the strategy
# chart checked cell by cell against the odds engine, the craps engine
# roll by roll with every house edge checked, and the drills.
# Plain modules, no install needed. The database rules behind tables
# with friends have an emulator suite CI does not run; see
# functions/test/casino-rules.test.mjs.
run "Test Casino" -- node apps/portfolio/test/casino.test.mjs

# Camboy and its Sweat Boy cartridge: puddle layout, venues, power-ups,
# the returning players' slip check and the joystick math are plain
# modules. No install needed.
run "Test Camboy and Sweat Boy" apps/portfolio -- node test/sweat-boy.test.mjs

# Boulder Smash on the Camboy: button combos, who gets hurt by what,
# and the city layouts. Plain modules, no install needed.
run "Test Boulder Smash cartridge" apps/portfolio -- node test/boulder.test.mjs

# Dark Hat on the Camboy: the hat's maps, trick paths, names, story
# text and run saves. Plain modules, no install needed.
run "Test Dark Hat cartridge" apps/portfolio -- node test/dark-hat.test.mjs

# Conway's DOOM on the Camboy: the Life engine, the guns and their
# eaters, and every level. Plain modules, no install needed.
run "Test Conway's DOOM cartridge" apps/portfolio -- node test/conway-doom.test.mjs

# Camboku: every generated board must have exactly one answer and be
# finishable by logic alone, and hints must never point the wrong way.
# Plain module, no install needed.
run "Test Camboku" apps/portfolio -- node test/camboku.test.mjs

# Daybook: layout, trackers, to-dos and the Skylight reader. Plain
# modules, no install needed.
run "Test Daybook" -- node apps/portfolio/test/daybook.test.mjs

# Whistle Rig: pitch tracking, note splitting, instruments, MIDI.
# Plain modules, no install needed.
run "Test Whistle Rig" -- node apps/portfolio/test/whistle.test.mjs

# Crowd Cannon: levels, gates, spinners, upgrades, saves.
# Plain modules, no install needed.
run "Test Crowd Cannon" -- node apps/portfolio/test/crowd-cannon.test.mjs

# Lorekeeper: the rules engine (dice, checks, attacks, spells, dying,
# rests, levels), the hash-chained event log, the wiki graph, every DM
# tool and its rollback on refusal, the tool schemas, the context the
# model sees, and the page's renderer. Rigged dice, no install. The DM
# loop against a fake Claude API runs after the functions install below.
run "Test Lorekeeper engine" -- node functions/test/lorekeeper-pure.test.mjs

# Lorekeeper's battle map: seating, walking, range, sight and cover, and
# that the engine's copy of Battle Map's code matches the original.
run "Test Lorekeeper maps" -- node functions/test/lorekeeper-board.test.mjs

# Lorekeeper's novella: which turns make a chapter, what the writer is and
# is not shown, reading its answer, and the e-book file. Fake client.
run "Test Lorekeeper novella" -- node functions/test/lorekeeper-novella.test.mjs

# Face Bubbles: the round, shared seeds, face smoothing, rooms and
# rankings. Plain modules, no install needed. The database rules
# behind rooms with friends have an emulator suite CI does not run;
# see functions/test/bubbles-rules.test.mjs.
run "Test Face Bubbles" -- node apps/portfolio/test/face-bubbles.test.mjs

# Smash Run: reading moves from pose landmarks, and the run itself.
# Plain modules, no install needed.
run "Test Smash Run" -- node apps/portfolio/test/smash-run.test.mjs

# Battle Map: painting, filling, shapes, saving and undo.
# Plain modules, no install needed.
run "Test Battle Map" -- node apps/portfolio/test/battle-map.test.mjs

# Cellar: the wine record, stock and prices, spotting a wine you already
# have, and the taste maths. Plain modules, no install needed.
run "Test Cellar" -- node apps/portfolio/test/cellar.test.mjs

# WOD Clock: rounds, rests, skipping, and every beep exactly once.
# Plain module, no install needed.
run "Test WOD Clock" -- node apps/portfolio/test/wod-clock.test.mjs

# Earshot: questions, unlocking, streaks, and whether the notes are in tune.
# Plain modules, no install needed.
run "Test Earshot" -- node apps/portfolio/test/earshot.test.mjs

if [ "${#failed[@]}" -gt 0 ]; then
  printf "Failed: %s\n" "${failed[@]}"
  exit 1
fi
echo "All fast suites passed."
