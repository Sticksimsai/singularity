// Fetches a page's title, description and preview image so each agent's browser pane
// can show what it is reading. Guards against fetching private-network addresses.
import dns from 'node:dns/promises';
import net from 'node:net';

const cache = new Map();
const MAX_CACHE = 500;

function isPrivate(ip) {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split('.').map(Number);
    return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
  }
  const l = ip.toLowerCase();
  return l === '::1' || l === '::' || l.startsWith('fc') || l.startsWith('fd') || l.startsWith('fe80') || l.startsWith('::ffff:');
}

const pick = (html, re) => {
  const m = html.match(re);
  return m ? decode(m[1].trim()) : '';
};
const decode = (s) =>
  s.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;|&#x27;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').slice(0, 300);

function meta(html, prop) {
  return (
    pick(html, new RegExp(`<meta[^>]+(?:property|name)=["']${prop}["'][^>]*content=["']([^"']+)["']`, 'i')) ||
    pick(html, new RegExp(`<meta[^>]+content=["']([^"']+)["'][^>]*(?:property|name)=["']${prop}["']`, 'i'))
  );
}

export async function preview(raw) {
  let url;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (!/^https?:$/.test(url.protocol)) return null;
  if (cache.has(url.href)) return cache.get(url.href);

  const out = { url: url.href, host: url.hostname.replace(/^www\./, ''), title: '', description: '', image: '' };
  try {
    // Follow up to 3 redirects by hand so every hop is checked against private addresses.
    let target = url;
    let res;
    for (let hop = 0; hop < 4; hop++) {
      const { address } = await dns.lookup(target.hostname);
      if (isPrivate(address)) throw new Error('private address');
      res = await fetch(target.href, {
        redirect: 'manual',
        signal: AbortSignal.timeout(5000),
        headers: { 'user-agent': 'Mozilla/5.0 (compatible; SingularityCouncil/1.0)', accept: 'text/html' },
      });
      const loc = res.status >= 300 && res.status < 400 && res.headers.get('location');
      if (!loc) break;
      target = new URL(loc, target);
      if (!/^https?:$/.test(target.protocol)) throw new Error('bad redirect');
    }
    if (res.ok && (res.headers.get('content-type') || '').includes('html')) {
      // Read at most ~250 KB.
      let html = '';
      const dec = new TextDecoder();
      for await (const c of res.body) {
        html += dec.decode(c, { stream: true });
        if (html.length > 250000 || /<\/head>/i.test(html)) break;
      }
      out.title = meta(html, 'og:title') || pick(html, /<title[^>]*>([^<]+)<\/title>/i);
      out.description = meta(html, 'og:description') || meta(html, 'description');
      let img = meta(html, 'og:image') || meta(html, 'twitter:image');
      if (img) {
        try {
          img = new URL(img, target).href;
          if (img.startsWith('https://')) out.image = img;
        } catch {}
      }
    }
  } catch {
    // Leave fields empty; the pane still shows the address and the agent's snippet.
  }
  if (cache.size > MAX_CACHE) cache.delete(cache.keys().next().value);
  cache.set(url.href, out);
  return out;
}
