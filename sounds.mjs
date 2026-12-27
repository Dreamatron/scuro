// The page's sounds: pencil on paper, short and quiet. All of them are in one file (sound-cuts.mjs).
// A browser stays silent until the visitor has touched the page, so what comes before that is skipped.

import { CUTS } from './sound-cuts.mjs';

/** How loud each one plays. In the file they all have the same peak. */
const LEVEL = { tap: 0.2, tick: 0.055, stroke: 0.1, paper: 0.2, lift: 0.1, save: 0.2, no: 0.34, done: 0.13, sketch: 0.32, hatch: 0.075, scribble: 0.1, rub: 0.16 };
const KEPT = 'scuro-sound', STALE = 0.25; // seconds after which a short sound is too late to be worth playing
const remembered = () => { try { return localStorage.getItem(KEPT) !== 'off'; } catch { return true; } };

export class Sounds {
  constructor(file = new URL('./sounds/scuro.mp3', import.meta.url)) {
    Object.assign(this, { file, wanted: remembered(), last: {}, loops: {}, context: null, buffer: null });
    if (this.wanted) this.load();
    const wake = () => { if (this.wanted && this.context?.state === 'suspended') this.context.resume(); };
    for (const type of ['pointerdown', 'pointerup', 'keydown']) addEventListener(type, wake, { capture: true, passive: true });
    // A page out of sight stops drawing, so it is quiet too.
    document.addEventListener('visibilitychange', () => { if (document.hidden) this.context?.suspend(); else wake(); });
  }

  load() {
    this.loading ??= (async () => {
      this.context = new AudioContext({ latencyHint: 'interactive' });
      this.out = new GainNode(this.context, { gain: 1 });
      this.out.connect(this.context.destination);
      const answer = await fetch(this.file);
      if (!answer.ok) throw new Error(`The sounds did not load (${answer.status})`);
      this.buffer = await this.context.decodeAudioData(await answer.arrayBuffer());
      this.changed();
    })().catch((error) => console.warn(error)); // the page works as well without them
  }

  get on() { return this.wanted; }
  set on(on) {
    this.wanted = on;
    try { localStorage.setItem(KEPT, on ? 'on' : 'off'); } catch { /* not remembered, then */ }
    if (on) { this.load(); this.context?.resume(); }
    this.out?.gain.setTargetAtTime(on ? 1 : 0, this.context.currentTime, 0.02);
  }

  /** Play one take, another one than last time. `late` is how many seconds ago it should have begun. */
  play(name, { gain = 1, rate = 1, late = 0, asked = performance.now() } = {}) {
    if (!this.wanted || document.hidden) return;
    const { context, buffer } = this, takes = CUTS[name];
    if (context?.state !== 'running' || !buffer) {
      // The first touch of all is what lets the browser play: it is heard as soon as it does.
      const waited = (performance.now() - asked) / 1000;
      if (waited < (late ? 1 : STALE)) setTimeout(() => this.play(name, { gain, rate, late: late && late + 0.03, asked }), 30);
      return;
    }
    let n = Math.floor(Math.random() * takes.length);
    if (n === this.last[name]) n = (n + 1) % takes.length;
    this.last[name] = n;
    const [start, seconds] = takes[n];
    if (late >= seconds) return;
    const source = new AudioBufferSourceNode(context, { buffer, playbackRate: rate * (0.97 + Math.random() * 0.06) }), level = new GainNode(context, { gain: LEVEL[name] * gain });
    source.connect(level).connect(this.out);
    source.start(0, start + late, seconds + 0.03 - late);
  }

  /** Keep a long sound going at this gain and rate. A gain of 0 lets it stop. */
  loop(name, gain, rate = 1) {
    const l = (this.loops[name] ??= { gain: 0, rate: 1 });
    if (l.gain === gain && l.rate === rate) return;
    Object.assign(l, { gain, rate });
    this.changed(name);
  }

  changed(name) {
    const { context, buffer } = this;
    if (!buffer) return;
    for (const each of name ? [name] : Object.keys(this.loops)) {
      const l = this.loops[each], now = context.currentTime;
      if (l.gain && !l.source) {
        const [start, seconds] = CUTS[each][0];
        l.source = new AudioBufferSourceNode(context, { buffer, loop: true, loopStart: start, loopEnd: start + seconds, playbackRate: l.rate });
        l.level = new GainNode(context, { gain: 0 });
        l.source.connect(l.level).connect(this.out);
        l.source.start(0, start + Math.random() * seconds);
      }
      if (!l.source) continue;
      l.level.gain.setTargetAtTime(l.gain * LEVEL[each], now, l.gain ? 0.06 : 0.045);
      l.source.playbackRate.setTargetAtTime(l.rate, now, 0.08);
      if (!l.gain) { l.source.stop(now + 0.4); l.source = null; }
    }
  }
}
