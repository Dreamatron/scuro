// Draws a whole clip, frame by frame, with several workers side by side.
//
// Drawn one by one, frames flicker, because every drawing picks its own places for the ruler. Here the
// places are points that ride along with what moves (follow.mjs). A point keeps its part of the
// ruler's edge and its choices, and its direction changes smoothly, so the lines move with the picture.

import { AHEAD } from './follow.mjs';

const EVEN = 4; // frames on either side that a point's direction is evened out over

/** How many can work at once here without filling the memory or stopping everything else. */
export const crewSize = ({ hardwareConcurrency = 4, deviceMemory = 4 } = globalThis.navigator ?? {}) => Math.max(1, Math.min(8, Math.floor(hardwareConcurrency * 0.6), Math.floor(deviceMemory)));

/** A worker that answers one question after another. */
class Hand {
  constructor(heard) {
    this.waiting = new Map(); this.count = 0;
    this.worker = new Worker(new URL('./clip-worker.mjs', import.meta.url), { type: 'module' });
    this.worker.onmessage = ({ data: { id, error, ...rest } }) => { const [done, fail] = this.waiting.get(id); this.waiting.delete(id); heard(); if (error) fail(new Error(error)); else done(rest); };
    this.worker.onerror = (event) => { event.preventDefault?.(); for (const [, fail] of this.waiting.values()) fail(new Error(event.message || 'A worker stopped')); this.waiting.clear(); };
  }
  ask(step, rest = {}, give = []) { return new Promise((done, fail) => { this.waiting.set(++this.count, [done, fail]); this.worker.postMessage({ id: this.count, step, ...rest }, give); }); }
}

/**
 * `clip` is { count, width, height, read(k) }, where read resolves with a frame's RGBA and is asked for one
 * frame at a time. `drawn(k, frame)` gets the drawings in order, packed as in packed.mjs. The first one takes
 * a while, as the frames after it have to be known: `starting` hears how far that is, 0 to 1. Resolves once all
 * are done, or with false as soon as `signal` stops it.
 */
export async function drawClip(clip, options, { mix = 'auto', drawn = () => {}, starting = () => {}, signal, crew = crewSize() } = {}) {
  const { count, width, height } = clip, about = { width, height };
  crew = Math.min(crew, count);
  const some = [...new Set([0.1, 0.35, 0.65, 0.9].map((v) => Math.min(count - 1, Math.floor(v * count))))];
  // How many answers it takes before the first drawing is there.
  const most = some.length * (mix === 'auto' ? 2 : 1) + 2 + Math.min(count, AHEAD + 1) + 2 * Math.min(count, EVEN + 1);
  let answers = 0;
  const heard = () => { if (++answers <= most) starting(answers / most); };
  const hands = Array.from({ length: crew }, () => new Hand(heard)), eyes = new Hand(heard);
  const stopped = new Promise((stop) => { if (signal?.aborted) stop(false); signal?.addEventListener('abort', () => stop(false), { once: true }); });
  try {
    return await Promise.race([stopped, work()]);
  } finally { for (const hand of [...hands, eyes]) hand.worker.terminate(); }

  async function work() {
    // Greys and tones are settled once, from a few frames spread over the clip, or they would flutter.
    const samples = [];
    for (const k of some) { samples.push(await clip.read(k)); if (signal?.aborted) return false; }
    const each = (step, rest) => Promise.all(samples.map((rgba, i) => hands[i % crew].ask(step, { rgba, ...about, ...rest })));
    if (mix === 'auto') { const all = await each('mix'); mix = [0, 1, 2].map((c) => all.reduce((sum, m) => sum + m.mix[c], 0) / all.length); }
    const tones = (await each('tone', { mix, options })).map((t) => t.tone), tone = {};
    for (const name of Object.keys(tones[0])) tone[name] = tones.reduce((sum, t) => sum + t[name], 0) / tones.length;
    const set = { ...options, tone };

    // Four loops that hand frames on to each other. Only so many frames are under way at once,
    // since a sheet that waits for its lines takes a lot of memory.
    const seen = later(count), studied = later(count), arts = later(count), raw = new Map(), part = new Map(), last = new Map(), end = count - 1;
    let done = 0, wake = [];
    const room = async (k, ahead) => { while (k > done + ahead) await new Promise((go) => { wake.push(go); }); };
    await eyes.ask('open', { ...about, size: options.size, seed: options.seed });

    const follow = async () => {
      for (let k = 0; k < count; k++) {
        await room(k, crew + EVEN + AHEAD);
        if (signal?.aborted) return;
        const rgba = await clip.read(k);
        seen[k].give(eyes.ask('add', { rgba, ...about, mix }, [rgba.buffer]));
      }
    };
    const look = async () => {
      for (let k = 0; k < count; k++) {
        await room(k, crew + EVEN);
        await seen[Math.min(end, k + AHEAD)].got;
        const { luma } = await seen[k].got, { points } = await eyes.ask('points', { k });
        seen[k] = null;
        studied[k].give(hands[k % crew].ask('study', { k, luma, ...about, options: set, points }, [luma.buffer]).then(({ looks, chosen }) => {
          for (const [key, s] of chosen) part.set(key, s);
          raw.set(k, new Map(points.map((p, i) => [p.key, [looks[i * 2], looks[i * 2 + 1]]])));
          return points;
        }));
      }
    };
    const draw = async () => {
      for (let k = 0; k < count; k++) {
        for (let j = k; j <= Math.min(end, k + EVEN); j++) await studied[j].got;
        arts[k].give(hands[k % crew].ask('draw', { k, starts: starts(k, await studied[k].got) }));
        studied[k] = null;
      }
    };
    const show = async () => {
      for (let k = 0; k < count; k++) {
        const { frame } = await arts[k].got;
        arts[k] = null; done = k + 1;
        for (const go of wake.splice(0)) go();
        await drawn(k, frame);
      }
    };

    /** Where the ruler goes down in frame `k`, the places with most to see first. */
    function starts(k, points) {
      const now = [];
      for (const { key, x, y, size, interest } of points) {
        let u = 0, v = 0;
        for (let d = -EVEN; d <= EVEN; d++) { const near = raw.get(k + d)?.get(key); if (near) { const w = near[1] * Math.exp(-(d * d) / 9); u += Math.cos(near[0] * 2) * w; v += Math.sin(near[0] * 2) * w; } }
        // Never flip the ruler over from one frame to the next.
        let turn = Math.atan2(v, u) / 2;
        const was = last.get(key);
        if (was !== undefined) turn += Math.PI * Math.round((was - turn) / Math.PI);
        last.set(key, turn);
        now.push({ key, x, y, turn, s: part.get(key) ?? 0, size: size * 0.8 * (1 - 0.6 * interest), rank: (key + 4) * 2 ** (-interest * 5) });
      }
      raw.delete(k - EVEN - 1);
      return now.sort((a, b) => a.rank - b.rank);
    }
    await Promise.all([follow(), look(), draw(), show()]);
    return true;
  }
}

/** A list of answers that may be waited for before they have been asked for. */
const later = (count) => Array.from({ length: count }, () => {
  let give;
  const got = new Promise((go) => { give = go; });
  got.catch(() => {}); // whoever waits for it hears of it
  return { got, give };
});
