import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createPilot } from '../core/pilot.js';
import { createEmbedder } from '../core/semantic.js';
import { articles } from '../knowledge/articles.js';

const sample = articles.filter((a) => ['refund', 'credits'].includes(a.topic));
const query = 'Please reverse the transaction';
test('semantic fallback reuses active vectors, abstains on ambiguity, and respects disabled IDs', async () => {
  const calls = [];
  const embed = async (input) => {
    calls.push(input);
    return input.length === 2
      ? [
          [1, 0],
          [0, 1],
        ]
      : input[0] === query
        ? [[2, 0]]
        : [[1, 1]];
  };
  const pilot = createPilot({ articles: sample, embed });
  await pilot.run({ message: 'credits' });
  assert.equal(calls.length, 0);
  const [a, b] = await Promise.all([
    pilot.run({ message: query }),
    pilot.run({ message: query, disabled: ['REF-01'] }),
  ]);
  assert.equal(a.sources[0].version, 2);
  assert.equal(b.status, 'handoff');
  assert.equal(b.sources.length, 0);
  assert.equal(calls.filter((x) => x.length === 2).length, 1);
  assert.equal((await pilot.run({ message: 'Something else' })).status, 'handoff');
});
test('invalid vectors fail closed, catalog build can recover', async () => {
  let first = true;
  const embed = async (input) => {
    if (first) {
      first = false;
      return [
        [0, 0],
        [0, 0],
      ];
    }
    return input.length === 2
      ? [
          [1, 0],
          [0, 1],
        ]
      : [[1, 0]];
  };
  const pilot = createPilot({ articles: sample, embed });
  assert.equal((await pilot.run({ message: query })).status, 'handoff');
  assert.equal((await pilot.run({ message: query })).status, 'answer');
});
test('embedding provider aligns batch results by input index', async () => {
  const embed = createEmbedder({
    baseURL: 'https://example.invalid/v1',
    model: 'demo',
    request: async (url, options) => {
      assert.equal(url.pathname, '/v1/embeddings');
      assert.equal(options.redirect, 'error');
      return Response.json({
        data: [
          { index: 1, embedding: [1, 2] },
          { index: 0, embedding: [2, 1] },
        ],
      });
    },
  });
  assert.deepEqual(await embed(['a', 'b']), [
    [2, 1],
    [1, 2],
  ]);
});
