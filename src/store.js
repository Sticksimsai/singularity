// Simple persistent state: one JSON file in DATA_DIR.
// On Render, attach a persistent disk at DATA_DIR so the council's history survives deploys.
import fs from 'node:fs';
import path from 'node:path';
import { SEED_ROUTES } from './agenda.js';

// Demo and live sessions are kept apart, so scripted lines never end up in the real record.
const DEMO = process.env.MOCK === '1' || !process.env.OPENROUTER_API_KEY;
const MODE = DEMO ? 'demo' : 'live';
let DATA_DIR = path.join(process.env.DATA_DIR || path.resolve('data'), MODE);
try {
  fs.mkdirSync(DATA_DIR, { recursive: true });
} catch (e) {
  DATA_DIR = path.join(path.resolve('data'), MODE);
  console.error(`[store] NO DISK: ${e.message}. Using ${DATA_DIR}, which is wiped on every deploy.`);
}
const FILE = path.join(DATA_DIR, 'state.json');
const MAX_MESSAGES = 4000;

function fresh() {
  return {
    createdAt: new Date().toISOString(),
    cycle: 1,
    routes: SEED_ROUTES.map((r, i) => ({ ...r, order: i, status: 'queued', sessions: 0, verdict: null })),
    messages: [],
    sincePoint: [], // ids of routes ruled on since the six last spoke as one
    finds: [], // what the room has already come across, so it keeps looking elsewhere
    points: [], // what they said when they did
    stats: {
      turns: 0,
      searches: 0,
      inputTokens: 0,
      outputTokens: 0,
      day: today(),
      turnsToday: 0,
      searchesToday: 0,
    },
  };
}

export function today() {
  return new Date().toISOString().slice(0, 10);
}

let state;
let dirty = false;

export function load() {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    if (fs.existsSync(FILE)) {
      state = JSON.parse(fs.readFileSync(FILE, 'utf8'));
      // Add any new seed routes shipped in code since the state was created.
      const ids = new Set(state.routes.map((r) => r.id));
      for (const r of SEED_ROUTES) {
        if (!ids.has(r.id)) state.routes.push({ ...r, order: state.routes.length, status: 'queued', sessions: 0, verdict: null });
      }
      state.sincePoint ||= [];
      state.points ||= [];
      state.finds ||= [];
      // A route left "live" by a crash or redeploy goes back to the queue.
      for (const r of state.routes) if (r.status === 'live') r.status = r.verdict ? 'judged' : 'queued';
      return state;
    }
  } catch (e) {
    console.error('[store] could not read state, starting fresh:', e.message);
  }
  state = fresh();
  save(true);
  return state;
}

export function get() {
  return state;
}

export function markDirty() {
  dirty = true;
}

export function save(force = false) {
  if (!dirty && !force) return;
  if (state.messages.length > MAX_MESSAGES) state.messages = state.messages.slice(-MAX_MESSAGES);
  const tmp = FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(state));
  fs.renameSync(tmp, FILE);
  dirty = false;
}

setInterval(() => {
  try {
    save();
  } catch (e) {
    console.error('[store] save failed:', e.message);
  }
}, 5000).unref();
