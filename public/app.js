// Singularity front end: six seat windows (browser, working, words), live transcript, wavefront drawing.

const $ = (s, el = document) => el.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
const host = (u) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return u; } };
const fmtTime = (iso) => (iso ? new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '');
const FIELD = { quantum: 'Quantum', ai: 'AI', infra: 'Infrastructure' };
const RULING = { resolved: 'Fix available', open: 'Fix in design', escalate: 'Escalated' };

const S = {
  seats: [],
  seatById: {},
  routes: new Map(),
  routeId: null,
  phase: 'starting',
  speaking: null,
  following: true,
  viewing: null,
  lastRouteInFeed: null,
  live: {}, // msgId -> { agent, text, reasoning }
};

// Judge's machine-readable verdict block is hidden while it streams.
const visible = (agent, t) => (agent === 'CLAUDE' ? t.split('```')[0] : t);

// ---------------- seats ----------------

function buildSeats(seats) {
  S.seats = seats;
  S.seatById = Object.fromEntries(seats.map((s) => [s.id, s]));
  const box = $('#seats');
  for (const s of seats) {
    let el = document.getElementById(`seat-${s.id}`);
    if (!el) {
      el = document.createElement('article');
      el.className = 'seat';
      el.id = `seat-${s.id}`;
      el.innerHTML = `
        <div class="seat-head">
          <span class="seat-name"><i style="background:${s.color}"></i>${esc(s.name)}</span>
          <span class="seat-model"></span>
          <span class="seat-role">${esc(s.role)}</span>
        </div>
        <div class="seat-state">Waiting for the floor</div>
        <div class="browser">
          <div class="b-bar"><span class="b-dots"><span></span><span></span><span></span></span><span class="b-url">about:blank</span></div>
          <div class="b-view"><span class="b-idle">${s.browses ? 'No pages open yet' : 'This seat argues from the transcript, without browsing'}</span></div>
          <div class="b-tabs"></div>
        </div>
        <div class="work"><h4>Working</h4><div class="work-text"><span></span></div></div>
        <div class="said"><h4>Said</h4><div class="said-text"></div></div>`;
      el.querySelector('.b-tabs').addEventListener('click', (e) => {
        const b = e.target.closest('button[data-i]');
        if (b) showPage(s.id, Number(b.dataset.i));
      });
      el._pages = [];
      box.appendChild(el);
    }
    $('.seat-model', el).textContent = s.model;
    $('.seat-model', el).title = s.model;
  }
  $('#footModels').textContent = seats.map((s) => s.name).join(', ');
  waves.build(seats);
}

const seatEl = (id) => document.getElementById(`seat-${id}`);

function setSeatState(id, txt) {
  const el = seatEl(id);
  if (el) $('.seat-state', el).textContent = txt;
}

function resetSeatTurn(id) {
  const el = seatEl(id);
  if (!el) return;
  el._pages = [];
  $('.b-tabs', el).innerHTML = '';
  $('.work-text span', el).textContent = '';
  $('.said-text', el).textContent = '';
}

function addPage(id, p) {
  const el = seatEl(id);
  if (!el || el._pages.some((x) => x.url === p.url)) return;
  el._pages.push({ ...p });
  const i = el._pages.length - 1;
  $('.b-tabs', el).insertAdjacentHTML('beforeend', `<button type="button" data-i="${i}" title="${esc(p.url)}">${esc(host(p.url))}</button>`);
  showPage(id, i);
  fetch(`/api/preview?url=${encodeURIComponent(p.url)}`)
    .then((r) => (r.ok ? r.json() : null))
    .then((d) => {
      if (!d) return;
      const pg = el._pages[i];
      if (!pg) return;
      pg.image = d.image;
      if (!pg.title || pg.title === pg.url) pg.title = d.title || pg.title;
      if (!pg.snippet) pg.snippet = d.description;
      if (el._cur === i) showPage(id, i);
    })
    .catch(() => {});
}

function showPage(id, i) {
  const el = seatEl(id);
  const p = el?._pages[i];
  if (!p) return;
  el._cur = i;
  $('.b-url', el).innerHTML = `<a href="${esc(p.url)}" target="_blank" rel="noopener nofollow">${esc(p.url.replace(/^https?:\/\//, ''))}</a>`;
  const shot = p.image
    ? `<div class="b-shot img" style="background-image:url('${esc(p.image).replace(/'/g, '%27')}')">${esc(host(p.url))}</div>`
    : `<div class="b-shot">${esc(host(p.url))}</div>`;
  $('.b-view', el).innerHTML = `${shot}<div><div class="b-title">${esc(p.title || host(p.url))}</div><div class="b-snip">${esc(p.snippet || '')}</div></div>`;
  el.querySelectorAll('.b-tabs button').forEach((b) => b.classList.toggle('cur', Number(b.dataset.i) === i));
}

function fillSeatFromMessage(m) {
  const el = seatEl(m.agent);
  if (!el) return;
  resetSeatTurn(m.agent);
  for (const p of m.pages || []) addPage(m.agent, p);
  $('.work-text span', el).textContent = m.reasoning || (m.text ? 'This model did not share its working.' : '');
  $('.said-text', el).textContent = visible(m.agent, m.text || '');
  setSeatState(m.agent, `Last spoke ${fmtTime(m.ts)}`);
}

function setSpeaking(id, mode) {
  S.speaking = id;
  document.querySelectorAll('.seat').forEach((el) => el.classList.remove('on', 'speaking'));
  if (id) {
    const el = seatEl(id);
    el?.classList.add('on');
    if (mode === 'speaking') el?.classList.add('speaking');
  }
  waves.focus(id);
  const s = S.seatById[id];
  $('#specSpeaker').textContent = s ? `${s.name}, ${s.role.toLowerCase()}` : '–';
}

// ---------------- transcript ----------------

function msgEl(m) {
  const s = S.seatById[m.agent] || { name: m.agent, role: '', color: '#fff' };
  const li = document.createElement('li');
  li.className = `msg ${m.agent}`;
  li.id = `m-${m.id}`;
  const v = m.verdict;
  li.innerHTML = `<div class="who"><b><i style="background:${s.color}"></i>${esc(s.name)}</b><span>${esc(s.role)}</span><time>${fmtTime(m.ts)}</time></div>
    <div class="say">${esc(visible(m.agent, m.text || ''))}</div>
    ${m.pages?.length ? `<div class="read">${m.pages.map((p) => `<a href="${esc(p.url)}" target="_blank" rel="noopener nofollow" title="${esc(p.title)}">${esc(host(p.url))}</a>`).join('')}</div>` : ''}
    ${m.reasoning ? `<details class="working"><summary>Show working</summary><pre>${esc(m.reasoning)}</pre></details>` : ''}
    ${v ? `<div class="ruling"><div class="r-head">${esc(v.headline)}</div>
      <dl><div><dt>Severity</dt><dd>${sev(v.severity)} ${v.severity} of 5</dd></div><div><dt>Timeline</dt><dd>${esc(v.timeline)}</dd></div><div><dt>Ruling</dt><dd>${RULING[v.status] || esc(v.status)}</dd></div></dl>
      ${v.directives?.length ? `<ol>${v.directives.map((d) => `<li>${esc(d)}</li>`).join('')}</ol>` : ''}</div>` : ''}`;
  return li;
}
const sev = (n) => `<span class="sev">${[1, 2, 3, 4, 5].map((i) => `<i class="${i <= n ? 'on' : ''}"></i>`).join('')}</span>`;

function append(el, routeId) {
  const feed = $('#feed');
  if (routeId && routeId !== S.lastRouteInFeed) {
    const d = document.createElement('li');
    d.className = 'divider';
    d.textContent = S.routes.get(routeId)?.title || 'New route';
    feed.appendChild(d);
    S.lastRouteInFeed = routeId;
  }
  feed.appendChild(el);
  while (feed.children.length > 240) feed.firstElementChild.remove();
  if (S.following) feed.scrollTop = feed.scrollHeight;
}

// ---------------- routes table, spec, stats ----------------

function renderRoutes() {
  const rows = [...S.routes.values()].sort((a, b) => a.order - b.order);
  $('#routeRows').innerHTML = rows
    .map((r) => {
      const v = r.verdict;
      const cls = [r.status === 'live' ? 'live' : '', S.viewing === r.id ? 'sel' : ''].join(' ');
      return `<tr class="${cls}" data-route="${r.id}" tabindex="0">
        <td><span class="r-title">${esc(r.title)}</span>${r.discoveredBy ? '<span class="found">added by the council</span>' : ''}${v ? `<div class="r-head">${esc(v.headline)}</div>` : ''}</td>
        <td class="mono">${FIELD[r.family] || r.family}</td>
        <td class="mono">${v ? sev(v.severity) : r.status === 'live' ? 'In debate' : 'Queued'}</td>
        <td class="mono">${v ? RULING[v.status] || v.status : '–'}</td>
        <td class="mono">${v ? esc(v.timeline) : '–'}</td></tr>`;
    })
    .join('');
}

function renderSpec() {
  const r = S.routes.get(S.routeId);
  $('#specRoute').textContent = r ? r.title : 'Between routes';
  const phases = { starting: 'Convening', live: 'In session', interlude: 'Recess', resting: 'Resting until 00:00 UTC', error: 'Signal lost, retrying' };
  $('#specPhase').textContent = phases[S.phase] || S.phase;
}

function renderStats(s) {
  if (!s) return;
  const n = (x) => Number(x || 0).toLocaleString();
  $('#mTurns').textContent = n(s.turns);
  $('#mSearches').textContent = n(s.searches);
  $('#mJudged').textContent = `${n(s.routesJudged)}/${n(s.routesTotal)}`;
  $('#mCost').textContent = `$${Number(s.computeUsd || 0).toFixed(2)}`;
  $('#specCycle').textContent = s.cycle;
}

function renderConfig(c) {
  const mode = $('#mode');
  mode.hidden = false;
  mode.className = `mode ${c.mode}`;
  mode.textContent = c.mode === 'live' ? 'Live' : 'Demo feed';
  if (c.token?.ca) {
    const b = $('#ca');
    b.hidden = false;
    b.textContent = `${c.token.symbol ? '$' + c.token.symbol + ' ' : ''}${c.token.ca.slice(0, 4)}…${c.token.ca.slice(-4)}`;
    b.onclick = () => navigator.clipboard.writeText(c.token.ca).then(() => toast('Contract address copied'), () => toast(c.token.ca));
  }
  if (c.token?.buyUrl) Object.assign($('#buy'), { hidden: false, href: c.token.buyUrl });
  if (c.links?.x) Object.assign($('#x'), { hidden: false, href: c.links.x });
  if (c.links?.github) Object.assign($('#gh'), { hidden: false, href: c.links.github });
  if (c.mode !== 'live') {
    const n = document.createElement('li');
    n.className = 'notice';
    n.textContent = 'Demo feed: these turns are scripted. When the council is connected, every line, page and piece of working here comes live from the models.';
    $('#feed').prepend(n);
  }
}

function toast(t) {
  const el = document.createElement('div');
  el.className = 'toast';
  el.textContent = t;
  document.body.appendChild(el);
  setTimeout(() => el.remove(), 1800);
}

// ---------------- wavefront drawing ----------------
// Six circles share one tangent point: the singularity. Each circle is a seat.

const waves = (() => {
  const svg = $('#waves');
  const NS = 'http://www.w3.org/2000/svg';
  const P = { x: 1, y: 320 };
  const radii = [62, 118, 182, 256, 340, 436];
  const extra = [540, 660];
  let rings = {};
  let labels = {};
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const mk = (tag, attrs, parent = svg) => {
    const e = document.createElementNS(NS, tag);
    for (const k in attrs) e.setAttribute(k, attrs[k]);
    parent.appendChild(e);
    return e;
  };
  const cross = (x, y) => {
    mk('line', { x1: x - 7, y1: y, x2: x + 7, y2: y, class: 'cross' });
    mk('line', { x1: x, y1: y - 7, x2: x, y2: y + 7, class: 'cross' });
  };

  function build(seats) {
    svg.innerHTML = '';
    mk('line', { x1: 0, y1: P.y, x2: 900, y2: P.y, class: 'axis' });
    mk('line', { x1: P.x, y1: 0, x2: P.x, y2: 640, class: 'axis' });
    for (const r of extra) mk('circle', { cx: P.x + r, cy: P.y, r, class: 'ring', style: 'stroke:rgba(233,233,240,.14)' });
    rings = {};
    labels = {};
    seats.forEach((s, i) => {
      const r = radii[i] || 60 + i * 80;
      rings[s.id] = mk('circle', { cx: P.x + r, cy: P.y, r, class: 'ring' });
      cross(P.x + r, P.y);
      const a = -Math.PI / 2 + 0.55 - i * 0.05;
      const lx = P.x + r + Math.cos(a) * r;
      const ly = P.y + Math.sin(a) * r;
      labels[s.id] = mk('text', { x: lx + 8, y: ly - 6 });
      labels[s.id].textContent = s.name;
    });
    const big = radii[5];
    const a = -0.42;
    mk('line', { x1: P.x + big, y1: P.y, x2: P.x + big + Math.cos(a) * (big + 40), y2: P.y + Math.sin(a) * (big + 40), class: 'axis' });
    const tl = mk('text', { x: P.x + big + Math.cos(a) * 250, y: P.y + Math.sin(a) * 250 - 10 });
    tl.textContent = 'n qubits';
    mk('circle', { cx: P.x, cy: P.y, r: 3.5, style: 'fill:#ecebf2;stroke:none' });
    const t0 = mk('text', { x: P.x + 12, y: P.y - 14 });
    t0.textContent = 'Q-day';
    const t1 = mk('text', { x: P.x + 140, y: P.y - 8 });
    t1.textContent = 'vt';
    pulses = mk('g', {});
  }
  let pulses;

  function focus(id) {
    for (const k in rings) {
      rings[k].classList.toggle('on', k === id);
      labels[k].classList.toggle('on', k === id);
    }
    if (id) pulse(id);
  }

  function pulse(id) {
    if (reduce || !pulses) return;
    const color = S.seatById[id]?.color || '#ecebf2';
    const c = mk('circle', { cx: P.x, cy: P.y, r: 1, class: 'pulse', stroke: color }, pulses);
    const t0 = performance.now();
    const dur = 2600;
    (function step(t) {
      const k = Math.min(1, (t - t0) / dur);
      const r = 4 + k * 520;
      c.setAttribute('r', r);
      c.setAttribute('cx', P.x + r);
      c.setAttribute('stroke-opacity', (1 - k) * 0.9);
      if (k < 1) requestAnimationFrame(step);
      else c.remove();
    })(t0);
  }

  return { build, focus, pulse };
})();

// Pulse the active ring while a model is streaming.
let lastPulse = 0;
function tick() {
  if (S.speaking && performance.now() - lastPulse > 1400) {
    lastPulse = performance.now();
    waves.pulse(S.speaking);
  }
}

// ---------------- live wiring ----------------

async function loadLive() {
  const st = await fetch('/api/state').then((r) => r.json());
  return st;
}

async function boot() {
  const st = await loadLive();
  for (const r of st.routes) S.routes.set(r.id, r);
  S.routeId = st.routeId;
  S.phase = st.phase;
  buildSeats(st.seats);
  renderConfig(st.config);
  const lastBy = {};
  for (const m of st.messages) {
    append(msgEl(m), m.routeId);
    lastBy[m.agent] = m;
  }
  for (const m of Object.values(lastBy)) fillSeatFromMessage(m);
  if (st.live) startLive(st.live, true);
  renderRoutes();
  renderSpec();
  renderStats(st.stats);
  connect();
  setInterval(tick, 300);
}

function startLive(l, restoring) {
  S.live[l.id] = { agent: l.agent, text: l.text || '', reasoning: l.reasoning || '' };
  resetSeatTurn(l.agent);
  const el = seatEl(l.agent);
  if (el) {
    for (const p of l.pages || []) addPage(l.agent, p);
    $('.work-text span', el).textContent = l.reasoning || '';
    $('.said-text', el).textContent = visible(l.agent, l.text || '');
  }
  setSeatState(l.agent, l.text ? 'Speaking' : l.browsing || l.pages?.length ? 'Reading and thinking' : 'Thinking');
  setSpeaking(l.agent, l.text ? 'speaking' : 'thinking');
  if (!S.viewing) {
    const m = msgEl({ id: l.id, agent: l.agent, text: l.text || '', ts: new Date().toISOString() });
    m.classList.add('streaming');
    append(m, l.routeId);
  }
}

function connect() {
  const es = new EventSource('/api/stream');
  const on = (t, fn) => es.addEventListener(t, (e) => fn(JSON.parse(e.data)));

  on('seats', (seats) => buildSeats(seats));
  on('phase', (d) => {
    S.phase = d.phase;
    if (d.routeId) S.routeId = d.routeId;
    if (d.phase !== 'live') setSpeaking(null);
    renderSpec();
  });
  on('route', (r) => {
    S.routes.set(r.id, r);
    if (r.status === 'live') S.routeId = r.id;
    renderRoutes();
    renderSpec();
  });
  on('msg_start', (d) => startLive({ ...d, text: '', reasoning: '' }));
  on('reasoning', (d) => {
    const b = S.live[d.id];
    if (!b) return;
    b.reasoning += d.text;
    const el = seatEl(b.agent);
    if (el) $('.work-text span', el).textContent = b.reasoning.slice(-1200);
  });
  on('page', (d) => {
    const b = S.live[d.id];
    if (!b) return;
    addPage(b.agent, d);
    setSeatState(b.agent, `Reading ${host(d.url)}`);
  });
  on('delta', (d) => {
    const b = S.live[d.id];
    if (!b) return;
    if (!b.text) {
      setSeatState(b.agent, 'Speaking');
      setSpeaking(b.agent, 'speaking');
    }
    b.text += d.text;
    const v = visible(b.agent, b.text);
    const el = seatEl(b.agent);
    if (el) $('.said-text', el).textContent = v;
    const t = document.querySelector(`#m-${CSS.escape(d.id)} .say`);
    if (t) {
      t.textContent = v;
      if (S.following) $('#feed').scrollTop = $('#feed').scrollHeight;
    }
  });
  on('msg_end', (m) => {
    delete S.live[m.id];
    setSpeaking(null);
    fillSeatFromMessage(m);
    const old = document.getElementById(`m-${m.id}`);
    if (old) old.replaceWith(msgEl(m));
    else if (!S.viewing) append(msgEl(m), m.routeId);
  });
  on('stats', renderStats);
  on('cycle', (d) => toast(`Cycle ${d.cycle}: every route is re-examined`));
  es.onerror = () => {
    S.phase = 'error';
    renderSpec();
  };
}

// Archive: select a route row to read its debate; back to live from the button.
async function openRoute(id) {
  if (id === S.routeId && S.phase === 'live') return backToLive();
  const data = await fetch(`/api/route/${id}`).then((r) => r.json());
  S.viewing = id;
  S.following = false;
  const feed = $('#feed');
  feed.innerHTML = '';
  S.lastRouteInFeed = null;
  if (!data.messages.length) feed.innerHTML = `<li class="notice">The council has not reached ${esc(data.route.title)} yet.</li>`;
  else data.messages.forEach((m) => append(msgEl(m), m.routeId));
  feed.scrollTop = 0;
  $('#follow').setAttribute('aria-pressed', 'false');
  $('#follow').textContent = 'Back to live';
  renderRoutes();
  $('.transcript').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

async function backToLive() {
  S.viewing = null;
  S.following = true;
  $('#follow').setAttribute('aria-pressed', 'true');
  $('#follow').textContent = 'Following live';
  $('#feed').innerHTML = '';
  S.lastRouteInFeed = null;
  const st = await loadLive();
  for (const m of st.messages) append(msgEl(m), m.routeId);
  if (st.live) {
    const m = msgEl({ ...st.live, text: st.live.text, ts: new Date().toISOString() });
    m.classList.add('streaming');
    append(m, st.live.routeId);
  }
  renderRoutes();
}

$('#routeRows').addEventListener('click', (e) => {
  const tr = e.target.closest('tr[data-route]');
  if (tr) openRoute(tr.dataset.route);
});
$('#routeRows').addEventListener('keydown', (e) => {
  const tr = e.target.closest('tr[data-route]');
  if (tr && (e.key === 'Enter' || e.key === ' ')) {
    e.preventDefault();
    openRoute(tr.dataset.route);
  }
});
$('#follow').addEventListener('click', () => {
  if (S.viewing) return backToLive();
  S.following = !S.following;
  $('#follow').setAttribute('aria-pressed', String(S.following));
  $('#follow').textContent = S.following ? 'Following live' : 'Paused';
});
$('#feed').addEventListener('wheel', (e) => {
  if (e.deltaY < 0 && S.following && !S.viewing) {
    S.following = false;
    $('#follow').setAttribute('aria-pressed', 'false');
    $('#follow').textContent = 'Paused';
  }
});

boot().catch((e) => {
  console.error(e);
  $('#specPhase').textContent = 'Could not reach the council';
});
