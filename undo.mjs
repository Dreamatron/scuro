// A sheet is cleared the way it was filled, line by line, only far quicker and with the last line first.

/** The longest it takes, in seconds, however long the next drawing is in coming. */
const LONGEST = 3.5;

/** Counts what is left on the sheet down from 1 to 0: the first lines go one by one, the rest in a rush. */
export class Undo {
  /**
   * `amount` is how much is on the sheet, 0 to 1. `cut` is called if the browser stops drawing before it is over.
   * `share` is how much of the next drawing is worked out, and can be set as that goes on. The lines go
   * no faster than it does, so the sheet is not bare long before there is something to draw on it.
   */
  constructor(amount, cut = () => {}, share = 1) {
    Object.assign(this, { cut, share, gone: 0, most: 1 / (0.4 + 0.6 * amount) });
    this.speed = share < 1 ? 1 / LONGEST : this.most;
    this.over = new Promise((done) => { this.end = done; });
    this.watch();
  }

  /** A browser stops drawing a page that is out of sight. */
  watch() { clearTimeout(this.timer); this.timer = setTimeout(this.cut, 1000); }

  get left() { return 1 - this.gone ** 1.6; }

  /** Let `dt` seconds pass. Returns what is left. */
  pass(dt) {
    const speed = this.share < 1 ? Math.min(this.most, Math.max(1 / LONGEST, (this.share - this.gone) * 5)) : this.most;
    this.speed += (speed - this.speed) * (1 - Math.exp(-dt * 10));
    this.gone = Math.min(1, this.gone + this.speed * dt);
    if (this.gone < 1) this.watch();
    return this.left;
  }

  finish() { clearTimeout(this.timer); this.end(); }
}
