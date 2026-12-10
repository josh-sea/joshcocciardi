// ---------------------------------------------------------------------------
// Lorekeeper: the event log.
//
// Every turn appends events: what the player typed, every roll and what it
// changed, every fact the model added to the wiki, the narration. Events are
// numbered and each carries the SHA-256 of the one before it, so the log is
// a chain: change, drop or reorder any past event and every hash after it
// stops matching. Only the Cloud Functions write it (the security rules
// refuse every client write), and lkVerify walks the chain on request.
//
// The hash covers a canonical JSON form (keys sorted, undefined dropped) so
// it is the same however the object was built or read back from Firestore.
// ---------------------------------------------------------------------------

const crypto = require('crypto');

const GENESIS = '0'.repeat(64);

/* Stable JSON: sorted keys, no undefined, finite numbers only. */
const canonical = (v) => {
  if (v === null) return 'null';
  if (typeof v === 'number') {
    if (!Number.isFinite(v)) throw new Error('non-finite number in event');
    return JSON.stringify(v);
  }
  if (typeof v === 'string' || typeof v === 'boolean') return JSON.stringify(v);
  if (Array.isArray(v)) return `[${v.map((x) => (x === undefined ? 'null' : canonical(x))).join(',')}]`;
  if (typeof v === 'object') {
    const keys = Object.keys(v).filter((k) => v[k] !== undefined).sort();
    return `{${keys.map((k) => `${JSON.stringify(k)}:${canonical(v[k])}`).join(',')}}`;
  }
  throw new Error(`cannot hash a ${typeof v}`);
};

/* Drops undefined so what is hashed is exactly what Firestore stores. */
const clean = (v) => JSON.parse(JSON.stringify(v));

const BODY_KEYS = ['seq', 'type', 'at', 'uid', 'turnId', 'actor', 'summary', 'data', 'visibility'];

const bodyOf = (e) => {
  const b = {};
  for (const k of BODY_KEYS) if (e[k] !== undefined) b[k] = e[k];
  return b;
};

const hashOf = (prevHash, body) =>
  crypto.createHash('sha256').update(`${prevHash}\n${canonical(body)}`).digest('hex');

/* Seals a list of new events onto a chain whose head is (headSeq, headHash).
   Returns the sealed events and the new head. */
const seal = (events, { headSeq, headHash }) => {
  let seq = headSeq;
  let prev = headHash || GENESIS;
  const out = events.map((e) => {
    seq += 1;
    const body = clean(bodyOf({ ...e, seq }));
    const hash = hashOf(prev, body);
    const sealed = { ...body, prevHash: prev, hash };
    prev = hash;
    return sealed;
  });
  return { events: out, headSeq: seq, headHash: prev };
};

/* Walks a chain in order and reports the first break, if any. */
const verify = (events, { fromSeq = 0, fromHash = GENESIS } = {}) => {
  let prev = fromHash;
  let expect = fromSeq + 1;
  for (const e of events) {
    if (e.seq !== expect) return { ok: false, at: e.seq, problem: `expected event ${expect}, found ${e.seq}` };
    if (e.prevHash !== prev) return { ok: false, at: e.seq, problem: 'does not follow the event before it' };
    if (hashOf(prev, bodyOf(e)) !== e.hash) return { ok: false, at: e.seq, problem: 'contents do not match their hash' };
    prev = e.hash;
    expect += 1;
  }
  return { ok: true, count: events.length, head: prev };
};

/* Zero-padded document id so events sort by id as well as by seq. */
const docId = (seq) => String(seq).padStart(8, '0');

module.exports = { GENESIS, canonical, hashOf, seal, verify, docId, bodyOf };
