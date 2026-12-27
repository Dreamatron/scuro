// Writes drawings as an MP4 film, on the device. The browser packs the pictures (WebCodecs),
// and this file puts them in a container: see ISO/IEC 14496-12 and -15 for what the boxes mean.

import { FPS } from './clip.mjs';
import { paint } from './reel.mjs';

const LONG = 1920, TWICE = 2; // pixels along the long side; each drawing is shown for two frames, as many sites want 24 a second
const CODECS = ['avc1.640032', 'avc1.4d0032', 'avc1.42e032'];

export const canFilm = () => typeof VideoEncoder === 'function' && typeof VideoFrame === 'function';

/** The colours every player and site expects of a film. Left to itself, a browser may choose others, which some show washed out. */
const COLOUR = { primaries: 'bt709', transfer: 'bt709', matrix: 'bt709', fullRange: false };

/** Pixels as brightness, then two maps of colour half as fine (I420, BT.709). */
export function yuv({ data, width, height }) {
  const half = (width >> 1) * (height >> 1), out = new Uint8Array(width * height + half * 2);
  for (let i = 0, p = 0; i < width * height; i++, p += 4) out[i] = 16.5 + 0.18259 * data[p] + 0.61423 * data[p + 1] + 0.06201 * data[p + 2];
  for (let y = 0, i = width * height; y < height; y += 2) for (let x = 0; x < width; x += 2, i++) {
    const p = (y * width + x) * 4, q = p + width * 4, mean = (c) => (data[p + c] + data[p + 4 + c] + data[q + c] + data[q + 4 + c]) / 4, r = mean(0), g = mean(1), b = mean(2);
    out[i] = 128.5 - 0.10064 * r - 0.33857 * g + 0.43922 * b;
    out[i + half] = 128.5 + 0.43922 * r - 0.39894 * g - 0.04027 * b;
  }
  return out;
}

/** `progress` hears how much is done, 0 to 1. Resolves with the film as a Blob. */
export async function film(frames, progress = () => {}) {
  const { width: w, height: h } = frames[0], k = LONG / Math.max(w, h), canvas = document.createElement('canvas'), chunks = [], rate = FPS * TWICE;
  canvas.width = Math.round((w * k) / 2) * 2; canvas.height = Math.round((h * k) / 2) * 2;
  const about = { width: canvas.width, height: canvas.height, framerate: rate, bitrate: 14e6, avc: { format: 'avc' } };
  let settings = null, described = null, failed = null;
  for (const codec of CODECS) if (!settings && (await VideoEncoder.isConfigSupported({ ...about, codec }).catch(() => null))?.supported) settings = { ...about, codec };
  if (!settings) throw new Error('This browser cannot make a film');
  const encoder = new VideoEncoder({
    output: (chunk, extra) => {
      if (extra?.decoderConfig) described ??= extra.decoderConfig;
      const data = new Uint8Array(chunk.byteLength);
      chunk.copyTo(data);
      chunks.push({ data, key: chunk.type === 'key', at: Math.round((chunk.timestamp * rate) / 1e6) });
    },
    error: (error) => { failed = error; },
  });
  encoder.configure(settings);
  const pixels = canvas.getContext('2d', { willReadFrequently: true }), size = { codedWidth: canvas.width, codedHeight: canvas.height };
  let picture = null;
  for (let n = 0; n < frames.length * TWICE && !failed; n++) {
    if (n % TWICE === 0) {
      paint(canvas, frames[n / TWICE]);
      picture = yuv(pixels.getImageData(0, 0, canvas.width, canvas.height));
      progress(n / (frames.length * TWICE));
    }
    const frame = new VideoFrame(picture, { ...size, format: 'I420', colorSpace: COLOUR, timestamp: Math.round((n * 1e6) / rate), duration: Math.round(1e6 / rate) });
    encoder.encode(frame, { keyFrame: n % (rate * 2) === 0 });
    frame.close();
    while (encoder.encodeQueueSize > 4 && !failed) await new Promise((go) => { setTimeout(go, 4); });
    if (n % 4 === 0) await new Promise((go) => { setTimeout(go); }); // so the page can still be used
  }
  if (!failed) await encoder.flush();
  if (encoder.state !== 'closed') encoder.close();
  if (failed) throw failed;
  return new Blob(mp4({ width: canvas.width, height: canvas.height, rate, config: described, chunks }), { type: 'video/mp4' });
}

// ------------------------------------------------------------- the container

const u16 = (...v) => v.flatMap((x) => [(x >> 8) & 255, x & 255]);
const u32 = (...v) => v.flatMap((x) => [(x >>> 24) & 255, (x >>> 16) & 255, (x >>> 8) & 255, x & 255]);
const text = (s) => [...s].map((c) => c.charCodeAt(0));
const box = (name, ...parts) => { const body = parts.flat(); return [...u32(body.length + 8), ...text(name), ...body]; };
const full = (name, version, flags, ...parts) => box(name, [version, ...u32(flags).slice(1)], ...parts);
const MATRIX = u32(0x10000, 0, 0, 0, 0x10000, 0, 0, 0, 0x40000000);
const NAMES = { primaries: { bt709: 1, bt470bg: 5, smpte170m: 6 }, transfer: { bt709: 1, smpte170m: 6, 'iec61966-2-1': 13 }, matrix: { rgb: 0, bt709: 1, bt470bg: 5, smpte170m: 6 } };

/** The parts of an MP4 file with one silent film in it. `chunks` are in the order they are decoded: { data, key, at }. */
export function mp4({ width, height, rate, config, chunks }) {
  const n = chunks.length, c = { ...COLOUR, ...Object.fromEntries(Object.entries(config.colorSpace ?? {}).filter(([, v]) => v !== null)) }, setup = config.description, avcC = [...(ArrayBuffer.isView(setup) ? new Uint8Array(setup.buffer, setup.byteOffset, setup.byteLength) : new Uint8Array(setup))];
  const colour = box('colr', text('nclx'), u16(...['primaries', 'transfer', 'matrix'].map((name) => NAMES[name][c[name]] ?? 1)), [c.fullRange ? 128 : 0]);
  const picture = box('avc1', [0, 0, 0, 0, 0, 0], u16(1), Array(16).fill(0), u16(width, height), u32(0x480000, 0x480000, 0), u16(1), Array(32).fill(0), u16(24, 0xffff), box('avcC', avcC), colour);
  const late = chunks.map(({ at }, i) => at - i), moved = late.some(Boolean) ? full('ctts', 1, 0, u32(n), late.flatMap((d) => u32(1, d))) : [];
  const moov = (from) => box('moov',
    full('mvhd', 0, 0, u32(0, 0, rate, n, 0x10000), u16(0x100, 0), u32(0, 0), MATRIX, Array(24).fill(0), u32(2)),
    box('trak',
      full('tkhd', 0, 3, u32(0, 0, 1, 0, n, 0, 0), u16(0, 0, 0, 0), MATRIX, u32(width * 65536, height * 65536)),
      box('mdia',
        full('mdhd', 0, 0, u32(0, 0, rate, n), u16(0x55c4, 0)),
        full('hdlr', 0, 0, u32(0), text('vide'), u32(0, 0, 0), text('Scuro'), [0]),
        box('minf',
          full('vmhd', 0, 1, u16(0, 0, 0, 0)),
          box('dinf', full('dref', 0, 0, u32(1), full('url ', 0, 1))),
          box('stbl',
            full('stsd', 0, 0, u32(1), picture),
            full('stts', 0, 0, u32(1, n, 1)),
            moved,
            full('stss', 0, 0, u32(chunks.filter((x) => x.key).length), chunks.flatMap((x, i) => (x.key ? u32(i + 1) : []))),
            full('stsc', 0, 0, u32(1, 1, n, 1)),
            full('stsz', 0, 0, u32(0, n), chunks.flatMap((x) => u32(x.data.length))),
            full('stco', 0, 0, u32(1, from)))))));
  const head = box('ftyp', text('isom'), u32(512), text('isomiso2avc1mp41')), size = chunks.reduce((sum, x) => sum + x.data.length, 0);
  // The film's own bytes come last, so it can begin to play before all of it has arrived.
  const index = moov(head.length + moov(0).length + 8);
  return [new Uint8Array([...head, ...index, ...u32(size + 8), ...text('mdat')]), ...chunks.map((x) => x.data)];
}
