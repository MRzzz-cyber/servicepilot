import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createPilot } from '../core/pilot.js';
import { createPlanner } from '../core/planner.js';
import { demo, scenarios } from '../core/demo.js';
import { articles } from '../knowledge/articles.js';
import { evaluate } from '../eval/cases.js';

test('all reference cases produce expected routes and exact sources', async () => {
  for (const c of await evaluate(demo)) assert.ok(c.pass, c.message);
});
test('distinguish self-service instructions from a requested cancellation', async () => {
  const info = await demo.run({ message: 'How do I cancel my subscription?' });
  const change = await demo.run({ message: 'Please cancel my subscription.' });
  assert.equal(info.status, 'answer');
  assert.equal(change.status, 'handoff');
  assert.equal(change.handoff.submitted, false);
});
test('a source outage preserves supported issues and blocks refund terms', async () => {
  const result = await demo.run({ message: scenarios[0].message.en, disabled: ['REF-01'] });
  assert.equal(result.sources.length, 3);
  assert.doesNotMatch(result.answer, /7 days|3 days/);
  assert.deepEqual(result.handoff.unresolved, ['refund']);
  assert.equal(result.handoff.submitted, false);
});
test('conflicting policies stay out of the reply and planner context', async () => {
  const planner = async (state) => {
    assert.deepEqual(state.evidence, []);
    return { tool: 'finish' };
  };
  const result = await createPilot({ articles: [...articles, { ...articles[0] }], planner }).run({
    message: 'refund',
  });
  assert.equal(result.gaps[0].reason, 'conflict');
  assert.equal(
    result.trace.some((e) => e.event === 'planner_unavailable'),
    false,
  );
  assert.doesNotMatch(result.answer, /7 days/);
});
test('a model can suggest extra reads but cannot inject a reply', async () => {
  const states = [];
  const planner = async (state) => {
    states.push(state);
    return states.length === 1
      ? { tool: 'search', query: 'login' }
      : { tool: 'finish', text: 'Approved!' };
  };
  const result = await createPilot({ articles, planner }).run({
    message: 'The app keeps bouncing me back to the welcome screen',
  });
  assert.equal(states[1].evidence[0].topic, 'login');
  assert.equal(result.sources[0].id, 'LOG-01');
  assert.doesNotMatch(result.answer, /Approved!/);
});
test('duplicate calls, unknown tools, step cap and planner failure terminate', async () => {
  let steps = 0;
  const run = (planner) => createPilot({ articles, planner, maxSteps: 2 }).run({ message: 'invoice' });
  await run(() => ({ tool: 'search', query: `query ${++steps}` }));
  assert.equal(steps, 2);
  for (const action of [{ tool: 'search', query: 'INVOICE' }, { tool: 'refund' }]) {
    const r = await run(() => action);
    assert.equal(r.trace[1].event, 'stop');
  }
  const fallback = await run(() => {
    throw new Error('private detail');
  });
  assert.equal(fallback.trace[1].event, 'planner_unavailable');
  assert.equal(fallback.status, 'answer');
  assert.doesNotMatch(JSON.stringify(fallback), /private detail/);
});
test('only one customer-supplied order is read, at most once', async () => {
  const ids = [];
  const pilot = createPilot({
    articles,
    lookup: async (id) => {
      ids.push(id);
      return 'paid';
    },
    planner: () => ({ tool: 'order', id: 'SP-9999' }),
  });
  await pilot.run({ message: 'order lookup' });
  await pilot.run({ message: 'SP-1234 SP-5678 payment' });
  const r = await pilot.run({ message: 'payment sp-1042' });
  assert.deepEqual(ids, ['SP-1042']);
  assert.match(r.answer, /Payment confirmed/);
  for (const lookup of [
    () => {
      throw new Error('private');
    },
    () => 'unexpected',
    undefined,
  ]) {
    const denied = await createPilot({ articles, lookup }).run({ message: 'SP-1042' });
    assert.equal(denied.status, 'handoff');
    assert.doesNotMatch(denied.answer, /confirmed|unexpected|private/);
  }
});
test('sensitive examples and explicit handoffs bypass model calls', async () => {
  let count = 0;
  const pilot = createPilot({
    articles,
    planner: () => {
      count++;
    },
  });
  for (const message of [
    'My password is secret',
    '我的验证码是 123456',
    'human please',
    '4111 1111 1111 1111',
  ])
    await pilot.run({ message });
  assert.equal(count, 0);
  for (const message of ['', 5, 'a'.repeat(1501)])
    await assert.rejects(pilot.run({ message }), TypeError);
});
test('OpenAI-compatible client requests one JSON decision with redirect protection', async () => {
  const request = async (url, init) => {
    assert.equal(url.href, 'https://example.invalid/v1/chat/completions');
    assert.equal(init.redirect, 'error');
    assert.equal(JSON.parse(init.body).response_format.type, 'json_object');
    return Response.json({ choices: [{ message: { content: '{"tool":"finish"}' } }] });
  };
  const planner = createPlanner({ baseURL: 'https://example.invalid/v1/', model: 'test', request });
  assert.deepEqual(await planner({ question: 'hello' }), { tool: 'finish' });
  assert.throws(() => createPlanner({ baseURL: 'http://example.invalid', model: 'test' }));
});
