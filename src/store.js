// Simple persistent state: one JSON file in DATA_DIR.
// On Render, attach a persistent disk at DATA_DIR so its history survives deploys.
import fs from 'node:fs';
import path from 'node:path';

// Scripted and live thoughts are kept apart, so scripted lines never end up in the real record.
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
const MAX_THOUGHTS = 5000;

function fresh() {
  return {
    createdAt: new Date().toISOString(),
    thoughts: [], // what the inu has said
    voice: 3,
    themes: 0, // how many subjects it has been through
    // The record of the six, from before they were one. Nothing adds to it any more.
    routes: [],
    messages: [],
    points: [],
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
      for (const k of ['thoughts', 'routes', 'messages', 'points']) state[k] ||= [];
      state.themes ||= 0;
      // Clear out early thoughts that were off the point.
      if (state.voice !== 3) {
        const stale = /\b(end point of ai|the singularity is the)\b/; // models copy what they see, so these go
        const thoughts = state.voice === 2 ? state.thoughts.filter((t) => !stale.test(t.text)) : [];
        const byMind = {};
        for (const t of thoughts) byMind[t.mind] = (byMind[t.mind] || 0) + 1;
        Object.assign(state, { voice: 3, thoughts, stats: { ...state.stats, thoughts: thoughts.length, byMind } });
      }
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
  if (state.thoughts.length > MAX_THOUGHTS) state.thoughts = state.thoughts.slice(-MAX_THOUGHTS);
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
