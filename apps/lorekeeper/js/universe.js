/* The universe screen: its laws, the campaigns set in it, the canon they have
 * made together, and the people in it. The host can edit, strike and remove;
 * everything goes through Cloud Functions (net.js), which check it again. */

import * as net from './net.js';
import { fold, struckFacts } from './canon.js';
import { esc, linkify, slugify } from './render.js';

const $ = (s, el = document) => el.querySelector(s);

const u = { id: null, doc: null, canon: [], page: null, uid: null, unsub: [], editing: false };

const isHost = () => u.doc?.hostUid === u.uid;
const sourceName = (cid) => u.doc.campaigns?.[cid]?.name || 'an old tale';

export const closeUniverse = () => { for (const f of u.unsub) f(); Object.assign(u, { id: null, doc: null, canon: [], page: null, unsub: [], editing: false }); };

export const openUniverse = (id, uid, { shown, gone }) => {
  if (u.id === id) return;
  closeUniverse();
  Object.assign(u, { id, uid });
  $('#u-search').value = '';
  $('#u-error').textContent = '';
  u.unsub.push(net.watchUniverse(id, (d) => {
    if (!d || !d.members?.[uid]) { gone(); return; }
    const first = !u.doc;
    u.doc = d;
    if (first) shown();
    render();
  }, gone));
  u.unsub.push(net.watchCanon(id, (docs) => { u.canon = docs; if (u.doc) renderCanon(); }));
};

const render = () => {
  const d = u.doc;
  const host = isHost();
  $('#u-name').textContent = d.name;
  $('#u-code').textContent = d.code;
  $('#u-laws').textContent = d.laws || (host ? 'None yet. How does magic work here? What technology is there? What is impossible? The DM holds every campaign in this universe to what you write.' : 'The host has not written any yet.');
  $('#u-laws').classList.toggle('muted', !d.laws);
  $('#u-edit').hidden = !host || u.editing;
  $('#u-laws').hidden = u.editing;
  $('#u-form').hidden = !u.editing;

  const camps = Object.entries(d.campaigns || {}).sort((a, b) => a[1].name.localeCompare(b[1].name));
  $('#u-campaigns').innerHTML = camps.map(([cid, c]) => {
    const mine = net.campaignIds().includes(cid);
    const out = (d.struck || []).includes(cid);
    const about = [c.era, `run by ${c.ownerName}`, `${c.players} at the table`, c.canon ? (out ? 'left out of canon by the host' : '') : 'not canon'].filter(Boolean).map(esc).join(' · ');
    return `<li class="urow"><div><b>${esc(c.name)}</b><small class="muted">${about}</small></div>${mine ? `<a class="btn" href="#c=${cid}">Open</a>` : c.open ? `<button class="primary" data-walkin="${cid}">Join</button>` : '<small class="muted">needs a code</small>'}${host && c.canon ? `<button class="ghost" data-${out ? 'restore' : 'strike'}="${cid}">${out ? 'Put back in canon' : 'Leave out of canon'}</button>` : ''}</li>`;
  }).join('') || '<li class="muted">None yet. Start the first one.</li>';

  $('#u-people').innerHTML = Object.entries(d.members).sort((a, b) => a[1].name.localeCompare(b[1].name)).map(([id, m]) =>
    `<li class="urow"><div><b>${esc(m.name)}</b>${id === d.hostUid ? '<small class="muted">host</small>' : ''}</div>${host && id !== d.hostUid ? `<button class="ghost" data-remove="${esc(id)}">Remove</button>` : ''}</li>`).join('');
  const gone = Object.entries(d.banned || {}).filter(([id]) => !d.members[id]);
  $('#u-gone').hidden = !host || !gone.length;
  $('#u-gone').innerHTML = `<h3>Removed</h3><ul class="list">${gone.map(([id, name]) => `<li class="urow"><div><b>${esc(name)}</b></div><button class="ghost" data-readmit="${esc(id)}">Let back in</button></li>`).join('')}</ul>`;
  renderCanon();
};

const renderCanon = () => {
  const pages = fold(u.canon, u.doc.struck);
  const q = $('#u-search').value.trim().toLowerCase();
  const hits = Object.values(pages).filter((p) => !q || p.title.toLowerCase().includes(q) || p.facts.some((f) => f.text.toLowerCase().includes(q)));
  const byKind = {};
  for (const p of hits) (byKind[p.kind] = byKind[p.kind] || []).push(p);
  $('#u-canon').innerHTML = Object.keys(byKind).sort().map((k) => `<h4>${esc(k)}</h4><ul class="list tight">${byKind[k].sort((a, b) => a.title.localeCompare(b.title)).map((p) => `<li><a class="ul" href="#" data-page="${esc(p.slug)}">${esc(p.title)}</a></li>`).join('')}</ul>`).join('')
    || `<p class="muted">${q ? 'Nothing in canon matches.' : 'Canon fills in as campaigns are played.'}</p>`;
  const p = u.page && pages[u.page];
  $('#u-page').innerHTML = !u.page ? '' : !p ? '<p class="muted">Canon says nothing about that yet.</p>'
    : `<h3>${esc(p.title)} <small class="kind">${esc(p.kind)}</small></h3><ul class="facts">${p.facts.map((f) => `<li>${linkify(f.text)} <small>${esc(sourceName(f.from))}</small>${isHost() ? ` <button class="mini" data-strike="${esc(`${f.from}/${p.slug}/${f.id}`)}">Strike</button>` : ''}</li>`).join('')}</ul>`;
  const struck = isHost() ? struckFacts(u.canon, u.doc.struck) : [];
  $('#u-struck').hidden = !struck.length;
  $('#u-struck-list').innerHTML = struck.map((s) => `<li><b>${esc(s.title)}</b>: ${esc(s.text)} <button class="mini" data-restore="${esc(s.key)}">Put back</button></li>`).join('');
};

const act = async (btn, fn) => {
  $('#u-error').textContent = '';
  btn.disabled = true;
  try { await fn(); } catch (err) { $('#u-error').textContent = err.message; $('#u-error').scrollIntoView({ block: 'nearest' }); }
  btn.disabled = false;
};
const change = (action, more) => net.api.universe({ universe: u.id, action, ...more });

$('#universe').addEventListener('click', (e) => {
  // Links inside canon open canon pages, not the campaign's wiki.
  const a = e.target.closest('a.ul, a.wl');
  if (a) {
    e.preventDefault();
    e.stopPropagation();
    u.page = slugify(a.dataset.page);
    renderCanon();
    $('#u-page').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    return;
  }
  const b = e.target.closest('button');
  if (!b) return;
  const d = b.dataset;
  if (d.strike) act(b, () => change('strike', { key: d.strike }));
  else if (d.restore) act(b, () => change('restore', { key: d.restore }));
  else if (d.readmit) act(b, () => change('readmit', { uid: d.readmit }));
  else if (d.walkin) act(b, async () => { const { cid } = await net.api.join({ cid: d.walkin, name: u.doc.members[u.uid].name }); location.hash = `c=${cid}`; });
  else if (d.remove && confirm(`Remove ${u.doc.members[d.remove].name}? They leave every campaign here and cannot come back unless you let them. Campaigns they run become yours. What they did stays in canon unless you strike it.`)) act(b, () => change('remove', { uid: d.remove }));
});

$('#u-search').addEventListener('input', () => { if (u.doc) renderCanon(); });
$('#u-edit').addEventListener('click', () => {
  u.editing = true;
  $('#u-set-name').value = u.doc.name;
  $('#u-set-laws').value = u.doc.laws || '';
  $('#u-set-budget').value = u.doc.settings?.dailyBudgetUsd ?? 5;
  render();
});
$('#u-cancel').addEventListener('click', () => { u.editing = false; render(); });
$('#u-form').addEventListener('submit', (e) => {
  e.preventDefault();
  act(e.submitter, async () => {
    await change('edit', { name: $('#u-set-name').value, laws: $('#u-set-laws').value, dailyBudgetUsd: Number($('#u-set-budget').value) });
    u.editing = false;
    render();
  });
});
$('#u-new').addEventListener('click', () => { location.hash = `new=${u.id}`; });
