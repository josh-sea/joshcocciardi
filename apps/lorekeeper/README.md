# Lorekeeper

An AI Dungeon Master for a small group playing a fifth-edition style
adventure in the browser. Live at `/projects/lorekeeper` (short link:
`/lorekeeper`).

The split that makes it work: the model tells the story, and the engine owns
the numbers. The DM model never sees a "set hit points" or "roll a die" tool.
It asks the engine to resolve things (an attack, a check, a spell, a rest) and
the engine rolls, applies the rules, changes the sheets and writes a log entry
with the whole breakdown. The model then narrates what the engine decided. If
it narrates 40 damage and the engine rolled 9, the goblin takes 9 and the log
shows 9.

## How a turn runs

1. A player types what their character does. `lkTurn` takes the campaign's
   turn lock so two turns never interleave.
2. The campaign is loaded into a `World`: sheets, the scene, the fight, the
   wiki and the recent log.
3. The DM model gets a fresh conversation: a fixed system prompt and tool list
   (cached), plus one message with the scene, the party's sheets, the fight,
   the wiki pages around what is happening, the recent log and what the player
   typed.
4. The model calls tools. Each call runs against the `World`. A call the rules
   forbid (wrong turn, no slot left, unknown target, out of range) is refused
   with a reason the model can read, and the `World` is rolled back to before
   that call.
5. Narration streams to the Realtime Database as it is written, so everyone at
   the table watches it arrive.
6. The whole turn commits in one Firestore transaction: the new events are
   sealed onto the log, changed sheets and wiki pages are written, and the lock
   is released. If the API fails partway, what the engine already resolved is
   still committed: a roll, once made, is never re-rolled.

## The parts

| Part | Where | What it holds |
|---|---|---|
| **Rules engine** | `functions/lorekeeper/rules.js`, `srd.js`, `dice.js` | Characters, monsters, checks, saves, attacks, damage, dying, spells, rests, XP, gear, initiative. Pure functions; dice come from `crypto.randomInt` on the server. |
| **DM tools** | `functions/lorekeeper/tools.js` | The 23 tools the model may call. Every call is checked against its schema here, not by the API, which allows only 20 strict tools in a request. Combat turn order and one action per turn are enforced here. |
| **Event log** | `functions/lorekeeper/ledger.js` | Append-only and hash-chained: each event's hash covers the one before it. **Verify the whole log** in the app walks the chain and reports the first event that does not match. |
| **Wiki** | `functions/lorekeeper/wiki.js` | The campaign's canon as a graph of pages (places, people, factions, items, events, lore, quests) linked with `[[Page]]`. Facts are never deleted, only superseded. Each fact is `party` (the table can read it) or `dm` (stored apart, and logged only as a hash so a later reveal can prove it was decided in advance). |
| **Model loop** | `functions/lorekeeper/llm.js`, `prompts.js`, `context.js` | The streaming tool loop, the system prompt, and the per-turn context. |
| **Storage** | `functions/lorekeeper/store.js` | Firestore layout, the turn lock and the commit. |
| **App** | `apps/lorekeeper/` | Sign in, character builder, the table (log, narration, sheet, wiki, fight tracker), settings. |

Players can read their campaign's character sheets, log and party wiki. They
cannot write anything, and cannot read the DM wiki, the creatures' full
sheets (the table sees "unhurt", "wounded", "bloodied"), the spend or the API
key. See the `lk_` block in `firestore.rules`.

## Setting up a game

1. Sign in as an admin. On the home screen, save the Anthropic API key once.
   It is stored server-side in `lk_secrets/anthropic` and never sent to a
   browser.
2. **Start a campaign**: give it a name, a premise and a tone. You get a six-character join
   code.
3. Share the code. Each player joins with it (up to 8) and builds a character:
   a race, a class, the standard ability array and class skills.
4. The campaign's owner presses **Begin the adventure**; the DM builds the opening scene into the wiki and narrates it, then
   everyone takes turns.

Settings (owner only): the model (Opus 5.5 by default, or Sonnet 5.5 or
Haiku 5.5), effort (medium by default), a daily spend limit ($3 by default)
and the tone.

## Tests

Four suites in `functions/test/` (see its README): the pure engine and the
model loop run in CI; the security rules and the turn commit run against the
emulators.

## Rules content

Races, classes, spells, gear and monsters are a small subset of the System
Reference Document 5.1 by Wizards of the Coast LLC, available at
https://dnd.wizards.com/resources/systems-reference-document and licensed
under the Creative Commons Attribution 4.0 International License
(https://creativecommons.org/licenses/by/4.0/legalcode).
