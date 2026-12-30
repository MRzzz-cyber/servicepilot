import assert from 'node:assert/strict';
import test from 'node:test';
import { createIndex } from '../core/knowledge.js';
import { articles } from '../knowledge/articles.js';

const asOf = '2025-07-01';
const index = createIndex(articles, { asOf });
const topics = (hits) => hits.map(({ article }) => article.topic);
const refund = index.active.find((a) => a.topic === 'refund');
const login = index.active.find((a) => a.topic === 'login');

test('each sample topic has one concise, bilingual reply', () => {
  assert.deepEqual(index.conflicts, []);
  assert.deepEqual(index.active.map((a) => a.topic).sort(), [
    'cancel',
    'credits',
    'duplicate',
    'export',
    'invoice',
    'login',
    'payment',
    'refund',
    'renewal',
    'reset',
  ]);
  for (const article of index.active) {
    assert.ok(article.body.en.length <= 150);
    assert.ok(article.body.zh.length <= 65);
    for (const label of [...Object.values(article.title), ...article.aliases]) {
      assert.deepEqual(topics(index.search(label)), [article.topic], label);
    }
  }
});

test('multi-intent queries in either language retrieve exactly the four requested topics', () => {
  for (const message of [
    'I paid yesterday, my credits are missing, I want a refund and I can’t log in.',
    '我昨天充值了会员，但是积分没有到账，现在想退款，结果发现账号也登录不上了。',
  ]) {
    const hits = index.search(message, { limit: 10 });
    assert.deepEqual(topics(hits).sort(), ['credits', 'login', 'payment', 'refund']);
    assert.deepEqual(index.discover(message), hits);
    assert.ok(hits.every(({ score }, i) => score > 0 && score <= (hits[i - 1]?.score ?? 1)));
  }
});

test('the most specific phrase wins without masking a separate request', () => {
  for (const [message, topic] of [
    ['I was charged twice.', 'duplicate'],
    ['我的银行卡被重复扣款了', 'duplicate'],
    ['Cancel auto-renewal', 'cancel'],
    ['如何关闭自动续费？', 'cancel'],
    ['Was my payment for SP-1042 successful?', 'payment'],
    ['订单支付状态', 'payment'],
    ['ＩＮＶＯＩＣＥ', 'invoice'],
    ['忘了密码', 'reset'],
    ['SIGN-IN', 'login'],
  ]) {
    assert.deepEqual(topics(index.search(message)), [topic], message);
  }
  assert.deepEqual(topics(index.search('charged twice, 我要退款')).sort(), ['duplicate', 'refund']);
});

test('lexical fallback matches scattered terms but discounts weak and accidental overlap', () => {
  assert.deepEqual(topics(index.search('change my account password')), ['reset']);
  assert.deepEqual(topics(index.search('忘记了原来的密码')), ['reset']);
  for (const text of [
    '',
    '   ',
    '!!!',
    'student discount?',
    '你们有学生优惠吗？',
    'unpaid',
    'refundable',
    'What happens if I log out today?',
    'I have an account',
    'What is the billing date?',
    '信用卡',
  ]) {
    assert.deepEqual(index.search(text), [], text);
  }
});

test('results are unique per topic, deterministic and bounded after ranking', () => {
  const text = 'refund refund invoice credits login renew export';
  const hits = index.search(text, { limit: 100 });
  assert.equal(new Set(topics(hits)).size, 6);
  assert.equal(hits.length, 6);
  assert.deepEqual(index.search(text), hits.slice(0, 5));
  assert.deepEqual(index.search(text, { limit: 2 }), hits.slice(0, 2));
  assert.deepEqual(index.discover(text, { limit: 0 }), []);
  assert.deepEqual(createIndex([]).search(text), []);
});

test('UTC dates are inclusive on effective and exclusive on expires', () => {
  const old = articles.find((a) => a.topic === 'refund' && a.version === 1);
  const historical = createIndex(articles, { asOf: '2024-12-31' });
  assert.deepEqual(historical.active, [old]);
  assert.equal(historical.search('refund')[0].article.version, 1);
  const boundary = createIndex([old, refund], { asOf: old.expires });
  assert.deepEqual(boundary.active, [refund]);
  assert.deepEqual(createIndex([old], { asOf: old.expires }).active, []);
  const today = new Date().toISOString().slice(0, 10);
  assert.equal(createIndex([{ ...old, expires: undefined, effective: today }]).active.length, 1);
});

test('only ties at the highest in-force version quarantine a topic', () => {
  const lower = { ...refund, version: 1 };
  const future = { ...refund, version: 3, effective: '2026-01-01' };
  const expired = { ...refund, version: 4, expires: '2025-06-01' };
  const history = [future, lower, expired, refund, { ...lower, id: 'REF-B' }, login];
  const clean = createIndex(history, { asOf });
  assert.deepEqual(clean.active, [refund, login]);
  assert.deepEqual(clean.conflicts, []);
  assert.equal(clean.discover('refund')[0].article, refund);
  const disputed = createIndex([...history, { ...refund, id: 'REF-C' }], { asOf });
  assert.deepEqual(disputed.active, [login]);
  assert.deepEqual(disputed.conflicts, ['refund']);
  assert.deepEqual(topics(disputed.search('申请退款 login', { limit: 1 })), ['login']);
  assert.deepEqual(topics(disputed.discover('申请退款 login')), ['refund', 'login']);
});

test('discover can detect expired and future topics without exposing them to search', () => {
  const inactive = createIndex(
    [
      { ...refund, expires: asOf },
      { ...login, effective: '2026-01-01' },
    ],
    { asOf },
  );
  assert.deepEqual(inactive.active, []);
  assert.deepEqual(inactive.search('退款 login'), []);
  assert.deepEqual(topics(inactive.discover('退款 login')), ['refund', 'login']);
});

test('reject malformed records, impossible calendar dates and invalid queries', () => {
  for (const invalid of [
    { id: '' },
    { topic: null },
    { version: 0 },
    { version: 1.5 },
    { effective: '2025-02-29' },
    { expires: refund.effective },
    { expires: '2026-1-01' },
    { expires: null },
    { title: { en: 'Test' } },
    { body: { en: ' ', zh: '内容' } },
    { aliases: 'refund' },
    { aliases: [42] },
  ]) {
    assert.throws(() => createIndex([{ ...refund, ...invalid }]), TypeError);
  }
  assert.throws(() => createIndex([null]), TypeError);
  assert.throws(() => createIndex(null), TypeError);
  assert.throws(() => createIndex([refund, { ...login, id: refund.id }]), TypeError);
  assert.throws(() => createIndex([], { asOf: '2024-02-30' }), TypeError);
  assert.throws(() => index.search(null), TypeError);
  assert.throws(() => index.discover('refund', { limit: -1 }), TypeError);
});
