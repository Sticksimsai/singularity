// Singularity front end: live chamber over SSE, plus the event-horizon canvas.

const AG = {
  ECHO: { role: 'Scout', color: '#7fd1c7', blurb: 'Searches the live web and brings back what is true right now: numbers, dates, named proposals.' },
  VEX: { role: 'Breaker', color: '#ff5a4e', blurb: 'Thinks like the attacker. Who is exposed, what it would take, and how soon.' },
  FORGE: { role: 'Builder', color: '#e9c46a', blurb: 'Designs the fix: protocol changes, wallet changes, and what a holder can do today.' },
  DOUBT: { role: 'Skeptic', color: '#9b8cff', blurb: 'Attacks weak reasoning on both sides, the fear and the hand-waving alike.' },
  ARBITER: { role: 'Judge', color: '#f2f2f2', blurb: 'Closes each route with a verdict, a severity, and directives to build.' },
};
const ORDER = ['ECHO', 'VEX', 'FORGE', 'DOUBT', 'ARBITER'];
const FAMILIES = { quantum: 'Quantum', ai: 'Artificial intelligence', infra: 'Infrastructure' };

// Geometric sigils, one per agent.
function sigil(id) {
  const c = AG[id]?.color || '#fff';
  const shapes = {
    ECHO: `<circle cx="20" cy="20" r="3.2" fill="${c}"/><path d="M11 20a9 9 0 0 1 18 0M6 20a14 14 0 0 1 28 0" fill="none" stroke="${c}" stroke-width="1.8" stroke-linecap="round"/>`,
    VEX: `<path d="M20 6 L34 32 H6 Z" fill="none" stroke="${c}" stroke-width="1.8" stroke-linejoin="round"/><path d="M17 17 L23 22 L18 26" fill="none" stroke="${c}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>`,
    FORGE: `<rect x="7" y="7" width="26" height="26" rx="2" fill="none" stroke="${c}" stroke-width="1.8"/><rect x="14" y="14" width="12" height="12" fill="${c}"/>`,
    DOUBT: `<circle cx="20" cy="20" r="13" fill="none" stroke="${c}" stroke-width="1.8"/><path d="M11 29 L29 11" stroke="${c}" stroke-width="1.8" stroke-linecap="round"/>`,
    ARBITER: `<path d="M6 14 H34 M20 14 V33 M13 33 H27" stroke="${c}" stroke-width="1.8" stroke-linecap="round"/><circle cx="20" cy="8" r="2.6" fill="${c}"/>`,
  };
  return `<svg class="sigil" viewBox="0 0 40 40" aria-hidden="true">${shapes[id] || ''}</svg>`;
}

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
const fmtTime = (iso) => (iso ? new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '');
const host = (u) => {
  try {
    return new URL(u).hostname.replace(/^www\./, '');
  } catch {
    return u;
  }
};

const S = {
  routes: new Map(),
  routeId: null,
  phase: 'starting',
  speaking: null,
  following: true,
  viewing: null, // routeId when browsing an archived route
  lastRouteInFeed: null,
  mode: 'live',
};

// ---------------- rendering ----------------

function renderRoutes() {
  const groups = {};
  for (const r of [...S.routes.values()].sort((a, b) => a.order - b.order)) (groups[r.family] ||= []).push(r);
  $('#routeList').innerHTML = Object.keys(FAMILIES)
    .filter((f) => groups[f])
    .map(
      (f) => `<div class="family"><h3>${FAMILIES[f]}</h3>${groups[f]
        .map((r) => {
          const cls = ['route', r.status === 'live' ? 'live' : r.verdict ? 'judged' : '', r.verdict ? `sev-${r.verdict.severity}` : '', S.viewing === r.id ? 'selected' : ''].join(' ');
          return `<button class="${cls}" data-route="${r.id}" type="button"><span class="dot"></span><span>${esc(r.title)}${r.discoveredBy ? '<span class="found">Found by the council</span>' : ''}</span></button>`;
        })
        .join('')}</div>`
    )
    .join('');
}

function sevHtml(n) {
  return `<span class="sev ${n >= 4 ? 'hot' : ''}" aria-label="Severity ${n} of 5">${[1, 2, 3, 4, 5].map((i) => `<i class="${i <= n ? 'on' : ''}"></i>`).join('')}</span>`;
}
const statusWord = { resolved: 'Fix available', open: 'Fix in design', escalate: 'Escalated' };

function rulingHtml(v) {
  if (!v) return '';
  return `<div class="ruling"><h4>${esc(v.headline)}</h4>
    <div class="facts"><span>Severity ${sevHtml(v.severity)}</span><span>Timeline <b>${esc(v.timeline)}</b></span><span class="st-${v.status}">${statusWord[v.status] || v.status}</span></div>
    ${v.directives?.length ? `<ul>${v.directives.map((d) => `<li>${esc(d)}</li>`).join('')}</ul>` : ''}</div>`;
}

function renderVerdicts() {
  const list = [...S.routes.values()].filter((r) => r.verdict).sort((a, b) => (b.verdict.at || '').localeCompare(a.verdict.at || ''));
  if (!list.length) return;
  $('#verdictList').innerHTML = list
    .slice(0, 12)
    .map(
      (r) => `<article class="v-card"><span class="route-name">${esc(r.title)}</span><h3>${esc(r.verdict.headline)}</h3>
      <div class="facts">${sevHtml(r.verdict.severity)}<span class="st-${r.verdict.status}">${statusWord[r.verdict.status] || ''}</span><span>${esc(r.verdict.timeline)}</span></div>
      ${r.verdict.directives?.length ? `<ul>${r.verdict.directives.slice(0, 3).map((d) => `<li>${esc(d)}</li>`).join('')}</ul>` : ''}</article>`
    )
    .join('');
}

function dividerFor(routeId) {
  const r = S.routes.get(routeId);
  const li = document.createElement('li');
  li.className = 'divider';
  li.textContent = r ? r.title : 'New route';
  return li;
}

function msgEl(m) {
  const li = document.createElement('li');
  li.className = `msg ${m.agent}`;
  li.id = `m-${m.id}`;
  li.style.color = 'inherit';
  li.innerHTML = `${sigil(m.agent)}<div>
    <div class="who"><span style="color:${AG[m.agent]?.color}">${m.agent}</span><span class="role">${AG[m.agent]?.role || ''}</span><time>${fmtTime(m.ts)}</time></div>
    <ul class="searches">${(m.searches || []).map((q) => `<li>${esc(q)}</li>`).join('')}</ul>
    <div class="say">${esc(m.text || '')}</div>
    <div class="sources">${(m.sources || []).map(srcLink).join('')}</div>
    ${m.verdict ? rulingHtml(m.verdict) : ''}
  </div>`;
  return li;
}
const srcLink = (s) => `<a href="${esc(s.url)}" target="_blank" rel="noopener nofollow" title="${esc(s.title)}">${esc(host(s.url))}</a>`;

function appendToFeed(el, routeId) {
  const feed = $('#feed');
  if (routeId && routeId !== S.lastRouteInFeed) {
    feed.appendChild(dividerFor(routeId));
    S.lastRouteInFeed = routeId;
  }
  feed.appendChild(el);
  while (feed.children.length > 260) feed.firstElementChild.remove();
  if (S.following) feed.scrollTop = feed.scrollHeight;
}

function renderStatus() {
  const r = S.routes.get(S.routeId);
  const st = $('#status');
  const map = {
    starting: 'Connecting to the council',
    live: r ? `In session on <b>${esc(r.title)}</b>` : 'In session',
    interlude: 'Recess. The next route opens shortly',
    resting: 'The council has used today\'s compute and is resting until midnight UTC',
    error: 'Signal lost. The council will reconvene shortly',
  };
  st.innerHTML = map[S.phase] || '';
  if (r && S.phase === 'live') {
    $('#routeTitle').textContent = r.title;
    $('#routeBrief').textContent = r.brief;
  }
  const sp = $('#speaking');
  if (S.speaking && S.phase === 'live') {
    const a = AG[S.speaking];
    sp.hidden = false;
    sp.style.color = a.color;
    sp.innerHTML = `${sigil(S.speaking)}<span>${S.speaking} is speaking</span><span class="wave"><i></i><i></i><i></i></span>`;
  } else sp.hidden = true;
}

function renderStats(s) {
  if (!s) return;
  const n = (x) => Number(x || 0).toLocaleString();
  $('#mTurns').textContent = n(s.turns);
  $('#mSearches').textContent = n(s.searches);
  $('#mJudged').textContent = `${n(s.routesJudged)} of ${n(s.routesTotal)}`;
  $('#mCost').textContent = `$${Number(s.computeUsd || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  $('#cycle').textContent = `Cycle ${s.cycle}`;
}

function renderConfig(c) {
  S.mode = c.mode;
  const mode = $('#mode');
  mode.hidden = false;
  mode.className = `mode ${c.mode}`;
  mode.textContent = c.mode === 'live' ? 'Live' : 'Demo feed';
  mode.title = c.mode === 'live' ? 'The council is running live' : 'Scripted demo: the live council is not connected yet';
  if (c.token?.ca) {
    const b = $('#ca');
    b.hidden = false;
    b.textContent = `${c.token.symbol ? '$' + c.token.symbol + ' ' : ''}${c.token.ca.slice(0, 4)}…${c.token.ca.slice(-4)}`;
    b.onclick = async () => {
      try {
        await navigator.clipboard.writeText(c.token.ca);
        toast('Contract address copied');
      } catch {
        toast(c.token.ca);
      }
    };
  }
  if (c.token?.buyUrl) Object.assign($('#buy'), { hidden: false, href: c.token.buyUrl });
  if (c.links?.x) Object.assign($('#x'), { hidden: false, href: c.links.x });
  if (c.mode !== 'live') {
    const n = document.createElement('li');
    n.className = 'notice';
    n.textContent = 'This is a scripted demo feed. When the live council is connected, these turns are written in real time by the agents, with real web searches and sources.';
    $('#feed').prepend(n);
  }
}

function renderSeats() {
  $('#seats').innerHTML = ORDER.map(
    (id) => `<div class="seat">${sigil(id)}<h3 style="color:${AG[id].color}">${id}</h3><p class="role">${AG[id].role}</p><p>${AG[id].blurb}</p></div>`
  ).join('');
}

function toast(t) {
  const el = document.createElement('div');
  el.className = 'toast';
  el.textContent = t;
  document.body.appendChild(el);
  setTimeout(() => el.remove(), 1800);
}

// Hide the judge's machine-readable verdict block while it streams.
const visibleText = (agent, text) => (agent === 'ARBITER' ? text.split('```')[0] : text);

// ---------------- live wiring ----------------

let liveBuf = {};

async function boot() {
  renderSeats();
  const st = await fetch('/api/state').then((r) => r.json());
  for (const r of st.routes) S.routes.set(r.id, r);
  S.routeId = st.routeId;
  S.phase = st.phase;
  renderConfig(st.config);
  for (const m of st.messages) appendToFeed(msgEl(m), m.routeId);
  if (st.live) {
    S.speaking = st.live.agent;
    liveBuf[st.live.id] = { agent: st.live.agent, text: st.live.text };
    const el = msgEl({ ...st.live, text: visibleText(st.live.agent, st.live.text), ts: new Date(st.live.startedAt).toISOString() });
    el.classList.add('streaming');
    appendToFeed(el, st.live.routeId);
  }
  renderRoutes();
  renderVerdicts();
  renderStats(st.stats);
  renderStatus();
  hole.setSpeaker(S.speaking);
  connect();
}

function connect() {
  const es = new EventSource('/api/stream');
  const on = (t, fn) => es.addEventListener(t, (e) => fn(JSON.parse(e.data)));

  on('phase', (d) => {
    S.phase = d.phase;
    if (d.routeId) S.routeId = d.routeId;
    if (d.phase !== 'live') S.speaking = null;
    hole.setSpeaker(S.speaking);
    renderStatus();
  });
  on('route', (r) => {
    S.routes.set(r.id, r);
    if (r.status === 'live') S.routeId = r.id;
    renderRoutes();
    renderVerdicts();
    renderStatus();
  });
  on('msg_start', (d) => {
    S.speaking = d.agent;
    hole.setSpeaker(d.agent);
    liveBuf[d.id] = { agent: d.agent, text: '' };
    renderStatus();
    if (S.viewing) return;
    const el = msgEl({ id: d.id, agent: d.agent, text: '', ts: new Date().toISOString() });
    el.classList.add('streaming');
    appendToFeed(el, d.routeId);
  });
  on('delta', (d) => {
    const b = liveBuf[d.id];
    if (!b) return;
    b.text += d.text;
    hole.pulse();
    const el = document.querySelector(`#m-${CSS.escape(d.id)} .say`);
    if (el) {
      el.textContent = visibleText(b.agent, b.text);
      if (S.following) $('#feed').scrollTop = $('#feed').scrollHeight;
    }
  });
  on('search', (d) => {
    const ul = document.querySelector(`#m-${CSS.escape(d.id)} .searches`);
    if (ul) ul.insertAdjacentHTML('beforeend', `<li>${esc(d.query)}</li>`);
  });
  on('source', (d) => {
    const box = document.querySelector(`#m-${CSS.escape(d.id)} .sources`);
    if (box && box.children.length < 8) box.insertAdjacentHTML('beforeend', srcLink(d));
  });
  on('msg_end', (m) => {
    delete liveBuf[m.id];
    S.speaking = null;
    hole.setSpeaker(null);
    renderStatus();
    const old = document.getElementById(`m-${m.id}`);
    if (old) old.replaceWith(msgEl(m));
    else if (!S.viewing) appendToFeed(msgEl(m), m.routeId);
  });
  on('stats', renderStats);
  on('cycle', (d) => toast(`Cycle ${d.cycle} begins: every route is re-examined`));
  es.onerror = () => {
    S.phase = 'error';
    renderStatus();
  };
  es.onopen = () => {
    if (S.phase === 'error') S.phase = 'live';
    renderStatus();
  };
}

// Browse an archived route, or return to live.
$('#routeList').addEventListener('click', async (e) => {
  const btn = e.target.closest('[data-route]');
  if (!btn) return;
  const id = btn.dataset.route;
  if (id === S.routeId && S.phase === 'live') return backToLive();
  const data = await fetch(`/api/route/${id}`).then((r) => r.json());
  S.viewing = id;
  S.following = false;
  const feed = $('#feed');
  feed.innerHTML = '';
  S.lastRouteInFeed = null;
  if (!data.messages.length) {
    feed.innerHTML = `<li class="notice">The council has not reached ${esc(data.route.title)} yet. It is on the agenda.</li>`;
  } else data.messages.forEach((m) => appendToFeed(msgEl(m), m.routeId));
  feed.scrollTop = 0;
  $('#follow').setAttribute('aria-pressed', 'false');
  $('#follow').textContent = 'Back to live';
  renderRoutes();
  if (matchMedia('(max-width: 760px)').matches) $('.chamber').scrollIntoView({ behavior: 'smooth' });
});

async function backToLive() {
  S.viewing = null;
  S.following = true;
  $('#follow').setAttribute('aria-pressed', 'true');
  $('#follow').textContent = 'Following live';
  $('#feed').innerHTML = '';
  S.lastRouteInFeed = null;
  liveBuf = {};
  const st = await fetch('/api/state').then((r) => r.json());
  for (const m of st.messages) appendToFeed(msgEl(m), m.routeId);
  if (st.live) {
    liveBuf[st.live.id] = { agent: st.live.agent, text: st.live.text };
    const el = msgEl({ ...st.live, text: visibleText(st.live.agent, st.live.text), ts: new Date().toISOString() });
    el.classList.add('streaming');
    appendToFeed(el, st.live.routeId);
  }
  renderRoutes();
}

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

// ---------------- the singularity ----------------
// Five streams of matter, one per agent, spiral into a dark core on a tilted disc.
// The speaking agent's stream brightens and speeds up.

const hole = (() => {
  const cv = $('#hole');
  const ctx = cv.getContext('2d');
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let W = 0, H = 0, R = 0, dpr = 1;
  let speaker = null;
  let energy = 0;
  const parts = [];
  const N = 900;

  const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  const cols = Object.fromEntries(ORDER.map((id) => [id, rgb(AG[id].color)]));

  function spawn(p, fresh) {
    p.agent = ORDER[(Math.random() * ORDER.length) | 0];
    p.r = fresh ? 1.25 + Math.random() * 2.1 : 2.6 + Math.random() * 0.8; // in units of core radius
    p.a = Math.random() * Math.PI * 2;
    p.z = (Math.random() - 0.5) * 0.08;
    p.s = 0.6 + Math.random() * 0.9;
    return p;
  }
  for (let i = 0; i < N; i++) parts.push(spawn({}, true));

  function resize() {
    dpr = Math.min(2, window.devicePixelRatio || 1);
    const rect = cv.getBoundingClientRect();
    W = cv.width = rect.width * dpr;
    H = cv.height = rect.height * dpr;
    R = Math.min(W, H) * 0.13;
  }
  addEventListener('resize', resize);
  resize();

  const tilt = 0.28; // vertical squash of the disc
  const rot = -0.3; // disc rotation

  function project(p) {
    const x = Math.cos(p.a) * p.r * R;
    const y = Math.sin(p.a) * p.r * R * tilt + p.z * R;
    return [W / 2 + x * Math.cos(rot) - y * Math.sin(rot), H / 2 + x * Math.sin(rot) + y * Math.cos(rot), Math.sin(p.a)];
  }

  function drawParticle(p, X, Y) {
    const c = cols[p.agent];
    const hot = speaker === p.agent;
    const base = speaker ? (hot ? 0.95 : 0.22) : 0.55;
    const near = Math.max(0, 1 - (p.r - 1) / 2.6);
    const alpha = Math.min(1, base * (0.35 + near * 0.9));
    const size = (hot ? 1.9 : 1.2) * dpr * (0.6 + near * 0.8);
    ctx.fillStyle = `rgba(${c[0]},${c[1]},${c[2]},${alpha})`;
    ctx.fillRect(X - size / 2, Y - size / 2, size, size);
  }

  function frame(t) {
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = 'rgba(11,14,28,0.32)';
    ctx.fillRect(0, 0, W, H);
    energy *= 0.96;

    const back = [], front = [];
    for (const p of parts) {
      const hot = speaker === p.agent;
      const w = (0.0045 * p.s) / Math.pow(p.r, 1.5) * (hot ? 1.8 : 1) * (1 + energy * 0.6);
      p.a += reduce ? 0 : w * 6;
      p.r -= reduce ? 0 : 0.0009 * p.s * (hot ? 1.6 : 1);
      if (p.r < 1.08) spawn(p, false);
      const [X, Y, depth] = project(p);
      (depth < 0 ? back : front).push([p, X, Y]);
    }

    ctx.globalCompositeOperation = 'lighter';
    for (const [p, X, Y] of back) drawParticle(p, X, Y);

    // lensed halo
    ctx.globalCompositeOperation = 'source-over';
    const halo = ctx.createRadialGradient(W / 2, H / 2, R * 0.9, W / 2, H / 2, R * 1.9);
    const hc = speaker ? cols[speaker] : [232, 228, 218];
    halo.addColorStop(0, `rgba(${hc[0]},${hc[1]},${hc[2]},${0.18 + energy * 0.2})`);
    halo.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(W / 2, H / 2, R * 1.9, 0, Math.PI * 2);
    ctx.fill();

    // photon ring
    ctx.strokeStyle = `rgba(${hc[0]},${hc[1]},${hc[2]},${0.55 + energy * 0.35})`;
    ctx.lineWidth = 1.4 * dpr;
    ctx.beginPath();
    ctx.arc(W / 2, H / 2, R * 1.04, 0, Math.PI * 2);
    ctx.stroke();

    // the core
    ctx.fillStyle = '#000';
    ctx.beginPath();
    ctx.arc(W / 2, H / 2, R, 0, Math.PI * 2);
    ctx.fill();

    ctx.globalCompositeOperation = 'lighter';
    for (const [p, X, Y] of front) drawParticle(p, X, Y);

    if (!reduce) requestAnimationFrame(frame);
  }
  ctx.fillStyle = '#0b0e1c';
  ctx.fillRect(0, 0, W, H);
  if (reduce) for (let i = 0; i < 30; i++) frame();
  else requestAnimationFrame(frame);

  return {
    setSpeaker(a) {
      speaker = a;
      if (reduce) frame();
    },
    pulse() {
      energy = Math.min(1, energy + 0.08);
    },
  };
})();

boot().catch((e) => {
  console.error(e);
  $('#status').textContent = 'Could not reach the council. Refresh to try again.';
});
