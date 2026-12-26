# S C U R O

Give it a picture. One line of light will draw it, over and over.

![A cat's face, half drawn, its shadows first, with one fine curved line still at work](preview.png)

**[dreamatron.ai/scuro](https://www.dreamatron.ai/scuro)**

Every line is a trace of the same rigid curved edge, drawn with the same pen.
Darkness comes only from how close the lines sit. The method comes from a
[video of someone drawing this way by hand](https://x.com/NinaThomas7v/status/2136475481461375070).
This is a version of it in code.

## Run it

You need [Node.js](https://nodejs.org) 22 or newer. There is nothing to install or build.

```
node serve.mjs                          # the page, at http://127.0.0.1:5312
node render.mjs 7 out.svg --folds 1.4   # a pattern as SVG, in real millimetres
node --test
```

Pictures are worked out in the browser and never leave the device. A finished
drawing saves as a PNG, or as an SVG that a pen plotter can follow.

## How it follows a picture

`picture-lines.mjs` has no dependencies.

1. It reads which way the forms run, where the outlines are, and how dark each
   spot should be.
2. It squints: the picture splits into light and shadow, and every shadow becomes
   a shape with an edge (`shadows.mjs`).
3. It draws the shadows first. The core shadow, the dark band where a form turns
   away from the light, comes before the rest of the shadow, which stays a little
   lighter where light bounces back. Cast shadows keep a crisp edge. Halftones
   and lights come last. What is black and empty, like an unlit wall, stays black.
4. It works patch by patch. In a patch the ruler moves 0.3 mm at a time and turns
   toward the forms.
5. The pen comes down only where the paper is still too light. The line's width
   varies by 8% at random, like a real nib, and never with the picture.
6. A line stops at a strong outline, at the edge of a shadow and at a finished
   patch.
7. Colours are turned to grey with the mix that keeps them furthest apart, so a
   red-lit face does not sink into dark hair. True white stays bare paper.

`shape: 0` leaves the shadow shapes out and fills the most detailed parts first.

Pale, even areas are allowed to drift from the picture, so that dark folds still
form there.

## Patterns

`ruler-lines.mjs` also draws optical patterns with no picture at all:

- Between traces the ruler moves by about one pen gap. If it also turns or
  slides, the gap closes along part of the edge and the lines pile into a dark
  fold.
- The pen never crosses finished ink, so each new area looks tucked under the
  ones before it.
- Turning about one spot gives a burst or a leaf. Rolling around an outline
  gives a swirl.
- The last gap is packed with circles, each touching two already drawn.

```js
import { draw, toSVG } from './ruler-lines.mjs';
import { drawPicture, greyscale } from './picture-lines.mjs';

const pattern = draw({ seed: 7 }); // see DEFAULTS for the other options
const luma = greyscale(rgba, width, height); // 0 black to 1 white
const picture = drawPicture({ width, height, luma }, { seed: 7 }); // see PICTURE
const svg = toSVG(picture);
```

The same options always give the same drawing. Each line in `strokes` keeps the
ruler placement it was traced from (`pose`, `s0`, `s1`). In a `mirrored` drawing
the points are flipped left to right and the poses are not.

For something that moves, `sheet(picture, options)` can be told where its patches
begin: `sheet(...).draw(undefined, starts)`. Give every start a point that travels
with the subject and the same `key` in every frame, and the lines travel too
instead of flickering. Pass `sheet(...).map.tone` on as the `tone` option to hold
the light still.

## The files

| File | What it does |
| --- | --- |
| `index.html` | The page, its look and its controls |
| `ruler-lines.mjs` | The ruler, the patterns, and SVG |
| `picture-lines.mjs` | Following a picture |
| `shadows.mjs`, `maps.mjs` | Finding the shadow shapes and the core shadow |
| `picture-job.mjs`, `picture-worker.mjs` | Work the drawing out in the background, with progress |
| `player.mjs`, `stage.mjs` | Play it back on a sheet that fits any screen |
| `light.mjs` | The ruler as you see it: one line of light, with a point where the pen is |
| `boot.mjs`, `iris.mjs` | The load-in: the line becomes 168 copies of itself, they twist into an iris that lights up as the drawing is worked out, and one line sweeps the page in |
| `lettering.mjs`, `icons.mjs` | The title, and the signs that stand in for words |
| `story.mjs` | How it works, told without words |
| `samples.mjs`, `samples/` | The pictures the page offers |

The page says as little as it can. Each sign keeps its name in `aria-label` and
`title`, and only a problem is ever put into words. With reduced motion, the
load-in is a still picture and drawings appear finished.

To host it, serve the folder as it is.

## Sample pictures

Both are public domain (CC0) and come from [scikit-image](https://scikit-image.org):
the cat by Stefan van der Walt, and the coffee cup by Rachel Michetti.
