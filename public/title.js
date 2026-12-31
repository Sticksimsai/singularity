// The name, made of the same characters as the inu. It pulls itself together out of noise,
// a light runs through it now and then, and once in a while it nearly comes apart again.
const RAMP = " ':-=+*coxO#%@";
const NOISE = '01<>/\\|=+*:;#%&$?~^';
const WORDS = [['Singular', [242, 242, 242]], ['Inu', [111, 177, 245]]];
const TEXT = WORDS.map((w) => w[0]).join(' ');
const rnd = (n) => { const s = Math.sin(n * 91.7) * 43758.5453; return s - Math.floor(s); };

export function drawTitle(canvas) {
  const ctx = canvas.getContext('2d');
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  let cells = [], cw, ch, W, H, cols, seen = true, last = 0, start = 0;

  function lay() {
    W = Math.min(canvas.parentElement.clientWidth, 560);
    const size = W / (TEXT.length * 0.602); // a monospace letter is about 0.6 wide
    H = Math.round(size * 1.12);
    const dpr = Math.min(devicePixelRatio || 1, 2);
    canvas.style.width = `${W}px`; canvas.style.height = `${H}px`;
    canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    cw = Math.max(2.9, size / 21); ch = cw * 1.72;
    cols = Math.floor(W / cw);
    const rows = Math.floor(H / ch);
    // Draw the words large, then read how much of each cell they cover.
    const k = 4, p = Object.assign(document.createElement('canvas'), { width: Math.ceil(W * k), height: Math.ceil(H * k) });
    const x = p.getContext('2d', { willReadFrequently: true });
    x.scale(k, k);
    x.font = `bold ${size}px "DejaVu Sans Mono", ui-monospace, Menlo, Consolas, "Liberation Mono", monospace`;
    x.textBaseline = 'alphabetic';
    const fit = W / x.measureText(TEXT).width;
    x.scale(fit, 1);
    x.fillText(TEXT, 0, size * 0.83);
    const px = x.getImageData(0, 0, p.width, p.height).data;
    cells = [];
    const split = (W * (WORDS[0][0].length + 0.5)) / TEXT.length;
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      let on = 0, n = 0;
      for (let yy = Math.floor(r * ch * k); yy < (r + 1) * ch * k; yy += 2) for (let xx = Math.floor(c * cw * k); xx < (c + 1) * cw * k; xx += 2) { on += px[(yy * p.width + xx) * 4 + 3] || 0; n++; }
      const v = on / n / 255;
      if (v > 0.14) cells.push({ c, r, v, hue: WORDS[c * cw < split ? 0 : 1][1], s: rnd(c * 7.1 + r * 3.3) });
    }
    ctx.font = `bold ${ch * 1.02}px "Liberation Mono", "DejaVu Sans Mono", Menlo, Consolas, monospace`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
  }

  function draw(t) {
    ctx.clearRect(0, 0, W, H);
    const still = calm.matches, age = still ? 1e6 : t - start;
    const beat = Math.floor(t / 90);
    const sweep = still ? -99 : ((age - 1500) % 5200) / 1500; // 0 to 1 while the light crosses
    const slip = !still && age > 4000 && age % 11000 < 420;
    for (const { c, r, v, hue, s } of cells) {
      const at = c / cols;
      // Settles from left to right, each cell at its own moment.
      const set = Math.min(1, Math.max(0, (age - at * 750 - s * 450) / 420));
      const glow = Math.max(0, 1 - Math.abs(at - sweep * 1.2 + 0.1) * 9);
      let ch_, x = c, y = r, a = 0.42 + 0.58 * v;
      const lost = set < 1 || (slip && rnd(s * 50 + beat) > 0.55);
      if (lost) {
        ch_ = NOISE[Math.floor(rnd(s * 99 + beat) * NOISE.length)];
        const far = 1 - set;
        x += (rnd(s * 17) - 0.5) * 46 * far * far + (slip ? Math.round((rnd(r + beat) - 0.5) * 5) : 0);
        y += (rnd(s * 31) - 0.5) * 9 * far;
        a *= 0.25 + 0.6 * set;
      } else {
        let i = Math.round(5 + v * 8 + glow * 3);
        const n = rnd(s * 71 + Math.floor(t / 160));
        if (!still && n > 0.9) i -= 3;
        ch_ = RAMP[Math.max(4, Math.min(RAMP.length - 1, i))];
      }
      const [R, G, B] = hue;
      ctx.fillStyle = `rgba(${Math.round(R + (glow * (140 - R)) / 1.6)},${Math.round(G + (glow * (200 - G)) / 1.6)},${Math.round(B + glow * (255 - B))},${Math.min(1, a + glow * 0.5)})`;
      ctx.fillText(ch_, (x + 0.5) * cw, (y + 0.5) * ch);
    }
  }

  function frame(t) {
    requestAnimationFrame(frame);
    if (!start) start = t;
    if (!seen || t - last < 50 || (calm.matches && last)) return;
    last = t;
    draw(t);
  }
  lay();
  addEventListener('resize', () => { lay(); draw(performance.now()); });
  canvas.addEventListener('pointerenter', () => { if (last - start > 2500) start = performance.now(); });
  new IntersectionObserver(([e]) => { seen = e.isIntersecting; }).observe(canvas);
  requestAnimationFrame(frame);
}
