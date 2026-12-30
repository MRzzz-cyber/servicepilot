// Small-corpus fallback. A server can inject a local encoder with the same batch interface.
function unit(row) {
  if (!Array.isArray(row) || !row.length || !row.every(Number.isFinite))
    throw new TypeError('Invalid vector');
  const norm = Math.sqrt(row.reduce((sum, x) => sum + x * x, 0));
  if (!Number.isFinite(norm) || norm === 0) throw new TypeError('Invalid vector norm');
  return row.map((x) => x / norm);
}

export function semanticRecall(active, embed, { threshold = 0.82, margin = 0.05 } = {}) {
  if (![threshold, margin].every((x) => Number.isFinite(x) && x >= 0 && x <= 1))
    throw new RangeError('Expected threshold and margin in [0, 1]');
  let pending;
  async function build() {
    const rows = [];
    for (let start = 0; start < active.length; start += 32) {
      const texts = active
        .slice(start, start + 32)
        .map((a) => [a.title.en, a.title.zh, ...a.aliases].join(' | '));
      const vectors = await embed(texts);
      if (vectors.length !== texts.length) throw new Error('Incomplete embedding batch');
      rows.push(...vectors.map(unit));
    }
    return rows;
  }
  return async (query) => {
    if (!active.length) return [];
    pending ??= build().catch((error) => {
      pending = undefined;
      throw error;
    });
    const rows = await pending;
    const q = unit((await embed([query]))[0]);
    const ranked = rows
      .map((row, i) => {
        if (q.length !== row.length) throw new Error('Embedding dimensions differ');
        const score = row.reduce((sum, x, j) => sum + x * q[j], 0);
        return { article: active[i], score };
      })
      .sort((a, b) => b.score - a.score);
    if (ranked[0].score < threshold || ranked[0].score - (ranked[1]?.score ?? -1) < margin) return [];
    return ranked.slice(0, 1);
  };
}

export function createEmbedder({ baseURL, apiKey, model, request = fetch }) {
  const url = new URL(baseURL.replace(/\/$/, '') + '/embeddings');
  if (
    url.protocol !== 'https:' &&
    !(url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname))
  )
    throw new Error('Use HTTPS or loopback');
  return async (input) => {
    const response = await request(url, {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(8000),
      headers: {
        'Content-Type': 'application/json',
        ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
      },
      body: JSON.stringify({ model, input }),
    });
    if (!response.ok) throw new Error(`Embedding API returned HTTP ${response.status}`);
    const rows = (await response.json()).data.sort((a, b) => a.index - b.index);
    if (rows.length !== input.length || rows.some((row, i) => row.index !== i))
      throw new Error('Unexpected embedding indices');
    return rows.map((r) => r.embedding);
  };
}
