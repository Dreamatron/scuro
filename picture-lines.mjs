// A picture made with the ruler from ruler-lines.mjs.
//
// Same method: one rigid edge, one pen, every line a placement of that edge,
// and no line crosses finished ink. What changes is what steers it. The ruler
// works in patches. In each one it moves forward a hair at a time and turns to
// follow the forms in the picture. The pen comes down only where the paper is
// still too light, so shadows fill with close lines and highlights stay bare.
//
// Units are millimetres, y points down. Same picture and options, same drawing.

import { blur, clamp } from './maps.mjs';
import { RULER, place, edgePoint, random, simplify } from './ruler-lines.mjs';
import { shadows } from './shadows.mjs';

export const PICTURE = {
  seed: 7,
  size: 240, // long side of the page; a bigger page holds finer detail
  margin: 0.8,
  pen: 0.27,
  step: 0.3, // the closest two lines ever sit
  contrast: 0.5, // 0 = tones as they are, 1 = strong local contrast
  follow: 1, // how willingly the ruler turns to follow the picture
  folds: 1, // dark folds where the picture is empty: 0 = none, 1 = normal
  shape: 1, // how far shadows are drawn as shapes of their own: 0 = not at all, 1 = normal
};

const GRID = 4; // map cells per millimetre
const STEP = 0.25; // sample spacing along the edge
const SAMPLES = Math.round((RULER.half * 2) / STEP) + 1;
const LEVELS = 16;
const SPILL = 0.7; // mm a strip may reach past the edge of a shadow
const BARE = 0.04; // paper lighter than this is never touched, so no line strays across it

/** Order in which the lines of a patch fill in as the tone gets darker: 0, 8, 4, 12, 2 ... */
const RANK = Array.from({ length: LEVELS }, (_, n) => {
  let r = 0;
  for (let b = 1, v = LEVELS / 2; b < LEVELS; b *= 2, v /= 2) if (n & b) r += v;
  return (r + 0.5) / LEVELS;
});

/** Long side in mm of a sheet as big as a square one of `side`, for a picture of any shape. */
export const longSide = (width, height, side) => side * Math.sqrt(Math.min(3, Math.max(width, height) / Math.min(width, height)));

// ----------------------------------------------------------- reading the picture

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

/**
 * Darkness wanted everywhere, and which way the forms run. `luma` is 0 (black) to 1 (white).
 * Tones are balanced to suit the picture. The `tone` that comes back can be given to the
 * pictures that follow it, so a moving picture does not grow lighter and darker by itself.
 */
export function study({ width: iw, height: ih, luma }, { size, contrast, tone, shape = PICTURE.shape }) {
  const scale = size / Math.max(iw, ih), width = iw * scale, height = ih * scale;
  const sorted = tone ? null : Float32Array.from(luma).sort(), { lo, hi } = tone ?? { lo: sorted[Math.floor(sorted.length * 0.01)], hi: sorted[Math.floor(sorted.length * 0.99)] };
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
  for (let k = 0, lo = 0.3, hi = 2.2; k < 14 && !tone; k++) {
    bend = (lo + hi) / 2;
    let sum = 0;
    for (let i = 0; i < light.length; i += 7) sum += light[i] ** bend;
    if (sum / Math.ceil(light.length / 7) > 0.585) lo = bend; else hi = bend;
  }
  bend = tone?.bend ?? 1 + (bend - 1) * 0.8;
  // White stays paper, and black stays black: there is no form in it to bring out.
  const pitch = pitchBlack(luma.map((v, i) => Math.max(v, flat[i])), iw, ih, share);
  const dark = light.map((v, i) => Math.max(pitch[i], clamp((1 - v ** bend) * 1.12 - 0.07, 0, 1) * clamp((1 - flat[i]) * 14, 0, 1)));

  const cols = Math.ceil(width * GRID), rows = Math.ceil(height * GRID);
  const small = new Float32Array(cols * rows), soft = blur(flat, iw, ih, Math.max(0.6, 0.35 / scale));
  const shade = new Float32Array(cols * rows);
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const i = clamp(Math.round((r + 0.5) / GRID / scale - 0.5), 0, ih - 1) * iw + clamp(Math.round((c + 0.5) / GRID / scale - 0.5), 0, iw - 1);
    shade[r * cols + c] = dark[i] * 0.4 + (1 - flat[i]) * 0.6; // mostly the tones as they are: balancing them leaves a dark rim round light things
    small[r * cols + c] = soft[clamp(Math.round((r + 0.5) / GRID / scale - 0.5), 0, ih - 1) * iw + clamp(Math.round((c + 0.5) / GRID / scale - 0.5), 0, iw - 1)];
  }
  // Shadows are read on a map half as fine.
  const sc = cols >> 1, sr = rows >> 1, cast = shape > 0 ? shadows(half(shade, cols, sc, sr), sc, sr, { grid: GRID / 2, size, shade: tone?.shade }) : null;
  const under = (i) => Math.min(sr - 1, Math.floor(i / cols) >> 1) * sc + Math.min(sc - 1, (i % cols) >> 1);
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
  const strong = tone?.strong ?? Math.max(0.05, Float32Array.from(power).sort()[Math.floor(power.length * 0.97)]);
  for (let i = 0; i < power.length; i++) { const k = Math.min(1.5, power[i] / strong) / (power[i] || 1); ex[i] *= k; ey[i] *= k; }
  const angle = new Float32Array(cols * rows), sure = new Float32Array(cols * rows), detail = near[0].map((v, i) => v + near[2][i]);
  const busy = tone?.busy ?? (Float32Array.from(detail).sort()[Math.floor(detail.length * 0.9)] || 1);
  const depth = cast && new Float32Array(cols * rows), core = cast && new Float32Array(cols * rows);
  for (let i = 0; i < angle.length; i++) {
    let a = near[0][i] + far[0][i] * 0.25, b = near[1][i] + far[1][i] * 0.25, d = near[2][i] + far[2][i] * 0.25, edge = 0;
    if (cast) {
      // Just inside a shadow the lines run along its edge. In the light beside it they only lean that way.
      const j = under(i), x = cast.gx[j], y = cast.gy[j];
      // Deep in a shadow, where little else shows, they still go round with its shape.
      edge = Math.min(1, shape) * (cast.depth[j] > -SPILL ? Math.max(cast.near[j], 0.22 * cast.firm[j]) : 0.3 * cast.near[j]);
      const pull = edge * (0.9 * busy + detail[i]);
      a += x * x * pull; b += x * y * pull; d += y * y * pull;
      depth[i] = cast.firm[j] > 0.35 ? cast.depth[j] : 0; core[i] = cast.core[j] * Math.min(1, shape);
    }
    angle[i] = 0.5 * Math.atan2(2 * b, a - d) + Math.PI / 2; // along the edge, not across it
    const one = Math.hypot(a - d, 2 * b) / (a + d + 1e-6);
    sure[i] = one * Math.max(clamp((detail[i] / busy) * 1.6, 0.06, 1), edge * 0.8);
  }
  if (cast) for (let y = 0; y < ih; y++) for (let x = 0; x < iw; x++) {
    // The core is the darkest band. Past it the shadow lifts a little, as far as light can
    // bounce in, and the light stays light.
    const i = y * iw + x, j = Math.min(sr - 1, Math.floor(((y + 0.5) * scale * GRID) / 2)) * sc + Math.min(sc - 1, Math.floor(((x + 0.5) * scale * GRID) / 2)), into = cast.depth[j];
    if (dark[i] < BARE) continue;
    const d = dark[i], lift = into > 0 ? (0.11 + 0.3 * d * (1 - d)) * (1 - cast.core[j]) * clamp(into / cast.band, 0, 1) * clamp(2 - into / cast.band / 4, 0, 1) : 0.06 * cast.near[j];
    dark[i] = clamp(d + shape * ((1 - d) * 0.68 * cast.core[j] - lift * (1 - pitch[i])), 0, 1);
  }
  return { width, height, scale, iw, ih, tone: { lo, hi, bend, strong, busy, ...(cast && { shade: cast.shade }) }, depth, core, band: cast?.band, dark, cols, rows, angle, sure, ex, ey, detail: detail.map((v) => clamp(v / busy, 0, 1)) };
}

/**
 * Where the picture is black and empty, 0 to 1: a night sky, an unlit wall. `tone` is black in
 * itself, not only the darkest of its picture, so an ordinary shadow keeps its core.
 */
function pitchBlack(tone, iw, ih, share) {
  const deep = Float32Array.from(tone, (v) => clamp((0.09 - v) / 0.045, 0, 1)), room = blur(deep, iw, ih, 3 * share);
  return deep.map((v, i) => v * clamp((room[i] - 0.45) * 4, 0, 1));
}

/** A map half as fine as `from`, which has `wide` cells to a row. */
function half(from, wide, cols, rows) {
  const out = new Float32Array(cols * rows);
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) { const i = r * 2 * wide + c * 2; out[r * cols + c] = (from[i] + from[i + 1] + from[i + wide] + from[i + wide + 1]) / 4; }
  return out;
}

// ------------------------------------------------------------------ drawing it

/** `progress` hears how much of the sheet is done, from 0 to 1. */
export const drawPicture = (picture, options, progress) => sheet(picture, options).draw(progress);

/**
 * A blank sheet for one picture. `draw(progress, starts)` fills it, beginning with patches at
 * the given `starts`: { key, x, y, turn, s, size }. A start with the same key makes the same
 * choices every time, which is what lets lines travel with something that moves. `turn` is the
 * line's direction at that point, `s` the part of the edge to use, and `size` (0 to 1) how far
 * the patch may spread. `stretch(x, y, turn, s)` is the length of line the bare sheet would
 * allow there.
 */
export function sheet(picture, options = {}) {
  const o = { ...PICTURE, ...options }, rand = random(o.seed), map = study(picture, o);
  let steer = rand; // decides where the ruler goes; `rand` alone decides how the pen shakes
  const { width: W, height: H, cols, rows, angle, sure, ex, ey, depth, core } = map;
  let ground = 0; // 1 while a patch belongs to a shadow, -1 while it belongs to the light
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
        if (ground && ground * depth[c] < -SPILL) break; // a strip keeps to the shadow it is in, or to the light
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
      // In full black none is left out, or a thread of paper would show.
      const ink = darkness(x, y), want = ink > 0.97 ? 1 : Math.min(1, 0.02 + ink * 1.02) * clamp(gap / o.step, 0.02, 1.2) ** (1 - 0.75 * calm);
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
    let moved = 0, n = 0, spin = 0, fold = 0, wait = steer.range(2, 6), side = steer.sign();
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
      else if ((wait -= o.step) < 0) { fold = steer.range(2.5, 6); wait = steer.range(1.5, 7); side = -side; }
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

  /** When a spot is drawn: the core shadow first, then the rest of the shadows, then the light. */
  const stage = (i) => (!depth || depth[i] < 0 ? 2 : core[i] > 0.35 ? 0 : 1);
  const keep = (i) => { ground = depth ? Math.sign(depth[i]) : 0; };
  const box = { c0: 0, c1: cols, r0: 0, r1: rows };
  let id = 1;

  /** Fill one patch: a first line, then the lines on both sides of it. */
  function patch(pose, mid, ends, travel, limit, from) {
    sections.push({ name: 'patch', from: strokes.length, stage: stage(from) });
    box.c0 = cols; box.r0 = rows; box.c1 = box.r1 = 0;
    trace(pose, null, ends, 0, id);
    sweep(pose, mid, ends, 1, travel, id, limit);
    sweep(pose, mid, ends, -1, travel, id, limit);
    owner[from] = id;
    fillPinholes(owner, cols, rows, id, box);
    // The spot it started from may lie outside the lines themselves.
    box.c0 = Math.min(box.c0, from % cols); box.c1 = Math.max(box.c1, from % cols);
    box.r0 = Math.min(box.r0, Math.floor(from / cols)); box.r1 = Math.max(box.r1, Math.floor(from / cols));
    sections[sections.length - 1].to = strokes.length;
    if (sections[sections.length - 1].from === strokes.length) sections.pop();
    id++;
  }

  const stretch = (x, y, turn, s) => {
    if (page(x, y)) keep(cell(x, y));
    const mid = Math.round((s + RULER.half) / STEP), [a, b] = page(x, y) ? reach(place(x, y, turn, s), mid, id, 120) : [0, 0];
    return (b - a) * STEP;
  };

  /** The patches that were asked for, each where it still finds bare paper. */
  function begin(starts) {
    // Shadows come forward in the order, a core shadow most of all.
    const early = ({ x, y }, i) => (depth && page(x, y) ? i - starts.length * (0.45 * clamp(depth[cell(x, y)] / 2 + 0.5, 0, 1) + 0.55 * core[cell(x, y)]) : i);
    const order = starts.map((start, i) => [early(start, i), start]).sort((a, b) => a[0] - b[0]);
    for (const [, { key, x, y, turn, s, size = 1 }] of order) {
      if (!page(x, y) || owner[cell(x, y)]) continue;
      keep(cell(x, y));
      steer = random(key);
      const pose = place(x, y, turn, s), mid = Math.round((s + RULER.half) / STEP), limit = steer.range(60, 120) * size, travel = steer.range(9, 22) * size;
      const ends = reach(pose, mid, id, limit);
      if ((ends[1] - ends[0]) * STEP >= 3.5) patch(pose, mid, ends, travel, limit, cell(x, y));
    }
    steer = rand;
    box.c0 = box.r0 = 0; box.c1 = cols; box.r1 = rows;
  }

  function draw(progress = () => {}, starts = null) {
    if (starts) begin(starts);
    const across = cols >> 1, down = rows >> 1, room = new Float32Array(across * down);
    room.fill(1e6);
    // The best start in each row. A patch only changes the rows near it, so the others need no second look.
    const rowsOf = { most: new Float32Array(down), at: new Int32Array(down).fill(-1), left: new Int32Array(down), free: new Float32Array(down) }, pull = new Float32Array(across * down);
    for (let r = 1; r < down; r++) for (let c = 1; c < across; c++) pull[r * across + c] = 0.25 + map.detail[r * 2 * cols + c * 2] * 1.5 + sure[r * 2 * cols + c * 2];
    let reachable = Infinity, whole = 0;
    for (let tries = 0; tries < 900; tries++) {
      const [r0, r1] = distances(owner, cols, room, across, down, (o.margin * GRID) / 2, box, reachable);
      // Start where there is room, and where the picture has something to say.
      let best = -1, most = 0, left = 0;
      reachable = 0;
      for (let r = Math.max(1, r0); r < r1; r++) {
        let top = 0, spot = -1, open = 0, far = 0;
        for (let c = 1, k = r * across + 1; c < across; c++, k++) {
          const free = room[k], d = (free * 2) / GRID;
          if (free > far) far = free;
          if (d < 0.6 || (starts && darkness((c * 2 + 0.5) / GRID, (r * 2 + 0.5) / GRID) < BARE)) continue;
          open++;
          const i = r * 2 * cols + c * 2, when = stage(i);
          // Slivers can wait. Otherwise the core shadow goes down first, then the shadows, then the light.
          const v = Math.min(d, 16) * pull[k] * (when < 2 && d > 2 ? (when ? 30 : 900 * core[i]) : 1);
          if (v > top) { top = v; spot = i; }
        }
        rowsOf.most[r] = top; rowsOf.at[r] = spot; rowsOf.left[r] = open; rowsOf.free[r] = far;
      }
      for (let r = 1; r < down; r++) {
        if (rowsOf.most[r] > most) { most = rowsOf.most[r]; best = rowsOf.at[r]; }
        left += rowsOf.left[r]; reachable = Math.max(reachable, rowsOf.free[r]);
      }
      whole ||= left;
      progress(1 - left / (whole || 1));
      if (best < 0) break;
      const x = ((best % cols) + 0.5) / GRID, y = (Math.floor(best / cols) + 0.5) / GRID, wide = (room[(Math.floor(best / cols) >> 1) * across + ((best % cols) >> 1)] * 2) / GRID;
      const quiet = 1 - clamp(sure[best] * 3, 0, 1), limit = (rand.range(90, 150) + quiet * 40) * (stage(best) < 2 ? 0.6 : 1); // shorter in the shadows, where a long strip would cut across
      let pick = null;
      keep(best);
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
      patch(pick.pose, pick.mid, pick.ends, clamp(wide * 2.5, 6, rand.range(24, 60) + quiet * 40), limit, best);
    }
    return { options: { ...o, width: W, height: H }, mirrored: false, ...arrange(strokes, sections, W, H, (x, y) => map.detail[clamp(Math.floor(y * GRID), 0, rows - 1) * cols + clamp(Math.floor(x * GRID), 0, cols - 1)]) };
  }

  return { map, stretch, draw };
}

/** The same direction, written so the ruler never has to be turned upside down. */
const upright = (a) => a - Math.PI * Math.round(a / Math.PI);

/**
 * Put the patches in the order a hand would take them: straight through each one,
 * then on to a near one that needs little turning. Shadows come before light, the parts of
 * the picture with the most going on come early, and empty background is left for the end.
 */
function arrange(strokes, sections, width, height, detail) {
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
    // The first is a good dark one, near the middle of the picture.
    if (!at) left.forEach((p, k) => { const [x, y] = p.ends[0], c = p.plain - Math.min(1, p.list.length / 40) * 0.5 + sections[p.i].stage + 1.6 * Math.hypot(x / width - 0.5, y / height - 0.46); if (c < cost) { cost = c; pick = k; } });
    else for (let k = 0; k < left.length; k++) for (const e of [0, 1]) {
      const [x, y, turn] = left[k].ends[e], c = Math.hypot(x - at[0], y - at[1]) + Math.abs(turn - at[2]) * 40 + left[k].plain * 260 + sections[left[k].i].stage * 400;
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
 * Gives back the rows it went over: from the first up to, but not including, the last.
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
  return [r0, r1];
}
