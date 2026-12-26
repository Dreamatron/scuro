// Ruler-line drawing.
//
// One rigid curved edge is traced again and again. Between traces the ruler
// moves by about one pen gap. If it also turns or slides, the gap closes along
// part of the edge and the lines pile into a dark fold. The pen never crosses
// finished ink, so each new area looks tucked under the ones before it. The
// last blank gap is packed with small touching circles.
//
// Units are millimetres, y points down. Same options in, same drawing out.

export const DEFAULTS = {
  seed: 7,
  width: 150,
  height: 190,
  margin: 0.8,
  gap: 1.05, // widest spacing between neighbouring traces
  pen: 0.36,
  folds: 1, // 0 = even spacing, 1 = normal, 1.6 = heavy
  pebble: 0.98, // pebble radius
};

const TAU = Math.PI * 2;
const DEG = Math.PI / 180;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const lerp = (a, b, t) => a + (b - a) * t;

export function random(seed) {
  let a = (seed * 2654435761) >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  next.range = (lo, hi) => lo + (hi - lo) * next();
  next.sign = () => (next() < 0.5 ? -1 : 1);
  return next;
}

// ---------------------------------------------------------------- the ruler

/** The one edge every line is traced from: y = f(x) along a 340 mm ruler. */
export const RULER = {
  half: 170,
  f: (x) => 8.5 * Math.sin((x / 235) * TAU + 0.5) + 2.6 * Math.sin((x / 118) * TAU + 2.1),
  df: (x) =>
    ((8.5 * TAU) / 235) * Math.cos((x / 235) * TAU + 0.5) +
    ((2.6 * TAU) / 118) * Math.cos((x / 118) * TAU + 2.1),
};

/** The ruler's outline, once round from the start of the traced edge. The far edge keeps an even `width`, in mm. */
export function rulerOutline(width = 12) {
  const edge = [], far = [];
  for (let x = -RULER.half; x <= RULER.half; x += 2) {
    const slope = RULER.df(x), d = width / Math.hypot(1, slope);
    edge.push([x, RULER.f(x)]);
    far.push([x - slope * d, RULER.f(x) + d]);
  }
  return [...edge, ...far.reverse()];
}

/** Put the ruler down so its edge touches (x, y) at edge position s, heading along `angle`. */
export function place(x, y, angle, s) {
  const turn = angle - Math.atan(RULER.df(s));
  const c = Math.cos(turn), n = Math.sin(turn), ly = RULER.f(s);
  return { turn, x: x - (c * s - n * ly), y: y - (n * s + c * ly), s };
}

export function edgePoint(pose, s) {
  const c = Math.cos(pose.turn), n = Math.sin(pose.turn), ly = RULER.f(s);
  return [pose.x + c * s - n * ly, pose.y + n * s + c * ly];
}

/** Signed distance of a point in front of a placed edge (positive = still blank side). */
function ahead(pose, px, py) {
  const c = Math.cos(pose.turn), n = Math.sin(pose.turn);
  const dx = px - pose.x, dy = py - pose.y;
  const lx = c * dx + n * dy, ly = -n * dx + c * dy;
  const slope = RULER.df(lx);
  return (ly - RULER.f(lx)) / Math.sqrt(1 + slope * slope);
}

// ---------------------------------------------------------------- the sheet

const STEP = 0.5; // sample spacing along the edge
const SAMPLES = Math.round((RULER.half * 2) / STEP) + 1;
const LOOKBACK = 16; // recent traces checked exactly; older ones through the ink map
const RES = 6; // ink-map cells per millimetre

class Sheet {
  constructor(options) {
    Object.assign(this, options);
    this.rand = random(options.seed);
    this.cols = Math.ceil(this.width * RES);
    this.rows = Math.ceil(this.height * RES);
    this.ink = new Int32Array(this.cols * this.rows); // trace number that covered a cell
    this.count = 1; // 1 is reserved for areas held back from the ruler
    this.strokes = [];
    this.sections = [];
  }

  onPage(x, y) {
    const m = this.margin;
    return x > m && y > m && x < this.width - m && y < this.height - m;
  }

  cell(x, y) {
    const c = Math.floor(x * RES), r = Math.floor(y * RES);
    return c < 0 || r < 0 || c >= this.cols || r >= this.rows ? 1 : this.ink[r * this.cols + c];
  }

  /** Hold an area back so no trace enters it. */
  reserve(polygon) {
    fillPolygon(polygon, this, (i) => (this.ink[i] = 1));
  }

  begin(name) {
    this.section = { name, first: this.count + 1, recent: [], from: this.strokes.length };
    this.sections.push(this.section);
    return this.section;
  }

  /** May the pen be here for this placement? */
  open(x, y, merge) {
    if (!this.onPage(x, y)) return false;
    const { first, recent } = this.section;
    const old = this.cell(x, y);
    if (old && (old < first || old < this.count - LOOKBACK)) return false;
    for (let i = recent.length - 1; i >= 0; i--) if (ahead(recent[i], x, y) < merge) return false;
    return true;
  }

  /** Trace the edge once. Returns the length of ink laid down. */
  trace(pose, { fromContact = false } = {}) {
    const { section, rand } = this;
    const id = ++this.count;
    const merge = 0.02 + 0.1 * rand() ** 2;
    const start = fromContact ? pose.s : -RULER.half;
    const pts = new Float64Array(SAMPLES * 2);
    const on = new Uint8Array(SAMPLES);
    for (let i = 0; i < SAMPLES; i++) {
      const s = -RULER.half + i * STEP;
      const [x, y] = edgePoint(pose, s);
      pts[i * 2] = x;
      pts[i * 2 + 1] = y;
      on[i] = s >= start && this.open(x, y, merge) ? 1 : 0;
    }
    // A hand does not lift for a hair-width gap, or put the pen down for a speck.
    closeGaps(on, 3);
    if (fromContact) {
      const [a, b] = rayExtent(on, STEP) || [0, 0];
      on.fill(0, 0, a).fill(0, b);
    }
    // Near a turning point the lines are closer than the pen is wide. Every third
    // line runs all the way in and the rest lift early, at different distances,
    // which feathers the dark centre instead of flooding it.
    if (fromContact && id % 3 && section.recent.length) this.feather(on, pts);
    let total = 0;
    for (let i = 0; i < SAMPLES; ) {
      if (on[i] !== 1) { i++; continue; }
      let j = i;
      while (j + 1 < SAMPLES && on[j + 1] === 1) j++;
      if ((j - i) * STEP >= 1.4) {
        const s0 = i && on[i - 1] === 2 ? -RULER.half + i * STEP : this.edgeOfInk(pose, -RULER.half + i * STEP, -STEP, merge, start);
        const s1 = this.edgeOfInk(pose, -RULER.half + j * STEP, STEP, merge, start);
        total += s1 - s0;
        this.strokes.push({ kind: 'line', section: this.sections.length - 1, pose, s0, s1, points: this.hand(pose, s0, s1), width: this.pen * rand.range(0.88, 1.12) });
      } else for (let q = i; q <= j; q++) on[q] = 0;
      i = j + 1;
    }
    const last = section.recent[section.recent.length - 1];
    if (last) this.cover(last, pts, on, id);
    section.recent.push(pose);
    if (section.recent.length > LOOKBACK) section.recent.shift();
    section.pts = pts;
    section.on = on;
    return total;
  }

  feather(on, pts) {
    const { recent } = this.section, last = recent[recent.length - 1];
    const lift = this.pen * this.rand.range(0.45, 1.1);
    const from = on.indexOf(1), to = on.lastIndexOf(1);
    if (from < 0) return;
    let i = from;
    while (i <= to && ahead(last, pts[i * 2], pts[i * 2 + 1]) < lift) i++;
    if (i - from > (to - from) * 0.7) return; // tight all the way along: draw it whole
    on.fill(2, from, i);
  }

  /** Find where the pen lifts, to about a hundredth of a millimetre. */
  edgeOfInk(pose, s, dir, merge, start) {
    let inside = s, outside = s + dir;
    if (outside < start || Math.abs(outside) > RULER.half) return s;
    for (let i = 0; i < 6; i++) {
      const mid = (inside + outside) / 2;
      const [x, y] = edgePoint(pose, mid);
      if (this.open(x, y, merge)) inside = mid; else outside = mid;
    }
    return inside;
  }

  /** The traced line with a slight hand tremor, thinned to the points that matter. */
  hand(pose, s0, s1) {
    const phase = this.rand() * 100, n = Math.max(2, Math.ceil((s1 - s0) / 1.5));
    const out = [];
    for (let i = 0; i <= n; i++) {
      const s = lerp(s0, s1, i / n);
      const [x, y] = edgePoint(pose, s);
      const shake = 0.028 * (Math.sin(s * 0.41 + phase) + 0.6 * Math.sin(s * 1.13 + phase * 2.3));
      out.push([x - Math.sin(pose.turn) * shake, y + Math.cos(pose.turn) * shake]);
    }
    return simplify(out, 0.012);
  }

  /** Mark the strip between the last placement and this one as finished paper. */
  cover(last, pts, on, id) {
    const c = Math.cos(last.turn), n = Math.sin(last.turn);
    const set = (i) => { if (!this.ink[i]) this.ink[i] = id; };
    const back = (i) => {
      const s = -RULER.half + i * STEP, ly = RULER.f(s);
      return [last.x + c * s - n * ly, last.y + n * s + c * ly];
    };
    for (let i = 0; i + 1 < SAMPLES; i++) {
      if (!on[i] && !on[i + 1]) continue;
      // A step wider than a pen gap left real blank paper; leave it for later.
      if (Math.abs(ahead(last, pts[i * 2], pts[i * 2 + 1])) > this.gap * 1.45) continue;
      fillPolygon([back(i), back(i + 1), [pts[i * 2 + 2], pts[i * 2 + 3]], [pts[i * 2], pts[i * 2 + 1]]], this, set);
    }
  }

  /** Widest forward step a new placement would make along the part still being drawn. */
  advance(from, to, fromContact) {
    const steps = [], open = [];
    const { first } = this.section, stride = 2;
    for (let i = 0; i < SAMPLES; i += stride) {
      const s = -RULER.half + i * STEP;
      if (fromContact && s < to.s) continue;
      const [x, y] = edgePoint(to, s);
      if (!this.onPage(x, y)) continue;
      const old = this.cell(x, y);
      steps.push(ahead(from, x, y));
      open.push(!old || (old >= first && old >= this.count - LOOKBACK) ? 1 : 0);
    }
    const [a, b] = (fromContact && rayExtent(open, stride * STEP)) || [0, open.length];
    let list = steps.filter((_, i) => open[i] && i >= a && i < b);
    if (!list.length) list = steps;
    if (!list.length) return 0;
    list.sort((a, b) => a - b);
    return list[Math.floor((list.length - 1) * 0.97)];
  }

  /**
   * Repeat a motion until nothing is left to draw. `next(pose, k, n)` returns
   * the placement after moving by amount k; k is solved so the widest gap is one
   * pen gap with a little human variation.
   */
  run(name, pose, next, { fromContact = false, limit = 900, until = null, quiet = 10 } = {}) {
    this.begin(name);
    let drawn = this.trace(pose, { fromContact }), empty = 0, started = drawn > 25, k = 1;
    for (let n = 0; n < limit; n++) {
      const want = this.gap * (1 + 0.24 * (this.rand() + this.rand() - 1));
      let candidate = null;
      for (let i = 0; i < 4; i++) {
        candidate = next(pose, k, n);
        if (!candidate) break;
        const got = this.advance(pose, candidate, fromContact);
        if (got <= 1e-5) { k *= 2; continue; }
        const ratio = clamp(want / got, 0.2, 5);
        k *= ratio;
        if (Math.abs(ratio - 1) < 0.02) break;
      }
      k = clamp(k, 1e-4, 6);
      candidate = next(pose, k, n, true);
      if (!candidate) break;
      pose = candidate;
      drawn = this.trace(pose, { fromContact });
      if (drawn > 0) empty = 0; else empty++;
      started ||= drawn > 25;
      if (started ? empty >= quiet : empty >= 120) break;
      if (until && until(pose, n)) break;
    }
    this.section.to = this.strokes.length;
    return pose;
  }
}

// --------------------------------------------------------------- the motions

/** Carry the ruler across the page, closing the gap now and then to make folds. */
function sweep(sheet, name, pose, { turn = 0, travel = Infinity, folds = 1, quiet } = {}) {
  const { rand } = sheet;
  const strength = folds * sheet.folds;
  let fold = null, wait = Math.round(rand.range(1, 3)), moved = 0, side = rand.sign();
  const plan = () => {
    side = -side;
    // Sliding forward lowers s, so this is the way back to the ruler's middle.
    const slideHome = clamp(pose.s / 40, -1, 1);
    const kind = rand() < 0.55 ? 'slide' : 'pinch';
    return {
      at: 0, length: Math.round(rand.range(4, 11)),
      slide: kind === 'slide' ? (rand() < 0.5 + 0.5 * Math.abs(slideHome) ? Math.sign(slideHome || side) : side) * rand.range(2.2, 4.2) : rand.range(-0.6, 0.6),
      pinch: kind === 'pinch' ? side * rand.range(0.75, 1.15) : side * rand.range(0, 0.35),
    };
  };
  return sheet.run(name, pose, (from, k, n, commit) => {
    // Tighten slowly, let go quickly: that is what gives a fold its hard edge.
    const t = fold ? fold.at / fold.length : 0;
    const grip = fold ? Math.sin(Math.min(1, t * 1.15) * Math.PI * 0.5) * (t > 0.87 ? (1 - t) / 0.13 : 1) * strength : 0;
    const [cx, cy] = middle(sheet, from);
    const axis = from.turn, reach = 62;
    const slide = fold ? fold.slide * grip : 0;
    const spin = (fold ? (fold.pinch * grip) / reach : 0) + turn;
    const next = move(from, cx, cy, spin * k, (-Math.sin(axis) + Math.cos(axis) * slide) * k, (Math.cos(axis) + Math.sin(axis) * slide) * k);
    next.s = from.s - slide * k;
    if (commit) {
      moved += k;
      pose = next;
      if (fold) { if (++fold.at > fold.length) { fold = null; wait = Math.round(rand.range(1, 3)); } }
      else if (--wait <= 0) fold = plan();
    }
    return next;
  }, { until: () => moved >= travel, quiet });
}

/** Rotate a placement about (cx, cy), then shift it. */
function move(pose, cx, cy, spin, dx, dy) {
  const c = Math.cos(spin), n = Math.sin(spin), rx = pose.x - cx, ry = pose.y - cy;
  return { turn: pose.turn + spin, x: cx + c * rx - n * ry + dx, y: cy + n * rx + c * ry + dy, s: pose.s };
}

function middle(sheet, pose) {
  let x = 0, y = 0, n = 0;
  for (let s = -RULER.half; s <= RULER.half; s += 6) {
    const p = edgePoint(pose, s);
    if (sheet.onPage(p[0], p[1])) { x += p[0]; y += p[1]; n++; }
  }
  return n ? [x / n, y / n] : edgePoint(pose, pose.s);
}

/** Swing the ruler from a hinge just behind where it touches: a tapering leaf. */
function petal(sheet, pose, { hinge, swing }) {
  const total = pose.turn + swing;
  return sheet.run('petal', pose, (from, k) => {
    if (from.turn >= total) return null;
    const [x, y] = edgePoint(from, from.s - hinge);
    return move(from, x, y, Math.min(total - from.turn, k * 0.012), 0, 0);
  }, { fromContact: true, quiet: 12 });
}

/**
 * Turn the ruler around a shape. `outline(u)` gives the touching point and the
 * heading; a single point gives a burst, a leaf shape gives a swirl round it.
 */
function roll(sheet, name, outline, { from = 0, to = 1, s = -35, sway = 14 } = {}) {
  const phase = sheet.rand() * TAU, beats = sheet.rand.range(1.2, 2.4);
  const at = (u) => {
    const o = outline(u);
    const pose = place(o.x, o.y, o.angle, s + sway * Math.sin(phase + u * beats * TAU));
    pose.u = u;
    return pose;
  };
  return sheet.run(name, at(from), (pose, k) => (pose.u >= to ? null : at(Math.min(to, pose.u + k * 0.004))), { fromContact: true, limit: 1400, quiet: 60 });
}

// ------------------------------------------------------------- the last gap

/** Leaf outline from two arcs, walked clockwise. Corners become pure turns. */
function leaf({ x, y, length, top, bottom, angle }) {
  const arc = (bulge) => {
    const half = length / 2, radius = (half * half + bulge * bulge) / (2 * bulge);
    return { radius, open: Math.asin(Math.min(1, half / radius)) };
  };
  const a = arc(top), b = arc(bottom);
  const corner = Math.PI - a.open - b.open;
  // Shares of the turn. Corners get less so the swirl does not stall there.
  const parts = [
    { turn: 2 * a.open, share: 0.34 }, { turn: corner, share: 0.18 },
    { turn: 2 * b.open, share: 0.3 }, { turn: corner, share: 0.18 },
  ];
  const c = Math.cos(angle), n = Math.sin(angle);
  const world = (lx, ly, heading) => ({ x: x + c * lx - n * ly, y: y + n * lx + c * ly, angle: heading + angle });
  const at = (u) => {
    u = ((u % 1) + 1) % 1;
    let i = 0;
    while (i < 3 && u > parts[i].share) u -= parts[i++].share;
    const t = clamp(u / parts[i].share, 0, 1);
    if (i === 0) {
      const q = lerp(-a.open, a.open, t);
      return world(a.radius * Math.sin(q), a.radius - top - a.radius * Math.cos(q), q);
    }
    if (i === 1) return world(length / 2, 0, a.open + corner * t);
    if (i === 2) {
      const q = lerp(-b.open, b.open, t);
      return world(-b.radius * Math.sin(q), bottom - b.radius + b.radius * Math.cos(q), Math.PI + q);
    }
    return world(-length / 2, 0, Math.PI + b.open + corner * t);
  };
  const outline = (u) => {
    const o = at(u);
    o.angle += Math.floor(u) * TAU;
    return o;
  };
  outline.polygon = Array.from({ length: 160 }, (_, i) => { const o = at(i / 160); return [o.x, o.y]; });
  return outline;
}

/** Fill a held-back area with circles, each one set against two already drawn. */
function pebbles(sheet, polygon) {
  const { rand } = sheet;
  const inside = distanceInside(polygon, sheet);
  const grid = new Map(), size = sheet.pebble * 3, list = [];
  const key = (x, y) => Math.floor(x / size) * 4096 + Math.floor(y / size);
  const near = (x, y) => {
    const out = [], gx = Math.floor(x / size), gy = Math.floor(y / size);
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) out.push(...(grid.get((gx + i) * 4096 + gy + j) || []));
    return out;
  };
  const fits = (x, y, r) => inside(x, y) > r * 0.8 && near(x, y).every((p) => Math.hypot(p.x - x, p.y - y) > (p.r + r) * 0.94);
  const add = (x, y, r) => {
    const p = { x, y, r };
    list.push(p);
    const k = key(x, y);
    if (!grid.has(k)) grid.set(k, []);
    grid.get(k).push(p);
    return p;
  };
  const radius = () => sheet.pebble * rand.range(0.84, 1.14);
  // Every spot that touches both p and one of its neighbours.
  const spots = (p) => {
    const out = [], r = radius();
    for (const q of near(p.x, p.y)) {
      if (q === p) continue;
      const d = Math.hypot(q.x - p.x, q.y - p.y), a = p.r + r, b = q.r + r;
      if (d > a + b || d < 1e-6) continue;
      const along = (a * a - b * b + d * d) / (2 * d), up = Math.sqrt(Math.max(0, a * a - along * along));
      const ux = (q.x - p.x) / d, uy = (q.y - p.y) / d;
      for (const side of [-1, 1]) {
        const x = p.x + ux * along - uy * up * side, y = p.y + uy * along + ux * up * side;
        if (fits(x, y, r)) out.push({ x, y, r });
      }
    }
    return out;
  };
  let first = null;
  for (let i = 0; i < 4000 && !first; i++) {
    const [x, y] = polygon[Math.floor(rand() * polygon.length)];
    const [mx, my] = centroid(polygon);
    const t = rand.range(0.1, 0.5), r = radius(), fx = lerp(x, mx, t), fy = lerp(y, my, t);
    if (inside(fx, fy) > r) first = add(fx, fy, r);
  }
  if (!first) return;
  for (let a = rand() * TAU, i = 0; i < 30 && list.length < 2; i++, a += 0.4) {
    const r = radius(), x = first.x + Math.cos(a) * (first.r + r), y = first.y + Math.sin(a) * (first.r + r);
    if (fits(x, y, r)) add(x, y, r);
  }
  // Keep working near the last circle, so the patch creeps outward like a hand would.
  let live = [...list], heading = rand() * TAU;
  while (live.length && list.length < 9000) {
    const last = list[list.length - 1];
    let from = live.length - 1;
    if (rand() < 0.02) from = Math.floor(rand() * live.length);
    const p = live[from], found = spots(p);
    if (!found.length) { live.splice(from, 1); continue; }
    heading += rand.range(-0.5, 0.5);
    let best = found[0], score = -Infinity;
    for (const f of found) {
      const v = Math.cos(Math.atan2(f.y - last.y, f.x - last.x) - heading) - 0.35 * Math.hypot(f.x - last.x, f.y - last.y);
      if (v > score) { score = v; best = f; }
    }
    live.push(add(best.x, best.y, best.r));
  }
  sheet.begin('pebbles');
  for (const p of list) {
    const phase = rand() * TAU, w1 = rand.range(0, 0.07), w2 = rand.range(0, 0.05), points = [];
    const start = rand() * TAU;
    for (let i = 0; i <= 14; i++) {
      const a = start + (i / 14) * TAU * 1.02;
      const r = p.r * (0.97 + w1 * Math.sin(2 * a + phase) + w2 * Math.sin(3 * a + phase * 1.7));
      points.push([p.x + Math.cos(a) * r, p.y + Math.sin(a) * r]);
    }
    sheet.strokes.push({ kind: 'pebble', section: sheet.sections.length - 1, points, width: sheet.pen * 0.56 });
  }
  sheet.section.to = sheet.strokes.length;
}

// ----------------------------------------------------------- the compositions

/** Sweep any blank patches that the planned sections did not reach. */
function tidy(sheet, limit = 14) {
  for (let n = 0; n < limit; n++) {
    const patch = largestBlank(sheet);
    if (!patch) return;
    const { x, y, angle, half } = patch;
    // Start on one long side of the patch and carry the ruler over it.
    const pose = place(x + Math.sin(angle) * (half + 1), y - Math.cos(angle) * (half + 1), angle, sheet.rand.range(-30, 30));
    sweep(sheet, 'fill', pose, { folds: 0.7, quiet: 6, travel: half * 2 + 30 });
  }
}

export function draw(options = {}) {
  const sheet = new Sheet({ ...DEFAULTS, ...options });
  const { rand, width: W, height: H } = sheet;

  // The gap to leave for the pebbles.
  const eye = leaf({
    x: W * rand.range(0.47, 0.62), y: H * rand.range(0.745, 0.8), length: rand.range(56, 72),
    top: rand.range(15, 21), bottom: rand.range(9, 15), angle: rand.range(-32, -8) * DEG,
  });
  sheet.reserve(eye.polygon);

  // Burst: turn the ruler about one spot, letting the spot drift sideways so
  // the lines gather into a short dark ridge rather than a pinhole.
  const fx = W * rand.range(0.4, 0.66), fy = H * rand.range(0.26, 0.34);
  const a0 = rand.range(178, 192) * DEG, a1 = rand.range(356, 366) * DEG, drift = rand.range(5, 11);
  const burst = (u) => ({ x: fx + drift * (u - 0.5), y: fy, angle: lerp(a0, a1, u) });
  roll(sheet, 'burst', burst, { s: rand.range(-50, -20) });

  // Folds: carry it down the page from the burst's lower edge.
  sweep(sheet, 'folds', place(fx, fy - 16, rand.range(0, 9) * DEG, rand.range(-25, 25)), {
    travel: 13 + H * rand.range(0.24, 0.31), turn: rand.range(0.0005, 0.003), folds: 1.1,
  });

  // Leaves: short fans hung from the folds. The first line stays a crisp edge.
  const hang = (x, from, spread) => {
    const y = lowest(sheet, x);
    if (y) roll(sheet, 'leaf', (u) => ({ x: x - 5 * u, y: y - 0.5, angle: lerp(from, from + spread, u) }), { s: rand.range(-60, -20), sway: 8 });
  };
  hang(W * rand.range(0.18, 0.36), rand.range(98, 122) * DEG, rand.range(48, 80) * DEG);
  if (rand() < 0.6) hang(W * rand.range(0.8, 0.93), rand.range(48, 66) * DEG, rand.range(26, 44) * DEG);

  // Petals: roll round the gap, now and then carrying the ruler straight on so
  // the next lines tuck underneath.
  let u = rand.range(0.3, 0.46);
  const end = u + 1.12, petals = 2 + Math.floor(rand() * 2);
  for (let i = 0; i <= petals; i++) {
    const to = i === petals ? end : Math.min(end, u + rand.range(0.16, 0.3));
    const last = roll(sheet, 'swirl', eye, { from: u, to, s: rand.range(-55, -15) });
    u = to;
    if (i < petals) petal(sheet, last, { hinge: rand.range(14, 34), swing: rand.range(11, 24) * DEG });
  }

  tidy(sheet);
  mend(sheet);
  pebbles(sheet, eye.polygon);

  // Half the drawings are made with the ruler turned over.
  const mirrored = rand() < 0.5;
  if (mirrored) for (const s of sheet.strokes) for (const p of s.points) p[0] = W - p[0];
  return { options: { ...DEFAULTS, ...options }, mirrored, strokes: sheet.strokes, sections: sheet.sections.map(({ name, from, to }) => ({ name, from, to })), sheet };
}

/** Draw single lines into the last slivers, each through the widest one left. */
function mend(sheet, limit = 80) {
  const { rand, gap, cols, rows, margin } = sheet;
  const room = clearance(sheet, sheet.strokes, sheet.ink), enough = gap * 0.8, stop = gap * 0.45;
  const at = (x, y) => (sheet.onPage(x, y) ? room[Math.floor(y * RES) * cols + Math.floor(x * RES)] : 0);
  const near = (x, y) => { // the page is less roomy around new ink
    const reach = Math.ceil(gap * 2.5 * RES), cx = Math.floor(x * RES), cy = Math.floor(y * RES);
    for (let r = Math.max(0, cy - reach); r <= Math.min(rows - 1, cy + reach); r++) for (let c = Math.max(0, cx - reach); c <= Math.min(cols - 1, cx + reach); c++) {
      const d = Math.hypot(c + 0.5 - x * RES, r + 0.5 - y * RES) / RES, i = r * cols + c;
      if (d < room[i]) room[i] = d;
    }
  };
  const edge = Math.ceil(margin * RES) + 1;
  let begun = false;
  for (let n = 0; n < limit; n++) {
    let best = -1, most = enough;
    for (let r = edge; r < rows - edge; r++) for (let c = edge; c < cols - edge; c++) if (room[r * cols + c] > most) most = room[(best = r * cols + c)];
    if (best < 0) break;
    const x = ((best % cols) + 0.5) / RES, y = (Math.floor(best / cols) + 0.5) / RES;
    let line = null;
    for (let i = 0; i < 48; i++) {
      const s = rand.range(-60, 60), pose = place(x, y, (i / 48) * Math.PI, s), ends = [s, s];
      for (const side of [0, 1]) for (let q = s; Math.abs(q - s) < 90; q += side ? 0.25 : -0.25) {
        if (at(...edgePoint(pose, q)) < stop) break;
        ends[side] = q;
      }
      if (!line || ends[1] - ends[0] > line.s1 - line.s0) line = { pose, s0: ends[0], s1: ends[1] };
    }
    near(x, y);
    if (line.s1 - line.s0 < 1.4) continue;
    if (!begun) { sheet.begin('fill'); begun = true; }
    for (let q = line.s0; q <= line.s1; q += 0.25) near(...edgePoint(line.pose, q));
    sheet.strokes.push({ kind: 'line', section: sheet.sections.length - 1, ...line, points: sheet.hand(line.pose, line.s0, line.s1), width: sheet.pen * rand.range(0.88, 1.12) });
  }
  if (begun) sheet.section.to = sheet.strokes.length;
}

/** Distance in mm from every ink-map cell to the nearest line, 0 in the margin. Circles count as solid. */
export function clearance({ width, height, margin }, strokes, held = null) {
  const cols = Math.ceil(width * RES), rows = Math.ceil(height * RES), d = new Float32Array(cols * rows).fill(1e6);
  if (held) for (let i = 0; i < d.length; i++) if (held[i] === 1) d[i] = 0;
  for (const { kind, points } of strokes) {
    if (kind === 'pebble') fillPolygon(points, { cols, rows }, (i) => (d[i] = 0));
    for (let i = 1; i < points.length; i++) {
      const [ax, ay] = points[i - 1], [bx, by] = points[i], n = Math.ceil(Math.hypot(bx - ax, by - ay) * RES * 2) || 1;
      for (let q = 0; q <= n; q++) {
        const c = Math.floor(lerp(ax, bx, q / n) * RES), r = Math.floor(lerp(ay, by, q / n) * RES);
        if (c >= 0 && r >= 0 && c < cols && r < rows) d[r * cols + c] = 0;
      }
    }
  }
  // Two passes over the grid, carrying distances to the next cells along.
  const pass = (r0, r1, dr, c0, c1, dc) => {
    for (let r = r0; r !== r1; r += dr) for (let c = c0; c !== c1; c += dc) {
      const i = r * cols + c, up = r - dr >= 0 && r - dr < rows, back = c - dc >= 0 && c - dc < cols, on = c + dc >= 0 && c + dc < cols;
      let v = d[i];
      if (back) v = Math.min(v, d[i - dc] + 0.955);
      if (up) {
        const j = i - dr * cols;
        v = Math.min(v, d[j] + 0.955);
        if (back) v = Math.min(v, d[j - dc] + 1.369);
        if (on) v = Math.min(v, d[j + dc] + 1.369);
      }
      d[i] = v;
    }
  };
  pass(0, rows, 1, 0, cols, 1);
  pass(rows - 1, -1, -1, cols - 1, -1, -1);
  const edge = Math.ceil(margin * RES);
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const i = r * cols + c;
    d[i] = r < edge || c < edge || r >= rows - edge || c >= cols - edge ? 0 : d[i] / RES;
  }
  return d;
}

/** First blank point below the finished area in one column of the page. */
function lowest(sheet, x) {
  const c = Math.floor(x * RES);
  for (let r = sheet.rows - Math.ceil(sheet.margin * RES) - 1; r > 0; r--) {
    const v = sheet.ink[r * sheet.cols + c];
    if (v > 1) return r / RES;
  }
  return 0;
}

// ----------------------------------------------------------------- geometry

function fillPolygon(points, sheet, paint) {
  let top = Infinity, bottom = -Infinity;
  for (const p of points) { top = Math.min(top, p[1]); bottom = Math.max(bottom, p[1]); }
  const r0 = Math.max(0, Math.ceil(top * RES - 0.5)), r1 = Math.min(sheet.rows - 1, Math.floor(bottom * RES - 0.5));
  for (let r = r0; r <= r1; r++) {
    const y = (r + 0.5) / RES, cuts = [];
    for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
      const [ax, ay] = points[i], [bx, by] = points[j];
      if (ay > y !== by > y) cuts.push(ax + ((y - ay) / (by - ay)) * (bx - ax));
    }
    cuts.sort((a, b) => a - b);
    for (let i = 0; i + 1 < cuts.length; i += 2) {
      const c0 = Math.max(0, Math.floor(cuts[i] * RES)), c1 = Math.min(sheet.cols - 1, Math.floor(cuts[i + 1] * RES));
      for (let c = c0; c <= c1; c++) paint(r * sheet.cols + c);
    }
  }
}

/**
 * The part of a ray the pen follows outward from a turning point. A thin sliver
 * of old ink does not stop the line, a wide area does. Of the stretches that
 * start near the turning point the longest is the line; the rest are stubs.
 * Returns [from, to) in samples, or null.
 */
function rayExtent(open, step) {
  const sliver = 8 / step, near = 45 / step, groups = [];
  for (let i = 0; i < open.length; ) {
    if (!open[i]) { i++; continue; }
    let j = i;
    while (j < open.length && open[j]) j++;
    const last = groups[groups.length - 1];
    if (last && i - last[1] <= sliver) last[1] = j;
    else groups.push([i, j]);
    i = j;
  }
  if (!groups.length) return null;
  const origin = groups[0][0];
  return groups.filter((g) => g[0] - origin <= near).reduce((a, g) => (g[1] - g[0] > a[1] - a[0] ? g : a));
}

function closeGaps(on, most) {
  for (let i = 1; i < on.length; i++) {
    if (on[i] || !on[i - 1]) continue;
    let j = i;
    while (j < on.length && !on[j]) j++;
    if (j < on.length && j - i <= most) for (let q = i; q < j; q++) on[q] = 1;
    i = j;
  }
}

export function simplify(points, tolerance) {
  const keep = new Uint8Array(points.length);
  keep[0] = keep[points.length - 1] = 1;
  const stack = [[0, points.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop();
    const [ax, ay] = points[a], dx = points[b][0] - ax, dy = points[b][1] - ay, len = Math.hypot(dx, dy) || 1;
    let worst = tolerance, at = -1;
    for (let i = a + 1; i < b; i++) {
      const d = Math.abs((points[i][0] - ax) * dy - (points[i][1] - ay) * dx) / len;
      if (d > worst) { worst = d; at = i; }
    }
    if (at > 0) { keep[at] = 1; stack.push([a, at], [at, b]); }
  }
  return points.filter((_, i) => keep[i]);
}

function centroid(points) {
  let x = 0, y = 0;
  for (const p of points) { x += p[0]; y += p[1]; }
  return [x / points.length, y / points.length];
}

function distanceInside(polygon) {
  return (x, y) => {
    let inside = false, best = Infinity;
    for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
      const [ax, ay] = polygon[i], [bx, by] = polygon[j];
      if (ay > y !== by > y && x < ax + ((y - ay) / (by - ay)) * (bx - ax)) inside = !inside;
      const dx = bx - ax, dy = by - ay, t = clamp(((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1), 0, 1);
      best = Math.min(best, Math.hypot(ax + dx * t - x, ay + dy * t - y));
    }
    return inside ? best : -best;
  };
}

/** The largest blank patch wider than a couple of pen gaps, with its long direction. */
function largestBlank(sheet) {
  const { cols, rows, ink, margin } = sheet;
  // Work on a coarse grid; a coarse cell is blank only if all of it is blank.
  const q = 4, gc = Math.floor(cols / q), gr = Math.floor(rows / q), blank = new Uint8Array(gc * gr);
  const edge = Math.ceil((margin * RES) / q);
  for (let r = edge; r < gr - edge; r++) for (let c = edge; c < gc - edge; c++) {
    let ok = 1;
    for (let j = 0; j < q && ok; j++) for (let i = 0; i < q; i++) if (ink[(r * q + j) * cols + c * q + i]) { ok = 0; break; }
    blank[r * gc + c] = ok;
  }
  let best = null;
  for (let i = 0; i < blank.length; i++) {
    if (blank[i] !== 1) continue;
    const cells = [i];
    blank[i] = 2;
    for (let h = 0; h < cells.length; h++) {
      const v = cells[h], c = v % gc;
      for (const w of [v - gc, v + gc, c ? v - 1 : -1, c < gc - 1 ? v + 1 : -1]) if (w >= 0 && w < blank.length && blank[w] === 1) { blank[w] = 2; cells.push(w); }
    }
    if (!best || cells.length > best.length) best = cells;
  }
  const mm = q / RES;
  if (!best || best.length * mm * mm < 6) return null;
  let x = 0, y = 0;
  for (const v of best) { x += (v % gc) + 0.5; y += Math.floor(v / gc) + 0.5; }
  x /= best.length; y /= best.length;
  let xx = 0, xy = 0, yy = 0;
  for (const v of best) { const dx = (v % gc) + 0.5 - x, dy = Math.floor(v / gc) + 0.5 - y; xx += dx * dx; xy += dx * dy; yy += dy * dy; }
  const angle = 0.5 * Math.atan2(2 * xy, xx - yy);
  let half = 0;
  for (const v of best) half = Math.max(half, Math.abs(-Math.sin(angle) * ((v % gc) + 0.5 - x) + Math.cos(angle) * (Math.floor(v / gc) + 0.5 - y)));
  return { x: x * mm, y: y * mm, angle, half: half * mm, area: best.length * mm * mm };
}

// ------------------------------------------------------------------- output

export function toSVG(drawing, { ink = '#14120f', paper = '#f5f0e4' } = {}) {
  const { width, height } = drawing.options;
  const n = (v) => +v.toFixed(3);
  const lines = drawing.strokes.map((s) => `<path stroke-width="${n(s.width)}" d="M${s.points.map((p) => `${n(p[0])} ${n(p[1])}`).join('L')}"/>`);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}mm" height="${height}mm" viewBox="0 0 ${width} ${height}"><rect width="${width}" height="${height}" fill="${paper}"/><g fill="none" stroke="${ink}" stroke-linecap="round" stroke-linejoin="round">${lines.join('\n')}</g></svg>`;
}
