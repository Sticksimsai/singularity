// The council engine: runs forever, one route at a time, one agent turn at a time.
import { EventEmitter } from 'node:events';
import crypto from 'node:crypto';
import { AGENTS, SEQUENCE, SEAT_ORDER, COUNCIL_RULES } from './agents.js';
import { resolveSeats } from './models.js';
import * as store from './store.js';
import { streamTurn, hasKey } from './llm.js';
import { streamMock } from './mock.js';

const env = (k, d) => (process.env[k] != null && process.env[k] !== '' ? process.env[k] : d);
const TURN_GAP_MS = Number(env('TURN_GAP_MS', 12000));
const ROUTE_GAP_MS = Number(env('ROUTE_GAP_MS', 45000));
const DAILY_TURN_CAP = Number(env('DAILY_TURN_CAP', 500));
const DAILY_SEARCH_CAP = Number(env('DAILY_SEARCH_CAP', 300));
const DAILY_USD_CAP = Number(env('DAILY_USD_CAP', 10));
const MAX_ROUTES = 80;

export const MOCK = env('MOCK', '') === '1' || !hasKey();

class Council extends EventEmitter {
  constructor() {
    super();
    this.setMaxListeners(0);
    this.phase = 'starting'; // starting | live | interlude | resting | error
    this.live = null; // { routeId, agent, msgId, text, searches, sources, startedAt }
    this.routeId = null;
    this.models = {};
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
    };
  }

  snapshot() {
    return {
      mode: MOCK ? 'demo' : 'live',
      phase: this.phase,
      routeId: this.routeId,
      live: this.live,
      routes: this.state.routes.map(publicRoute),
      messages: this.state.messages.slice(-80),
      stats: this.stats(),
      seats: this.seats(),
    };
  }

  seats() {
    return SEAT_ORDER.map((id) => {
      const a = AGENTS[id];
      return { id, name: a.name, vendor: a.vendor, role: a.role, color: a.color, model: this.models[id] || a.fallback, browses: a.web > 0 };
    });
  }

  broadcast(type, data) {
    this.emit('event', { type, data });
  }

  setPhase(p, extra = {}) {
    this.phase = p;
    this.broadcast('phase', { phase: p, routeId: this.routeId, ...extra });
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
    this.models = MOCK ? Object.fromEntries(SEAT_ORDER.map((id) => [id, AGENTS[id].fallback])) : await resolveSeats();
    if (MOCK) resolveSeats().then((m) => { this.models = m; this.broadcast('seats', this.seats()); }).catch(() => {});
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
        this.setPhase('interlude');
        await sleep(MOCK ? 8000 : ROUTE_GAP_MS);
      } catch (e) {
        console.error('[council] loop error:', e.message);
        this.setPhase('error', { message: 'Signal lost. The council will reconvene shortly.' });
        await sleep(e.status === 429 ? 120000 : 60000);
      }
    }
  }

  async runRoute(route) {
    this.routeId = route.id;
    route.status = 'live';
    store.markDirty();
    this.broadcast('route', publicRoute(route));
    this.setPhase('live');

    const transcript = [];
    const seen = {};
    for (const agentId of SEQUENCE) {
      const nth = seen[agentId] || 0;
      seen[agentId] = nth + 1;
      let msg;
      for (let attempt = 0; ; attempt++) {
        try {
          msg = await this.turn(agentId, route, transcript, nth);
          break;
        } catch (e) {
          this.live = null;
          console.error(`[council] ${agentId} turn failed (attempt ${attempt + 1}):`, e.message);
          if (attempt >= 2 || e.status === 401 || e.status === 403) {
            route.status = route.verdict ? 'judged' : 'queued';
            throw e;
          }
          this.setPhase('error', { message: 'Signal lost. Retrying.' });
          await sleep(30000 * (attempt + 1));
          this.setPhase('live');
        }
      }
      transcript.push(msg);
      if (agentId !== 'CLAUDE') await sleep(MOCK ? 2500 : TURN_GAP_MS);
    }

    route.sessions += 1;
    route.status = 'judged';
    route.lastCycle = this.state.cycle;
    store.markDirty();
    this.broadcast('route', publicRoute(route));
  }

  buildPrompt(agent, route, transcript) {
    const lines = [];
    lines.push(`ROUTE: ${route.title} (${route.family})`);
    lines.push(`BRIEF: ${route.brief}`);
    if (route.verdict && route.lastCycle) {
      lines.push(
        `PREVIOUS VERDICT (cycle ${route.lastCycle}): ${route.verdict.headline}. Directives: ${(route.verdict.directives || []).join('; ')}. This is a re-examination: focus on what has changed since.`
      );
    }
    lines.push(`COUNCIL CYCLE: ${this.state.cycle}. TODAY: ${new Date().toISOString().slice(0, 10)}.`);
    if (transcript.length) {
      lines.push('');
      lines.push('DEBATE SO FAR ON THIS ROUTE:');
      for (const m of transcript) lines.push(`${AGENTS[m.agent]?.name || m.agent} (${AGENTS[m.agent]?.role || ''}): ${m.text}`);
    }
    lines.push('');
    lines.push(`YOUR TURN — ${agent.name} (${agent.role}). ${agent.task}`);
    return lines.join('\n');
  }

  async turn(agentId, route, transcript, nth) {
    const agent = AGENTS[agentId];
    const id = crypto.randomUUID();
    const web = this.state.stats.searchesToday < DAILY_SEARCH_CAP ? agent.web : 0;
    const model = this.models[agentId] || agent.fallback;
    this.live = { id, agent: agentId, model, routeId: route.id, text: '', reasoning: '', pages: [], startedAt: Date.now() };
    this.broadcast('msg_start', { id, agent: agentId, model, routeId: route.id, cycle: this.state.cycle, browsing: web > 0 });

    const handlers = {
      onText: (t) => {
        this.live.text += t;
        this.broadcast('delta', { id, text: t });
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
      result = await streamMock({ agentId, route, nth, handlers });
    } else {
      result = await streamTurn({
        model,
        system: `${COUNCIL_RULES}\n\nYour seat: ${agent.name} (${agent.role}).\n${agent.persona}`,
        messages: [{ role: 'user', content: this.buildPrompt(agent, route, transcript) }],
        maxTokens: agent.maxTokens,
        reasoning: agent.reasoning,
        web,
        handlers,
      });
    }

    let text = result.text;
    let verdict = null;
    if (agentId === 'CLAUDE') {
      ({ text, verdict } = extractVerdict(text));
      if (verdict) this.applyVerdict(route, verdict);
    }

    const msg = {
      id,
      agent: agentId,
      model,
      routeId: route.id,
      cycle: this.state.cycle,
      text,
      reasoning: (result.reasoning || '').slice(0, 6000),
      pages: result.pages.slice(0, 8),
      verdict,
      ts: new Date().toISOString(),
    };
    this.live = null;

    const s = this.state.stats;
    s.turns += 1;
    s.turnsToday += 1;
    s.searches += web > 0 ? 1 : 0;
    s.searchesToday += web > 0 ? 1 : 0;
    s.cost = (s.cost || 0) + (result.usage.cost || 0);
    s.costToday = (s.costToday || 0) + (result.usage.cost || 0);
    s.inputTokens += result.usage.input || 0;
    s.outputTokens += result.usage.output || 0;
    this.state.messages.push(msg);
    store.markDirty();

    this.broadcast('msg_end', msg);
    this.broadcast('stats', this.stats());
    return msg;
  }

  applyVerdict(route, v) {
    route.verdict = {
      headline: String(v.headline || route.title).slice(0, 140),
      severity: clamp(Number(v.severity) || 3, 1, 5),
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
