// The room: an ASCII singularity with six faces around it, drawn on a character grid.
// Words leave the speaker as letters, bend around the hole, and arrive at whoever they were said to.
// Words said to everyone fall in. Agreement and every closed question drag the faces closer,
// until the point of singularity, when the hole takes all six.

// Seat centres as fractions of the field. Must match the order of the seats.
export const PLACES = [[0.2, 0.15], [0.085, 0.5], [0.2, 0.85], [0.8, 0.15], [0.915, 0.5], [0.8, 0.85]];
const NARROW = [[0.15, 0.12], [0.15, 0.5], [0.15, 0.88], [0.85, 0.12], [0.85, 0.5], [0.85, 0.88]];
export const places = (w) => (w < 640 ? NARROW : PLACES);

// Faces: "e" is an eye and "m" the mouth, so they can blink and talk.
export const FACES = {
  GEMINI: { art: ['  .---.  ', ' /     \\ ', '( (e)(e) )', ' \\  m  / ', "  '-|-'  "], eye: '@', mouth: 'o' },
  GROK: { art: [' /\\   /\\ ', '/  \\_/  \\', '|  e e  |', ' \\ vmv / ', '  \\/ \\/  '], eye: 'x', mouth: 'v' },
  GPT: { art: [' _______ ', '[__|_|__]', '|  e e  |', '|  [m]  |', '|_|___|_|'], eye: 'o', mouth: '=' },
  DEEPSEEK: { art: ['01101001 ', '1/=====\\0', '0| e#e |1', '1|  m  |0', ' 10010110'], eye: '0', mouth: '-' },
  QWEN: { art: ['  _____ ?', ' /  ~  \\ ', '|  e  e |', ' \\  m_/  ', "  '---'  "], eye: 'o', mouth: '~' },
  CLAUDE: { art: ['    ^    ', '   / \\   ', '  /e e\\  ', ' /  m  \\ ', '/_/|_|\\_\\'], eye: '.', mouth: '-' },
};

export function face(id, t, { talking = false, thinking = false } = {}) {
  const f = FACES[id];
  if (!f) return '';
  const seed = id.charCodeAt(1) * 777;
  const blink = (t + seed) % 4300 < 150;
  const eye = blink ? '-' : thinking ? '|/-\\'[Math.floor(t / 130) % 4] : f.eye;
  const mouth = talking ? 'oO-0='[Math.floor(t / 110) % 5] : f.mouth;
  return f.art.map((l) => l.replace(/e/g, eye).replace('m', mouth)).join('\n');
}

const RAMP = ' .,:;-=+*oa#%@';
const NOISE = '01#%&*+=/\\<>?;:~^$';
export const noise = (n) => Array.from({ length: n }, () => NOISE[(Math.random() * NOISE.length) | 0]).join('');
const hash = (x, y) => { const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return s - Math.floor(s); };

// getState() -> { edges: [[from, to, move]], live: {agent, to, move, text} | null, order: [ids], color(id, shade),
//   pull: { id: 0..1 }, grown: 0..1, one: null | [{agent, text}] }
export function createScene(canvas, getState, onMove) {
  const ctx = canvas.getContext('2d');
  const still = matchMedia('(prefers-reduced-motion: reduce)');
  const INK = ['#2b2a22', '#5b5947', '#99957a', '#e6e2c3'];
  let W = 0, H = 0, cw = 7, ch = 11, cols = 0, rows = 0, cells = [], tint = [];
  let visible = true;
  let last = 0;
  let fall = 0; // 0 while they debate, 1 when they are one
  let grown = 0;
  let spin0 = 0;
  const pull = {};
  let heat = 0; // the disc brightens while someone speaks

  function size() {
    const dpr = Math.min(devicePixelRatio || 1, 2);
    W = canvas.clientWidth;
    H = canvas.clientHeight;
    canvas.width = W * dpr;
    canvas.height = H * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.font = '11px "Departure Mono", monospace';
    ctx.textBaseline = 'top';
    cw = 7;
    ch = 11;
    cols = Math.ceil(W / cw);
    rows = Math.ceil(H / ch);
  }

  // Where a seat is now: its place in the room, dragged towards the hole.
  function at(i, id) {
    const [x, y] = places(W)[i];
    const k = Math.min(1, (pull[id] || 0) * (1 - fall) + fall);
    const turn = fall * fall * 3.6; // the last stretch is a spiral
    const dx = (x - 0.5) * (1 - k) * W, dy = (y - 0.5) * (1 - k) * H;
    return [W / 2 + dx * Math.cos(turn) - dy * Math.sin(turn), H / 2 + dx * Math.sin(turn) + dy * Math.cos(turn)];
  }

  const put = (c, r, g, color) => {
    if (c < 0 || r < 0 || c >= cols || r >= rows) return;
    cells[r * cols + c] = g;
    tint[r * cols + c] = color;
  };

  function hole(t) {
    const cx = W / 2, cy = H / 2;
    const R = Math.min(W * (W < 640 ? 0.135 : 0.115), H * 0.23) * (0.78 + grown * 0.27 + fall * 0.42); // the void
    const outer = R * (3.1 + fall * 0.9);
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const x = (c + 0.5) * cw - cx, y = (r + 0.5) * ch - cy;
        const flat = Math.hypot(x, y);
        // Disc seen nearly edge on, tipped a little.
        const dx = x * 0.985 + y * 0.17, dy = (y * 0.985 - x * 0.17) * 3.3;
        const d = Math.hypot(dx, dy);
        let b = 0;
        const front = dy > 0;
        if (d > R * 1.12 && d < outer && (front || flat > R)) {
          const a = Math.atan2(dy, dx);
          const k = (d - R * 1.12) / (outer - R * 1.12);
          const spin = spin0 * (2.4 - k * 1.7);
          const bands = 0.68 + 0.26 * Math.sin(a * 3 - spin * 3 + k * 13) + 0.16 * Math.sin(a * 7 - spin * 5 - k * 21);
          b = bands * (1 - k) ** 0.75 * (1.12 - 0.5 * (dx / d)) * (0.82 + heat * 0.4 + grown * 0.15 + fall * 0.5); // the side turning towards us is brighter
        }
        // Light from behind, bent over the top and under the bottom.
        const ring = Math.exp(-(((flat - R * 1.2) / (R * 0.13)) ** 2)) * (0.75 + 0.25 * Math.sin(Math.atan2(y, x) * 5 + t * 0.002));
        if (flat > R) b = Math.max(b, ring);
        if (b > 0.07) {
          const v = Math.min(0.999, b + (hash(c + ((t / 90) | 0), r) - 0.5) * 0.12);
          put(c, r, RAMP[Math.max(1, (v * RAMP.length) | 0)], INK[v > 0.62 ? 3 : v > 0.36 ? 2 : v > 0.18 ? 1 : 0]);
        } else if (flat > R) {
          const n = hash(c, r);
          if (n > 0.988) put(c, r, n > 0.996 && ((t / 700 + n * 900) | 0) % 5 === 0 ? '+' : '.', INK[1]);
        }
      }
    }
  }

  // A path from one seat to another that bends towards the hole; null ends inside it.
  function path(from, to, order, nth) {
    const i = order.indexOf(from), j = order.indexOf(to);
    if (i < 0) return null;
    const A = at(i, from), C = [W / 2, H / 2];
    if (j < 0) return (u) => { // spiral in
      const an = Math.atan2(A[1] - C[1], A[0] - C[0]) + u * u * 4.2, l = Math.hypot(A[0] - C[0], A[1] - C[1]) * (1 - u) ** 0.8;
      return [C[0] + Math.cos(an) * l, C[1] + Math.sin(an) * l];
    };
    const B = at(j, to);
    const M = [(A[0] + B[0]) / 2, (A[1] + B[1]) / 2];
    let dx = C[0] - M[0], dy = C[1] - M[1];
    const near = Math.hypot(dx, dy) < H * 0.12;
    // Opposite seats: go round the hole, not through it.
    const K = near ? [C[0], C[1] + (A[0] < B[0] ? -1 : 1) * H * (0.62 + nth * 0.07)] : [M[0] + dx * (0.55 + nth * 0.16), M[1] + dy * (0.55 + nth * 0.16)];
    return (u) => [(1 - u) ** 2 * A[0] + 2 * u * (1 - u) * K[0] + u * u * B[0], (1 - u) ** 2 * A[1] + 2 * u * (1 - u) * K[1] + u * u * B[1]];
  }

  function trace(p, each) {
    let prev = '', i = 0;
    for (let u = 0; u <= 1; u += 0.002) {
      const [x, y] = p(u);
      const c = (x / cw) | 0, r = (y / ch) | 0, k = `${c},${r}`;
      if (k === prev) continue;
      prev = k;
      each(c, r, i++, u);
    }
  }

  function draw(t) {
    if (!cols) return;
    const s = getState();
    cells = new Array(cols * rows);
    tint = new Array(cols * rows);
    const ease = still.matches ? 1 : 0.05;
    heat += ((s.live?.text ? 1 : 0) - heat) * 0.08;
    grown += (s.grown - grown) * ease;
    fall += ((s.one ? 1 : 0) - fall) * (still.matches ? 1 : 0.035);
    if (Math.abs((s.one ? 1 : 0) - fall) < 0.004) fall = s.one ? 1 : 0;
    spin0 += (0.07 + fall * 0.16) * (still.matches ? 0 : 1);
    s.order.forEach((id, i) => {
      pull[id] = (pull[id] ?? s.pull[id]) + (s.pull[id] - (pull[id] ?? 0)) * ease;
      const [x, y] = at(i, id);
      onMove(id, x, y, fall);
    });
    hole(t);
    // What has been said stays in the air as a faint trail.
    const pairs = {};
    if (fall < 0.5) s.edges.forEach(([from, to, move], k) => {
      if (!to) return;
      const key = [from, to].sort().join();
      const nth = (pairs[key] = (pairs[key] ?? -1) + 1);
      if (s.live && k === s.edges.length - 1) return;
      const p = path(from, to, s.order, nth);
      const g = move === 'challenges' ? 'x' : move === 'supports' ? '+' : move === 'concedes' ? '.' : ':';
      if (p) trace(p, (c, r, i) => { if (i % 3 === 0) put(c, r, g, s.color(from, 0.72)); });
    });
    const m = s.live;
    if (m) {
      const e = s.edges.at(-1);
      const p = path(m.agent, m.to, s.order, m.to ? pairs[[m.agent, m.to].sort().join()] || 0 : 0);
      const words = m.text && `${m.text.replace(/\s+/g, ' ').slice(-400)}     `;
      if (p && e && words) {
        const step = Math.floor(t / 45);
        const rightward = p(1)[0] > p(0)[0]; // keep it readable whichever way it flies
        trace(p, (c, r, i) => {
          const j = (((i - step) % words.length) + words.length) % words.length;
          put(c, r, words[rightward ? j : words.length - 1 - j], s.color(m.agent, 1));
        });
      }
    }
    if (s.one?.length) {
      // Six voices, wound into one thread each, going the same way.
      const step = Math.floor(t / 45);
      const reach = Math.hypot(W, H) * 0.52;
      s.one.forEach((l, n) => {
        const words = `${l.text}     `;
        const a0 = (n / 6) * Math.PI * 2 + t * 0.00006;
        const arm = (u) => {
          const a = a0 + u * 3.4, d = reach * (1 - u) ** 1.25 + H * 0.12;
          return [W / 2 + Math.cos(a) * d * 1.25, H / 2 + Math.sin(a) * d * 0.8];
        };
        trace(arm, (c, r, i) => {
          const j = (((i - step) % words.length) + words.length) % words.length;
          put(c, r, words[words.length - 1 - j], s.color(l.agent, 1));
        });
      });
    }
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, W, H);
    // Group by colour: changing fillStyle is the slow part.
    const by = new Map();
    for (let i = 0; i < cells.length; i++) {
      if (!cells[i] || cells[i] === ' ') continue;
      let l = by.get(tint[i]);
      if (!l) by.set(tint[i], (l = []));
      l.push(i);
    }
    for (const [color, list] of by) {
      ctx.fillStyle = color;
      for (const i of list) ctx.fillText(cells[i], (i % cols) * cw, ((i / cols) | 0) * ch);
    }
  }

  function loop(t) {
    if (visible && !document.hidden && !still.matches && t - last > 62) {
      last = t;
      draw(t);
    }
    requestAnimationFrame(loop);
  }
  const redraw = () => { if (still.matches) draw(4000); };
  new ResizeObserver(() => { size(); draw(performance.now()); }).observe(canvas);
  new IntersectionObserver(([e]) => { visible = e.isIntersecting; }).observe(canvas);
  document.fonts.load('11px "Departure Mono"').then(() => { size(); draw(performance.now()); });
  requestAnimationFrame(loop);
  return { redraw };
}

// A debate reduced to a seal: every remark is a stroke between two seats.
export function seal(edges, order) {
  const w = 27, h = 9;
  const g = Array.from({ length: h }, () => Array(w).fill(' '));
  const at = [[6, 0], [0, 4], [6, 8], [20, 0], [26, 4], [20, 8]];
  for (const [from, to, move] of edges || []) {
    const a = at[order.indexOf(from)], b = at[order.indexOf(to)];
    if (!a || !b) continue;
    const c = move === 'challenges' ? '#' : move === 'supports' ? '+' : move === 'concedes' ? '.' : ':';
    const n = Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]));
    for (let i = 1; i < n; i++) g[Math.round(a[1] + ((b[1] - a[1]) * i) / n)][Math.round(a[0] + ((b[0] - a[0]) * i) / n)] = c;
  }
  for (const [x, y] of at) g[y][x] = '@';
  return g.map((r) => r.join('')).join('\n');
}
