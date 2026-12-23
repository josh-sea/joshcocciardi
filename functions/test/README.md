# Function tests

The root `firebase.json` now has two functions codebases. Before starting the
functions emulator from the repo root, build the EzPayze one once:
`npm --prefix apps/ezpayze/functions ci && npm --prefix apps/ezpayze/functions run build`.

## `espn-proxy.test.mjs`

Exercises the `espnFantasy` callable against the emulator suite: its auth gate,
its input validation (view allowlist, numeric-only ids so no path traversal or
SSRF, season range, filter size), the real round trip to ESPN, and the promise
that a cookie value never appears in an error response.

The ESPN calls are real. Without valid cookies ESPN answers 401, which is
exactly what the test asserts on — it proves the whole pipeline works, short of
a successful private-league read.

```sh
# from the repo root, in one terminal
firebase emulators:start --only auth,firestore,functions --project josh-cocciardi

# in another
node functions/test/espn-proxy.test.mjs
```

Exits non-zero if any case fails.

## `seasonalbox-runner.test.mjs`

Runs the Seasonal Box agent runtime end to end (runner, tools, executors, and
stage machine) against the Firestore and Storage emulators, with a local fake
of the Claude Messages API that streams scripted replies. No API key and no
spend. Covers a full run from queue to brief, the request shape per model
tier, prompt-cache breakpoints, taste-note injection, append-only replay, the
ledger and counters, approval levels and executors, the season budget, budget
pause and continue, cancel, duplicate trigger delivery, resume after a failed
call, and the heartbeat.

```sh
# from the repo root, in one terminal
firebase emulators:start --only firestore,storage --project josh-cocciardi

# in another
cd functions && npm ci
node test/seasonalbox-runner.test.mjs
```

Exits non-zero if any case fails.

## `whereami-rules.test.mjs`

Exercises the Firestore rules behind Where Am I's private photo decks against
the emulator: that the deck, its rounds and its photos are unreadable by a
signed-in stranger, that the key pointers can be fetched by exact id but never
listed (listing them would hand over every deck without a password), that
joining requires naming a valid key that points at that deck, and that joining
only ever adds the joiner.

The case that matters most is the first block. `firestore.rules` ends with a
rule granting any signed-in user read and write on any collection NOT named in
a deny list, so a new app is wide open until its prefix is added there. Delete
the `whereami_.*` line from that list and the first five cases fail.

```sh
# from the repo root, in one terminal
firebase emulators:start --only firestore --project whereami-rules-test

# in another
FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 node functions/test/whereami-rules.test.mjs
```

Needs `@firebase/rules-unit-testing` and `firebase` on the module path.
Exits non-zero if any case fails.

## `readingbuddy-file.test.mjs`

Exercises `readingBuddyFile`, the function My Reading Buddy's video export
reads page photos and recordings through (same-origin at
`/api/readingbuddy/file`, because the bucket has no CORS policy): no token,
a bad token, an unverified email account, a stranger, and a shelf that
doesn't exist are all refused; a member gets the file byte for byte with its
type, whatever the case of their email; paths outside
`readingbuddy/{shelf}/{book}/{file}` are rejected; a missing file is 404 and
a file that isn't a photo or recording is 415.

The function has to see the same default bucket the app uploads to. Without
credentials the functions emulator falls back to `<project>.appspot.com`, so
set it explicitly:

```sh
# from the repo root, in one terminal
STORAGE_BUCKET_URL=josh-cocciardi.firebasestorage.app \
  firebase emulators:start --only auth,firestore,storage,functions --project josh-cocciardi

# in another
node functions/test/readingbuddy-file.test.mjs
```

## `scale-rules.test.mjs`

The security rules behind "1 to 10" rooms, against the Firestore emulator.

The whole game is "exactly one person knows the number", and every other
player has to be able to read the room document, so the only thing keeping
the number secret is a rule. This checks that nobody but the picker can read
the private document holding it, that the number revealed at the end is the
one committed at the start, that joining a room cannot shove the other
players out, and that the catch-all at the bottom of `firestore.rules` does
not reach `scale_` collections.

Verified by mutation: dropping `scale_` from the deny list, opening the
private document, or removing the commit check each make it fail.

```sh
# from the repo root, in one terminal
npx firebase-tools@13 emulators:start --only firestore --project scale-rules-test
# in another
node functions/test/scale-rules.test.mjs
```

Needs `@firebase/rules-unit-testing` and `firebase`, which are not in
`functions/package.json` (they are test-only and the deploy does not want
them): `npm --prefix functions install --no-save @firebase/rules-unit-testing firebase`.

## `party-rules.test.mjs`

The Realtime Database rules behind Party Room rooms, against the database
emulator.

Every phone reads the room, so the only things keeping a trivia answer, a
Chips & Dip hand or the word being drawn private are rules. This checks that
rooms cannot be listed, that the vault is readable only by whoever is host
right now and each secret and note only by its owner, that only the host
writes the game and players can only post to the inbox as themselves, that
only the drawer or the host can touch the drawing, and that the host's seat
can be taken only once the host has gone offline (after which the old host
loses the vault).

Verified by mutation: opening the vault or the secrets to every signed-in
user makes four checks fail.

```sh
# from the repo root, in one terminal
npx firebase-tools@13 emulators:start --only database --project party-rules-test
# in another
node functions/test/party-rules.test.mjs
```

Same test-only dependencies as `scale-rules.test.mjs` above.

## `casino-rules.test.mjs`

The Realtime Database rules behind Casino tables with friends, against the
database emulator.

Every phone at a blackjack table reads the table, so the only thing keeping
the shoe and the dealer's hole card private is the rules. This checks that
tables cannot be listed, that the vault is readable only by whoever is host
right now, that only the host writes the table and players can only post
moves to the inbox as themselves once they have joined, and that the host's
seat can be taken only once the host has gone offline (after which the old
host loses the vault).

Verified by mutation: opening the vault to every signed-in user makes three
checks fail.

```sh
# from the repo root, in one terminal
npx firebase-tools@13 emulators:start --only database --project casino-rules-test
# in another
node functions/test/casino-rules.test.mjs
```

Same test-only dependencies as `scale-rules.test.mjs` above.

## `scale-race.test.mjs`

Concurrent writes in a "1 to 10" room, against the Firestore emulator.

Written after actually playing the game and finding it felt dead. The cause
was not a slow database: ask and answer each rebuilt the whole `questions`
array from whatever snapshot that phone happened to be holding and wrote it
back, so two people acting within a second of each other meant the later
write replaced the earlier one wholesale. A question would simply vanish,
which from the inside is indistinguishable from the app not syncing at all.

The first assertion reproduces the old behaviour deliberately, so the suite
demonstrates the bug it exists to prevent. The rest exercise the shipped
transaction logic: simultaneous questions, a full exchange staying in order,
double-tapped answers landing once, writes into a round that has moved on,
and that rejoining a room keeps your score instead of resetting it to zero.

Same setup as `scale-rules.test.mjs`.

## `parkarchive.test.mjs`

Drives `parkArchive` against the emulator, with real ThemeParks.wiki calls.

The archive exists because a free API key may only read the last 30 days of
their history, so each park-day has to be copied into our own store before it
ages out. A day lost here cannot be recovered, which is why this covers the
write path and not just the arithmetic: documents landing with the right id
and shape, a second run being a no-op, a hole punched in the middle of the
window being found and refilled, today never being archived, and a day outside
the window reading as a boundary rather than an exception.

The suite clears `park_history` before it starts: the emulator can outlive a
run, and a suite that assumes an empty database is one that passes or fails on
whether the last one shut down cleanly.

```sh
# from the repo root, in one terminal
npx --yes firebase-tools@13 emulators:start --only firestore --project josh-cocciardi

# in another
node functions/test/parkarchive.test.mjs
```

It also covers the hourly pass, which is a separate and far more expensive
job: one API call per park-day against a 1.66MB response, reduced to 24
numbers a ride before anything is stored. The suite does two days rather than
the window, and checks the write path, the 24-slot shape, and that a second
pass moves forward rather than re-fetching days it holds.

It also covers the rollups, the derived documents per park that the
history screen actually reads. The archive is written per day and read per
ride, so an archive that is perfect and a rollup that is empty looks, to a
reader, exactly like having no data at all.

The arithmetic has its own suites with no emulator and no network, which CI
runs on every deploy: `apps/portfolio/test/parkdaily.test.mjs` and
`apps/portfolio/test/hist.test.mjs`. The history screen itself is driven in a
real browser by `apps/portfolio/test/history-render.mjs`, which builds the
rollups from the live archive and measures the rendered elements; it needs
Chromium, so CI does not run it.

## `narrative-pure.test.mjs`

Narrative Lab's pure modules: page capture (JSON-LD and meta fallbacks,
boilerplate removal, outbound links), URL normalization, the same-length
blind-pass mask, tolerant quote location, the four scores, the library's
internal consistency, and that every model output schema stays inside the
structured-outputs subset. No install, no emulator. Runs in CI.

```sh
node functions/test/narrative-pure.test.mjs
```

## `narrative-pipeline.test.mjs`

Runs the Narrative Lab pipeline end to end (every stage, the claim lease,
writeback) against the Firestore emulator, with a local fake of the Claude
Messages API and a local web server for capture to fetch. No API key and no
spend. Covers a primary source from link to scores, the blind mask, a
derivative linked by the person and by URL, claim and narrative matching,
fidelity and hop, a missing upstream filled in later (and every item citing
it requeued), a refusal then Retry, an unreadable page, a duplicate delivery,
the monthly budget, model and effort settings, rescore, and delete.

```sh
cd functions && npm ci && cd ..
firebase emulators:exec --only firestore --project josh-cocciardi \
  "node functions/test/narrative-pipeline.test.mjs"
```

## Lorekeeper (`lorekeeper-*.test.mjs`)

Lorekeeper is the AI Dungeon Master. Its promise is that the model tells the
story while every number (dice, hit points, slots, gold, XP, the log) belongs
to a deterministic engine the model can only call, never edit. Six suites
check that promise from the inside out.

`lorekeeper-pure.test.mjs`: dice, the rules engine, the hash-chained log, the
wiki graph, the 25 DM tools (refusals roll the world back, turn order and the
action economy hold) and the context builder, all with rigged dice so every
number is checked by hand. No install, no network. Runs in CI.

```sh
node functions/test/lorekeeper-pure.test.mjs
```

`lorekeeper-board.test.mjs`: the battle map: seating, walking, range, sight,
cover, players' drags, what the DM reads, that the page offers only moves the
engine allows, and that the engine's copy of Battle Map's code is current. No
install, no network. Runs in CI. `--show` prints the map text the DM gets.

```sh
node functions/test/lorekeeper-board.test.mjs
```

`lorekeeper-novella.test.mjs`: the story as prose: which turns make a chapter,
that the writer is shown the players' words and results but no DM secret or
later discovery, reading its answer, and the e-book file. Fake client, no
install, no network. Runs in CI. `--epub out.epub` saves a sample book.

```sh
node functions/test/lorekeeper-novella.test.mjs
```

`lorekeeper-loop.test.mjs`: the DM model's tool loop against a fake Messages
client: the request shape, a combat turn where the model claims 40 damage and
the engine's 9 is what lands, a refused call, parallel tool results in one
message, and that tools never run on `max_tokens` or a refusal. Needs
`npm --prefix functions ci`. Runs in CI.

`lorekeeper-rules.test.mjs`: the Firestore and Realtime Database rules.
Members read their campaign's sheets, log and party wiki and write nothing;
the DM wiki, creature sheets, spend, join codes and the API key are unreadable;
strangers see nothing. Checked by mutation: opening `wiki_dm`, letting members
write `actors`, or dropping `lk_` from the catch-all's exclusions each fails
cases (the last one fails 18, because the catch-all would open everything).

```sh
npm --prefix functions install --no-save @firebase/rules-unit-testing firebase
npx firebase-tools@13 emulators:exec --only firestore,database --project lk-rules-test \
  "node functions/test/lorekeeper-rules.test.mjs"
```

`lorekeeper-store.test.mjs`: a real turn commit through the Admin SDK: the
turn lock, events sealed onto the head, DM facts only in `wiki_dm`, creature
sheets only in `npcs`, creatures shown to the table as status words, commits
refused when the lock is lost or the log moved, and a hand-edited roll
breaking the chain.

```sh
npx firebase-tools@13 emulators:exec --only firestore --project lk-store-test \
  "node functions/test/lorekeeper-store.test.mjs"
```

`lorekeeper-universe.test.cjs`: universes end to end through the real
callables with a scripted DM: canon flows between a universe's campaigns and
never into another universe, DM secrets stay home, strikes hold, who may join
and start what, the shared budget, and removing someone mid-fight.

```sh
npx firebase-tools@13 emulators:exec --only firestore,database --project lk-universe-test \
  "node functions/test/lorekeeper-universe.test.cjs"
```
