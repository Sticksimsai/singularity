// The council engine: runs forever, one route at a time, one agent turn at a time.
import { EventEmitter } from 'node:events';
import crypto from 'node:crypto';
import {
  AGENTS, SEAT_ORDER, COUNCIL_RULES, POSITIONS, FLOOR_OPENER, FLOOR_SEATS, VOTERS,
  CHAIR_OPENING, FLOOR_TASKS, VOTE_TASK, ONE_TASK, ADDRESS_RULE, parseHeader, inferAddressee,
} from './agents.js';
import { resolveSeats } from './models.js';
import * as store from './store.js';
import { streamTurn, hasKey, unlink } from './llm.js';
import { streamMock, mockVote, mockSaid, mockOne } from './mock.js';

const env = (k, d) => (process.env[k] != null && process.env[k] !== '' ? process.env[k] : d);
const TURN_GAP_MS = Number(env('TURN_GAP_MS', 12000));
const ROUTE_GAP_MS = Number(env('ROUTE_GAP_MS', 45000));
const DAILY_TURN_CAP = Number(env('DAILY_TURN_CAP', 500));
const DAILY_SEARCH_CAP = Number(env('DAILY_SEARCH_CAP', 300));
const DAILY_USD_CAP = Number(env('DAILY_USD_CAP', 10));
const FLOOR_TURNS = Math.max(2, Number(env('FLOOR_TURNS', 7)));
// After this many rulings the six speak as one.
const POINT_EVERY = Math.max(1, Number(env('POINT_EVERY', process.env.MOCK === '1' || !hasKey() ? 2 : 6)));
// Spread the daily budget over the day instead of spending it in the first hours.
const PACE = env('PACE', '1') !== '0';
const RETRY_MS = Number(env('RETRY_MS', 20000));
const MAX_ROUTES = 80;

export const MOCK = env('MOCK', '') === '1' || !hasKey();

class Council extends EventEmitter {
  constructor() {
    super();
    this.setMaxListeners(0);
    this.phase = 'starting'; // starting | live | interlude | resting | error
    this.live = null; // { routeId, agent, msgId, text, searches, sources, startedAt }
    this.routeId = null;
    this.models = {}; // seat -> model ids, the one in use first
    this.point = null; // { id, lines, rulings } while they speak as one
    this.nextAt = null;
    this.stage = null; // evidence | positions | floor | vote | ruling
    this.sessionId = null;
    this.votes = [];
  }

  get state() {
    return store.get();
  }

  stats() {
    const s = this.state.stats;
    const cost = s.cost || 0;
    return {
      turns: s.turns,
      searches: s.searches,
      tokens: s.inputTokens + s.outputTokens,
      computeUsd: MOCK ? 0 : Math.round(cost * 100) / 100,
      turnsToday: s.turnsToday,
      dailyTurnCap: DAILY_TURN_CAP,
      cycle: this.state.cycle,
      routesJudged: this.state.routes.filter((r) => r.verdict).length,
      routesTotal: this.state.routes.length,
      fallen: this.state.sincePoint.length,
      pointEvery: POINT_EVERY,
    };
  }

  snapshot() {
    return {
      mode: MOCK ? 'demo' : 'live',
      phase: this.phase,
      routeId: this.routeId,
      live: this.live,
      stage: this.stage,
      sessionId: this.sessionId,
      votes: this.votes,
      point: this.point,
      points: this.state.points.slice(-12),
      nextAt: this.nextAt,
      routes: this.state.routes.map(publicRoute),
      messages: this.state.messages.slice(-80),
      stats: this.stats(),
      seats: this.seats(),
    };
  }

  model(id) {
    return this.models[id]?.[0] || AGENTS[id].models[0];
  }

  // A model that is refused or withdrawn loses the seat to the next one from the same lab.
  demote(id) {
    if ((this.models[id]?.length || 0) < 2) return false;
    const [gone, ...rest] = this.models[id];
    this.models[id] = rest;
    console.warn(`[council] ${id}: ${gone} was refused, seating ${rest[0]}`);
    this.broadcast('seats', this.seats());
    return true;
  }

  // How long to wait so that spending keeps step with the clock.
  paceMs() {
    if (MOCK || !PACE) return 0;
    const day = 86400000;
    const due = ((this.state.stats.costToday || 0) / DAILY_USD_CAP) * day;
    return Math.max(0, Math.min(due, day) - (Date.now() % day));
  }

  seats() {
    return SEAT_ORDER.map((id) => {
      const a = AGENTS[id];
      return { id, name: a.name, vendor: a.vendor, role: a.role, color: a.color, model: this.models[id]?.[0] || a.models[0], browses: a.web > 0 };
    });
  }

  broadcast(type, data) {
    this.emit('event', { type, data });
  }

  setPhase(p, extra = {}) {
    this.phase = p;
    this.broadcast('phase', { phase: p, routeId: this.routeId, ...extra });
  }

  setStage(stage) {
    this.stage = stage;
    this.broadcast('stage', { stage, routeId: this.routeId, sessionId: this.sessionId });
  }

  rollDay() {
    const s = this.state.stats;
    if (s.day !== store.today()) {
      s.day = store.today();
      s.turnsToday = 0;
      s.searchesToday = 0;
      s.costToday = 0;
      store.markDirty();
    }
  }

  nextRoute() {
    const queued = this.state.routes.filter((r) => r.status === 'queued').sort((a, b) => a.order - b.order);
    if (queued.length) return queued[0];
    // Everything judged: start a new cycle and re-examine every route for what has changed.
    this.state.cycle += 1;
    for (const r of this.state.routes) r.status = 'queued';
    store.markDirty();
    this.broadcast('cycle', { cycle: this.state.cycle });
    return this.nextRoute();
  }

  async start() {
    this.models = MOCK ? Object.fromEntries(SEAT_ORDER.map((id) => [id, AGENTS[id].models])) : await resolveSeats();
    this.broadcast('seats', this.seats());
    console.log(`[council] starting in ${MOCK ? 'DEMO' : 'LIVE'} mode`);
    for (;;) {
      try {
        this.rollDay();
        const st = this.state.stats;
        if (!MOCK && (st.turnsToday >= DAILY_TURN_CAP || (st.costToday || 0) >= DAILY_USD_CAP)) {
          this.routeId = null;
          this.setPhase('resting');
          await sleep(60000);
          continue;
        }
        const route = this.nextRoute();
        await this.runRoute(route);
        if (this.state.sincePoint.length >= POINT_EVERY) {
          this.setPhase('interlude');
          await sleep(MOCK ? 7000 : ROUTE_GAP_MS);
          await this.speakAsOne();
        }
        const wait = MOCK ? 9000 : Math.max(ROUTE_GAP_MS, this.paceMs());
        this.nextAt = new Date(Date.now() + wait).toISOString();
        this.setPhase('interlude', { nextAt: this.nextAt });
        await sleep(wait);
        this.nextAt = null;
      } catch (e) {
        console.error('[council] loop error:', e.message);
        this.stage = null;
        this.point = null;
        this.setPhase('error', { message: e.status === 402 ? 'Out of OpenRouter credits.' : 'Signal lost.' });
        await sleep(e.status === 429 ? 120000 : 60000);
      }
    }
  }

  async runRoute(route) {
    this.routeId = route.id;
    this.sessionId = crypto.randomUUID();
    this.votes = [];
    route.status = 'live';
    store.markDirty();
    this.broadcast('session', { sessionId: this.sessionId, routeId: route.id });
    this.broadcast('route', publicRoute(route));
    this.setPhase('live');

    const said = [];
    const gap = () => sleep(MOCK ? 1800 : TURN_GAP_MS);
    const say = async (agentId, opts) => {
      const msg = await this.take(agentId, route, said, opts);
      if (msg) said.push(msg);
      if (opts.kind !== 'ruling') await gap();
      return msg;
    };

    try {
      if (MOCK) await this.followScript(route, say);
      else await this.debate(say);

      this.setStage('vote');
      await this.vote(route, said);
      await sleep(MOCK ? 4000 : Math.min(TURN_GAP_MS, 12000));

      this.setStage('ruling');
      await say('CLAUDE', { kind: 'ruling', fixed: { to: null, move: 'rules' }, required: true });
    } catch (e) {
      route.status = route.verdict ? 'judged' : 'queued';
      store.markDirty();
      throw e;
    }

    // The shape of the argument: who addressed whom, and how. The site draws it.
    route.figure = said.map((m) => [m.agent, m.to, m.move]);
    route.votes = this.votes;
    route.sessions += 1;
    route.status = 'judged';
    route.lastCycle = this.state.cycle;
    if (route.verdict && !this.state.sincePoint.includes(route.id)) this.state.sincePoint.push(route.id);
    store.markDirty();
    this.broadcast('route', publicRoute(route));
    this.broadcast('stats', this.stats());
  }

  // The point of singularity: one statement, one voice, a sentence from each mind in turn.
  async speakAsOne() {
    const rulings = this.state.sincePoint
      .map((id) => this.state.routes.find((r) => r.id === id))
      .filter((r) => r?.verdict)
      .map((r) => ({ id: r.id, title: r.title, ...r.verdict }));
    this.point = { id: crypto.randomUUID(), rulings: rulings.map((q) => ({ id: q.id, title: q.title, headline: q.headline })), lines: [], at: new Date().toISOString() };
    this.setPhase('singularity');
    this.broadcast('point', this.point);
    await sleep(MOCK ? 5000 : 8000);
    for (const agentId of SEAT_ORDER) {
      let text = '';
      for (let attempt = 0; attempt < 2 && !text; attempt++) {
        try {
          if (MOCK) text = mockOne(this.point.lines.length);
          else {
            const res = await streamTurn({
              model: this.model(agentId),
              system: COUNCIL_RULES,
              messages: [{ role: 'user', content: ONE_TASK(rulings, this.point.lines) }],
              maxTokens: 160,
              web: 0,
            });
            this.charge(res.usage, false);
            text = res.text.replace(/^@.*\n+/, '').replace(/^["“]|["”]$/g, '').replace(/\s+/g, ' ').trim().slice(0, 320);
          }
        } catch (e) {
          console.error(`[council] ${agentId} was silent at the point:`, e.message);
          if ([400, 403, 404].includes(e.status)) this.demote(agentId);
        }
      }
      if (!text) continue;
      const line = { agent: agentId, text };
      this.point.lines.push(line);
      this.broadcast('one', { id: this.point.id, ...line });
      await sleep(MOCK ? 4200 : 9000);
    }
    if (this.point.lines.length) {
      this.state.points.push(this.point);
      this.state.points = this.state.points.slice(-200);
      this.state.sincePoint = [];
    }
    store.markDirty();
    this.broadcast('point_end', this.point);
    this.broadcast('stats', this.stats());
    await sleep(MOCK ? 12000 : 45000);
    this.point = null;
  }

  async debate(say) {
    this.setStage('evidence');
    await say('CLAUDE', { kind: 'opening', task: CHAIR_OPENING, fixed: { to: 'GEMINI', move: 'opens' }, maxTokens: 250 });
    await say('GEMINI', { kind: 'evidence', fixed: { to: null, move: 'reports' }, web: true, required: true });

    this.setStage('positions');
    for (const id of POSITIONS) await say(id, { kind: 'position', web: true });

    this.setStage('floor');
    await this.holdFloor(say);
  }

  // Demo mode: the order and addressees come from the script.
  async followScript(route, say) {
    for (const [i, line] of mockSaid(route).entries()) {
      const stage = i < 2 ? 'evidence' : this.stage !== 'floor' && POSITIONS.includes(line[0]) ? 'positions' : 'floor';
      if (i === 0 || stage !== this.stage) this.setStage(stage);
      const kind = ['opening', 'evidence'][i] || (stage === 'floor' ? 'floor' : 'position');
      await say(line[0], { kind, fixed: { to: line[1], move: line[2] }, web: Boolean(line[5]), line });
    }
  }

  // Open debate. A challenge hands the floor to whoever was challenged; otherwise the
  // member who has spoken least takes it. Two members cannot hold it between them for long.
  async holdFloor(say) {
    const turns = Object.fromEntries(FLOOR_SEATS.map((id) => [id, 0]));
    let next = FLOOR_OPENER;
    let reason = 'opener';
    let last = null;
    let duel = 0;
    for (let i = 0; i < FLOOR_TURNS; i++) {
      const task =
        reason === 'opener' ? undefined
        : i === FLOOR_TURNS - 1 && reason !== 'challenged' ? FLOOR_TASKS.last
        : reason === 'challenged' ? FLOOR_TASKS.challenged(AGENTS[last.agent].name)
        : FLOOR_TASKS.open;
      const msg = await say(next, { kind: 'floor', task: task && `${task} 35 to 65 words.`, maxTokens: 400 });
      if (next in turns) turns[next] += 1;
      if (!msg) {
        next = quietest(turns, [next]);
        reason = 'open';
        continue;
      }
      duel = last && msg.to === last.agent ? duel + 1 : 0;
      const challenged = msg.move === 'challenges' && msg.to;
      if (challenged && duel < 3) {
        next = msg.to;
        reason = 'challenged';
      } else {
        next = quietest(turns, challenged ? [msg.agent, msg.to] : [msg.agent]);
        reason = 'open';
      }
      last = msg;
    }
  }

  // Everyone but the chair votes at once, so nobody can follow the crowd.
  async vote(route, said) {
    const cast = async (agentId, i) => {
      const agent = AGENTS[agentId];
      let v = null;
      try {
        if (MOCK) {
          await sleep(900 + i * 900);
          v = mockVote(route, agentId);
        } else {
          const r = await streamTurn({
            model: this.model(agentId),
            system: this.system(agent),
            messages: [{ role: 'user', content: this.buildPrompt(agent, route, said, VOTE_TASK) }],
            maxTokens: 220,
            web: 0,
          });
          this.charge(r.usage, false);
          v = parseVote(r.text);
        }
      } catch (e) {
        console.error(`[council] ${agentId} did not vote:`, e.message);
        if ([400, 403, 404].includes(e.status)) this.demote(agentId);
      }
      const vote = { agent: agentId, ...(v || { severity: null, stance: 'abstain', reason: '' }) };
      this.votes.push(vote);
      this.broadcast('vote', { ...vote, routeId: route.id, sessionId: this.sessionId });
    };
    await Promise.all(VOTERS.map(cast));
    this.votes.sort((a, b) => SEAT_ORDER.indexOf(a.agent) - SEAT_ORDER.indexOf(b.agent));
    this.state.messages.push({
      id: crypto.randomUUID(), kind: 'vote', agent: 'COUNCIL', routeId: route.id, sessionId: this.sessionId,
      cycle: this.state.cycle, text: '', votes: this.votes, ts: new Date().toISOString(),
    });
    store.markDirty();
    this.broadcast('stats', this.stats());
  }

  // One turn with retries. A member that keeps failing yields the floor; the session only
  // stops when the evidence or the ruling cannot be given.
  async take(agentId, route, said, opts) {
    const tries = opts.required ? 3 : 2;
    for (let attempt = 0; attempt < tries; attempt++) {
      try {
        return await this.turn(agentId, route, said, opts);
      } catch (e) {
        if (this.live) this.broadcast('msg_abort', { id: this.live.id, agent: agentId });
        this.live = null;
        console.error(`[council] ${agentId} turn failed (attempt ${attempt + 1}):`, e.message);
        if ([400, 403, 404].includes(e.status) && this.demote(agentId)) { attempt--; continue; }
        if (e.status === 401 || e.status === 402 || (attempt === tries - 1 && opts.required)) throw e;
        if (attempt < tries - 1) await sleep(RETRY_MS * (attempt + 1));
      }
    }
    this.broadcast('yield', { agent: agentId });
    return null;
  }

  system(agent) {
    return `${COUNCIL_RULES}\n\nYour seat: ${agent.name} (${agent.role}).\n${agent.persona}`;
  }

  buildPrompt(agent, route, said, task) {
    const lines = [];
    lines.push(`QUESTION BEFORE THE COUNCIL: ${route.title} (${route.family})`);
    lines.push(`BRIEF: ${route.brief}`);
    if (route.verdict && route.lastCycle) {
      lines.push(
        `PREVIOUS RULING (cycle ${route.lastCycle}): ${route.verdict.headline}. Directives: ${(route.verdict.directives || []).join('; ')}. This is a re-examination: focus on what has changed since.`
      );
    }
    lines.push(`COUNCIL CYCLE: ${this.state.cycle}. TODAY: ${new Date().toISOString().slice(0, 10)}.`);
    if (said.length) {
      lines.push('', 'WHAT HAS BEEN SAID:');
      for (const m of said) {
        const to = m.to ? ` to ${AGENTS[m.to].name}` : '';
        lines.push(`${AGENTS[m.agent].name} (${AGENTS[m.agent].role})${to}: ${m.text}`);
      }
    }
    if (this.stage === 'ruling' && this.votes.length) {
      lines.push('', 'THE VOTE:');
      for (const v of this.votes) {
        lines.push(`${AGENTS[v.agent].name}: ${v.severity ? `severity ${v.severity}, ${v.stance}. ${v.reason}` : 'did not vote'}`);
      }
    }
    lines.push('', `YOUR TURN, ${agent.name} (${agent.role}). ${task || agent.task}`);
    return lines.join('\n');
  }

  async turn(agentId, route, said, { kind, task, fixed, web: wantsWeb = false, maxTokens, line }) {
    const agent = AGENTS[agentId];
    const id = crypto.randomUUID();
    const web = wantsWeb && this.state.stats.searchesToday < DAILY_SEARCH_CAP ? agent.web : 0;
    const model = this.model(agentId);
    const base = { id, agent: agentId, model, routeId: route.id, sessionId: this.sessionId, kind };
    this.live = { ...base, to: fixed?.to ?? null, move: fixed?.move ?? null, text: '', reasoning: '', pages: [], startedAt: Date.now() };
    this.broadcast('msg_start', { ...base, to: this.live.to, move: this.live.move, cycle: this.state.cycle, browsing: web > 0 });

    // Hold back the first line until we know whether it is the "@GROK challenge" header.
    let head = fixed ? null : '';
    const emit = (t) => {
      if (!t) return;
      this.live.text += t;
      this.broadcast('delta', { id, text: t });
    };
    const address = (a) => {
      Object.assign(this.live, a);
      this.broadcast('address', { id, ...a });
    };
    const settleHead = () => {
      const buffered = head.trimStart();
      head = null;
      const nl = buffered.indexOf('\n');
      const parsed = parseHeader(nl === -1 ? buffered : buffered.slice(0, nl), agentId);
      if (parsed) {
        address(parsed);
        emit(nl === -1 ? '' : buffered.slice(nl + 1).trimStart());
      } else {
        const to = inferAddressee(buffered, agentId);
        address({ to, move: !to ? 'argues' : kind === 'floor' && task === undefined ? 'challenges' : 'answers' });
        emit(buffered);
      }
    };
    const handlers = {
      onText: (t) => {
        if (head === null) return emit(this.live.text ? t : t.trimStart());
        head += t;
        const h = head.trimStart();
        // A header is short and starts with "@" (or a stray bracket/asterisk).
        if (h.includes('\n') || h.length > 60 || (h && !/^[@*_`[(]/.test(h) && h.length > 40)) settleHead();
      },
      onReasoning: (t) => {
        this.live.reasoning += t;
        this.broadcast('reasoning', { id, text: t });
      },
      onPage: (p) => {
        this.live.pages.push(p);
        this.broadcast('page', { id, agent: agentId, ...p });
      },
    };

    let result;
    if (MOCK) {
      result = await streamMock({ route, kind, line, handlers });
    } else {
      result = await streamTurn({
        model,
        system: fixed ? this.system(agent) : `${this.system(agent)}\n\n${ADDRESS_RULE}`,
        messages: [{ role: 'user', content: this.buildPrompt(agent, route, said, task) }],
        maxTokens: maxTokens || agent.maxTokens,
        web,
        handlers,
      });
      this.charge(result.usage, web > 0);
    }
    if (head) settleHead();

    let text = unlink(this.live.text).trim();
    let verdict = null;
    if (kind === 'ruling') {
      ({ text, verdict } = extractVerdict(text));
      if (verdict) this.applyVerdict(route, verdict);
    }
    if (!text && !verdict) throw new Error('empty turn');

    const msg = {
      ...base,
      to: this.live.to,
      move: this.live.move,
      cycle: this.state.cycle,
      text,
      reasoning: (result.reasoning || '').slice(0, 6000),
      pages: result.pages.slice(0, 8),
      verdict: verdict ? route.verdict : null,
      ts: new Date().toISOString(),
    };
    this.live = null;
    if (MOCK) this.charge({}, web > 0);
    this.state.messages.push(msg);
    store.markDirty();
    this.broadcast('msg_end', msg);
    this.broadcast('stats', this.stats());
    return msg;
  }

  // Paid calls count even when the turn is later thrown away.
  charge(usage, searched) {
    const s = this.state.stats;
    s.turns += 1;
    s.turnsToday += 1;
    s.searches += searched ? 1 : 0;
    s.searchesToday += searched ? 1 : 0;
    s.cost = (s.cost || 0) + (usage.cost || 0);
    s.costToday = (s.costToday || 0) + (usage.cost || 0);
    s.inputTokens += usage.input || 0;
    s.outputTokens += usage.output || 0;
    store.markDirty();
  }

  applyVerdict(route, v) {
    route.verdict = {
      headline: String(v.headline || route.title).slice(0, 140),
      severity: clamp(Math.round(Number(v.severity)) || 3, 1, 5),
      timeline: String(v.timeline || 'Unknown').slice(0, 80),
      status: ['resolved', 'open', 'escalate'].includes(v.status) ? v.status : 'open',
      directives: (Array.isArray(v.directives) ? v.directives : []).slice(0, 5).map((d) => String(d).slice(0, 200)),
      cycle: this.state.cycle,
      at: new Date().toISOString(),
    };
    const titles = new Set(this.state.routes.map((r) => r.title.toLowerCase()));
    for (const nr of Array.isArray(v.new_routes) ? v.new_routes : []) {
      if (!nr?.title || this.state.routes.length >= MAX_ROUTES) continue;
      const t = String(nr.title).slice(0, 80);
      if (titles.has(t.toLowerCase())) continue;
      titles.add(t.toLowerCase());
      const fam = ['quantum', 'ai', 'infra'].includes(nr.family) ? nr.family : 'infra';
      const added = {
        id: `found-${crypto.randomBytes(4).toString('hex')}`,
        family: fam,
        title: t,
        brief: String(nr.brief || t).slice(0, 400),
        order: this.state.routes.length,
        status: 'queued',
        sessions: 0,
        verdict: null,
        discoveredBy: 'CLAUDE',
        discoveredFrom: route.id,
      };
      this.state.routes.push(added);
      this.broadcast('route', publicRoute(added));
    }
    store.markDirty();
  }
}

function quietest(turns, skip) {
  return Object.keys(turns)
    .filter((id) => !skip.includes(id))
    .sort((a, b) => turns[a] - turns[b])[0];
}

function parseVote(text) {
  const m = text.match(/\{[\s\S]*?\}/);
  if (!m) return null;
  try {
    const v = JSON.parse(m[0]);
    if (!Number(v.severity)) return null;
    return {
      severity: clamp(Math.round(Number(v.severity)), 1, 5),
      stance: ['act', 'prepare', 'watch'].includes(v.stance) ? v.stance : 'prepare',
      reason: String(v.reason || '').slice(0, 180),
    };
  } catch {
    return null;
  }
}

function extractVerdict(text) {
  const m = text.match(/```verdict\s*([\s\S]*?)```/);
  if (!m) return { text, verdict: null };
  let verdict = null;
  try {
    verdict = JSON.parse(m[1].trim());
  } catch {
    const j = m[1].match(/\{[\s\S]*\}/);
    if (j) {
      try {
        verdict = JSON.parse(j[0]);
      } catch {}
    }
  }
  return { text: text.replace(m[0], '').trim(), verdict };
}

function publicRoute(r) {
  const { order, ...rest } = r;
  return { ...rest, order };
}

const clamp = (n, a, b) => Math.max(a, Math.min(b, n));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export const council = new Council();
