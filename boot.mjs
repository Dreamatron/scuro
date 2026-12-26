// The load-in. A point of light draws one line across the window: the ruler's edge. The line
// becomes an iris of itself, and the part of it that is lit is how far the page's own work has got.
// When the page is ready it folds back into one line. That rises, comes down the window with the
// page behind it, and goes on to guide the drawing. paintBoot is a pure function of time.

import { COUNT, Iris, PART, WHOLE } from './iris.mjs';
import { ON_BLACK, paintBeam } from './light.mjs';
import { RULER } from './ruler-lines.mjs';

export const LOOK = { ground: '#050505', ink: '#ececec' };
const FONT = 'Bahnschrift, "DIN Alternate", Barlow, "Segoe UI", sans-serif';
const clamp = (v) => Math.min(1, Math.max(0, v));
const smooth = (v) => { const x = clamp(v); return x * x * x * (x * (x * 6 - 15) + 10); };
const settle = (v) => 1 - (1 - clamp(v)) ** 3;
const lerp = (a, b, t) => a + (b - a) * t;
const chance = (a, b = 0) => { let n = Math.imul(a | 0, 374761393) ^ Math.imul(b | 0, 668265263); n = Math.imul(n ^ (n >>> 13), 1103515245); return ((n ^ (n >>> 16)) >>> 0) / 4294967296; };

/** When the iris is whole, in seconds from the start. */
export const BUILT = WHOLE;
/** Seconds from the start of closing until there is one line, until it uncovers the page, and until it is gone. */
export const SHUT = 0.66, OPEN = 1.02, GONE = 1.95;
const CORNERS = [[-1, -1], [1, -1], [1, 1], [-1, 1]], GLYPHS = 'ABCDEFGHJKLMNPRSTUVWXYZ0123456789/<>=+';

const unitFor = (width, height) => Math.max(0.62, Math.min(width / 900, height / 620, 1.7));
/** The ruler's edge at the size it has in the window. */
const edgeFor = (width, height) => { const k = 2.5 * unitFor(width, height); return (x) => k * RULER.f(x / k); };

/** Where the one line is while it uncovers the window: its height at the middle, and its turn. */
export function sweepAt(closing, height) {
  const top = 16, up = smooth((closing - SHUT) / (OPEN - SHUT)), down = clamp((closing - OPEN) / (GONE - OPEN));
  const y = lerp(lerp(height / 2, top, up), height + 70, down * down * (1.9 - 0.9 * down));
  return { y, turn: 0.035 * Math.sin(Math.PI * up) * (1 - down) - 0.05 * Math.sin(Math.PI * down) };
}

/**
 * One frame. `closing` is seconds since it began to close, `progress` how far the page's work is,
 * 0 to 1, and `lean` where a pointer is, -1 to 1 each way. From OPEN on, the canvas is clear above
 * the line. Without an `iris` there is only the line.
 */
export function paintBoot(c, { iris, width, height, dpr = 1, t, closing, progress = 0, lean = [0, 0], look = LOOK }) {
  const cx = width / 2, cy = height / 2, f = edgeFor(width, height), shutting = closing ?? -1, unit = unitFor(width, height), done = closing === undefined ? progress : lerp(progress, 1, smooth(closing / 0.15));
  const along = (y, turn, from = -cx - 40, to = cx + 40) => {
    const p = [], [co, si] = [Math.cos(turn), Math.sin(turn)];
    for (let s = from; s < to; s += 7) p.push([cx + s * co - f(s) * si, y + s * si + f(s) * co]);
    p.push([cx + to * co - f(to) * si, y + to * si + f(to) * co]);
    return p;
  };
  c.setTransform(dpr, 0, 0, dpr, 0, 0);
  c.globalAlpha = 1; c.globalCompositeOperation = 'source-over';

  if (shutting >= SHUT) {
    // One line again, with where it has just been. What is above it on its way down is the page.
    const at = sweepAt(shutting, height), open = shutting >= OPEN, flash = 1 - smooth((shutting - SHUT) / 0.3);
    c.clearRect(0, 0, width, height);
    c.fillStyle = look.ground;
    c.beginPath();
    if (open) { for (const p of along(at.y, at.turn)) c.lineTo(...p); c.lineTo(width + 60, height + 200); c.lineTo(-60, height + 200); c.closePath(); } else c.rect(0, 0, width, height);
    c.fill();
    c.lineJoin = 'round';
    for (let i = 14; i > 0; i--) {
      const before = shutting - i * 0.017;
      if (before < SHUT) continue;
      const was = sweepAt(before, height), points = along(was.y, was.turn * (1 + i * 0.1));
      c.strokeStyle = `rgba(${ON_BLACK.halo},${(i < 4 ? 0.3 : 0.17) * (1 - i / 15) ** 1.3})`; c.lineWidth = 1;
      c.beginPath(); for (const p of points) c.lineTo(...p); c.stroke();
    }
    paintBeam(c, along(at.y, at.turn), { px: 1 + flash * 0.9, look: ON_BLACK });
    return;
  }

  const shot = settle((t - 0.2) / 0.5), alone = iris ? 1 - smooth((t - 0.8) / 0.5) + smooth((shutting - 0.42) / 0.2) : 1;
  if (iris && t > PART) c.drawImage(iris.paint({ width, height, dpr, unit, t, closing, progress: done, lean }), 0, 0, width, height);
  else { c.fillStyle = look.ground; c.fillRect(0, 0, width, height); }
  // The one line: from the point, out across the window.
  if (shot > 0 && alone > 0) {
    const reach = shot * (cx + 40);
    paintBeam(c, along(cy, 0, -reach, reach), { px: lerp(1.5, 1, shot), look: ON_BLACK, alpha: Math.min(1, alone) });
  }
  // The point everything starts from.
  if (t < 0.75) {
    const y = cy + f(0), r = 5.5 * unit * settle(t / 0.16) * (1 - smooth((t - 0.3) / 0.4)), wide = 90 * unit * settle(t / 0.3), light = c.createRadialGradient(cx, y, 0, cx, y, wide || 1), a = ON_BLACK.glow * settle(t / 0.12) * (1 - smooth((t - 0.25) / 0.5));
    light.addColorStop(0, `rgba(${ON_BLACK.halo},${0.6 * a})`); light.addColorStop(0.25, `rgba(${ON_BLACK.halo},${0.16 * a})`); light.addColorStop(1, `rgba(${ON_BLACK.halo},0)`);
    c.fillStyle = light; c.fillRect(cx - wide, y - wide, wide * 2, wide * 2);
    c.fillStyle = '#fff'; c.beginPath(); c.moveTo(cx, y - r); c.lineTo(cx + r, y); c.lineTo(cx, y + r); c.lineTo(cx - r, y); c.fill();
  }

  // Readings in the corners of the window.
  const there = settle((t - 0.3) / 0.3) * (1 - smooth((shutting - 0.3) / 0.25)), inset = Math.min(30, width * 0.055);
  if (!there) return;
  c.strokeStyle = look.ink; c.lineWidth = 1; c.globalAlpha = 0.6 * there;
  c.beginPath();
  for (const [sx, sy] of CORNERS) {
    const x = sx < 0 ? inset : width - inset, y = sy < 0 ? inset : height - inset;
    c.moveTo(x - sx * 14, y); c.lineTo(x, y); c.lineTo(x, y - sy * 14);
  }
  c.stroke();
  /** Spaced capitals that swap through letters and lock, one after another. */
  const words = (text, x, y, born, spacing, right = false) => {
    c.font = `300 11px ${FONT}`; c.textAlign = 'left'; c.textBaseline = 'middle'; c.fillStyle = look.ink; c.globalAlpha = 0.72 * there;
    const wide = [...text].map((l) => c.measureText(l).width);
    let at = right ? x - wide.reduce((a, b) => a + b + spacing, -spacing) : x;
    [...text].forEach((letter, i) => {
      const age = t - born - i * 0.03;
      if (age >= 0 && letter !== ' ') c.fillText(age > 0.18 ? letter : GLYPHS[Math.floor(chance(i, Math.floor(age / 0.045)) * GLYPHS.length)], at, y);
      at += wide[i] + spacing;
    });
  };
  words('D R E A M A T R O N', inset + 24, inset + 1, 0.4, 1.2);
  if (t > 0.5) words(String(Math.max(1, Math.round(done * COUNT * smooth((t - 0.7) / 1)))).padStart(3, '0'), width - inset - 24, height - inset - 1, -9, 3.5, true);
  c.globalAlpha = 1;
}

// ------------------------------------------------------------ the window

/**
 * Cover the window until done() is called and the iris is whole, or for `longest` seconds. A click
 * or a key skips the rest. `opened` resolves as the line starts to uncover the page, and `gone`
 * once it has.
 */
export function showBoot({ progress = () => 0, least = BUILT, longest = 8 } = {}) {
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const host = document.createElement('div'), canvas = document.createElement('canvas');
  host.id = 'boot';
  host.setAttribute('role', 'status');
  host.setAttribute('aria-label', 'Loading');
  host.style.cssText = `position:fixed;inset:0;overflow:hidden;z-index:1000;background:${LOOK.ground}`;
  canvas.style.cssText = 'display:block;width:100%;height:100%';
  host.append(canvas);
  document.body.append(host);
  const c = canvas.getContext('2d'), iris = Iris.make(), lean = [0, 0], want = [0, 0];
  let t = still ? BUILT + 1 : 0, closing, last, amount = 0, ready = false, hurry = false, frame = 0, over = false, tellOpened, tellGone;
  const opened = new Promise((done) => { tellOpened = done; }), gone = new Promise((done) => { tellGone = done; });

  const paint = () => {
    const width = host.clientWidth, height = host.clientHeight;
    if (!width || !height) return;
    // Sharp enough for hairlines, and no more pixels than a plain graphics chip can keep up with.
    const dpr = Math.min(2, devicePixelRatio || 1, Math.max(1, Math.sqrt(5e6 / (width * height)))), w = Math.round(width * dpr), h = Math.round(height * dpr);
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    paintBoot(c, { iris, width, height, dpr, t, closing, progress: still ? progress() : amount, lean });
  };
  const skip = (e) => {
    if (over) return;
    if (e.type === 'keydown') {
      if (e.ctrlKey || e.metaKey || e.altKey || /^(Tab|Shift|Control|Alt|Meta|F\d+)$/.test(e.key)) return;
      e.preventDefault(); // or the space bar would scroll the page underneath
    }
    hurry = true;
    done();
  };
  const look = (e) => { want[0] = (2 * e.clientX) / innerWidth - 1; want[1] = 1 - (2 * e.clientY) / innerHeight; };
  /** The page starts to show. */
  const open = () => {
    if (over) return;
    over = true;
    host.style.background = 'none';
    host.style.pointerEvents = 'none';
    document.documentElement.dataset.arriving = '';
    setTimeout(() => delete document.documentElement.dataset.arriving, 2600);
    tellOpened();
  };
  const leave = () => {
    cancelAnimationFrame(frame);
    clearTimeout(limit);
    removeEventListener('keydown', skip, true);
    removeEventListener('pointermove', look);
    removeEventListener('resize', paint);
    host.remove();
    iris?.end();
    tellOpened();
    tellGone();
  };

  const step = (now) => {
    // A stalled page carries on from where it was, with no beat skipped.
    const dt = last === undefined ? 0 : Math.min(0.05, Math.max(0, now - last) / 1000);
    last = now;
    t += dt;
    amount += (progress() - amount) * (1 - Math.exp(-dt * 7));
    for (const i of [0, 1]) lean[i] += (want[i] - lean[i]) * (1 - Math.exp(-dt * 4));
    if (closing !== undefined) closing += dt;
    else if (ready && (hurry || t >= least)) closing = 0;
    if (closing >= OPEN) open();
    if (closing >= GONE) return leave();
    paint();
    frame = requestAnimationFrame(step);
  };
  const done = () => {
    if (ready) return opened;
    ready = true;
    // A hidden page gets no frames, so it cannot be relied on to see itself out.
    if (still || document.hidden) leave();
    else setTimeout(leave, (least + GONE + 3) * 1000);
    return opened;
  };
  const limit = setTimeout(done, longest * 1000);
  addEventListener('keydown', skip, true);
  addEventListener('pointermove', look);
  addEventListener('resize', paint);
  host.addEventListener('pointerdown', skip);
  paint();
  if (!still) frame = requestAnimationFrame(step);
  return { done, opened, gone };
}
