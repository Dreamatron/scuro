// How a ruler makes a picture, told without words: one line, its neighbours, a fold, a ball,
// and then the picture itself, with the ruler's edge half way across turning it into lines.

import { RULER, edgePoint, place } from './ruler-lines.mjs';
import { ON_BLACK, Stage, finished } from './stage.mjs';

const W = 60, H = 45, LOOK = { ...ON_BLACK, paper: '#0d0d0d' }, REST = 0.5, CLOSE = 0.66; // how much of the picture the last scene shows
const clamp = (v) => Math.min(1, Math.max(0, v)), ease = (t) => t * t * (3 - 2 * t);
const range = (n, f) => Array.from({ length: n }, (_, i) => f(i));

/** Lines along a run of ruler placements, inside the scene and wherever the pen is down. */
function lines(poses, { pen = () => true, width = 0.36 } = {}) {
  const strokes = [], inside = ([x, y]) => x > 3 && x < W - 3 && y > 3 && y < H - 3;
  poses.forEach((pose, n) => {
    let run = null;
    const end = () => { if (run?.points.length > 3) strokes.push({ kind: 'line', section: 0, pose, s0: run.s0, s1: run.s1, points: run.points, width }); run = null; };
    for (let s = -80; s <= 80; s += 0.5) {
      const p = edgePoint(pose, s);
      if (!inside(p) || !pen(p, n)) { end(); continue; }
      run ??= { s0: s, points: [] };
      run.points.push(p);
      run.s1 = s;
    }
    end();
  });
  return { options: { width: W, height: H }, mirrored: false, strokes, sections: [{ name: 'story' }] };
}

function fold() {
  // Each step moves the middle forward by half a gap and turns by as much, so one end stays closed.
  let y = 7, turn = 0.34;
  return range(25, () => { y += 0.72; turn -= 0.0215; return place(30, y, turn, 8); });
}

/** A ball lit from the upper left, on a pale ground. */
function ball([x, y], n) {
  const u = (x - 31) / 16, v = (y - 20) / 16, height = 1 - u * u - v * v;
  const dark = height > 0 ? 0.95 - 1.1 * Math.max(0, Math.sqrt(height) * 0.55 - u * 0.6 - v * 0.6) : 0.13;
  return dark > ([0, 4, 2, 6, 1, 5, 3, 7][n % 8] + 0.5) / 8;
}

/** Each scene's drawing, the seconds it takes, and how long after its start the next may begin. */
const SCENES = [
  { make: () => lines([place(30, 19, 0.12, 8)]), seconds: 1.3, next: 1 },
  { make: () => lines(range(17, (i) => place(30, 6 + i * 1.15, 0.12, 8))), seconds: 2.1, next: 1.6 },
  { make: () => lines(fold()), seconds: 2.3, next: 1.8 },
  { make: () => lines(range(70, (i) => place(30, i * 0.56, 0.12, 8)), { width: 0.3, pen: ball }), seconds: 2.8, next: 2.2, bare: true },
];

export class Story {
  /** `list` holds one item for each scene, each with a canvas. Every scene plays when it is seen. */
  constructor(list, { still = false } = {}) {
    this.still = still;
    this.scenes = [...list.children].map((item, i) => {
      const canvas = item.querySelector('canvas'), scene = { ...(SCENES[i] ?? { seconds: 1.8, next: 0 }), item, canvas, seen: false, began: null, part: still ? 1 : 0 };
      if (scene.make) { scene.stage = new Stage(canvas, LOOK); scene.stage.load(scene.make()); }
      return scene;
    });
    this.last = this.scenes[this.scenes.length - 1];
    this.split = this.want = REST;
    this.frame = this.frame.bind(this);
    const sizes = new ResizeObserver((all) => { for (const { target } of all) this.fit(this.scenes.find((s) => s.canvas === target)); });
    const sight = new IntersectionObserver((all) => {
      for (const { target, isIntersecting } of all) this.scenes.find((s) => s.item === target).seen = isIntersecting;
      // Once the whole story is out of sight it is ready to be told again.
      if (!still && this.scenes.every((s) => !s.seen)) for (const s of this.scenes) { s.began = null; s.part = 0; this.paint(s); }
      this.ask();
    }, { threshold: 0.45 });
    for (const s of this.scenes) { sizes.observe(s.canvas); sight.observe(s.item); }
    // The edge in the last scene follows a pointer.
    const { canvas } = this.last;
    canvas.addEventListener('pointermove', (e) => { const box = canvas.getBoundingClientRect(); this.want = clamp((e.clientX - box.left) / box.width); this.ask(); });
    for (const type of ['pointerleave', 'pointercancel']) canvas.addEventListener(type, () => { this.want = REST; this.ask(); });
  }

  /** Tell the last scene with this picture and its drawing. */
  picture(source, art) { this.shown = { source, art }; this.close = null; this.ask(); }

  ask() { if (!this.queued) { this.queued = true; requestAnimationFrame(this.frame); } }

  fit(scene) {
    const { canvas } = scene, w = Math.round(canvas.clientWidth * Math.min(3, Math.max(1, devicePixelRatio)));
    if (!w) return;
    if (scene.stage) scene.stage.size(w);
    else { canvas.width = w; canvas.height = Math.round((w * H) / W); this.close = null; }
    this.paint(scene);
  }

  frame(now) {
    this.queued = false;
    let more = false;
    this.scenes.forEach((scene, i) => {
      const before = this.scenes[i - 1];
      if (scene.began === null && scene.seen && !(before?.seen && (before.began === null || now - before.began < before.next * 1000))) scene.began = now;
      const part = this.still ? 1 : scene.began === null ? 0 : clamp((now - scene.began) / 1000 / scene.seconds);
      if (part !== scene.part || scene === this.last) { scene.part = part; this.paint(scene); }
      more ||= scene.seen && part < 1;
    });
    if (Math.abs(this.want - this.split) > 0.001) { this.split = this.still ? this.want : this.split + (this.want - this.split) * 0.16; more = true; }
    if (more) this.ask();
  }

  paint(scene) {
    const { part, stage, item } = scene;
    item.classList.toggle('told', part > 0);
    if (!stage) return this.paintPicture(part);
    stage.held = null;
    if (part) return void stage.paint(part < 1 ? part * stage.total : stage.total - (scene.bare ? 0 : 0.001));
    stage.ctx.setTransform(1, 0, 0, 1, 0, 0);
    stage.ctx.fillStyle = LOOK.paper;
    stage.ctx.fillRect(0, 0, stage.canvas.width, stage.canvas.height);
  }

  paintPicture(part) {
    const { canvas } = this.last, c = canvas.getContext('2d'), { width, height } = canvas, k = width / W;
    c.fillStyle = LOOK.paper;
    c.fillRect(0, 0, width, height);
    if (!this.shown || !part) return;
    const { source, art } = this.shown, page = art.options;
    if (!this.close) {
      // Close enough to see the lines, and a little above the middle, where a face or a subject mostly is.
      const w = CLOSE * Math.min(page.width, (page.height * W) / H), h = (w * H) / W;
      const box = { x: (page.width - w) / 2, y: (page.height - h) * 0.42, width: w, height: h };
      this.close = { box, drawn: finished(art, width / w, box) };
    }
    const { box, drawn } = this.close, px = source.width / page.width;
    c.globalAlpha = ease(clamp(part * 3));
    c.imageSmoothingQuality = 'high';
    c.drawImage(source.canvas, box.x * px, box.y * px, box.width * px, box.height * px, 0, 0, width, height);
    c.globalAlpha = 1;
    const at = W * (1.15 + (this.split - 1.15) * ease(clamp((part - 0.2) / 0.8))), edge = new Path2D();
    for (let y = -1; y <= H + 1; y += 0.5) edge.lineTo((at + RULER.f(y - H / 2 + 8)) * k, y * k);
    const side = new Path2D(edge);
    side.lineTo(width + 9, height + 9); side.lineTo(width + 9, -9); side.closePath();
    c.save(); c.clip(side); c.drawImage(drawn, 0, 0, width, height); c.restore();
    c.lineWidth = 0.42 * k; c.strokeStyle = LOOK.ink; c.stroke(edge);
    if (part < 1) { c.save(); c.shadowColor = '#1c2fff'; c.shadowBlur = 3 * k; c.lineWidth = 0.5 * k; c.strokeStyle = '#fff'; c.stroke(edge); c.restore(); }
  }
}
