import assert from 'node:assert/strict';
import test from 'node:test';
import { RULER, edgePoint, toSVG } from './ruler-lines.mjs';
import { MIXES, drawPicture, greyscale, longSide, mixFor, sheet } from './picture-lines.mjs';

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
// Starting points spread over the sheet, as something that moves would bring them along.
const starts = (dx = 0) => Array.from({ length: 60 }, (_, i) => ({ key: i + 1, x: 6 + ((i * 37) % 108) + dx, y: 5 + ((i * 23) % 70), turn: ((i % 7) - 3) * 0.4, s: ((i * 53) % 200) - 100 }));
const pinned = sheet(wide, { size, seed: 7 }).draw(undefined, starts());
const drawings = [drawPicture(wide, { size, seed: 1 }), drawPicture(wide, { size, seed: 7 }), drawPicture(tall, { size, seed: 3 }), pinned];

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

test('patches begin where they are told to, with the part of the edge they are given', () => {
  const from = { key: 1, x: 60, y: 40, turn: 0.3, s: 20 }, { strokes } = sheet(wide, { size }).draw(undefined, [from]);
  const line = strokes.find((s) => Math.abs(s.pose.turn + Math.atan(RULER.df(from.s)) - from.turn) < 1e-9 && Math.hypot(edgePoint(s.pose, from.s)[0] - from.x, edgePoint(s.pose, from.s)[1] - from.y) < 1e-6);
  assert.ok(line, 'no line runs through the starting point');
});

test('tones held from one picture are used for the next', () => {
  const { tone } = sheet(wide, { size }).map, dim = { ...wide, luma: wide.luma.map((v) => v * 0.6) }, ink = (m) => m.dark.reduce((a, b) => a + b);
  assert.deepEqual(sheet(dim, { size, tone }).map.tone, tone);
  assert.ok(ink(sheet(dim, { size, tone }).map) > ink(sheet(dim, { size }).map) * 1.2, 'a darker picture was balanced back to grey');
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

// A white ball lit from the upper left: its far side turns slowly out of the light.
const lit = (() => {
  const width = 240, height = 240, luma = new Float32Array(width * height).fill(1), r = 96;
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const u = (x - 120) / r, v = (y - 120) / r, z = 1 - u * u - v * v;
    if (z > 0) luma[y * width + x] = 0.12 + 0.8 * Math.max(0, (-u * 0.6 - v * 0.5 + Math.sqrt(z) * 0.45) / 0.9);
  }
  const s = sheet({ width, height, luma }, { size: 160, seed: 4 });
  return { map: s.map, art: s.draw() };
})();
const cellOf = ({ cols }, x, y) => Math.floor(y * 4) * cols + Math.floor(x * 4);

test('a strip stays in the shadow it starts in, or in the light', () => {
  const { map, art } = lit;
  let across = 0;
  for (const s of art.strokes) {
    let least = Infinity, most = -Infinity;
    for (let k = s.s0; k <= s.s1; k += 0.5) { const [x, y] = edgePoint(s.pose, k), d = map.depth[cellOf(map, x, y)]; least = Math.min(least, d); most = Math.max(most, d); }
    if (least < -1.2 && most > 1.2) across++;
  }
  assert.ok(across / art.strokes.length < 0.005, `${across} of ${art.strokes.length} lines run from the light into the shadow`);
});

test('the core shadow is drawn first, then the rest of the shadow, then the light', () => {
  const { map, art } = lit, when = { core: [], shadow: [], light: [] };
  for (const [i, s] of art.strokes.entries()) {
    const c = cellOf(map, ...edgePoint(s.pose, (s.s0 + s.s1) / 2));
    when[map.depth[c] < 0 ? 'light' : map.core[c] > 0.5 ? 'core' : 'shadow'].push(i / art.strokes.length);
  }
  const mean = (list) => list.reduce((a, b) => a + b, 0) / list.length;
  assert.ok(when.core.length > 20 && when.light.length > 100);
  assert.ok(mean(when.core) < mean(when.shadow) && mean(when.shadow) < mean(when.light), JSON.stringify(Object.fromEntries(Object.entries(when).map(([k, v]) => [k, mean(v)]))));
});

test('the core is the darkest band, and it runs along the edge of the shadow', () => {
  const { map, art } = lit, tone = { core: [0, 0], past: [0, 0], light: [0, 0] };
  for (let y = 0; y < map.ih; y++) for (let x = 0; x < map.iw; x++) {
    if (Math.hypot(x - 120, y - 120) > 84) continue; // away from the outline
    const c = cellOf(map, (x + 0.5) * map.scale, (y + 0.5) * map.scale), t = tone[map.core[c] > 0.7 ? 'core' : map.depth[c] > map.band * 2 ? 'past' : map.depth[c] < -4 ? 'light' : ''];
    if (t) { t[0] += map.dark[y * map.iw + x]; t[1]++; }
  }
  const mean = ([sum, n]) => sum / n;
  assert.ok(tone.core[1] > 200 && tone.past[1] > 200);
  assert.ok(mean(tone.core) > mean(tone.past) + 0.03 && mean(tone.past) > mean(tone.light) + 0.2, JSON.stringify(tone));
  // Along the edge of the shadow means square to the way into it, which here is the way the light travels.
  let along = 0, all = 0;
  for (const s of art.strokes) {
    const k = (s.s0 + s.s1) / 2, [x, y] = edgePoint(s.pose, k), c = cellOf(map, x, y);
    if (map.core[c] < 0.7 || Math.hypot(x / map.scale - 120, y / map.scale - 120) > 60) continue;
    const h = s.pose.turn + Math.atan(RULER.df(k)), long = s.s1 - s.s0;
    all += long; if (Math.abs(Math.cos(h) * 0.77 + Math.sin(h) * 0.64) < 0.5) along += long;
  }
  assert.ok(along / all > 0.8, `${Math.round((along / all) * 100)}% of the core runs along it`);
});

test('black and empty stays black, with no line left out', () => {
  // The same ball, lit, in front of a wall that is black in itself, and of one that is only dark.
  const [black, dark] = [0.03, 0.2].map((wall) => sheet({ ...wide, luma: wide.luma.map((v, i) => (Math.hypot((i % 300) - 150, Math.floor(i / 300) - 100) < 60 ? 0.35 + v : wall)) }, { size, contrast: 0.8 }));
  const wall = ({ map }) => Math.min(...Array.from({ length: 40 }, (_, y) => map.dark[(y * 5) * map.iw + 20]));
  assert.ok(wall(black) > 0.99, `${wall(black)}`); assert.ok(wall(dark) < 0.97, `${wall(dark)}`);
  const ink = ({ strokes }) => strokes.reduce((sum, s) => sum + (s.points.every(([x]) => x < 20) ? (s.s1 - s.s0) * s.width : 0), 0);
  assert.ok(ink(black.draw()) > ink(dark.draw()) * 1.1);
});

test('shadows can be left out', () => {
  const { map } = sheet(wide, { size, shape: 0 });
  assert.equal(map.depth, null);
  assert.ok(drawPicture(wide, { size, shape: 0 }).strokes.length > 100);
});

test('a page of any shape gets about the same amount of paper', () => {
  const area = (w, h) => { const l = longSide(w, h, 330); return l * l * (Math.min(w, h) / Math.max(w, h)); };
  assert.ok(Math.abs(area(300, 200) / area(200, 300) - 1) < 1e-9);
  assert.ok(Math.abs(area(300, 200) / area(400, 400) - 1) < 0.02);
});
