/* Recording a round, and the clips you keep.
 *
 * A round is recorded straight off the play canvas with the game's sounds
 * and the microphone mixed in. Afterwards you keep it or toss it. Kept
 * clips stay in this browser (IndexedDB) until you delete them, and can be
 * saved to the phone's photos through the share sheet.
 */

const TYPES = [
  'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
  'video/mp4;codecs=avc1,mp4a.40.2',
  'video/mp4',
  'video/webm;codecs=vp9,opus',
  'video/webm;codecs=vp8,opus',
  'video/webm',
];

/* mp4 first: it is what iPhones record, and what Photos and most apps take. */
export function pickType() {
  if (typeof MediaRecorder === 'undefined') return null;
  for (const t of TYPES) {
    try { if (MediaRecorder.isTypeSupported(t)) return t; } catch {}
  }
  return '';
}

export const canRecord = () => typeof MediaRecorder !== 'undefined' && typeof HTMLCanvasElement !== 'undefined' && !!HTMLCanvasElement.prototype.captureStream;

/**
 * Start recording a canvas (plus an optional audio track).
 * Returns { stop(): Promise<Blob|null> }.
 */
export function startRecording(canvas, audioTrack, fps = 30) {
  const type = pickType();
  if (type === null) return null;
  const vstream = canvas.captureStream(fps);
  const tracks = [...vstream.getVideoTracks()];
  if (audioTrack) tracks.push(audioTrack);
  const stream = new MediaStream(tracks);
  let rec;
  try {
    rec = new MediaRecorder(stream, { ...(type ? { mimeType: type } : {}), videoBitsPerSecond: 2_500_000, audioBitsPerSecond: 96_000 });
  } catch {
    rec = new MediaRecorder(stream);
  }
  const chunks = [];
  rec.ondataavailable = (e) => { if (e.data && e.data.size) chunks.push(e.data); };
  rec.start(1000);
  return {
    type: rec.mimeType || type || 'video/webm',
    stop() {
      return new Promise((resolve) => {
        if (rec.state === 'inactive') { resolve(chunks.length ? new Blob(chunks, { type: rec.mimeType || type }) : null); return; }
        rec.onstop = () => {
          vstream.getTracks().forEach((t) => t.stop());
          resolve(chunks.length ? new Blob(chunks, { type: rec.mimeType || type || 'video/webm' }) : null);
        };
        try { rec.stop(); } catch { resolve(null); }
      });
    },
  };
}

export const extFor = (type) => (/mp4/.test(type || '') ? 'mp4' : 'webm');

export function fileName(clip) {
  const d = new Date(clip.created);
  const pad = (n) => String(n).padStart(2, '0');
  const stamp = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}`;
  return `face-bubbles-${stamp}-${clip.score}pts.${extFor(clip.type)}`;
}

/* Hand a clip to the phone: the share sheet on phones (which has "Save
 * Video"), a plain download everywhere else. */
export async function saveToDevice(clip) {
  const file = new File([clip.blob], fileName(clip), { type: clip.blob.type || clip.type });
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file], title: 'Face Bubbles' }); return 'shared'; }
    catch (e) { if (e && e.name === 'AbortError') return 'cancelled'; }
  }
  const url = URL.createObjectURL(file);
  const a = document.createElement('a');
  a.href = url; a.download = file.name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
  return 'downloaded';
}

/* ---------------- the kept clips ---------------- */

const DB = 'face-bubbles';
const STORE = 'clips';
let dbp = null;

function open() {
  if (dbp) return dbp;
  dbp = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: 'id' });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  dbp.catch(() => { dbp = null; });
  return dbp;
}

function tx(mode, fn) {
  return open().then((db) => new Promise((resolve, reject) => {
    const t = db.transaction(STORE, mode);
    const store = t.objectStore(STORE);
    let out;
    Promise.resolve(fn(store, (v) => { out = v; })).catch(reject);
    t.oncomplete = () => resolve(out);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error);
  }));
}

export function keep(clip) {
  return tx('readwrite', (s) => { s.put(clip); });
}

export function remove(id) {
  return tx('readwrite', (s) => { s.delete(id); });
}

export function all() {
  return tx('readonly', (s, set) => {
    const req = s.getAll();
    req.onsuccess = () => set((req.result || []).sort((a, b) => b.created - a.created));
  });
}
