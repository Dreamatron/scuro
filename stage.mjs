// Plays a drawing back: finished ink, the line being drawn, and the line of light that guides it.
// Used by the page and by films made with it.

import { ON_BLACK, ON_PAPER, paintLight, paintPoint } from './light.mjs';
import { edgePoint } from './ruler-lines.mjs';

export { ON_BLACK, ON_PAPER };
export const PAPER = ON_PAPER.paper, INK = ON_PAPER.ink;
const LINGER = 0.2; // seconds a place it has left still shows
const lerp = (a, b, t) => a + (b - a) * t;
const ease = (t) => t * t * (3 - 2 * t);

export class Stage {
  constructor(canvas, look = ON_PAPER) {
    this.look = look;
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.inked = document.createElement('canvas');
    this.ink = this.inked.getContext('2d');
    this.laid = 0;
    this.rubbed = false; // whether an eraser has been at the ink, and nicked the lines beside those it took
    this.held = null; // where the light and the pen are shown
    this.trail = []; // where the light has just been
  }

  /** Take a drawing and work out when each line starts and ends, in beats. */
  load(art) {
    let t = 0, last = null;
    this.art = art;
    this.times = art.strokes.map((s) => {
      const circle = s.kind === 'pebble', start = t, move = circle ? 0.06 : last && last.pose === s.pose ? 0.1 : 0.4;
      t += move + (circle ? 0.24 : 0.2 + (s.s1 - s.s0) / 260);
      last = s;
      return { start, pen: start + move, end: t };
    });
    this.total = t;
    this.still();
    this.size(this.canvas.width);
  }

  /** Forget where the light has been. */
  still() { this.held = null; this.trail = []; }

  size(width) {
    const { width: w, height: h } = this.art.options, { canvas, inked, ink } = this;
    canvas.width = inked.width = width;
    canvas.height = inked.height = Math.round((width * h) / w);
    ink.setTransform(width / w, 0, 0, width / w, 0, 0);
    ink.strokeStyle = this.look.ink;
    ink.lineCap = ink.lineJoin = 'round';
    this.laid = 0;
  }

  /** The line being drawn at beat `now`; the number of lines when it is finished. */
  at(now) {
    let a = 0, b = this.times.length;
    while (a < b) { const m = (a + b) >> 1; if (this.times[m].end > now) b = m; else a = m + 1; }
    return a;
  }

  layInk(upTo, rub) {
    const { ink, inked, art } = this;
    if (rub && upTo < this.laid) {
      const edge = (1.5 * art.options.width) / inked.width;
      ink.save();
      ink.globalCompositeOperation = 'destination-out';
      while (this.laid > upTo) { const s = art.strokes[--this.laid]; ink.lineWidth = s.width + edge; path(ink, s.points); ink.stroke(); }
      ink.restore();
      this.rubbed = true;
      return;
    }
    if (upTo < this.laid || this.rubbed) { ink.save(); ink.resetTransform(); ink.clearRect(0, 0, inked.width, inked.height); ink.restore(); this.laid = 0; this.rubbed = false; }
    for (; this.laid < upTo; this.laid++) {
      ink.lineWidth = art.strokes[this.laid].width;
      path(ink, art.strokes[this.laid].points);
      ink.stroke();
    }
  }

  /**
   * Paint the drawing at beat `now`. `glide` is 0..1: how far the light and the pen
   * move toward their true place this frame. 1 puts them exactly there; less
   * keeps them from jumping when many lines pass in one frame. `dt` is the seconds
   * since the last frame, or 0 for a still. With `rub`, lines beyond `now` are taken
   * off one by one, which is much quicker than drawing all the others again.
   */
  paint(now, { tools = true, glide = 1, dt = 0, rub = false } = {}) {
    const { ctx, canvas, art, times } = this, i = this.at(now), k = canvas.width / art.options.width;
    this.layInk(i, rub);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = this.look.paper;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(this.inked, 0, 0);
    if (i >= times.length) { this.still(); return i; }
    ctx.setTransform(k, 0, 0, k, 0, 0);
    const s = art.strokes[i], last = art.strokes[i - 1], t = times[i];
    let tip = s.points[0], pose = null, at = s.s0 ?? 0;
    if (now > t.pen) {
      at += ((s.s1 ?? 0) - at) * ((now - t.pen) / (t.end - t.pen));
      ctx.strokeStyle = this.look.ink; ctx.lineCap = ctx.lineJoin = 'round'; ctx.lineWidth = s.width;
      tip = path(ctx, s.points, (now - t.pen) / (t.end - t.pen));
      ctx.stroke();
    } else if (last) {
      const u = ease((now - t.start) / (t.pen - t.start)), from = last.points[last.points.length - 1];
      tip = [lerp(from[0], tip[0], u), lerp(from[1], tip[1], u)];
    }
    if (s.kind === 'line') pose = between(last && last.kind === 'line' ? last.pose : null, s, ease(Math.min(1, (now - t.start) / (t.pen - t.start))));
    if (this.held && glide < 1) {
      if (pose && this.held.pose) pose = between(this.held.pose, { ...s, pose }, glide);
      tip = [lerp(this.held.tip[0], tip[0], glide), lerp(this.held.tip[1], tip[1], glide)];
      at = lerp(this.held.at, at, glide);
    }
    for (const past of this.trail) past.age += dt;
    this.trail = dt ? this.trail.filter((past) => past.age < LINGER) : [];
    if (dt && this.held?.pose) this.trail.push({ pose: this.held.pose, at: this.held.at, age: dt });
    this.held = { pose, tip, at };
    if (tools) this.paintTools(ctx, { px: canvas.clientWidth ? art.options.width / canvas.clientWidth : 0 });
    return i;
  }

  /**
   * The light and the pen where the last paint() left them, on a canvas already scaled to
   * millimetres. `px` is the size of a screen pixel in mm, below which nothing gets thinner.
   */
  paintTools(c, { px = 0, look = this.look } = {}) {
    if (!this.held) return;
    const mirror = this.art.mirrored ? this.art.options.width : 0;
    for (const { pose, at, age } of this.trail) paintLight(c, pose, { px, at, look, mirror, core: false, alpha: 0.3 * (1 - age / LINGER) ** 1.5 });
    if (this.held.pose) paintLight(c, this.held.pose, { px, at: this.held.at, look, mirror });
    paintPoint(c, this.held.tip, { px, look });
  }
}

/** Trace a line on a canvas, or the first part of it. Returns where the pen is. */
function path(c, points, part = 1) {
  c.beginPath();
  c.moveTo(points[0][0], points[0][1]);
  if (part >= 1) { for (let i = 1; i < points.length; i++) c.lineTo(points[i][0], points[i][1]); return points[points.length - 1]; }
  let left = 0;
  for (let i = 1; i < points.length; i++) left += Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]);
  left *= part;
  for (let i = 1; i < points.length; i++) {
    const [ax, ay] = points[i - 1], [bx, by] = points[i], d = Math.hypot(bx - ax, by - ay);
    if (d >= left) { const p = [lerp(ax, bx, left / d), lerp(ay, by, left / d)]; c.lineTo(...p); return p; }
    c.lineTo(bx, by);
    left -= d;
  }
  return points[points.length - 1];
}

/** Where the light is on its way from one placement to the next line's. */
function between(from, line, t) {
  if (!from) return line.pose;
  const mid = (line.s0 + line.s1) / 2, p = edgePoint(from, mid), q = edgePoint(line.pose, mid);
  let turn = line.pose.turn - from.turn;
  turn -= Math.round(turn / (Math.PI * 2)) * Math.PI * 2;
  const pose = { turn: from.turn + turn * t, x: 0, y: 0 }, at = edgePoint(pose, mid);
  pose.x = lerp(p[0], q[0], t) - at[0];
  pose.y = lerp(p[1], q[1], t) - at[1];
  return pose;
}

/** The finished drawing, or the part of it in `box`, on a canvas of its own, `scale` pixels to a millimetre. */
export function finished(art, scale, box = { x: 0, y: 0, ...art.options }) {
  const c = document.createElement('canvas'), x = c.getContext('2d'), { width, height } = box;
  c.width = Math.round(width * scale); c.height = Math.round(height * scale);
  x.fillStyle = PAPER; x.fillRect(0, 0, c.width, c.height);
  x.scale(scale, scale); x.translate(-box.x, -box.y);
  x.strokeStyle = INK; x.lineCap = x.lineJoin = 'round';
  for (const s of art.strokes) { x.lineWidth = s.width; path(x, s.points); x.stroke(); }
  return c;
}

/** Read an image file down to its pixels. Transparent parts become white. */
export async function readPicture(blob, longest = 960) {
  const image = await createImageBitmap(blob), k = Math.min(1, longest / Math.max(image.width, image.height));
  const c = document.createElement('canvas'), x = c.getContext('2d', { willReadFrequently: true });
  c.width = Math.max(1, Math.round(image.width * k)); c.height = Math.max(1, Math.round(image.height * k));
  x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height);
  x.imageSmoothingQuality = 'high';
  x.drawImage(image, 0, 0, c.width, c.height);
  image.close();
  return { width: c.width, height: c.height, rgba: x.getImageData(0, 0, c.width, c.height).data, canvas: c };
}
