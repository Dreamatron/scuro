// A picture made with the ruler from ruler-lines.mjs.
//
// Same method: one rigid edge, one pen, every line a placement of that edge,
// and no line crosses finished ink. What changes is what steers it. The ruler
// works in patches. In each one it moves forward a hair at a time and turns to
// follow the forms in the picture. The pen comes down only where the paper is
// still too light, so shadows fill with close lines and highlights stay bare.
//
// Units are millimetres, y points down. Same picture and options, same drawing.

import { RULER, place, edgePoint, random, simplify } from './ruler-lines.mjs';

export const PICTURE = {
  seed: 7,
  size: 240, // long side of the page; a bigger page holds finer detail
  margin: 0.8,
  pen: 0.27,
  step: 0.3, // the closest two lines ever sit
  contrast: 0.5, // 0 = tones as they are, 1 = strong local contrast
  follow: 1, // how willingly the ruler turns to follow the picture
  folds: 1, // dark folds where the picture is empty: 0 = none, 1 = normal
};

const GRID = 4; // map cells per millimetre
const STEP = 0.25; // sample spacing along the edge
const SAMPLES = Math.round((RULER.half * 2) / STEP) + 1;
const LEVELS = 16;
const BARE = 0.04; // paper lighter than this is never touched, so no line strays across it
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

/** Order in which the lines of a patch fill in as the tone gets darker: 0, 8, 4, 12, 2 ... */
const RANK = Array.from({ length: LEVELS }, (_, n) => {
  let r = 0;
  for (let b = 1, v = LEVELS / 2; b < LEVELS; b *= 2, v /= 2) if (n & b) r += v;
  return (r + 0.5) / LEVELS;
});

/** Long side in mm of a sheet as big as a square one of `side`, for a picture of any shape. */
export const longSide = (width, height, side) => side * Math.sqrt(Math.min(3, Math.max(width, height) / Math.min(width, height)));

// ----------------------------------------------------------- reading the picture

function blur(src, w, h, sigma) {
  // Three box passes are close enough to a Gaussian.
  const r = Math.max(1, Math.round(Math.sqrt((sigma * sigma * 12) / 3 + 1) / 2 - 0.5));
  let a = Float32Array.from(src), b = new Float32Array(src.length);
  const line = (from, to, start, stride, n) => {
    let sum = 0;
    const at = (i) => from[start + clamp(i, 0, n - 1) * stride];
    for (let i = -r; i <= r; i++) sum += at(i);
    for (let i = 0; i < n; i++) { to[start + i * stride] = sum / (2 * r + 1); sum += at(i + r + 1) - at(i - r); }
  };
  for (let pass = 0; pass < 3; pass++) {
    for (let y = 0; y < h; y++) line(a, b, y * w, 1, w);
    for (let x = 0; x < w; x++) line(b, a, x, w, h);
  }
  return a;
}

/** Mixes of red, green and blue that make a grey. */
export const MIXES = { natural: [0.299, 0.587, 0.114], red: [1, 0, 0], green: [0, 1, 0], blue: [0, 0, 1] };

/**
 * The mix of red, green and blue that keeps this picture's colours apart. In plain
 * grey, a red-lit face sinks into dark hair and an orange beak into a slate body.
 */
export function mixFor(rgba, width, height) {
  const rand = random(1), pairs = [], at = (x, y) => (y * width + x) * 4;
  for (let n = 0; n < 6000; n++) {
    // Half the pairs are near neighbours, where forms meet. The rest are anywhere.
    const x = Math.floor(rand() * width), y = Math.floor(rand() * height), near = n % 2 ? 0.06 : 2;
    const u = clamp(Math.round(x + (rand() - 0.5) * width * near), 0, width - 1), v = clamp(Math.round(y + (rand() - 0.5) * height * near), 0, height - 1);
    const i = at(x, y), j = at(u, v), r = (rgba[i] - rgba[j]) / 255, g = (rgba[i + 1] - rgba[j + 1]) / 255, b = (rgba[i + 2] - rgba[j + 2]) / 255;
    // How different the two look: lightness, and the two ways colours oppose each other.
    const seen = Math.hypot(0.3 * r + 0.59 * g + 0.11 * b, 0.55 * (r - g), 0.35 * (b - (r + g) / 2));
    if (seen > 0.03) pairs.push([r, g, b, seen]);
  }
  let best = MIXES.natural, least = Infinity;
  for (let r = 0; r <= 10; r++) for (let g = 0; g <= 10 - r; g++) {
    const mix = [r / 10, g / 10, (10 - r - g) / 10];
    let lost = 0;
    for (const [dr, dg, db, seen] of pairs) lost += Math.max(0, seen - Math.abs(mix[0] * dr + mix[1] * dg + mix[2] * db)) / seen;
    // Stay near what the eye calls light and dark unless the colours really need more.
    lost = lost / (pairs.length || 1) + 0.1 * Math.hypot(mix[0] - 0.3, mix[1] - 0.59, mix[2] - 0.11);
    if (lost < least) { least = lost; best = mix; }
  }
  return best;
}

/** Lightness from 0 to 1 for every pixel. Transparent parts count as white paper. */
export function greyscale(rgba, width, height, mix = 'auto') {
  const [r, g, b] = Array.isArray(mix) ? mix : MIXES[mix] ?? mixFor(rgba, width, height), luma = new Float32Array(width * height);
  for (let i = 0, p = 0; i < luma.length; i++, p += 4) {
    const a = rgba[p + 3] / 255;
    luma[i] = ((r * rgba[p] + g * rgba[p + 1] + b * rgba[p + 2]) / 255) * a + 1 - a;
  }
  return luma;
}

/** Darkness wanted everywhere, and which way the forms run. `luma` is 0 (black) to 1 (white). */
export function study({ width: iw, height: ih, luma }, { size, contrast }) {
  const scale = size / Math.max(iw, ih), width = iw * scale, height = ih * scale;
  const sorted = Float32Array.from(luma).sort(), lo = sorted[Math.floor(sorted.length * 0.01)], hi = sorted[Math.floor(sorted.length * 0.99)];
  // Stretch the tones to run from black to white. One with hardly any difference in it keeps its own.
  const full = clamp((hi - lo) / 0.25, 0, 1), black = lo * (1 - full), white = 1 - (1 - hi) * (1 - full);
  const flat = luma.map((v) => clamp(black + ((v - lo) / (hi - lo || 1)) * (white - black), 0, 1));
  // Sharpen small features and lift the local contrast, so forms read in the dark parts too.
  // The larger reaches are a share of the picture, so a bigger page keeps the same tones.
  const share = Math.max(iw, ih) / 240, fine = blur(flat, iw, ih, 0.9 / scale), form = blur(flat, iw, ih, 4 * share), wide = blur(flat, iw, ih, 16 * share);
  const spread = blur(flat.map((v, i) => (v - wide[i]) ** 2), iw, ih, 16 * share);
  const light = flat.map((v, i) => {
    const even = wide[i] + (0.5 - wide[i]) * 0.45 * contrast + ((v - wide[i]) * (1 + contrast * 0.9)) / (1 + 1.6 * contrast * Math.sqrt(spread[i]));
    return clamp(even + (v - fine[i]) * 2.4 * contrast + (v - form[i]) * 0.9 * contrast, 0, 1);
  });
  // Bring every picture to about the same overall weight of ink.
  let bend = 1;
  for (let k = 0, lo = 0.3, hi = 2.2; k < 14; k++) {
    bend = (lo + hi) / 2;
    let sum = 0;
    for (let i = 0; i < light.length; i += 7) sum += light[i] ** bend;
    if (sum / Math.ceil(light.length / 7) > 0.585) lo = bend; else hi = bend;
  }
  bend = 1 + (bend - 1) * 0.8;
  const dark = light.map((v, i) => clamp((1 - v ** bend) * 1.12 - 0.07, 0, 1) * clamp((1 - flat[i]) * 14, 0, 1)); // white stays paper

  const cols = Math.ceil(width * GRID), rows = Math.ceil(height * GRID);
  const small = new Float32Array(cols * rows), soft = blur(flat, iw, ih, Math.max(0.6, 0.35 / scale));
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    small[r * cols + c] = soft[clamp(Math.round((r + 0.5) / GRID / scale - 0.5), 0, ih - 1) * iw + clamp(Math.round((c + 0.5) / GRID / scale - 0.5), 0, iw - 1)];
  }
  // Structure tensor: strong nearby edges set the direction, and far ones reach into flat areas.
  const xx = new Float32Array(cols * rows), xy = xx.slice(), yy = xx.slice();
  for (let r = 1; r < rows - 1; r++) for (let c = 1; c < cols - 1; c++) {
    const i = r * cols + c, gx = small[i + 1] - small[i - 1], gy = small[i + cols] - small[i - cols], k = 1 / (0.04 + Math.hypot(gx, gy));
    xx[i] = gx * gx * k; xy[i] = gx * gy * k; yy[i] = gy * gy * k;
  }
  const near = [xx, xy, yy].map((m) => blur(m, cols, rows, 1.7 * GRID)), far = [xx, xy, yy].map((m) => blur(m, cols, rows, 11 * GRID));
  // Outlines: a line that meets one head-on ends there.
  const bold = blur(small, cols, rows, 0.6 * GRID), ex = new Float32Array(cols * rows), ey = ex.slice(), power = ex.slice();
  for (let r = 1; r < rows - 1; r++) for (let c = 1; c < cols - 1; c++) {
    const i = r * cols + c;
    ex[i] = bold[i + 1] - bold[i - 1]; ey[i] = bold[i + cols] - bold[i - cols]; power[i] = Math.hypot(ex[i], ey[i]);
  }
  const strong = Math.max(0.05, Float32Array.from(power).sort()[Math.floor(power.length * 0.97)]);
  for (let i = 0; i < power.length; i++) { const k = Math.min(1.5, power[i] / strong) / (power[i] || 1); ex[i] *= k; ey[i] *= k; }
  const angle = new Float32Array(cols * rows), sure = new Float32Array(cols * rows), detail = near[0].map((v, i) => v + near[2][i]);
  const busy = Float32Array.from(detail).sort()[Math.floor(detail.length * 0.9)] || 1;
  for (let i = 0; i < angle.length; i++) {
    const a = near[0][i] + far[0][i] * 0.25, b = near[1][i] + far[1][i] * 0.25, d = near[2][i] + far[2][i] * 0.25;
    angle[i] = 0.5 * Math.atan2(2 * b, a - d) + Math.PI / 2; // along the edge, not across it
    const one = Math.hypot(a - d, 2 * b) / (a + d + 1e-6);
    sure[i] = one * clamp((detail[i] / busy) * 1.6, 0.06, 1);
  }
  return { width, height, scale, iw, ih, dark, cols, rows, angle, sure, ex, ey, detail: detail.map((v) => clamp(v / busy, 0, 1)) };
}

// ------------------------------------------------------------------ drawing it

/** `progress` hears how much of the sheet is done, from 0 to 1. */
export function drawPicture(picture, options = {}, progress = () => {}) {
  const o = { ...PICTURE, ...options }, rand = random(o.seed), map = study(picture, o);
  const { width: W, height: H, cols, rows, angle, sure, ex, ey } = map;
  const owner = new Int32Array(cols * rows), strokes = [], sections = [];
  const page = (x, y) => x > o.margin && y > o.margin && x < W - o.margin && y < H - o.margin;
  const cell = (x, y) => Math.floor(y * GRID) * cols + Math.floor(x * GRID);
  const darkness = (x, y) => {
    const u = clamp(x / map.scale - 0.5, 0, map.iw - 1.001), v = clamp(y / map.scale - 0.5, 0, map.ih - 1.001), c = Math.floor(u), r = Math.floor(v), a = u - c, b = v - r, i = r * map.iw + c;
    return (map.dark[i] * (1 - a) + map.dark[i + 1] * a) * (1 - b) + (map.dark[i + map.iw] * (1 - a) + map.dark[i + map.iw + 1] * a) * b;
  };
  /** How far the form at a point is turned from the edge there, -90..90 degrees in radians. */
  const off = (i, heading) => { const d = angle[i] - heading; return d - Math.PI * Math.round(d / Math.PI); };
  const heading = (pose, s) => pose.turn + Math.atan(RULER.df(s));

  /** The stretch of edge around `mid` that suits the picture: [from, to] in samples. */
  function reach(pose, mid, id, limit) {
    const ends = [mid, mid];
    for (const dir of [-1, 1]) {
      let bad = 0;
      for (let i = mid; i >= 0 && i < SAMPLES && Math.abs(i - mid) * STEP < limit; i += dir) {
        const s = -RULER.half + i * STEP, [x, y] = edgePoint(pose, s);
        if (!page(x, y)) break;
        const c = cell(x, y);
        if (owner[c] && owner[c] !== id) break;
        const h = heading(pose, s), miss = Math.abs(off(c, h));
        bad += Math.max(0, Math.abs(ex[c] * Math.cos(h) + ey[c] * Math.sin(h)) - 0.45) * 0.45;
        bad = Math.max(0, bad + (miss > 0.5 ? (miss - 0.5) * sure[c] : -0.25) * STEP);
        if (bad > 0.55) break;
        ends[dir < 0 ? 0 : 1] = i;
      }
    }
    return ends;
  }

  function trace(pose, last, [a, b], n, id) {
    const rank = RANK[((n % LEVELS) + LEVELS) % LEVELS], on = new Uint8Array(b - a + 1);
    const c = Math.cos(pose.turn), q = Math.sin(pose.turn);
    for (let i = a; i <= b; i++) {
      const s = -RULER.half + i * STEP, [x, y] = edgePoint(pose, s);
      const gap = last ? clamp(Math.abs(distance(last, x, y)), 0, o.step * 1.2) : o.step;
      // Where the ruler has turned, lines crowd together, so fewer of them are needed.
      // In empty areas the crowding is left to show, as a dark fold.
      const calm = 1 - clamp(sure[cell(x, y)] * 4, 0, 1) * 0.999;
      const want = Math.min(1, 0.02 + darkness(x, y) * 1.02) * clamp(gap / o.step, 0.02, 1.2) ** (1 - 0.75 * calm);
      on[i - a] = want > Math.max(BARE, rank + (i > a && on[i - a - 1] ? -0.025 : 0.02)) ? 1 : 0;
    }
    smooth(on, 5, 8);
    for (let i = 0; i < on.length; i++) {
      if (!on[i]) continue;
      let j = i;
      while (j + 1 < on.length && on[j + 1]) j++;
      const s0 = -RULER.half + (a + i) * STEP, s1 = -RULER.half + (a + j) * STEP, m = Math.max(1, Math.ceil((s1 - s0) / 1.5)), phase = rand() * 100, points = [];
      for (let k = 0; k <= m; k++) {
        const s = s0 + ((s1 - s0) * k) / m, p = edgePoint(pose, s), shake = 0.012 * Math.sin(s * 0.41 + phase);
        points.push([p[0] - q * shake, p[1] + c * shake]);
      }
      strokes.push({ kind: 'line', section: sections.length - 1, order: n, pose, s0, s1, points: simplify(points, 0.01), width: o.pen * rand.range(0.92, 1.08) });
      i = j;
    }
    // The strip this placement passed over is finished, inked or not.
    for (let i = a; i <= b; i++) {
      const s = -RULER.half + i * STEP, p = edgePoint(pose, s);
      const k = cell(p[0], p[1]), kc = k % cols, kr = (k - kc) / cols;
      owner[k] ||= id;
      if (kc < box.c0) box.c0 = kc; if (kc > box.c1) box.c1 = kc; if (kr < box.r0) box.r0 = kr; if (kr > box.r1) box.r1 = kr;
    }
  }

  /** Move the ruler forward from `pose` until the patch closes or `travel` is used up. */
  function sweep(pose, mid, ends, way, travel, id, limit) {
    let moved = 0, n = 0, spin = 0, fold = 0, wait = rand.range(2, 6), side = rand.sign();
    while (moved < travel) {
      // Turn toward the forms under the edge, never so far that lines would cross.
      let sum = 0, weight = 0, empty = 0, seen = 0;
      for (let i = ends[0]; i <= ends[1]; i += 6) {
        const s = -RULER.half + i * STEP, [x, y] = edgePoint(pose, s);
        if (!page(x, y)) continue;
        const c = cell(x, y), k = sure[c] + 0.004;
        sum += off(c, heading(pose, s)) * k; weight += k; empty += sure[c] < 0.12 ? 1 : 0; seen++;
      }
      const half = Math.max(4, ((ends[1] - ends[0]) * STEP) / 2), most = (o.step / half) * 0.42;
      // Where there is little to follow, close one end now and then to make a fold.
      if (fold > 0) fold -= o.step;
      else if ((wait -= o.step) < 0) { fold = rand.range(2.5, 6); wait = rand.range(1.5, 7); side = -side; }
      const pinch = fold > 0 ? side * o.folds * clamp((empty / (seen || 1) - 0.4) * 2, 0, 1) * (o.step / half) * 0.47 : 0;
      spin += (clamp(clamp((sum / (weight || 1)) * 0.05 * o.follow, -most, most) + pinch, -most * 1.13, most * 1.13) - spin) * 0.12;
      const s = -RULER.half + mid * STEP, at = edgePoint(pose, s), h = heading(pose, s), forward = o.step - Math.abs(spin) * half;
      const next = place(at[0] - Math.sin(h) * forward * way, at[1] + Math.cos(h) * forward * way, h + spin, s);
      const free = reach(next, mid, id, limit);
      // Ends move a little at a time, so patches get clean borders.
      const slack = 5;
      const now = [clamp(free[0], ends[0] - slack, Math.max(ends[0] + slack, free[0])), clamp(free[1], Math.min(ends[1] - slack, free[1]), ends[1] + slack)];
      if ((now[1] - now[0]) * STEP < 3.5) break;
      n += way;
      trace(next, pose, now, n, id);
      pose = next; ends = now; moved += forward;
      mid = clamp(mid + clamp(Math.round((now[0] + now[1]) / 2) - mid, -3, 3), now[0], now[1]);
    }
    return moved;
  }

  const across = cols >> 1, down = rows >> 1, room = new Float32Array(across * down), box = { c0: 0, c1: cols, r0: 0, r1: rows };
  room.fill(1e6);
  let id = 1, reachable = Infinity, whole = 0;
  for (let tries = 0; tries < 900; tries++) {
    distances(owner, cols, room, across, down, (o.margin * GRID) / 2, box, reachable);
    // Start where there is room, and where the picture has something to say.
    let best = -1, most = 0, left = 0;
    reachable = 0;
    for (let r = 1; r < down; r++) for (let c = 1; c < across; c++) {
      const free = room[r * across + c], d = (free * 2) / GRID;
      if (free > reachable) reachable = free;
      if (d < 0.6) continue;
      left++;
      const i = r * 2 * cols + c * 2, v = Math.min(d, 16) * (0.25 + map.detail[i] * 1.5 + sure[i]);
      if (v > most) { most = v; best = i; }
    }
    whole ||= left;
    progress(1 - left / (whole || 1));
    if (best < 0) break;
    const x = ((best % cols) + 0.5) / GRID, y = (Math.floor(best / cols) + 0.5) / GRID, wide = (room[(Math.floor(best / cols) >> 1) * across + ((best % cols) >> 1)] * 2) / GRID;
    const quiet = 1 - clamp(sure[best] * 3, 0, 1), limit = rand.range(90, 150) + quiet * 40;
    let pick = null;
    for (let k = 0; k < 40; k++) {
      const s = rand.range(-125, 125), pose = place(x, y, upright(angle[best]), s), mid = Math.round((s + RULER.half) / STEP);
      // Judge by the lines beside it as well: one that slips out through a gap in an outline is no start.
      const ends = reach(pose, mid, id, limit), h = heading(pose, s);
      for (const d of [-2, -1, 1, 2]) {
        const by = reach({ ...pose, x: pose.x - Math.sin(h) * d * o.step, y: pose.y + Math.cos(h) * d * o.step }, mid, id, limit);
        if (by[1] - by[0] < 8) continue;
        ends[0] = Math.max(ends[0], by[0]); ends[1] = Math.min(ends[1], by[1]);
      }
      const long = ends[1] - ends[0];
      if (!pick || long > pick.long) pick = { pose, mid, ends, long };
    }
    sections.push({ name: 'patch', from: strokes.length });
    const travel = clamp(wide * 2.5, 6, rand.range(24, 60) + quiet * 40);
    box.c0 = cols; box.r0 = rows; box.c1 = box.r1 = 0;
    trace(pick.pose, null, pick.ends, 0, id);
    sweep(pick.pose, pick.mid, pick.ends, 1, travel, id, limit);
    sweep(pick.pose, pick.mid, pick.ends, -1, travel, id, limit);
    owner[best] = id;
    fillPinholes(owner, cols, rows, id, box);
    // The spot it started from may lie outside the lines themselves.
    box.c0 = Math.min(box.c0, best % cols); box.c1 = Math.max(box.c1, best % cols);
    box.r0 = Math.min(box.r0, Math.floor(best / cols)); box.r1 = Math.max(box.r1, Math.floor(best / cols));
    sections[sections.length - 1].to = strokes.length;
    if (sections[sections.length - 1].from === strokes.length) sections.pop();
    id++;
  }
  return { options: { ...o, width: W, height: H }, mirrored: false, ...arrange(strokes, sections, (x, y) => map.detail[clamp(Math.floor(y * GRID), 0, rows - 1) * cols + clamp(Math.floor(x * GRID), 0, cols - 1)]) };
}

/** The same direction, written so the ruler never has to be turned upside down. */
const upright = (a) => a - Math.PI * Math.round(a / Math.PI);

/**
 * Put the patches in the order a hand would take them: straight through each one,
 * then on to a near one that needs little turning. The parts of the picture with the
 * most going on come first, and empty background is left for the end.
 */
function arrange(strokes, sections, detail) {
  const mid = (s) => [...edgePoint(s.pose, (s.s0 + s.s1) / 2), s.pose.turn];
  const left = sections.map((s, i) => {
    const list = strokes.slice(s.from, s.to).sort((a, b) => a.order - b.order || a.s0 - b.s0);
    const ends = [mid(list[0]), mid(list[list.length - 1])];
    const plain = 1 - list.reduce((sum, s) => { const [x, y] = mid(s); return sum + detail(x, y); }, 0) / list.length;
    return { i, list, ends, plain };
  });
  const out = { strokes: [], sections: [] };
  let at = null;
  while (left.length) {
    let pick = 0, turned = false, cost = Infinity;
    if (!at) left.forEach((p, k) => { const c = p.plain - Math.min(1, p.list.length / 40) * 0.5; if (c < cost) { cost = c; pick = k; } });
    else for (let k = 0; k < left.length; k++) for (const e of [0, 1]) {
      const [x, y, turn] = left[k].ends[e], c = Math.hypot(x - at[0], y - at[1]) + Math.abs(turn - at[2]) * 40 + left[k].plain * 260;
      if (c < cost) { cost = c; pick = k; turned = e === 1; }
    }
    const [patch] = left.splice(pick, 1), from = out.strokes.length;
    if (turned) patch.list.sort((a, b) => b.order - a.order || a.s0 - b.s0);
    for (const { order, ...s } of patch.list) out.strokes.push({ ...s, section: out.sections.length });
    out.sections.push({ name: 'patch', from, to: out.strokes.length });
    at = patch.ends[turned ? 0 : 1];
  }
  return out;
}

/** Distance from a point to a placed edge, near enough for neighbouring lines. */
function distance(pose, px, py) {
  const c = Math.cos(pose.turn), n = Math.sin(pose.turn), dx = px - pose.x, dy = py - pose.y, lx = c * dx + n * dy, slope = RULER.df(lx);
  return (-n * dx + c * dy - RULER.f(lx)) / Math.sqrt(1 + slope * slope);
}

/** Close gaps up to `gap` samples, then drop marks shorter than `mark`. */
function smooth(on, gap, mark) {
  for (const [value, most] of [[0, gap], [1, mark]]) {
    for (let i = 0; i < on.length; ) {
      let j = i;
      while (j < on.length && on[j] === on[i]) j++;
      if (on[i] === value && j - i <= most && (value ? true : i > 0 && j < on.length)) on.fill(1 - value, i, j);
      i = j;
    }
  }
}

/** Cells a patch skipped over between two samples belong to it as well. */
function fillPinholes(owner, cols, rows, id, { c0, c1, r0, r1 }) {
  for (let r = Math.max(1, r0 - 1); r <= Math.min(rows - 2, r1 + 1); r++) for (let c = Math.max(1, c0 - 1); c <= Math.min(cols - 2, c1 + 1); c++) {
    const i = r * cols + c;
    if (owner[i]) continue;
    if ((owner[i - 1] === id && owner[i + 1] === id) || (owner[i - cols] === id && owner[i + cols] === id)) owner[i] = id;
  }
}

/**
 * Room around every spot, on a map half as fine as the owner map. A new patch can only
 * take room away, and only within `reachable` of itself, so just that part is redone.
 */
function distances(owner, wide, out, cols, rows, margin, box, reachable) {
  const more = Math.min(cols + rows, Math.ceil(reachable) + 3);
  const c0 = Math.max(0, (box.c0 >> 1) - more), c1 = Math.min(cols, (box.c1 >> 1) + more), r0 = Math.max(0, (box.r0 >> 1) - more), r1 = Math.min(rows, (box.r1 >> 1) + more);
  for (let r = r0; r < r1; r++) for (let c = c0; c < c1; c++) {
    const i = r * 2 * wide + c * 2;
    if (owner[i] || owner[i + 1] || owner[i + wide] || owner[i + wide + 1] || r < margin || c < margin || r >= rows - margin || c >= cols - margin) out[r * cols + c] = 0;
  }
  for (let r = Math.max(1, r0); r < r1; r++) for (let c = Math.max(1, c0); c < Math.min(cols - 1, c1); c++) {
    const i = r * cols + c;
    if (out[i]) out[i] = Math.min(out[i], out[i - 1] + 1, out[i - cols] + 1, out[i - cols - 1] + 1.414, out[i - cols + 1] + 1.414);
  }
  for (let r = Math.min(rows - 2, r1 - 1); r >= r0; r--) for (let c = Math.min(cols - 2, c1 - 1); c > Math.max(0, c0 - 1); c--) {
    const i = r * cols + c;
    if (out[i]) out[i] = Math.min(out[i], out[i + 1] + 1, out[i + cols] + 1, out[i + cols + 1] + 1.414, out[i + cols - 1] + 1.414);
  }
}
