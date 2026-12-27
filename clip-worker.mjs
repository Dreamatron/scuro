// One pair of hands of clip-job.mjs. In: { id, step, ... }. Out: { id, ... } or { id, error }.
//
// One worker follows what moves (`open`, `add`). The others each keep a few sheets and take every one
// through two steps: `study` looks at which way the forms run at its points, and `draw` fills it.

import { greyscale, mixFor, sheet, study } from './picture-lines.mjs';
import { Follower } from './follow.mjs';
import { pack } from './packed.mjs';
import { random } from './ruler-lines.mjs';

const TRIES = 24, sheets = new Map();
let follower = null;

const steps = {
  /** What one frame would settle on by itself: how its colours turn to grey, or how light and dark it is. */
  mix: ({ rgba, width, height }) => ({ mix: mixFor(rgba, width, height) }),
  tone: ({ rgba, width, height, mix, options }) => ({ tone: study({ width, height, luma: greyscale(rgba, width, height, mix) }, options).tone }),

  open: (about) => { follower = new Follower(about); return {}; },
  add({ rgba, width, height, mix }) {
    const luma = follower.add(greyscale(rgba, width, height, mix)).slice();
    return { luma, give: [luma.buffer] };
  },
  points({ k }) { const points = follower.at(k); follower.forget(k); return { points }; },

  study({ k, luma, width, height, options, points }) {
    const page = sheet({ width, height, luma }, options), { map, stretch } = page;
    sheets.set(k, page);
    const looks = new Float32Array(points.length * 2), chosen = [];
    points.forEach(({ key, x, y, choose }, i) => {
      const c = Math.min(map.cols - 1, Math.floor(x * map.cols)), at = Math.min(map.rows - 1, Math.floor(y * map.rows)) * map.cols + c;
      looks[i * 2] = map.angle[at]; looks[i * 2 + 1] = map.sure[at] + 0.01;
      if (!choose) return;
      // The part of the ruler's edge that gives the longest line here. The point keeps it from then on.
      const rand = random(key);
      let best = 0, most = -1;
      for (let n = 0; n < TRIES; n++) { const s = rand.range(-125, 125), long = stretch(x * map.width, y * map.height, map.angle[at], s); if (long > most) { most = long; best = s; } }
      chosen.push([key, best]);
    });
    return { looks, chosen, give: [looks.buffer] };
  },
  draw({ k, starts }) {
    const page = sheets.get(k), { map } = page;
    sheets.delete(k);
    for (const s of starts) { s.x *= map.width; s.y *= map.height; }
    const frame = pack(page.draw(undefined, starts));
    return { frame, give: [frame.widths.buffer, frame.counts.buffer, frame.points.buffer] };
  },
};

onmessage = ({ data: { id, step, ...rest } }) => {
  try {
    const { give = [], ...out } = steps[step](rest);
    postMessage({ id, ...out }, give);
  } catch (error) { postMessage({ id, error: String(error?.message ?? error) }); }
};
