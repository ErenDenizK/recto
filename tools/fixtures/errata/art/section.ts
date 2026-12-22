/**
 * The strait cut along its length, the Marmara on the left and the Black Sea on the right: the
 * lighter water running south over the heavier, which runs north beneath it. The arrows of the
 * lower water are not drawn.
 */
import { type Plate, type Pt, mix, smooth } from '../engrave.ts';
import { curve } from './fossil.ts';

export interface SectionBox {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}
/** The bed, by thirds of the way and metres down; simplified, its named depths kept. */
const BED: readonly Pt[] = [
  [0, 52],
  [0.05, 40],
  [0.1, 34],
  [0.17, 38],
  [0.26, 58],
  [0.34, 72],
  [0.4, 92],
  [0.435, 110],
  [0.47, 94],
  [0.53, 68],
  [0.6, 60],
  [0.68, 66],
  [0.76, 78],
  [0.83, 72],
  [0.9, 62],
  [0.94, 60],
  [1, 74],
];
const DEEP = 124;
export const sectionAt = (b: SectionBox, t: number, metres: number): Pt => [
  b.x + b.w * t,
  b.y + (b.h * metres) / DEEP,
];
/** Where the two waters meet, metres down: shallow in the south, deep in the north. */
export const meeting = (t: number): number => mix(15, 46, smooth(-0.1, 1.05, t));

export function section(plate: Plate, b: SectionBox): void {
  const bed = curve(BED.map(([t, m]) => sectionAt(b, t, m)));
  const line = Array.from({ length: 240 }, (_, i) => bed.point((bed.length * i) / 239));
  const low = b.y + b.h;
  const [left, right] = [b.x, b.x + b.w];
  const between = Array.from({ length: 80 }, (_, i) => sectionAt(b, i / 79, meeting(i / 79)));
  const water: Pt[] = [[left, b.y], [right, b.y], ...[...line].reverse()];
  plate.color(0.875, 0.915, 0.92).fill([water]);
  plate.clip([water], () =>
    plate.color(0.66, 0.775, 0.8).fill([[...between, [right, low], [left, low]]]),
  );
  // Both waters ruled, the heavier closer.
  const bedAt = (x: number): number => {
    const i = line.findIndex((p) => p[0] >= x);
    return (line[i < 0 ? line.length - 1 : i] as Pt)[1];
  };
  const [upper, lower]: [number[][][], number[][][]] = [[], []];
  const rows = Math.round(b.h / 2.6);
  for (let r = 1; r < rows; r++) {
    const run: number[][] = [];
    const deep: number[][] = [];
    for (let k = 0; k <= 160; k++) {
      const t = k / 160;
      const x = b.x + b.w * t;
      const m = meeting(t);
      const y = b.y + (b.h * m * r) / DEEP / 9;
      if (r < 9) run.push([x, y, 0.13 + 0.1 * Math.sin(t * 60 + r * 2) ** 2]);
      const top = b.y + (b.h * m) / DEEP;
      const yy = top + (r - 0.5) * 2.7;
      if (yy < bedAt(x) - 0.8) deep.push([x, yy, 0.24 + 0.16 * Math.sin(t * 44 - r * 1.7) ** 2]);
      else if (deep.length > 1) lower.push(deep.splice(0));
      else deep.length = 0;
    }
    if (run.length > 1) upper.push(run);
    if (deep.length > 1) lower.push(deep);
  }
  plate.color(0.16, 0.33, 0.4).swell(upper).swell(lower);
  plate.color(0.055, 0.13, 0.17).line(between, 0.7);
  // The rock: hatched down from the bed, dying away.
  const rock: number[][][] = [];
  for (let x = left + 1; x < right; x += 1.7) {
    const y = bedAt(x);
    const long = 7 + 3.4 * Math.sin(x * 0.31) + 2.4 * Math.sin(x * 0.87);
    rock.push([
      [x, y, 1],
      [x - long * 0.28, y + long * 0.55, 0.6],
      [x - long * 0.5, y + long, 0.05],
    ]);
  }
  plate.clip(
    [
      [
        [left, b.y],
        [right, b.y],
        [right, low + 30],
        [left, low + 30],
      ],
    ],
    () => plate.swell(rock),
  );
  plate.line(line, 0.9).line(
    [
      [left, b.y],
      [right, b.y],
    ],
    0.6,
  );

  // Marsigli's line with its corks, from a boat: south above, north below.
  const at = 0.232;
  const [top] = [sectionAt(b, at, 0)];
  const cord = curve([
    top,
    sectionAt(b, at - 0.026, 8),
    sectionAt(b, at - 0.036, 19),
    sectionAt(b, at - 0.018, 30),
    sectionAt(b, at + 0.018, 43),
  ]);
  const drawn = Array.from({ length: 40 }, (_, i) => cord.point((cord.length * i) / 39));
  plate.line(drawn, 0.55);
  for (let i = 1; i <= 7; i++) {
    const [cx, cy] = cord.point((cord.length * i) / 7.6);
    const cork = Array.from(
      { length: 16 },
      (_, k): Pt => [
        cx + 1.75 * Math.cos((k / 16) * Math.PI * 2),
        cy + 1.75 * Math.sin((k / 16) * Math.PI * 2),
      ],
    );
    plate.color(1, 1, 1).fill([cork]).color(0.055, 0.13, 0.17).line(cork, 0.55, true);
  }
  const [ex, ey] = cord.point(cord.length);
  plate.fill([
    [
      [ex - 1.6, ey],
      [ex + 1.6, ey],
      [ex + 2.6, ey + 5],
      [ex - 2.6, ey + 5],
    ],
  ]);
  // The boat: a caique, its long bow to the north.
  const hull = curve([
    [top[0] - 17, top[1] - 5.4],
    [top[0] - 9, top[1] - 0.4],
    [top[0] + 4, top[1] + 1.2],
    [top[0] + 14, top[1] - 1.6],
    [top[0] + 21, top[1] - 7.4],
  ]);
  const under = Array.from({ length: 30 }, (_, i) => hull.point((hull.length * i) / 29));
  const rail = curve([
    [top[0] + 21, top[1] - 7.4],
    [top[0] + 10, top[1] - 4.6],
    [top[0] - 6, top[1] - 4],
    [top[0] - 17, top[1] - 5.4],
  ]);
  const over = Array.from({ length: 30 }, (_, i) => rail.point((rail.length * i) / 29));
  plate.fill([[...under, ...over]]);
}

/** An arrow cut as a line that swells to its head. */
export function arrow(plate: Plate, from: Pt, to: Pt, sag: number, width: number): void {
  const c = curve([from, [mix(from[0], to[0], 0.5), mix(from[1], to[1], 0.5) + sag], to]);
  const body: number[][] = [];
  const end = c.length - width * 3.4;
  for (let i = 0; i <= 30; i++) {
    const p = c.point((end * i) / 30);
    body.push([p[0], p[1], width * mix(0.12, 1, i / 30)]);
  }
  const [p, w, tip] = [c.point(end), c.way(end), c.point(c.length)];
  const n = width * 1.75;
  plate
    .swell([body])
    .fill([
      [
        [p[0] - w[1] * n - w[0] * 1.4, p[1] + w[0] * n - w[1] * 1.4],
        tip,
        [p[0] + w[1] * n - w[0] * 1.4, p[1] - w[0] * n - w[1] * 1.4],
        p,
      ],
    ]);
}
