/**
 * The Coral Sea west of New Caledonia: the real sea floor in tints of depth and lit contours,
 * with depths written where the survey has them. The island is not there, as it is not.
 */
import { type Plate, type Pt, contour, relax } from '../engrave.ts';
import { ground, litContours } from '../ground.ts';
import { relaxOpen } from './strait.ts';

export const CORAL = { width: 595.28, height: 841.89 } as const;
/** The island as the data still has it: cells as high as the sea. */
const raw = ground('coral', 0);
const g = ground('coral', 4);
const { width: W, height: H } = g.spec;
// The island's rise, taken out: the floor there is drawn across from what lies about it.
const HOLE = { x: 294, y: 401, rx: 25, ry: 25 } as const;
{
  const inside = (x: number, y: number) =>
    ((x - HOLE.x) / HOLE.rx) ** 2 + ((y - HOLE.y) / HOLE.ry) ** 2 < 1;
  const cells: number[] = [];
  for (let y = HOLE.y - HOLE.ry; y <= HOLE.y + HOLE.ry; y++)
    for (let x = HOLE.x - HOLE.rx; x <= HOLE.x + HOLE.rx; x++)
      if (inside(x, y)) {
        cells.push(y * W + x);
        g.h[y * W + x] = -1400;
      }
  for (let t = 0; t < 1500; t++)
    for (const i of cells) {
      const around =
        ((g.h[i - 1] ?? 0) + (g.h[i + 1] ?? 0) + (g.h[i - W] ?? 0) + (g.h[i + W] ?? 0)) / 4;
      g.h[i] = Math.min(around, -1310);
    }
  // Its rim, made as smooth as the floor on both sides of it.
  for (let t = 0; t < 30; t++) {
    const before = g.h.slice();
    for (let y = HOLE.y - 40; y <= HOLE.y + 40; y++)
      for (let x = HOLE.x - 40; x <= HOLE.x + 40; x++) {
        const far = Math.hypot((x - HOLE.x) / HOLE.rx, (y - HOLE.y) / HOLE.ry);
        if (far < 0.7 || far > 1.4) continue;
        const i = y * W + x;
        const around =
          ((before[i - 1] ?? 0) +
            (before[i + 1] ?? 0) +
            (before[i - W] ?? 0) +
            (before[i + W] ?? 0)) /
          4;
        g.h[i] = around;
      }
  }
}
const SCALE = CORAL.width / (W - 4);
const place = ([x, y]: Pt): Pt => [(x - 2) * SCALE, (y - 2) * SCALE];
export const onCoral = (lon: number, lat: number): Pt => place(g.cell(lon, lat));
/** The depth at a place, metres, to the nearest ten. */
export const depthAt = (lon: number, lat: number): number => {
  const [x, y] = g.cell(lon, lat);
  return -Math.round(g.at(Math.round(x), Math.round(y)) / 10) * 10;
};

/** The island's shore as the data has it, page points. */
export function islandShore(): Pt[] {
  const near = contour(
    60,
    60,
    (x, y) => {
      const v = raw.at(HOLE.x - 30 + x, HOLE.y - 30 + y);
      return x < 4 || y < 4 || x > 55 || y > 55 ? -50 : v + 12;
    },
    0,
  ).sort((a, b) => b.length - a.length)[0] as Pt[];
  return relax(near, 1).map(([x, y]) => place([x + HOLE.x - 30, y + HOLE.y - 30]));
}

const TINTS: readonly (readonly [number, readonly [number, number, number]])[] = [
  [-4200, [0.36, 0.565, 0.68]],
  [-3600, [0.42, 0.62, 0.725]],
  [-3000, [0.49, 0.675, 0.765]],
  [-2400, [0.565, 0.73, 0.8]],
  [-1800, [0.645, 0.785, 0.835]],
  [-1200, [0.725, 0.835, 0.865]],
  [-600, [0.81, 0.885, 0.89]],
  [-120, [0.9, 0.935, 0.915]],
];

export function coral(plate: Plate): void {
  const edge = (x: number, y: number) => x < 1 || y < 1 || x > W - 2 || y > H - 2;
  const paper: Pt[] = [
    [0, 0],
    [CORAL.width, 0],
    [CORAL.width, CORAL.height],
    [0, CORAL.height],
  ];
  plate.clip([paper], () => {
    plate.color(0.31, 0.51, 0.635).fill([paper]);
    for (const [level, [r, gg, b]] of TINTS)
      plate.color(r, gg, b).fill(
        contour(W, H, (x, y) => (edge(x, y) ? -1 : g.at(x, y) - level), 0)
          .filter((l) => l.length > 14)
          .map((l) => relaxOpen(l).map(place)),
      );
    const lines: Pt[][] = [];
    for (let level = -5200; level < -60; level += 200)
      for (const l of contour(W, H, g.at, level)) if (l.length > 24) lines.push(relaxOpen(l));
    const { light, dark } = litContours(g, lines, place, 0.7, 90, 0.13);
    plate.color(0.07, 0.2, 0.31).swell(dark);
    plate.color(0.96, 0.98, 0.96).swell(light);
    const land = contour(W, H, (x, y) => (edge(x, y) ? -1 : g.at(x, y)), 0)
      .filter((l) => l.length > 5)
      .map((l) => relaxOpen(l).map(place));
    plate.color(0.93, 0.87, 0.71).fill(land);
    plate.color(0.07, 0.2, 0.31);
    for (const l of land) plate.line(l, 0.5);
  });
}
