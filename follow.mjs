// Follows what moves in a clip. Points sit all over the picture, closer together where there is a lot to
// see, and ride along with it. The lines of each frame's drawing start from them (`starts` in
// picture-lines.mjs), so the lines move with the picture instead of being chosen afresh every time.
//
// Works on small pictures, in the order they come, a few frames ahead of the drawing.

import { blur, clamp } from './maps.mjs';
import { random } from './ruler-lines.mjs';

export const SMALL = 240; // pixels along the longer side of the pictures that are compared
export const AHEAD = 7; // how many later frames have to be known before a frame's points are settled
const RAMP = 6; // frames in which a new point's patch grows, and an old one's shrinks

const smooth = (v) => { const t = clamp(v, 0, 1); return t * t * (3 - 2 * t); };

/** Read a map between its cells. */
function at(map, w, h, x, y) {
  const u = clamp(x, 0, w - 1.001), v = clamp(y, 0, h - 1.001), c = Math.floor(u), r = Math.floor(v), a = u - c, b = v - r, i = r * w + c;
  return (map[i] * (1 - a) + map[i + 1] * a) * (1 - b) + (map[i + w] * (1 - a) + map[i + w + 1] * a) * b;
}

/** A map brought to another size: averaged when it gets smaller, blended when it grows. */
export function resize(map, w, h, W, H) {
  const out = new Float32Array(W * H), kx = w / W, ky = h / H, n = Math.max(1, Math.round(Math.max(kx, ky)));
  for (let r = 0; r < H; r++) for (let c = 0; c < W; c++) {
    let sum = 0;
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) sum += at(map, w, h, (c + (i + 0.5) / n) * kx - 0.5, (r + (j + 0.5) / n) * ky - 0.5);
    out[r * W + c] = sum / (n * n);
  }
  return out;
}

/** What makes a spot recognizable, whatever the light on it: how it differs from what is around it. */
function marks(grey, w, h) {
  const soft = grey.map((v) => v ** 0.6), mean = blur(soft, w, h, 7), spread = blur(soft.map((v, i) => (v - mean[i]) ** 2), w, h, 7);
  return soft.map((v, i) => (v - mean[i]) / (Math.sqrt(spread[i]) + 0.05));
}

function pyramid(map, w, h) {
  const out = [{ map, w, h }];
  while (Math.min(w, h) > 30) { const W = w >> 1, H = h >> 1; map = resize(map, w, h, W, H); w = W; h = H; out.push({ map, w, h }); }
  return out;
}

/**
 * Where each cell of `from` has gone in `to`, both pyramids: { u, v } in cells of the finest level.
 * From coarse to fine, each round compares the two and moves every cell the way its neighbourhood
 * agrees on. Cells with nothing to go by take the motion around them.
 */
export function motion(from, to) {
  let u, v;
  for (let l = from.length - 1; l >= 0; l--) {
    const { map: a, w, h } = from[l], b = to[l].map, n = w * h, before = from[l + 1];
    if (!before) { u = new Float32Array(n); v = new Float32Array(n); } else {
      u = resize(u, before.w, before.h, w, h).map((x) => (x * w) / before.w);
      v = resize(v, before.w, before.h, w, h).map((x) => (x * h) / before.h);
    }
    for (let round = 0; round < 3; round++) {
      const there = new Float32Array(n), both = new Float32Array(n);
      for (let r = 0, i = 0; r < h; r++) for (let c = 0; c < w; c++, i++) { there[i] = at(b, w, h, c + u[i], r + v[i]); both[i] = (there[i] + a[i]) / 2; }
      const xx = new Float32Array(n), xy = new Float32Array(n), yy = new Float32Array(n), xt = new Float32Array(n), yt = new Float32Array(n);
      for (let r = 1; r < h - 1; r++) for (let c = 1; c < w - 1; c++) {
        const i = r * w + c, x = (both[i + 1] - both[i - 1]) / 2, y = (both[i + w] - both[i - w]) / 2, t = there[i] - a[i], k = 1 / (1 + (t / 0.6) ** 2);
        xx[i] = x * x * k; xy[i] = x * y * k; yy[i] = y * y * k; xt[i] = x * t * k; yt[i] = y * t * k;
      }
      const [A, B, C, D, E] = [xx, xy, yy, xt, yt].map((m) => blur(m, w, h, 2.4));
      const trust = new Float32Array(n);
      for (let i = 0; i < n; i++) {
        const p = A[i] + 0.004, q = C[i] + 0.004, det = p * q - B[i] * B[i];
        u[i] += clamp(-(q * D[i] - B[i] * E[i]) / det, -1.5, 1.5);
        v[i] += clamp(-(p * E[i] - B[i] * D[i]) / det, -1.5, 1.5);
        trust[i] = det / (p + q) + 1e-4;
      }
      const total = blur(trust, w, h, 2), U = blur(u.map((x, i) => x * trust[i]), w, h, 2), V = blur(v.map((x, i) => x * trust[i]), w, h, 2);
      for (let i = 0; i < n; i++) { u[i] = U[i] / total[i]; v[i] = V[i] / total[i]; }
    }
  }
  return { u, v };
}

export class Follower {
  /** `size` is the long side of the sheet in mm. */
  constructor({ width, height, size, seed = 7 }) {
    const k = SMALL / Math.max(width, height);
    Object.assign(this, { width, height, w: Math.round(width * k), h: Math.round(height * k), rand: random(seed), points: [], count: 0, keys: 0, last: null });
    this.mm = size / Math.max(this.w, this.h); // of one small cell
  }

  /**
   * The next frame, as lightness from 0 to 1. Gives it back with the noise taken out that the frame
   * before does not share, so tones do not shimmer.
   */
  add(luma) {
    const { w, h, width, height } = this, k = this.count++, grey = resize(luma, width, height, w, h), now = pyramid(marks(grey, w, h), w, h), before = this.last;
    let out = luma, fresh = !before;
    if (before) {
      const ahead = motion(before.now, now), back = motion(now, before.now);
      // A cut: after all the moving about, the two still do not look alike.
      let same = 0, a2 = 0, b2 = 0;
      for (let r = 0, i = 0; r < h; r++) for (let c = 0; c < w; c++, i++) { const a = now[0].map[i], b = at(before.now[0].map, w, h, c + back.u[i], r + back.v[i]); same += a * b; a2 += a * a; b2 += b * b; }
      fresh = same / Math.sqrt(a2 * b2 + 1e-9) < 0.45;
      if (fresh) for (const p of this.points) { if (p.died === undefined) { p.died = k; p.cut = true; } } else {
        this.move(ahead, back, k);
        const kx = w / width, ky = h / height, old = before.luma;
        out = new Float32Array(luma.length);
        for (let y = 0, i = 0; y < height; y++) for (let x = 0; x < width; x++, i++) {
          const c = (x + 0.5) * kx - 0.5, r = (y + 0.5) * ky - 0.5, was = at(old, width, height, x + at(back.u, w, h, c, r) / kx, y + at(back.v, w, h, c, r) / ky), d = (was - luma[i]) / 0.05;
          out[i] = luma[i] + (was - luma[i]) * 0.62 * Math.exp(-d * d);
        }
      }
    }
    this.last = { now, luma: out };
    this.settle(grey, k, fresh);
    return out;
  }

  /** Take every point along. One that cannot be found again from where it went is let go. */
  move({ u, v }, back, k) {
    const { w, h } = this;
    for (const p of this.points) {
      if (p.died !== undefined) continue;
      const [x, y] = p.path[p.path.length - 1], dx = at(u, w, h, x, y), dy = at(v, w, h, x, y), X = x + dx, Y = y + dy, off = Math.hypot(dx + at(back.u, w, h, X, Y), dy + at(back.v, w, h, X, Y));
      p.doubt = Math.max(0, p.doubt * 0.8 + off - 0.5 - 0.1 * Math.hypot(dx, dy));
      if (X < 0.5 || Y < 0.5 || X > w - 1.5 || Y > h - 1.5 || p.doubt > 1.6) p.died = k; else p.path.push([X, Y]);
    }
  }

  /** Where points have bunched up the newer ones go, and where there is room again new ones come. */
  settle(grey, k, fresh) {
    const { w, h, rand, mm } = this, slope = new Float32Array(w * h), CELL = 6, wide = Math.ceil(w / CELL), grid = new Map();
    for (let r = 1; r < h - 1; r++) for (let c = 1; c < w - 1; c++) { const i = r * w + c; slope[i] = Math.hypot(grey[i + 1] - grey[i - 1], grey[i + w] - grey[i - w]) / (0.15 + grey[i]) ** 0.4; }
    const near = blur(slope, w, h, 1.6), top = Float32Array.from(near).sort()[Math.floor(near.length * 0.9)] || 1;
    const busy = (x, y) => clamp(at(near, w, h, x, y) / top, 0, 1), space = (x, y) => (7 - 3.6 * busy(x, y)) / mm;
    const crowded = (x, y, room) => {
      const n = Math.ceil(room / CELL), c = Math.floor(x / CELL), r = Math.floor(y / CELL);
      for (let j = r - n; j <= r + n; j++) for (let i = c - n; i <= c + n; i++) for (const [a, b] of (i >= 0 && i < wide && grid.get(j * wide + i)) || []) if ((a - x) ** 2 + (b - y) ** 2 < room * room) return true;
      return false;
    };
    const put = (x, y) => { const i = Math.floor(y / CELL) * wide + Math.floor(x / CELL); if (!grid.has(i)) grid.set(i, []); grid.get(i).push([x, y]); };
    for (const p of this.points) {
      if (p.died !== undefined) continue;
      const [x, y] = p.path[p.path.length - 1];
      if (crowded(x, y, space(x, y) * 0.45)) { p.died = k; p.path.pop(); } else put(x, y);
    }
    for (let n = fresh ? 14000 : 1500; n > 0; n--) {
      const x = rand.range(1, w - 2), y = rand.range(1, h - 2);
      if (crowded(x, y, space(x, y))) continue;
      put(x, y);
      this.points.push({ key: ++this.keys, born: k, whole: fresh, path: [[x, y]], doubt: 0, interest: busy(x, y) });
    }
  }

  /**
   * The points of frame `k`, once AHEAD more frames are known or there are no more: { key, x, y (0 to 1),
   * size, interest, choose }. `choose` marks the one frame in which a point is to pick its part of the ruler.
   */
  at(k) {
    const { w, h } = this, out = [];
    for (const p of this.points) {
      const { born, died = Infinity, path } = p;
      if (k < born || k >= died) continue;
      // Evened out over as many frames before as after, so nothing lags.
      const m = Math.min(3, k - born, born + path.length - 1 - k);
      let x = 0, y = 0, sum = 0;
      for (let d = -m; d <= m; d++) { const g = Math.exp(-(d * d) / 3), [a, b] = path[k + d - born]; x += a * g; y += b * g; sum += g; }
      const age = p.whole ? RAMP : k - born + 1, left = p.cut ? RAMP : died - k;
      out.push({ key: p.key, x: (x / sum + 0.5) / w, y: (y / sum + 0.5) / h, size: 0.12 + 0.88 * smooth(Math.min(age, left) / RAMP), interest: p.interest, choose: k === Math.min(born + 4, died - 1, this.count - 1) });
    }
    return out;
  }

  /** Forget the points that were gone before frame `k`. */
  forget(k) { this.points = this.points.filter((p) => !(p.died <= k)); }
}
