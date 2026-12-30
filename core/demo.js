import { createPilot } from './pilot.js';
import { articles } from '../knowledge/articles.js';

export const demoLookup = async (id) => (id === 'SP-1042' ? 'paid' : null);
export const demo = createPilot({ articles, lookup: demoLookup });
export const scenarios = [
  [
    'layers',
    'Four issues, one message',
    '一条消息，四个诉求',
    'I paid yesterday, my credits are missing, I want a refund and I can’t log in.',
    '我昨天充值了会员，但是积分没有到账，现在想退款，结果发现账号也登录不上了。',
  ],
  [
    'receipt',
    'Check a payment',
    '核对订单',
    'Was my payment for SP-1042 successful?',
    '能查下订单 SP-1042 的支付状态吗？',
  ],
  [
    'undo',
    'Request a refund',
    '申请退款',
    'Please issue a refund for my membership.',
    '帮我退款，会员我不需要了。',
  ],
  ['lock', 'Locked out', '无法登录', 'I can’t log in to my account.', '我的账号登录不上了。'],
  [
    'card',
    'Charged twice',
    '重复扣款',
    'I was charged twice. What should I do?',
    '我的银行卡被重复扣款了，应该怎么办？',
  ],
  ['search', 'Missing policy', '知识空白', 'Do you offer a student discount?', '你们有学生折扣吗？'],
].map(([icon, en, zh, q, z]) => ({ icon, title: { en, zh }, message: { en: q, zh: z } }));
