// A sheet is cleared the way it was filled, line by line, only far quicker and with the last line first.

/** Counts what is left on the sheet down from 1 to 0: the first lines go one by one, the rest in a rush. */
export class Undo {
  /** `amount` is how much is on the sheet, 0 to 1. `cut` is called if the browser stops drawing before it is over. */
  constructor(amount, cut = () => {}) {
    this.seconds = 0.4 + 0.6 * amount;
    this.spent = 0;
    this.over = new Promise((done) => { this.end = done; });
    this.timer = setTimeout(cut, this.seconds * 1000 + 500);
  }

  get left() { return 1 - Math.min(1, this.spent / this.seconds) ** 1.6; }
  /** Let `dt` seconds pass. Returns what is left. */
  pass(dt) { this.spent += dt; return this.left; }
  finish() { clearTimeout(this.timer); this.end(); }
}
