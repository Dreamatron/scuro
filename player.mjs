// Play, pause and seek a drawing on a canvas that follows the size of the page.

import { ON_BLACK, Stage } from './stage.mjs';
import { Undo } from './undo.mjs';

const ratio = () => Math.min(3, Math.max(1, devicePixelRatio));

export class Player {
  /**
   * `page` is the sheet. With `overlay`, a canvas lying over the sheet and the desk around
   * it, the light and the pen are drawn there, so they can reach past the sheet.
   * `desk` is how they look there. While the overlay is hidden they stay on the sheet.
   * `shape` is the element told the sheet's proportions, as --shape.
   * With `calm`, a finished drawing is not erased before it is drawn again.
   */
  constructor(page, { overlay = null, desk = ON_BLACK, shape = page, calm = false, onPaint = () => {} } = {}) {
    this.page = page;
    this.stage = new Stage(page);
    this.overlay = overlay;
    this.desk = desk;
    this.shape = shape;
    this.calm = calm;
    this.undo = null; // while the drawing is being erased
    this.onPaint = onPaint;
    this.now = 0;
    this.playing = false;
    this.tools = true;
    this.speed = 55; // 0 to 100
    this.queued = false;
    this.watch = new ResizeObserver(() => this.fit());
    this.watch.observe(page);
    if (overlay) this.watch.observe(overlay);
  }

  get art() { return this.stage.art; }
  get total() { return this.stage.total ?? 0; }
  /** The light is out until the drawing is begun. */
  get lit() { return this.tools && this.now > 0; }
  get part() { return this.art ? this.now / this.total : 0; }
  get done() { return Boolean(this.art) && this.now >= this.total; }
  get erasing() { return Boolean(this.undo?.left); }
  /** A picture has thousands of lines, so it plays faster to take about as long. */
  get quick() { return this.art && this.art.sections[0]?.name === 'patch' ? Math.max(1, this.total / 800) : 1; }
  /** Beats a second. */
  get rate() { return 1.5 * 80 ** (this.speed / 100) * this.quick; }
  get linesPerSecond() { return this.art ? (this.rate * this.art.strokes.length) / this.total : 0; }

  load(art, part = 0) {
    this.stage.load(art);
    this.shape.style.setProperty('--shape', `${art.options.width}/${art.options.height}`);
    this.seek(part * this.total);
    requestAnimationFrame(() => this.fit());
  }

  /** Take the drawing off the sheet. */
  clear() {
    this.settle();
    this.playing = false;
    this.stage.art = null;
    this.now = 0;
    for (const c of [this.page, this.overlay]) if (c) c.width = c.width; // setting the size wipes a canvas
  }

  seek(t) { this.settle(); this.now = Math.min(this.total, Math.max(0, t)); this.stage.still(); this.ask(); }

  /** A finished drawing is erased first, and then drawn again. */
  play(on = true) {
    if (!on) this.settle();
    else if (this.done) { if (this.calm) this.now = 0; else this.rub(); }
    this.playing = on;
    this.run();
    this.ask();
  }

  /**
   * Take the drawing off line by line, no faster than the next one is worked out: `share` of it is, 0 to 1.
   * Resolves when the sheet is empty, or when something else is done with it.
   */
  erase(share = 1) {
    if (!this.art || !this.now || document.hidden) return Promise.resolve();
    this.playing = false;
    if (this.undo) this.follow(share); else this.rub(share);
    this.run();
    return this.undo.over;
  }

  /** So much of the next drawing is worked out now. */
  follow(share) { if (this.undo) this.undo.share = share; }

  rub(share) {
    this.settle();
    this.from = this.now;
    this.stage.still();
    this.undo = new Undo(this.part, () => { this.now = 0; this.settle(); this.ask(); }, share);
  }

  /** Stop erasing, wherever it has got to. */
  settle() { this.undo?.finish(); this.undo = null; }

  run() {
    cancelAnimationFrame(this.next);
    if (!this.playing && !this.undo) return;
    this.before = performance.now();
    this.next = requestAnimationFrame((t) => this.frame(t));
  }

  ask() { if (!this.queued) { this.queued = true; requestAnimationFrame(() => this.paint()); } }

  frame(stamp) {
    if (!this.playing && !this.undo) return;
    const dt = Math.min(0.1, Math.max(0, (stamp - this.before) / 1000));
    this.before = stamp;
    if (this.undo) {
      const left = this.undo.pass(dt);
      this.now = this.from * left;
      this.paint(dt);
      if (!left) this.settle();
    } else if (this.art) {
      // The first few lines go slowly enough to see what the light does.
      this.now = Math.min(this.total, this.now + dt * this.rate * Math.min(1, 0.1 + this.now / (10 * this.quick)));
      if (this.done) this.playing = false;
      this.paint(dt);
    }
    this.next = requestAnimationFrame((t) => this.frame(t));
  }

  paint(dt = 0) {
    this.queued = false;
    if (!this.art) return;
    // Slow playback shows the light exactly where it is. Fast playback lets it glide.
    const rub = this.erasing, moves = dt && (rub || this.playing), fast = moves ? (rub ? 1 : Math.min(1, (this.rate * dt) / 3)) : 0;
    const past = Boolean(this.overlay?.clientWidth);
    const line = this.stage.paint(this.now, { tools: this.lit && !past, glide: 1 - fast * Math.exp(-dt / 0.07), dt: moves ? dt : 0, rub });
    if (past) this.paintOver();
    this.onPaint(line);
  }

  paintOver() {
    const over = this.overlay, c = over.getContext('2d'), box = over.getBoundingClientRect(), sheet = this.page.getBoundingClientRect(), d = Math.min(2, ratio());
    const w = Math.round(box.width * d), h = Math.round(box.height * d), k = (sheet.width / this.art.options.width) * d;
    if (over.width !== w || over.height !== h) { over.width = w; over.height = h; }
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, w, h);
    if (!this.lit) return;
    // Dark on the paper, white on the desk round it.
    const paper = [(sheet.left - box.left) * d, (sheet.top - box.top) * d, sheet.width * d, sheet.height * d].map(Math.round);
    for (const look of [this.desk, this.stage.look]) {
      c.save();
      c.beginPath();
      if (look === this.desk) c.rect(0, 0, w, h);
      c.rect(...paper);
      c.clip('evenodd');
      c.setTransform(k, 0, 0, k, (sheet.left - box.left) * d, (sheet.top - box.top) * d);
      this.stage.paintTools(c, { px: d / k, look });
      c.restore();
    }
  }

  fit() {
    if (!this.art) return;
    const w = Math.round(this.page.clientWidth * ratio());
    if (w && w !== this.page.width) this.stage.size(w);
    this.paint();
  }
}
