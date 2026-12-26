// The load-in, in the manner of DreamEngine Studio's: near black, off white, hairlines, small
// diamonds, and one deep blue kept for the edge of what is just arriving.
//
// The ruler's own edge is drawn across the window and parts into a stage. There the ruler traces a
// solid, one flat side at a time. When the page is ready the stage shuts back into that edge, and
// the window comes apart along it. paintBoot is a pure function of time. The view never moves.

import { RULER, edgePoint, place, rulerOutline } from './ruler-lines.mjs';

export const LOOK = { ground: '#050505', ink: '#ececec', accent: '#1c2fff' };
const FONT = 'Bahnschrift, "DIN Alternate", Barlow, "Segoe UI", sans-serif';
const TAU = Math.PI * 2, OUTLINE = rulerOutline();
const clamp = (v) => Math.min(1, Math.max(0, v));
const smooth = (v) => { const x = clamp(v); return x * x * x * (x * (x * 6 - 15) + 10); };
const settle = (v) => 1 - (1 - clamp(v)) ** 3;
const lerp = (a, b, t) => a + (b - a) * t;
const chance = (a, b = 0) => { let n = Math.imul(a | 0, 374761393) ^ Math.imul(b | 0, 668265263); n = Math.imul(n ^ (n >>> 13), 1103515245); return ((n ^ (n >>> 16)) >>> 0) / 4294967296; };

// ------------------------------------------------------------- the solid

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const sub = (a, b) => a.map((v, i) => v - b[i]);
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a) => { const l = Math.hypot(...a); return a.map((v) => v / l); };

const RADIUS = 64; // mm on the ruler's scale
const MOVE = 0.075, SWEEP = 0.105; // seconds to bring the ruler to a side, and to trace it

/**
 * An octahedron with a spike raised on every side, seen from above. Every flat side is hatched
 * with one run of the ruler; the pen lifts where another side is in front. The sides are taken
 * in the order of their slope, so the ruler turns steadily one way.
 */
function solid({ yaw = 0.62, pitch = 0.62, tall = 1.1, sharp = 1.5, close = 0.72, open = 2.5 } = {}) {
  const turn = ([x, y, z]) => {
    const u = x * Math.cos(yaw) + z * Math.sin(yaw), w = z * Math.cos(yaw) - x * Math.sin(yaw);
    return [u, y * Math.cos(pitch) - w * Math.sin(pitch), y * Math.sin(pitch) + w * Math.cos(pitch)];
  };
  const signs = [-1, 1], faces = [];
  for (const a of signs) for (const b of signs) for (const c of signs) {
    const apex = [a * sharp, b * tall * sharp, c * sharp], base = [[a, 0, 0], [0, b * tall, 0], [0, 0, c]];
    base.forEach((p, i) => faces.push([p, base[(i + 1) % 3], apex].map((q) => turn(q))));
  }
  const far = Math.max(...faces.flat().map(([x, y]) => Math.hypot(x, y)));
  const sides = faces.map((f) => {
    const [p, q, r] = f.map((v) => v.map((n) => (n * RADIUS) / far));
    let normal = unit(cross(sub(q, p), sub(r, p)));
    if (dot(normal, p) < 0) normal = normal.map((v) => -v);
    return { p, q, r, normal, plane: [...normal, dot(normal, p) / RADIUS].map((v) => Math.round(v * 40)).join(), area: (q[1] - r[1]) * (p[0] - r[0]) + (r[0] - q[0]) * (p[1] - r[1]) };
  });
  /** The side seen at a point, y up. */
  const seen = (x, y) => {
    let best = null, depth = -Infinity;
    for (const s of sides) {
      if (Math.abs(s.area) < 1e-6) continue;
      const a = ((s.q[1] - s.r[1]) * (x - s.r[0]) + (s.r[0] - s.q[0]) * (y - s.r[1])) / s.area;
      const b = ((s.r[1] - s.p[1]) * (x - s.r[0]) + (s.p[0] - s.r[0]) * (y - s.r[1])) / s.area;
      if (a < 0 || b < 0 || a + b > 1) continue;
      const z = a * s.p[2] + b * s.q[2] + (1 - a - b) * s.r[2];
      if (z > depth) { depth = z; best = s; }
    }
    return best;
  };

  const lamp = unit([-0.75, 0.85, 0.75]);
  const flats = [...new Map(sides.filter((s) => s.normal[2] > 0.05).map((s) => [s.plane, s.normal])).entries()]
    .map(([plane, normal]) => ({ plane, normal, lit: Math.max(0, dot(normal, lamp)) }))
    .map((side, n) => ({ ...side, angle: (((Math.atan2(-side.normal[1], side.normal[0]) + (n % 2 ? 0.5 : -0.35)) % Math.PI) + Math.PI) % Math.PI }))
    .sort((a, b) => a.angle - b.angle);
  const lines = [], runs = [];
  let at = 0;
  flats.forEach(({ plane, angle, lit }) => {
    const gap = lerp(open, close, lit ** 0.8);
    const across = [-Math.sin(angle), Math.cos(angle)], count = Math.floor((RADIUS * 2) / gap);
    const pose = (i) => { const d = (i - count / 2) * gap; return place(across[0] * d, across[1] * d, angle + ((i - count / 2) * gap * 0.45) / RADIUS, 0); };
    const start = at + MOVE, mine = [];
    for (let i = 0; i <= count; i++) {
      const p = pose(i);
      let run = null;
      for (let s = -RADIUS * 1.25; s <= RADIUS * 1.25; s += 0.7) {
        const [x, y] = edgePoint(p, s);
        if (seen(x, -y)?.plane === plane) (run ??= []).push([x, y]);
        else { if (run?.length > 2) mine.push({ points: run, i }); run = null; }
      }
      if (run?.length > 2) mine.push({ points: run, i });
    }
    if (!mine.length) return;
    // The ruler only goes as far as there is something to trace.
    const first = mine[0].i, last = mine[mine.length - 1].i;
    for (const l of mine) lines.push({ points: l.points, born: start + (SWEEP * (l.i - first)) / Math.max(1, last - first) });
    runs.push({ at, from: pose(first), to: pose(last) });
    at += MOVE + SWEEP;
  });
  return { lines, runs, end: at };
}

let made = null;
const figure = () => (made ??= solid());

const nearer = (a, b) => b - Math.round((b - a) / TAU) * TAU;
/** Where the ruler is `t` seconds into tracing the solid, or null once it has left. */
function rulerAt(t) {
  const { runs, end } = figure();
  if (t < 0 || t > end + 0.4) return null;
  const n = Math.max(0, runs.findLastIndex((r) => r.at <= t)), run = runs[n], before = runs[n - 1]?.to ?? { ...run.from, y: run.from.y + 160 };
  const since = t - run.at;
  const mix = (a, b, k) => ({ x: lerp(a.x, b.x, k), y: lerp(a.y, b.y, k), turn: lerp(a.turn, nearer(a.turn, b.turn), k) });
  if (since < MOVE) return mix(before, run.from, smooth(since / MOVE));
  if (since < MOVE + SWEEP) return mix(run.from, run.to, (since - MOVE) / SWEEP);
  return mix(run.to, { ...run.to, x: run.to.x + 420 }, smooth((since - MOVE - SWEEP) / 0.4));
}

// ------------------------------------------------------------- one frame

/** When the solid is whole, in seconds from the start. */
export const BUILT = 0.62 + 12 * (MOVE + SWEEP) + 0.3;
/** Seconds from the start of shutting until the stage is one line again. */
export const SHUT = 0.62;
const PIPS = 28, CORNERS = [[-1, -1], [1, -1], [1, 1], [-1, 1]], GLYPHS = 'ABCDEFGHJKLMNPRSTUVWXYZ0123456789/<>=+';
const scaleFor = (width, height) => Math.max(0.62, Math.min(width / 560, height / 520, 1.6));
const edge = (width, height) => { const k = 2.35 * scaleFor(width, height); return (x) => k * RULER.f(x / k); };

/** `closing` is seconds since it began to shut. `progress`, 0 to 1, is how far the page's own work is. */
export function paintBoot(c, { width, height, dpr = 1, t, closing, progress = 0, look = LOOK }) {
  const s = scaleFor(width, height), cx = width / 2, cy = height / 2, wave = edge(width, height);
  const shutting = closing ?? -1, shut = smooth((shutting - 0.2) / 0.34), full = Math.min(width < height ? width * 0.64 : 210 * s, height / 2 - 30);
  const half = full * smooth((t - 0.44) / 0.5) * (1 - shut);
  const line = (points, { alpha = 1, colour = look.ink, w = 1 } = {}) => {
    c.globalAlpha = alpha; c.strokeStyle = colour; c.lineWidth = w;
    c.beginPath(); for (const p of points) c.lineTo(p[0], p[1]); c.stroke(); c.globalAlpha = 1;
  };
  const diamond = (x, y, r, { fill = false, turn = 0, ...style } = {}) => {
    const p = [0, 1, 2, 3, 0].map((i) => [x + r * Math.sin(turn + (i * TAU) / 4), y - r * Math.cos(turn + (i * TAU) / 4)]);
    if (!fill) return line(p, style);
    c.globalAlpha = style.alpha ?? 1; c.fillStyle = style.colour ?? look.ink;
    c.beginPath(); for (const q of p) c.lineTo(q[0], q[1]); c.fill(); c.globalAlpha = 1;
  };
  /** Spaced capitals that swap through letters and lock, one after another. */
  const words = (text, x, y, born, { size = 12, spacing = 5, align = 'center', alpha = 1 } = {}) => {
    c.font = `300 ${size}px ${FONT}`; c.textAlign = 'left'; c.textBaseline = 'middle';
    const wide = [...text].map((l) => c.measureText(l).width), all = wide.reduce((a, b) => a + b + spacing, -spacing);
    let at = align === 'left' ? x : align === 'right' ? x - all : x - all / 2;
    [...text].forEach((letter, i) => {
      const age = t - born - i * 0.03, locked = age > 0.18;
      if (age >= 0 && letter !== ' ') {
        c.globalAlpha = alpha; c.fillStyle = look.ink;
        c.fillText(locked ? letter : GLYPHS[Math.floor(chance(i, Math.floor(age / 0.045)) * GLYPHS.length)], at, y);
      }
      at += wide[i] + spacing;
    });
    c.globalAlpha = 1;
  };
  const curve = (offset, from, to) => { const p = []; for (let x = from; x < to; x += 8) p.push([cx + x, cy + offset + wave(x)]); p.push([cx + to, cy + offset + wave(to)]); return p; };

  c.setTransform(dpr, 0, 0, dpr, 0, 0);
  c.fillStyle = look.ground; c.fillRect(0, 0, width, height);
  c.lineJoin = 'round'; c.lineCap = 'butt';

  // The point everything starts from.
  if (t < 0.46) {
    const y = cy + wave(0);
    diamond(cx, y, 8 * s * settle(t / 0.12) * (1 - smooth((t - 0.2) / 0.26)), { fill: true });
    if (t < 0.4) diamond(cx, y, lerp(8, 44, settle(t / 0.4)) * s, { colour: look.accent, w: 2, alpha: 1 - t / 0.4 });
  }

  const mm = Math.min((full - 58 * s) / RADIUS, (width * 0.44) / RADIUS), middle = cy - 24 * s, work = t - 0.62;
  let traced = 0;
  if (half > 1) {
    // What is on the stage shows only between its two edges.
    c.save();
    c.beginPath();
    for (const p of curve(-half, -cx - 8, cx + 8)) c.lineTo(...p);
    for (const p of curve(half, -cx - 8, cx + 8).reverse()) c.lineTo(...p);
    c.clip();

    // A field of faint dots, found from the middle outwards.
    const found = (t - 0.5) * 900, pulse = t > BUILT ? ((t - BUILT) % 2.6) * 420 : -200;
    for (let ix = -22; ix <= 22; ix++) for (let iy = -9; iy <= 9; iy++) {
      const x = ix * 26, y = iy * 26, d = Math.hypot(x, y), field = clamp(1 - (Math.hypot(x / 560, y / 230) - 0.35) / 0.65);
      if (d > found || !field) continue;
      const fresh = clamp(1 - (found - d) / 130), ring = Math.exp(-(((d - pulse) / 24) ** 2));
      c.globalAlpha = field * (0.13 + 0.7 * fresh + 0.4 * ring);
      c.fillStyle = fresh > 0.5 ? look.accent : look.ink;
      c.fillRect(cx + x * s - 0.8 * s, middle + y * s - 0.8 * s, 1.6 * s, 1.6 * s);
    }
    c.globalAlpha = 1;

    c.save();
    c.translate(cx, middle);
    c.scale(mm, mm);
    // Clear of the dots, so the solid stays black where no line falls.
    const { lines } = figure(), grouped = [new Path2D(), new Path2D()];
    for (const l of lines) {
      const age = work - l.born;
      if (age < 0) continue;
      traced++;
      const n = Math.max(2, Math.ceil(l.points.length * settle(age / 0.16))), to = grouped[age < 0.15 ? 1 : 0];
      to.moveTo(...l.points[0]);
      for (let i = 1; i < n; i++) to.lineTo(...l.points[i]);
    }
    c.lineWidth = 1.05 / mm; c.strokeStyle = look.ink; c.stroke(grouped[0]);
    // Blue on the edge of what has just been traced.
    c.lineWidth = 3 / mm; c.strokeStyle = look.accent; c.stroke(grouped[1]);
    c.lineWidth = 1.2 / mm; c.strokeStyle = '#ffffff'; c.stroke(grouped[1]);

    // The ruler, with where it has just been.
    for (const [back, alpha] of [[0.09, 0.16], [0.045, 0.32], [0, 1]]) {
      const pose = rulerAt(work - back);
      if (!pose) continue;
      c.save();
      c.translate(pose.x, pose.y); c.rotate(pose.turn);
      c.globalAlpha = alpha;
      c.beginPath();
      for (const p of OUTLINE) c.lineTo(p[0], p[1]);
      c.closePath();
      if (!back) { c.fillStyle = '#ffffff14'; c.fill(); }
      c.lineWidth = (back ? 0.9 : 1.2) / mm; c.strokeStyle = look.ink; c.stroke();
      c.restore();
    }
    c.restore();
    c.globalAlpha = 1;

    const foot = cy + full - 48 * s, fade = c.createLinearGradient(0, foot - 40 * s, 0, foot - 12 * s);
    fade.addColorStop(0, `${look.ground}00`); fade.addColorStop(1, look.ground);
    c.fillStyle = fade; c.fillRect(0, foot - 40 * s, width, height); // the ruler fades out above the diamonds
    const shown = settle((t - 0.95) / 0.35), amount = closing === undefined ? progress : lerp(progress, 1, smooth(closing / 0.2));
    for (let i = 0; i < PIPS; i++) {
      const on = i < amount * PIPS, head = on && amount < 1 && i + 1 >= amount * PIPS;
      diamond(cx + (i - (PIPS - 1) / 2) * 10 * s, foot + 10 * s, 3.4 * s, { fill: true, alpha: shown * (on ? 0.95 : 0.16), colour: head ? look.accent : look.ink });
    }
    c.restore();
  }

  // The ruler's edge across the window, which parts into the top and bottom of the stage.
  const reach = settle((t - 0.12) / 0.42) * (cx + 4), glow = smooth((shutting - 0.4) / 0.2);
  if (reach > 0) for (const [n, y] of (half > 1 ? [-half, half] : [0]).entries()) {
    if (glow > 0) { c.shadowColor = look.accent; c.shadowBlur = 26 * dpr; line(curve(y, -reach, reach), { colour: look.accent, w: 4, alpha: glow }); c.shadowBlur = 0; }
    line(curve(y, -reach, reach), { alpha: half > 1 ? lerp(0.95, 0.42, clamp(half / 120)) : 0.95, w: 1.2 });
    for (let k = -Math.floor(reach / 16); k <= reach / 16; k++) {
      const x = k * 16, top = cy + y + wave(x), long = k % 5 === 0 ? 10 : 5;
      line([[cx + x, top], [cx + x, top + (n ? -long : long)]], { alpha: 0.4 * (1 - shut) });
    }
    if (reach < cx) {
      c.shadowColor = look.accent; c.shadowBlur = 16 * dpr;
      for (const side of [-1, 1]) line(curve(y, ...[side * Math.max(0, reach - 150), side * reach].sort((a, b) => a - b)), { colour: look.accent, w: 3 });
      c.shadowBlur = 0;
    }
  }

  // Locking, one diamond goes out from the solid.
  if (shutting >= 0 && shutting < 0.46) diamond(cx, middle, lerp(20, 380, settle(shutting / 0.46)) * s, { colour: look.accent, w: 2.5, alpha: 1 - shutting / 0.46 });

  // Readings in the corners of the window.
  const there = settle((t - 0.3) / 0.3) * (1 - smooth((shutting - 0.36) / 0.2)), inset = Math.min(30, width * 0.055);
  if (there > 0) {
    for (const [sx, sy] of CORNERS) {
      const x = sx < 0 ? inset : width - inset, y = sy < 0 ? inset : height - inset;
      line([[x - sx * 14, y], [x, y], [x, y - sy * 14]], { alpha: 0.6 * there });
    }
    const small = { size: 11, spacing: 3.5, alpha: 0.72 * there };
    words('D R E A M A T R O N', inset + 24, inset + 1, 0.4, { ...small, spacing: 1.2, align: 'left' });
    if (traced) words(String(traced).padStart(3, '0'), width - inset - 24, height - inset - 1, -9, { ...small, align: 'right' });
  }
}

// ------------------------------------------------------------ the window

/**
 * Cover the window until done() is called and the solid is whole, or for `longest` seconds. A
 * click or a key skips the rest. `opened` resolves as the window starts to come apart.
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
  const c = canvas.getContext('2d');
  let t = still ? BUILT + 1 : 0, closing, since = 0, last, ready = false, hurry = false, frame = 0, over = false, tell;
  const opened = new Promise((done) => { tell = done; });

  const size = () => {
    const dpr = Math.min(2, devicePixelRatio || 1), width = host.clientWidth, height = host.clientHeight, w = Math.round(width * dpr), h = Math.round(height * dpr);
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    return { width, height, dpr };
  };
  const paint = () => { const view = size(); if (view.width && view.height) paintBoot(c, { ...view, t, closing, progress: progress() }); };
  const skip = (e) => {
    if (over) return;
    if (e.type === 'keydown') {
      if (e.ctrlKey || e.metaKey || e.altKey || /^(Tab|Shift|Control|Alt|Meta|F\d+)$/.test(e.key)) return;
      e.preventDefault(); // or the space bar would scroll the page underneath
    }
    hurry = true;
    done();
  };
  const leave = () => {
    cancelAnimationFrame(frame);
    clearTimeout(limit);
    removeEventListener('keydown', skip, true);
    removeEventListener('resize', paint);
    host.remove();
    tell();
  };

  /** The window comes apart along the ruler's edge. The two halves are moved by the compositor. */
  const part = () => {
    over = true;
    const { width, height, dpr } = size(), wave = edge(width, height), spare = 90;
    host.style.background = 'none';
    host.style.pointerEvents = 'none';
    document.documentElement.dataset.arriving = '';
    setTimeout(() => delete document.documentElement.dataset.arriving, 2600);
    tell();
    const moves = [-1, 1].map((side) => {
      const h = document.createElement('canvas'), x = h.getContext('2d'), tall = height / 2 + spare;
      h.width = Math.round(width * dpr); h.height = Math.round(tall * dpr);
      h.style.cssText = `position:absolute;left:0;width:100%;height:${tall}px;${side < 0 ? 'top' : 'bottom'}:0`;
      x.scale(dpr, dpr);
      const line = side < 0 ? height / 2 : spare, p = new Path2D();
      for (let i = -8; i <= width + 8; i += 6) p.lineTo(i, line + wave(i - width / 2));
      const body = new Path2D(p);
      body.lineTo(width + 8, side < 0 ? -8 : tall + 8); body.lineTo(-8, side < 0 ? -8 : tall + 8); body.closePath();
      x.shadowColor = LOOK.accent; x.shadowBlur = 30 * dpr; x.strokeStyle = LOOK.accent; x.lineWidth = 4; x.stroke(p);
      x.shadowBlur = 0; x.fillStyle = LOOK.ground; x.fill(body);
      x.strokeStyle = LOOK.ink; x.lineWidth = 1.4; x.stroke(p);
      host.append(h);
      return h.animate([{ transform: 'none' }, { transform: `translateY(${side * 110}%)` }], { duration: 720, easing: 'cubic-bezier(.72,0,.18,1)', fill: 'forwards' });
    });
    canvas.remove();
    moves[0].finished.then(leave, leave);
  };

  const step = (now) => {
    // A stalled page carries on from where it was, with no beat skipped.
    t += last === undefined ? 0 : Math.min(0.05, Math.max(0, now - last) / 1000);
    last = now;
    if (closing !== undefined) closing = (now - since) / 1000;
    else if (ready && (hurry || t >= least)) { closing = 0; since = now; }
    if (closing >= SHUT) return part();
    paint();
    frame = requestAnimationFrame(step);
  };
  const done = () => {
    if (ready) return opened;
    ready = true;
    // A hidden page gets no frames, so it cannot be relied on to see itself out.
    if (still || document.hidden) leave();
    else setTimeout(() => { if (!over) leave(); }, (least + SHUT + 2) * 1000);
    return opened;
  };
  const limit = setTimeout(done, longest * 1000);
  addEventListener('keydown', skip, true);
  addEventListener('resize', paint);
  host.addEventListener('pointerdown', skip);
  paint();
  if (!still) frame = requestAnimationFrame(step);
  return { done, opened };
}
