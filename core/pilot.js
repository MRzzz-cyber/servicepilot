import { createIndex } from './knowledge.js';
import { semanticRecall } from './semantic.js';

const pair = (en, zh) => ({ en, zh });
const escalation = pair(
  'I couldn’t verify this in the available policies. A support specialist needs to review it.',
  '现有资料无法核实这个问题，需要人工客服进一步确认。',
);
const ask = pair(
  'Which part should we look at first? Please describe the issue without sharing passwords or payment details.',
  '你遇到了什么问题？请简要描述情况，别发送密码或支付信息。',
);
const review = pair(
  'A specialist must review your request. No changes have been made.',
  '该请求需要人工审核，目前没有执行任何变更。',
);
const followUp =
  /^(?:and then|what next|what about that|still (?:waiting|not working)|it still (?:fails|doesn.t work)|那怎么办|然后呢|还是不行|还没到|怎么办)[?？!！.。\s]*$/iu;
const wantsHuman =
  /\b(human|real person|live agent|speak to (?:an? )?agent)\b|转人工|找人工|真人客服/iu;
const wantsAction =
  /\b(?:issue|approve|process|give me|send me) (?:me )?(?:a |my |the )?refund|refund me|(?:^|please |could you |can you |and )cancel (?:my|the) (?:subscription|plan|membership)|帮我退|直接退|立刻退|马上退|帮我取消|给我退款/iu;
const protect =
  /\b(?:password|passcode|otp|cvv|verification code)\s*(?:(?:is\b|[:=])\s*\S+|\S*\d)|(?:密码|验证码)\s*(?:是|为|[:：])?\s*\w+|(?:\d[ -]?){13,19}/iu;
const privateData = pair(
  'Please remove any passwords, verification codes or card numbers and try again.',
  '请先删除密码、验证码或卡号，再重新描述问题。',
);
const vague =
  /^(?:hi|hello|help(?: me)?|hey|你好|您好|在吗|有问题|帮帮我|有个问题|求助)[，,?？!！.。\s]*$/iu;

/** The host binds an authenticated, read-only lookup. Never take a customer ID from a prompt. */
export function createPilot({ articles, asOf, planner, lookup, maxSteps = 4, embed, semanticOptions }) {
  if (!Number.isInteger(maxSteps) || maxSteps < 1 || maxSteps > 8)
    throw new RangeError('maxSteps must be 1–8');
  const index = createIndex(articles, { asOf });
  const active = new Map(index.active.map((a) => [a.topic, a]));
  const fallback = embed && semanticRecall(index.active, embed, semanticOptions);

  async function run({ message, previous = '', disabled = [], lang } = {}) {
    if (typeof message !== 'string' || !message.trim() || message.length > 1500)
      throw new TypeError('Expected 1–1500 characters');
    if (typeof previous !== 'string' || previous.length > 1500 || !Array.isArray(disabled))
      throw new TypeError('Invalid context');
    const text = message.trim();
    const locale = lang || (/\p{Script=Han}/u.test(text) ? 'zh' : 'en');
    if (!['en', 'zh'].includes(locale)) throw new TypeError('Invalid language');
    const trace = [],
      parts = [],
      gaps = [],
      sources = [],
      seen = new Set();
    function finish(status, note) {
      if (note) parts.push({ text: note[locale] });
      trace.push({ event: 'decision', status });
      const handoff =
        status === 'handoff'
          ? {
              reason: gaps.length ? 'evidence_gap' : note === review ? 'review_requested' : 'no_match',
              references: sources.map((s) => ({ id: s.id, version: s.version })),
              unresolved: gaps.map((g) => g.topic),
              submitted: false,
            }
          : undefined;
      return {
        status,
        answer: parts.map((p) => p.text + (p.source ? ` [${p.source}]` : '')).join('\n\n'),
        parts,
        sources,
        gaps,
        trace,
        handoff,
      };
    }
    if (protect.test(text)) return finish('clarify', privateData);
    if (wantsHuman.test(text)) return finish('handoff', review);
    const contextual = followUp.test(text) && previous.trim() && !protect.test(previous);
    if (vague.test(text) || (!contextual && followUp.test(text))) return finish('clarify', ask);
    const question = contextual ? previous.trim() : text;
    if (contextual) trace.push({ event: 'context', turns: 1 });
    const orderIds = [...new Set(question.toUpperCase().match(/\bSP-\d{4,10}\b/g) || [])];
    if (orderIds.length > 1)
      return finish(
        'clarify',
        pair('Please provide one order reference at a time.', '请一次提供一个订单编号。'),
      );
    const blocked = new Set(disabled);
    const available = (a) => a && !blocked.has(a.id);

    // Discovery can signal a hole. Only the approved, effective article may reach the reply.
    async function search(query) {
      let hits = index.discover(query, { limit: 7 });
      if (!hits.length && fallback) {
        try {
          hits = await fallback(query);
          trace.push({ event: 'semantic', matched: !!hits.length });
        } catch {
          trace.push({ event: 'semantic_unavailable' });
        }
      }
      if (hits.length > 6 && !gaps.some((g) => g.reason === 'limit'))
        gaps.push({ topic: 'overflow', reason: 'limit' });
      const topics = [];
      for (const { article, score } of hits.slice(0, 6)) {
        const topic = article.topic;
        if (seen.has(topic)) continue;
        seen.add(topic);
        topics.push(topic);
        const a = active.get(topic);
        if (!available(a)) {
          const reason = index.conflicts.includes(topic) ? 'conflict' : a ? 'disabled' : 'inactive';
          gaps.push({ topic, reason });
          continue;
        }
        sources.push({
          id: a.id,
          version: a.version,
          topic,
          title: a.title[locale],
          quote: a.body[locale],
          effective: a.effective,
          score,
        });
      }
      trace.push({ event: 'search', topics });
    }
    await search(question);
    let checked = false;
    async function checkOrder() {
      if (!lookup || checked || orderIds.length !== 1) return false;
      checked = true;
      let state;
      try {
        state = await lookup(orderIds[0]);
      } catch {
        state = null;
      }
      const labels = {
        paid: pair('Payment confirmed', '已支付'),
        pending: pair('Payment pending', '支付处理中'),
        failed: pair('Payment failed', '支付失败'),
      };
      if (Object.hasOwn(labels, state))
        parts.push({ text: `${orderIds[0]} · ${labels[state][locale]}`, tool: 'order' });
      else gaps.push({ topic: 'order', reason: 'unverified' });
      trace.push({ event: 'order', verified: !!parts.length });
      return true;
    }

    // A planner proposes bounded reads, never prose, identifiers, credentials or writes.
    if (planner) {
      const queries = new Set([question.toLowerCase()]);
      for (let step = 0; step < maxSteps; step++) {
        try {
          const action = await planner({
            question,
            topics: [...seen],
            gaps: [...gaps],
            canCheckOrder: !!lookup && orderIds.length === 1 && !checked,
            evidence: sources.map((s) => ({ topic: s.topic, quote: s.quote })),
            order: parts[0]?.text,
          });
          if (action?.tool === 'finish') break;
          if (action?.tool === 'handoff') {
            gaps.push({ topic: 'review', reason: 'requested' });
            break;
          }
          if (action?.tool === 'order' && (await checkOrder())) continue;
          const q = typeof action?.query === 'string' ? action.query.trim() : '';
          if (action?.tool !== 'search' || !q || q.length > 180 || queries.has(q.toLowerCase())) {
            trace.push({ event: 'stop' });
            break;
          }
          queries.add(q.toLowerCase());
          await search(q);
        } catch {
          trace.push({ event: 'planner_unavailable' });
          break;
        }
      }
    }
    if (orderIds.length === 1 && !checked && lookup) await checkOrder();
    if (orderIds.length && !lookup) gaps.push({ topic: 'order', reason: 'unverified' });
    for (const s of sources) parts.push({ text: s.quote, source: s.id });
    if (gaps.length || !parts.length) {
      const missing = gaps.map((g) => active.get(g.topic)?.title[locale]).filter(Boolean);
      return finish(
        'handoff',
        missing.length
          ? pair(
              `I couldn’t verify ${missing.join(', ')}. A specialist needs to review this part.`,
              `「${missing.join('、')}」目前缺少可用依据，这部分需要人工核实。`,
            )
          : escalation,
      );
    }
    if (wantsAction.test(text)) return finish('handoff', review);
    if (contextual && /still|还是|还没/iu.test(text)) return finish('handoff', review);
    return finish('answer');
  }
  return { run, index };
}
