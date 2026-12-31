// The six models that take turns thinking for the inu, through OpenRouter.
// Each lists its models in order of preference; the first one OpenRouter still offers is used.
// Override one with MIND_<ID>_MODEL.
const OR_BASE = process.env.OPENROUTER_BASE || 'https://openrouter.ai/api/v1';

export const MINDS = {
  GEMINI: { id: 'GEMINI', name: 'gemini', web: 4, models: ['google/gemini-3.8-flash', 'google/gemini-helium'] },
  GROK: { id: 'GROK', name: 'grok', web: 3, models: ['x-ai/grok-4.3', 'x-ai/grok-4.7'] },
  GPT: { id: 'GPT', name: 'chatgpt', web: 3, models: ['openai/gpt-6-luna', 'openai/gpt-6.1-terra'] },
  DEEPSEEK: { id: 'DEEPSEEK', name: 'deepseek', web: 0, models: ['deepseek/deepseek-v4.1-flash-1214', 'deepseek/deepseek-v4-flash-0731'] },
  QWEN: { id: 'QWEN', name: 'qwen', web: 0, models: ['qwen/qwen3.8-flash', 'qwen/qwen4-35b-a3b'] },
  CLAUDE: { id: 'CLAUDE', name: 'claude', web: 0, models: ['anthropic/claude-haiku-5.5', 'anthropic/claude-sonnet-5.6'] },
};
export const ORDER = Object.keys(MINDS);

export async function resolveMinds() {
  let listed = null;
  try {
    const res = await fetch(`${OR_BASE}/models`, { signal: AbortSignal.timeout(15000) });
    if (res.ok) listed = new Set(((await res.json()).data || []).map((m) => m.id));
  } catch (e) {
    console.warn('[minds] could not list OpenRouter models, using the preferred ones unchecked:', e.message);
  }
  const out = {};
  for (const m of Object.values(MINDS)) {
    const ok = listed?.size ? m.models.filter((id) => listed.has(id)) : m.models;
    const pinned = process.env[`MIND_${m.id}_MODEL`];
    out[m.id] = [...new Set([...(pinned ? [pinned] : []), ...(ok.length ? ok : m.models)])];
  }
  console.log('[minds]', Object.values(out).map((l) => l[0]).join(', '));
  return out;
}
