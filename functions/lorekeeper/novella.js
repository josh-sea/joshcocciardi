// ---------------------------------------------------------------------------
// Lorekeeper: the campaign as a novella.
//
// The log is already the story: what each player typed, what the engine
// rolled, what the DM narrated. This turns it into chapters of prose. What a
// player typed becomes what their character said or did, and table talk
// (rules questions, dice, directions to the app) is left out.
//
// A chapter covers a run of whole turns. It closes after about TARGET
// characters of log, never in the middle of a fight unless the fight is very
// long, or where the table stopped playing for a few hours. A closed chapter
// is never rewritten, so the book grows as the campaign does and each part is
// paid for once. The last chapter stays open: once more has been played it is
// written again, from its beginning, with the new turns in it.
//
// Each voice (a narrator, or a character telling it) is a book of its own.
//
// The writer sees only what the players may see, and only what they knew by
// the end of the chapter, so the book never gives away a DM secret.
// ---------------------------------------------------------------------------

const W = require('./wiki');
const { DEFAULT_MODEL, withFallbacks } = require('./models');
const { costOfUsage } = require('../seasonalbox/config');

const TARGET = 14000;
const LONGEST = 26000;
const SHORTEST = 1500;
const SESSION_GAP_MS = 4 * 60 * 60 * 1000;
const NARRATOR = 'narrator';

class NovellaError extends Error {}

const SYSTEM = `You turn the log of a tabletop role-playing game into a chapter of a novella that the players will keep.

The log gives, in order, what each player typed for their character (PLAYER), what the dice and rules decided (RESULT), and what the Dungeon Master narrated (DM). Write the story those lines tell.

WHAT THE PLAYERS TYPED IS RAW MATERIAL, NOT TEXT TO QUOTE. Turn it into what the character does, says, notices or wonders. "I ask the innkeeper about the lights" becomes the character asking, in words that suit them. "Can I see any tracks?" becomes the character crouching to look. Words a player clearly wrote as speech may be kept, tidied to fit. Leave out everything that belongs to the table and not to the world: questions about rules or the app, spells listed as options, dice, numbers, hit points, armour class, turns, rounds, squares and feet on a grid, corrections, jokes between players, and the Dungeon Master's requests such as "What do you do?". If a whole exchange is table talk, skip it without a trace.

STAY TRUE TO THE LOG. Everything that happens in the chapter happened in the log, in the same order and with the same result. A miss is a miss and a failure is a failure, shown as events: the blade skids off the shield, the lock will not give. You may add small connecting detail such as gesture, weather, breath and the character's own passing thoughts, when it follows from what is there. A character who joins partway is not there, and is not mentioned, until the log brings them in. Never add an event, a discovery, a person, a wound, a death or a decision, and never hint at something the characters do not know. Where the log is thin, be brief.

WRITE IT AS FICTION. Past tense. Scenes with dialogue, not a summary, and not one paragraph per turn: join small actions, let quiet moments breathe, keep fights quick and clear. The DM's lines address the player as "you"; recast them in the book's voice and in fresh prose. Match the campaign's tone, PG-13 at most. Refer to a character as they or by name unless the log or their description makes their pronouns clear. Do not use em dashes.

Length: roughly the length of the story in the log, usually 700 to 2500 words, and shorter when little has happened.

FORMAT. The first line is the chapter's title alone: a few words, no number, no "Chapter", no markup. Then a blank line, then the prose as plain paragraphs separated by blank lines. Put a line with only *** between scenes. No headings, notes, or comments before or after. End where the log ends, on an image or a line of dialogue, not on a question to the reader.`;

// What the dice and rules decided, worth telling. Positions on the map, gold
// totals, turn order and wiki entries are bookkeeping.
const RESULTS = new Set(['attack', 'spell', 'damage', 'heal', 'check', 'save', 'death_save', 'condition', 'combat', 'move', 'rest', 'time', 'item', 'join', 'leave']);

/* One event as a line for the writer, or null if it is not part of the story. */
const lineOf = (e) => {
  if (e.type === 'say') return `PLAYER ${String(e.summary)}`;
  // A narration with no model is the "DM was interrupted" notice.
  if (e.type === 'narration') return e.data?.model ? `DM: ${e.data.text}` : null;
  return RESULTS.has(e.type) ? `RESULT: ${e.summary}` : null;
};

/* The log as whole turns, each ending with the DM's narration. */
const turnsOf = (events) => {
  const turns = [];
  let cur = null;
  let fighting = false;
  for (const e of events) {
    if (!cur) cur = { fromSeq: e.seq, lines: [], told: false };
    if (e.type === 'combat') fighting = !!e.data?.start;
    const line = lineOf(e);
    if (line) cur.lines.push(line);
    if (e.type === 'narration') {
      Object.assign(cur, { toSeq: e.seq, at: e.at, told: !!e.data?.model, fighting, text: cur.lines.join('\n') });
      turns.push(cur);
      cur = null;
    }
  }
  return turns;
};

/* The turns the next chapter covers, from the start of `events`. Null if the
   DM has narrated nothing in them. `open` means the story may go on. */
const nextSpan = (events) => {
  const turns = turnsOf(events);
  if (!turns.some((t) => t.told)) return null;
  const take = [];
  let size = 0;
  let open = true;
  for (let i = 0; i < turns.length; i++) {
    const t = turns[i];
    take.push(t);
    size += t.text.length;
    const next = turns[i + 1];
    const pause = next && next.at - t.at > SESSION_GAP_MS && size >= SHORTEST;
    if (pause || size >= LONGEST || (size >= TARGET && !t.fighting)) { open = false; break; }
  }
  return { fromSeq: take[0].fromSeq, toSeq: take[take.length - 1].toSeq, open, log: take.map((t) => t.text).filter(Boolean).join('\n\n') };
};

/* What to write next in a book: { n, span }, or null when it is up to date.
   chapters: this voice's, in order. events: everything from fromSeqOf(). */
const fromSeqOf = (chapters) => {
  const last = chapters[chapters.length - 1];
  return !last ? 1 : last.open ? last.fromSeq : last.toSeq + 1;
};
const plan = (chapters, events) => {
  const last = chapters[chapters.length - 1];
  const span = nextSpan(events.filter((e) => e.seq >= fromSeqOf(chapters)));
  if (!span) return null;
  if (!last?.open) return { n: chapters.length + 1, span };
  // Nothing new since the open chapter was written.
  return span.toSeq > last.toSeq ? { n: last.n, span } : null;
};

/* The party's wiki as it stood at an event: later discoveries are left out. */
const knownBy = (pages, seq, max = 8000) => {
  const out = [];
  let left = max;
  for (const p of pages) {
    const facts = (p.facts || []).filter((f) => f.visibility === 'party' && (f.seq ?? 0) <= seq);
    const page = { ...p, facts };
    const lines = W.visibleFacts(page, 'party').map((f) => `- ${f.text}`);
    if (!lines.length) continue;
    const text = `${p.title} (${p.kind})\n${lines.join('\n')}`.replace(/\[\[([^\]|]+)(?:\|([^\]]*))?\]\]/g, (_, a, b) => b || a);
    if (text.length > left) continue;
    left -= text.length;
    out.push(text);
  }
  return out.join('\n');
};

const buildPrompt = ({ campaign, pcs, pages, voice, chapters, n, span }) => {
  const teller = pcs.find((a) => a.id === voice);
  const before = chapters.filter((c) => c.n < n);
  const prev = before[before.length - 1];
  const out = [`# The campaign\n${campaign.name}`];
  if (campaign.premise) out.push(`Premise: ${campaign.premise}`);
  out.push(`Tone: ${campaign.tone || 'heroic adventure, light humour, PG'}`);
  out.push(`\n# The party\n${pcs.map((a) => `- ${a.name}, ${a.race} ${a.cls}${a.description ? `: ${a.description}` : ''}`).join('\n')}`);
  const known = knownBy(pages, span.toSeq);
  if (known) out.push(`\n# What the party knows (for names and details; do not list it)\n${known}`);
  out.push(`\n# Voice\n${teller
    ? `First person: ${teller.name} tells the story as "I", in words that suit them. They tell only what they saw, heard, felt or were told. Anything before they joined the party they tell as they heard it from the others. Everyone else is in the third person.`
    : `Third person, close to the characters${pcs.length > 1 ? ', giving each of them their due' : ''}.`}`);
  if (prev) {
    out.push(`\n# The story so far\nChapters already written: ${before.map((c) => `${c.n}. ${c.title}`).join('; ')}\nThe last one ends:\n"""\n${prev.text.slice(-1800)}\n"""\nCarry on from there in the same style, without retelling it.`);
  }
  out.push(`\n# The log for this chapter (chapter ${n})\n"""\n${span.log}\n"""\n\nWrite the chapter.`);
  return out.join('\n');
};

/* The model's answer as a title and clean paragraphs. */
const parseChapter = (raw, n) => {
  const lines = String(raw || '').replace(/\r/g, '').trim().split('\n');
  const first = (lines.shift() || '').replace(/^#+\s*/, '').replace(/[*_"]/g, '').replace(/^chapter\s+[\w-]+\s*[:.]\s*/i, '').trim();
  let title = first;
  // No title line: the first line is already prose.
  if (!first || first.length > 90) { if (first) lines.unshift(first); title = `Chapter ${n}`; }
  const text = lines.join('\n')
    .replace(/\[\[([^\]|]+)(?:\|([^\]]*))?\]\]/g, (_, a, b) => b || a)
    .split(/\n\s*\n/).map((p) => p.trim().replace(/\s*\n\s*/g, ' ')).filter(Boolean)
    .map((p) => (/^(\*\s*){3,}$|^[-_]{3,}$/.test(p) ? '***' : p.replace(/^#+\s*/, '')))
    .join('\n\n');
  return { title, text };
};

/* Writes one chapter. Returns the chapter and its cost; a NovellaError
   carries the cost too, because a failed answer is still paid for. */
const writeChapter = async ({ client, model = DEFAULT_MODEL, ...book }) => {
  const req = withFallbacks({
    model,
    max_tokens: 16000,
    system: SYSTEM,
    messages: [{ role: 'user', content: buildPrompt(book) }],
    output_config: { effort: 'medium' },
  });
  const stream = req.betas ? client.beta.messages.stream(req) : client.messages.stream(req);
  const message = await stream.finalMessage();
  const cost = costOfUsage(message.model || model, message.usage);
  const fail = (text) => Object.assign(new NovellaError(text), { cost });
  if (message.stop_reason === 'refusal') throw fail('The writer declined this part of the story. Try again.');
  if (message.stop_reason === 'max_tokens') throw fail('The chapter ran too long to finish. Try again.');
  const { title, text } = parseChapter(message.content.filter((b) => b.type === 'text').map((b) => b.text).join(''), book.n);
  if (!text) throw fail('The writer sent back an empty page. Try again.');
  const { fromSeq, toSeq, open } = book.span;
  return { cost, chapter: { n: book.n, voice: book.voice, title, text, fromSeq, toSeq, open } };
};

module.exports = { NARRATOR, SYSTEM, NovellaError, turnsOf, nextSpan, fromSeqOf, plan, knownBy, buildPrompt, parseChapter, writeChapter, TARGET, LONGEST, SESSION_GAP_MS };
