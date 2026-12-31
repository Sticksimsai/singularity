import { drawChart } from './chart.js';
import { drawTitle } from './title.js?v=7';
import { wakeDog } from './dog.js?v=7';

const $ = (s) => document.querySelector(s);
const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };
const S = { mode: 'live', mood: 'waking', now: null, thoughts: [], stats: null, only: null, shown: 40, ticks: [], span: 5, symbol: 'SINU' };
const short = (n) => (n >= 1e6 ? `$${(n / 1e6).toFixed(2)}M` : n >= 1e3 ? `$${(n / 1e3).toFixed(1)}K` : `$${Math.round(n)}`);
const clock = (ts) => new Date(ts).toLocaleTimeString('en-GB');
const nameOf = (id) => S.stats?.minds.find((m) => m.id === id)?.name || String(id).toLowerCase();

drawTitle($('#title'));
wakeDog($('#dog'), () => ({ talking: S.mood === 'talking', thinking: S.mood === 'thinking', asleep: S.mood === 'asleep' }));

function face() {
  const by = S.now ? nameOf(S.now.mind) : '';
  const about = S.now ? S.now.theme : '';
  const line = {
    waking: ['waking up'],
    thinking: ['thinking', ` about ${about}, with ${by}`],
    talking: ['talking', ` about ${about}, with ${by}`],
    awake: ['awake', ', letting that one settle'],
    asleep: ['asleep', '. it will wake by itself'],
    lost: ['lost', ' its train of thought. trying again in a minute'],
    away: ['connection lost', '. trying again'],
  }[S.mood] || ['awake'];
  $('#state').replaceChildren(el('i', { textContent: `\u25cf ${line[0]}` }), line[1] || '', S.mode === 'demo' ? ' (scripted tape, the models are not connected)' : '');
  const speaking = S.now?.text;
  const last = S.thoughts.at(-1);
  $('#words').textContent = speaking || last?.text || '';
  $('#words').classList.toggle('on', S.mood === 'talking');
  const prev = speaking ? last : S.thoughts.at(-2);
  $('#before').textContent = prev ? `before that: ${prev.text}` : '';
}

function numbers() {
  const s = S.stats;
  $('#count').textContent = s.thoughts.toLocaleString('en-GB');
  const tab = (id, label, n) => {
    const b = el('button', { type: 'button', onclick: () => { S.only = id; S.shown = 40; numbers(); log(); } }, `${label} `, el('span', { textContent: n.toLocaleString('en-GB') }));
    b.setAttribute('aria-pressed', S.only === id);
    return b;
  };
  $('#minds').replaceChildren(tab(null, 'all', s.thoughts), ...s.minds.map((m) => tab(m.id, m.name, m.thoughts)));
}

function row(t, fresh) {
  const say = el('td', {}, t.text);
  const page = t.pages?.[0];
  if (page && /^https?:/.test(page.url)) say.append(el('small', {}, 'read ', el('a', { href: page.url, target: '_blank', rel: 'noopener nofollow', textContent: new URL(page.url).hostname.replace(/^www\./, '') })));
  return el('tr', { className: fresh ? 'new' : '' }, el('td', { textContent: clock(t.ts) }), el('td', { textContent: nameOf(t.mind) }), say, el('td', { className: 'num', textContent: t.theme }));
}

function log(fresh) {
  const all = S.thoughts.filter((t) => !S.only || t.mind === S.only).reverse();
  $('#log').replaceChildren(...all.slice(0, S.shown).map((t, i) => row(t, fresh && !i)));
  $('#more').hidden = all.length <= S.shown;
}
$('#more').onclick = () => { S.shown += 60; log(); };

const SPANS = [[1, '1s'], [5, '5s'], [15, '15s'], [60, '1m']];
function chart() {
  const live = S.ticks.length > 0;
  $('#market').classList.toggle('quiet', !live);
  $('#sym').textContent = S.symbol;
  $('#cap').textContent = live ? short(S.ticks.at(-1).m) : 'not live yet';
  $('#spans').hidden = !live;
  $('#spans').replaceChildren(...SPANS.map(([n, label]) => {
    const b = el('button', { type: 'button', textContent: label, onclick: () => { S.span = n; chart(); } });
    b.setAttribute('aria-pressed', S.span === n);
    return b;
  }));
  drawChart($('#chart'), { ticks: S.ticks, span: S.span, thoughts: S.thoughts, short });
}
addEventListener('resize', chart);

let sixLoaded = false;
async function six() {
  if (sixLoaded) return;
  sixLoaded = true;
  const box = $('#record');
  try {
    const d = await (await fetch('/api/six')).json();
    const out = [];
    for (const p of d.points) out.push(el('h2', { textContent: `what they said as one, ${new Date(p.at).toLocaleString('en-GB', { dateStyle: 'long', timeStyle: 'short' })}` }), el('p', { className: 'one', textContent: p.lines.map((l) => l.text).join(' ') }));
    if (d.rulings.length) out.push(el('h2', { textContent: 'what they argued about. open one to read it' }));
    for (const r of d.rulings) out.push(el('details', {}, el('summary', {}, r.headline, el('span', { textContent: `${r.title.toLowerCase()}, severity ${r.severity} of 5` })),
      ...r.said.map((m) => el('p', { className: 'line' }, el('b', { textContent: `${nameOf(m.mind)}${m.move ? ` ${m.move}` : ''}${m.to ? ` ${nameOf(m.to)}` : ''}` }), m.text))));
    box.replaceChildren(...(out.length ? out : [el('p', { className: 'lead', textContent: 'no record on this machine.' })]));
  } catch {
    sixLoaded = false;
    box.textContent = 'the record did not load. open this tab again to retry.';
  }
}

function route() {
  const tab = { '#/six': 'six', '#/how': 'how' }[location.hash] || 'inu';
  for (const v of document.querySelectorAll('.view')) v.hidden = v.id !== tab;
  for (const a of document.querySelectorAll('[data-tab]')) a.dataset.tab === tab ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current');
  if (tab === 'six') six();
  if (tab === 'inu') chart();
}
addEventListener('hashchange', () => { route(); scrollTo(0, 0); });

let toastTimer;
function toast(t) {
  $('#toast').textContent = t;
  $('#toast').classList.add('on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $('#toast').classList.remove('on'), 2200);
}

function coin(c) {
  if (c?.symbol) S.symbol = c.symbol.replace(/^\$/, '');
  if (!c?.ca) Object.assign($('#ca'), { hidden: false, disabled: true, textContent: 'CA: not launched yet' });
  if (c?.ca) {
    const b = $('#ca');
    b.hidden = false;
    b.disabled = false;
    b.textContent = `${c.symbol ? `$${c.symbol.replace(/^\$/, '')} ` : ''}CA: ${c.ca.slice(0, 4)}\u2026${c.ca.slice(-4)} copy`;
    b.onclick = () => navigator.clipboard.writeText(c.ca).then(() => toast('contract address copied'), () => toast(c.ca));
  }
  if (c?.buyUrl) Object.assign($('#buy'), { hidden: false, href: c.buyUrl });
}

async function sync() {
  const d = await (await fetch('/api/state')).json();
  Object.assign(S, { mode: d.mode, mood: d.mood, now: d.now, thoughts: d.thoughts, stats: d.stats, ticks: d.market.ticks });
  coin(d.config.token);
  numbers(); face(); log(); chart();
}

const es = new EventSource('/api/stream');
const on = (type, f) => es.addEventListener(type, (e) => { if (S.stats) f(JSON.parse(e.data)); });
es.onopen = () => sync().catch(() => { S.mood = 'away'; face(); });
es.onerror = () => { S.mood = 'away'; face(); };
on('mood', (d) => { S.mood = d.mood; face(); });
on('start', (d) => { S.now = d; face(); });
on('delta', (d) => { if (S.now?.id === d.id) { S.now.text += d.text; face(); } });
on('abort', () => { S.now = null; face(); });
on('end', (t) => { S.now = null; S.thoughts.push(t); face(); log(true); chart(); });
on('ticks', (d) => { S.ticks = [...S.ticks, ...d].sort((a, b) => a.t - b.t).slice(-3000); chart(); });
on('stats', (d) => { S.stats = d; numbers(); });
route();
