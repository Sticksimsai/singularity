import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import * as store from './src/store.js';
import { inu, MOCK } from './src/inu.js';
import { market } from './src/market.js';

const PORT = Number(process.env.PORT || 3000);
const PUBLIC = path.resolve('public');

store.load();

const config = () => ({
  token: {
    symbol: process.env.TOKEN_SYMBOL || '',
    ca: process.env.TOKEN_CA || '',
    buyUrl: process.env.TOKEN_BUY_URL || '',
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
const send = (ev) => {
  const payload = `event: ${ev.type}\ndata: ${JSON.stringify(ev.data)}\n\n`;
  for (const res of clients) res.write(payload);
};
inu.on('event', send);
market.on('event', send);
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

  if (p === '/healthz') return json(res, 200, { ok: true, mood: inu.mood });
  if (p === '/api/config') return json(res, 200, config());
  if (p === '/api/state') return json(res, 200, { ...inu.snapshot(), market: market.snapshot(), config: config() });

  if (p === '/api/stream') {
    res.writeHead(200, {
      'content-type': 'text/event-stream',
      'cache-control': 'no-cache, no-transform',
      connection: 'keep-alive',
      'x-accel-buffering': 'no',
    });
    res.write(`retry: 3000\n\n`);
    clients.add(res);
    inu.setViewers(clients.size);
    req.on('close', () => {
      clients.delete(res);
      inu.setViewers(clients.size);
    });
    return;
  }

  // The record of the six, from before they were one.
  if (p === '/api/six') {
    const st = store.get();
    const talk = Map.groupBy(st.messages.filter((m) => m.routeId && m.text), (m) => m.routeId);
    const rulings = st.routes.filter((r) => r.verdict).sort((a, b) => (a.verdict.at || '').localeCompare(b.verdict.at || '')).map((r) => {
      const all = talk.get(r.id) || [];
      const last = all.findLast((m) => m.kind === 'ruling')?.sessionId;
      return { title: r.title, headline: r.verdict.headline, severity: r.verdict.severity, at: r.verdict.at,
        said: all.filter((m) => m.sessionId === last).map(({ agent, to, move, text }) => ({ mind: agent, to, move, text })) };
    });
    return json(res, 200, { points: st.points, rulings });
  }

  // static
  let file = path.join(PUBLIC, decodeURIComponent(p === '/' ? '/index.html' : p));
  if (!file.startsWith(PUBLIC + path.sep)) return json(res, 400, { error: 'bad path' });
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) file = path.join(PUBLIC, 'index.html');
    const ext = path.extname(file);
    // Always checked with the server, so a new version never meets an old stylesheet.
    const tag = `"${st?.isFile() ? `${st.size}-${Math.round(st.mtimeMs)}` : Date.now()}"`;
    if (req.headers['if-none-match'] === tag) return res.writeHead(304).end();
    res.writeHead(200, { 'content-type': TYPES[ext] || 'application/octet-stream', 'cache-control': 'no-cache', etag: tag });
    fs.createReadStream(file).pipe(res);
  });
});

server.listen(PORT, () => {
  console.log(`[singularity] listening on :${PORT} (${MOCK ? 'demo' : 'live'} mode)`);
  inu.start();
  market.start();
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
