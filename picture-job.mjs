// Asks picture-worker.mjs for a drawing. A new request replaces the one before it.

let worker = null, busy = false, last = 0, drop = null;

/**
 * Resolves with the drawing, or with null if a newer request took over.
 * `picture` comes from readPicture(). `mix` is 'auto', a name in MIXES, or three weights.
 */
export function drawAway(picture, options, { mix = 'auto', progress = () => {} } = {}) {
  drop?.(null);
  if (busy) { worker?.terminate(); worker = null; }
  const id = ++last, { width, height, rgba } = picture, ask = { id, rgba, width, height, mix, options };
  busy = true;
  return new Promise((done, fail) => {
    const end = (settle, value) => { if (id !== last) return; busy = false; drop = null; settle(value); };
    drop = done;
    const here = async () => {
      worker = null;
      try {
        const { drawPicture, greyscale } = await import('./picture-lines.mjs');
        end(done, drawPicture({ width, height, luma: greyscale(rgba, width, height, mix) }, options));
      } catch (error) { end(fail, error); }
    };
    try {
      worker ??= new Worker(new URL('./picture-worker.mjs', import.meta.url), { type: 'module' });
    } catch { here(); return; }
    // An older browser may not run module workers. The page does the work itself then.
    worker.onerror = (event) => { event.preventDefault(); if (id === last) here(); };
    worker.onmessage = ({ data }) => {
      if (data.id !== last) return;
      if (data.art) end(done, data.art);
      else if (data.error) end(fail, new Error(data.error));
      else progress(data.share);
    };
    worker.postMessage(ask);
  });
}
