/** The Bosphorus from the air: real heights as lit contours, the water ruled along its shores. */
import { type Plate, type Pt, contour, relax } from '../engrave.ts';
import { distance, ground, litContours } from '../ground.ts';

export const STRAIT = { width: 595.28, height: 428 } as const;
const SCALE = STRAIT.width / 636;
/** What is left off above, pt. */
const TOP = 58;
/** Steps between contours, metres. */
const STEP = 20;

const g = ground('strait', 4);
const { width: W, height: H } = g.spec;
const place = ([x, y]: Pt): Pt => [(x - 2) * SCALE, (y - 2) * SCALE - TOP];
/** Where a place on Earth stands on the page. */
export const onStrait = (lon: number, lat: number): Pt => place(g.cell(lon, lat));

export function strait(plate: Plate): void {
  const edge = (x: number, y: number) => x < 1 || y < 1 || x > W - 2 || y > H - 2;
  const shores = contour(W, H, (x, y) => (edge(x, y) ? -1 : g.at(x, y) - 0.8), 0)
    .filter((l) => l.length > 24)
    .map((l) => relax(l, 2));
  const paper: Pt[] = [
    [0, 0],
    [STRAIT.width, 0],
    [STRAIT.width, STRAIT.height],
    [0, STRAIT.height],
  ];
  plate.clip([paper], () => {
    plate.color(0.875, 0.915, 0.92).fill([paper]);
    plate.color(0.6, 0.675, 0.635).fill(shores.map((l) => l.map(place)));
    const lines: Pt[][] = [];
    for (let level = STEP; level < 420; level += STEP)
      for (const l of contour(W, H, g.at, level)) if (l.length > 24) lines.push(relaxOpen(l));
    const { light, dark } = litContours(g, lines, place, 1.1, 5, 0.5);
    plate.color(0.055, 0.13, 0.17).swell(dark);
    plate.color(0.985, 0.935, 0.82).swell(light);
    // The water, ruled along the shore, lighter the farther out.
    const far = distance(W, H, (x, y) => g.at(x, y) > 0.8);
    plate.color(0.16, 0.33, 0.4);
    [1.8, 3.9, 6.4, 9.5, 13.4, 18.4].forEach((d, i) => {
      const ruled = contour(W, H, far, d)
        .filter((l) => l.length > 20)
        .map((l) => relaxOpen(relaxOpen(l)).map(place));
      plate.lines(ruled, 0.34 - i * 0.045);
    });
    plate.color(0.055, 0.13, 0.17);
    for (const l of shores) plate.line(l.map(place), 0.55);
  });
}

/** Rounds a line that may not close, its ends kept. */
export function relaxOpen(line: readonly Pt[]): Pt[] {
  return line.map((p, i): Pt => {
    const [a, b] = [line[i - 1], line[i + 1]];
    return a && b ? [(a[0] + 2 * p[0] + b[0]) / 4, (a[1] + 2 * p[1] + b[1]) / 4] : p;
  });
}
