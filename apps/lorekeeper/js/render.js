/* Turning campaign data into HTML. Pure functions, no DOM, so the tests can
 * run them in node.
 *
 * The log is the source of truth at the table: every roll is drawn from the
 * event the engine wrote (its dice, modifiers and result), never from the
 * DM's prose, so what a player reads about a hit always matches the hit
 * points that changed.
 */

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export const slugify = (title) =>
  String(title || '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/['’]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60);

/* Escapes text, then turns [[Page]] and [[Page|text]] into wiki links. */
export const linkify = (text) =>
  esc(text).replace(/\[\[([^\]|]{1,80})(?:\|([^\]]{0,80}))?\]\]/g, (_, page, shown) =>
    `<a class="wl" href="#" data-page="${slugify(page)}">${shown || page}</a>`);

export const paragraphs = (text) =>
  String(text || '').split(/\n{2,}/).map((p) => p.trim()).filter(Boolean).map((p) => `<p>${linkify(p).replace(/\n/g, '<br>')}</p>`).join('');

export const abilityMod = (score) => Math.floor((score - 10) / 2);
export const signed = (n) => (n >= 0 ? `+${n}` : `${n}`);

export const hpClass = (hp, max) => {
  const f = max ? hp / max : 0;
  return f <= 0 ? 'down' : f <= 0.5 ? 'low' : f < 1 ? 'hurt' : 'full';
};

const d20Badge = (natural) => {
  if (natural == null) return '';
  const cls = natural === 20 ? 'nat20' : natural === 1 ? 'nat1' : '';
  return `<span class="die ${cls}" title="natural roll">${natural}</span>`;
};

const ICONS = {
  check: '\u{1F3B2}', save: '\u{1F6E1}️', attack: '⚔️', spell: '✨', damage: '\u{1F525}',
  heal: '\u{1F49A}', condition: '\u{1F300}', death_save: '\u{1F480}', combat: '\u{1F6A9}', turn: '⏳',
  item: '\u{1F392}', gold: '\u{1FA99}', xp: '⭐', rest: '\u{1F319}', move: '\u{1F5FA}️', time: '\u{1F570}️',
  fact: '\u{1F4DC}', session: '\u{1F56F}️', step: '\u{1F463}', join: '\u{1F91D}', leave: '\u{1F44B}', board: '\u{1F5FA}️',
};

/* One event as an entry in the table log. */
export const eventHtml = (e, { myActorId = null } = {}) => {
  const seq = `data-seq="${e.seq}"`;
  if (e.type === 'narration') return `<article class="ev narration" ${seq}>${paragraphs(e.data?.text)}</article>`;
  if (e.type === 'say') {
    const mine = e.actor && e.actor === myActorId ? ' mine' : '';
    const [who, ...rest] = String(e.summary).split(': ');
    return `<div class="ev say${mine}" ${seq}><span class="who">${esc(who)}</span><span class="line">${esc(rest.join(': '))}</span></div>`;
  }
  if (e.type === 'fact' && e.data?.sealed && !e.data?.page) {
    return `<div class="ev sealed" ${seq} title="Recorded by the DM and sealed with its hash: ${esc(e.data.sealed)}">\u{1F512} The DM records a secret.</div>`;
  }
  if (e.type === 'fact') {
    const page = e.data?.page;
    return `<div class="ev fact" ${seq}><span class="ic">${ICONS.fact}</span><a class="wl" href="#" data-page="${esc(page)}">${esc(String(e.summary).split(': ')[0])}</a>: ${linkify(e.data?.fact?.text || '')}</div>`;
  }
  const ic = ICONS[e.type] || '•';
  const nat = e.data?.natural ?? e.data?.results?.[0]?.natural ?? null;
  // Coloured from the party's side: a creature's hit on a character is bad
  // news even though the creature succeeded. Creature ids start with m.
  let outcome = e.data?.success === true || e.data?.hit === true ? 1 : e.data?.success === false || e.data?.hit === false ? -1 : 0;
  if (/^m\d/.test(e.actor || e.data?.actor || '')) outcome = -outcome;
  outcome = outcome > 0 ? ' good' : outcome < 0 ? ' bad' : '';
  const banner = e.type === 'combat' || e.type === 'turn' ? ' banner' : '';
  return `<div class="ev roll ${esc(e.type)}${outcome}${banner}" ${seq}><span class="ic">${ic}</span>${['check', 'save', 'attack', 'death_save', 'spell'].includes(e.type) ? d20Badge(nat) : ''}<span class="txt">${esc(e.summary)}</span></div>`;
};

/* A character sheet panel from the engine's sheet. */
export const sheetHtml = (a, names) => {
  if (!a) return '<p class="muted">No character yet.</p>';
  const N = names || {};
  const abil = ['str', 'dex', 'con', 'int', 'wis', 'cha'].map((k) =>
    `<div class="ab"><span class="k">${k.toUpperCase()}</span><span class="v">${a.abilities[k]}</span><span class="m">${signed(abilityMod(a.abilities[k]))}</span></div>`).join('');
  const conds = (a.conditions || []).map((c) => `<span class="tag">${esc(c)}</span>`).join('') || '<span class="muted">none</span>';
  const slots = a.slots ? a.slots.max.map((m, i) => `L${i + 1} ${'●'.repeat(m - a.slots.used[i])}${'○'.repeat(a.slots.used[i])}`).join(' &nbsp; ') : '';
  const dying = a.hp <= 0 && !a.death?.dead ? `<p class="dying">Dying: ${a.death.successes} ✔ / ${a.death.failures} ✖${a.death.stable ? ' (stable)' : ''}</p>` : a.death?.dead ? '<p class="dying">Dead.</p>' : '';
  const prof = 2 + Math.floor((a.level - 1) / 4);
  return `
    <header class="sh-head"><h3>${esc(a.name)}</h3><p>Level ${a.level} ${esc(N.race || a.race)} ${esc(N.cls || a.cls)} · ${a.xp} XP</p></header>
    <div class="hpbar ${hpClass(a.hp, a.maxHp)}"><i style="width:${Math.max(0, Math.min(100, (100 * a.hp) / a.maxHp))}%"></i><span>HP ${a.hp}/${a.maxHp}${a.tempHp ? ` +${a.tempHp}` : ''}</span></div>
    ${dying}
    <div class="stats"><div><b>${a.ac}</b><small>AC</small></div><div><b>${a.speed}</b><small>speed</small></div><div><b>+${prof}</b><small>prof</small></div><div><b>${a.hitDice.left}/${a.hitDice.max}</b><small>hit dice</small></div><div><b>${a.gold}</b><small>gold</small></div></div>
    <div class="abilities">${abil}</div>
    <p><b>Skills</b> ${(a.profSkills || []).map((s) => esc(s.replace(/_/g, ' '))).join(', ')}</p>
    <p><b>Weapons</b> ${(a.weapons || []).map((s) => esc(s.replace(/_/g, ' '))).join(', ')}</p>
    ${a.spells?.length ? `<p><b>Spells</b> ${a.spells.map((s) => esc(s.replace(/_/g, ' '))).join(', ')}</p><p class="slots">${slots}</p>` : ''}
    <p><b>Conditions</b> ${conds}</p>
    <p><b>Pack</b> ${(a.inventory || []).map((i) => esc(i.qty > 1 ? `${i.name} ×${i.qty}` : i.name)).join(', ')}</p>`;
};

/* A wiki page from its party facts. Superseded facts are struck through. */
export const pageHtml = (p) => {
  if (!p) return '<p class="muted">Nobody at the table knows anything about that yet.</p>';
  const replaced = new Set(p.facts.map((f) => f.supersedes).filter(Boolean));
  const facts = p.facts.map((f) => `<li class="${replaced.has(f.id) ? 'past' : ''}">${linkify(f.text)}${f.day != null ? ` <small>day ${f.day}</small>` : ''}</li>`).join('');
  return `<h3>${esc(p.title)} <small class="kind">${esc(p.kind)}</small></h3>${p.aliases?.length ? `<p class="muted">Also: ${esc(p.aliases.join(', '))}</p>` : ''}<ul class="facts">${facts}</ul>`;
};
