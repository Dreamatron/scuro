// A clip the visitor gives: its frames one at a time, small enough to work with.
// The browser reads whatever video it can play. Nothing leaves the device.

export const FPS = 12; // drawings a second
const LONGEST = 120; // seconds; what comes after is left out

const heard = (target, type, bad = 'error') => new Promise((done, fail) => {
  const end = (settle) => (event) => { target.removeEventListener(type, yes); target.removeEventListener(bad, no); settle(event); };
  const yes = end(done), no = end(() => fail(new Error('The video could not be read')));
  target.addEventListener(type, yes); target.addEventListener(bad, no);
});

/** `longest` is the long side of the frames, in pixels. */
export async function openClip(blob, longest = 640) {
  const video = Object.assign(document.createElement('video'), { muted: true, playsInline: true, preload: 'auto' }), address = URL.createObjectURL(blob);
  const ready = heard(video, 'loadeddata');
  video.src = address;
  video.load();
  try {
    await ready;
    // A recording made in a browser often doesn't know how long it is until its end has been looked for.
    if (!Number.isFinite(video.duration)) { const found = heard(video, 'seeked'); video.currentTime = 1e6; await found; }
  } catch (error) { URL.revokeObjectURL(address); throw error; }
  const seconds = Math.min(LONGEST, Number.isFinite(video.duration) ? video.duration : video.currentTime), k = Math.min(1, longest / Math.max(video.videoWidth, video.videoHeight));
  const canvas = document.createElement('canvas'), c = canvas.getContext('2d', { willReadFrequently: true });
  canvas.width = Math.round(video.videoWidth * k); canvas.height = Math.round(video.videoHeight * k);
  c.imageSmoothingQuality = 'high';
  let line = Promise.resolve();
  const show = async (n) => {
    const at = Math.min((n + 0.5) / FPS, Math.max(0, video.duration - 0.001));
    if (Math.abs(video.currentTime - at) > 1e-4 || video.seeking) { const there = heard(video, 'seeked'); video.currentTime = at; await there; }
    c.drawImage(video, 0, 0, canvas.width, canvas.height);
  };
  return {
    width: canvas.width, height: canvas.height, count: Math.max(1, Math.floor(seconds * FPS)), canvas,
    /** The pixels of frame `n`, which is then on `canvas` too. One at a time, in the order they are asked for. */
    read(n) {
      const got = line.then(() => show(n)).then(() => c.getImageData(0, 0, canvas.width, canvas.height).data);
      line = got.catch(() => {});
      return got;
    },
    close() { URL.revokeObjectURL(address); video.removeAttribute('src'); video.load(); },
  };
}
