// Decide which models may hold each seat, best first.
// SEAT_<ID>_MODEL wins; then the seat's preferred models that OpenRouter still lists;
// then the newest general model from the same lab that is not priced out of reach.
import { AGENTS } from './agents.js';

const OR_BASE = process.env.OPENROUTER_BASE || 'https://openrouter.ai/api/v1';
const MAX_IN = Number(process.env.MAX_PROMPT_USD || 12); // per million tokens
const MAX_OUT = Number(process.env.MAX_COMPLETION_USD || 60);

export async function resolveSeats() {
  let list = [];
  try {
    const res = await fetch(`${OR_BASE}/models`, { signal: AbortSignal.timeout(15000) });
    if (res.ok) list = (await res.json()).data || [];
  } catch (e) {
    console.warn('[models] could not list OpenRouter models, using the preferred ones unchecked:', e.message);
  }
  const listed = new Set(list.map((m) => m.id));

  const seats = {};
  const chat = {};
  for (const a of Object.values(AGENTS)) {
    const small = list.length ? a.chat.filter((id) => listed.has(id)) : a.chat;
    const preferred = list.length ? a.models.filter((id) => listed.has(id)) : a.models;
    const others = list
      .filter((m) => m.id.startsWith(a.match.prefix) && !m.id.includes(':') && a.match.include.test(m.id) && !a.match.exclude.test(m.id))
      .filter((m) => Number(m.pricing?.prompt) * 1e6 <= MAX_IN && Number(m.pricing?.completion) * 1e6 <= MAX_OUT)
      .sort((p, q) => (q.created || 0) - (p.created || 0))
      .map((m) => m.id);
    const pinned = process.env[`SEAT_${a.id}_MODEL`];
    const all = [...new Set([...(pinned ? [pinned] : []), ...preferred, ...others.slice(0, 2)])];
    seats[a.id] = all.length ? all : a.models;
    chat[a.id] = [...new Set([...(process.env[`CHAT_${a.id}_MODEL`] ? [process.env[`CHAT_${a.id}_MODEL`]] : []), ...(small.length ? small : seats[a.id])])];
  }
  console.log('[models] seats:', Object.fromEntries(Object.entries(seats).map(([k, v]) => [k, `${v[0]} / ${chat[k][0]}`])));
  return { seats, chat };
}
