// The page draws itself. Long guide lines cross the window, then quick loose strokes sketch every
// part where it stands: letters, frames, sliders, signs. Each part comes in clean under its
// strokes, and they fade. A photo is taken off its sheet in white strokes while its lines are worked out.

import { random } from './ruler-lines.mjs';

const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const smooth = (v) => { const t = clamp(v); return t * t * (3 - 2 * t); };
/** A pen leaves fast and slows into its end. */
const flick = (v) => 1 - (1 - clamp(v)) ** 2.4;
const STEP = 7; // px between the points of a stroke
const PENS = 12, NIB = 0.72; // widths of the strokes that take a photo off, and px from one to the next
const HOLD = 0.3, FADE = 0.5; // seconds a part's strokes stay once it is there, and take to go

// ------------------------------------------------------------- strokes

/** The same line with its points `STEP` apart. */
function even(points) {
  const out = [points[0]];
  let left = STEP;
  for (let i = 1; i < points.length; i++) {
    let [ax, ay] = points[i - 1];
    const [bx, by] = points[i];
    for (let d = Math.hypot(bx - ax, by - ay); d >= left; d = Math.hypot(bx - ax, by - ay)) {
      ax += ((bx - ax) * left) / d; ay += ((by - ay) * left) / d;
      out.push([ax, ay]);
      left = STEP;
    }
    left -= Math.hypot(bx - ax, by - ay);
  }
  const end = points[points.length - 1], last = out[out.length - 1];
  if (out.length < 2 || Math.hypot(end[0] - last[0], end[1] - last[1]) > 1) out.push(end);
  return out;
}

/** A line as a quick hand draws it: it wanders by up to `wander` px and runs `over` px past its ends. */
export function byHand(points, rand, { wander = 1.4, over = 0 } = {}) {
  const line = even(points), n = line.length - 1;
  if (over && n > 0) {
    const past = ([ax, ay], [bx, by], by_) => { const d = Math.hypot(ax - bx, ay - by) || 1; return [ax + ((ax - bx) / d) * by_, ay + ((ay - by) / d) * by_]; };
    line.unshift(past(line[0], line[1], over * rand.range(0.4, 1)));
    line.push(past(line[line.length - 1], line[line.length - 2], over * rand.range(0.4, 1.2)));
  }
  const long = line.length * STEP, slow = (Math.PI * 2) / (long * 0.9 + 90), quick = (Math.PI * 2) / (long * 0.3 + 34), a = rand() * 7, b = rand() * 7, lean = rand.range(-0.6, 0.6) * wander;
  return line.map(([x, y], i) => {
    const [px, py] = line[Math.max(0, i - 1)], [qx, qy] = line[Math.min(line.length - 1, i + 1)], d = Math.hypot(qx - px, qy - py) || 1, s = i * STEP;
    const off = wander * (0.62 * Math.sin(s * slow + a) + 0.38 * Math.sin(s * quick + b)) + lean;
    return [x - ((qy - py) / d) * off, y + ((qx - px) / d) * off];
  });
}

const corners = ({ left, top, right, bottom }) => [[left, top], [right, top], [right, bottom], [left, bottom]];
/** A frame: four strokes that cross at the corners, or once round if it is small. */
function frame(box, rand, { over = 9, wander = 1.4, passes = 1 } = {}) {
  const c = corners(box), out = [];
  if (Math.max(box.width, box.height) < 34) return [byHand([...c, c[0]], rand, { wander: 0.7, over: 2 })];
  for (let k = 0; k < passes; k++) for (let i = 0; i < 4; i++) {
    const side = [c[i], c[(i + 1) % 4]];
    out.push(byHand(rand() < 0.5 ? side : side.reverse(), rand, { over: over * (k ? 0.5 : 1), wander: wander * (k ? 0.6 : 1) }));
  }
  return out;
}

/** An outline in an SVG, in the window's pixels. */
function traced(shape) {
  const long = shape.getTotalLength?.() ?? 0, m = shape.getScreenCTM?.();
  if (!long || !m) return null;
  const size = long * Math.hypot(m.a, m.b), n = clamp(Math.ceil(size / 5), 2, 260);
  return { size, points: Array.from({ length: n + 1 }, (_, i) => { const p = shape.getPointAtLength((long * i) / n); return [m.a * p.x + m.c * p.y + m.e, m.b * p.x + m.d * p.y + m.f]; }) };
}

/** The strokes that sketch an element as it stands on the page. */
function strokesFor(el, rand) {
  const out = [], seen = (box) => box.width > 0 && box.height > 0 && box.top < innerHeight + 40, box = el.getBoundingClientRect();
  if (!seen(box)) return out;
  const framed = [el, ...el.querySelectorAll('button')].filter((e) => e.matches('button,[data-frame]'));
  for (const e of framed) out.push(...frame(e.getBoundingClientRect(), rand, 'frame' in e.dataset ? { over: 46, wander: 2.6, passes: 2 } : {}));
  for (const picture of el.querySelectorAll('button>:is(img,canvas)')) {
    // A picture is a few slanting strokes until it is there.
    const b = picture.getBoundingClientRect(), n = 9;
    for (let i = 1; i < n; i++) {
      const s = (2 * i) / n, from = s < 1 ? [b.left + s * b.width, b.top] : [b.right, b.top + (s - 1) * b.height], to = s < 1 ? [b.left, b.top + s * b.height] : [b.left + (s - 1) * b.width, b.bottom];
      out.push(byHand(i % 2 ? [from, to] : [to, from], rand, { wander: 1.2, over: 3 }));
    }
  }
  if (!('frame' in el.dataset)) for (const shape of el.querySelectorAll('path,circle')) {
    const line = traced(shape);
    if (!line) continue;
    const big = line.size > 130;
    for (let k = 0; k < (big ? 2 : 1); k++) out.push(byHand(line.points, rand, { wander: big ? (k ? 1 : 2.4) : 0.5, over: big ? (k ? 4 : 13) : 0 }));
  }
  for (const input of [el, ...el.querySelectorAll('input')].filter((e) => e.matches('input'))) {
    const b = input.getBoundingClientRect(), y = b.top + b.height / 2, slider = input.type === 'range';
    if (slider) out.push(byHand([[b.left, y], [b.right, y]], rand, { over: 14, wander: 1.6 }));
    const x = slider ? b.left + 6 + (b.width - 12) * ((input.value - input.min) / (input.max - input.min)) : b.left + b.width / 2, r = slider ? 9 : 10;
    for (let k = 0; k < (slider ? 2 : 1); k++) out.push(byHand([[x - r, y], [x, y - r], [x + r, y], [x, y + r], [x - r, y]], rand, { wander: 1, over: 3 }));
  }
  for (const pip of el.querySelectorAll(':scope>i')) {
    const b = pip.getBoundingClientRect(), x = b.left + b.width / 2, y = b.top + b.height / 2;
    out.push(byHand([[x - 4, y + 4], [x + 4, y - 4]], rand, { wander: 0.3, over: 1 }));
  }
  return out;
}

/** Trace the first `part` of a stroke. */
function trace(c, points, part) {
  const last = (points.length - 1) * part, whole = Math.floor(last), rest = last - whole;
  c.beginPath();
  c.moveTo(...points[0]);
  for (let i = 1; i <= whole; i++) c.lineTo(...points[i]);
  if (rest > 0) { const [ax, ay] = points[whole], [bx, by] = points[whole + 1]; c.lineTo(ax + (bx - ax) * rest, ay + (by - ay) * rest); }
  c.stroke();
  return whole;
}

// ------------------------------------------------------------- the page

/**
 * Sketch parts of the page in, over all of it. `hands` are lists of elements: each hand works through
 * its own between `from` and `to` seconds, all at the same time. An element is unseen until its
 * strokes are done. The long guide lines are drawn from two boxes, `letters` and `sheet`. Resolves when the last part is there.
 */
export function sketchIn(hands, { letters = null, sheet = null, seed = 7 } = {}) {
  const canvas = document.createElement('canvas'), c = canvas.getContext('2d'), rand = random(seed), parts = [], lines = [];
  const width = document.documentElement.clientWidth, height = innerHeight, dpr = Math.min(2, devicePixelRatio || 1), top = scrollY;
  const all = hands.flatMap(({ parts: list }) => list);
  const show = (el) => { el.style.transition = 'opacity .28s'; el.style.opacity = ''; setTimeout(() => { el.style.transition = ''; }, 400); };
  if (document.hidden || matchMedia('(prefers-reduced-motion: reduce)').matches) return Promise.resolve();
  canvas.width = Math.round(width * dpr); canvas.height = Math.round(height * dpr);
  canvas.style.cssText = `position:absolute;left:0;top:${top}px;width:${width}px;height:${height}px;pointer-events:none;z-index:5`;
  canvas.setAttribute('aria-hidden', 'true');

  // The guides: the height of the letters, then the sheet's edges, its middle and its diagonals.
  const across = (y, i) => (i % 2 ? [[width, y], [0, y]] : [[0, y], [width, y]]), down = (x, i) => (i % 2 ? [[x, height], [x, 0]] : [[x, 0], [x, height]]), guides = [];
  if (letters) guides.push(across(letters.top, 0), across(letters.bottom, 1));
  if (sheet) {
    const { left, right, top: y, bottom } = sheet;
    guides.push(down(left, 0), across(y, 1), down(right, 1), across(bottom, 0), down((left + right) / 2, 0), across((y + bottom) / 2, 1), [[left, y], [right, bottom]], [[right, y], [left, bottom]]);
  }
  guides.forEach((g, i) => lines.push({ points: byHand(g, rand, { wander: 2, over: 60 }), start: i * 0.035, seconds: 0.26, width: 1, alpha: 0.36, out: 0.7 + i * 0.05 }));
  for (const { parts: list, from, to } of hands) {
    const drawn = list.map((el) => ({ el, strokes: strokesFor(el, rand) })), time = (points) => 0.05 + (points.length * STEP) / 2600;
    // Strokes overlap: the next one starts when this one is well on its way.
    const long = drawn.reduce((sum, { strokes }) => sum + strokes.reduce((a, s) => a + time(s) * 0.4, 0), 0) || 1, fit = (to - from) / long;
    let at = from;
    for (const { el, strokes } of drawn) {
      let end = at;
      const part = { el, there: Infinity, shown: false };
      for (const points of strokes) {
        const seconds = clamp(time(points) * Math.max(1, fit * 0.7), 0.07, 0.42);
        lines.push({ points, start: at, seconds, width: rand.range(0.8, 1.5), alpha: rand.range(0.5, 0.95), part });
        end = Math.max(end, at + seconds);
        at += time(points) * 0.4 * fit;
      }
      part.there = end;
      parts.push(part);
    }
  }
  for (const el of all) el.style.opacity = 0;
  document.body.append(canvas);

  return new Promise((done) => {
    let t = 0, last, told = false, over = false;
    const finish = () => {
      if (over) return;
      over = true;
      canvas.remove();
      for (const p of parts) if (!p.shown) show(p.el);
      removeEventListener('resize', finish);
      document.removeEventListener('visibilitychange', finish);
      done();
    };
    const step = (now) => {
      if (over) return;
      // A page that is still starting up carries on from where it was.
      t += last === undefined ? 0 : clamp((now - last) / 1000, 0, 0.05);
      last = now;
      c.setTransform(dpr, 0, 0, dpr, 0, 0);
      c.clearRect(0, 0, width, height);
      c.lineCap = c.lineJoin = 'round';
      let left = 0;
      for (const s of lines) {
        const out = s.out ?? s.part.there + HOLD, gone = smooth((t - out) / FADE);
        if (gone < 1) left++;
        if (t < s.start || gone >= 1) continue;
        const part = flick((t - s.start) / s.seconds);
        c.strokeStyle = `rgba(236,236,236,${s.alpha * (1 - gone)})`; c.lineWidth = s.width;
        const at = trace(c, s.points, part);
        // The last stretch before the pen is the brightest.
        if (part < 1) { c.strokeStyle = '#fff'; c.lineWidth = s.width + 0.9; trace(c, s.points.slice(Math.max(0, at - 6), at + 2), 1); }
      }
      for (const p of parts) if (!p.shown && t >= p.there - 0.04) { p.shown = true; show(p.el); }
      if (!told && parts.every((p) => p.shown)) { told = true; done(); }
      if (!left) return finish();
      requestAnimationFrame(step);
    };
    addEventListener('resize', finish);
    document.addEventListener('visibilitychange', finish);
    setTimeout(finish, 6000);
    requestAnimationFrame(step);
  });
}

// ------------------------------------------------------------ the sheet

/** Which way the forms of a picture run, everywhere on it, and how light and how plain it is there. */
function forms(picture, w, h) {
  const k = 150 / Math.max(w, h), cols = Math.max(8, Math.round(w * k)), rows = Math.max(8, Math.round(h * k)), n = cols * rows;
  const small = document.createElement('canvas'), c = small.getContext('2d', { willReadFrequently: true });
  small.width = cols; small.height = rows;
  c.imageSmoothingQuality = 'high';
  c.drawImage(picture, 0, 0, cols, rows);
  const { data } = c.getImageData(0, 0, cols, rows), light = Float32Array.from({ length: n }, (_, i) => (0.3 * data[4 * i] + 0.59 * data[4 * i + 1] + 0.11 * data[4 * i + 2]) / 255);
  const at = (x, y) => Math.min(rows - 1, Math.max(0, y)) * cols + Math.min(cols - 1, Math.max(0, x));
  const soften = (v, times) => {
    for (let k = 0; k < times; k++) for (const [dx, dy] of [[1, 0], [0, 1]]) {
      const from = v.slice();
      for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) v[y * cols + x] = (from[at(x - 2 * dx, y - 2 * dy)] + from[at(x - dx, y - dy)] + from[at(x, y)] + from[at(x + dx, y + dy)] + from[at(x + 2 * dx, y + 2 * dy)]) / 5;
    }
    return v;
  };
  // Twice the angle, so that a line and the same line the other way round are one direction.
  const co = new Float32Array(n), si = new Float32Array(n), busy = new Float32Array(n);
  for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
    const i = y * cols + x, gx = light[at(x + 1, y)] - light[at(x - 1, y)], gy = light[at(x, y + 1)] - light[at(x, y - 1)];
    co[i] = gy * gy - gx * gx; si[i] = -2 * gx * gy; busy[i] = Math.hypot(gx, gy);
  }
  soften(co, 3); soften(si, 3); soften(busy, 2); soften(light, 1);
  const cell = (x, y) => at(Math.floor(x * k), Math.floor(y * k));
  return {
    light: (x, y) => light[cell(x, y)], busy: (x, y) => Math.min(1, busy[cell(x, y)] * 9),
    /** The direction at a place. Where the picture has none, the strokes sway. */
    way(x, y) {
      const i = cell(x, y), sway = 2 * (-0.7 + 0.55 * Math.sin((x * 5.1 + y * 2.3) / w + 1) + 0.35 * Math.sin((y * 7.3 - x * 3.1) / h)), much = 0.0016;
      return Math.atan2(si[i] + much * Math.sin(sway), co[i] + much * Math.cos(sway)) / 2;
    },
  };
}

/** A photo goes from its sheet stroke by stroke, as far as the work on its drawing has come: along its own forms, the lights first and the shadows last. */
export class Scribble {
  constructor(canvas, { paper = '#fbfbf8' } = {}) { Object.assign(this, { canvas, paper, on: false, amount: 0, want: 0, run: Math.floor(Math.random() * 1e6) }); }

  plan(picture) {
    const { canvas } = this, dpr = Math.min(2, devicePixelRatio || 1), w = canvas.clientWidth, h = canvas.clientHeight, size = Math.sqrt(w * h), rand = random(++this.run), form = forms(picture, w, h);
    canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
    const step = 6, gap = Math.max(6, size / 95), a = [rand() * 7, rand() * 7, rand() * 7], strokes = [];
    for (let row = 0; row * gap < h; row++) for (let col = 0; col * gap < w; col++) {
      const x = (col + rand()) * gap, y = (row + rand()) * gap, busy = form.busy(x, y), long = (size * (0.07 + 0.2 * rand() ** 2) * (1.25 - 0.75 * busy)) / step, back = Math.floor(long * rand()), points = [];
      for (const sign of [-1, 1]) {
        let px = x, py = y, before = null;
        const side = [];
        for (let i = sign < 0 ? back : Math.ceil(long) - back; i > 0; i--) {
          let turn = form.way(px, py);
          if (before === null ? sign < 0 : Math.cos(turn - before) < 0) turn += Math.PI;
          // A hand rounds a corner.
          before = before === null ? turn : before + 0.45 * Math.atan2(Math.sin(turn - before), Math.cos(turn - before));
          turn = before;
          px += step * Math.cos(turn); py += step * Math.sin(turn);
          side.push([px, py]);
          if (px < -9 || py < -9 || px > w + 9 || py > h + 9) break;
        }
        if (sign < 0) points.push(...side.reverse(), [x, y]); else points.push(...side);
      }
      if (points.length < 3) continue;
      if (rand() < 0.2) points.reverse();
      const tide = Math.sin((x * 4.3) / w + a[0]) * Math.sin((y * 3.7) / h + a[1]) + 0.5 * Math.sin((x * 9 + y * 7) / size + a[2]);
      strokes.push({ points, done: 0, key: 0.62 * (1 - form.light(x, y)) + 0.13 * tide + 0.22 * rand(), pen: (0.3 + 0.7 * rand()) * (1 - 0.6 * busy), long: rand.range(0.25, 0.6) });
    }
    strokes.sort((p, q) => p.key - q.key).forEach((s, i) => { s.start = (0.84 * i) / strokes.length; s.share = 0.16 * (0.5 + 0.5 * rand()); });
    this.strokes = strokes;
    this.c = canvas.getContext('2d');
    this.c.scale(dpr, dpr);
    this.c.lineCap = this.c.lineJoin = 'round';
    this.c.strokeStyle = this.paper;
    this.size = [w, h];
    this.wide = size / 820;
  }

  /** Go on with every stroke that is under way, `amount` 0 to 1 of the whole. */
  rub(amount) {
    const pens = Array.from({ length: PENS }, () => new Path2D());
    for (const s of this.strokes) {
      if (s.start > amount) break;
      const { points, done } = s, to = Math.round(flick((amount - s.start) / s.share) * (points.length - 1));
      if (to <= done) continue;
      // It lands quickly and lifts slowly, so it is widest a little way in.
      for (let i = done + 1, before = -1; i <= to; i++) {
        const v = i / points.length, press = Math.min(1, (i + 0.5) / 4, (1 - v) / s.long), pen = Math.min(PENS - 1, Math.floor(s.pen * press * PENS));
        if (pen !== before) pens[pen].moveTo(...points[i - 1]);
        pens[pen].lineTo(...points[i]);
        before = pen;
      }
      s.done = to;
    }
    pens.forEach((path, i) => { this.c.lineWidth = (1 + NIB * i) * this.wide; this.c.stroke(path); });
  }

  begin(picture) {
    Object.assign(this, { on: true, amount: 0, want: 0, closing: 0, last: undefined });
    this.plan(picture);
    cancelAnimationFrame(this.next);
    this.next = requestAnimationFrame((t) => this.frame(t));
  }

  /** How far the work is, 0 to 1. */
  set(share) { this.want = share; }

  /** Fill what is left. Resolves when the sheet is all paper. */
  end() {
    if (!this.on || document.hidden) { this.stop(); return Promise.resolve(); }
    this.want = 1;
    return new Promise((done) => { this.tell?.(); this.tell = done; });
  }

  /** Take the paper off with the next picture, which is when what is under it has been painted. */
  lift() {
    cancelAnimationFrame(this.next);
    this.next = requestAnimationFrame(() => this.stop());
  }

  stop() {
    this.on = false;
    cancelAnimationFrame(this.next);
    this.canvas.width = 0;
    this.tell?.();
    this.tell = null;
  }

  frame(now) {
    if (!this.on) return;
    const dt = this.last === undefined ? 0 : clamp((now - this.last) / 1000, 0, 0.05), { c } = this;
    this.last = now;
    // It follows the work, no faster than hands could.
    this.amount = Math.min(1, this.amount + Math.min(dt * (this.tell ? 2.6 : 1.5), Math.max(0, this.want - this.amount) * (this.tell ? 1 : 1 - Math.exp(-dt * 9))));
    this.rub(this.amount);
    if (this.tell && this.amount > 0.9) {
      this.closing += dt;
      c.save(); c.globalAlpha = clamp(this.closing / 0.16) ** 2; c.fillStyle = this.paper; c.fillRect(0, 0, ...this.size); c.restore();
      if (this.closing >= 0.16) { const tell = this.tell; this.tell = null; this.on = false; tell(); return; }
    }
    this.next = requestAnimationFrame((t) => this.frame(t));
  }
}
