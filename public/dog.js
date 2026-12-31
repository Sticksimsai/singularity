// Brings the inu to life: the head floats and tilts, the clouds drift, the eyes look and blink,
// the muzzle moves while it talks. Everything is made of the characters in art.js.
import { ART } from './art.js';

const RAMP = " ':-=+*coxO#%@";
const COLS = 150, ROWS = 69, TOP = RAMP.length - 1;
const CW = 12, CH = 24; // the size it is drawn at before scaling down
const GREY = [0, 78, 88, 100, 112, 126, 142, 160, 178, 196, 214, 230, 244, 255];

const BASE = new Uint8Array(COLS * ROWS);
ART.forEach((row, r) => { for (let c = 0; c < row.length; c++) BASE[r * COLS + c] = Math.max(0, RAMP.indexOf(row[c])); });

// The outline of the head; what is outside it is cloud.
const HEAD = [[46.5, 1], [53, 1.5], [62, 7], [70, 12], [100, 12], [104, 12.5], [112, 5], [117, 3], [123, 4.5], [127, 9], [128, 19], [131, 24], [139, 33], [142, 38], [137, 47], [125, 54], [112, 59], [100, 62.5], [77, 64], [74, 56], [60, 57], [36, 56], [37, 50], [40, 48], [32, 36], [33, 32], [41, 23], [46, 18], [46, 6]];
const inside = (x, y) => {
  let on = false;
  for (let i = 0, j = HEAD.length - 1; i < HEAD.length; j = i++) {
    const [xi, yi] = HEAD[i], [xj, yj] = HEAD[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) on = !on;
  }
  return on;
};
const MASK = new Uint8Array(COLS * ROWS);
for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) MASK[r * COLS + c] = inside(c + 0.5, r + 0.5) || (c > 103 && r < 21) ? 1 : 0; // the cloud behind the right ear moves with the head

// Centre, reach of the socket, and reach of the blue.
const EYES = [{ x: 48, y: 33, rx: 6, ry: 3.6, bx: 4.6, by: 2 }, { x: 91.5, y: 34, rx: 12.5, ry: 4.8, bx: 5.4, by: 2.8 }];
const within = (e, c, r, a, b) => ((c - e.x) / a) ** 2 + ((r - e.y) / b) ** 2 <= 1;
const hash = (n) => { const s = Math.sin(n * 127.1) * 43758.5453; return s - Math.floor(s); };

const sheet = document.createElement('canvas'); // every character in grey and in blue
sheet.width = CW * RAMP.length;
sheet.height = CH * 2;
{
  const x = sheet.getContext('2d');
  x.font = 'bold 20px "Liberation Mono", "DejaVu Sans Mono", Menlo, Consolas, "Courier New", monospace';
  x.textBaseline = 'middle';
  x.textAlign = 'center';
  for (let i = 1; i < RAMP.length; i++) {
    const g = GREY[i];
    x.fillStyle = `rgb(${g},${g},${g})`;
    x.fillText(RAMP[i], (i + 0.5) * CW, CH / 2);
    x.fillStyle = `rgb(${Math.round(g * 0.5)},${Math.round(60 + g * 0.55)},${Math.min(255, Math.round(120 + g * 0.55))})`;
    x.fillText(RAMP[i], (i + 0.5) * CW, CH * 1.5);
  }
}
const layer = () => Object.assign(document.createElement('canvas'), { width: COLS * CW, height: ROWS * CH });

export function wakeDog(canvas, mood) {
  const ctx = canvas.getContext('2d');
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  const sky = [layer(), layer()]; // left and right clouds move apart
  const face = layer();
  const fx = face.getContext('2d');
  sky.forEach((l, side) => {
    const x = l.getContext('2d');
    for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
      const i = r * COLS + c;
      if (BASE[i] && !MASK[i] && (c > 75 ? 1 : 0) === side) x.drawImage(sheet, BASE[i] * CW, 0, CW, CH, c * CW, r * CH, CW, CH);
    }
  });

  let look = 0, lookTo = 0, nextLook = 0, lid = 0, nextBlink = 2500, open = 0, seen = true, last = 0;

  function drawFace(t) {
    fx.clearRect(0, 0, face.width, face.height);
    const flick = Math.floor(t / 140);
    const twitch = t % 9000 < 260 ? 1.6 : 0;
    const shift = Math.round(look);
    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        let sr = r, sc = c;
        // The muzzle opens downwards from under the eyes.
        if (c > 33 && c < 70 && r > 45) sr = Math.round(45 + (r - 45) / (1 + open * 0.3 * Math.min(1, (70 - c) / 8)));
        if (twitch && r < 17 && c < 66) sc = Math.round(c - ((17 - r) / 17) * twitch * 2);
        const i = sr * COLS + sc;
        if (!MASK[i]) continue;
        let v = BASE[i], blue = 0;
        for (const e of EYES) {
          if (!within(e, sc, sr, e.rx, e.ry)) continue;
          const from = sc - shift;
          if (within(e, from, sr, e.bx, e.by)) { v = BASE[sr * COLS + from]; blue = 1; }
          else if (shift && within(e, sc, sr, e.bx, e.by)) v = 1;
          // The lids close on the middle of the eye.
          const off = Math.abs(sr - e.y) / e.ry;
          if (off > 1 - lid) { v = lid > 0.9 && Math.abs(sr - e.y) < 0.6 ? 2 : 7; blue = 0; }
        }
        if (!v) continue;
        const n = hash(i + flick * 7.3);
        if (n > 0.94) v = Math.min(TOP, v + 1);
        else if (n < 0.05) v = Math.max(1, v - 1);
        fx.drawImage(sheet, v * CW, blue * CH, CW, CH, c * CW, r * CH, CW, CH);
      }
    }
    // An open mouth, under the nose.
    if (open > 0.15) {
      const y = 56.5 + open * 1.6, h = 0.7 + open * 2;
      for (let r = 55; r < 63; r++) for (let c = 40; c < 60; c++) {
        const d = ((c + 0.5 - 49) / (6.5 + open)) ** 2 + ((r + 0.5 - y) / h) ** 2;
        if (d > 1.35) continue;
        fx.clearRect(c * CW, r * CH, CW, CH);
        if (d > 0.62) fx.drawImage(sheet, (r + 0.5 > y ? 6 : 4) * CW, 0, CW, CH, c * CW, r * CH, CW, CH);
      }
    }
  }

  function frame(t) {
    requestAnimationFrame(frame);
    if (!seen || t - last < 66) return;
    const dt = Math.min(200, t - last);
    last = t;
    const m = mood(); // { talking, thinking, asleep }
    const still = calm.matches;
    if (t > nextLook) { lookTo = m.thinking ? 2.4 : (Math.random() - 0.5) * 4.6; nextLook = t + 1400 + Math.random() * 2600; }
    look += (lookTo - look) * 0.25;
    if (t > nextBlink) { nextBlink = t + (Math.random() < 0.2 ? 320 : 2400 + Math.random() * 3600); lid = 1; }
    lid = m.asleep ? Math.min(1, lid + dt / 500) : Math.max(0, lid - dt / 220);
    const want = m.talking && !still ? 0.25 + 0.75 * Math.abs(Math.sin(t / 95) * Math.sin(t / 61)) : 0;
    open += (want - open) * 0.6;
    if (still) { look = 0; lid = m.asleep ? 1 : 0; }
    drawFace(still ? 0 : t);

    const dpr = Math.min(devicePixelRatio || 1, 2);
    const w = Math.round(canvas.clientWidth * dpr);
    // On a narrow screen the edges of the sky are cropped so that the face stays big.
    const crop = canvas.clientWidth < 520 ? 0.78 : 1;
    const k = w / (COLS * CW * crop);
    const h = Math.round(ROWS * CH * k);
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; canvas.style.aspectRatio = `${w} / ${h}`; }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, w, h);
    ctx.imageSmoothingQuality = 'high';
    const s = still ? 0 : t;
    const left = -(1 - crop) * COLS * CW * 0.62;
    sky.forEach((l, i) => {
      ctx.setTransform(k, 0, 0, k, (left + (i ? 26 : -26) * Math.sin(s / 5200 + i)) * k, 14 * Math.sin(s / 3900 + i * 2) * k);
      ctx.drawImage(l, 0, 0);
    });
    const a = 0.016 * Math.sin(s / 2300) + (m.thinking && !still ? 0.03 : 0), px = 88 * CW, py = 40 * CH;
    const cos = Math.cos(a) * k, sin = Math.sin(a) * k;
    const dy = 16 * Math.sin(s / 1700);
    ctx.setTransform(cos, sin, -sin, cos, (px + left) * k - px * cos + py * sin, (py + dy) * k - px * sin - py * cos);
    ctx.drawImage(face, 0, 0);
  }
  new IntersectionObserver(([e]) => { seen = e.isIntersecting; }).observe(canvas);
  requestAnimationFrame(frame);
}
