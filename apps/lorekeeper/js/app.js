/* Lorekeeper: the table.
 *
 * Screens: sign in, campaigns (join, start, API key), character builder,
 * and the play screen (the log, the live narration, the turn box, and the
 * sheet / party / wiki / ledger tabs). The page reads live from Firestore
 * and the Realtime Database and changes nothing itself: every action is a
 * Cloud Function call (net.js).
 */

import * as net from './net.js';
import * as O from './options.js';
import { esc, eventHtml, sheetHtml, pageHtml, paragraphs, hpClass, slugify } from './render.js';
import { openUniverse, closeUniverse } from './universe.js';
import { isWaiting } from './entrance.js';
import { createMapView } from './mapview.js';
import { NARRATOR, bookOf, bookText, bookEpub, drawCover, fileName, proseHtml, behind } from './book.js';

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];

const state = {
  user: null,
  campaigns: [],
  universes: [],
  cid: null,
  campaign: null,
  actors: {},
  events: [],
  wiki: {},
  maps: {},
  chapters: [],
  live: null,
  page: null,
  unsub: [],
  busy: false,
};

const show = (screen) => { document.body.dataset.screen = screen; };

const stopWatching = () => { for (const u of state.unsub) u(); state.unsub = []; };

// ── Sign in and home ──────────────────────────────────────────────────────

let homeUnsub = null;
let universesUnsub = null;
net.onUser((user) => {
  state.user = user;
  if (homeUnsub) { homeUnsub(); homeUnsub = null; }
  if (universesUnsub) { universesUnsub(); universesUnsub = null; }
  if (!user) { stopWatching(); closeUniverse(); show('signin'); return; }
  $('#whoami').textContent = user.displayName || user.email || '';
  if (!$('#join-name').value) $('#join-name').value = (user.displayName || '').split(' ')[0];
  if (!$('#new-player').value) $('#new-player').value = (user.displayName || '').split(' ')[0];
  if (!$('#nu-player').value) $('#nu-player').value = (user.displayName || '').split(' ')[0];
  for (const el of $$('.admin-only')) el.hidden = !net.isAdmin();
  homeUnsub = net.watchMyCampaigns(user.uid, (list) => { state.campaigns = list; renderCampaigns(); }, () => {});
  universesUnsub = net.watchMyUniverses(user.uid, (list) => { state.universes = list; renderUniverses(); renderCampaigns(); }, () => {});
  route();
});

$('#btn-signin').addEventListener('click', () => net.signIn().catch((e) => alert(e.message)));
$('#btn-signout').addEventListener('click', () => net.signOut());

const renderUniverses = () => {
  $('#universes').innerHTML = state.universes.map((u) => {
    const n = Object.keys(u.campaigns || {}).length;
    return `<li><a href="#u=${u.id}"><b>${esc(u.name)}</b><span class="muted">${n} campaign${n === 1 ? '' : 's'} · ${u.memberUids.length} ${u.memberUids.length === 1 ? 'person' : 'people'}${u.hostUid === state.user.uid ? ' · you host it' : ''}</span></a></li>`;
  }).join('');
  $('#no-universes').hidden = state.universes.length > 0;
  $('#card-new').hidden = !state.universes.length;
  const sel = $('#new-universe');
  const was = wantUniverse || sel.value;
  sel.innerHTML = state.universes.map((u) => `<option value="${u.id}">${esc(u.name)}</option>`).join('');
  if (state.universes.some((u) => u.id === was)) { sel.value = was; wantUniverse = null; }
};
let wantUniverse = null;
const universeName = (c) => state.universes.find((u) => u.id === c.universeId)?.name;

const renderCampaigns = () => {
  const ul = $('#campaigns');
  ul.innerHTML = state.campaigns.map((c) => {
    const me = c.members?.[state.user.uid];
    const role = c.ownerUid === state.user.uid ? 'you run it' : me?.characterId ? 'playing' : 'no character yet';
    return `<li><a href="#c=${c.id}"><b>${esc(c.name)}</b><span class="muted">${Object.keys(c.members || {}).length} at the table · ${role}${c.started ? '' : ' · not begun'} · ${c.universeId ? esc(universeName(c) || 'in a universe') : 'not in a universe'}</span></a></li>`;
  }).join('');
  $('#no-campaigns').hidden = state.campaigns.length > 0;
};

$('#form-join').addEventListener('submit', async (e) => {
  e.preventDefault();
  const btn = e.submitter;
  btn.disabled = true;
  try {
    const { cid, universe } = await net.api.join({ code: $('#join-code').value, name: $('#join-name').value });
    location.hash = cid ? `c=${cid}` : `u=${universe}`;
  } catch (err) { alert(err.message); }
  btn.disabled = false;
});

$('#form-new').addEventListener('submit', async (e) => {
  e.preventDefault();
  const btn = e.submitter;
  btn.disabled = true;
  try {
    const { cid } = await net.api.createCampaign({ universe: $('#new-universe').value, era: $('#new-era').value, open: $('#new-open').checked, name: $('#new-name').value, premise: $('#new-premise').value, tone: $('#new-tone').value, playerName: $('#new-player').value });
    location.hash = `c=${cid}`;
  } catch (err) { alert(err.message); }
  btn.disabled = false;
});

$('#form-universe').addEventListener('submit', async (e) => {
  e.preventDefault();
  const btn = e.submitter;
  btn.disabled = true;
  try {
    const { universe } = await net.api.universe({ action: 'create', name: $('#nu-name').value, laws: $('#nu-laws').value, playerName: $('#nu-player').value });
    $('#nu-name').value = '';
    $('#nu-laws').value = '';
    location.hash = `u=${universe}`;
  } catch (err) { alert(err.message); }
  btn.disabled = false;
});

$('#form-key').addEventListener('submit', async (e) => {
  e.preventDefault();
  const v = $('#api-key').value.trim();
  if (!v) return;
  $('#key-status').textContent = 'Saving…';
  try { await net.api.setKey({ apiKey: v }); $('#api-key').value = ''; $('#key-status').textContent = 'Saved. Checking…'; await checkKey(); }
  catch (err) { $('#key-status').textContent = err.message; }
});
const checkKey = async () => {
  try { const r = await net.api.keyStatus({}); $('#key-status').textContent = r.message; }
  catch (err) { $('#key-status').textContent = err.message; }
};
$('#btn-check-key').addEventListener('click', checkKey);

for (const b of $$('.back')) b.addEventListener('click', () => { location.hash = ''; });

// ── Routing ───────────────────────────────────────────────────────────────

const route = () => {
  if (!state.user) return;
  const un = location.hash.match(/^#u=([A-Za-z0-9]+)/);
  if (!un) closeUniverse();
  const m = location.hash.match(/^#c=([A-Za-z0-9]+)/);
  if (!m) { stopWatching(); state.cid = null; }
  if (un) {
    show('loading');
    openUniverse(un[1], state.user.uid, { shown: () => show('universe'), gone: () => { alert('That universe is gone, or you are not in it.'); location.hash = ''; } });
    return;
  }
  if (!m) {
    show('home');
    const start = location.hash.match(/^#new=([A-Za-z0-9]+)/);
    if (start) { wantUniverse = start[1]; renderUniverses(); $('#card-new').scrollIntoView(); $('#new-name').focus(); }
    return;
  }
  if (state.cid !== m[1]) openCampaign(m[1]);
};
window.addEventListener('hashchange', route);

const openCampaign = (cid) => {
  stopWatching();
  Object.assign(state, { cid, campaign: null, actors: {}, events: [], wiki: {}, maps: {}, chapters: [], live: null, page: null });
  $('#book-voice').innerHTML = '';
  $('#book-error').textContent = '';
  $('#log').innerHTML = '';
  show('loading');
  state.unsub.push(net.watchCampaign(cid, (c) => {
    if (!c) { alert('That campaign is gone, or you are not in it.'); location.hash = ''; return; }
    state.campaign = c;
    const me = c.members?.[state.user.uid];
    if (!me) { location.hash = ''; return; }
    if (!me.characterId) { if (document.body.dataset.screen !== 'builder') openBuilder(); return; }
    if (document.body.dataset.screen !== 'play') show('play');
    renderPlay();
  }, () => { alert('You are not in that campaign.'); location.hash = ''; }));
  state.unsub.push(net.watchActors(cid, (a) => { state.actors = a; renderSide(); renderLobby(); renderMap(); renderTurnBox(); }));
  state.unsub.push(net.watchEvents(cid, (ev) => { state.events = ev; renderLog(); renderLobby(); renderTurnBox(); renderBook(); }));
  state.unsub.push(net.watchWiki(cid, (w) => { state.wiki = w; renderWiki(); }));
  state.unsub.push(net.watchMaps(cid, (m) => { state.maps = m; renderMap(); if ($('#dlg-maps').open) renderMapList(); }));
  state.unsub.push(net.watchNovella(cid, (ch) => { state.chapters = ch; renderBook(); }));
  state.unsub.push(net.watchLive(cid, (l) => { state.live = l; renderLive(); }));
};

// ── Character builder ─────────────────────────────────────────────────────

const builder = { race: 'human', cls: 'fighter', scores: {}, skills: new Set() };

const openBuilder = () => {
  show('builder');
  builder.scores = { ...O.CLASSES[builder.cls].suggest };
  renderBuilder();
};

const renderBuilder = () => {
  $('#ch-races').innerHTML = O.RACE_KEYS.map((k) => `<button type="button" class="choice${builder.race === k ? ' on' : ''}" data-race="${k}"><b>${O.RACES[k].name}</b><small>${O.RACES[k].blurb}</small></button>`).join('');
  $('#ch-classes').innerHTML = O.CLASS_KEYS.map((k) => `<button type="button" class="choice${builder.cls === k ? ' on' : ''}" data-cls="${k}"><b>${O.CLASSES[k].name}</b><small>${O.CLASSES[k].blurb}</small></button>`).join('');
  $('#ch-scores').innerHTML = O.ABILITIES.map((a) => `<label><span>${O.ABILITY_NAMES[a]}</span><select data-ab="${a}">${O.STANDARD_ARRAY.map((v) => `<option ${builder.scores[a] === v ? 'selected' : ''}>${v}</option>`).join('')}</select></label>`).join('');
  const C = O.CLASSES[builder.cls];
  for (const s of [...builder.skills]) if (!C.skills.includes(s)) builder.skills.delete(s);
  $('#ch-skills').innerHTML = C.skills.map((s) => `<button type="button" class="choice${builder.skills.has(s) ? ' on' : ''}" data-skill="${s}">${O.skillName(s)}</button>`).join('');
  $('#ch-skill-count').textContent = `pick ${C.picks} (${builder.skills.size} chosen)`;
  const used = Object.values(builder.scores).sort((a, b) => b - a).join();
  $('#ch-error').textContent = used === O.STANDARD_ARRAY.join() ? '' : 'Each score from the array is used exactly once.';
};

$('#form-char').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-race],button[data-cls],button[data-skill]');
  if (!b) return;
  if (b.dataset.race) builder.race = b.dataset.race;
  if (b.dataset.cls) { builder.cls = b.dataset.cls; builder.scores = { ...O.CLASSES[builder.cls].suggest }; }
  if (b.dataset.skill) {
    const s = b.dataset.skill;
    if (builder.skills.has(s)) builder.skills.delete(s);
    else if (builder.skills.size < O.CLASSES[builder.cls].picks) builder.skills.add(s);
  }
  renderBuilder();
});

$('#form-char').addEventListener('change', (e) => {
  const sel = e.target.closest('select[data-ab]');
  if (!sel) return;
  // Swap: whichever ability held the new value takes the old one.
  const ab = sel.dataset.ab;
  const v = Number(sel.value);
  const other = Object.keys(builder.scores).find((k) => k !== ab && builder.scores[k] === v);
  if (other) builder.scores[other] = builder.scores[ab];
  builder.scores[ab] = v;
  renderBuilder();
});

$('#form-char').addEventListener('submit', async (e) => {
  e.preventDefault();
  const btn = e.submitter;
  btn.disabled = true;
  $('#ch-error').textContent = '';
  try {
    await net.api.createCharacter({ cid: state.cid, name: $('#ch-name').value, race: builder.race, cls: builder.cls, scores: builder.scores, skills: [...builder.skills], description: $('#ch-desc').value });
    show('play');
    renderPlay();
  } catch (err) { $('#ch-error').textContent = err.message; }
  btn.disabled = false;
});

// ── Play ──────────────────────────────────────────────────────────────────

const myActorId = () => state.campaign?.members?.[state.user.uid]?.characterId || null;
const waitingToEnter = () => begun() && isWaiting(state.actors[myActorId()], state.campaign?.members?.[state.user?.uid], state.events);
const isOwner = () => state.campaign?.ownerUid === state.user?.uid;

const renderPlay = () => {
  const c = state.campaign;
  if (!c) return;
  $('#camp-name').textContent = c.name;
  const hour = String(c.scene?.hour ?? 8).padStart(2, '0');
  $('#camp-when').textContent = c.started ? `Day ${c.scene?.day ?? 1}, ${hour}:00${c.scene?.location && state.wiki[c.scene.location] ? ` · ${state.wiki[c.scene.location].title}` : ''}` : 'Not begun';
  $('#camp-code').textContent = c.code;
  $('#btn-settings').hidden = !isOwner();
  $('#btn-maps').hidden = !isOwner();
  renderMap();
  renderCombat();
  renderLobby();
  renderSide();
  renderTurnBox();
};

const renderCombat = () => {
  const c = state.campaign;
  const box = $('#combat');
  if (!c?.combat) { box.hidden = true; return; }
  box.hidden = false;
  const creatures = Object.fromEntries((c.public?.creatures || []).map((x) => [x.id, x]));
  const chips = c.combat.order.map((o, i) => {
    const pc = state.actors[o.id];
    const cr = creatures[o.id];
    const name = pc?.name || cr?.name || o.id;
    const status = pc ? `${pc.hp}/${pc.maxHp}` : cr?.status || '';
    const cls = pc ? hpClass(pc.hp, pc.maxHp) : cr?.status === 'dead' ? 'down' : cr?.status === 'bloodied' ? 'low' : cr?.status === 'wounded' ? 'hurt' : 'full';
    return `<span class="chip ${cls}${i === c.combat.turn ? ' now' : ''}${pc ? ' pc' : ''}"><b>${esc(name)}</b><small>${esc(status)}</small></span>`;
  }).join('');
  box.innerHTML = `<span class="round">Round ${c.combat.round}</span>${chips}`;
};

/* Begun means the DM has spoken. An opening that failed can be tried again. */
const begun = () => !!state.campaign?.started
  && (state.events.length === 0 || state.events[0].seq > 1 || state.events.some((e) => e.type === 'narration' && e.data?.model));

const renderLobby = () => {
  const c = state.campaign;
  const box = $('#lobby');
  if (!c || begun()) { box.hidden = true; return; }
  box.hidden = false;
  const rows = Object.entries(c.members || {}).map(([uid, m]) => {
    const a = m.characterId && state.actors[m.characterId];
    return `<li><b>${esc(m.name)}</b> ${a ? `plays <i>${esc(a.name)}</i>, ${esc(O.RACES[a.race]?.name || a.race)} ${esc(O.CLASSES[a.cls]?.name || a.cls)}` : '<span class="muted">is making a character</span>'}${uid === c.ownerUid ? ' <small class="muted">(owner)</small>' : ''}</li>`;
  }).join('');
  box.innerHTML = `<h2>Gathering the party</h2><p>Share the code <b class="code">${esc(c.code)}</b> with your players.</p><ul class="list">${rows}</ul>${isOwner() ? '<button id="btn-begin" class="primary">Begin the adventure</button><p class="muted">The DM builds the opening scene into the wiki and narrates it. Takes up to a minute.</p>' : '<p class="muted">The owner will begin when everyone is ready.</p>'}`;
  const b = $('#btn-begin');
  if (b) b.onclick = async () => {
    b.disabled = true;
    b.textContent = 'The DM is preparing…';
    try { await net.api.begin({ cid: state.cid }); } catch (err) { alert(err.message); b.disabled = false; b.textContent = 'Begin the adventure'; }
  };
};

const renderLog = () => {
  const log = $('#log');
  const nearBottom = log.scrollHeight - log.scrollTop - log.clientHeight < 120;
  const me = myActorId();
  log.innerHTML = state.events.map((e) => eventHtml(e, { myActorId: me })).join('');
  $('#ledger-head').textContent = state.events.length ? `Event ${state.events[state.events.length - 1].seq}, head ${state.events[state.events.length - 1].hash.slice(0, 16)}…` : 'No events yet.';
  if (nearBottom) log.scrollTop = log.scrollHeight;
};

const renderLive = () => {
  const l = state.live;
  const box = $('#live');
  const active = l && l.status === 'thinking';
  box.hidden = !active;
  if (active) {
    $('.live-who', box).textContent = l.mode === 'setup' ? 'The DM is setting the scene…' : l.mode === 'enter' ? `${l.who} is about to arrive…` : `${l.who} acts. The DM is resolving it…`;
    $('.live-text', box).innerHTML = l.text ? paragraphs(l.text) : '<span class="quill">…</span>';
    const log = $('#log');
    log.scrollTop = log.scrollHeight;
  }
  state.busy = !!active;
  renderTurnBox();
};

const renderTurnBox = () => {
  const c = state.campaign;
  const form = $('#form-turn');
  form.hidden = !begun();
  const turnOf = c?.public?.turnOf;
  let hint = 'What do you do?';
  if (turnOf && turnOf.kind === 'pc') hint = turnOf.ownerUid === state.user?.uid ? `Your turn, ${turnOf.name}. What do you do?` : `It is ${turnOf.name}'s turn.`;
  const waiting = waitingToEnter();
  if (waiting) hint = 'How do you arrive? Leave this empty to let the DM decide.';
  $('#entrance').hidden = !waiting;
  if (waiting) $('#entrance').textContent = `${state.actors[myActorId()].name} is not in the story yet. Read what has happened so far, then make your entrance.`;
  $('#turn-text').placeholder = hint;
  $('#btn-act').disabled = state.busy;
  $('#btn-act').textContent = state.busy ? 'Waiting…' : waiting ? 'Enter' : 'Act';
};

$('#form-turn').addEventListener('submit', async (e) => {
  e.preventDefault();
  const text = $('#turn-text').value.trim();
  if ((!text && !waitingToEnter()) || state.busy) return;
  $('#turn-error').textContent = '';
  state.busy = true;
  renderTurnBox();
  try {
    const r = await net.api.turn({ cid: state.cid, text });
    $('#turn-text').value = '';
    if (r.error) $('#turn-error').textContent = r.error;
  } catch (err) {
    $('#turn-error').textContent = err.message;
  }
  state.busy = false;
  renderTurnBox();
});

$('#turn-text').addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); $('#form-turn').requestSubmit(); }
});

// ── The map ───────────────────────────────────────────────────────────────

let noteTimer = null;
const mapNote = (text) => {
  $('#map-note').textContent = text;
  clearTimeout(noteTimer);
  noteTimer = setTimeout(() => { $('#map-note').textContent = ''; }, 4000);
};

const mapView = createMapView($('#map-canvas'), {
  onNote: mapNote,
  onMove: (actorId, x, y) => net.api.move({ cid: state.cid, actorId, x, y }),
});

const renderMap = () => {
  const c = state.campaign;
  const doc = c?.board ? state.maps[c.board.mapId] : null;
  $('#mapbox').hidden = !doc;
  mapView.update(doc, { campaign: c, actors: state.actors, uid: state.user?.uid, myId: myActorId() });
};

$('#map-me').addEventListener('click', () => mapView.centre());
$('#map-fit').addEventListener('click', () => mapView.fit());
$('#map-size').addEventListener('click', () => {
  const box = $('#mapbox');
  const next = { '': 'tall', tall: 'small', small: '' }[box.dataset.size || ''];
  box.dataset.size = next;
});

const renderMapList = () => {
  const on = state.campaign?.board?.mapId;
  const list = Object.values(state.maps).sort((a, b) => (a.addedAt || 0) - (b.addedAt || 0));
  $('#map-list').innerHTML = list.map((m) => `<li class="maprow"><span><b>${esc(m.name)}</b> <small class="muted">${m.map.width}×${m.map.height}${m.place && state.wiki[m.place] ? ` · ${esc(state.wiki[m.place].title)}` : ''}${m.id === on ? ' · on the table' : ''}</small></span>${m.id === on ? '' : `<button type="button" class="ghost" data-map-show="${esc(m.id)}">Show</button>`}<button type="button" class="ghost" data-map-delete="${esc(m.id)}">Delete</button></li>`).join('') || '<li class="muted">No maps yet.</li>';
  $('#map-hide').hidden = !on;
};

const mapAction = async (data) => {
  $('#map-error').textContent = '';
  $('#dlg-maps').classList.add('busy');
  try { await net.api.map({ cid: state.cid, ...data }); if (data.action !== 'delete') $('#dlg-maps').close(); }
  catch (err) { $('#map-error').textContent = err.message; }
  $('#dlg-maps').classList.remove('busy');
};
const addMapText = (text, missing) => {
  let map = null;
  try { map = JSON.parse(text); } catch { /* handled below */ }
  if (!map || map.format !== 'battle-map') { $('#map-error').textContent = missing; return; }
  mapAction({ action: 'add', map });
};

$('#btn-maps').addEventListener('click', () => { $('#map-error').textContent = ''; renderMapList(); $('#dlg-maps').showModal(); });
$('#map-close').addEventListener('click', () => $('#dlg-maps').close());
$('#map-hide').addEventListener('click', () => mapAction({ action: 'hide' }));
$('#map-add-current').addEventListener('click', () => {
  let text = null;
  try { text = localStorage.getItem('battle-map:current'); } catch { /* private mode */ }
  addMapText(text, 'There is no map in Battle Map on this device yet. Draw one there first, or add a file.');
});
$('#map-file').addEventListener('change', async (e) => {
  const f = e.target.files[0];
  e.target.value = '';
  if (f) addMapText(await f.text(), 'That is not a Battle Map file. Use Save in Battle Map to make one.');
});
$('#map-list').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  if (b.dataset.mapShow) mapAction({ action: 'show', mapId: b.dataset.mapShow });
  if (b.dataset.mapDelete && confirm('Delete this map from the campaign?')) mapAction({ action: 'delete', mapId: b.dataset.mapDelete });
});

// ── Side panel ────────────────────────────────────────────────────────────

$('.tabs').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-tab]');
  if (!b) return;
  for (const t of $$('.tabs button')) t.classList.toggle('on', t === b);
  for (const t of $$('.tab')) t.hidden = t.id !== `tab-${b.dataset.tab}`;
});

const NAMES = (a) => ({ race: O.RACES[a.race]?.name, cls: O.CLASSES[a.cls]?.name });

const renderSide = () => {
  const me = state.actors[myActorId()];
  $('#tab-sheet').innerHTML = me ? sheetHtml(me, NAMES(me)) : '<p class="muted">No character yet.</p>';
  const pcs = Object.values(state.actors).filter((a) => a.kind === 'pc');
  $('#tab-party').innerHTML = pcs.map((a) => `<div class="pmember"><b>${esc(a.name)}</b> <small class="muted">L${a.level} ${esc(NAMES(a).race)} ${esc(NAMES(a).cls)}${a.arriving ? ' · not in the story yet' : a.left ? ' · has left' : ''}</small><div class="hpbar ${hpClass(a.hp, a.maxHp)}"><i style="width:${Math.max(0, (100 * a.hp) / a.maxHp)}%"></i><span>${a.hp}/${a.maxHp} · AC ${a.ac}${a.conditions.length ? ` · ${esc(a.conditions.join(', '))}` : ''}</span></div>${a.description ? `<p class="muted">${esc(a.description)}</p>` : ''}</div>`).join('') || '<p class="muted">No one yet.</p>';
  renderBook();
  if (document.body.dataset.screen === 'play') renderCombat();
};

// ── The book ──────────────────────────────────────────────────────────────

const book = { writing: null, open: new Set() };

const myBook = () => bookOf({ campaign: state.campaign, actors: state.actors, chapters: state.chapters, voice: $('#book-voice').value || NARRATOR });

const renderBook = () => {
  if (!state.campaign) return;
  const sel = $('#book-voice');
  const pcs = Object.values(state.actors).filter((a) => a.kind === 'pc' && !a.arriving);
  const voices = [[NARRATOR, 'A narrator'], ...pcs.map((a) => [a.id, `${a.name}, in their own words`])];
  const html = voices.map(([v, n]) => `<option value="${esc(v)}">${esc(n)}</option>`).join('');
  if (sel.dataset.html !== html || !sel.options.length) {
    const was = sel.value;
    sel.innerHTML = html;
    sel.dataset.html = html;
    if (voices.some(([v]) => v === was)) sel.value = was;
  }
  const b = myBook();
  const more = behind(b.chapters, state.events);
  const btn = $('#book-write');
  btn.disabled = !!book.writing || !more;
  btn.textContent = book.writing ? 'Writing…' : !b.chapters.length ? 'Write the story so far' : more ? 'Add what happened since' : 'Up to date';
  sel.disabled = !!book.writing;
  $('#book-epub').hidden = $('#book-text').hidden = !b.chapters.length;
  $('#book-status').textContent = book.writing || (!begun() ? 'The story starts when the adventure does.' : '');
  $('#book-pages').innerHTML = b.chapters.map((c) => `<details data-n="${c.n}"${book.open.has(c.n) ? ' open' : ''}><summary>${c.n}. ${esc(c.title)}${c.open ? ' <small>still being lived</small>' : ''}</summary><div class="prose">${proseHtml(c.text)}</div></details>`).join('');
};

$('#book-pages').addEventListener('toggle', (e) => {
  const n = Number(e.target.dataset.n);
  if (e.target.open) book.open.add(n); else book.open.delete(n);
}, true);
$('#book-voice').addEventListener('change', () => { book.open.clear(); renderBook(); });

$('#book-write').addEventListener('click', async () => {
  const cid = state.cid;
  const voice = $('#book-voice').value;
  $('#book-error').textContent = '';
  let n = 0;
  try {
    for (let done = false; !done;) {
      book.writing = `Writing${n ? ` the next chapter (${n} done)` : ''}… Each chapter takes a minute or two. Keep this page open.`;
      renderBook();
      const r = await net.api.novella({ cid, voice });
      done = r.done || state.cid !== cid;
      n += 1;
    }
  } catch (err) { if (state.cid === cid) $('#book-error').textContent = err.message; }
  book.writing = null;
  renderBook();
});

/* The share sheet on a phone (Books, Files, a message), a download elsewhere. */
const saveFile = async (blob, name) => {
  const file = new File([blob], name, { type: blob.type });
  if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file] }); return; }
    catch (err) { if (err.name === 'AbortError') return; }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
};
$('#book-epub').addEventListener('click', async () => {
  try {
    const b = myBook();
    await saveFile(new Blob([bookEpub(b, { cover: await drawCover(b) })], { type: 'application/epub+zip' }), fileName(b, 'epub'));
  } catch (err) { $('#book-error').textContent = `The e-book could not be made: ${err.message}`; }
});
$('#book-text').addEventListener('click', () => {
  const b = myBook();
  saveFile(new Blob([bookText(b)], { type: 'text/plain' }), fileName(b, 'txt'));
});

const renderWiki = () => {
  const q = $('#wiki-search').value.trim().toLowerCase();
  const pages = Object.values(state.wiki).filter((p) => !q || p.title.toLowerCase().includes(q) || p.facts.some((f) => f.text.toLowerCase().includes(q)));
  const byKind = {};
  for (const p of pages) (byKind[p.kind] = byKind[p.kind] || []).push(p);
  $('#wiki-list').innerHTML = Object.keys(byKind).sort().map((k) => `<h4>${esc(k)}</h4><ul class="list tight">${byKind[k].sort((a, b) => a.title.localeCompare(b.title)).map((p) => `<li><a class="wl" href="#" data-page="${esc(p.slug)}">${esc(p.title)}</a></li>`).join('')}</ul>`).join('') || '<p class="muted">The wiki fills in as the story is told.</p>';
  $('#wiki-page').innerHTML = state.page ? pageHtml(state.wiki[state.page]) : '';
  renderPlay();
};
$('#wiki-search').addEventListener('input', renderWiki);

document.addEventListener('click', (e) => {
  const a = e.target.closest('a.wl');
  if (!a) return;
  e.preventDefault();
  state.page = slugify(a.dataset.page);
  $('.tabs button[data-tab="wiki"]').click();
  renderWiki();
  $('#wiki-page').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
});

$('#btn-verify').addEventListener('click', async () => {
  const out = $('#ledger-result');
  out.textContent = 'Walking the chain…';
  try {
    const r = await net.api.verify({ cid: state.cid });
    out.innerHTML = r.ok ? `✅ All ${r.count} events check out, in order, unaltered.` : `❌ The chain breaks at event ${r.at}: ${esc(r.problem || 'head does not match')}.`;
  } catch (err) { out.textContent = err.message; }
});

// ── Settings ──────────────────────────────────────────────────────────────

$('#btn-settings').addEventListener('click', () => {
  const c = state.campaign;
  $('#set-model').value = c.settings?.model || 'claude-opus-5-5';
  $('#set-effort').value = c.settings?.effort || 'medium';
  $('#set-budget').value = c.settings?.dailyBudgetUsd ?? 3;
  $('#set-tone').value = c.tone || '';
  const sel = $('#set-universe');
  sel.innerHTML = (c.universeId ? [] : ['<option value="">Not in one yet</option>']).concat(state.universes.filter((u) => !c.universeId || u.id === c.universeId).map((u) => `<option value="${u.id}">${esc(u.name)}</option>`)).join('');
  sel.value = c.universeId || '';
  sel.disabled = !!c.universeId;
  $('#set-era').value = c.era || '';
  $('#set-canon').checked = c.canon !== false;
  $('#set-open').checked = !!c.open;
  showUniverseSettings();
  $('#dlg-settings').showModal();
});

const showUniverseSettings = () => { for (const el of $$('.in-universe')) el.hidden = !$('#set-universe').value; };
$('#set-universe').addEventListener('change', showUniverseSettings);

$('#dlg-settings').addEventListener('close', async () => {
  if ($('#dlg-settings').returnValue !== 'save') return;
  try {
    const universe = $('#set-universe').value;
    if (universe && !state.campaign.universeId) await net.api.universe({ action: 'adopt', universe, cid: state.cid, era: $('#set-era').value });
    await net.api.settings({ ...(universe ? { era: $('#set-era').value, canon: $('#set-canon').checked, open: $('#set-open').checked } : {}), cid: state.cid, model: $('#set-model').value, effort: $('#set-effort').value, dailyBudgetUsd: Number($('#set-budget').value), tone: $('#set-tone').value });
  } catch (err) { alert(err.message); }
});
