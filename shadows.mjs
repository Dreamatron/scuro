// Reads the shadows of a picture as shapes, the way someone drawing would block them in.
//
// Squint until only two values are left, and the line between them is the shadow's edge. Where
// the form turns slowly out of the light, that edge is soft: the terminator. Just past it lies the
// core shadow, the darkest band, and beyond that the shadow lifts a little with reflected light.
// A shadow thrown by something else has a hard edge and no such band.

import { blur, clamp } from './maps.mjs';

const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

/** The value that best splits a list from 0 to 1 into two groups. */
function split(values) {
  const bins = new Float64Array(128);
  let count = 0, sum = 0;
  for (const v of values) if (v > 0.04) { const b = Math.min(127, Math.floor(v * 128)); bins[b]++; count++; sum += b; }
  let below = 0, part = 0, best = 64, most = -1;
  for (let b = 0; b < 127; b++) {
    below += bins[b]; part += b * bins[b];
    if (!below || below === count) continue;
    const between = below * (count - below) * (part / below - (sum - part) / (count - below)) ** 2;
    if (between > most) { most = between; best = b + 1; }
  }
  return best / 128;
}

/** Smooth away texture and small marks but keep the hard edges of large shapes. */
function squint(map, w, h, sigma, keep) {
  const mean = blur(map, w, h, sigma), square = blur(map.map((v) => v * v), w, h, sigma), a = mean.map((m, i) => { const v = Math.max(0, square[i] - m * m); return v / (v + keep); });
  const ka = blur(a, w, h, sigma * 0.6), kb = blur(a.map((k, i) => mean[i] * (1 - k)), w, h, sigma * 0.6);
  return map.map((v, i) => ka[i] * v + kb[i]);
}

/** Give every patch of the mask smaller than `least` cells to what is around it. */
function drop(mask, w, h, least) {
  const seen = new Uint8Array(mask.length), queue = new Int32Array(mask.length);
  for (let start = 0; start < mask.length; start++) {
    if (seen[start]) continue;
    const value = mask[start];
    let end = 0;
    queue[end++] = start; seen[start] = 1;
    for (let k = 0; k < end; k++) {
      const i = queue[k], c = i % w;
      for (const j of [c ? i - 1 : -1, c < w - 1 ? i + 1 : -1, i - w, i + w]) if (j >= 0 && j < mask.length && !seen[j] && mask[j] === value) { seen[j] = 1; queue[end++] = j; }
    }
    if (end < least) for (let k = 0; k < end; k++) mask[queue[k]] = 1 - value;
  }
}

/** Steps to the nearest cell where `mask` is `value`. */
function away(mask, w, h, value) {
  const d = new Float32Array(mask.length), at = (r, c) => (r < 0 || c < 0 || r >= h || c >= w ? 1e6 : d[r * w + c]);
  for (let i = 0; i < d.length; i++) d[i] = mask[i] === value ? 0 : 1e6;
  for (let r = 0; r < h; r++) for (let c = 0; c < w; c++) { const i = r * w + c; if (d[i]) d[i] = Math.min(d[i], at(r, c - 1) + 1, at(r - 1, c) + 1, at(r - 1, c - 1) + 1.414, at(r - 1, c + 1) + 1.414); }
  for (let r = h - 1; r >= 0; r--) for (let c = w - 1; c >= 0; c--) { const i = r * w + c; if (d[i]) d[i] = Math.min(d[i], at(r, c + 1) + 1, at(r + 1, c) + 1, at(r + 1, c + 1) + 1.414, at(r + 1, c - 1) + 1.414); }
  return d;
}

/**
 * The shadows in `dark`, a map of `w` by `h` cells, `grid` cells to a millimetre, of a picture
 * `size` mm long. Comes back as maps of the same shape:
 *   depth  mm into the shadow from its edge, less than 0 in the light
 *   core   0 to 1, how much of a core shadow there is here
 *   gx, gy the way into the shadow
 *   near   0 to 1, how close the edge is
 *   firm   0 to 1, how clearly light and shadow part at the nearest edge
 * and `shade`, the value the picture was split at, which can be given to the pictures after it.
 */
export function shadows(dark, w, h, { grid, size, shade }) {
  const band = size * 0.024, mass = squint(dark, w, h, size * 0.012 * grid, 0.02), at = shade ?? clamp(split(mass), 0.3, 0.72);
  let mask = Uint8Array.from(mass, (v) => (v > at ? 1 : 0));
  // Even out the edge, then forget anything too small to be a shape.
  mask = Uint8Array.from(blur(Float32Array.from(mask), w, h, size * 0.0055 * grid), (v) => (v > 0.5 ? 1 : 0));
  drop(mask, w, h, (size * 0.036 * grid) ** 2);
  const inside = away(mask, w, h, 0), outside = away(mask, w, h, 1), depth = inside.map((v, i) => (mask[i] ? v - 0.5 : 0.5 - outside[i]) / grid);
  const even = blur(depth.map((v) => clamp(v, -band * 3, band * 3)), w, h, 1.3 * grid), gx = new Float32Array(w * h), gy = gx.slice();
  // How hard the edge is where it lies, and how far apart its two sides are, passed on to what is beside it.
  const steep = gx.slice(), step = gx.slice(), edge = gx.slice(), crisp = blur(dark, w, h, 0.45 * grid), broad = blur(dark, w, h, band * 0.4 * grid);
  const reaches = [0.8, 2.4].map((k) => band * k * grid); // a slow turn only shows over a longer way
  for (let r = 1; r < h - 1; r++) for (let c = 1; c < w - 1; c++) {
    const i = r * w + c, x = even[i + 1] - even[i - 1], y = even[i + w] - even[i - w], n = Math.hypot(x, y) || 1;
    gx[i] = x / n; gy[i] = y / n;
    if (Math.abs(depth[i]) > 0.8) continue;
    edge[i] = 1;
    const tone = (k) => broad[clamp(Math.round(r + gy[i] * k), 0, h - 1) * w + clamp(Math.round(c + gx[i] * k), 0, w - 1)];
    step[i] = Math.max(...reaches.map((k) => tone(k) - tone(-k)));
    steep[i] = (Math.hypot(crisp[i + 1] - crisp[i - 1], crisp[i + w] - crisp[i - w]) / 2) * grid;
  }
  const lay = blur(edge, w, h, band * 0.45 * grid), hard = blur(steep, w, h, band * 0.45 * grid), apart = blur(step, w, h, band * 0.45 * grid);
  const firm = apart.map((v, i) => (lay[i] > 0.002 ? smooth(0.05, 0.2, v / lay[i]) : 1));
  const core = depth.map((d, i) => firm[i] * smooth(-0.6, band * 0.4, d) * (1 - smooth(band * 0.6, band * 2, d)) * (1 - 0.75 * smooth(0.16, 0.34, hard[i] / (lay[i] + 1e-4))));
  const near = depth.map((d, i) => firm[i] * Math.exp(-((d / (band * 1.25)) ** 2)));
  return { depth, firm, core, gx, gy, near, band, shade: at };
}
