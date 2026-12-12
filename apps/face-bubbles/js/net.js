/* Playing with friends: a room on Firebase, and live video between phones.
 *
 * bubbles/rooms/{code}/
 *   meta     { created, by }                       made once, never changed
 *   players  { [uid]: { name, sid, joined, online, status, round, leftAt } }
 *   round    { n, seed, secs, bombs, by, startAt }  anyone in the room starts the next one
 *   results  { [n]: { [uid]: { name, score } } }
 *   signal   { [toUid]: { [push id]: { from, sid, toSid, kind, data } } }
 *
 * The database only introduces the phones to each other. The video itself
 * goes directly from phone to phone over WebRTC: each phone sends its play
 * canvas (camera, bubbles and all) plus its microphone to every other
 * phone in the room. With up to six players that is at most five streams
 * each way, which a phone on home wifi handles fine at the small size sent.
 *
 * Between each pair, the phone with the lower uid places the call. Every
 * page load has its own sid, so when someone reloads, the others see a new
 * sid and set up a fresh connection, and anything addressed to the old page
 * is ignored.
 *
 * Only public STUN servers are used, no relay. That connects phones on the
 * same wifi and most home networks; some mobile carriers' networks block
 * direct connections, and then that friend's tile says so.
 */

import { initializeApp } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js';
import {
  initializeAuth, browserSessionPersistence, onAuthStateChanged, signInAnonymously, connectAuthEmulator,
} from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js';
import {
  getDatabase, ref, onValue, set, update, push, remove, runTransaction, onDisconnect,
  serverTimestamp, onChildAdded, get, connectDatabaseEmulator,
} from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-database.js';
import { makeCode, iCall, roomFull, nextRound } from './lobby.js';

const firebaseConfig = {
  apiKey: 'AIzaSyDg4KwFy06tmJ9T_rop8Q10_9mPjfOYrxc',
  authDomain: 'josh-cocciardi.firebaseapp.com',
  databaseURL: 'https://josh-cocciardi-default-rtdb.firebaseio.com',
  projectId: 'josh-cocciardi',
  storageBucket: 'josh-cocciardi.firebasestorage.app',
  messagingSenderId: '21223323384',
  appId: '1:21223323384:web:2df2e363a8a4a52adaed0d',
};

const app = initializeApp(firebaseConfig, 'face-bubbles');
const auth = initializeAuth(app, { persistence: browserSessionPersistence });
const db = getDatabase(app);

// Local testing against the emulators: open the page on localhost with ?emu.
if (/^(localhost|127\.0\.0\.1)$/.test(location.hostname) && new URLSearchParams(location.search).has('emu')) {
  connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
  connectDatabaseEmulator(db, '127.0.0.1', 9000);
}

let offset = 0;
onValue(ref(db, '.info/serverTimeOffset'), (s) => { offset = s.val() || 0; });
/* Every phone counts down to the same moment, so every phone reads the
 * server's clock rather than its own. */
export const serverNow = () => Date.now() + offset;

export function signIn() {
  return new Promise((resolve, reject) => {
    const stop = onAuthStateChanged(auth, async (user) => {
      if (user) { stop(); resolve(user.uid); return; }
      try { const cred = await signInAnonymously(auth); stop(); resolve(cred.user.uid); }
      catch (e) { stop(); reject(new Error('Could not connect: ' + e.message)); }
    });
  });
}

/* A fresh code nobody has used. An old code is skipped, never taken over. */
export async function createRoom(uid) {
  for (let tries = 0; tries < 6; tries++) {
    const code = makeCode();
    const res = await runTransaction(ref(db, `bubbles/rooms/${code}/meta`), (cur) => (cur ? undefined : { created: Date.now(), by: uid }));
    if (res.committed) return code;
  }
  throw new Error('Could not find a free room code. Try again.');
}

const ICE = [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] }];

/**
 * Open a room.
 * @param {string} code
 * @param {string} uid
 * @param {string} sid        this page load's id
 * @param {MediaStream} outgoing  what friends get: the play canvas and the microphone
 */
export function openRoom(code, uid, sid, outgoing) {
  const base = `bubbles/rooms/${code}`;
  const r = (p) => ref(db, `${base}/${p}`);
  const unsubs = [];
  const peers = new Map(); // uid -> { pc, sid, caller, stream, state, pending: [] }
  let players = {};
  let left = false;

  const room = {
    code, uid, sid, players: {}, round: null, results: {},
    onChange: () => {},
    onPeer: () => {},     // (uid, { stream, state }) whenever a friend's video changes
    onLive: () => {},

    async join(name) {
      const meta = (await get(r('meta'))).val();
      if (!meta) throw new Error('There is no room with that code. Check it with whoever made it.');
      const current = (await get(r('players'))).val() || {};
      if (roomFull(current, uid)) throw new Error('That room is full. Six is the most that fit.');
      const mine = current[uid];
      await set(r(`players/${uid}`), {
        name, sid, joined: (mine && mine.joined) || Date.now(), online: true, status: 'lobby', round: 0,
      });
      unsubs.push(onValue(ref(db, '.info/connected'), (snap) => {
        const live = snap.val() === true;
        room.onLive(live);
        if (!live || left) return;
        onDisconnect(r(`players/${uid}`)).update({ online: false, leftAt: serverTimestamp() });
        onDisconnect(r(`signal/${uid}`)).remove();
        update(r(`players/${uid}`), { online: true, name, sid });
      }));
      unsubs.push(onValue(r('players'), (s) => { players = s.val() || {}; room.players = players; syncPeers(); room.onChange('players'); }));
      unsubs.push(onValue(r('round'), (s) => { room.round = s.val(); room.onChange('round'); }));
      unsubs.push(onValue(r('results'), (s) => { room.results = s.val() || {}; room.onChange('results'); }));
      unsubs.push(onChildAdded(r(`signal/${uid}`), (s) => {
        const msg = s.val();
        remove(s.ref).catch(() => {});
        if (msg) handleSignal(msg).catch((e) => console.warn('signal', e));
      }));
    },

    setStatus(status, round) {
      const patch = { status };
      if (round != null) patch.round = round;
      return update(r(`players/${uid}`), patch);
    },

    /* Start the next round for everyone, unless someone beat us to it. */
    async startRound({ seed, secs, bombs, now, theme }) {
      let made = null;
      const res = await runTransaction(r('round'), (cur) => {
        made = nextRound(cur, { seed, secs, bombs, by: uid, now, theme });
        return made;
      });
      return res.committed ? res.snapshot.val() : null;
    },

    postResult(n, name, score) {
      return set(r(`results/${n}/${uid}`), { name, score });
    },

    peers,

    async leave() {
      left = true;
      unsubs.splice(0).forEach((u) => { try { u(); } catch {} });
      for (const p of peers.values()) closePeer(p);
      peers.clear();
      try {
        await update(r(`players/${uid}`), { online: false, leftAt: serverTimestamp() });
        await remove(r(`signal/${uid}`));
      } catch {}
    },
  };

  /* ---------------- video connections ---------------- */

  function send(to, toSid, kind, data) {
    return push(r(`signal/${to}`), { from: uid, sid, toSid, kind, data: JSON.stringify(data) }).catch((e) => console.warn('send', e));
  }

  function closePeer(p) {
    try { p.pc.close(); } catch {}
  }

  function report(theirUid) {
    const p = peers.get(theirUid);
    room.onPeer(theirUid, p ? { stream: p.stream, state: p.state } : null);
  }

  function makePeer(theirUid, theirSid, caller) {
    const old = peers.get(theirUid);
    if (old) closePeer(old);
    const pc = new RTCPeerConnection({ iceServers: ICE });
    const p = { pc, sid: theirSid, caller, stream: null, state: 'connecting', pending: [], retries: old && old.sid === theirSid ? old.retries : 0 };
    peers.set(theirUid, p);

    for (const track of outgoing.getTracks()) {
      const sender = pc.addTrack(track, outgoing);
      if (track.kind === 'video') limitVideo(sender);
    }
    pc.onicecandidate = (e) => { if (e.candidate) send(theirUid, p.sid, 'ice', e.candidate.toJSON()); };
    pc.ontrack = (e) => {
      p.stream = e.streams[0] || p.stream || new MediaStream([e.track]);
      if (!e.streams[0] && !p.stream.getTracks().includes(e.track)) p.stream.addTrack(e.track);
      report(theirUid);
    };
    pc.onconnectionstatechange = () => {
      const s = pc.connectionState;
      p.state = s === 'connected' ? 'live' : s === 'failed' ? 'failed' : s === 'disconnected' ? 'lost' : p.state;
      report(theirUid);
      // One more try from scratch, from the caller's side.
      if (s === 'failed' && p.caller && p.retries < 2 && peers.get(theirUid) === p) {
        setTimeout(() => {
          if (peers.get(theirUid) !== p || left) return;
          const again = makePeer(theirUid, p.sid, true);
          again.retries = p.retries + 1;
          call(theirUid, again);
        }, 1500);
      }
    };
    report(theirUid);
    return p;
  }

  async function call(theirUid, p) {
    const offer = await p.pc.createOffer();
    await p.pc.setLocalDescription(offer);
    await send(theirUid, p.sid, 'offer', { type: offer.type, sdp: offer.sdp });
  }

  async function flush(p) {
    const queued = p.pending.splice(0);
    for (const c of queued) { try { await p.pc.addIceCandidate(c); } catch {} }
  }

  async function handleSignal(msg) {
    if (left || msg.toSid !== sid || !msg.from || msg.from === uid) return;
    const data = msg.data ? JSON.parse(msg.data) : null;
    const theirUid = msg.from;
    let p = peers.get(theirUid);

    if (msg.kind === 'offer') {
      // A new call replaces whatever we had with that page.
      p = makePeer(theirUid, msg.sid, false);
      await p.pc.setRemoteDescription(data);
      await flush(p);
      const answer = await p.pc.createAnswer();
      await p.pc.setLocalDescription(answer);
      await send(theirUid, msg.sid, 'answer', { type: answer.type, sdp: answer.sdp });
      return;
    }
    if (!p || p.sid !== msg.sid) return;
    if (msg.kind === 'answer') {
      if (p.pc.signalingState !== 'have-local-offer') return;
      await p.pc.setRemoteDescription(data);
      await flush(p);
      return;
    }
    if (msg.kind === 'ice') {
      if (!p.pc.remoteDescription) p.pending.push(data);
      else { try { await p.pc.addIceCandidate(data); } catch {} }
    }
  }

  /* Bring the connections in line with who is in the room. */
  function syncPeers() {
    if (left) return;
    for (const [theirUid, info] of Object.entries(players)) {
      if (theirUid === uid) continue;
      const p = peers.get(theirUid);
      if (!info.online || !info.sid) {
        if (p) { closePeer(p); peers.delete(theirUid); room.onPeer(theirUid, null); }
        continue;
      }
      if (p && p.sid === info.sid) continue;
      if (iCall(uid, theirUid)) {
        const np = makePeer(theirUid, info.sid, true);
        call(theirUid, np).catch((e) => console.warn('call', e));
      } else if (p) {
        // They reloaded; wait for their call, and drop the dead connection.
        closePeer(p); peers.delete(theirUid); room.onPeer(theirUid, null);
      }
    }
    for (const theirUid of [...peers.keys()]) {
      if (!players[theirUid]) { closePeer(peers.get(theirUid)); peers.delete(theirUid); room.onPeer(theirUid, null); }
    }
  }

  return room;
}

/* Friends see you small, so send small: about 480 pixels on the long side
 * and under a megabit, which keeps five streams comfortable on wifi. */
function limitVideo(sender) {
  try {
    const params = sender.getParameters();
    if (!params.encodings || !params.encodings.length) params.encodings = [{}];
    params.encodings[0].maxBitrate = 700_000;
    params.encodings[0].maxFramerate = 24;
    params.encodings[0].scaleResolutionDownBy = 2;
    sender.setParameters(params).catch(() => {});
  } catch {}
}
