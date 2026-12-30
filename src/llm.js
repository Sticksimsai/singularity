// Streaming client for OpenRouter's Chat Completions API (no SDK dependency).
// Streams three things to the page: the model's working (reasoning), its words, and the pages it read.
const OR_BASE = process.env.OPENROUTER_BASE || 'https://openrouter.ai/api/v1';
const API_KEY = process.env.OPENROUTER_API_KEY;
const WEB_ENGINE = process.env.WEB_ENGINE || 'exa';
// Thinking counts against max_tokens on most providers, so every call gets room for it.
const THINKING_ROOM = 3000;
const TURN_TIMEOUT_MS = Number(process.env.TURN_TIMEOUT_MS || 180000);
const SITE_URL = process.env.SITE_URL || 'https://github.com/Sticksimsai/singularity';

export const hasKey = () => Boolean(API_KEY);

/**
 * handlers: onText(delta), onReasoning(delta), onPage({url,title,snippet})
 * Returns { text, reasoning, pages, usage: {input, output, cost} }
 */
export async function streamTurn({ model, system, messages, maxTokens, effort = 'low', room = THINKING_ROOM, web, handlers = {}, signal }) {
  const body = {
    model,
    stream: true,
    max_tokens: maxTokens + room,
    messages: [{ role: 'system', content: system }, ...messages],
    usage: { include: true },
  };
  // "effort" is the one reasoning setting OpenRouter maps for every lab.
  if (effort) body.reasoning = { effort };
  if (web > 0) {
    body.tools = [{
      type: 'openrouter:web_search',
      parameters: { engine: WEB_ENGINE, max_results: web, max_uses: 2, max_total_results: web * 2, max_characters: 1500 },
    }];
  }

  const res = await fetch(`${OR_BASE}/chat/completions`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      authorization: `Bearer ${API_KEY}`,
      'HTTP-Referer': SITE_URL,
      'X-Title': 'Singularity',
    },
    body: JSON.stringify(body),
    // A provider that stops sending must not hold the floor forever.
    signal: signal || AbortSignal.timeout(TURN_TIMEOUT_MS),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    const err = new Error(`OpenRouter ${res.status}: ${errText.slice(0, 400)}`);
    err.status = res.status;
    throw err;
  }

  let text = '';
  let reasoningText = '';
  const pages = new Map();
  const usage = { input: 0, output: 0, cost: 0 };
  let usedReasoningField = false;

  const addPage = (c) => {
    const u = c?.url_citation || c;
    if (!u?.url || pages.has(u.url)) return;
    const p = { url: u.url, title: u.title || u.url, snippet: (u.content || '').slice(0, 280) };
    pages.set(u.url, p);
    handlers.onPage?.(p);
  };

  const decoder = new TextDecoder();
  let buf = '';
  for await (const chunk of res.body) {
    buf += decoder.decode(chunk, { stream: true });
    let idx;
    while ((idx = buf.indexOf('\n')) !== -1) {
      const line = buf.slice(0, idx).trim();
      buf = buf.slice(idx + 1);
      if (!line.startsWith('data:')) continue; // skips ": OPENROUTER PROCESSING" keep-alives
      const data = line.slice(5).trim();
      if (data === '[DONE]') continue;
      let ev;
      try {
        ev = JSON.parse(data);
      } catch {
        continue;
      }
      if (ev.error) {
        const err = new Error(`OpenRouter stream error: ${ev.error.message || JSON.stringify(ev.error)}`);
        err.status = ev.error.code;
        throw err;
      }
      const choice = ev.choices?.[0];
      const d = choice?.delta || choice?.message || {};

      if (typeof d.reasoning === 'string' && d.reasoning) {
        usedReasoningField = true;
        reasoningText += d.reasoning;
        handlers.onReasoning?.(d.reasoning);
      } else if (!usedReasoningField && Array.isArray(d.reasoning_details)) {
        for (const r of d.reasoning_details) {
          const t = r.text || r.summary || '';
          if (t) {
            reasoningText += t;
            handlers.onReasoning?.(t);
          }
        }
      }
      if (typeof d.content === 'string' && d.content) {
        text += d.content;
        handlers.onText?.(d.content);
      }
      for (const a of d.annotations || []) addPage(a);
      for (const a of choice?.message?.annotations || []) addPage(a);

      if (ev.usage) {
        usage.input = ev.usage.prompt_tokens || usage.input;
        usage.output = ev.usage.completion_tokens || usage.output;
        if (typeof ev.usage.cost === 'number') usage.cost = ev.usage.cost;
      }
    }
  }

  // Some models write markdown citation links instead of annotations: catch those too.
  for (const m of text.matchAll(/\]\((https?:\/\/[^\s)]+)\)/g)) addPage({ url: m[1], title: m[1] });

  // Citations are shown as pages, so links are taken out of the spoken text.
  text = unlink(text);
  return { text: text.trim(), reasoning: reasoningText.trim(), pages: [...pages.values()], usage };
}

export const unlink = (t) => t.replace(/\s*\(?\[[^\]]*\]\(https?:\/\/[^\s)]+\)\)?/g, (m) => (/^\s*\(/.test(m) ? '' : m.replace(/\[([^\]]*)\]\([^)]*\)/, '$1')));
