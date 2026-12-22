// ---------------------------------------------------------------------------
// Lorekeeper: one DM turn against the Claude API.
//
// A manual tool loop: stream a response, run every tool call it makes
// against the World through tools.dispatch, send all the results back in one
// user message, and repeat until the model stops calling tools. Text is
// streamed to `onText` as it arrives so the table sees the narration being
// written.
//
// Request shape follows the rest of this repo (see seasonalbox/llm.js):
// adaptive thinking, an explicit effort, server-side refusal fallbacks, and
// automatic prompt caching over the frozen system prompt and tool list.
// Tool inputs stream eagerly, so the API does not validate them: every
// handler validates its own input, and a call cut off by max_tokens is never
// run.
//
// The client is a parameter so the tests can drive the loop with a scripted
// fake instead of the network.
// ---------------------------------------------------------------------------

const AnthropicMod = require('@anthropic-ai/sdk');
const { TOOL_DEFS, dispatch } = require('./tools');
const { costOfUsage } = require('../seasonalbox/config');

const Anthropic = AnthropicMod.default || AnthropicMod;

const DEFAULT_MODEL = 'claude-opus-5-5';
const MODELS = ['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5'];
const EFFORTS = ['low', 'medium', 'high'];
const FALLBACK_BETA = 'server-side-fallback-2026-07-01';
const MAX_STEPS = 14;

const clientFor = (apiKey) => new Anthropic({ apiKey, maxRetries: 2, timeout: 4 * 60 * 1000 });

const buildRequest = ({ model, effort, system, messages }) => {
  const body = {
    model,
    max_tokens: 16000,
    system,
    tools: TOOL_DEFS,
    tool_choice: { type: 'auto' },
    messages,
    cache_control: { type: 'ephemeral' },
    output_config: { effort },
  };
  // Haiku 5.5 has no server-side fallback; the others opt in.
  if (!model.startsWith('claude-haiku')) {
    body.betas = [FALLBACK_BETA];
    body.fallbacks = 'default';
  }
  return body;
};

/* Plain-language reason for a failed call, safe to show at the table. */
const describeError = (e) => {
  if (e instanceof Anthropic.AuthenticationError) return 'The Anthropic API key was rejected. The campaign owner can update it in settings.';
  if (e instanceof Anthropic.PermissionDeniedError) return 'The API key is not allowed to use this model.';
  if (e instanceof Anthropic.RateLimitError) return 'The DM is rate limited right now. Try again in a minute.';
  if (e instanceof Anthropic.BadRequestError) {
    console.error('lorekeeper: request rejected', e.message);
    return `The DM service rejected the request: ${String(e.error?.error?.message || e.message).slice(0, 200)}`;
  }
  if (e instanceof Anthropic.APIError) return `The DM service had an error (${e.status || 'network'}). Try again.`;
  return String(e?.message || e).slice(0, 200);
};

/* Runs the loop. Returns the narration, what it cost, and a trace of tool
   calls for debugging. Throws only on API failure; rule refusals are fed back
   to the model as error tool results. */
const runDm = async ({ client, model = DEFAULT_MODEL, effort = 'medium', world, system, userText, onText = () => {} }) => {
  const messages = [{ role: 'user', content: userText }];
  const texts = [];
  const trace = [];
  let cost = 0;
  let stopReason = null;
  let servedBy = model;

  for (let step = 0; step < MAX_STEPS; step++) {
    const req = buildRequest({ model, effort, system, messages });
    const stream = req.betas ? client.beta.messages.stream(req) : client.messages.stream(req);
    let stepText = '';
    stream.on('text', (delta) => {
      stepText += delta;
      onText([...texts, stepText].filter(Boolean).join('\n\n'));
    });
    const message = await stream.finalMessage();
    cost += costOfUsage(message.model || model, message.usage);
    servedBy = message.model || servedBy;
    stopReason = message.stop_reason;
    const text = message.content.filter((b) => b.type === 'text').map((b) => b.text).join('').trim();
    if (text) texts.push(text);

    if (message.stop_reason === 'refusal') break;
    if (message.stop_reason !== 'tool_use') break;

    const results = [];
    for (const b of message.content) {
      if (b.type !== 'tool_use') continue;
      const r = dispatch(world, b.name, b.input);
      trace.push({ name: b.name, input: b.input, isError: r.isError, result: r.content.slice(0, 400) });
      results.push({ type: 'tool_result', tool_use_id: b.id, content: r.content, ...(r.isError ? { is_error: true } : {}) });
    }
    // The whole assistant message goes back unchanged, thinking blocks
    // included, then every result in a single user message.
    messages.push({ role: 'assistant', content: message.content });
    messages.push({ role: 'user', content: results });
    if (step === MAX_STEPS - 2) {
      messages.push({ role: 'user', content: [{ type: 'text', text: 'That is enough tool calls for this turn. Narrate now without calling more tools.' }] });
    }
  }

  let narration = texts.join('\n\n').trim();
  if (stopReason === 'refusal' && !narration) narration = 'The Dungeon Master pauses and steers the story elsewhere. Try a different action.';
  if (stopReason === 'max_tokens') narration += narration ? '\n\n(The DM ran out of room mid-sentence.)' : 'The DM lost the thread. Try again.';
  if (!narration) narration = 'The DM considers the situation. What do you do?';
  return { narration, cost, stopReason, trace, servedBy };
};

module.exports = { runDm, clientFor, buildRequest, describeError, DEFAULT_MODEL, MODELS, EFFORTS, MAX_STEPS };
