import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import * as store from './src/store.js';
import { council, MOCK } from './src/council.js';
import { preview } from './src/preview.js';

const PORT = Number(process.env.PORT || 3000);
const PUBLIC = path.resolve('public');

store.load();

const config = () => ({
  mode: MOCK ? 'demo' : 'live',
  token: {
    symbol: process.env.TOKEN_SYMBOL || '',
    ca: process.env.TOKEN_CA || '',
    buyUrl: process.env.TOKEN_BUY_URL || '',
  },
  links: {
    x: process.env.X_URL || '',
    github: process.env.GITHUB_URL || '',
  },
});

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.mp4': 'video/mp4',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.json': 'application/json',
};

const clients = new Set();
council.on('event', (ev) => {
  const payload = `event: ${ev.type}\ndata: ${JSON.stringify(ev.data)}\n\n`;
  for (const res of clients) res.write(payload);
});
setInterval(() => {
  for (const res of clients) res.write(`: ping\n\n`);
}, 20000).unref();

function json(res, code, data) {
  res.writeHead(code, { 'content-type': 'application/json', 'cache-control': 'no-store' });
  res.end(JSON.stringify(data));
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  const p = url.pathname;

  if (p === '/healthz') return json(res, 200, { ok: true, phase: council.phase });
  if (p === '/api/config') return json(res, 200, config());
  if (p === '/api/state') return json(res, 200, { ...council.snapshot(), config: config() });

  if (p === '/api/stream') {
    res.writeHead(200, {
      'content-type': 'text/event-stream',
      'cache-control': 'no-cache, no-transform',
      connection: 'keep-alive',
      'x-accel-buffering': 'no',
    });
    res.write(`retry: 3000\n\n`);
    clients.add(res);
    council.setViewers(clients.size);
    req.on('close', () => {
      clients.delete(res);
      council.setViewers(clients.size);
    });
    return;
  }

  if (p === '/api/preview') {
    const target = url.searchParams.get('url');
    preview(target)
      .then((d) => {
        res.writeHead(d ? 200 : 400, { 'content-type': 'application/json', 'cache-control': 'public, max-age=86400' });
        res.end(JSON.stringify(d || { error: 'bad url' }));
      })
      .catch(() => json(res, 500, { error: 'preview failed' }));
    return;
  }

  const routeMatch = p.match(/^\/api\/route\/([\w-]+)$/);
  if (routeMatch) {
    const st = store.get();
    const route = st.routes.find((r) => r.id === routeMatch[1]);
    if (!route) return json(res, 404, { error: 'not found' });
    // The latest finished session on this route.
    const all = st.messages.filter((m) => m.routeId === route.id && m.sessionId !== council.live?.sessionId);
    const last = all.findLast((m) => m.kind === 'ruling')?.sessionId ?? all.at(-1)?.sessionId;
    const messages = all.filter((m) => m.sessionId === last).slice(-60);
    return json(res, 200, { route, messages });
  }

  if (p === '/api/points') return json(res, 200, [...store.get().points].reverse());

  if (p === '/api/verdicts') {
    const st = store.get();
    const verdicts = st.routes
      .filter((r) => r.verdict)
      .sort((a, b) => (b.verdict.at || '').localeCompare(a.verdict.at || ''))
      .map((r) => ({ id: r.id, title: r.title, family: r.family, ...r.verdict }));
    return json(res, 200, verdicts);
  }

  // static
  let file = path.join(PUBLIC, decodeURIComponent(p === '/' ? '/index.html' : p));
  if (!file.startsWith(PUBLIC + path.sep)) return json(res, 400, { error: 'bad path' });
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) file = path.join(PUBLIC, 'index.html');
    const ext = path.extname(file);
    res.writeHead(200, {
      'content-type': TYPES[ext] || 'application/octet-stream',
      'cache-control': ext === '.html' ? 'no-cache' : 'public, max-age=3600',
    });
    fs.createReadStream(file).pipe(res);
  });
});

server.listen(PORT, () => {
  console.log(`[singularity] listening on :${PORT} (${MOCK ? 'demo' : 'live'} mode)`);
  council.start();
});

for (const sig of ['SIGTERM', 'SIGINT']) {
  process.on(sig, () => {
    try {
      store.markDirty();
      store.save(true);
    } catch {}
    process.exit(0);
  });
}
