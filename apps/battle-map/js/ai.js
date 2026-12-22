/* Battle Map: the AI render.
 *
 * Loaded only when someone asks for a render, so the editor itself pulls in
 * no Firebase code. Gemini image models ("Nano Banana") are reached through
 * Firebase AI Logic, the same way Recipe Box and Collector reach Gemini: no
 * API key ships in the page, and the project's Gemini Developer API (Blaze
 * plan) pays for it.
 *
 * This is the only file that knows which model is used. Swap MODELS to
 * change it.
 */

const SDK = 'https://www.gstatic.com/firebasejs/13.5.1';

export const MODELS = {
  fast: { id: 'gemini-3.1-flash-image', name: 'Nano Banana 2', size: '2K' },
  best: { id: 'gemini-nano-banana-3', name: 'Nano Banana 3', size: '2K' },
};

const firebaseConfig = {
  apiKey: 'AIzaSyDg4KwFy06tmJ9T_rop8Q10_9mPjfOYrxc',
  authDomain: 'josh-cocciardi.firebaseapp.com',
  projectId: 'josh-cocciardi',
  storageBucket: 'josh-cocciardi.firebasestorage.app',
  messagingSenderId: '21223323384',
  appId: '1:21223323384:web:2df2e363a8a4a52adaed0d',
};

/* The public reCAPTCHA Enterprise site key, shared with Cellar. Google only
 * answers AI Logic requests that carry an App Check token. */
const APP_CHECK_SITE_KEY = '6Ldb6E0uAAAAAKncxIGYNHHEiz28RlOr8-av3MO5';

let sdk = null;
async function load() {
  if (!sdk) {
    const [appMod, aiMod, checkMod] = await Promise.all(['app', 'ai', 'app-check'].map((m) => import(`${SDK}/firebase-${m}.js`)));
    const app = appMod.getApps().find((a) => a.name === 'battle-map') || appMod.initializeApp(firebaseConfig, 'battle-map');
    checkMod.initializeAppCheck(app, {
      provider: new checkMod.ReCaptchaEnterpriseProvider(APP_CHECK_SITE_KEY),
      isTokenAutoRefreshEnabled: true,
    });
    sdk = { ai: aiMod.getAI(app, { backend: new aiMod.GoogleAIBackend() }), getGenerativeModel: aiMod.getGenerativeModel };
  }
  return sdk;
}

/* Ask the model for one image.
 * reference: { data: base64, mimeType } of the map's own picture.
 * Returns { data: base64, mimeType, text }. */
export async function renderImage({ prompt, reference, aspectRatio, quality = 'fast' }) {
  const { ai, getGenerativeModel } = await load();
  const choice = MODELS[quality] || MODELS.fast;
  const model = getGenerativeModel(ai, {
    model: choice.id,
    generationConfig: {
      responseModalities: ['TEXT', 'IMAGE'],
      imageConfig: { aspectRatio, imageSize: choice.size },
    },
  });
  let result;
  try {
    result = await model.generateContent([
      { text: prompt },
      { inlineData: { data: reference.data, mimeType: reference.mimeType } },
    ]);
  } catch (e) {
    throw new Error(friendlyError(e, choice));
  }
  const parts = result.response.inlineDataParts?.() || [];
  const img = parts.find((p) => p.inlineData && /^image\//.test(p.inlineData.mimeType))?.inlineData;
  let text = '';
  try { text = result.response.text(); } catch { /* image only */ }
  if (!img) {
    throw new Error(text
      ? `The AI answered with words instead of a picture: "${text.slice(0, 160)}". Try again, or simplify the extra details.`
      : 'The AI did not send back a picture. Try again; it usually works the second time.');
  }
  return { data: img.data, mimeType: img.mimeType, text };
}

export function friendlyError(e, choice = MODELS.fast) {
  const msg = String(e?.message || e || '');
  // First, because every AI Logic error mentions firebasevertexai in its address.
  if (/app.?check|recaptcha/i.test(msg)) {
    return 'Google could not confirm this page is the real Battle Map, so it refused the render. Reload and try again. Private browsing and content blockers can cause this.';
  }
  if (/api-not-enabled|AI Logic|Gemini Developer API.*(not|disabled)|SERVICE_DISABLED/i.test(msg)) {
    return 'AI renders are not switched on for this project yet. In the Firebase console, open "AI Logic" and enable the Gemini Developer API, then try again.';
  }
  if (/not found|404|is not supported|unsupported model|does not support/i.test(msg)) {
    return `The image model "${choice.id}" was not accepted. Try the other quality setting. If both fail, the model names in js/ai.js need updating.`;
  }
  if (/billing|Blaze|prepayment|credits are depleted/i.test(msg)) {
    return 'Image renders need the project on the Blaze (pay as you go) plan with Gemini billing set up.';
  }
  if (/quota|RESOURCE_EXHAUSTED|429/i.test(msg)) return 'The AI is over its limit right now. Give it a minute and try again.';
  if (/SAFETY|blocked|PROHIBITED/i.test(msg)) return 'The AI declined this one. Try rewording the extra details.';
  if (/Failed to fetch|NetworkError|network error|offline|timed? ?out/i.test(msg)) return 'Could not reach the AI. Check your connection and try again.';
  console.warn('[battle-map] render failed:', e);
  return `The AI hit an unexpected error${e?.code ? ` (${e.code})` : ''}. Try again in a minute.`;
}
