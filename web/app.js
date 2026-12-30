import { demo, scenarios } from '../core/demo.js';
import { evaluate } from '../eval/cases.js';

const $ = (s) => document.querySelector(s);
const repo = 'https://github.com/MRzzz-cyber/servicepilot';
const paths = {
  play: 'M3 4h18v13H9l-6 4z M8 9h8M8 13h5',
  book: 'M12 6Q8 3 2 5v14q6-2 10 1 4-3 10-1V5q-6-2-10 1v14',
  tests: 'M4 20V9m7 11V4m7 16v-7M2 20h20',
  layers: 'm2 7 10-5 10 5-10 5z M2 12l10 5 10-5M2 17l10 5 10-5',
  receipt: 'M5 2h14v20l-4-3-3 3-3-3-4 3zM9 7h6M9 11h5',
  undo: 'M3 10h12a5 5 0 0 1 0 10H9M8 5l-5 5 5 5',
  lock: 'M5 10h14v11H5z M8 10V7a4 4 0 0 1 8 0v3m-4 5v2',
  card: 'M2 5h20v14H2z M2 10h20M6 15h3',
  search: 'M18 10a8 8 0 1 1-16 0 8 8 0 0 1 16 0Zm-2 6 6 6',
  send: 'M12 20V4m-7 7 7-7 7 7',
  replay: 'M3 11a9 9 0 1 1 2 7M3 4v7h7',
  external: 'M6 18 18 6H7m11 0v11',
  down: 'm7 10 5 5 5-5',
  check: 'm4 12 5 5L20 6',
  file: 'M5 2h9l5 5v15H5zM14 2v6h5M9 12h6m-6 4h5',
  download: 'M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5',
  plus: 'M12 5v14M5 12h14',
  trace: 'M3 12h5l3-8 4 16 3-8h4',
  warn: 'M12 3 2 21h20zM12 10v4m0 3v.3',
  globe: 'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0ZM2 12h20M12 2q-9 10 0 20 9-10 0-20',
  github:
    'M9 22v-4c-4 1-4-2-6-2m12 6v-4a4 4 0 0 0-1-3c4-.4 7-2 7-7a5 5 0 0 0-2-4V1l-4 2a14 14 0 0 0-6 0L5 1v3a5 5 0 0 0-2 4c0 5 3 6.6 7 7a4 4 0 0 0-1 3',
};
const icon = (k, size = 17) =>
  `<svg aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="${paths[k]}"/></svg>`;
const esc = (s) =>
  String(s)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
const getLang = () =>
  new URLSearchParams(location.search).get('lang') === 'zh' ||
  (!location.search && navigator.language.startsWith('zh'))
    ? 'zh'
    : 'en';
let lang = getLang(),
  selected = 0,
  turns = [],
  excluded = new Set(),
  result,
  suite,
  revision = 0;
const t = (en, zh) => (lang === 'en' ? en : zh);
const pages = () => ({
  play: t('Playground', '演练场'),
  book: t('Knowledge', '知识库'),
  tests: t('Evaluations', '评测集'),
});
const page = () => (Object.hasOwn(pages(), location.hash.slice(1)) ? location.hash.slice(1) : 'play');
const label = (s) =>
  ({
    answer: t('Answered', '有依据'),
    clarify: t('Clarify', '需追问'),
    handoff: t('Human review', '转人工审核'),
  })[s];
const articles = demo.index.active;
const byId = (id) => articles.find((a) => a.id === id);
const current = () => turns.at(-1);
const scn = () => scenarios[selected];
const eventName = (e) =>
  ({
    context: t('Follow-up linked', '关联上文'),
    search: t('Knowledge search', '知识检索'),
    order: t('Order lookup', '核对订单'),
    decision: t('Decision', '决策'),
  })[e.event] || e.event;

function start(i) {
  selected = i;
  excluded.clear();
  turns = [];
  if (i >= 0) turns.push({ message: scn().message[lang] });
  return draw();
}
function head() {
  document.documentElement.lang = lang;
  $('nav').innerHTML = Object.entries(pages())
    .map(([k, v]) => `<a href="#${k}" class="${k === page() ? 'on' : ''}">${icon(k)}${v}</a>`)
    .join('');
  $('#actions').innerHTML =
    `<button data-act="lang">${icon('globe')}${t('中文', 'English')}</button><a class="btn" href="${repo}" target="_blank" rel="noopener">${icon('github')}GitHub ${icon('external', 14)}</a>`;
  $('footer').innerHTML =
    `<span>${t('Fictional policies & orders · Runs in this browser', '虚构政策及订单 · 浏览器本地运行')}</span><a href="${repo}/blob/main/${t('README.md', 'README.zh-CN.md')}">${t('Developer guide', '开发指南')} ${icon('external', 14)}</a>`;
}
function intro(title, subtitle, action = '') {
  return `<section class="intro"><div><h1>${title}</h1><p>${subtitle}</p></div>${action}</section>`;
}
function sidebar() {
  return `<aside><h3>${t('Sample tickets', '示例工单')}</h3><div class="tickets">${scenarios.map((s, i) => `<button class="ticket ${selected === i ? 'active' : ''}" data-act="ticket" data-i="${i}">${icon(s.icon, 19)}${s.title[lang]}</button>`).join('')}</div>
  <button class="new" data-act="new">${icon('plus')}${t('New conversation', '新建对话')}</button>
  <div class="hint"><svg width="122" height="48" viewBox="0 0 122 48" fill="none" aria-hidden="true"><path d="M1 40C49 44 61 9 39 12S30 58 94 18" stroke="#439174" stroke-width="1.6" stroke-dasharray="4 4"/><path d="m78 13 35-10-17 33-3-16z" fill="#136858"/><path d="m93 20 20-17-17 33z" fill="#82c9a1"/></svg>
  <strong>${t('Try a policy outage', '试试撤下政策')}</strong><p>${t('Switch off a source to replay this ticket with less evidence.', '关闭一条知识来源，观察回答和转人工决策如何变化。')}</p></div></aside>`;
}
function reply(r) {
  const ids = r.sources.map((s) => s.id);
  return `<div class="author"><img src="./web/mark.svg" alt="">ServicePilot <span class="status ${r.status}">${icon(r.status === 'answer' ? 'check' : 'warn', 13)}${label(r.status)}</span></div><div class="reply">${r.parts.map((p) => `<div class="part ${p.source ? '' : 'note'}">${p.source ? `<button class="cite" data-act="source" data-id="${esc(p.source)}">${ids.indexOf(p.source) + 1}</button>` : ''}<div>${esc(p.text)}</div></div>`).join('')}</div>`;
}
function conversation() {
  return `<section class="panel conversation"><div class="paneltop"><strong>${icon('play', 18)}${t('Conversation', '对话')}</strong><button data-act="reset" aria-label="Reset">${icon('replay', 15)}${t('Reset', '重置')}</button></div><div class="messages" role="log">${turns.map((o) => `<div class="question">${esc(o.message)}</div>${reply(o.result)}`).join('') || `<div class="empty">${icon('play', 32)}${t('Write a customer message below.', '在下方输入客户问题。')}</div>`}</div>
  <form id="composer"><textarea rows="1" required maxlength="1500" aria-label="Message" placeholder="${t('Ask a follow-up or try your own ticket…', '继续追问或输入你自己的工单…')}"></textarea><button class="primary" aria-label="${t('Send', '发送')}">${icon('send', 20)}</button></form></section>`;
}
function evidence() {
  const trace = result?.trace || [];
  const items = trace
    .flatMap((e) => e.topics || [])
    .map((topic) => articles.find((a) => a.topic === topic))
    .filter(Boolean);
  return `<section class="panel evidence"><div class="paneltop"><strong>${icon('layers', 18)}${t('Evidence', '引用依据')}<span class="count">${result?.sources.length || 0}</span></strong>${excluded.size ? `<button data-act="restore">${t('Restore', '全部恢复')}</button>` : ''}</div>
  <div class="sources">${items.map((a) => `<div class="src ${excluded.has(a.id) ? 'muted' : ''}"><button data-id="${esc(a.id)}" data-act="source"><span class="cite">${excluded.has(a.id) ? '–' : result.sources.findIndex((s) => s.id === a.id) + 1}</span><span>${esc(a.title[lang])}<small>${esc(a.id)} · v${a.version}</small></span></button><button role="switch" aria-checked="${!excluded.has(a.id)}" aria-label="${esc(a.title[lang])}" class="switch" data-act="toggle" data-id="${esc(a.id)}"></button></div>`).join('') || `<p>${t('No active sources matched.', '暂无匹配的有效知识。')}</p>`}</div>
  ${result?.gaps.length ? `<p class="gap">${icon('warn', 15)}${t('Review required', '需审核')} · ${esc(result.gaps.map((g) => articles.find((a) => a.topic === g.topic)?.title[lang] || g.topic).join(', '))}</p>` : ''}
  ${result ? `<div class="trace"><h3>${icon('trace', 17)}${t('Run trace', '执行记录')}</h3>${trace.map((e) => `<div><i></i>${eventName(e)}<span>${e.status ? label(e.status) : e.topics ? `${e.topics.length} ${t('topics', '个主题')}` : e.verified === false ? '—' : 'OK'}</span></div>`).join('')}</div><button class="export" data-act="export">${icon('download', 16)}${t('Export run', '导出记录')}</button>` : ''}</section>`;
}
function library() {
  return (
    intro(
      t('Knowledge base', '知识库'),
      t('Inspect the policies that back each reply.', '查看回答所依据的政策原文与版本。'),
      `<a class="btn" href="${repo}/blob/main/docs/import.md">${t('Import guide', '导入指南')}${icon('external')}</a>`,
    ) +
    `<div class="cards">${articles.map((a) => `<button class="panel article" data-act="source" data-id="${esc(a.id)}"><small>${icon('file')} ${esc(a.id)} · v${a.version}</small><strong>${esc(a.title[lang])}</strong><p>${esc(a.body[lang])}</p></button>`).join('')}</div>`
  );
}
function tests() {
  const passed = suite.filter((c) => c.pass).length;
  return (
    intro(
      t('Evaluations', '回归评测'),
      t(
        'Synthetic tickets · checks routing and exact citation sets.',
        '合成工单 · 检查决策和引用集合是否完全匹配。',
      ),
      `<button class="btn primary" data-act="suite">${icon('replay')}${t('Run again', '重新运行')}</button>`,
    ) +
    `<section class="panel tests"><div class="paneltop"><strong>${passed} / ${suite.length} ${t('passed', '通过')}</strong><span>${t('Local engine', '本地引擎')}</span></div>${suite.map((c) => `<details><summary><span class="status ${c.pass ? 'answer' : 'handoff'}">${c.pass ? 'PASS' : 'FAIL'}</span><b>${esc(c.message)}</b><span>${label(c.actual.status)}</span></summary><p>${t('Expected', '预期')} · ${esc(c.status)} [${esc(c.topics.join(', '))}]</p><p>${esc(c.actual.answer)}</p></details>`).join('')}</section>`
  );
}
async function draw() {
  const rev = ++revision;
  head();
  if (page() === 'book') return ($('main').innerHTML = library());
  if (page() === 'tests') {
    suite = await evaluate(demo);
    if (rev === revision) $('main').innerHTML = tests();
    return;
  }
  result = undefined;
  if (current()) {
    const turn = current();
    const answer = await demo.run({
      message: turn.message,
      previous: turns.at(-2)?.message,
      lang,
      disabled: [...excluded],
    });
    if (rev !== revision) return;
    turn.result = result = answer;
  }
  $('main').innerHTML =
    intro(
      t('Support playground', '客服演练场'),
      t(
        'Replay a ticket. Remove a source. See what changes.',
        '重放一张工单，撤下一条知识，看看回答如何变化。',
      ),
      `<span class="local"><i></i>${t('Local engine', '本地引擎')}</span>`,
    ) + `<div class="grid">${sidebar()}${conversation()}${evidence()}</div>`;
  const log = $('.messages');
  if (turns.length > 1) log.scrollTop = log.scrollHeight;
  const area = $('textarea');
  area.onkeydown = (e) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      $('#composer').requestSubmit();
    }
  };
  $('#composer').onsubmit = async (e) => {
    e.preventDefault();
    if (!area.value.trim()) return;
    turns.push({ message: area.value.trim() });
    turns = turns.slice(-12);
    excluded.clear();
    await draw();
    $('textarea')?.focus();
  };
}
document.addEventListener('click', async (e) => {
  const button = e.target.closest('[data-act]');
  if (!button) return;
  const { act, id, i } = button.dataset;
  if (act === 'ticket') return start(Number(i));
  if (act === 'reset') return start(selected);
  if (act === 'new') {
    await start(-1);
    $('textarea').focus();
    return;
  }
  if (act === 'lang') {
    lang = t('zh', 'en');
    if (location.protocol !== 'file:') history.replaceState({}, '', `?lang=${lang}${location.hash}`);
    if (turns.length === 1 && scn()) current().message = scn().message[lang];
  }
  if (act === 'toggle') excluded.has(id) ? excluded.delete(id) : excluded.add(id);
  if (act === 'restore') excluded.clear();
  if (act === 'source') {
    const a = byId(id);
    $('dialog>div').innerHTML =
      `<small>${esc(a.id)} · v${a.version}</small><h2>${esc(a.title[lang])}</h2><p>${esc(a.body[lang])}</p><p>${t('Effective', '生效日期')} · ${a.effective}</p>`;
    $('dialog').showModal();
    return;
  }
  if (act === 'export') {
    const data = {
      message: current().message,
      previous: turns.at(-2)?.message,
      lang,
      disabled: [...excluded],
      result,
    };
    const a = document.createElement('a');
    a.href = URL.createObjectURL(
      new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }),
    );
    a.download = 'servicepilot-run.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    return;
  }
  await draw();
  if (act === 'toggle')
    document
      .querySelector(`[data-act="toggle"][data-id="${CSS.escape(id)}"]`)
      ?.focus({ preventScroll: true });
});
window.onhashchange = draw;
start(0);
