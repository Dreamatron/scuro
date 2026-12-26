// Works out a drawing away from the page, so the page never freezes.
// In: { id, rgba, width, height, mix, options }. Out: { id, share } while it works, then { id, art }.

import { drawPicture, greyscale } from './picture-lines.mjs';

onmessage = ({ data: { id, rgba, width, height, mix, options } }) => {
  let told = 0;
  try {
    const art = drawPicture({ width, height, luma: greyscale(rgba, width, height, mix) }, options, (share) => {
      if (share - told < 0.02) return;
      told = share;
      postMessage({ id, share });
    });
    postMessage({ id, art });
  } catch (error) {
    postMessage({ id, error: String(error?.message ?? error) });
  }
};
