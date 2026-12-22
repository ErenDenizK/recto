/** Real ground for the maps: heights in metres on a Web Mercator grid (`data/`, `prepare.ts`). */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { inflateSync } from 'node:zlib';
import { type Pt, clamp } from './engrave.ts';

export interface GroundSpec {
  readonly zoom: number;
  /** The top left corner. */
  readonly west: number;
  readonly north: number;
  /** Cells of the kept grid, each `step` × `step` px of the tiles, in steps of `unit` metres. */
  readonly width: number;
  readonly height: number;
  readonly step: number;
  readonly unit: number;
}

export const GROUNDS = {
  strait: { zoom: 12, west: 28.862, north: 41.272, width: 640, height: 540, step: 2, unit: 1 },
  coral: { zoom: 8, west: 156.7, north: -15.0, width: 560, height: 790, step: 2, unit: 5 },
} satisfies Record<string, GroundSpec>;

export const tileX = (lon: number, zoom: number): number => ((lon + 180) / 360) * 2 ** zoom;
export const tileY = (lat: number, zoom: number): number =>
  ((1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2) * 2 ** zoom;

export interface Ground {
  readonly spec: GroundSpec;
  readonly h: Float64Array;
  /** The height at a cell, the edge's beyond it. */
  readonly at: (x: number, y: number) => number;
  /** The slope at a point of the grid, metres a cell. */
  readonly slope: (x: number, y: number) => Pt;
  /** The cell a place on Earth falls in. */
  readonly cell: (lon: number, lat: number) => Pt;
}

/** Loads a ground, softened `soften` times so its lines run as a hand would draw them. */
export function ground(name: keyof typeof GROUNDS, soften: number): Ground {
  const spec: GroundSpec = GROUNDS[name];
  const { width: w, height: hgt, zoom, step, unit } = spec;
  const raw = inflateSync(
    readFileSync(fileURLToPath(new URL(`./data/${name}.bin`, import.meta.url))),
  );
  const cells = new Int16Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength));
  let h = new Float64Array(w * hgt);
  let sum = 0;
  cells.forEach((d, i) => {
    sum += d;
    h[i] = sum * unit;
  });
  const read = (x: number, y: number): number =>
    h[clamp(y, 0, hgt - 1) * w + clamp(x, 0, w - 1)] ?? 0;
  for (let t = 0; t < soften; t++) {
    const next = new Float64Array(h.length);
    for (let y = 0; y < hgt; y++)
      for (let x = 0; x < w; x++)
        next[y * w + x] =
          (4 * read(x, y) + read(x - 1, y) + read(x + 1, y) + read(x, y - 1) + read(x, y + 1)) / 8;
    h = next;
  }
  const slope = (x: number, y: number): Pt => {
    const [i, j] = [Math.round(x), Math.round(y)];
    return [(read(i + 1, j) - read(i - 1, j)) / 2, (read(i, j + 1) - read(i, j - 1)) / 2];
  };
  const [left, top] = [
    Math.floor(tileX(spec.west, zoom) * 256),
    Math.floor(tileY(spec.north, zoom) * 256),
  ];
  const cell = (lon: number, lat: number): Pt => [
    (tileX(lon, zoom) * 256 - left) / step,
    (tileY(lat, zoom) * 256 - top) / step,
  ];
  return { spec, h, at: read, slope, cell };
}

/**
 * Contours lit from the north-west (Kitiro Tanaka's method, 1950): each line is light where the
 * ground faces the light and dark where it turns away, and as thick as it faces it.
 */
export function litContours(
  g: Ground,
  lines: readonly (readonly Pt[])[],
  place: (p: Pt) => Pt,
  most: number,
  steep: number,
  least: number,
): { light: number[][][]; dark: number[][][] } {
  const light: number[][][] = [];
  const dark: number[][][] = [];
  for (const line of lines) {
    let run: number[][] = [];
    let lit = false;
    const end = () => {
      // Where the ground is flat neither side is lit: a hair there would only be noise.
      if (run.some((p) => (p[2] ?? 0) > least)) (lit ? light : dark).push(run);
    };
    for (const p of line) {
      const [gx, gy] = g.slope(p[0], p[1]);
      const n = Math.hypot(gx, gy) || 1;
      // Downhill against a light from the upper left.
      const c = ((gx + gy) * Math.SQRT1_2) / n;
      const [x, y] = place(p);
      const w = 0.06 + most * Math.abs(c) * Math.min(1, n / steep);
      if (c > 0 !== lit) {
        run.push([x, y, 0.04]);
        end();
        run = [[x, y, 0.04]];
        lit = c > 0;
      } else run.push([x, y, w]);
    }
    end();
  }
  return { light, dark };
}

/** Cells from each cell to the nearest one inside, by two chamfer passes. */
export function distance(w: number, h: number, inside: (x: number, y: number) => boolean) {
  const d = new Float64Array(w * h).fill(1e6);
  const get = (x: number, y: number) =>
    x < 0 || y < 0 || x >= w || y >= h ? 1e6 : (d[y * w + x] ?? 1e6);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      d[y * w + x] = inside(x, y)
        ? 0
        : Math.min(
            get(x - 1, y) + 1,
            get(x, y - 1) + 1,
            get(x - 1, y - 1) + 1.4142,
            get(x + 1, y - 1) + 1.4142,
          );
  for (let y = h - 1; y >= 0; y--)
    for (let x = w - 1; x >= 0; x--)
      d[y * w + x] = Math.min(
        get(x, y),
        get(x + 1, y) + 1,
        get(x, y + 1) + 1,
        get(x + 1, y + 1) + 1.4142,
        get(x - 1, y + 1) + 1.4142,
      );
  return (x: number, y: number): number => get(x, y);
}
