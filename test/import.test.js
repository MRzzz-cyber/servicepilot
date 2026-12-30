import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createIndex } from '../core/knowledge.js';
import { runImport } from '../tools/import.js';

const env = { DIFY_DATASET_API_KEY: 'fictional-credential' };
const base = 'https://demo.invalid/api/v1';
const dify = ['--dify', 'fictional-dataset', '--base-url', `${base}/`];
const page = (data, has_more = false) => Response.json({ data, has_more });

async function fixture(t) {
  const dir = await mkdtemp(join(tmpdir(), 'servicepilot-import-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const out = join(dir, 'review.draft.json');
  return {
    dir,
    out,
    run: (source, fetchImpl, environment = env) =>
      runImport([...source, '--out', out], { env: environment, fetchImpl }),
    drafts: async () => JSON.parse(await readFile(out, 'utf8')),
  };
}

test('Markdown stays offline, skips hidden and nested files, and emits traceable drafts', async (t) => {
  const { dir, run, drafts } = await fixture(t);
  await writeFile(join(dir, 'private-name.MD'), '\uFEFF# 运费\r\n\r\n免费配送。\n');
  await writeFile(join(dir, 'second.md'), '退货政策');
  await writeFile(join(dir, '.hidden.md'), 'ignored');
  await writeFile(join(dir, 'notes.txt'), 'ignored');
  await mkdir(join(dir, 'nested'));
  await writeFile(join(dir, 'nested', 'more.md'), 'ignored');
  const offline = t.mock.fn(() => assert.fail('Unexpected HTTP request'));
  const source = ['--markdown', dir, '--lang', 'zh'];
  const message = await run(source, offline);
  const rows = await drafts();
  assert.equal(rows.length, 2);
  assert.match(rows[0].id, /^MD-[A-F0-9]{16}$/);
  assert.deepEqual(rows[0], {
    id: rows[0].id,
    topic: `draft-${rows[0].id.slice(3).toLowerCase()}`,
    version: 1,
    effective: '9999-12-31',
    aliases: [],
    title: { en: '', zh: '运费' },
    body: { en: '', zh: '# 运费\r\n\r\n免费配送。' },
  });
  assert.notEqual(rows[1].topic, rows[0].topic);
  assert.doesNotMatch(JSON.stringify(rows), /private-name|servicepilot-import-|ignored/);
  assert.doesNotMatch(message, /private-name|servicepilot-import-|运费/);
  assert.throws(() => createIndex(rows), /title.en/);
  const reviewed = {
    ...rows[0],
    topic: 'shipping',
    aliases: ['配送费用'],
    effective: '2025-01-01',
    title: { en: 'Shipping', zh: '运费' },
    body: { en: 'Free delivery.', zh: '免费配送。' },
  };
  assert.deepEqual(createIndex([reviewed], { asOf: '2025-01-01' }).active, [reviewed]);

  await writeFile(join(dir, 'private-name.MD'), 'Edited text');
  const copy = await fixture(t);
  await copy.run(source, offline);
  assert.equal((await copy.drafts())[0].id, rows[0].id);
  assert.equal(offline.mock.callCount(), 0);
});

test('Dify pages both resources independently and excludes names, metadata and credentials', async (t) => {
  const { run, drafts } = await fixture(t);
  const responses = [
    page([{ id: 'doc-a', name: 'private-name', created_by: 'private-user' }], true),
    Response.json({
      data: [{ id: 'part-a', content: 'How fast?', answer: 'Two days.' }],
      total: 2,
      page: 1,
    }),
    Response.json({
      data: [{ id: 'part-b', content: 'Shipping', document_id: 'doc-a' }],
      total: 2,
      page: 2,
    }),
    page([{ id: 'doc-b' }]),
    page([{ id: 'part-a', content: 'Returns', attachments: [{ source_url: 'private-url' }] }]),
  ];
  const fetchMock = t.mock.fn(async () => responses.shift());
  const message = await run(dify, fetchMock);
  const documents = `${base}/datasets/fictional-dataset/documents`;
  assert.deepEqual(
    fetchMock.mock.calls.map(({ arguments: [url, init] }) => {
      assert.equal(init.method, 'GET');
      assert.equal(init.headers.Authorization, `Bearer ${env.DIFY_DATASET_API_KEY}`);
      assert.equal(init.redirect, 'error');
      assert.ok(init.signal instanceof AbortSignal);
      return url;
    }),
    ['', '/doc-a/segments', '/doc-a/segments', '', '/doc-b/segments'].map(
      (path, index) => `${documents}${path}?page=${[1, 1, 2, 2, 1][index]}&limit=100`,
    ),
  );
  const rows = await drafts();
  assert.equal(new Set(rows.map((row) => row.id)).size, 3);
  assert.deepEqual(
    rows.map((row) => row.body.en),
    ['How fast?\n\nTwo days.', 'Shipping', 'Returns'],
  );
  assert.ok(rows.every((row) => !row.title.zh && !row.body.zh && row.id.startsWith('DF-')));
  assert.doesNotMatch(message + JSON.stringify(rows), /private-|fictional-|doc-a|part-b|demo.invalid/);
});

test('existing files stay intact and invalid arguments never trigger HTTP', async (t) => {
  const { out, run } = await fixture(t);
  const offline = t.mock.fn(() => assert.fail('Unexpected HTTP request'));
  assert.match(await runImport(['--help'], { env: {}, fetchImpl: offline }), /--markdown/);
  for (const args of [
    [],
    ['--dify', 'demo'],
    [...dify, '--markdown', '.'],
    [...dify, '--lang', 'fr'],
    [...dify, '--key', 'private-key'],
    [...dify, '--dify', 'extra'],
    ['--dify', '../id', '--base-url', base],
  ]) {
    await assert.rejects(run(args, offline), /Create a private JSON draft|Invalid Dify identifier/);
  }
  for (const url of [
    'http://demo.invalid',
    'https://key@demo.invalid',
    `${base}?secret`,
    `${base}#fragment`,
  ]) {
    await assert.rejects(run(['--dify', 'demo', '--base-url', url], offline), /HTTPS API root/);
  }
  await assert.rejects(run(dify, offline, {}), /DIFY_DATASET_API_KEY/);
  await writeFile(out, 'keep');
  await assert.rejects(run(dify, offline), /already exists/);
  assert.equal(await readFile(out, 'utf8'), 'keep');
  assert.equal(offline.mock.callCount(), 0);
});

test('HTTP, JSON, validation and pagination failures leave no partial drafts or sensitive diagnostics', async (t) => {
  const { run, out } = await fixture(t);
  const doc = () => page([{ id: 'private-doc' }]);
  const part = { id: 'private-segment', content: 'private-text' };
  const failures = [
    [[doc(), page([part], true), new Response('private-text', { status: 429 })], /HTTP 429/],
    [[new Response('private-text')], /Dify JSON/],
    [[Response.json({ data: null })], /Invalid Dify page/],
    [[page([], true)], /pagination/],
    [[doc(), page([part], true), page([part])], /repeated page/],
    [[doc(), page([{ ...part, content: env.DIFY_DATASET_API_KEY }])], /Credential/],
    [[doc(), page([{ ...part, document_id: 'other' }])], /Invalid Dify segment/],
    [[page([{ id: '../private-path' }])], /Invalid Dify identifier/],
    [[doc(), page([])], /No source articles/],
    [[], /request failed/],
  ];
  for (const [queue, expected] of failures) {
    await assert.rejects(
      run(dify, async () => {
        if (!queue.length) throw new Error('private-network-error fictional-credential');
        return queue.shift();
      }),
      (error) => {
        assert.match(error.message, expected);
        assert.doesNotMatch(error.message, /private-|fictional-|servicepilot-import-/);
        return true;
      },
    );
    await assert.rejects(readFile(out), { code: 'ENOENT' });
  }
});

test('empty and invalid Markdown inputs fail safely', async (t) => {
  const { dir, run, out } = await fixture(t);
  const local = ['--markdown', dir];
  const offline = t.mock.fn(() => assert.fail('Unexpected HTTP request'));
  await assert.rejects(run(local, offline), /No source articles/);
  await writeFile(join(dir, 'empty.md'), '   ');
  await assert.rejects(run(local, offline), /Empty or binary/);
  await writeFile(join(dir, 'empty.md'), Buffer.from([0xff]));
  await assert.rejects(run(local, offline), /UTF-8/);
  await assert.rejects(readFile(out), { code: 'ENOENT' });
  assert.equal(offline.mock.callCount(), 0);
});
