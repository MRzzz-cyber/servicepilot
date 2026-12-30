import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname } from 'node:path';
import { createPilot } from './core/pilot.js';
import { createPlanner } from './core/planner.js';
import { createEmbedder } from './core/semantic.js';
import { articles } from './knowledge/articles.js';
import { demoLookup } from './core/demo.js';
import { files } from './tools/public.js';

const port = Number(process.env.PORT || 4173);
const origin = `http://127.0.0.1:${port}`;
const planner = process.env.SP_MODEL
  ? createPlanner({
      baseURL: process.env.SP_BASE_URL,
      model: process.env.SP_MODEL,
      apiKey: process.env.SP_API_KEY,
    })
  : undefined;
const local = process.env.SP_ARTICLES;
const embed = process.env.SP_EMBED_MODEL
  ? createEmbedder({
      baseURL: process.env.SP_EMBED_URL,
      apiKey: process.env.SP_EMBED_KEY,
      model: process.env.SP_EMBED_MODEL,
    })
  : undefined;
const pilot = createPilot({
  articles: local ? JSON.parse(await readFile(local, 'utf8')) : articles,
  lookup: local ? undefined : demoLookup,
  planner,
  embed,
});
const mime = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.svg': 'image/svg+xml',
  '.css': 'text/css',
};

createServer(async (req, res) => {
  const send = (code, data, type = 'application/json') => {
    res.writeHead(code, {
      'Content-Type': type + '; charset=utf-8',
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'no-store',
    });
    res.end(data);
  };
  if (req.headers.host !== `127.0.0.1:${port}` || (req.headers.origin && req.headers.origin !== origin))
    return send(403, '{}');
  const path = req.url.split('?')[0];
  try {
    if (req.method === 'POST' && path === '/api/answer') {
      if (req.headers['content-type']?.split(';')[0] !== 'application/json') return send(415, '{}');
      let body = '';
      req.setEncoding('utf8');
      for await (const chunk of req) {
        body += chunk;
        if (body.length > 16000) return send(413, '{}');
      }
      const { message, previous, lang } = JSON.parse(body);
      return send(200, JSON.stringify(await pilot.run({ message, previous, lang })));
    }
    const name = path === '/' ? 'index.html' : path.slice(1);
    if (req.method !== 'GET' || !files.includes(name)) return send(404, '{}');
    send(200, await readFile(new URL(name, import.meta.url)), mime[extname(name)]);
  } catch (error) {
    send(
      error instanceof SyntaxError || error instanceof TypeError ? 400 : 500,
      '{"error":"Unable to process request"}',
    );
  }
}).listen(port, '127.0.0.1', () =>
  console.log(
    `Playground (offline fixtures) ${origin}\nPOST ${origin}/api/answer · ${planner ? 'planner enabled' : 'no planner'} · ${embed ? 'embeddings enabled' : 'lexical search'} · ${local ? 'custom articles' : 'demo data'}`,
  ),
);
