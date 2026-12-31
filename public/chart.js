// Candles of market cap, volume underneath, and a mark for every thought the inu had on the way.
const INK = '#f2f2f2', DOWN = '#6a6a6a', LOW = '#767676', LINE = '#2b2b2b', HOT = '#6fb1f5';
const FONT = '11px "DejaVu Sans Mono", ui-monospace, Menlo, Consolas, monospace';

function candles(ticks, span) {
  const out = [];
  for (const { t, m, v, k } of ticks) {
    const at = Math.floor(t / 1000 / span) * span * 1000;
    let c = out.at(-1);
    if (!c || c.at !== at) out.push((c = { at, o: c ? c.c : m, h: m, l: m, c: m, v: 0, b: 0 }));
    c.h = Math.max(c.h, m, c.o); c.l = Math.min(c.l, m, c.o); c.c = m; c.v += v;
    if (k === 'buy') c.b += v;
  }
  return out;
}

export function drawChart(canvas, { ticks, span, thoughts, short }) {
  const dpr = Math.min(devicePixelRatio || 1, 2), W = canvas.clientWidth, H = canvas.clientHeight;
  if (!W) return;
  canvas.width = W * dpr; canvas.height = H * dpr;
  const x = canvas.getContext('2d');
  x.scale(dpr, dpr);
  x.font = FONT;
  x.textBaseline = 'middle';

  if (!ticks.length) {
    x.strokeStyle = LINE;
    x.setLineDash([2, 5]);
    x.beginPath(); x.moveTo(0, H * 0.45); x.lineTo(W, H * 0.45); x.stroke();
    x.fillStyle = LOW;
    const t = 'the chart starts with the first trade';
    x.fillStyle = '#000'; x.fillRect(W / 2 - x.measureText(t).width / 2 - 12, H * 0.45 - 10, x.measureText(t).width + 24, 20);
    x.fillStyle = LOW; x.textAlign = 'center'; x.fillText(t, W / 2, H * 0.45);
    return;
  }

  const slot = 9, right = 66, volH = H * 0.24, foot = 20, noteH = 54;
  const all = candles(ticks, span).slice(-Math.floor((W - right) / slot));
  const top = 14, bottom = H - foot - volH - noteH;
  const hi = Math.max(...all.map((c) => c.h)), lo = Math.min(...all.map((c) => c.l));
  const pad = (hi - lo || hi * 0.02) * 0.06;
  const y = (m) => top + ((hi + pad - m) / (hi - lo + 2 * pad || 1)) * (bottom - top);
  const cx = (i) => i * slot + slot / 2;
  const base = H - foot, maxV = Math.max(...all.map((c) => c.v), 1);

  all.forEach((c, i) => {
    const up = c.c >= c.o;
    x.fillStyle = up ? INK : DOWN;
    x.fillRect(cx(i) - 0.5, y(c.h), 1, Math.max(1, y(c.l) - y(c.h)));
    x.fillRect(cx(i) - 3, y(Math.max(c.o, c.c)), 6, Math.max(1.5, Math.abs(y(c.o) - y(c.c))));
    const v = (c.v / maxV) * (volH - 8), b = (c.b / maxV) * (volH - 8);
    x.fillStyle = '#333';
    x.fillRect(cx(i) - 3, base - Math.max(1, v), 6, Math.max(1, v));
    x.fillStyle = HOT;
    if (b) x.fillRect(cx(i) - 3, base - Math.max(1, b), 6, Math.max(1, b));
  });

  // Thoughts sit under the candle they happened in. Labels go where there is room.
  const rows = [Infinity, Infinity, Infinity];
  let lastDot = Infinity;
  for (const t of [...thoughts].reverse()) {
    const at = Date.parse(t.ts);
    if (at < all[0].at) break;
    let i = all.length - 1;
    while (i > 0 && all[i].at > at) i--;
    const px = cx(i);
    if (px === lastDot) continue;
    lastDot = px;
    const label = `thought about ${t.theme}`, w = x.measureText(label).width;
    // To the right of the dot, or to its left when the edge is near.
    const flip = px + w + 14 > W;
    const from = flip ? px - w - 12 : px - 5, to = flip ? px + 6 : px + w + 16;
    const r = rows.findIndex((free) => to < free && from >= 0);
    if (r < 0) continue;
    rows[r] = from;
    const ny = bottom + 14 + r * 16;
    x.strokeStyle = '#444';
    x.setLineDash([1, 3]);
    x.beginPath(); x.moveTo(px, y(all[i].l) + 4); x.lineTo(px, ny - 5); x.stroke();
    x.setLineDash([]);
    x.fillStyle = INK;
    x.beginPath(); x.arc(px, ny, 3, 0, 7); x.fill();
    x.textAlign = flip ? 'right' : 'left';
    x.fillText(label, flip ? px - 9 : px + 9, ny);
  }

  x.textAlign = 'left';
  x.fillStyle = INK;
  const last = all.at(-1);
  x.fillText(short(last.c), Math.min(cx(all.length - 1) + 12, W - right + 6), y(last.c));

  x.fillStyle = LOW;
  x.textAlign = 'center';
  const every = Math.max(1, Math.ceil(110 / slot));
  for (let i = Math.floor(every / 2); i < all.length; i += every) x.fillText(new Date(all[i].at).toLocaleTimeString('en-GB'), cx(i), H - 7);
}
