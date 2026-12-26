import assert from 'node:assert/strict';
import test from 'node:test';
import { DEFAULTS, RULER, clearance, draw, edgePoint, rulerOutline, toSVG } from './ruler-lines.mjs';

const drawings = [1, 7, 12, 28].map((seed) => draw({ seed }));

test('the same seed gives the same drawing, another seed does not', () => {
  assert.equal(toSVG(draw({ seed: 7 })), toSVG(drawings[1]));
  assert.notEqual(toSVG(drawings[0]), toSVG(drawings[1]));
});

test('every line is a placement of the one ruler edge', () => {
  for (const d of drawings) for (const s of d.strokes) {
    if (s.kind !== 'line') continue;
    assert.ok(s.s0 >= -RULER.half && s.s1 <= RULER.half && s.s1 > s.s0);
    for (const [i, at] of [[0, s.s0], [s.points.length - 1, s.s1]]) {
      const [x, y] = edgePoint(s.pose, at), [px, py] = s.points[i];
      assert.ok(Math.hypot((d.mirrored ? DEFAULTS.width - x : x) - px, y - py) < 0.06, 'line end strays from the edge');
    }
  }
});

test('the ruler is long enough: no line stops because the ruler ran out', () => {
  for (const d of drawings) for (const s of d.strokes) {
    if (s.kind === 'line') assert.ok(Math.abs(s.s0) < RULER.half - 0.6 && Math.abs(s.s1) < RULER.half - 0.6);
  }
});

test('nothing leaves the page and no patch is left blank', () => {
  for (const d of drawings) {
    for (const s of d.strokes) for (const [x, y] of s.points) assert.ok(x > 0 && y > 0 && x < DEFAULTS.width && y < DEFAULTS.height);
    const widest = clearance(DEFAULTS, d.strokes).reduce((a, v) => Math.max(a, v), 0);
    assert.ok(widest < DEFAULTS.gap, `${(widest * 2).toFixed(2)} mm of bare paper, seed ${d.options.seed}`);
  }
});

test('pebbles touch without overlapping', () => {
  for (const d of drawings) {
    const list = d.strokes.filter((s) => s.kind === 'pebble').map((s) => {
      const p = s.points.slice(0, 14), x = p.reduce((a, q) => a + q[0], 0) / 14, y = p.reduce((a, q) => a + q[1], 0) / 14;
      return { x, y, r: p.reduce((a, q) => a + Math.hypot(q[0] - x, q[1] - y), 0) / 14 };
    });
    assert.ok(list.length > 200);
    for (let i = 0; i < list.length; i++) for (let j = 0; j < i; j++) {
      const gap = Math.hypot(list[i].x - list[j].x, list[i].y - list[j].y);
      assert.ok(gap > (list[i].r + list[j].r) * 0.85, 'two pebbles overlap');
    }
  }
});

test('the controls survive their extremes', () => {
  for (const o of [{ gap: 2 }, { gap: 0.7, pen: 0.2 }, { folds: 0 }, { folds: 1.8 }, { pebble: 2 }]) {
    const d = draw({ seed: 3, ...o });
    assert.ok(d.strokes.length > 300, JSON.stringify(o));
  }
});

test('the ruler shown is an even strip whose one side is the traced edge', () => {
  const points = rulerOutline(12), half = points.length / 2, edge = points.slice(0, half), far = points.slice(half);
  for (const [x, y] of edge) assert.ok(Math.abs(y - RULER.f(x)) < 1e-9);
  assert.deepEqual([edge[0][0], edge.at(-1)[0]], [-RULER.half, RULER.half]);
  for (const [x, y] of far) assert.ok(Math.abs(Math.min(...edge.map((p) => Math.hypot(p[0] - x, p[1] - y))) - 12) < 0.1);
});
