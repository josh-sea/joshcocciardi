// Firebase sign-in, the wine documents, and bottle photos.
//   Firestore: users/{uid}/cellar_wines/{wineId}      owner only
//   Storage:   users/{uid}/cellar/{wineId}/{file}     owner only
// Documents are cached on the device, so the list opens and edits save with
// no signal (a wine shop basement) and sync later.

import { initializeApp } from 'https://www.gstatic.com/firebasejs/12.9.0/firebase-app.js';
import {
  getAuth, onAuthStateChanged, GoogleAuthProvider, signInWithPopup,
  signInWithRedirect, getRedirectResult, signOut,
} from 'https://www.gstatic.com/firebasejs/12.9.0/firebase-auth.js';
import {
  initializeFirestore, persistentLocalCache, persistentMultipleTabManager,
  collection, doc, setDoc, updateDoc, deleteDoc, onSnapshot,
} from 'https://www.gstatic.com/firebasejs/12.9.0/firebase-firestore.js';
import {
  getStorage, ref, uploadBytes, getDownloadURL, deleteObject,
} from 'https://www.gstatic.com/firebasejs/12.9.0/firebase-storage.js';
import { APP_CHECK_SITE_KEY } from '../config.js';

const app = initializeApp({
  apiKey: 'AIzaSyDg4KwFy06tmJ9T_rop8Q10_9mPjfOYrxc',
  authDomain: 'josh-cocciardi.firebaseapp.com',
  projectId: 'josh-cocciardi',
  storageBucket: 'josh-cocciardi.firebasestorage.app',
  messagingSenderId: '21223323384',
  appId: '1:21223323384:web:2df2e363a8a4a52adaed0d',
});

if (APP_CHECK_SITE_KEY) {
  try {
    const { initializeAppCheck, ReCaptchaEnterpriseProvider } =
      await import('https://www.gstatic.com/firebasejs/12.9.0/firebase-app-check.js');
    initializeAppCheck(app, {
      provider: new ReCaptchaEnterpriseProvider(APP_CHECK_SITE_KEY),
      isTokenAutoRefreshEnabled: true,
    });
  } catch (e) { console.warn('[cellar] App Check did not start:', e); }
}

const auth = getAuth(app);
const db = initializeFirestore(app, {
  localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }),
});
const storage = getStorage(app);

getRedirectResult(auth).catch((e) => console.warn('[cellar] redirect sign-in:', e.message));

const uid = () => {
  if (!auth.currentUser) throw new Error('Sign in first.');
  return auth.currentUser.uid;
};
const wines = () => collection(db, 'users', uid(), 'cellar_wines');

export const onAuth = (cb) => onAuthStateChanged(auth, cb);
export const logOut = () => signOut(auth);

export async function signIn() {
  const provider = new GoogleAuthProvider();
  try {
    await signInWithPopup(auth, provider);
  } catch (e) {
    if (e.code === 'auth/popup-closed-by-user' || e.code === 'auth/cancelled-popup-request') return;
    // Popups are often blocked on phones and in installed apps.
    if (e.code === 'auth/popup-blocked' || e.code === 'auth/operation-not-supported-in-this-environment') {
      await signInWithRedirect(auth, provider);
      return;
    }
    throw e;
  }
}

export const watchWines = (cb, onError) =>
  onSnapshot(wines(), (snap) => cb(snap.docs.map((d) => ({ ...d.data(), id: d.id }))), onError);

export const newId = () => doc(wines()).id;

// These promises settle when the server has the change. Offline that can be
// hours, so callers must not wait on them before moving on.
export const saveWine = (id, data) => setDoc(doc(wines(), id), data);
export const patchWine = (id, fields) => updateDoc(doc(wines(), id), fields);

export async function removeWine(wine) {
  await deleteDoc(doc(wines(), wine.id));
  if (wine.photoPath) await removePhoto(wine.photoPath);
}
export const removePhoto = (path) => deleteObject(ref(storage, path)).catch(() => {});

export async function uploadPhoto(id, blob) {
  const photoPath = `users/${uid()}/cellar/${id}/${Date.now()}.jpg`;
  const r = ref(storage, photoPath);
  await uploadBytes(r, blob, { contentType: 'image/jpeg' });
  return { photoPath, photoUrl: await getDownloadURL(r) };
}
