// Plays the drawings of a clip one after another, round and round, while more are still being made.

import { FPS } from './clip.mjs';
import { unpack } from './packed.mjs';
import { INK, PAPER } from './stage.mjs';
import { Undo } from './undo.mjs';

/** Draw a packed drawing over the whole of a canvas. */
export function paint(canvas, { width, widths, counts, points }) {
  const c = canvas.getContext('2d'), k = canvas.width / width;
  c.setTransform(1, 0, 0, 1, 0, 0);
  c.fillStyle = PAPER;
  c.fillRect(0, 0, canvas.width, canvas.height);
  c.setTransform(k, 0, 0, k, 0, 0);
  c.strokeStyle = INK;
  c.lineCap = c.lineJoin = 'round';
  for (let i = 0, at = 0; i < widths.length; at += counts[i++] * 2) line(c, points, at, counts[i], widths[i]);
}

function line(c, points, at, count, width) {
  c.lineWidth = width;
  c.beginPath();
  c.moveTo(points[at], points[at + 1]);
  for (const end = at + count * 2; (at += 2) < end;) c.lineTo(points[at], points[at + 1]);
  c.stroke();
}

/** The same controls as Player in player.mjs, so the page can work either of them. */
export class Reel {
  constructor(page, { onPaint = () => {} } = {}) {
    Object.assign(this, { page, onPaint, frames: [], count: 0, now: 0, playing: false, following: false, speed: 55, shown: null, undo: null });
    new ResizeObserver(() => { this.shown = null; this.ask(); }).observe(page);
  }

  /** Begin anew, for a clip of `count` drawings. Each one is shown as it comes, until the visitor plays or seeks. */
  open(count) { this.clear(); this.count = count; this.following = true; }
  add(frame) { this.frames.push(frame); if (this.following) this.now = this.frames.length - 1; this.ask(); }
  clear() { this.settle(); this.play(false); Object.assign(this, { frames: [], count: 0, now: 0, shown: null }); }

  get at() { return Math.min(this.frames.length - 1, Math.floor(this.now)); }
  get frame() { return this.frames[this.at]; }
  get art() { return this.frame ? unpack(this.frame) : null; }
  /** Where it is in the whole clip, 0 to 1, whether or not all of it is drawn. */
  get part() { return this.undo ? this.undo.from * this.undo.left : this.count > 1 ? this.at / (this.count - 1) : 0; }
  get erasing() { return Boolean(this.undo?.left); }
  get done() { return false; }
  /** Whether every drawing is there. */
  get whole() { return this.frames.length === this.count; }
  /** Drawings a second: at the middle of the slider, as fast as the clip itself. */
  get rate() { return FPS * 2 ** ((this.speed - 55) / 22); }

  seek(part) { this.settle(); this.following = false; this.now = Math.min(Math.max(0, this.frames.length - 1), Math.round(part * (this.count - 1))); this.ask(); }

  play(on = true) {
    this.settle();
    this.playing = on;
    this.following = false;
    cancelAnimationFrame(this.next);
    if (on) { this.before = performance.now(); this.next = requestAnimationFrame((t) => this.turn(t)); }
    this.ask();
  }

  /** Take the drawing that is on the sheet off, line by line, as Player does. */
  erase(share = 1) {
    if (this.undo) { this.follow(share); return this.undo.over; }
    const { frame, part } = this;
    if (!frame || document.hidden) return Promise.resolve();
    this.play(false);
    this.draw();
    this.undo = Object.assign(new Undo(1, () => { this.shown = null; this.settle(); }, share), { from: part, i: frame.widths.length, at: frame.points.length });
    this.before = performance.now();
    this.next = requestAnimationFrame((t) => this.rub(t, frame));
    return this.undo.over;
  }

  follow(share) { if (this.undo) this.undo.share = share; }

  /** Stop erasing. The nicked drawing has to be drawn anew. */
  settle() { if (this.undo) { this.undo.finish(); this.undo = this.shown = null; cancelAnimationFrame(this.next); } }

  rub(stamp, { width, widths, counts, points }) {
    const { undo, page } = this;
    if (!undo) return;
    const dt = Math.min(0.1, Math.max(0, (stamp - this.before) / 1000)), c = page.getContext('2d'), k = page.width / width, keep = Math.floor(undo.pass(dt) * widths.length);
    this.before = stamp;
    c.setTransform(k, 0, 0, k, 0, 0);
    c.strokeStyle = PAPER;
    c.lineCap = c.lineJoin = 'round';
    while (undo.i > keep) { undo.at -= counts[--undo.i] * 2; line(c, points, undo.at, counts[undo.i], widths[undo.i] + 1.5 / k); }
    this.onPaint(Math.round(this.part * (this.count - 1)));
    if (keep) this.next = requestAnimationFrame((t) => this.rub(t, { width, widths, counts, points })); else undo.finish();
  }

  ask() { if (!this.queued) { this.queued = true; requestAnimationFrame(() => { this.queued = false; this.draw(); }); } }

  turn(stamp) {
    if (!this.playing) return;
    const dt = Math.min(0.25, Math.max(0, (stamp - this.before) / 1000));
    this.before = stamp;
    if (this.frames.length) { this.now = (this.now + dt * this.rate) % this.frames.length; this.draw(); }
    this.next = requestAnimationFrame((t) => this.turn(t));
  }

  draw() {
    const { page, frame } = this;
    if (!frame || this.undo || !page.clientWidth) return;
    if (this.shown !== frame) {
      const w = Math.round(page.clientWidth * Math.min(2, Math.max(1, devicePixelRatio))), h = Math.round((w * frame.height) / frame.width);
      if (page.width !== w || page.height !== h) { page.width = w; page.height = h; }
      paint(page, frame);
      this.shown = frame;
    }
    this.onPaint(this.at);
  }
}
