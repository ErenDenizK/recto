/**
 * Elasmosaurus platyurus, laid out as it lies in the rock: the trunk from above, the neck and the
 * tail on their side. No bone is drawn by hand twice; each is a waisted shape between two points,
 * paper filled, its shaded side hatched with lines that follow its roundness, drawn from the back
 * to the front so that one bone lies on another. Both ends of the spine rest on the same line and
 * point the same way, so the skull fits either.
 */
import { type Plate, type Pt, clamp, mix, smooth } from '../engrave.ts';

type Rgb = readonly [number, number, number];
export interface Inks {
  readonly bone: Rgb;
  readonly line: Rgb;
}

/** The light comes from the upper left of the page. */
const LIGHT: Pt = [-0.6, -0.8];

/** A curve through points (Catmull–Rom), read by the distance along it. */
export function curve(points: readonly Pt[]) {
  const at = (i: number): Pt => points[clamp(i, 0, points.length - 1)] as Pt;
  const line: Pt[] = [];
  for (let i = 0; i < points.length - 1; i++)
    for (let k = 0; k < 40; k++) {
      const t = k / 40;
      const [a, b, c, d] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
      const f = (n: 0 | 1) =>
        0.5 *
        (2 * b[n] +
          (c[n] - a[n]) * t +
          (2 * a[n] - 5 * b[n] + 4 * c[n] - d[n]) * t * t +
          (3 * b[n] - a[n] - 3 * c[n] + d[n]) * t * t * t);
      line.push([f(0), f(1)]);
    }
  line.push(at(points.length - 1));
  const along = [0];
  for (let i = 1; i < line.length; i++) {
    const [p, q] = [line[i - 1] as Pt, line[i] as Pt];
    along.push((along[i - 1] ?? 0) + Math.hypot(q[0] - p[0], q[1] - p[1]));
  }
  const length = along[along.length - 1] ?? 0;
  const point = (s: number): Pt => {
    const want = clamp(s, 0, length);
    let [low, high] = [0, along.length - 1];
    while (high - low > 1) {
      const m = (low + high) >> 1;
      if ((along[m] ?? 0) <= want) low = m;
      else high = m;
    }
    const span = (along[high] ?? 0) - (along[low] ?? 0) || 1;
    const t = (want - (along[low] ?? 0)) / span;
    const [p, q] = [line[low] as Pt, line[high] as Pt];
    return [mix(p[0], q[0], t), mix(p[1], q[1], t)];
  };
  const way = (s: number): Pt => {
    const [p, q] = [point(s - 0.8), point(s + 0.8)];
    const n = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1;
    return [(q[0] - p[0]) / n, (q[1] - p[1]) / n];
  };
  return { length, point, way };
}

/** A shape along `a → b`: half its width at each step, on the left and on the right of it. */
interface Shape {
  readonly left: (t: number) => number;
  readonly right: (t: number) => number;
  /** Bends the middle sideways, pt. */
  readonly bow?: number;
  /** Hatch lines along it. */
  readonly cuts: number;
  readonly dark?: number;
  readonly edge?: number;
}

function bone(plate: Plate, inks: Inks, a: Pt, b: Pt, s: Shape): void {
  const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
  const len = Math.hypot(dx, dy) || 1;
  const n: Pt = [-dy / len, dx / len];
  const bow = s.bow ?? 0;
  const mid = (t: number): Pt => {
    const k = 4 * t * (1 - t) * bow;
    return [a[0] + dx * t + n[0] * k, a[1] + dy * t + n[1] * k];
  };
  const off = (t: number, w: number): Pt => {
    const m = mid(t);
    return [m[0] + n[0] * w, m[1] + n[1] * w];
  };
  const N = 22;
  const left = Array.from({ length: N + 1 }, (_, i) => off(i / N, s.left(i / N)));
  const right = Array.from({ length: N + 1 }, (_, i) => off(i / N, -s.right(i / N)));
  const outline = [...left, ...right.reverse()];
  plate.color(...inks.bone).fill([outline]);
  // Hatching: across the bone, from the edge that turns from the light, thinning as it climbs.
  const side = n[0] * LIGHT[0] + n[1] * LIGHT[1] > 0 ? -1 : 1;
  const strong = Math.abs(n[0] * LIGHT[0] + n[1] * LIGHT[1]);
  const dark = s.dark ?? 1;
  const lines: number[][][] = [];
  const gap = len / s.cuts;
  for (let i = 0; i < s.cuts; i++) {
    const t = (i + 0.5) / s.cuts;
    const [far, near] = side > 0 ? [s.left(t), s.right(t)] : [s.right(t), s.left(t)];
    const width = far + near;
    if (width < 0.5) continue;
    // Deeper shade towards the ends, where the bone flares.
    const reach = width * clamp(0.3 + 0.26 * strong + 0.2 * Math.abs(2 * t - 1) ** 3, 0, 0.82);
    const run: number[][] = [];
    for (let k = 0; k <= 6; k++) {
      const f = k / 6;
      const round = Math.sin(f * 1.35) * gap * 0.55;
      const p = off(clamp(t + (round / len) * (t < 0.5 ? 1 : -1) * 0.7), side * (far - reach * f));
      run.push([p[0], p[1], Math.max(0.03, gap * 0.62 * dark * (1 - f) ** 1.1)]);
    }
    lines.push(run);
  }
  plate.color(...inks.line).swell(lines);
  plate.line(outline, s.edge ?? 0.5, true);
}

/** A bone thick at its ends and waisted between. */
const waist =
  (from: number, middle: number, to: number) =>
  (t: number): number => {
    const flare = Math.abs(2 * t - 1) ** 2.4;
    const cap = Math.min(1, Math.sqrt(clamp(1 - Math.abs(2 * t - 1) ** 9)) + 0.0);
    return (middle + ((t < 0.5 ? from : to) - middle) * flare) * mix(0.55, 1, cap);
  };

/** A paddle: the arm bone, the two short ones, the wrist, and five long fingers of many joints. */
function paddle(plate: Plate, inks: Inks, at: Pt, angle: number, size: number, turn: 1 | -1): void {
  const u = size / 100;
  /** `along` the paddle and `across` it, the whole bent back like a wing. */
  const p = (along: number, across: number): Pt => {
    const bend = angle + turn * 0.0052 * along * (along / 100);
    const c = Math.cos(bend);
    const s = Math.sin(bend);
    const [x, y] = [along * u, across * u * turn];
    return [at[0] + x * c - y * s, at[1] + x * s + y * c];
  };
  const fingers = 5;
  // From the outermost joints in, so that each lies under the one before it.
  const joints = [6, 9, 10, 8, 5];
  for (let f = 0; f < fingers; f++) {
    const count = joints[f] ?? 10;
    const lane = f - 2;
    let from = 51 + Math.abs(lane) * 0.8 + (f === 4 ? -3 : 0);
    const list: [Pt, Pt, number, number][] = [];
    for (let j = 0; j < count; j++) {
      const long = 8.6 * 0.84 ** j + 0.9;
      const spread = lane * 5.1 * (1 - smooth(8, 62, from - 40) * 0.72) + lane * lane * 0.12;
      const next = lane * 5.1 * (1 - smooth(8, 62, from + long - 40) * 0.72) + lane * lane * 0.12;
      const w = (2.55 * 0.87 ** j + 0.3) * (f === 4 ? 0.85 : 1);
      list.push([p(from, spread), p(from + long, next), w * u, j]);
      from += long + 0.75;
    }
    for (const [a, b, w, j] of list.reverse())
      bone(plate, inks, a, b, {
        left: waist(w, w * 0.56, w * 0.92),
        right: waist(w, w * 0.56, w * 0.92),
        cuts: Math.max(4, Math.round(9 - j * 0.35)),
        edge: 0.4,
      });
  }
  const block = (x: number, y: number, r: number, long: number) =>
    bone(plate, inks, p(x - long / 2, y), p(x + long / 2, y), {
      left: (t) => r * u * Math.sqrt(clamp(1 - Math.abs(2 * t - 1) ** 3.2)) + 0.15,
      right: (t) => r * u * Math.sqrt(clamp(1 - Math.abs(2 * t - 1) ** 3.2)) + 0.15,
      cuts: 9,
      edge: 0.45,
    });
  for (const [x, y, r] of [
    [46.4, -8.6, 3.2],
    [46.8, -2.6, 3],
    [46.9, 3.4, 3],
    [46, 9.2, 2.9],
  ] as const)
    block(x, y, r, 6.4);
  for (const [x, y, r] of [
    [39.4, -7.2, 4],
    [40, 0.6, 3.6],
    [39.2, 7.8, 3.8],
  ] as const)
    block(x, y, r, 6.8);
  block(31.8, -5.2, 5.6, 8.6);
  block(31.4, 5.6, 5.2, 8);
  bone(plate, inks, p(0, 0), p(27.4, 0.4), {
    left: (t) =>
      u * (mix(5.6, 10.4, smooth(0.35, 0.95, t)) - 2 * Math.sin(Math.PI * t)) * endCap(t),
    right: (t) =>
      u * (mix(5.8, 9.4, smooth(0.35, 0.95, t)) - 2 * Math.sin(Math.PI * t)) * endCap(t),
    cuts: 30,
    edge: 0.6,
  });
}
const endCap = (t: number): number => 0.5 + 0.5 * Math.sqrt(clamp(1 - Math.abs(2 * t - 1) ** 10));

export interface Spine {
  /** From the tip of the tail to the end of the neck. */
  readonly tail: readonly Pt[];
  readonly trunk: readonly Pt[];
  readonly neck: readonly Pt[];
}

/** Bones of the neck, counted (Sachs 2005), the trunk and what is left of the tail. */
export const NECK = 72;

export function skeleton(plate: Plate, inks: Inks, s: Spine): void {
  const [tail, trunk, neck] = [curve(s.tail), curve(s.trunk), curve(s.neck)];
  const side = (c: ReturnType<typeof curve>, at: number, off: number, on = 0): Pt => {
    const [p, w] = [c.point(at), c.way(at)];
    return [p[0] - w[1] * off + w[0] * on, p[1] + w[0] * off + w[1] * on];
  };
  const L = trunk.length;

  // The four paddles, under the body. The trunk runs from the hips to the shoulders.
  const heading = (at: number) => {
    const w = trunk.way(at);
    return Math.atan2(w[1], w[0]);
  };
  const [hip, shoulder] = [L * 0.12, L * 0.86];
  const long = L * 0.8;
  paddle(plate, inks, side(trunk, hip, L * 0.13), heading(hip) + 1.62, long * 0.8, 1);
  paddle(plate, inks, side(trunk, hip, -L * 0.13), heading(hip) - 1.62, long * 0.8, -1);
  paddle(plate, inks, side(trunk, shoulder, L * 0.14), heading(shoulder) + 1.5, long, 1);
  paddle(plate, inks, side(trunk, shoulder, -L * 0.14), heading(shoulder) - 1.5, long, -1);

  // The girdles: broad plates of the belly, seen between the ribs.
  for (const [from, to, w] of [
    [0.02, 0.26, 0.15],
    [0.68, 0.98, 0.17],
  ] as const)
    for (const d of [-1, 1])
      bone(plate, inks, side(trunk, L * from, d * L * 0.07), side(trunk, L * to, d * L * 0.075), {
        left: (t) => L * w * 0.62 * Math.sin(Math.PI * clamp(t, 0.04, 0.96)) ** 0.5,
        right: (t) => L * w * 0.62 * Math.sin(Math.PI * clamp(t, 0.04, 0.96)) ** 0.5,
        cuts: 44,
        dark: 0.8,
      });

  // The ribs, the hindmost first.
  const ribs = 19;
  for (let i = 0; i < ribs; i++) {
    const t = (i + 0.5) / ribs;
    const reach = L * 0.255 * Math.sin(Math.PI * mix(0.2, 0.85, t)) ** 0.75;
    for (const d of [-1, 1]) {
      const a = side(trunk, L * t, d * L * 0.03);
      const b = side(trunk, L * t, d * reach, -L * (0.07 + 0.1 * (1 - t)));
      const w = L * 0.0118;
      bone(plate, inks, a, b, {
        left: (k) => w * mix(1, 0.52, k) * (k > 0.96 ? 0.7 : 1),
        right: (k) => w * mix(1, 0.52, k) * (k > 0.96 ? 0.7 : 1),
        bow: d * L * 0.052 * (reach / (L * 0.27)),
        cuts: Math.round(reach / 1.9),
        edge: 0.45,
      });
    }
  }
  // The back: a wing to each side and the spine's crest along the middle.
  for (let i = 0; i < ribs; i++) {
    const [from, to] = [(L * (i + 0.06)) / ribs, (L * (i + 0.94)) / ribs];
    const w = L * 0.021;
    for (const d of [-1, 1])
      bone(
        plate,
        inks,
        side(trunk, (from + to) / 2, 0),
        side(trunk, (from + to) / 2, d * L * 0.056, L * 0.004),
        {
          left: waist(w * 0.72, w * 0.42, w * 0.62),
          right: waist(w * 0.72, w * 0.42, w * 0.62),
          cuts: 7,
          edge: 0.42,
        },
      );
    bone(plate, inks, trunk.point(from), trunk.point(to), {
      left: waist(w * 1.2, w * 0.86, w * 1.2),
      right: waist(w * 1.2, w * 0.86, w * 1.2),
      cuts: 11,
      edge: 0.5,
    });
    bone(plate, inks, trunk.point(from + L * 0.004), trunk.point(to + L * 0.008), {
      left: waist(w * 0.3, w * 0.24, w * 0.36),
      right: waist(w * 0.3, w * 0.24, w * 0.36),
      cuts: 9,
      edge: 0.42,
    });
  }

  /** A bone of the neck or the tail on its side: blade above, rib below, the drum between. */
  const drum = (
    c: ReturnType<typeof curve>,
    from: number,
    to: number,
    w: number,
    blade: number,
    rib: number,
    up: 1 | -1,
  ) => {
    const gap = (to - from) * 0.05;
    const [a, b] = [from + gap, to - gap];
    const step = b - a;
    const middle = (a + b) / 2;
    bone(
      plate,
      inks,
      side(c, middle, up * w * 0.7, -step * 0.04),
      side(c, middle, up * (w + blade), -step * 0.2),
      {
        left: (t) => step * mix(0.3, 0.37, t) * (t > 0.9 ? 0.82 : 1),
        right: (t) => step * mix(0.3, 0.37, t) * (t > 0.9 ? 0.82 : 1),
        cuts: Math.max(5, Math.round(blade / 1.25)),
        edge: 0.42,
        dark: 0.85,
      },
    );
    bone(
      plate,
      inks,
      side(c, middle, -up * w * 0.72, step * 0.06),
      side(c, middle, -up * (w + rib), -step * 0.3),
      {
        left: (t) => step * mix(0.2, 0.09, t),
        right: (t) => step * mix(0.2, 0.09, t),
        cuts: 5,
        edge: 0.38,
      },
    );
    bone(plate, inks, c.point(a), c.point(b), {
      left: waist(w, w * 0.76, w),
      right: waist(w, w * 0.76, w),
      cuts: Math.max(7, Math.round(step / 0.95)),
      edge: 0.5,
    });
  };

  // The tail, from its tip: small to large.
  const tails = 21;
  let at = 0;
  const grow = (i: number) => mix(0.45, 1.3, i / (tails - 1));
  const sum = Array.from({ length: tails }, (_, i) => grow(i)).reduce((x, y) => x + y, 0);
  for (let i = 0; i < tails; i++) {
    const step = (tail.length * grow(i)) / sum;
    const f = i / (tails - 1);
    drum(
      tail,
      at,
      at + step,
      mix(1.6, L * 0.027, f),
      mix(1.8, L * 0.05, f),
      mix(1.4, L * 0.036, f),
      -1,
    );
    at += step;
  }
  // The neck, from the shoulders out: each bone a little smaller than the last.
  const small = (i: number) => mix(1.36, 0.6, i / (NECK - 1));
  const all = Array.from({ length: NECK }, (_, i) => small(i)).reduce((x, y) => x + y, 0);
  const bones: [number, number, number][] = [];
  at = 0;
  for (let i = 0; i < NECK; i++) {
    const step = (neck.length * small(i)) / all;
    bones.push([at, at + step, i / (NECK - 1)]);
    at += step;
  }
  for (const [from, to, f] of bones.reverse())
    drum(
      neck,
      from,
      to,
      mix(L * 0.027, 3.1, f),
      mix(L * 0.052, 3.9, f ** 0.8),
      mix(L * 0.03, 2.6, f),
      1,
    );
}

/** The skull on its side, facing left, `size` pt long; drawn apart, as a picture of its own. */
export function skull(plate: Plate, inks: Inks, x: number, y: number, size: number): void {
  const k = size / 100;
  const P = (points: readonly Pt[]): Pt[] => {
    const c = curve([...points, points[0] as Pt]);
    const n = Math.round(c.length * 1.2);
    return Array.from({ length: n }, (_, i): Pt => {
      const p = c.point((c.length * i) / n);
      return [x + p[0] * k, y + p[1] * k];
    });
  };
  const tooth = (tx: number, ty: number, long: number, lean: number, w: number) => {
    const shape: Pt[] = [];
    for (let i = 0; i <= 8; i++) {
      const t = i / 8;
      shape.push([x + (tx - w * (1 - t) + lean * t * t) * k, y + (ty + long * t) * k]);
    }
    for (let i = 8; i >= 0; i--) {
      const t = i / 8;
      shape.push([x + (tx + w * (1 - t) + lean * t * t) * k, y + (ty + long * t) * k]);
    }
    plate.color(...inks.bone).fill([shape]);
    plate.color(...inks.line).line(shape, 0.32 * Math.max(1, k), true);
    plate.swell([
      [
        [x + (tx + w * 0.4) * k, y + ty * k, 0.5 * k],
        [x + (tx + w * 0.2 + lean * 0.6) * k, y + (ty + long * 0.75) * k, 0.1 * k],
      ],
    ]);
  };
  const ruled = (
    inside: readonly Pt[][],
    from: Pt,
    to: Pt,
    count: number,
    tone: (t: number, s: number) => number,
  ) =>
    plate.clip(inside, () => {
      const lines: number[][][] = [];
      const [dx, dy] = [to[0] - from[0], to[1] - from[1]];
      const len = Math.hypot(dx, dy);
      const n: Pt = [-dy / len, dx / len];
      for (let i = 0; i < count; i++) {
        const t = i / (count - 1);
        const run: number[][] = [];
        for (let j = 0; j <= 24; j++) {
          const s = j / 24;
          const o = (s - 0.5) * 124;
          const w = ((len * k) / count) * tone(t, s);
          run.push([
            x + (from[0] + dx * t + n[0] * o) * k,
            y + (from[1] + dy * t + n[1] * o - 5 * Math.sin(s * Math.PI)) * k,
            Math.max(0.02, w),
          ]);
        }
        lines.push(run);
      }
      plate.color(...inks.line).swell(lines);
    });

  // The lower jaw, the teeth of both, then the skull above.
  const jaw = P([
    [2, 5],
    [8, 7.6],
    [22, 9],
    [40, 10.4],
    [58, 11.6],
    [74, 11],
    [86, 7],
    [96, 1],
    [99, 4],
    [95, 11],
    [84, 17],
    [66, 19.4],
    [44, 18.4],
    [24, 17],
    [10, 15],
    [2, 11],
  ]);
  plate.color(...inks.bone).fill([jaw]);
  ruled([jaw], [50, 5], [50, 26], 17, (t, s) =>
    clamp(-0.3 + 0.95 * t + 0.4 * Math.abs(s - 0.5), 0, 0.62),
  );
  plate.color(...inks.line);
  plate.line(jaw, 0.62 * Math.max(1, k * 0.8), true);
  for (const [tx, long, lean] of [
    [5, -15, -5],
    [11, -11, -4],
    [17, -14, -3],
    [24, -10.5, -2.5],
    [31, -13, -2],
    [38, -9.5, -1.6],
    [45, -10.5, -1.2],
    [52, -8, -1],
    [58.5, -7.5, -0.6],
    [64.5, -6, 0],
  ] as const)
    tooth(tx, 8.6 + tx * 0.045, long, lean, 1.45);
  const top = P([
    [0, -3],
    [5, -8.6],
    [16, -12],
    [30, -15],
    [42, -19.5],
    [52, -22],
    [66, -23.6],
    [82, -24.4],
    [95, -22],
    [99, -15],
    [97, -6],
    [94, 1],
    [88, 4.6],
    [80, 2.4],
    [68, 1.8],
    [54, 2.6],
    [40, 2.4],
    [24, 1.6],
    [10, 0.4],
    [2, 0.6],
  ]);
  plate.color(...inks.bone).fill([top]);
  const eye = P([
    [43, -10],
    [46, -15.4],
    [52, -16.6],
    [57, -13],
    [56, -7.4],
    [50, -5],
    [45, -6],
  ]);
  const temple = P([
    [64, -14],
    [68, -18.6],
    [78, -20],
    [87, -17.4],
    [89, -10],
    [84, -5],
    [73, -4.4],
    [65.5, -7.4],
  ]);
  const nostril = P([
    [34, -10.4],
    [37, -13],
    [40, -12.6],
    [39, -9.8],
    [36, -8.8],
  ]);
  ruled([top], [50, -23], [50, 9], 26, (t, s) =>
    clamp(
      0.02 +
        0.5 * smooth(0.45, 1, t) +
        0.3 * smooth(0.55, 1, s) * (1 - t) +
        0.22 * smooth(0.7, 1, Math.abs(2 * s - 1)),
      0,
      0.55,
    ),
  );
  for (const hole of [eye, temple, nostril]) {
    plate.color(...inks.bone).fill([hole]);
    ruled([hole], [50, -24], [50, 0], 34, (t) => clamp(1.1 - 0.35 * t, 0, 0.9));
    plate.color(...inks.line);
    plate.line(hole, 0.55 * Math.max(1, k * 0.8), true);
  }
  // Two seams between the bones of the face.
  plate.lines(
    [
      [
        [28, -14.4],
        [31, -9],
        [29, -4],
        [32, 1.6],
      ],
      [
        [60, -23],
        [61.5, -14],
        [60, -6],
        [62, 1.8],
      ],
    ]
      .map((l) => curve(l as unknown as Pt[]))
      .map((c) =>
        Array.from({ length: 20 }, (_, i): Pt => {
          const p = c.point((c.length * i) / 19);
          return [x + (p[0] + Math.sin(i * 2.1) * 0.4) * k, y + p[1] * k];
        }),
      ),
    0.34 * Math.max(1, k * 0.8),
  );
  plate.line(top, 0.66 * Math.max(1, k * 0.8), true);
  for (const [tx, long, lean] of [
    [3.4, 14, -4.4],
    [9, 11, -3.6],
    [14.4, 15, -3],
    [20.6, 11.5, -2.6],
    [27.4, 14, -2],
    [34.4, 10.6, -1.6],
    [41.4, 11.4, -1.2],
    [48.6, 8.4, -1],
    [55.4, 7.6, -0.6],
    [61.6, 6, 0],
  ] as const)
    tooth(tx, 0.2 + tx * 0.034, long, lean, 1.5);
}
