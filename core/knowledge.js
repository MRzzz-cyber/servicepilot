const HAN = /^\p{Script=Han}$/u;
const STOP_WORDS = new Set(
  'and are can cant for from has have how not our out the this was what when where will with you your'.split(
    ' ',
  ),
);

function requireText(value, field) {
  if (typeof value !== 'string' || !value.trim()) {
    throw new TypeError(`${field} must be a nonempty string`);
  }
}

function requireDate(value, field) {
  // Parsing alone accepts impossible calendar dates such as February 30.
  if (
    typeof value !== 'string' ||
    !/^\d{4}-\d{2}-\d{2}$/.test(value) ||
    !Number.isFinite(Date.parse(value)) ||
    new Date(value).toISOString().slice(0, 10) !== value
  ) {
    throw new TypeError(`${field} must be a calendar date in YYYY-MM-DD format`);
  }
}

function validate(article, index) {
  const path = `articles[${index}]`;
  requireText(article?.id, `${path}.id`);
  requireText(article.topic, `${path}.topic`);
  if (!Number.isSafeInteger(article.version) || article.version < 1) {
    throw new TypeError(`${path}.version must be a positive integer`);
  }
  requireDate(article.effective, `${path}.effective`);
  if (article.expires !== undefined) {
    requireDate(article.expires, `${path}.expires`);
    if (article.expires <= article.effective) {
      throw new TypeError(`${path}.expires must be after effective`);
    }
  }
  for (const language of ['en', 'zh']) {
    requireText(article.title?.[language], `${path}.title.${language}`);
    requireText(article.body?.[language], `${path}.body.${language}`);
  }
  if (!Array.isArray(article.aliases)) throw new TypeError(`${path}.aliases must be an array`);
  for (const alias of article.aliases) requireText(alias, `${path}.aliases[]`);
}

// Separate Han characters even in mixed-script requests. Keep clause boundaries
// so a phrase cannot accidentally join words across two sentences.
function tokenize(text) {
  return (
    text
      .normalize('NFKC')
      .toLowerCase()
      .replace(/['’]/gu, '')
      .replace(/(\p{Script=Han})/gu, ' $1 ')
      .match(/[\p{L}\p{N}]+|[.,!?;。！？、]/gu) ?? []
  );
}

function terms(tokens) {
  const result = new Set();
  for (const [i, token] of tokens.entries()) {
    if (HAN.test(token)) {
      if (i && HAN.test(tokens[i - 1])) result.add(tokens[i - 1] + token);
    } else if (token.length >= 3 && !STOP_WORDS.has(token)) {
      result.add(token);
    }
  }
  return result;
}

function buildRanker(representatives) {
  const phrases = new Map();
  const frequency = new Map();
  const documents = representatives.map((article) => {
    const labels = [article.title.en, article.title.zh, ...article.aliases];
    for (const label of labels) {
      const tokens = tokenize(label);
      if (!tokens.length) continue;
      if (!phrases.has(tokens[0])) phrases.set(tokens[0], []);
      phrases.get(tokens[0]).push({ tokens, article });
    }
    const keywords = terms(tokenize(labels.join('. ')));
    const vocabulary = new Set([
      ...keywords,
      ...terms(tokenize(`${article.body.en}. ${article.body.zh}`)),
    ]);
    for (const word of vocabulary) frequency.set(word, (frequency.get(word) ?? 0) + 1);
    return { article, keywords, vocabulary };
  });

  return (query, limit, available) => {
    if (typeof query !== 'string') throw new TypeError('query must be a string');
    if (!Number.isSafeInteger(limit) || limit < 0)
      throw new TypeError('limit must be a nonnegative integer');
    if (!limit) return [];

    // Consume the longest phrase at each position, e.g. “charged twice” is
    // stronger than “charged”. Keep equally specific matches across topics.
    const tokens = tokenize(query);
    const exact = new Map();
    for (let i = 0; i < tokens.length; i++) {
      const candidates = phrases.get(tokens[i]);
      if (!candidates) continue;
      const hits = candidates.filter((hit) => hit.tokens.every((word, j) => word === tokens[i + j]));
      if (!hits.length) continue;
      const size = Math.max(...hits.map((hit) => hit.tokens.length));
      for (const hit of hits) {
        if (hit.tokens.length === size)
          exact.set(hit.article, Math.max(size, exact.get(hit.article) ?? 0));
      }
      tokens.fill('', i, i + size);
      i += size - 1;
    }

    // Score remaining words and Han bigrams by inverse document frequency.
    // A loose match needs two distinct terms and a title or alias anchor.
    const remaining = terms(tokens);
    const results = [];
    for (const { article, keywords, vocabulary } of documents) {
      if (available && !available.has(article)) continue;
      const size = exact.get(article);
      let score;
      if (size) {
        score = 1 - 0.2 / size;
      } else {
        let weight = 0;
        let matched = 0;
        let anchored = false;
        for (const word of remaining) {
          if (!vocabulary.has(word)) continue;
          anchored ||= keywords.has(word);
          matched++;
          weight += Math.log((documents.length + 1) / frequency.get(word));
        }
        if (!anchored || matched < 2 || weight < Math.log(documents.length + 1)) continue;
        score = (0.75 * weight) / (weight + 1);
      }
      results.push({ article, score });
    }
    return results.sort((a, b) => b.score - a.score).slice(0, limit);
  };
}

/**
 * Build a date-specific index. Dates use UTC and an exclusive expiry boundary.
 * Treat input articles as immutable and rebuild the index when policies change.
 * Only search() returns publishable articles. discover() identifies topics even
 * if their representative text is expired, future-dated or disputed.
 */
export function createIndex(articles, { asOf = new Date().toISOString().slice(0, 10) } = {}) {
  requireDate(asOf, 'asOf');
  if (!Array.isArray(articles)) throw new TypeError('articles must be an array');
  const groups = new Map();
  const owners = new Map();
  for (const [index, article] of articles.entries()) {
    validate(article, index);
    const { id, topic } = article;
    if (owners.has(id) && owners.get(id) !== topic)
      throw new TypeError(`Article id ${id} spans multiple topics`);
    owners.set(id, topic);
    if (!groups.has(topic)) groups.set(topic, []);
    groups.get(topic).push(article);
  }

  const active = [];
  const conflicts = [];
  const representatives = [];
  for (const [topic, versions] of groups) {
    versions.sort((a, b) => b.version - a.version);
    const valid = versions.filter((a) => a.effective <= asOf && (!a.expires || asOf < a.expires));
    representatives.push(valid[0] ?? versions[0]);
    if (!valid.length) continue;
    // Never silently fall back to a lower version when the winner is disputed.
    if (valid[0].version === valid[1]?.version) conflicts.push(topic);
    else active.push(valid[0]);
  }

  const rank = buildRanker(representatives);
  const available = new Set(active);
  return {
    active,
    conflicts,
    search: (query, { limit = 5 } = {}) => rank(query, limit, available),
    discover: (query, { limit = 5 } = {}) => rank(query, limit),
  };
}
