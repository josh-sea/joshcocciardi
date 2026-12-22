import { initializeApp } from 'firebase/app';
import { initializeAppCheck, ReCaptchaEnterpriseProvider } from 'firebase/app-check';
import { getAuth } from 'firebase/auth';
import { getFirestore } from 'firebase/firestore';
import { getStorage } from 'firebase/storage';
import { getFunctions } from 'firebase/functions';

// Shares the josh-cocciardi Firebase project with the other apps in this
// monorepo (Auth, Firestore, Storage, Functions, AI Logic). Config comes from
// Vite env vars — see .env.example.
const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId: import.meta.env.VITE_FIREBASE_APP_ID,
};

const app = initializeApp(firebaseConfig);

// App Check: Google only answers AI Logic requests that carry this token. The
// site key is public. localhost is not on the key's domain list, so the AI does
// not answer in local development.
try {
  initializeAppCheck(app, {
    provider: new ReCaptchaEnterpriseProvider('6Ldb6E0uAAAAAKncxIGYNHHEiz28RlOr8-av3MO5'),
    isTokenAutoRefreshEnabled: true,
  });
} catch (e) {
  console.warn('[firebase] App Check did not start:', e);
}

export const auth = getAuth(app);
export const db = getFirestore(app);
export const storage = getStorage(app);
export const functions = getFunctions(app);

export default app;
