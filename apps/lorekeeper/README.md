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
| **DM tools** | `functions/lorekeeper/tools.js` | The 25 tools the model may call. Every call is checked against its schema here, not by the API, which allows only 20 strict tools in a request. Combat turn order and one action per turn are enforced here. |
| **Battle map** | `functions/lorekeeper/board.js`, `battlemap/` | Where everyone stands, walking, range, sight, cover, and the map in words for the model. `battlemap/` is a generated copy of Battle Map's code: after changing `apps/battle-map/js`, run `node scripts/sync-battlemap.mjs`. |
| **Event log** | `functions/lorekeeper/ledger.js` | Append-only and hash-chained: each event's hash covers the one before it. **Verify the whole log** in the app walks the chain and reports the first event that does not match. |
| **Wiki** | `functions/lorekeeper/wiki.js` | The campaign's canon as a graph of pages (places, people, factions, items, events, lore, quests) linked with `[[Page]]`. Facts are never deleted, only superseded. Each fact is `party` (the table can read it) or `dm` (stored apart, and logged only as a hash so a later reveal can prove it was decided in advance). |
| **Model loop** | `functions/lorekeeper/llm.js`, `prompts.js`, `context.js` | The streaming tool loop, the system prompt, and the per-turn context. |
| **Novella** | `functions/lorekeeper/novella.js`, `js/book.js` | Turns the log into chapters of prose, and chapters into an e-book. |
| **Storage** | `functions/lorekeeper/store.js` | Firestore layout, the turn lock and the commit. |
| **App** | `apps/lorekeeper/` | Sign in, character builder, the table (log, narration, sheet, wiki, fight tracker), settings. |

Players can read their campaign's character sheets, log, maps, party wiki and the novella. They
cannot write anything, and cannot read the DM wiki, the creatures' full
sheets (the table sees "unhurt", "wounded", "bloodied"), the spend or the API
key. See the `lk_` block in `firestore.rules`.

## Maps

The owner opens the map button and adds the map that is open in Battle Map on
the same device, or a saved `.battlemap.json` file. Everyone in the party gets
a token, creatures join when a fight starts, and all players see moves as they
happen. A map belongs to the place the party is in, goes away when they leave
and comes back when they return.

- **Exploring:** drag your token, or tap it and tap a square. This makes no
  model call. The DM reads where you went when someone next types an action.
  The owner may set any character anywhere.
- **In a fight:** only the character whose turn it is moves, up to their speed.
  Difficult ground costs double and walls are walked around. A dash is asked
  for in words, because it costs the action.
- **Attacks and spells** are refused out of range or with a wall or building
  in the way. Trees give half cover (+2 AC). Shooting at long range or with an
  enemy adjacent is at disadvantage, and the engine works out sneak attack
  from where people stand.

Without a map everything plays in words, as before. Not there yet: opportunity
attacks, hidden creatures and fog of war.

## The novella

The **Book** tab writes the campaign as fiction, told by a narrator or by any
of the characters in the first person. What a player typed becomes what their
character said and did. Rules questions, dice, numbers and other table talk
are left out, and nothing is added that did not happen.

- `lkNovella` writes one chapter per call and the page calls it until the book
  is up to date. Any player with a character may, and it counts against the
  campaign's daily budget.
- A chapter is about 14,000 characters of log. It does not end in the middle of
  a fight unless the fight is very long, and it ends early where the table
  stopped for four hours or more.
- Finished chapters are never rewritten. The last one is, once more has been
  played, so the ending always joins up.
- The writer sees only the party's wiki, and only what was known by the end of
  the chapter. It never sees DM secrets.
- **Save as e-book** makes an EPUB with a cover (Apple Books, Kindle and
  others); **Save as text** makes a plain file.

## Setting up a game

1. Sign in as an admin. On the home screen, save the Anthropic API key once.
   It is stored server-side in `lk_secrets/anthropic` and never sent to a
   browser.
2. **Create a universe**, then **start a campaign** in it: give it a name, a
   premise and a tone. You get a six-character join code.
3. Share the code. Each player joins with it (up to 8) and builds a character:
   a race, a class, the standard ability array and class skills.
4. The campaign's owner presses **Begin the adventure**; the DM builds the opening scene into the wiki and narrates it, then
   everyone takes turns.

### Universes

Every campaign is set in a universe: a world with its own laws and its own
canon. Nothing crosses from one universe to another.

- **Laws** are what the host writes about how the world works. The DM gets
  them on every turn and they outrank its habits. The rules engine is still
  fantasy underneath, so in a world of starships the DM describes a light
  crossbow as whatever fits.
- **Canon** is what the campaigns have made true. Facts a party learns go from
  the campaign's wiki into its universe's canon as they are recorded, and the
  DM of every other campaign there is told about them, with which campaign
  they came from and when it is set. A DM's unrevealed secrets stay home.
- **An owner** can turn that off for a campaign (its facts all leave canon) and
  can open the table to anyone in the universe.
- **The host** edits the laws, sets one daily budget for every campaign
  together, strikes facts or whole campaigns from canon, and removes people.
  Someone removed leaves every campaign there; ones they ran pass to the host.

Only site admins create universes, because everything in them runs on the site
owner's API key. Members can start up to 5 campaigns each. A campaign made
before universes is put into one from its settings, once.

Canon is stored per campaign and page (`lk_universes/{id}/canon`) and put
together when read, so tables playing at once cannot overwrite each other. See
`functions/lorekeeper/canon.js` and `universe.js`.

### Joining late

Someone can join with the code after the adventure has begun. Their character
waits outside the story: the DM leaves them out, and they earn no experience
and take no part in fights. Their player reads the log, says how they arrive
(or leaves it empty for the DM to decide) and presses **Enter**. The engine
brings them up to the experience of the party's least experienced member,
puts them on the map and, if a fight is on, into the turn order. The DM then
writes them into the scene the party is in and records who they are in the
wiki. An entrance that fails saves nothing, so it can be tried again.

The rules are in `functions/lorekeeper/entrance.js`.

Settings (owner only): the model (Opus 5.5 by default, or Sonnet 5.5 or
Haiku 5.5), effort (medium by default), a daily spend limit ($3 by default)
and the tone.

## Tests

Seven suites in `functions/test/` (see its README): the pure engine, the
map, the novella and the model loop run in CI; the security rules, the turn commit and universes run against the
emulators.

## Rules content

Races, classes, spells, gear and monsters are a small subset of the System
Reference Document 5.1 by Wizards of the Coast LLC, available at
https://dnd.wizards.com/resources/systems-reference-document and licensed
under the Creative Commons Attribution 4.0 International License
(https://creativecommons.org/licenses/by/4.0/legalcode).
