/* A universe's canon, put together from what each campaign contributed. The
 * same rule the DM's side uses (functions/lorekeeper/canon.js), so the page
 * shows what the DM is told. Pure, so the tests can hold the two together. */
export const fold = (docs, struck = []) => {
  const gone = new Set(struck);
  const pages = {};
  const list = docs.filter((d) => !gone.has(d.cid)).sort((a, b) => (a.at || 0) - (b.at || 0) || (a.cid < b.cid ? -1 : 1));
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

/* The facts the host has struck, so they can be put back. */
export const struckFacts = (docs, struck = []) => struck.map((key) => {
  const [cid, slug, id] = key.split('/');
  const d = slug && docs.find((x) => x.cid === cid && x.slug === slug);
  const f = d && d.facts.find((x) => x.id === id);
  return f ? { key, title: d.title, text: f.text } : null;
}).filter(Boolean);
