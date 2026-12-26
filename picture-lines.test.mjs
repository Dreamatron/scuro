import assert from 'node:assert/strict';
import test from 'node:test';
import { RULER, edgePoint, toSVG } from './ruler-lines.mjs';
import { MIXES, drawPicture, greyscale, longSide, mixFor } from './picture-lines.mjs';

// A dark ball on a pale ground that gets darker toward the bottom.
function ball(width, height) {
  const luma = new Float32Array(width * height), r = Math.min(width, height) * 0.3;
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const dx = x - width / 2, dy = y - height / 2, d = Math.hypot(dx, dy);
    luma[y * width + x] = d < r ? 0.12 + 0.25 * Math.max(0, (-dx - dy) / r) : 0.95 - 0.35 * (y / height);
  }
  return { width, height, luma };
}
const wide = ball(300, 200), tall = ball(160, 240), size = 120;
const drawings = [drawPicture(wide, { size, seed: 1 }), drawPicture(wide, { size, seed: 7 }), drawPicture(tall, { size, seed: 3 })];

test('the same picture and seed give the same drawing, another seed does not', () => {
  assert.equal(toSVG(drawPicture(wide, { size, seed: 7 })), toSVG(drawings[1]));
  assert.notEqual(toSVG(drawings[0]), toSVG(drawings[1]));
});

test('the sheet has the shape of the picture', () => {
  for (const [d, p] of [[drawings[0], wide], [drawings[2], tall]]) {
    assert.ok(Math.abs(d.options.width / d.options.height - p.width / p.height) < 0.02);
    assert.ok(Math.abs(Math.max(d.options.width, d.options.height) - size) < 0.01);
  }
});

test('every line is a placement of the one ruler edge, drawn with one pen', () => {
  for (const d of drawings) for (const s of d.strokes) {
    assert.equal(s.kind, 'line');
    assert.ok(Math.abs(s.width / d.options.pen - 1) <= 0.08, 'more than the wobble of a real nib');
    assert.ok(s.s0 >= -RULER.half && s.s1 <= RULER.half && s.s1 > s.s0);
    for (const [i, at] of [[0, s.s0], [s.points.length - 1, s.s1]]) {
      const [x, y] = edgePoint(s.pose, at), [px, py] = s.points[i];
      assert.ok(Math.hypot(x - px, y - py) < 0.06, 'line end strays from the edge');
    }
  }
});

test('nothing leaves the sheet, and the patches list every line once', () => {
  for (const d of drawings) {
    const { width, height } = d.options;
    for (const s of d.strokes) for (const [x, y] of s.points) assert.ok(x > 0 && y > 0 && x < width && y < height);
    let next = 0;
    for (const [i, p] of d.sections.entries()) {
      assert.equal(p.from, next);
      assert.ok(p.to > p.from);
      for (let k = p.from; k < p.to; k++) assert.equal(d.strokes[k].section, i);
      next = p.to;
    }
    assert.equal(next, d.strokes.length);
  }
});

test('lines from different patches do not cut across each other', () => {
  for (const d of drawings) {
    const share = crossings(d) / d.strokes.length;
    assert.ok(share < 0.02, `${(share * 100).toFixed(1)}% of the lines cross another patch`);
  }
});

test('dark parts of the picture get more ink than light ones', () => {
  for (const [d, p] of [[drawings[1], wide], [drawings[2], tall]]) {
    const { width: w, height: h } = d.options, r = (Math.min(w, h) * 0.3) ** 2;
    let inside = 0, outside = 0;
    for (const s of d.strokes) for (let i = 1; i < s.points.length; i++) {
      const [ax, ay] = s.points[i - 1], [bx, by] = s.points[i], long = Math.hypot(bx - ax, by - ay) * s.width;
      if (((ax + bx) / 2 - w / 2) ** 2 + ((ay + by) / 2 - h / 2) ** 2 < r) inside += long; else outside += long;
    }
    inside /= Math.PI * r; outside /= w * h - Math.PI * r;
    assert.ok(inside > outside * 1.8, `${inside.toFixed(2)} inside the ball, ${outside.toFixed(2)} around it`);
  }
});

test('the darkness comes from how close the lines are, not from thicker lines', () => {
  for (const d of drawings) {
    const { width: w, height: h } = d.options, r = Math.min(w, h) * 0.3, tally = [[0, 0], [0, 0]];
    for (const s of d.strokes) {
      const [x, y] = edgePoint(s.pose, (s.s0 + s.s1) / 2), side = tally[Math.hypot(x - w / 2, y - h / 2) < r ? 0 : 1];
      side[0] += s.width; side[1]++;
    }
    assert.ok(Math.abs(tally[0][0] / tally[0][1] / (tally[1][0] / tally[1][1]) - 1) < 0.02);
  }
});

test('plain and extreme pictures still work', () => {
  const flat = (v) => ({ width: 90, height: 60, luma: new Float32Array(5400).fill(v) });
  for (const p of [flat(0), flat(0.5), flat(1)]) {
    const d = drawPicture(p, { size: 90 });
    for (const s of d.strokes) for (const [x, y] of s.points) assert.ok(Number.isFinite(x) && Number.isFinite(y));
  }
  for (const o of [{ folds: 0 }, { folds: 2 }, { contrast: 0 }, { contrast: 1 }, { pen: 0.6, step: 0.67 }]) assert.ok(drawPicture(wide, { size, ...o }).strokes.length > 100, JSON.stringify(o));
});

/** How many times a line passes through a line of another patch. */
function crossings(d) {
  const cell = 4, bins = new Map();
  let n = 0;
  for (const s of d.strokes) for (let i = 1; i < s.points.length; i++) {
    const a = s.points[i - 1], b = s.points[i], seg = { a, b, section: s.section }, seen = new Set();
    for (let x = Math.floor(Math.min(a[0], b[0]) / cell); x <= Math.max(a[0], b[0]) / cell; x++) for (let y = Math.floor(Math.min(a[1], b[1]) / cell); y <= Math.max(a[1], b[1]) / cell; y++) {
      const key = x * 1000 + y, list = bins.get(key) ?? [];
      for (const o of list) if (o.section !== s.section && !seen.has(o)) { seen.add(o); if (cut(a, b, o.a, o.b)) n++; }
      list.push(seg);
      bins.set(key, list);
    }
  }
  return n;
}
function cut(a, b, c, d) {
  const side = (p, q, r) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
  return side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0;
}

// A picture from a function of x and y, 0 to 1, that gives [red, green, blue] from 0 to 255.
function colours(width, height, at) {
  const rgba = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) rgba.set([...at(x / width, y / height), 255], (y * width + x) * 4);
  return rgba;
}
const flat = (v) => ({ width: 90, height: 60, luma: new Float32Array(90 * 60).fill(v) });

test('a blank white picture gets no lines, and a black one is not blank', () => {
  assert.equal(drawPicture(flat(1), { size, contrast: 0.8 }).strokes.length, 0);
  assert.ok(drawPicture(flat(0), { size, contrast: 0.8 }).strokes.length > 50);
});

test('the darker of two plain pictures gets more ink', () => {
  const ink = (v) => drawPicture(flat(v), { size }).strokes.reduce((sum, s) => sum + s.s1 - s.s0, 0);
  assert.ok(ink(0.9) < ink(0.6) && ink(0.6) < ink(0.1));
});

test('true white next to a dark shape stays bare', () => {
  const width = 200, height = 120, luma = new Float32Array(width * height).fill(1);
  for (let y = 0; y < height; y++) for (let x = 0; x < 80; x++) luma[y * width + x] = 0.2;
  const d = drawPicture({ width, height, luma }, { size, contrast: 0.8 }), edge = (80 / width) * d.options.width;
  assert.ok(d.strokes.length > 50);
  for (const s of d.strokes) for (const [x] of s.points) assert.ok(x < edge + 3, `ink ${(x - edge).toFixed(1)} mm into the white`);
});

test('two colours of the same grey are told apart', () => {
  const width = 80, height = 60, rgba = colours(width, height, (x) => (x < 0.5 ? [200, 60, 60] : [40, 141, 60]));
  const gap = (luma) => Math.abs(luma[0] - luma[width - 1]);
  assert.ok(gap(greyscale(rgba, width, height, 'natural')) < 0.02);
  assert.ok(gap(greyscale(rgba, width, height)) > 0.25);
  assert.deepEqual(greyscale(rgba, width, height), greyscale(rgba, width, height, mixFor(rgba, width, height)));
  for (const mix of [...Object.values(MIXES), mixFor(rgba, width, height)]) assert.ok(Math.abs(mix[0] + mix[1] + mix[2] - 1) < 1e-9);
});

test('see-through parts of a picture count as white', () => {
  assert.deepEqual([...greyscale(new Uint8ClampedArray([0, 0, 0, 0, 0, 0, 0, 255]), 2, 1, 'natural')], [1, 0]);
});

test('detailed parts are drawn before plain ones', () => {
  const width = 240, height = 160, luma = new Float32Array(width * height).fill(0.55);
  // Fine checks in the right half, and nothing but grey in the left.
  for (let y = 0; y < height; y++) for (let x = 130; x < width; x++) luma[y * width + x] = (x >> 3) + (y >> 3) & 1 ? 0.95 : 0.1;
  const d = drawPicture({ width, height, luma }, { size: 160, seed: 5 }), half = d.options.width / 2;
  // How far through the drawing the lines of the plain half come, on average.
  const plain = d.strokes.flatMap((s, i) => (s.points[0][0] < half ? [i / d.strokes.length] : []));
  assert.ok(plain.length > 50);
  assert.ok(plain.reduce((a, b) => a + b, 0) / plain.length > 0.85);
});

test('a page of any shape gets about the same amount of paper', () => {
  const area = (w, h) => { const l = longSide(w, h, 330); return l * l * (Math.min(w, h) / Math.max(w, h)); };
  assert.ok(Math.abs(area(300, 200) / area(200, 300) - 1) < 1e-9);
  assert.ok(Math.abs(area(300, 200) / area(400, 400) - 1) < 0.02);
});
