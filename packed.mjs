// A drawing as plain lists of numbers. A minute of film has millions of lines, too many to keep one by one.

/** A drawing as three lists: the width of each line, how many points it has, and all the points. */
export function pack({ options: { width, height }, strokes }) {
  const widths = Float32Array.from(strokes, (s) => s.width), counts = Uint16Array.from(strokes, (s) => s.points.length), points = new Float32Array(counts.reduce((sum, n) => sum + n, 0) * 2);
  let at = 0;
  for (const s of strokes) for (const [x, y] of s.points) { points[at++] = x; points[at++] = y; }
  return { width, height, widths, counts, points };
}

/** The drawing again, as it was before pack(). */
export function unpack({ width, height, widths, counts, points }) {
  let at = 0;
  return { options: { width, height }, mirrored: false, strokes: Array.from(widths, (w, i) => ({ kind: 'line', width: w, points: Array.from({ length: counts[i] }, () => [points[at++], points[at++]]) })) };
}
