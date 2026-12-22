// Lorekeeper's DM loop (functions/lorekeeper/llm.js) driven by a scripted
// fake of the Claude Messages API: no key, no network, no spend. Checks the
// request shape, that tool calls reach the engine and their results go back
// in one user message, that a refused call comes back as an error the model
// can read, that a truncated response never runs its tools, and that the
// model's claims never reach the sheets: only what the engine rolled does.
//
// Needs the functions dependencies (the SDK is loaded for its error types):
//   cd functions && npm ci && cd ..
//   node functions/test/lorekeeper-loop.test.mjs

import { createRequire } from 'module';

const require = createRequire(import.meta.url);
const { runDm, buildRequest } = require('../lorekeeper/llm');
const R = require('../lorekeeper/rules');
const T = require('../lorekeeper/tools');
const dice = require('../lorekeeper/dice');

let failures = 0, passes = 0;
const ok = (name, cond, extra = '') => {
  if (cond) { passes++; console.log(`  ok   ${name}`); }
  else { failures++; console.log(`  FAIL ${name}${extra ? ` (${extra})` : ''}`); }
};

/* A fake client that answers each request with the next scripted message
   and records every request it was sent. */
const fakeClient = (script) => {
  const requests = [];
  const stream = (req) => {
    requests.push(JSON.parse(JSON.stringify(req)));
    const msg = script.shift();
    if (!msg) throw new Error('script ran out');
    const handlers = [];
    return {
      on: (ev, fn) => { if (ev === 'text') handlers.push(fn); },
      finalMessage: async () => {
        for (const b of msg.content) if (b.type === 'text') for (const h of handlers) h(b.text);
        return { model: req.model, usage: { input_tokens: 1000, output_tokens: 200 }, ...msg };
      },
    };
  };
  return { requests, messages: { stream }, beta: { messages: { stream } } };
};

const world = (faces) => {
  const actors = {
    p1: R.createCharacter({ id: 'p1', ownerUid: 'u1', name: 'Bram', race: 'human', cls: 'fighter', scores: { str: 15, dex: 14, con: 13, int: 12, wis: 10, cha: 8 }, skills: ['athletics', 'perception'] }),
  };
  return new T.World({ campaign: { id: 'c', name: 'T', scene: { location: null, day: 1, hour: 8 }, combat: null, idCounter: 1 }, actors, pages: {}, rng: dice.riggedRng(faces), uid: 'u1', turnId: 't1', now: () => 5 });
};

const attackCall = (id, target = 'Goblin') => ({ type: 'tool_use', id, name: 'attack', input: { attacker: 'Bram', target, weapon: 'longsword', advantage: 'none', two_handed: false, ally_adjacent: false, reason: 'swing' } });

console.log('request shape:');
{
  const req = buildRequest({ model: 'claude-opus-5-5', effort: 'medium', system: 'S', messages: [] });
  ok('effort set explicitly', req.output_config.effort === 'medium');
  ok('refusal fallbacks opted in', req.fallbacks === 'default' && req.betas.includes('server-side-fallback-2026-07-01'));
  ok('auto tool choice (forced choice is a 400 on this model)', req.tool_choice.type === 'auto');
  ok('no thinking-disable or budget', !('thinking' in req));
  ok('prompt caching on', req.cache_control?.type === 'ephemeral');
  ok('tools stream eagerly, none strict (the API allows only 20)', req.tools.length > 20 && req.tools.every((t) => !t.strict && t.eager_input_streaming));
  const h = buildRequest({ model: 'claude-haiku-5-5', effort: 'low', system: 'S', messages: [] });
  ok('haiku: no fallbacks', !h.fallbacks && !h.betas);
}

console.log('a combat turn:');
{
  // goblin hp 3+3=6; init bram 15, goblin 2; attack 15 hits AC 15; damage 6+3 kills.
  const w = world([3, 3, 13, 2, 15, 6]);
  const client = fakeClient([
    { stop_reason: 'tool_use', content: [
      { type: 'thinking', thinking: '', signature: 'sig' },
      { type: 'tool_use', id: 'a', name: 'start_combat', input: { creatures: [{ monster: 'goblin', name: null, count: 1 }], reason: 'ambush' } },
    ] },
    { stop_reason: 'tool_use', content: [attackCall('b')] },
    // The model claims a huge hit; the engine already decided.
    { stop_reason: 'end_turn', content: [{ type: 'text', text: 'Your blade deals 40 damage and the goblin collapses.' }] },
  ]);
  const seen = [];
  const r = await runDm({ client, world: w, system: 'S', userText: 'I attack', onText: (t) => seen.push(t) });
  ok('three requests', client.requests.length === 3);
  const second = client.requests[1].messages;
  ok('assistant message (thinking included) goes back unchanged', second[1].role === 'assistant' && second[1].content[0].type === 'thinking' && second[1].content[0].signature === 'sig');
  ok('tool result answers the call', second[2].content[0].type === 'tool_result' && second[2].content[0].tool_use_id === 'a');
  const atk = w.events.find((e) => e.type === 'attack');
  ok('the engine rolled the hit', atk && atk.data.hit && atk.data.damage.total === 9);
  ok('the goblin took 9, not the 40 the model said', w.actors.m2 && w.actors.m2.hp === 0 && atk.data.applied.amount === 9);
  ok('narration streamed', seen.length > 0 && seen[seen.length - 1].includes('goblin collapses'));
  ok('narration returned', r.narration.includes('goblin'));
  ok('cost counted', r.cost > 0);
}

console.log('a refused call:');
{
  const w = world([]);
  const client = fakeClient([
    { stop_reason: 'tool_use', content: [attackCall('x', 'Dragon')] },
    { stop_reason: 'end_turn', content: [{ type: 'text', text: 'There is no dragon here.' }] },
  ]);
  const r = await runDm({ client, world: w, system: 'S', userText: 'I attack the dragon' });
  const res = client.requests[1].messages[2].content[0];
  ok('comes back as is_error', res.is_error === true && /No single creature/.test(res.content));
  ok('nothing logged', w.events.length === 0);
  ok('trace records it', r.trace[0].isError);
}

console.log('parallel calls:');
{
  const w = world([10, 10]);
  const client = fakeClient([
    { stop_reason: 'tool_use', content: [
      { type: 'tool_use', id: 'c1', name: 'roll_check', input: { actor: 'Bram', skill: 'perception', ability: null, dc: 12, advantage: 'none', reason: 'look' } },
      { type: 'tool_use', id: 'c2', name: 'roll_check', input: { actor: 'Bram', skill: 'athletics', ability: null, dc: 12, advantage: 'none', reason: 'climb' } },
    ] },
    { stop_reason: 'end_turn', content: [{ type: 'text', text: 'Done.' }] },
  ]);
  await runDm({ client, world: w, system: 'S', userText: 'x' });
  const results = client.requests[1].messages[2].content;
  ok('both results in one user message', results.length === 2 && results.every((b) => b.type === 'tool_result'));
}

console.log('truncation and refusal:');
{
  const w = world([]);
  const client = fakeClient([{ stop_reason: 'max_tokens', content: [{ type: 'text', text: 'The door creaks' }, attackCall('z')] }]);
  const r = await runDm({ client, world: w, system: 'S', userText: 'x' });
  ok('a cut-off tool call is never run', w.events.length === 0 && r.trace.length === 0);
  ok('the player is told', /ran out of room/.test(r.narration));
  const w2 = world([]);
  const r2 = await runDm({ client: fakeClient([{ stop_reason: 'refusal', content: [] }]), world: w2, system: 'S', userText: 'x' });
  ok('a refusal gets a graceful line', /steers the story elsewhere/.test(r2.narration));
}

console.log(`\n${passes} passed, ${failures} failed`);
process.exit(failures ? 1 : 0);
