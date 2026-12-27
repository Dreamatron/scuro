// Small tools for maps: flat lists of values, row by row.

export const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

/** A soft blur, `sigma` cells wide. */
export function blur(src, w, h, sigma) {
  // Three box passes are close enough to a Gaussian.
  const r = Math.max(1, Math.round(Math.sqrt((sigma * sigma * 12) / 3 + 1) / 2 - 0.5)), n = 2 * r + 1, sums = new Float64Array(w);
  let a = Float32Array.from(src), b = new Float32Array(src.length);
  for (let pass = 0; pass < 3; pass++) {
    for (let y = 0; y < h; y++) {
      const first = y * w, last = first + w - 1;
      let sum = 0;
      for (let i = -r; i <= r; i++) sum += a[first + clamp(i, 0, w - 1)];
      for (let i = first; i <= last; i++) { b[i] = sum / n; sum += a[i + r + 1 > last ? last : i + r + 1] - a[i - r < first ? first : i - r]; }
    }
    // Down the columns, all of them at once: a map is stored in rows.
    sums.fill(0);
    for (let i = -r; i <= r; i++) { const row = clamp(i, 0, h - 1) * w; for (let x = 0; x < w; x++) sums[x] += b[row + x]; }
    for (let y = 0; y < h; y++) {
      const row = y * w, next = Math.min(y + r + 1, h - 1) * w, gone = Math.max(y - r, 0) * w;
      for (let x = 0; x < w; x++) { a[row + x] = sums[x] / n; sums[x] += b[next + x] - b[gone + x]; }
    }
  }
  // The running sums round off, which can leave a flat area a hair below its lowest value.
  let least = Infinity;
  for (const v of src) if (v < least) least = v;
  for (let i = 0; i < a.length; i++) if (a[i] < least) a[i] = least;
  return a;
}
