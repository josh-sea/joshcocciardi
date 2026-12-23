// ---------------------------------------------------------------------------
// Lorekeeper: a universe's canon.
//
// A universe holds campaigns that share one world. Each campaign keeps its
// own wiki, and what its players have learned is copied to the universe as
// that campaign's contribution, one document per page. Canon is the sum of
// the contributions, put together when it is read, so two tables playing at
// once never overwrite each other and a campaign can be taken out whole.
//
// Only party facts are contributed. A DM's unrevealed secrets stay with the
// campaign they belong to.
//
// The host can strike a fact or a whole campaign. Strikes are kept on the
// universe ("cid" or "cid/slug/factId"), so a campaign that contributes again
// does not undo them.
//
// The page puts canon together the same way: apps/lorekeeper/js/canon.js.
// ---------------------------------------------------------------------------

const W = require('./wiki');

const contributionId = (cid, slug) => `${cid}__${slug}`;

/* One campaign's page as a contribution, or null if its players know nothing. */
const contribution = (cid, page) => {
  const { party } = W.split(page);
  return party ? { cid, slug: party.slug, title: party.title, kind: party.kind, aliases: party.aliases || [], facts: party.facts } : null;
};

/* Contributions → pages { slug: { slug, title, kind, aliases, facts } }, with
   each fact marked with the campaign it came from. Older contributions first. */
const fold = (docs, struck = [], { except = null } = {}) => {
  const gone = new Set(struck);
  const pages = {};
  const list = docs.filter((d) => d.cid !== except && !gone.has(d.cid)).sort((a, b) => (a.at || 0) - (b.at || 0) || (a.cid < b.cid ? -1 : 1));
  for (const d of list) {
    const replaced = new Set(d.facts.map((f) => f.supersedes).filter(Boolean));
    const facts = d.facts.filter((f) => !replaced.has(f.id) && !gone.has(`${d.cid}/${d.slug}/${f.id}`));
    if (!facts.length) continue;
    const p = pages[d.slug] || (pages[d.slug] = { slug: d.slug, title: d.title, kind: d.kind, aliases: [], facts: [] });
    for (const a of d.aliases || []) if (!p.aliases.includes(a)) p.aliases.push(a);
    for (const f of facts) p.facts.push({ id: f.id, text: f.text, visibility: 'party', links: f.links || [], from: d.cid });
  }
  return pages;
};

const sourceName = (universe, cid) => {
  const c = universe.campaigns?.[cid];
  return c ? `"${c.name}"${c.era ? `, ${c.era}` : ''}` : 'an old tale';
};

const render = (page, universe) => {
  const aka = page.aliases.length ? ` (also: ${page.aliases.join(', ')})` : '';
  return `## ${page.title} [${page.kind}]${aka}\n${page.facts.map((f) => `- (from ${sourceName(universe, f.from)}) ${f.text}`).join('\n')}`;
};

const MAX_CANON_CHARS = 6000;

/* What the DM is told of the universe this turn: its laws, and the canon that
   touches the moment (the same starting pages as the campaign's own wiki). */
const describe = (universe, starts, text) => {
  if (!universe) return '';
  const pages = universe.pages || {};
  const out = [`# Universe: ${universe.name}`];
  if (universe.era) out.push(`This campaign is set: ${universe.era}`);
  out.push(universe.laws ? `Its laws, which nothing here may break:\n${universe.laws}` : 'Its host has set no special laws.');
  const all = Object.keys(pages);
  if (!all.length) return out.join('\n');
  const from = [...new Set([...W.mentioned(pages, text), ...starts])];
  const near = W.neighborhood(pages, from, 'party', { depth: 1, cap: 10 });
  let budget = MAX_CANON_CHARS;
  const shown = [];
  for (const s of near) {
    const r = render(pages[s], universe);
    if (r.length > budget) continue;
    budget -= r.length;
    shown.push(s);
    out.push(shown.length === 1 ? `\nCanon from other campaigns here (this party has not learned it unless their own wiki says so):\n${r}` : `\n${r}`);
  }
  const rest = all.filter((s) => !shown.includes(s)).map((s) => pages[s].title);
  if (rest.length) out.push(`\nOther canon pages (use wiki_lookup): ${rest.slice(-40).join(', ')}${rest.length > 40 ? ', ...' : ''}`);
  return out.join('\n');
};

module.exports = { contributionId, contribution, fold, render, describe };
