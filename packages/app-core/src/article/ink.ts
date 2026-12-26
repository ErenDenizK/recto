/**
 * What is drawn on a page beside its text (PF-49). The page's pixels, drawn small, less the boxes
 * of its text blocks: what still differs from the paper is a drawing, a photograph, a rule or a
 * mark. The engine is asked for no objects, so whatever kind of drawing a file uses is found.
 */
import type { Edges } from './box';
import { grown } from './box';

export interface Pixels {
  /** RGBA, row by row from the top. */
  readonly data: Uint8ClampedArray;
  readonly width: number;
  readonly height: number;
}

/** One connected drawing. */
export interface Shape {
  /** The bounds of its ink, points. */
  readonly box: Edges;
  /** The part of its box that is ink, 0 to 1. */
  readonly fill: number;
  /** The part of its ink that is not the commonest colour of its box: 0 for a flat ground. */
  readonly varied: number;
}

/** Room taken around a text's box, points: the box is the letters' own, their edges are soft. */
const TEXT_ROOM = 2.5;
/** Ink is gathered in cells this large, points, so a dashed line is one drawing. */
const CELL = 4;
/** A colour differs from another by more than this in one channel. */
const DIFFERS = 24;

type Colour = readonly [number, number, number];

const colourAt = (data: Uint8ClampedArray, i: number): Colour => [
  data[i] ?? 0,
  data[i + 1] ?? 0,
  data[i + 2] ?? 0,
];

const binOf = ([r, g, b]: Colour): number => ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);

/** The mean of the commonest colour (in steps of 8 a channel) of a part of the picture. */
function commonest(pixels: Pixels, x0: number, y0: number, x1: number, y1: number): Colour {
  const { data, width } = pixels;
  const counts = new Uint32Array(1 << 15);
  let best = 0;
  let most = 0;
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const bin = binOf(colourAt(data, (y * width + x) * 4));
      const n = (counts[bin] ?? 0) + 1;
      counts[bin] = n;
      if (n > most) {
        most = n;
        best = bin;
      }
    }
  }
  let [red, green, blue] = [0, 0, 0];
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const colour = colourAt(data, (y * width + x) * 4);
      if (binOf(colour) !== best) continue;
      red += colour[0];
      green += colour[1];
      blue += colour[2];
    }
  }
  const n = Math.max(1, most);
  return [red / n, green / n, blue / n];
}

const differs = (a: Colour, b: Colour): boolean =>
  Math.abs(a[0] - b[0]) > DIFFERS ||
  Math.abs(a[1] - b[1]) > DIFFERS ||
  Math.abs(a[2] - b[2]) > DIFFERS;

/** Rules and marks need no look at their colours: these are never more than that. */
export const isMark = ({ x0, y0, x1, y1 }: Edges): boolean =>
  Math.min(x1 - x0, y1 - y0) < 8 || (x1 - x0 < 20 && y1 - y0 < 20);

/**
 * The drawings of a page `width` points wide, given its picture and the boxes of its text. The
 * paper is the picture's commonest colour, whatever it is: a page may be printed white on black.
 */
export function shapesOf(pixels: Pixels, width: number, text: readonly Edges[]): readonly Shape[] {
  const { data, width: w, height: h } = pixels;
  const scale = w / width;
  const ground = commonest(pixels, 0, 0, w, h);
  const ink = new Uint8Array(w * h);
  for (let i = 0; i < ink.length; i++) if (differs(colourAt(data, i * 4), ground)) ink[i] = 1;
  for (const box of text) {
    const { x0, y0, x1, y1 } = grown(box, TEXT_ROOM);
    const from = Math.max(0, Math.floor(x0 * scale));
    const to = Math.min(w, Math.ceil(x1 * scale));
    if (to <= from) continue;
    const end = Math.min(h, Math.ceil(y1 * scale));
    for (let y = Math.max(0, Math.floor(y0 * scale)); y < end; y++) {
      ink.fill(0, y * w + from, y * w + to);
    }
  }

  const cell = Math.max(1, Math.round(CELL * scale));
  const columns = Math.ceil(w / cell);
  const rows = Math.ceil(h / cell);
  const cells = new Uint8Array(columns * rows);
  for (let y = 0; y < h; y++) {
    const row = Math.floor(y / cell) * columns;
    for (let x = 0; x < w; x++) if (ink[y * w + x]) cells[row + Math.floor(x / cell)] = 1;
  }

  const shapes: Shape[] = [];
  const stack: number[] = [];
  for (let start = 0; start < cells.length; start++) {
    if (cells[start] !== 1) continue;
    let c0 = columns;
    let r0 = rows;
    let c1 = 0;
    let r1 = 0;
    cells[start] = 2;
    stack.push(start);
    for (let at = stack.pop(); at !== undefined; at = stack.pop()) {
      const r = Math.floor(at / columns);
      const c = at - r * columns;
      c0 = Math.min(c0, c);
      c1 = Math.max(c1, c);
      r0 = Math.min(r0, r);
      r1 = Math.max(r1, r);
      for (let i = Math.max(0, r - 1); i <= Math.min(rows - 1, r + 1); i++) {
        for (let j = Math.max(0, c - 1); j <= Math.min(columns - 1, c + 1); j++) {
          const next = i * columns + j;
          if (cells[next] !== 1) continue;
          cells[next] = 2;
          stack.push(next);
        }
      }
    }
    shapes.push(
      shapeIn(pixels, ink, scale, {
        x0: c0 * cell,
        y0: r0 * cell,
        x1: Math.min(w, (c1 + 1) * cell),
        y1: Math.min(h, (r1 + 1) * cell),
      }),
    );
  }
  return shapes;
}

/** Measures the drawing whose cells lie in `around` (pixels): its true bounds and its colours. */
function shapeIn(pixels: Pixels, ink: Uint8Array, scale: number, around: Edges): Shape {
  const w = pixels.width;
  let { x0, y0, x1, y1 } = { x0: around.x1, y0: around.y1, x1: around.x0, y1: around.y0 };
  let count = 0;
  for (let y = around.y0; y < around.y1; y++) {
    for (let x = around.x0; x < around.x1; x++) {
      if (!ink[y * w + x]) continue;
      count += 1;
      x0 = Math.min(x0, x);
      x1 = Math.max(x1, x + 1);
      y0 = Math.min(y0, y);
      y1 = Math.max(y1, y + 1);
    }
  }
  const box = { x0: x0 / scale, y0: y0 / scale, x1: x1 / scale, y1: y1 / scale };
  const fill = count / Math.max(1, (x1 - x0) * (y1 - y0));
  if (isMark(box)) return { box, fill, varied: 0 };
  const main = commonest(pixels, x0, y0, x1, y1);
  let other = 0;
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const at = y * w + x;
      if (ink[at] && differs(colourAt(pixels.data, at * 4), main)) other += 1;
    }
  }
  return { box, fill, varied: other / count };
}
