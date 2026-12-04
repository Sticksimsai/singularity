// Resolve each seat to a concrete OpenRouter model id.
// Order of precedence: SEAT_<ID>_MODEL env var, newest matching flagship on OpenRouter, built-in fallback.
import { AGENTS } from './agents.js';

const OR_BASE = process.env.OPENROUTER_BASE || 'https://openrouter.ai/api/v1';

export async function resolveSeats() {
  let list = [];
  try {
    const res = await fetch(`${OR_BASE}/models`, { signal: AbortSignal.timeout(15000) });
    if (res.ok) list = (await res.json()).data || [];
  } catch (e) {
    console.warn('[models] could not list OpenRouter models, using fallbacks:', e.message);
  }

  const resolved = {};
  for (const a of Object.values(AGENTS)) {
    const override = process.env[`SEAT_${a.id}_MODEL`];
    if (override) {
      resolved[a.id] = override;
      continue;
    }
    const m = a.match;
    const candidates = list
      .filter((x) => x.id.startsWith(m.prefix) && !x.id.includes(':') && m.include.test(x.id) && !m.exclude.test(x.id));
    // Prefer models that expose reasoning, then newest.
    candidates.sort((p, q) => {
      const pr = (p.supported_parameters || []).includes('reasoning') ? 1 : 0;
      const qr = (q.supported_parameters || []).includes('reasoning') ? 1 : 0;
      if (pr !== qr) return qr - pr;
      const pp = /preview/i.test(p.id) ? 1 : 0;
      const qp = /preview/i.test(q.id) ? 1 : 0;
      if (pp !== qp) return pp - qp;
      return (q.created || 0) - (p.created || 0);
    });
    resolved[a.id] = candidates[0]?.id || a.fallback;
  }
  console.log('[models] seats:', resolved);
  return resolved;
}
