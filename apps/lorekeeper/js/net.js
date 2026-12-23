/* Lorekeeper's connection to Firebase.
 *
 * The page only ever reads. Every change (a character, a turn, a setting)
 * goes through an lk* Cloud Function, which runs the rules engine and the
 * DM model on the server; the security rules refuse every client write.
 *
 * Firestore   lk_campaigns/{cid}, its actors, events (the hash-chained log)
 *             wiki (the party's half) and maps: live listeners. Who stands
 *             where is on the campaign document, so everyone sees moves live
 * Realtime DB lorekeeper/live/{cid}: the narration while it is being written
 */

import { initializeApp } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js';
import {
  getAuth, onAuthStateChanged, GoogleAuthProvider, signInWithPopup, signOut as fbSignOut, connectAuthEmulator,
} from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js';
import {
  getFirestore, doc, collection, query, where, orderBy, limitToLast, onSnapshot, connectFirestoreEmulator,
} from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js';
import { getDatabase, ref, onValue, connectDatabaseEmulator } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-database.js';
import { getFunctions, httpsCallable, connectFunctionsEmulator } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-functions.js';

const firebaseConfig = {
  apiKey: 'AIzaSyDg4KwFy06tmJ9T_rop8Q10_9mPjfOYrxc',
  authDomain: 'josh-cocciardi.firebaseapp.com',
  databaseURL: 'https://josh-cocciardi-default-rtdb.firebaseio.com',
  projectId: 'josh-cocciardi',
  storageBucket: 'josh-cocciardi.firebasestorage.app',
  messagingSenderId: '21223323384',
  appId: '1:21223323384:web:2df2e363a8a4a52adaed0d',
};

const app = initializeApp(firebaseConfig, 'lorekeeper');
const auth = getAuth(app);
const fs = getFirestore(app);
const rtdb = getDatabase(app);
const fns = getFunctions(app, 'us-central1');

// Local testing against the emulators: open the page on localhost with ?emu.
if (/^(localhost|127\.0\.0\.1)$/.test(location.hostname) && new URLSearchParams(location.search).has('emu')) {
  connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
  connectFirestoreEmulator(fs, '127.0.0.1', 8080);
  connectDatabaseEmulator(rtdb, '127.0.0.1', 9000);
  connectFunctionsEmulator(fns, '127.0.0.1', 5001);
}

export const ADMIN_EMAILS = ['joshua.cocciardi@gmail.com'];

export const onUser = (fn) => onAuthStateChanged(auth, fn);
export const currentUser = () => auth.currentUser;
export const isAdmin = () => {
  const u = auth.currentUser;
  return !!u && u.emailVerified && ADMIN_EMAILS.includes((u.email || '').toLowerCase());
};
export const signIn = () => signInWithPopup(auth, new GoogleAuthProvider());
export const signOut = () => fbSignOut(auth);

/* Calls a function and turns its error into a sentence for the screen. */
const call = (name, timeout = 70000) => async (data) => {
  try {
    return (await httpsCallable(fns, name, { timeout })(data)).data;
  } catch (e) {
    throw new Error(String(e.message || 'Something went wrong.').replace(/^FirebaseError:\s*/, ''));
  }
};

export const api = {
  createCampaign: call('lkCreateCampaign'),
  universe: call('lkUniverse'),
  join: call('lkJoin'),
  createCharacter: call('lkCreateCharacter'),
  begin: call('lkBegin', 320000),
  turn: call('lkTurn', 320000),
  map: call('lkMap'),
  move: call('lkMove'),
  novella: call('lkNovella', 320000),
  verify: call('lkVerify', 130000),
  settings: call('lkSettings'),
  setKey: call('lkSetKey'),
  keyStatus: call('lkKeyStatus'),
};

let mine = [];
/* The campaigns this player sits in, as last heard. */
export const campaignIds = () => mine;
export const watchMyCampaigns = (uid, fn, onErr) =>
  onSnapshot(query(collection(fs, 'lk_campaigns'), where('memberUids', 'array-contains', uid)),
    (s) => { mine = s.docs.map((d) => d.id); fn(s.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))); }, onErr);

export const watchMyUniverses = (uid, fn, onErr) =>
  onSnapshot(query(collection(fs, 'lk_universes'), where('memberUids', 'array-contains', uid)),
    (s) => fn(s.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => a.name.localeCompare(b.name))), onErr);

export const watchUniverse = (id, fn, onErr) =>
  onSnapshot(doc(fs, 'lk_universes', id), (s) => fn(s.exists() ? { id: s.id, ...s.data() } : null), onErr);

export const watchCanon = (id, fn) =>
  onSnapshot(collection(fs, 'lk_universes', id, 'canon'), (s) => fn(s.docs.map((d) => d.data())), () => {});

export const watchCampaign = (cid, fn, onErr) =>
  onSnapshot(doc(fs, 'lk_campaigns', cid), (s) => fn(s.exists() ? { id: s.id, ...s.data() } : null), onErr);

export const watchActors = (cid, fn) =>
  onSnapshot(collection(fs, 'lk_campaigns', cid, 'actors'), (s) => fn(Object.fromEntries(s.docs.map((d) => [d.id, d.data()]))));

export const watchEvents = (cid, fn, n = 300) =>
  onSnapshot(query(collection(fs, 'lk_campaigns', cid, 'events'), orderBy('seq'), limitToLast(n)), (s) => fn(s.docs.map((d) => d.data())));

export const watchWiki = (cid, fn) =>
  onSnapshot(collection(fs, 'lk_campaigns', cid, 'wiki'), (s) => fn(Object.fromEntries(s.docs.map((d) => [d.id, d.data()]))));

export const watchMaps = (cid, fn) =>
  onSnapshot(collection(fs, 'lk_campaigns', cid, 'maps'), (s) => fn(Object.fromEntries(s.docs.map((d) => [d.id, d.data()]))), () => {});

export const watchNovella = (cid, fn) =>
  onSnapshot(collection(fs, 'lk_campaigns', cid, 'novella'), (s) => fn(s.docs.map((d) => d.data()).sort((a, b) => a.n - b.n)), () => {});

export const watchLive = (cid, fn) => onValue(ref(rtdb, `lorekeeper/live/${cid}`), (s) => fn(s.val()));
