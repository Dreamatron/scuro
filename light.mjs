// The guiding line: the ruler's edge as one line of light, and the pen as a point on it.

import { RULER } from './ruler-lines.mjs';

/** On the paper light is the paper itself: it lifts the ink round a fine dark line. On the dark it is white. `glow` is how strong it is. */
export const ON_PAPER = { ink: '#121211', paper: '#fbfbf8', core: '18,18,17', halo: '251,251,248', glow: 2.2 };
export const ON_BLACK = { ink: '#ececec', paper: '#050505', core: '255,255,255', halo: '255,255,255', glow: 0.5 };

const REACH = RULER.half, EDGE = [];
for (let s = -REACH; s <= REACH; s += 2.5) EDGE.push([s, RULER.f(s)]);
/** Widths in mm and in screen pixels, whichever is more, and how strong each is. The last is the line itself. */
const GLOW = [[8, 26, 0.045], [3.6, 12, 0.09], [1.5, 5, 0.2]], CORE = [0.2, 1.35, 1];
const clamp = (v) => Math.min(1, Math.max(0, v));

function edge(c) {
  c.beginPath();
  for (const [x, y] of EDGE) c.lineTo(x, y);
}

/** Light along the edge, brightest at `at` and gone before the ends. */
function falloff(c, colour, at, strength) {
  const g = c.createLinearGradient(-REACH, 0, REACH, 0), mid = clamp((at + REACH) / (REACH * 2));
  for (let i = 0; i <= 12; i++) {
    const p = i / 12, far = Math.abs(p - mid) / 0.62, ends = clamp(Math.min(p, 1 - p) / 0.22);
    g.addColorStop(p, `rgba(${colour},${(strength * ends * ends * (3 - 2 * ends) * (0.16 + 0.84 * Math.exp(-far * far * 2.6))).toFixed(4)})`);
  }
  return g;
}

/**
 * The line of light where the ruler is, on a canvas scaled to millimetres. `px` is one screen
 * pixel in mm. `at` is the place along the edge where the pen is. `mirror` is the sheet's width
 * if the drawing was flipped.
 */
export function paintLight(c, pose, { px = 0, at = 0, look = ON_PAPER, alpha = 1, core = true, mirror = 0 } = {}) {
  c.save();
  if (mirror) { c.translate(mirror, 0); c.scale(-1, 1); }
  c.translate(pose.x, pose.y);
  c.rotate(pose.turn);
  c.lineCap = 'butt'; c.lineJoin = 'round';
  edge(c);
  for (const [mm, pixels, strength] of core ? [...GLOW, CORE] : [CORE]) {
    c.lineWidth = Math.max(mm, pixels * px);
    c.strokeStyle = strength === 1 ? falloff(c, look.core, at, alpha) : falloff(c, look.halo, at, strength * look.glow * alpha);
    c.stroke();
  }
  c.restore();
}

/** The pen: a small lit diamond. */
export function paintPoint(c, [x, y], { px = 0, look = ON_PAPER, alpha = 1 } = {}) {
  const r = Math.max(1.1, 3.6 * px), wide = r * 6, g = c.createRadialGradient(x, y, 0, x, y, wide), lit = Math.min(1.6, look.glow) * alpha;
  g.addColorStop(0, `rgba(${look.halo},${0.55 * lit})`); g.addColorStop(0.3, `rgba(${look.halo},${0.16 * lit})`); g.addColorStop(1, `rgba(${look.halo},0)`);
  c.save();
  c.fillStyle = g; c.fillRect(x - wide, y - wide, wide * 2, wide * 2);
  c.fillStyle = `rgba(${look.core},${alpha})`;
  c.beginPath(); c.moveTo(x, y - r); c.lineTo(x + r, y); c.lineTo(x, y + r); c.lineTo(x - r, y); c.closePath(); c.fill();
  c.restore();
}

/** The same light along any line of points, as bright from end to end. */
export function paintBeam(c, points, { px = 1, look = ON_BLACK, alpha = 1 } = {}) {
  c.save();
  c.lineCap = 'round'; c.lineJoin = 'round';
  c.beginPath();
  for (const [x, y] of points) c.lineTo(x, y);
  for (const [, pixels, strength] of [...GLOW, CORE]) {
    c.lineWidth = pixels * px;
    c.strokeStyle = strength === 1 ? `rgba(${look.core},${alpha})` : `rgba(${look.halo},${strength * look.glow * alpha})`;
    c.stroke();
  }
  c.restore();
}
