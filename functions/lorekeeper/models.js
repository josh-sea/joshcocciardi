// Which Claude models Lorekeeper may use, and the request fields that depend
// on the model. No SDK here, so tests that need no install can load it.

const DEFAULT_MODEL = 'claude-opus-5-5';
const MODELS = ['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5'];
const EFFORTS = ['low', 'medium', 'high'];
const FALLBACK_BETA = 'server-side-fallback-2026-07-01';

/* Haiku 5.5 has no server-side fallback; the others opt in. */
const withFallbacks = (body) => {
  if (!body.model.startsWith('claude-haiku')) {
    body.betas = [FALLBACK_BETA];
    body.fallbacks = 'default';
  }
  return body;
};

module.exports = { DEFAULT_MODEL, MODELS, EFFORTS, withFallbacks };
