// Minimal streaming client for the Claude Messages API (no SDK dependency).
const API_BASE = process.env.COUNCIL_API_BASE || 'https://api.anthropic.com';
const API_KEY = process.env.ANTHROPIC_API_KEY;

export const hasKey = () => Boolean(API_KEY);

/**
 * Stream one model turn.
 * handlers: onText(delta), onSearch(query), onSource({url,title}), signal
 * Returns { text, sources, usage, searches }
 */
export async function streamTurn({ model, system, messages, maxTokens, web, handlers = {}, signal }) {
  const body = {
    model,
    max_tokens: maxTokens,
    system,
    messages,
    stream: true,
  };
  if (web) {
    body.tools = [
      {
        type: 'web_search_20250305',
        name: 'web_search',
        max_uses: Number(process.env.SEARCHES_PER_SCOUT || 4),
      },
    ];
  }

  const res = await fetch(`${API_BASE}/v1/messages`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-api-key': API_KEY,
      'anthropic-version': '2023-06-01',
    },
    body: JSON.stringify(body),
    signal,
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    const err = new Error(`API ${res.status}: ${errText.slice(0, 400)}`);
    err.status = res.status;
    throw err;
  }

  const blocks = {}; // index -> {type, json}
  let text = '';
  const sources = new Map();
  const usage = { input: 0, output: 0 };
  let searches = 0;

  const addSource = (url, title) => {
    if (!url || sources.has(url)) return;
    const s = { url, title: title || url };
    sources.set(url, s);
    handlers.onSource?.(s);
  };

  const decoder = new TextDecoder();
  let buf = '';
  for await (const chunk of res.body) {
    buf += decoder.decode(chunk, { stream: true });
    let idx;
    while ((idx = buf.indexOf('\n\n')) !== -1) {
      const raw = buf.slice(0, idx);
      buf = buf.slice(idx + 2);
      const dataLine = raw.split('\n').find((l) => l.startsWith('data:'));
      if (!dataLine) continue;
      let ev;
      try {
        ev = JSON.parse(dataLine.slice(5).trim());
      } catch {
        continue;
      }
      switch (ev.type) {
        case 'message_start':
          usage.input += ev.message?.usage?.input_tokens || 0;
          usage.output += ev.message?.usage?.output_tokens || 0;
          break;
        case 'content_block_start': {
          const b = ev.content_block;
          blocks[ev.index] = { type: b.type, json: '' };
          if (b.type === 'web_search_tool_result' && Array.isArray(b.content)) {
            for (const r of b.content) if (r.type === 'web_search_result') addSource(r.url, r.title);
          }
          if (b.type === 'text' && Array.isArray(b.citations)) {
            for (const c of b.citations) addSource(c.url, c.title);
          }
          break;
        }
        case 'content_block_delta': {
          const d = ev.delta;
          if (d.type === 'text_delta') {
            text += d.text;
            handlers.onText?.(d.text);
          } else if (d.type === 'input_json_delta') {
            if (blocks[ev.index]) blocks[ev.index].json += d.partial_json;
          } else if (d.type === 'citations_delta' && d.citation) {
            addSource(d.citation.url, d.citation.title);
          }
          break;
        }
        case 'content_block_stop': {
          const b = blocks[ev.index];
          if (b?.type === 'server_tool_use') {
            searches++;
            try {
              const q = JSON.parse(b.json || '{}').query;
              if (q) handlers.onSearch?.(q);
            } catch {}
          }
          break;
        }
        case 'message_delta':
          usage.output = ev.usage?.output_tokens ?? usage.output;
          if (ev.usage?.input_tokens) usage.input = ev.usage.input_tokens;
          if (ev.usage?.server_tool_use?.web_search_requests != null) searches = ev.usage.server_tool_use.web_search_requests;
          break;
        case 'error':
          throw new Error(`API stream error: ${ev.error?.message || 'unknown'}`);
      }
    }
  }

  return { text: text.trim(), sources: [...sources.values()], usage, searches };
}
