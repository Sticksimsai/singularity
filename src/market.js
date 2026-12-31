// Follows the coin once it exists: trades from GeckoTerminal, market cap in between from DEX Screener.
import { EventEmitter } from 'node:events';

const CA = (process.env.TOKEN_CA || '').trim();
const GECKO = process.env.GECKO_BASE || 'https://api.geckoterminal.com/api/v2';
const DEX = process.env.DEX_BASE || 'https://api.dexscreener.com';
const TRADES_MS = Number(process.env.TRADES_MS || 10000);
const PRICE_MS = Number(process.env.PRICE_MS || 3000);
const KEEP = 3000;

class Market extends EventEmitter {
  constructor() {
    super();
    this.setMaxListeners(0);
    this.ticks = []; // { t, m: market cap in USD, v: volume in USD, k: 'buy' | 'sell' | null }
    this.seen = new Set();
    this.supply = 1e9;
    this.pool = null;
    this.poolAt = 0;
  }

  snapshot() {
    return { live: this.ticks.length > 0, ticks: this.ticks.slice(-1500) };
  }

  start() {
    if (!CA) return void this.probe();
    console.log(`[market] following ${CA}`);
    this.loop('trades', TRADES_MS, () => this.trades());
    this.loop('price', PRICE_MS, () => this.price());
  }

  // Before there is a coin, check once that both feeds can be reached from here.
  async probe() {
    const mint = 'pumpCmXqMfrsAkQ5r49WcJnRayYRqmXz6ae8H7H9Dfn';
    for (const url of [`${DEX}/tokens/v1/solana/${mint}`, `${GECKO}/networks/solana/tokens/${mint}/pools?page=1`]) {
      await get(url).then(() => console.log(`[market] ${new URL(url).hostname} answers`), (e) => console.error(`[market] ${e.message}`));
    }
  }

  async loop(name, every, work) {
    let wait = every, down = false;
    for (;;) {
      try {
        await work();
        wait = every;
        if (down) console.log(`[market] ${name}: back`);
        down = false;
      } catch (e) {
        wait = Math.min(wait * 2, 60000);
        if (!down) console.error(`[market] ${name}: ${e.message}`);
        down = true;
      }
      await new Promise((r) => setTimeout(r, wait));
    }
  }

  add(fresh) {
    if (!fresh.length) return;
    this.ticks.push(...fresh);
    this.ticks.sort((a, b) => a.t - b.t);
    if (this.ticks.length > KEEP) this.ticks = this.ticks.slice(-KEEP);
    this.emit('event', { type: 'ticks', data: fresh });
  }

  async price() {
    const pairs = await get(`${DEX}/tokens/v1/solana/${CA}`);
    const p = pairs.filter((x) => x.baseToken?.address === CA).sort((a, b) => (b.volume?.h24 || 0) - (a.volume?.h24 || 0))[0];
    const cap = Number(p?.marketCap || p?.fdv);
    if (!cap) return;
    if (Number(p.priceUsd)) this.supply = cap / Number(p.priceUsd);
    const last = this.ticks.at(-1);
    if (!last || Math.abs(last.m - cap) / cap > 0.0005) this.add([{ t: Date.now(), m: cap, v: 0, k: null }]);
  }

  async trades() {
    // The busiest pool can change, for instance when the coin graduates.
    if (!this.pool || Date.now() - this.poolAt > 120000) {
      const { data = [] } = await get(`${GECKO}/networks/solana/tokens/${CA}/pools?page=1`);
      const best = data.sort((a, b) => Number(b.attributes.volume_usd?.h1 || 0) - Number(a.attributes.volume_usd?.h1 || 0) || Number(b.attributes.reserve_in_usd || 0) - Number(a.attributes.reserve_in_usd || 0))[0];
      if (!best) return;
      this.pool = best.attributes.address;
      this.poolAt = Date.now();
    }
    const { data = [] } = await get(`${GECKO}/networks/solana/pools/${this.pool}/trades`);
    const fresh = [];
    for (const { id, attributes: a } of data) {
      if (this.seen.has(id)) continue;
      this.seen.add(id);
      const price = Number(a.to_token_address === CA ? a.price_to_in_usd : a.price_from_in_usd);
      const t = Date.parse(a.block_timestamp);
      if (price > 0 && t) fresh.push({ t, m: price * this.supply, v: Number(a.volume_in_usd) || 0, k: a.kind });
    }
    if (this.seen.size > 20000) this.seen = new Set([...this.seen].slice(-5000));
    this.add(fresh.reverse());
  }
}

async function get(url) {
  const res = await fetch(url, { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(12000) });
  if (!res.ok) throw new Error(`${new URL(url).hostname} ${res.status}`);
  return res.json();
}

export const market = new Market();
