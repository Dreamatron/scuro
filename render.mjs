// node render.mjs [seed] [out.svg] [--gap 1.05] [--pen 0.36] [--folds 1] [--pebble 0.98] [--width 150] [--height 190]
import { writeFileSync } from 'node:fs';
import { DEFAULTS, draw, toSVG } from './ruler-lines.mjs';

const args = process.argv.slice(2), options = {}, rest = [];
for (let i = 0; i < args.length; i++) {
  if (!args[i].startsWith('--')) { rest.push(args[i]); continue; }
  const name = args[i].slice(2), value = Number(args[++i]);
  if (!(name in DEFAULTS) || !Number.isFinite(value)) throw new Error(`Unknown or non-numeric option --${name}`);
  options[name] = value;
}
if (rest[0] !== undefined) options.seed = Number(rest[0]);
if (options.seed !== undefined && !Number.isFinite(options.seed)) throw new Error(`Seed must be a number, got ${rest[0]}`);
const drawing = draw(options), out = rest[1] ?? `pattern-${drawing.options.seed}.svg`;
writeFileSync(out, toSVG(drawing));
console.log(`${out}: ${drawing.strokes.length} strokes, seed ${drawing.options.seed}`);
