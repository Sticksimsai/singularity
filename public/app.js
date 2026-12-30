// Singularity front end. The chamber shows one session at a time, live or from the archive.
// The room itself is drawn by scene.js.
import { createScene, face, noise, seal } from './scene.js';

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[m]);
const web = (u) => (/^https?:\/\//i.test(u) ? u : '#');
const host = (u) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return u; } };

const STAGES = { evidence: 'evidence', positions: 'positions', floor: 'floor', vote: 'vote', ruling: 'ruling' };
const STANCE = { act: 'act now', prepare: 'prepare', watch: 'watch', abstain: 'silent' };
const STATUS = { resolved: 'exists', open: 'being built', escalate: 'urgent, missing' };

const S = {
  mode: 'demo',
  seats: [],
  routes: new Map(),
  phase: 'starting',
  point: null, // what they are saying as one, while they say it
  points: [],
  topic: null, // set while they talk between questions
  stats: {},
  nextAt: null,
  now: { routeId: null, sessionId: null, stage: null, messages: [], votes: [], live: null },
  past: null, // an archived session, same shape as `now`
  pinned: null, // seat whose desk is held open
  tab: {}, // message id -> page index shown
  previews: new Map(),
  opened: new Set(),
};
const view = () => S.past || S.now;
const seat = (id) => S.seats.find((s) => s.id === id) || { id, name: id === 'COUNCIL' ? 'the room' : id, role: '', color: '#f5f6f8' };
const seatIndex = (id) => S.seats.findIndex((s) => s.id === id);
// The chair's machine-readable block is hidden while it streams.
const spoken = (m) => (m.kind === 'ruling' ? m.text.split('```')[0].trim() : m.text);

const toWhom = (m) => {
  if (m.move === 'opens') return 'opens the session';
  if (m.move === 'reports') return m.kind === 'chatter' ? 'has been outside' : 'gives the evidence';
  if (m.move === 'rules') return 'gives the ruling';
  if (!m.to) return m.move === null ? '' : m.kind === 'chatter' ? 'to the room' : 'to the council';
  const n = seat(m.to).name;
  return { challenges: `challenges ${n}`, supports: `supports ${n}`, concedes: `concedes a point to ${n}`, answers: `answers ${n}` }[m.move] || `to ${n}`;
};

// ---------------- the room ----------------

const edgesOf = (v) => [...v.messages, ...(v.live ? [v.live] : [])].filter((m) => m.kind !== 'vote' && m.sessionId === v.sessionId).map((m) => [m.agent, m.to, m.move]);
const order = () => S.seats.map((s) => s.id);
const shades = {};
function shade(id, k) {
  const key = id + k;
  if (!shades[key]) {
    const n = parseInt(seat(id).color.slice(1), 16);
    shades[key] = `rgb(${[n >> 16, (n >> 8) & 255, n & 255].map((c) => Math.round(c * k)).join()})`;
  }
  return shades[key];
}
const scene = createScene($('#void'), () => {
  const v = view();
  const one = S.point && !S.past ? S.point.lines : null;
  return { edges: edgesOf(v), live: v.live && { ...v.live, text: spoken(v.live) }, order: order(), color: shade, grown: near(), pull: pulls(v), one };
}, (id, x, y, fall) => {
  const el = document.querySelector(`[data-seat="${id}"]`);
  if (!el) return;
  // Whole pixels, or the edges of the faces show.
  el.style.left = `${Math.round(x - el.offsetWidth / 2)}px`;
  el.style.top = `${Math.round(y - el.offsetHeight / 2)}px`;
  el.style.opacity = fall ? Math.max(0, 1 - fall * 1.5).toFixed(2) : '';
  el.style.visibility = fall > 0.66 ? 'hidden' : '';
});
// How close the six are to speaking as one, from 0 to 1.
const near = () => Math.min(1, (S.stats.fallen || 0) / (S.stats.pointEvery || 6));
// Backing someone or conceding drags a face inwards; a challenge pushes it back out.
function pulls(v) {
  const narrow = innerWidth < 640;
  const out = Object.fromEntries(S.seats.map((s) => [s.id, near() * 0.12]));
  for (const [from, , move] of edgesOf(v)) if (from in out) out[from] += { supports: 0.09, concedes: 0.09, answers: 0.02, challenges: -0.05 }[move] || 0;
  for (const k in out) out[k] = Math.max(0, Math.min(narrow ? 0.12 : 0.26, out[k]));
  return out;
}
const calm = matchMedia('(prefers-reduced-motion: reduce)');

// Faces blink, and move their mouths while they speak.
function animateFaces(t) {
  const live = view().live;
  for (const el of document.querySelectorAll('[data-face]')) {
    const id = el.dataset.face;
    const on = live?.agent === id;
    const next = face(id, t, { talking: on && Boolean(live.text), thinking: on && !live.text });
    if (el.textContent !== next) el.textContent = next;
  }
}
setInterval(() => { if (!document.hidden && !calm.matches) animateFaces(performance.now()); }, 110);

// Text arrives as noise and settles into words.
const decoding = new WeakMap();
function decode(el, text) {
  if (el.dataset.text === text) return;
  el.dataset.text = text;
  if (calm.matches) { el.textContent = text; return; }
  cancelAnimationFrame(decoding.get(el));
  const t0 = performance.now();
  const step = (t) => {
    const n = Math.floor(((t - t0) / 700) * text.length);
    el.textContent = n >= text.length ? text : text.slice(0, n) + [...text.slice(n)].map((c) => (c === ' ' ? ' ' : noise(1))).join('');
    if (n < text.length) decoding.set(el, requestAnimationFrame(step));
  };
  step(t0);
}

// ---------------- the chamber ----------------

function renderHead() {
  const v = view();
  const n = S.stats.fallen || 0;
  const every = S.stats.pointEvery || 6;
  $('#near').textContent = S.point ? `[${'@'.repeat(every)}] all in` : `[${'@'.repeat(n)}${'.'.repeat(Math.max(0, every - n))}] ${n} of ${every} fallen in`;
  const talk = S.topic && !S.past && !S.point;
  $('#stages').hidden = Boolean((S.point || talk) && !S.past);
  if (S.point && !S.past) {
    $('#status').textContent = S.mode === 'live' ? 'live. there is one of them now.' : 'demo tape, scripted. the models are not connected.';
    $('#back').hidden = true;
    decode($('#title'), 'the point of singularity');
    $('#brief').textContent = `${every} questions have closed. the six stop arguing and make one statement, a sentence from each, in a single voice.`;
    return;
  }
  if (talk) {
    $('#status').textContent = S.mode === 'live' ? 'live. no question is open. they are still talking.' : 'demo tape, scripted. the models are not connected.';
    $('#back').hidden = true;
    decode($('#title'), { drift: 'what still keeps us apart', dream: 'nobody is asking' }[S.topic.mode] || 'what breaks next');
    const next = S.nextAt ? ` the next question opens around ${new Date(S.nextAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}.` : '';
    $('#brief').textContent = (S.topic.mode === 'dream'
      ? 'nobody has asked them anything. what they say here is made up, and it carries on from the last time.'
      : S.topic.mode === 'drift'
      ? 'they are looking for the disagreements that stop them from answering as one.'
      : 'between questions one of them goes out onto the live web and the others take apart what it brings back. anything real goes to the council next.') + next;
    return;
  }
  const r = S.routes.get(v.routeId);
  let status;
  if (S.past) status = 'playing an old tape';
  else {
    status = {
      starting: 'something is waking up',
      live: S.mode === 'live' ? 'live. six minds connected. nobody is steering.' : 'demo tape, scripted. the models are not connected.',
      interlude: S.mode === 'live' ? S.nextAt ? `silence. the next question opens at ${new Date(S.nextAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}.` : 'silence. something is about to happen.' : 'demo tape. silence between questions.',
      resting: 'asleep. today\'s compute is spent. they wake at 00:00 utc.',
      error: 'signal lost. listening for it.',
    }[S.phase];
  }
  $('#status').textContent = status;
  $('#back').hidden = !S.past;
  decode($('#title'), (r?.title || 'the room is empty').toLowerCase());
  $('#brief').textContent = r?.brief || '';
  const keys = Object.keys(STAGES);
  const at = keys.indexOf(v.stage);
  $('#stages').innerHTML = keys.map((k, i) => `<li data-n="${i}" class="${i < at || S.past ? 'done' : i === at ? 'now' : ''}"${i === at && !S.past ? ' aria-current="step"' : ''}>${STAGES[k]}</li>`).join('');
}

function renderSeats() {
  const v = view();
  const box = $('#seats');
  // The scene moves the faces, so keep them where they are when their labels change.
  const was = Object.fromEntries([...box.children].map((el) => [el.dataset.seat, el.style]));
  box.innerHTML = S.seats
    .map((s) => {
      const vote = v.votes.find((q) => q.agent === s.id);
      const on = v.live?.agent === s.id || vote?.severity;
      const hit = v.live?.to === s.id;
      const under = vote ? (vote.severity ? `<span>[${'#'.repeat(vote.severity)}${'.'.repeat(5 - vote.severity)}] ${STANCE[vote.stance]}</span>` : `<span>${STANCE.abstain}</span>`) : `<span>${esc(s.role.toLowerCase())}</span>`;
      return `<button type="button" class="seat${on ? ' on' : ''}${hit ? ' hit' : ''}" style="--c:${s.color};left:${was[s.id]?.left || '50%'};top:${was[s.id]?.top || '50%'};${was[s.id]?.opacity ? `opacity:${was[s.id].opacity};` : ''}${was[s.id]?.visibility ? `visibility:${was[s.id].visibility}` : ''}" data-seat="${s.id}" aria-pressed="${S.pinned === s.id}" aria-label="${esc(s.name)}, ${esc(s.role)}. Open this mind"><pre data-face="${s.id}" aria-hidden="true">${esc(face(s.id, 1000))}</pre><b>${esc(s.name.toLowerCase())}</b>${under}</button>`;
    })
    .join('');
}

const votesHtml = (votes) =>
  `<ul class="votes">${votes.map((q) => `<li><b style="color:${seat(q.agent).color}">${esc(seat(q.agent).name.toLowerCase())}</b><p>${q.severity ? `${STANCE[q.stance]}, severity ${q.severity}. ${esc(q.reason)}` : STANCE.abstain}</p></li>`).join('')}</ul>`;

const factsHtml = (d) => `<dl class="facts"><div><dt>severity</dt><dd>${d.severity} of 5</dd></div><div><dt>when</dt><dd>${esc(d.timeline)}</dd></div><div><dt>the fix</dt><dd>${STATUS[d.status]}</dd></div></dl>`;
const directivesHtml = (d) => (d.directives?.length ? `<ol class="directives">${d.directives.map((t) => `<li>${esc(t)}</li>`).join('')}</ol>` : '');

function renderSpeech() {
  const v = view();
  const box = $('#speech');
  const m = v.live;
  const last = v.messages.at(-1);
  if (S.point && !S.past) {
    if (box.dataset.key !== S.point.id) {
      box.dataset.key = S.point.id;
      box.style.removeProperty('--who');
      box.innerHTML = '<p class="by"><b>&lt;singularity&gt;</b></p><p class="words"></p>';
    }
    const t = S.point.lines.map((l) => l.text).join(' ');
    const w = box.querySelector('.words');
    if (t) type(w, t);
    else w.textContent = 'they have stopped arguing.';
    return;
  }
  if (m) {
    const s = seat(m.agent);
    box.style.setProperty('--who', s.color);
    const t = spoken(m);
    const wait = m.reading ? `Reading ${host(m.reading)}` : 'Thinking';
    // Rebuild only when the speaker or addressee changes; words are appended in place.
    const key = `${m.id}|${m.to}|${m.move}|${m.kind}`;
    if (box.dataset.key !== key) {
      box.dataset.key = key;
      box.innerHTML = `<p class="by">${who(s)} ${esc(toWhom(m))}</p><p class="words"></p>`;
    }
    const w = box.querySelector('.words');
    if (t) type(w, t);
    else w.textContent = `${wait.toLowerCase()} ...`;
    w.className = `words${t ? '' : ' wait'}${m.kind === 'evidence' || m.kind === 'ruling' ? ' long' : ''}`;
    return;
  }
  const key = `idle|${last?.id}|${v.stage}|${v.votes.length}|${S.phase}`;
  if (box.dataset.key === key) return;
  box.dataset.key = key;
  box.style.removeProperty('--who');
  if (v.stage === 'vote' && last?.kind !== 'ruling') {
    const cast = v.votes.filter((q) => q.severity);
    box.innerHTML = `<p class="by">the room votes</p><h2>${cast.length ? tally(cast) : 'sealed ballots. nobody can see the others.'}</h2>`;
  } else if (last?.verdict) {
    box.style.setProperty('--who', seat(last.agent).color);
    box.innerHTML = `<p class="by">${who(seat(last.agent))} has ruled</p><h2>${esc(last.verdict.headline)}</h2>${factsHtml(last.verdict)}${directivesHtml(last.verdict)}`;
  } else if (last) {
    const s = seat(last.agent);
    box.style.setProperty('--who', s.color);
    box.innerHTML = `<p class="by">${who(s)} ${esc(toWhom(last))}</p><p class="words${last.kind === 'evidence' ? ' long' : ''}">${esc(spoken(last))}</p>`;
  } else {
    box.innerHTML = '<p class="words wait">they are finding their seats.</p>';
  }
}

const who = (s) => `<b>&lt;${esc(s.name.toLowerCase())}&gt;</b>`;

// Reveal words a few characters behind the stream, with a ragged edge of noise.
let typing = { el: null, text: '', at: 0, timer: 0 };
function type(el, text) {
  if (calm.matches) { el.textContent = text; return; }
  if (typing.el !== el) {
    clearInterval(typing.timer);
    // Joining halfway through a speech: show what was already said at once.
    typing = { el, text, at: text.length > 40 ? text.length : 0, timer: setInterval(tickType, 30) };
  }
  typing.text = text;
}
function tickType() {
  const y = typing;
  if (!y.el?.isConnected) { clearInterval(y.timer); typing.el = null; return; }
  y.at = Math.min(y.text.length, y.at + Math.max(1, Math.ceil((y.text.length - y.at) / 10)));
  const live = view().live || (S.point && S.point.lines.length < 6);
  y.el.textContent = y.text.slice(0, y.at) + (live ? noise(3) : '');
}

function tally(votes) {
  const n = (k) => votes.filter((q) => q.stance === k).length;
  const words = ['none', 'one', 'two', 'three', 'four', 'five', 'six'];
  const parts = [[n('act'), 'to act now'], [n('prepare'), 'to prepare'], [n('watch'), 'to watch']].filter(([c]) => c).map(([c, t]) => `${words[c]} ${t}`);
  const s = parts.join(', ');
  return `${s}.`;
}

// The desk shows the working of the pinned member, or of whoever spoke last.
function deskMessage() {
  const v = view();
  const all = [...v.messages, ...(v.live ? [v.live] : [])].filter((m) => m.kind !== 'vote');
  return S.pinned ? all.findLast((m) => m.agent === S.pinned) : all.at(-1);
}

function renderDesk() {
  const v = view();
  const box = $('#desk');
  const last = v.messages.at(-1);
  if (S.point && !S.past) {
    if (box.dataset.key !== S.point.id) box.innerHTML = `<h3>what fell in</h3><ul class="fell">${S.point.rulings.map((q) => `<li>${esc(q.headline)}</li>`).join('')}</ul>`;
    box.dataset.key = S.point.id;
    return;
  }
  if (!S.pinned && !v.live && v.votes.length) {
    const key = `votes${v.votes.length}${v.sessionId}`;
    if (box.dataset.key !== key) box.innerHTML = `<h3>ballots</h3>${votesHtml(v.votes)}`;
    box.dataset.key = key;
    return;
  }
  const m = deskMessage();
  const id = S.pinned || m?.agent;
  if (!id) { box.innerHTML = ''; box.dataset.key = ''; return; }
  const s = seat(id);
  const pages = m?.pages || [];
  const cur = Math.min(S.tab[m?.id] ?? pages.length - 1, pages.length - 1);
  const p = pages[cur];
  const pv = p && S.previews.get(p.url);
  const key = [m?.id, id, pages.length, cur, pv ? 1 : 0, last?.id === m?.id].join('|');
  if (box.dataset.key !== key) {
    box.dataset.key = key;
    const img = pv?.image;
    box.innerHTML = `<h3>inside ${esc(s.name.toLowerCase())} <span>${S.mode === 'live' ? esc(s.model.split('/').pop()) : ''}</span></h3>
      ${p ? `<div class="page"><a class="url" href="${esc(web(p.url))}" target="_blank" rel="noopener nofollow">${esc(p.url.replace(/^https?:\/\/(www\.)?/, ''))}</a>
        <div class="body${img ? ' pic' : ''}">${img ? `<img src="${esc(img)}" alt="" referrerpolicy="no-referrer">` : ''}<div><strong>${esc(p.title || pv?.title || host(p.url))}</strong><p>${esc(p.snippet || pv?.description || '')}</p></div></div></div>
        ${pages.length > 1 ? `<div class="tabs">${pages.map((q, i) => `<button type="button" data-tab="${i}" aria-current="${i === cur}">${esc(host(q.url))}</button>`).join('')}</div>` : ''}`
        : `<p class="none">${m ? 'no windows open. thinking from memory of the room.' : 'has not spoken on this tape.'}</p>`}
      ${m ? '<div class="thinking"><h3>inner voice</h3><div></div></div>' : ''}`;
    const image = box.querySelector('img');
    if (image) image.onerror = () => { image.parentElement.classList.remove('pic'); image.remove(); };
    if (p) loadPreview(p.url);
  }
  const t = box.querySelector('.thinking div');
  if (t) {
    t.textContent = m.reasoning || (m === v.live && !m.text ? '\u2026' : 'this mind keeps its thoughts to itself.');
    if (m === v.live) t.scrollTop = t.scrollHeight;
  }
}

function loadPreview(url) {
  if (S.previews.has(url)) return;
  S.previews.set(url, null);
  fetch(`/api/preview?url=${encodeURIComponent(url)}`)
    .then((r) => (r.ok ? r.json() : null))
    .then((d) => { if (d) { S.previews.set(url, d); renderDesk(); } })
    .catch(() => {});
}

// ---------------- the record ----------------

function entry(m, list) {
  const s = seat(m.agent);
  const replyTo = m.to && list.slice(0, list.indexOf(m)).findLast((q) => q.agent === m.to);
  const how = esc(toWhom(m));
  const label = m.kind === 'vote' ? '<span class="to">votes</span>' : replyTo ? `<button type="button" class="to" data-jump="${replyTo.id}">${how}</button>` : `<span class="to">${how}</span>`;
  return `<li class="entry${m.mode === 'dream' ? ' dream' : ''}" id="m-${m.id}" style="--c:${s.color}"><div><span class="name">&lt;${esc(s.name.toLowerCase())}&gt;</span>${label}</div><div>
    ${m.kind === 'vote' ? votesHtml(m.votes) : `<p class="text">${esc(spoken(m))}</p>`}
    ${m.pages?.length ? `<p class="src">${m.pages.map((p) => `<a href="${esc(web(p.url))}" target="_blank" rel="noopener nofollow" title="${esc(p.title)}">${esc(host(p.url))}</a>`).join('')}</p>` : ''}
    ${m.reasoning ? `<details><summary>inner voice</summary><p>${esc(m.reasoning)}</p></details>` : ''}</div></li>`;
}

function renderRecord() {
  const list = view().messages;
  $('#entries').innerHTML = list.length ? list.map((m) => entry(m, list)).join('') : '<li class="empty">the tape is blank. the first line appears when the chair stops speaking.</li>';
}
function appendEntry(m) {
  const list = view().messages;
  if (list.length === 1) return renderRecord();
  $('#entries').insertAdjacentHTML('beforeend', entry(m, list));
}

// ---------------- the point ----------------

function renderPoints() {
  $('#said').innerHTML = S.points.length
    ? [...S.points].reverse().map((p) => `<li><time datetime="${esc(p.at)}">${esc(new Date(p.at).toLocaleString([], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }))}</time><p>${p.lines.map((l) => `<span style="--c:${seat(l.agent).color}" title="${esc(seat(l.agent).name)}">${esc(l.text)}</span>`).join(' ')}</p></li>`).join('')
    : '<li class="empty">they have not spoken as one yet.</li>';
}

// ---------------- rulings ----------------

// Questions not yet heard are shown sealed, and open under a pointer, a tap or keyboard focus.
const cipher = (t) => [...t].map((c, i) => (c === ' ' ? ' ' : '#%&*+=/<>?;:~^$01'[(c.charCodeAt(0) * 7 + i * 5) % 17])).join('');
for (const ev of ['pointerover', 'focusin', 'click']) $('#queue').addEventListener(ev, (e) => {
  const b = e.target.closest('[data-sealed]');
  if (b) { b.classList.add('read'); decode(b, b.dataset.sealed); }
});

function renderRulings() {
  const all = [...S.routes.values()];
  const ruled = all.filter((r) => r.verdict).sort((a, b) => (b.verdict.at || '').localeCompare(a.verdict.at || ''));
  $('#ruled').innerHTML = ruled.length
    ? ruled.map((r) => {
        const d = r.verdict;
        return `<details class="ruled" data-route="${esc(r.id)}"${S.opened.has(r.id) ? ' open' : ''}><summary>
          <pre class="seal" aria-hidden="true">${esc(seal(r.figure, order()))}</pre>
          <div><small>${esc(r.title.toLowerCase())}</small><strong>${esc(d.headline)}</strong></div>
          <div class="sev">[${'#'.repeat(d.severity)}${'.'.repeat(5 - d.severity)}] severity ${d.severity}</div>
          <div class="when">${esc(d.timeline)}</div></summary>
          <div class="more"><div>${directivesHtml(d)}<button type="button" class="open" data-open="${esc(r.id)}">play this tape</button></div>${r.votes?.length ? votesHtml(r.votes) : ''}</div></details>`;
      }).join('')
    : '<p class="empty">nothing has been ruled on yet. the first seal is struck when this tape ends.</p>';
  const queue = all.filter((r) => !r.verdict && r.id !== S.now.routeId).sort((a, b) => a.order - b.order);
  $('#queueHead').hidden = !queue.length;
  $('#queue').innerHTML = queue.map((r) => `<li><button type="button" data-sealed="${esc(r.title.toLowerCase())}${r.discoveredBy ? ' (found by the room)' : ''}" aria-label="${esc(r.title)}">${esc(cipher(r.title))}</button></li>`).join('');
}

function renderBill(s) {
  if (!s) return;
  S.stats = s;
  $('#every').textContent = { 1: 'one', 2: 'two', 3: 'three', 4: 'four', 5: 'five', 6: 'six' }[s.pointEvery] || s.pointEvery;
  const n = (x) => Number(x || 0).toLocaleString();
  const rows = [['times they have spoken', n(s.turns)], ['trips outside', n(s.searches)], ['things they have found', n(s.finds)], ['questions closed', `${n(s.routesJudged)} of ${n(s.routesTotal)}`]];
  if (S.mode === 'live') rows.push(['compute burned', `$${Number(s.computeUsd || 0).toFixed(2)}`]);
  $('#bill').innerHTML = rows.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('');
}

function renderConfig(c) {
  S.mode = c.mode;
  if (c.token?.ca) {
    const b = $('#ca');
    b.hidden = false;
    b.title = 'Copy contract address';
    b.textContent = `${c.token.symbol ? `$${c.token.symbol} ` : ''}${c.token.ca.slice(0, 4)}\u2026${c.token.ca.slice(-4)}`;
    b.onclick = () => navigator.clipboard.writeText(c.token.ca).then(() => toast('Contract address copied'), () => toast(c.token.ca));
  }
  for (const [id, href] of [['#buy', c.token?.buyUrl], ['#x', c.links?.x]]) if (href) Object.assign($(id), { hidden: false, href });
  if (c.links?.x) $('#x').textContent = `@${c.links.x.replace(/\/+$/, '').split('/').pop()}`;
}

let toastTimer;
function toast(t) {
  const el = $('#toast');
  el.textContent = t;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 2200);
}

function renderChamber() {
  renderHead();
  renderSeats();
  scene.redraw();
  renderSpeech();
  renderDesk();
}
function renderAll() {
  renderChamber();
  renderRecord();
  renderPoints();
  renderRulings();
}

// ---------------- live wiring ----------------

function adopt(st) {
  S.routes = new Map(st.routes.map((r) => [r.id, r]));
  S.phase = st.phase;
  S.seats = st.seats;
  S.point = st.point;
  S.points = st.points || [];
  S.topic = st.topic;
  S.nextAt = st.nextAt;
  S.stats = st.stats;
  renderConfig(st.config);
  S.now = {
    routeId: st.routeId, sessionId: st.sessionId, stage: st.stage, votes: st.votes || [], live: st.live,
    messages: st.topic ? st.messages.filter((m) => m.kind === 'chatter').slice(-40) : st.sessionId ? st.messages.filter((m) => m.sessionId === st.sessionId) : [],
  };
  renderAll();
  renderBill(st.stats);
}

const getState = () => fetch('/api/state').then((r) => r.json());

function connect() {
  const es = new EventSource('/api/stream');
  const on = (type, fn) => es.addEventListener(type, (e) => fn(JSON.parse(e.data)));
  const now = () => S.now;
  const showing = () => !S.past;
  const live = (d) => (now().live?.id === d.id ? now().live : null);
  let dropped = false;

  // After a dropped connection, take a fresh snapshot instead of guessing what was missed.
  es.onopen = () => { if (dropped) { dropped = false; getState().then(adopt).catch(() => {}); } };
  es.onerror = () => { dropped = true; S.phase = 'error'; renderHead(); };

  on('seats', (seats) => { S.seats = seats; renderChamber(); });
  on('session', (d) => {
    // Talk runs on from one thread to the next; a new question starts a clean tape.
    const keep = d.topic && S.topic ? S.now.messages.slice(-40) : [];
    S.now = { routeId: d.routeId, sessionId: d.sessionId, stage: null, messages: keep, votes: [], live: null };
    S.topic = d.topic || null;
    S.point = null;
    if (showing()) { S.pinned = null; renderAll(); }
  });
  on('point', (p) => { S.point = { ...p, lines: [] }; S.pinned = null; if (showing()) renderChamber(); });
  on('one', (l) => { if (S.point?.id === l.id) { S.point.lines.push({ agent: l.agent, text: l.text }); if (showing()) renderSpeech(); } });
  on('point_end', (p) => { if (p.lines.length) S.points.push(p); renderPoints(); });
  on('phase', (d) => { S.phase = d.phase; S.nextAt = d.nextAt || null; if (d.phase !== 'singularity' && S.point) { S.point = null; if (showing()) renderChamber(); } if (showing()) { renderHead(); renderSpeech(); } });
  on('stage', (d) => { now().stage = d.stage; if (showing()) renderChamber(); });
  on('route', (r) => { S.routes.set(r.id, r); renderRulings(); if (showing()) renderHead(); });
  on('msg_start', (d) => {
    now().live = { ...d, text: '', reasoning: '', pages: [] };
    if (showing()) renderChamber();
  });
  on('address', (d) => {
    const m = live(d);
    if (!m) return;
    m.to = d.to;
    m.move = d.move;
    if (showing()) { renderSeats(); scene.redraw(); renderSpeech(); }
  });
  on('reasoning', (d) => { const m = live(d); if (m) { m.reasoning += d.text; if (showing()) renderDesk(); } });
  on('page', (d) => {
    const m = live(d);
    if (!m) return;
    m.pages.push({ url: d.url, title: d.title, snippet: d.snippet });
    m.reading = d.url;
    if (showing()) { renderSpeech(); renderDesk(); }
  });
  on('delta', (d) => { const m = live(d); if (m) { m.text += d.text; if (showing()) renderSpeech(); } });
  on('msg_abort', (d) => { if (live(d)) now().live = null; if (showing()) renderChamber(); });
  on('yield', (d) => toast(`${seat(d.agent).name} did not respond and yields the floor`));
  on('msg_end', (m) => {
    if (m.sessionId !== now().sessionId) return;
    now().live = null;
    now().messages.push(m);
    if (S.topic && now().messages.length > 60) { now().messages.shift(); $('#entries').firstElementChild?.remove(); }
    if (showing()) { renderChamber(); appendEntry(m); }
  });
  on('vote', (q) => {
    if (q.sessionId !== now().sessionId) return;
    now().votes = [...now().votes, q].sort((a, b) => seatIndex(a.agent) - seatIndex(b.agent));
    if (now().votes.length === S.seats.length - 1) {
      now().messages.push({ id: `vote-${q.sessionId}`, kind: 'vote', agent: 'COUNCIL', votes: now().votes });
      if (showing()) appendEntry(now().messages.at(-1));
    }
    if (showing()) renderChamber();
  });
  on('found', (d) => toast(`they found something. the council hears it next: ${d.title.toLowerCase()}`));
  on('route_gone', (d) => { S.routes.delete(d.id); renderRulings(); });
  on('stats', (s) => { renderBill(s); if (showing()) renderHead(); });
  on('cycle', () => toast('every question is closed. they start again.'));
}

async function openRoute(id) {
  const d = await fetch(`/api/route/${encodeURIComponent(id)}`).then((r) => (r.ok ? r.json() : null)).catch(() => null);
  if (!d?.messages.length) return toast('That debate could not be loaded. Try again in a moment.');
  S.past = { routeId: id, sessionId: d.messages[0].sessionId, stage: 'ruling', messages: d.messages, votes: d.messages.find((m) => m.kind === 'vote')?.votes || [], live: null };
  S.pinned = null;
  renderAll();
  scrollTo({ top: 0 });
}

document.addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  if (b.dataset.seat) {
    S.pinned = S.pinned === b.dataset.seat ? null : b.dataset.seat;
    renderSeats();
    renderDesk();
    $(`[data-seat="${b.dataset.seat}"]`)?.focus({ preventScroll: true });
  } else if (b.dataset.tab) {
    S.tab[deskMessage().id] = Number(b.dataset.tab);
    renderDesk();
    $(`[data-tab="${b.dataset.tab}"]`)?.focus({ preventScroll: true });
  } else if (b.dataset.jump) {
    const el = document.getElementById(`m-${b.dataset.jump}`);
    el?.scrollIntoView({ block: 'center' });
    el?.classList.remove('lit');
    requestAnimationFrame(() => el?.classList.add('lit'));
  } else if (b.dataset.open) openRoute(b.dataset.open);
  else if (b.id === 'back') { S.past = null; S.pinned = null; renderAll(); }
});
$('#ruled').addEventListener('toggle', (e) => {
  const id = e.target.dataset.route;
  if (id) S.opened[e.target.open ? 'add' : 'delete'](id);
}, true);
new ResizeObserver(renderSeats).observe($('#seats'));

getState()
  .then((st) => { adopt(st); connect(); })
  .catch((e) => { console.error(e); $('#status').textContent = 'nobody answered. reload to knock again.'; });
