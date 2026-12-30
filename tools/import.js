#!/usr/bin/env node
import { createHash } from 'node:crypto';
import { lstat, open, readFile, readdir, unlink } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

const usage = `Create a private JSON draft for manual review (Node 22+).
  node tools/import.js --markdown DIR --out NEW.json [--lang en|zh]
  node tools/import.js --dify DATASET_ID --base-url HTTPS_API_ROOT --out NEW.json [--lang en|zh]
Source language defaults to en. Dify requires DIFY_DATASET_API_KEY in the environment.`;

// Only these messages can reach the terminal. System and API errors may contain private data.
class ImportError extends Error {}

function options(args) {
  const string = { type: 'string' };
  let parsed;
  try {
    parsed = parseArgs({
      args,
      tokens: true,
      options: { markdown: string, dify: string, 'base-url': string, out: string, lang: string },
    });
  } catch {
    throw new ImportError(usage);
  }
  const { markdown, dify, 'base-url': base, out, lang = 'en' } = parsed.values;
  if (
    parsed.tokens.length !== Object.keys(parsed.values).length ||
    Object.values(parsed.values).some((value) => !value.trim()) ||
    Boolean(markdown) === Boolean(dify) ||
    Boolean(dify) !== Boolean(base) ||
    !out?.toLowerCase().endsWith('.json') ||
    !['en', 'zh'].includes(lang)
  ) {
    throw new ImportError(usage);
  }
  if ([out, markdown].some((path) => path && /^[\\/]{2}/.test(resolve(path)))) {
    throw new ImportError('Use local file paths.');
  }
  return { markdown: markdown && resolve(markdown), dify, base, out, lang };
}

function article(source, text, lang) {
  const key = createHash('sha256').update(JSON.stringify(source)).digest('hex').slice(0, 16);
  const body = text.trim();
  if (!body || body.includes('\0')) throw new ImportError('Empty or binary source text.');
  const title = body
    .split(/\r?\n/, 1)[0]
    .replace(/^#{1,6}\s+/, '')
    .trim();
  const localized = (value) => ({ en: '', zh: '', [lang]: value });
  return {
    id: `${source[0]}-${key.toUpperCase()}`,
    topic: `draft-${key}`,
    version: 1,
    effective: '9999-12-31',
    title: localized([...title].slice(0, 100).join('')),
    body: localized(body),
    aliases: [],
  };
}

async function* markdownArticles({ markdown, lang }) {
  if (!(await lstat(markdown)).isDirectory()) {
    throw new ImportError('Select a local directory without a symlink.');
  }
  const files = (await readdir(markdown, { withFileTypes: true }))
    .filter((file) => file.isFile() && !file.name.startsWith('.') && /\.md$/i.test(file.name))
    .map((file) => file.name)
    .sort();
  const decoder = new TextDecoder('utf-8', { fatal: true });
  for (const file of files) {
    const data = await readFile(join(markdown, file));
    yield article(['MD', file], decoder.decode(data), lang);
  }
}

function checkId(id) {
  if (typeof id !== 'string' || !/^[a-zA-Z0-9_-]{1,128}$/.test(id)) {
    throw new ImportError('Invalid Dify identifier.');
  }
}

async function* list(url, request) {
  const ids = new Set();
  let total;
  for (let page = 1; ; page++) {
    const result = await request(`${url}?page=${page}&limit=100`);
    if (
      !Array.isArray(result?.data) ||
      result.data.length > 100 ||
      (result.page !== undefined && result.page !== page) ||
      (result.has_more !== undefined && typeof result.has_more !== 'boolean') ||
      (result.total !== undefined && (!Number.isSafeInteger(result.total) || result.total < 0)) ||
      (total !== undefined && total !== result.total)
    ) {
      throw new ImportError('Invalid Dify page or changing result count.');
    }
    total = result.total;
    for (const item of result.data) {
      checkId(item?.id);
      if (ids.has(item.id)) throw new ImportError('Duplicate Dify ID or repeated page.');
      ids.add(item.id);
    }
    const more = result.has_more ?? (total !== undefined && ids.size < total);
    if (
      (total === undefined && result.has_more === undefined) ||
      (total !== undefined && (ids.size > total || more !== ids.size < total)) ||
      (!result.data.length && (more || page > 1))
    ) {
      throw new ImportError('Inconsistent Dify pagination.');
    }
    yield* result.data;
    if (!more) return;
  }
}

async function* difyArticles({ dify, base, lang }, apiKey, fetchImpl) {
  checkId(dify);
  if (!apiKey || !/^[!-~]+$/.test(apiKey)) throw new ImportError('Set DIFY_DATASET_API_KEY.');
  const endpoint = URL.canParse(base) && new URL(base);
  if (
    !endpoint ||
    !/^https:\/\/[^/]/i.test(base) ||
    endpoint.username ||
    endpoint.password ||
    /[?#\\\s]/.test(base)
  ) {
    throw new ImportError('Use an HTTPS API root without credentials, query or fragment.');
  }
  let requests = 0;
  async function request(url) {
    if (++requests > 10000) throw new ImportError('Dify request limit exceeded.');
    let response;
    try {
      response = await fetchImpl(url, {
        method: 'GET',
        redirect: 'error',
        signal: AbortSignal.timeout(30000),
        headers: { Authorization: `Bearer ${apiKey}`, Accept: 'application/json' },
      });
    } catch {
      throw new ImportError('Dify request failed. Check the endpoint, connection and timeout.');
    }
    if (!response.ok) throw new ImportError(`Dify request failed (HTTP ${response.status}).`);
    try {
      return await response.json();
    } catch {
      throw new ImportError('Could not read Dify JSON.');
    }
  }

  const documents = `${endpoint.href.replace(/\/+$/, '')}/datasets/${dify}/documents`;
  for await (const doc of list(documents, request)) {
    for await (const segment of list(`${documents}/${doc.id}/segments`, request)) {
      const { content, answer, document_id } = segment;
      if (
        typeof content !== 'string' ||
        !content.trim() ||
        (answer != null && typeof answer !== 'string') ||
        (document_id !== undefined && document_id !== doc.id)
      ) {
        throw new ImportError('Invalid Dify segment.');
      }
      const text = answer?.trim() ? `${content}\n\n${answer}` : content;
      if (text.includes(apiKey)) throw new ImportError('Credential detected in source text.');
      yield article(['DF', dify, doc.id, segment.id], text, lang);
    }
  }
}

export async function runImport(args, { env = process.env, fetchImpl = globalThis.fetch } = {}) {
  if (args.length === 1 && args[0] === '--help') return usage;
  const opts = options(args);
  let output;
  try {
    // Reserve the destination before any HTTP request, including when another run races us.
    output = await open(opts.out, 'wx', 0o600);
  } catch (error) {
    throw new ImportError(error.code === 'EEXIST' ? 'Output already exists.' : 'Cannot create output.');
  }
  try {
    const source = opts.markdown
      ? markdownArticles(opts)
      : difyArticles(opts, env.DIFY_DATASET_API_KEY, fetchImpl);
    const drafts = [];
    const topics = new Set();
    for await (const draft of source) {
      if (topics.has(draft.topic)) throw new ImportError('Duplicate draft topic.');
      topics.add(draft.topic);
      drafts.push(draft);
    }
    if (!drafts.length) throw new ImportError('No source articles found.');
    await output.writeFile(`${JSON.stringify(drafts, null, 2)}\n`);
    await output.close();
    return `Created ${drafts.length} draft(s). Review, translate and date each article before use.`;
  } catch (error) {
    try {
      await output.close();
      await unlink(opts.out);
    } catch {
      throw new ImportError('Import failed. Check the destination for an incomplete draft.');
    }
    if (error instanceof ImportError) throw error;
    throw new ImportError('Import failed. Check the input path, UTF-8 encoding and output storage.');
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    console.log(await runImport(process.argv.slice(2)));
  } catch (error) {
    console.error(error instanceof ImportError ? error.message : 'Import failed.');
    process.exitCode = 1;
  }
}
