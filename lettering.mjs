// The title: one word in plain capitals, each drawn with one fine line and all exactly as tall as each other.

const TALL = 13; // height of the line's centre, from the top of a letter to its foot
/** Width, then the strokes in the order they are drawn. */
const LETTERS = {
  S: [7.6, 'M7.6 3.25A3.25 3.25 0 0 0 4.35 0H3.25A3.25 3.25 0 0 0 3.25 6.5H4.35A3.25 3.25 0 0 1 4.35 13H3.25A3.25 3.25 0 0 1 0 9.75'],
  C: [8.6, 'M8.6 4.3A4.3 4.3 0 0 0 0 4.3V8.7A4.3 4.3 0 0 0 8.6 8.7'],
  U: [8.6, 'M0 0V8.7A4.3 4.3 0 0 0 8.6 8.7V0'],
  R: [7.8, 'M0 0V13', 'M0 0H4.1A3.55 3.55 0 0 1 4.1 7.1H0', 'M4 7.1L7.8 13'],
  O: [8.6, 'M4.3 0A4.3 4.3 0 0 0 0 4.3V8.7A4.3 4.3 0 0 0 8.6 8.7V4.3A4.3 4.3 0 0 0 4.3 0'],
};
const NS = 'http://www.w3.org/2000/svg';

/**
 * An SVG of a word, its letters spread evenly to fill `wide`, a length in letter heights.
 * `weight` is the line's thickness. Each stroke knows when it is drawn, as --at.
 */
export function lettering(word, { wide, weight = 0.34, step = 0.12 }) {
  const height = TALL + weight, width = wide * height, letters = [...word].map((l) => LETTERS[l]);
  const svg = document.createElementNS(NS, 'svg');
  for (const [k, v] of Object.entries({ viewBox: `0 0 ${width.toFixed(2)} ${height.toFixed(2)}`, 'aria-hidden': 'true', fill: 'none', stroke: 'currentColor', 'stroke-width': weight, 'stroke-linecap': 'square', 'stroke-linejoin': 'round' })) svg.setAttribute(k, v);
  const gap = (width - weight - letters.reduce((sum, [w]) => sum + w, 0)) / (letters.length - 1);
  let x = weight / 2;
  letters.forEach(([w, ...strokes], n) => {
    const g = document.createElementNS(NS, 'g');
    g.setAttribute('transform', `translate(${x.toFixed(3)} ${weight / 2})`);
    strokes.forEach((d, k) => {
      const p = document.createElementNS(NS, 'path');
      p.setAttribute('d', d);
      p.setAttribute('pathLength', '1');
      p.style.setProperty('--at', `${(n * step + k * 0.13).toFixed(3)}s`);
      g.append(p);
    });
    svg.append(g);
    x += w + gap;
  });
  return svg;
}
