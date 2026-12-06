// ---------------------------------------------------------------------------
// Lorekeeper: the campaign wiki, a small knowledge graph.
//
// One page per thing worth remembering: a place, a person, a faction, an
// item, a past event, a piece of lore. A page is a list of facts, and facts
// link to other pages with [[Page Name]], so the pages form a graph. Each
// fact carries:
//
//   visibility  'party' (the players may read it) or 'dm' (only the engine
//               and the model see it: the innkeeper is the cult leader)
//   day         the in-game day it became true
//   seq         the event that recorded it, so every fact traces back to
//               the log
//   supersedes  the id of a fact it replaces ("the bridge is out" after
//               "the bridge is sound"); the old fact stays, marked as past
//
// Facts are never edited or deleted, only superseded, so the history of the
// world is kept alongside its present.
//
// Party facts and DM facts live in separate Firestore documents
// (wiki/{slug} and wiki_dm/{slug}) because security rules work per
// document: a player's browser can read the first and never the second.
// This module works on the merged page and does the splitting.
//
// The first time something is described it becomes canon: the model records
// it here, and every later description of the same thing is read back from
// the page instead of being invented again.
// ---------------------------------------------------------------------------

const KINDS = ['place', 'npc', 'faction', 'item', 'event', 'lore', 'quest'];
const VISIBILITY = ['party', 'dm'];

class WikiError extends Error {}

const slugify = (title) =>
  String(title || '')
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/['’]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);

/* [[Page]] and [[Page|shown text]] links in a fact. */
const extractLinks = (text) => {
  const out = [];
  const re = /\[\[([^\]|]{1,80})(?:\|[^\]]{0,80})?\]\]/g;
  let m;
  while ((m = re.exec(String(text || '')))) {
    const slug = slugify(m[1]);
    if (slug && !out.includes(slug)) out.push(slug);
  }
  return out;
};

const emptyPage = (slug, title, kind) => ({ slug, title, kind, aliases: [], facts: [] });

/* Adds a fact to a page (creating the page on first mention). Returns the
   fact. Refuses an exact repeat of a current fact so the same detail is not
   recorded twice. */
const addFact = (pages, { title, kind, text, visibility = 'party', supersedes = null, aliases = [] }, { seq, day, idFor }) => {
  const t = String(title || '').trim();
  const slug = slugify(t);
  if (!slug) throw new WikiError('A wiki page needs a title.');
  const body = String(text || '').trim();
  if (!body || body.length > 600) throw new WikiError('A fact is 1 to 600 characters.');
  if (!VISIBILITY.includes(visibility)) throw new WikiError(`Visibility is one of: ${VISIBILITY.join(', ')}.`);
  let page = pages[slug];
  if (!page) {
    if (!KINDS.includes(kind)) throw new WikiError(`A new page needs a kind: ${KINDS.join(', ')}.`);
    page = pages[slug] = emptyPage(slug, t.slice(0, 80), kind);
  }
  for (const a of aliases || []) {
    const al = String(a).trim().slice(0, 80);
    if (al && !page.aliases.includes(al)) page.aliases.push(al);
  }
  const current = page.facts.filter((f) => !isSuperseded(page, f.id) && f.id !== supersedes);
  if (current.some((f) => f.text.toLowerCase() === body.toLowerCase())) {
    throw new WikiError(`"${page.title}" already records that.`);
  }
  if (supersedes && !page.facts.some((f) => f.id === supersedes)) {
    throw new WikiError(`"${page.title}" has no fact ${supersedes} to replace.`);
  }
  const fact = { id: idFor(page), text: body, visibility, day: day ?? null, seq: seq ?? null, links: extractLinks(body) };
  if (supersedes) fact.supersedes = supersedes;
  page.facts.push(fact);
  return { page, fact };
};

const isSuperseded = (page, factId) => page.facts.some((f) => f.supersedes === factId);

/* What a reader may see. 'dm' sees everything; 'party' sees party facts. */
const visibleFacts = (page, viewer, { includePast = false } = {}) =>
  page.facts.filter((f) => (viewer === 'dm' || f.visibility === 'party') && (includePast || !isSuperseded(page, f.id)));

const linksOf = (page, viewer) => {
  const s = new Set();
  for (const f of visibleFacts(page, viewer)) for (const l of f.links || []) s.add(l);
  return [...s];
};

/* Splits a merged page into the party document and the DM document. A page
   with no party facts has no party copy at all, so the players cannot even
   learn that it exists. */
const split = (page) => {
  const party = page.facts.filter((f) => f.visibility === 'party');
  const dm = page.facts.filter((f) => f.visibility === 'dm');
  const head = { slug: page.slug, title: page.title, kind: page.kind, aliases: page.aliases };
  return {
    party: party.length ? { ...head, facts: party } : null,
    dm: dm.length ? { ...head, facts: dm } : null,
  };
};

const merge = (partyDoc, dmDoc) => {
  const base = partyDoc || dmDoc;
  if (!base) return null;
  const facts = [...(partyDoc?.facts || []), ...(dmDoc?.facts || [])];
  facts.sort((a, b) => (a.seq ?? 0) - (b.seq ?? 0) || (a.id < b.id ? -1 : 1));
  return { slug: base.slug, title: base.title, kind: base.kind, aliases: base.aliases || [], facts };
};

/* Finds pages a line of player text is about: titles and aliases that
   appear in it, whole-word, longest first. */
const mentioned = (pages, text) => {
  const hay = ` ${String(text || '').toLowerCase().replace(/[^a-z0-9']+/g, ' ')} `;
  const hits = [];
  for (const p of Object.values(pages)) {
    const names = [p.title, ...(p.aliases || [])].map((n) => n.toLowerCase().replace(/[^a-z0-9']+/g, ' ').trim()).filter((n) => n.length >= 3);
    if (names.some((n) => hay.includes(` ${n} `))) hits.push(p.slug);
  }
  return hits;
};

/* Pages within `depth` links of the start pages, breadth first, capped. */
const neighborhood = (pages, starts, viewer, { depth = 1, cap = 12 } = {}) => {
  const seen = new Set();
  let frontier = starts.filter((s) => pages[s]);
  for (const s of frontier) seen.add(s);
  for (let d = 0; d < depth && seen.size < cap; d++) {
    const next = [];
    for (const s of frontier) {
      for (const l of linksOf(pages[s], viewer)) {
        if (pages[l] && !seen.has(l) && seen.size < cap) { seen.add(l); next.push(l); }
      }
    }
    frontier = next;
  }
  return [...seen];
};

/* A simple text search for the model's wiki_lookup tool. */
const search = (pages, query, viewer, limit = 5) => {
  const words = String(query || '').toLowerCase().split(/[^a-z0-9']+/).filter((w) => w.length >= 3);
  if (!words.length) return [];
  const scored = [];
  for (const p of Object.values(pages)) {
    const facts = visibleFacts(p, viewer);
    if (!facts.length) continue;
    const title = `${p.title} ${(p.aliases || []).join(' ')}`.toLowerCase();
    const body = facts.map((f) => f.text).join(' ').toLowerCase();
    let score = 0;
    for (const w of words) {
      if (title.includes(w)) score += 5;
      if (body.includes(w)) score += 1;
    }
    if (score) scored.push({ slug: p.slug, score });
  }
  return scored.sort((a, b) => b.score - a.score || (a.slug < b.slug ? -1 : 1)).slice(0, limit).map((s) => s.slug);
};

const render = (page, viewer) => {
  const facts = visibleFacts(page, viewer);
  if (!facts.length) return null;
  const lines = facts.map((f) => `- (${f.id}${f.visibility === 'dm' ? ', DM ONLY' : ''}${f.day != null ? `, day ${f.day}` : ''}) ${f.text}`);
  const aka = page.aliases?.length ? ` (also: ${page.aliases.join(', ')})` : '';
  return `## ${page.title} [${page.kind}]${aka}\n${lines.join('\n')}`;
};

module.exports = {
  KINDS, VISIBILITY, WikiError, slugify, extractLinks, addFact, isSuperseded, visibleFacts,
  linksOf, split, merge, mentioned, neighborhood, search, render,
};
