import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { AHEAD, Follower, motion } from './follow.mjs';
import { blur } from './maps.mjs';
import { mp4, yuv } from './movie.mjs';
import { pack, unpack } from './packed.mjs';
import { CUTS } from './sound-cuts.mjs';
import { Undo } from './undo.mjs';

// Soft blobs all over, moved by dx and dy pixels.
const W = 160, H = 120, spots = Array.from({ length: 70 }, (_, i) => [(i * 67) % 200 - 20, (i * 41) % 160 - 20, 4 + (i % 5) * 1.6, i % 2 ? 0.45 : -0.4]);
function scene(dx = 0, dy = 0, list = spots) {
  const out = new Float32Array(W * H);
  for (let y = 0, i = 0; y < H; y++) for (let x = 0; x < W; x++, i++) {
    let v = 0.5;
    for (const [a, b, r, much] of list) { const d = ((x - a - dx) ** 2 + (y - b - dy) ** 2) / (r * r); if (d < 9) v += much * Math.exp(-d); }
    out[i] = Math.min(1, Math.max(0, v));
  }
  return out;
}
/** One soft dot on a ground that is the same all over. */
const dot = (x, ground, much) => Float32Array.from({ length: W * H }, (_, i) => ground + much * Math.exp(-(((i % W) - x) ** 2 + (Math.floor(i / W) - 50) ** 2) / 9));
const middle = (list) => [...list].sort((a, b) => a - b)[list.length >> 1];

test('points ride along with what moves, and keep their keys', () => {
  const follower = new Follower({ width: W, height: H, size: 200 }), frames = 14;
  for (let k = 0; k < frames; k++) follower.add(scene(k * 1.5, k * 0.5));
  const from = new Map(follower.at(3).map((p) => [p.key, p])), both = follower.at(3 + 4).filter((p) => from.has(p.key));
  assert.ok(from.size > 60, `${from.size} points`);
  assert.ok(both.length > from.size * 0.75, `${both.length} of ${from.size} are still there`);
  assert.ok(Math.abs(middle(both.map((p) => (p.x - from.get(p.key).x) * W)) - 6) < 0.5);
  assert.ok(Math.abs(middle(both.map((p) => (p.y - from.get(p.key).y) * H)) - 2) < 0.4);
  assert.ok(frames > 7 + AHEAD - 1);
});

test('a dot moving on white paper keeps its tones', () => {
  // The averages over the white used to come out a hair below nothing, and the root of that is no number.
  const follower = new Follower({ width: W, height: H, size: 200 });
  for (let k = 0; k < 5; k++) assert.ok(follower.add(dot(60 + k, 1, -0.9)).every(Number.isFinite), `frame ${k}`);
});

test('an average is never lower than the lowest value', () => {
  for (const sigma of [2, 7, 16]) assert.ok(blur(dot(55, 0, 1), W, H, sigma).every((v) => v >= 0), `${sigma} cells wide`);
});

test('a cut lets every point go', () => {
  const follower = new Follower({ width: W, height: H, size: 200 }), other = spots.map(([a, b, r, much], i) => [b * 1.3, a * 0.6, 14 - r, i % 3 ? -much : much]);
  for (let k = 0; k < 4; k++) follower.add(scene(k));
  for (let k = 0; k < 4; k++) follower.add(scene(-k, 0, other));
  const before = new Set(follower.at(3).map((p) => p.key)), after = follower.at(4);
  assert.ok(after.length > 60);
  assert.equal(after.filter((p) => before.has(p.key)).length, 0);
});

test('a still picture does not move', () => {
  const level = [{ map: scene(), w: W, h: H }], { u, v } = motion(level, level);
  assert.ok(Math.max(...u.map(Math.abs), ...v.map(Math.abs)) < 1e-3);
});

test('a drawing is the same after it has been packed', () => {
  const strokes = [{ width: 0.25, points: [[1, 2], [3.5, 4]] }, { width: 0.5, points: [[0, 0], [1, 1], [2, 1.5]] }], back = unpack(pack({ options: { width: 30, height: 20 }, strokes }));
  assert.deepEqual(back.options, { width: 30, height: 20 });
  assert.deepEqual(back.strokes.map(({ width, points }) => ({ width, points })), strokes);
});

test('paper and ink keep their brightness in a film, and grey has no colour', () => {
  const data = new Uint8ClampedArray(4 * 2 * 4).fill(255);
  data.set([0, 0, 0, 255, 0, 0, 0, 255], 0); // two black pixels, the rest white
  const out = yuv({ data, width: 4, height: 2 });
  assert.deepEqual([...out.slice(0, 8)], [16, 16, 235, 235, 235, 235, 235, 235]);
  assert.deepEqual([...out.slice(8)], [128, 128, 128, 128]);
});

test('the film file is put together the way players expect', () => {
  const chunks = [5, 9, 3, 7].map((n, i) => ({ data: new Uint8Array(n).fill(i + 1), key: i === 0, at: [0, 2, 1, 3][i] }));
  const parts = mp4({ width: 1920, height: 1080, rate: 24, config: { description: new Uint8Array([1, 100, 0, 50, 255]), colorSpace: null }, chunks });
  const bytes = new Uint8Array(parts.flatMap((p) => [...p])), view = new DataView(bytes.buffer), found = {};
  const inside = new Set(['moov', 'trak', 'mdia', 'minf', 'stbl', 'dinf']);
  (function walk(at, end) {
    while (at < end) {
      const size = view.getUint32(at), name = String.fromCharCode(...bytes.slice(at + 4, at + 8));
      assert.ok(size >= 8 && at + size <= end, `${name} fits`);
      found[name] = { at: at + 8, size: size - 8 };
      if (inside.has(name)) walk(at + 8, at + size);
      at += size;
    }
    assert.equal(at, end);
  })(0, bytes.length);
  assert.equal(view.getUint32(found.stsz.at + 8), 4);
  assert.deepEqual([0, 1, 2, 3].map((i) => view.getUint32(found.stsz.at + 12 + i * 4)), [5, 9, 3, 7]);
  assert.equal(view.getUint32(found.stco.at + 8), found.mdat.at, 'the first picture is where the index says');
  assert.equal(view.getUint32(found.mdhd.at + 12), 24);
  assert.equal(view.getUint32(found.mdhd.at + 16), 4);
  assert.ok(found.ctts, 'pictures that are decoded out of turn say when they are shown');
  assert.deepEqual([...bytes.slice(found.mdat.at, found.mdat.at + 6)], [1, 1, 1, 1, 1, 2]);
});

test('erasing goes from everything to nothing, slowly at first', async () => {
  const undo = new Undo(1), left = [];
  while (undo.left) left.push(undo.pass(1 / 60));
  assert.ok(left.every((v, i) => !i || v < left[i - 1]));
  assert.equal(left.at(-1), 0);
  assert.ok(1 - left[2] < left[30] - left[33]);
  assert.ok(left.length / 60 < 1.1);
  undo.finish();
  await undo.over;
});

test('erasing goes along with the work on the next drawing', () => {
  /** How long it takes when the work is done after so many seconds, and what was left on the sheet then. */
  const run = (work) => {
    const undo = new Undo(1, () => {}, 0);
    let t = 0, last = 1, then = null;
    while (undo.left) {
      t += 1 / 60;
      undo.share = Math.min(1, t / work);
      const left = undo.pass(1 / 60);
      assert.ok(left < last || !left, 'it never stands still');
      last = left;
      if (undo.share === 1) then ??= left;
    }
    undo.finish();
    return [t, then];
  };
  for (const work of [0.1, 1, 2, 3]) {
    const [took, left] = run(work);
    assert.ok(took < work + 1.1, `${work} s of work: over after ${took.toFixed(2)} s`);
    assert.ok(work < 1 || took > work - 0.1, `${work} s of work: over already after ${took.toFixed(2)} s`);
    if (work >= 1) assert.ok(left < 0.65, `${work} s of work: ${left.toFixed(2)} left`);
  }
  assert.ok(run(60)[0] < 3.8, 'slow work does not hold it up for ever');
});

test('every sound the page asks for is there', async () => {
  const page = await readFile(new URL('./index.html', import.meta.url), 'utf8'), levels = await readFile(new URL('./sounds.mjs', import.meta.url), 'utf8');
  const asked = new Set([...page.matchAll(/sounds\.(?:play|loop)\('([a-z]+)'/g)].map((m) => m[1]));
  assert.ok(asked.size > 8);
  for (const name of asked) { assert.ok(CUTS[name]?.length, name); assert.match(levels, new RegExp(`\\b${name}: 0\\.`)); }
});
