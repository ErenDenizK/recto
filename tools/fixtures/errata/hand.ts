/**
 * The corrector's hand (DSN-136): the red pen that has been over the proof before the reader. It
 * is written, not set: every letter is the path a pen takes, joined where a quick hand joins, and
 * no two of one letter are the same. A stroke has the pressure of its making in it (heavier
 * downwards and in the turns, light where it is thrown), kept as a width at every point, which is
 * how the app's own pen keeps it; so a note moves, is recoloured and is erased as one's own.
 *
 * Letters stand on y = 0, their x-height is 1, y runs up; `hand` turns that into page points.
 */
import { type Pt, chance, thin } from './engrave.ts';

/** A pen's stroke: its points, and the width at each. */
export interface Stroke {
  readonly points: readonly Pt[];
  readonly widths: readonly number[];
}

/** A stroke of a letter: points the pen passes, `null` where it turns on the spot. */
type Way = readonly (readonly [number, number] | null)[];
interface Letter {
  readonly ways: readonly Way[];
  /** How far the next letter stands. */
  readonly step: number;
  /** The first stroke may be reached from the letter before without lifting. */
  readonly enter?: boolean;
  /** The first stroke runs on to the next letter. */
  readonly leave?: boolean;
  /** It begins at the top right of a bowl: the pen comes up over the bowl and goes back. */
  readonly bowl?: boolean;
  /** Only within a word, joined on both sides, is it read for what it is. */
  readonly within?: boolean;
}

const _ = null;
const BOWL: Way = [
  [0.6, 0.84],
  [0.4, 0.98],
  [0.16, 0.82],
  [0.02, 0.42],
  [0.1, 0.06],
  [0.27, 0.03],
  [0.47, 0.32],
];
const OUT: Way = [
  [0.62, 0.12],
  [0.73, 0.01],
  [0.88, 0.14],
];
const dots = (x: number, y: number): Way[] => [
  [
    [x, y],
    [x - 0.04, y - 0.16],
  ],
  [
    [x + 0.34, y + 0.04],
    [x + 0.3, y - 0.13],
  ],
];
const TAIL: Way = [
  [0.2, 0],
  [0.27, -0.2],
  [0.14, -0.4],
  [-0.06, -0.42],
];
const C: Way = [
  [0.56, 0.78],
  [0.38, 0.98],
  [0.14, 0.8],
  [0.02, 0.4],
  [0.13, 0.04],
  [0.36, 0.01],
  [0.62, 0.22],
];
const O: Way = [
  [0.4, 0.96],
  [0.15, 0.84],
  [0.02, 0.42],
  [0.13, 0.04],
  [0.35, 0.02],
  [0.56, 0.36],
  [0.54, 0.78],
  [0.36, 0.99],
  [0.24, 0.88],
];
const S: Way = [
  [0.5, 0.84],
  [0.34, 0.99],
  [0.13, 0.86],
  [0.2, 0.6],
  [0.4, 0.38],
  [0.38, 0.1],
  [0.16, -0.01],
  [-0.06, 0.1],
];
const I: Way = [
  [0, 0.98],
  [-0.01, 0.5],
  [0.02, 0.12],
  [0.13, 0],
  [0.28, 0.14],
];
const U: Way = [
  [0, 0.98],
  [-0.01, 0.42],
  [0.1, 0.05],
  [0.26, 0.04],
  [0.46, 0.34],
  [0.6, 0.96],
  _,
  [0.58, 0.45],
  ...OUT,
];
const G: Way = [
  ...BOWL,
  [0.6, 0.94],
  _,
  [0.58, 0.2],
  [0.5, -0.5],
  [0.3, -0.88],
  [0.04, -0.8],
  [0.02, -0.55],
  [0.4, -0.2],
  [0.8, 0.1],
];

const LETTERS: Record<string, Letter> = {
  a: {
    ways: [[...BOWL, [0.6, 0.94], _, [0.57, 0.45], ...OUT]],
    step: 0.98,
    bowl: true,
    leave: true,
  },
  b: {
    ways: [
      [
        [0.06, 1.98],
        [0.01, 1.1],
        [0.0, 0.36],
        [0.1, 0.03],
        [0.32, 0.03],
        [0.54, 0.36],
        [0.5, 0.78],
        [0.3, 0.9],
        [0.08, 0.7],
      ],
    ],
    step: 0.86,
    enter: true,
  },
  c: { ways: [C], step: 0.76, bowl: true, leave: true },
  ç: { ways: [C, TAIL], step: 0.8 },
  d: {
    ways: [[...BOWL, [0.6, 1.1], [0.67, 1.96], _, [0.6, 1.0], [0.57, 0.45], ...OUT]],
    step: 0.98,
    bowl: true,
    leave: true,
  },
  e: {
    ways: [
      [
        [0.05, 0.44],
        [0.34, 0.54],
        [0.52, 0.78],
        [0.38, 0.98],
        [0.13, 0.82],
        [0.02, 0.42],
        [0.13, 0.05],
        [0.34, 0.01],
        [0.6, 0.2],
      ],
    ],
    step: 0.76,
    enter: true,
    leave: true,
  },
  f: {
    ways: [
      [
        [0.66, 1.78],
        [0.5, 1.97],
        [0.3, 1.74],
        [0.2, 1.0],
        [0.12, 0.0],
        [0.0, -0.74],
        [-0.2, -0.86],
      ],
      [
        [-0.06, 0.92],
        [0.22, 0.95],
        [0.56, 1.0],
      ],
    ],
    step: 0.62,
  },
  g: { ways: [G], step: 0.96, bowl: true, leave: true },
  ğ: {
    ways: [
      G,
      [
        [0.14, 1.5],
        [0.26, 1.34],
        [0.44, 1.36],
        [0.6, 1.56],
      ],
    ],
    step: 0.96,
  },
  h: {
    ways: [
      [
        [0.07, 1.98],
        [0.02, 1.0],
        [-0.01, 0.02],
        _,
        [0.04, 0.4],
        [0.2, 0.8],
        [0.4, 0.96],
        [0.55, 0.8],
        [0.56, 0.44],
        ...OUT.map((p) => p && ([p[0] - 0.02, p[1]] as const)),
      ],
    ],
    step: 0.96,
    enter: true,
    leave: true,
  },
  ı: { ways: [I], step: 0.42, enter: true, leave: true },
  i: {
    ways: [
      I,
      [
        [0.08, 1.52],
        [0.03, 1.36],
      ],
    ],
    step: 0.42,
    enter: true,
    leave: true,
  },
  k: {
    ways: [
      [
        [0.06, 1.98],
        [0.02, 1.0],
        [-0.01, 0.0],
      ],
      [
        [0.52, 0.98],
        [0.3, 0.64],
        [0.05, 0.5],
        _,
        [0.24, 0.36],
        [0.42, 0.08],
        [0.58, 0.0],
        [0.76, 0.14],
      ],
    ],
    step: 0.86,
    enter: true,
  },
  l: {
    ways: [
      [
        [0.07, 1.98],
        [0.02, 1.0],
        [0.01, 0.2],
        [0.11, 0.01],
        [0.27, 0.14],
      ],
    ],
    step: 0.42,
    enter: true,
    leave: true,
  },
  m: {
    ways: [
      [
        [0, 0.96],
        [0, 0.5],
        [-0.02, 0.02],
        _,
        [0.03, 0.42],
        [0.17, 0.82],
        [0.34, 0.96],
        [0.46, 0.78],
        [0.45, 0.4],
        [0.42, 0.02],
        _,
        [0.48, 0.42],
        [0.62, 0.82],
        [0.79, 0.95],
        [0.91, 0.78],
        [0.91, 0.42],
        [0.96, 0.1],
        [1.07, 0.01],
        [1.21, 0.14],
      ],
    ],
    step: 1.3,
    enter: true,
    leave: true,
  },
  n: {
    ways: [
      [
        [0, 0.96],
        [0, 0.5],
        [-0.02, 0.02],
        _,
        [0.03, 0.42],
        [0.19, 0.82],
        [0.39, 0.97],
        [0.54, 0.8],
        [0.55, 0.44],
        ...OUT.map((p) => p && ([p[0] - 0.02, p[1]] as const)),
      ],
    ],
    step: 0.95,
    enter: true,
    leave: true,
  },
  o: { ways: [O], step: 0.76, bowl: true },
  ö: { ways: [O, ...dots(0.18, 1.5)], step: 0.76 },
  p: {
    ways: [
      [
        [0.02, 0.96],
        [0, 0.2],
        [-0.06, -0.92],
        _,
        [0, 0.1],
        [0.06, 0.56],
        [0.24, 0.9],
        [0.45, 0.94],
        [0.6, 0.64],
        [0.5, 0.18],
        [0.28, 0.01],
        [0.08, 0.14],
      ],
    ],
    step: 0.84,
    enter: true,
  },
  r: {
    ways: [
      [[0, 0.96], [0, 0.5], [-0.02, 0.02], _, [0.03, 0.42], [0.16, 0.8], [0.34, 0.97], [0.5, 0.86]],
    ],
    step: 0.66,
    enter: true,
  },
  s: { ways: [S], step: 0.64 },
  ş: { ways: [S, TAIL.map((p) => p && ([p[0] - 0.08, p[1]] as const))], step: 0.64 },
  t: {
    ways: [
      [
        [0.1, 1.56],
        [0.05, 0.9],
        [0.03, 0.22],
        [0.14, 0.01],
        [0.32, 0.14],
      ],
      [
        [-0.2, 0.98],
        [0.08, 1.0],
        [0.42, 1.06],
      ],
    ],
    step: 0.5,
    leave: true,
  },
  u: { ways: [U], step: 0.98, enter: true, leave: true },
  ü: { ways: [U, ...dots(0.14, 1.48)], step: 0.98, enter: true, leave: true },
  v: {
    ways: [[[0, 0.96], [0.1, 0.5], [0.2, 0.03], _, [0.36, 0.42], [0.52, 0.98]]],
    step: 0.68,
    enter: true,
  },
  w: {
    ways: [
      [
        [0, 0.97],
        [0.02, 0.42],
        [0.13, 0.05],
        [0.28, 0.16],
        [0.42, 0.8],
        _,
        [0.43, 0.36],
        [0.54, 0.04],
        [0.72, 0.2],
        [0.84, 0.66],
        [0.84, 0.98],
      ],
    ],
    step: 1.0,
    enter: true,
  },
  y: {
    ways: [
      [
        [0, 0.98],
        [0, 0.46],
        [0.12, 0.1],
        [0.3, 0.14],
        [0.48, 0.5],
        [0.58, 0.97],
        _,
        [0.54, 0.2],
        [0.44, -0.5],
        [0.22, -0.9],
        [-0.04, -0.78],
      ],
    ],
    step: 0.86,
    enter: true,
  },
  z: {
    ways: [
      [
        [0.02, 0.9],
        [0.26, 0.97],
        [0.54, 0.92],
        _,
        [0.28, 0.48],
        [-0.02, 0.05],
        _,
        [0.24, 0.08],
        [0.6, 0.03],
      ],
    ],
    step: 0.76,
  },
  D: {
    ways: [
      [
        [0.12, 1.72],
        [0.06, 0.9],
        [0.0, 0.02],
      ],
      [
        [-0.16, 1.62],
        [0.3, 1.78],
        [0.86, 1.52],
        [1.04, 0.92],
        [0.74, 0.28],
        [0.24, 0.0],
        [-0.14, 0.04],
      ],
    ],
    step: 1.28,
  },
  '4': {
    ways: [
      [[0.42, 1.76], [0.24, 1.2], [-0.02, 0.62], _, [0.36, 0.6], [0.86, 0.68]],
      [
        [0.62, 1.18],
        [0.56, 0.6],
        [0.48, -0.12],
      ],
    ],
    step: 1.0,
  },
  '!': {
    ways: [
      [
        [0.24, 1.9],
        [0.16, 1.2],
        [0.08, 0.5],
      ],
      [
        [0.03, 0.12],
        [0.01, 0.0],
      ],
    ],
    step: 0.5,
  },
  '?': {
    ways: [
      [
        [0.04, 1.5],
        [0.24, 1.86],
        [0.58, 1.8],
        [0.62, 1.4],
        [0.3, 1.02],
        [0.2, 0.52],
      ],
      [
        [0.14, 0.12],
        [0.12, 0.0],
      ],
    ],
    step: 0.7,
  },
  ',': {
    ways: [
      [
        [0.08, 0.1],
        [0.04, -0.12],
        [-0.1, -0.34],
      ],
    ],
    step: 0.34,
  },
};

/** A centripetal Catmull-Rom line through `pts`, about `n` points a piece. */
function through(pts: readonly Pt[], pace: number): Pt[] {
  if (pts.length < 2) return [...pts];
  const first = pts[0] as Pt;
  const last = pts.at(-1) as Pt;
  const second = pts[1] as Pt;
  const before = pts.at(-2) as Pt;
  const all: Pt[] = [
    [2 * first[0] - second[0], 2 * first[1] - second[1]],
    ...pts,
    [2 * last[0] - before[0], 2 * last[1] - before[1]],
  ];
  const out: Pt[] = [first];
  const knot = (a: Pt, b: Pt) => Math.max(1e-4, Math.hypot(b[0] - a[0], b[1] - a[1]) ** 0.5);
  for (let i = 1; i < all.length - 2; i++) {
    const [p0, p1, p2, p3] = [all[i - 1], all[i], all[i + 1], all[i + 2]] as [Pt, Pt, Pt, Pt];
    const t1 = knot(p0, p1);
    const t2 = t1 + knot(p1, p2);
    const t3 = t2 + knot(p2, p3);
    const n = Math.max(2, Math.ceil(Math.hypot(p2[0] - p1[0], p2[1] - p1[1]) / pace));
    for (let k = 1; k <= n; k++) {
      const t = t1 + ((t2 - t1) * k) / n;
      const mix = (a: Pt, b: Pt, ta: number, tb: number): Pt => {
        const f = (t - ta) / (tb - ta);
        return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f];
      };
      const a1 = mix(p0, p1, 0, t1);
      const a2 = mix(p1, p2, t1, t2);
      const a3 = mix(p2, p3, t2, t3);
      out.push(mix(mix(a1, a2, 0, t2), mix(a2, a3, t1, t3), t1, t2));
    }
  }
  return out;
}

/** The pressure along a line on the page (y down): a width at every point. */
function press(points: readonly Pt[], nib: number, thrown: number): number[] {
  const n = points.length;
  const along: number[] = [0];
  for (let i = 1; i < n; i++) {
    const [a, b] = [points[i - 1] as Pt, points[i] as Pt];
    along.push((along[i - 1] ?? 0) + Math.hypot(b[0] - a[0], b[1] - a[1]));
  }
  const whole = along.at(-1) ?? 0;
  const raw = points.map((p, i) => {
    const a = points[Math.max(0, i - 2)] as Pt;
    const b = points[Math.min(n - 1, i + 2)] as Pt;
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    // Down is a pull and presses; up and to the right is a push and hardly touches.
    const down = (b[1] - a[1]) / len;
    const [ax, ay] = [p[0] - a[0], p[1] - a[1]];
    const [bx, by] = [b[0] - p[0], b[1] - p[1]];
    const turn = Math.abs(Math.atan2(ax * by - ay * bx, ax * bx + ay * by));
    return 0.86 + 0.44 * down + 0.2 * Math.min(1, turn);
  });
  // A hand cannot change its weight at once.
  const reach = nib * 1.3;
  return raw.map((_v, i) => {
    let sum = 0;
    let weight = 0;
    for (let j = i; j >= 0 && (along[i] ?? 0) - (along[j] ?? 0) < reach; j--) {
      sum += raw[j] ?? 0;
      weight++;
    }
    for (let j = i + 1; j < n && (along[j] ?? 0) - (along[i] ?? 0) < reach; j++) {
      sum += raw[j] ?? 0;
      weight++;
    }
    const s = along[i] ?? 0;
    const land = Math.min(1, 0.78 + (0.22 * s) / (nib * 1.5));
    const lift = Math.min(1, 0.42 + (0.58 * (whole - s)) / Math.max(nib * 2.4, whole * thrown));
    return Math.max(nib * 0.3, nib * (sum / weight) * land * (whole < nib * 3 ? 1 : lift));
  });
}

/** A line with its pressure, no more points kept than it needs. */
function stroke(line: readonly Pt[], nib: number, thrown: number): Stroke {
  const w = press(line, nib, thrown);
  const kept = thin(
    line.map(([x, y], i) => [x, y, w[i] ?? nib]),
    0.1,
  );
  return {
    points: kept.map(([x = 0, y = 0]): Pt => [x, y]),
    widths: kept.map(([, , width = nib]) => width),
  };
}

/**
 * The other ways the same hand makes a letter when it is quick. The next of a letter's ways is
 * taken each time it comes, so two that stand together are never one shape.
 */
const AGAIN: Record<string, readonly Letter[]> = {
  a: [
    {
      ways: [
        [
          [0.54, 0.78],
          [0.34, 0.93],
          [0.1, 0.74],
          [0.0, 0.36],
          [0.12, 0.02],
          [0.34, 0.1],
          [0.52, 0.5],
          [0.58, 0.84],
          _,
          [0.56, 0.36],
          [0.66, 0.02],
          [0.86, 0.16],
        ],
      ],
      step: 0.92,
      leave: true,
      bowl: true,
    },
  ],
  e: [
    {
      ways: [
        [
          [0.0, 0.3],
          [0.26, 0.5],
          [0.42, 0.8],
          [0.3, 0.97],
          [0.12, 0.72],
          [0.08, 0.3],
          [0.22, 0.01],
          [0.52, 0.17],
        ],
      ],
      step: 0.66,
      enter: true,
      leave: true,
    },
  ],
  i: [
    {
      ways: [
        [
          [0.02, 0.86],
          [0.0, 0.4],
          [0.05, 0.06],
          [0.17, 0.0],
          [0.32, 0.18],
        ],
        [
          [0.16, 1.44],
          [0.24, 1.36],
        ],
      ],
      step: 0.44,
      enter: true,
      leave: true,
    },
  ],
  l: [
    {
      ways: [
        [
          [0.04, 0.42],
          [0.24, 1.1],
          [0.32, 1.72],
          [0.2, 1.92],
          [0.08, 1.5],
          [0.02, 0.5],
          [0.1, 0.02],
          [0.3, 0.16],
        ],
      ],
      step: 0.46,
      enter: true,
      leave: true,
    },
  ],
  n: [
    {
      ways: [
        [
          [0, 0.88],
          [0.0, 0.4],
          [0.0, 0.06],
          _,
          [0.12, 0.6],
          [0.32, 0.88],
          [0.44, 0.66],
          [0.44, 0.22],
          [0.56, 0.0],
          [0.78, 0.18],
        ],
      ],
      step: 0.86,
      enter: true,
      leave: true,
    },
  ],
  o: [
    {
      ways: [
        [
          [0.34, 0.92],
          [0.1, 0.72],
          [0.04, 0.3],
          [0.22, 0.0],
          [0.46, 0.24],
          [0.48, 0.7],
          [0.3, 0.92],
          [0.36, 0.76],
          [0.62, 0.78],
          [0.8, 0.86],
        ],
      ],
      step: 0.8,
      leave: true,
      bowl: true,
    },
  ],
  r: [
    {
      ways: [[[0, 0.9], [0.0, 0.4], [-0.03, 0.0], _, [0.06, 0.52], [0.26, 0.86], [0.46, 0.94]]],
      step: 0.6,
      enter: true,
    },
  ],
  s: [
    {
      ways: [
        [
          [-0.02, 0.2],
          [0.16, 0.6],
          [0.3, 0.98],
          _,
          [0.36, 0.56],
          [0.34, 0.14],
          [0.14, -0.02],
          [-0.08, 0.1],
        ],
      ],
      step: 0.6,
      enter: true,
      within: true,
    },
  ],
  t: [
    {
      ways: [
        [
          [0.08, 1.4],
          [0.02, 0.7],
          [0.04, 0.14],
          [0.18, 0.0],
          [0.38, 0.2],
        ],
        [
          [-0.14, 0.88],
          [0.14, 0.97],
          [0.38, 1.0],
        ],
      ],
      step: 0.52,
      leave: true,
    },
  ],
};

export interface Hand {
  /** The x-height, pt. */
  readonly size: number;
  /** The pen, pt. */
  readonly nib: number;
  readonly seed: number;
  /** The line's slope, radians, rising to the right. */
  readonly rise?: number;
}

const SLANT = 0.24;

/** `text` written from `x`, `y` (the baseline, y down), and where the pen is at the end. */
export function write(
  text: string,
  x: number,
  y: number,
  h: Hand,
): { readonly strokes: Stroke[]; readonly end: number } {
  const next = chance(h.seed);
  const shake = (by: number) => (next() - 0.5) * 2 * by;
  const [c, s] = [Math.cos(h.rise ?? 0), Math.sin(h.rise ?? 0)];
  const lines: Pt[][][] = [];
  let at = 0;
  let open: Pt[][] | undefined;
  let lean = 0;
  let drift = 0;
  // A word begins large and is hurried to its end.
  let into = 0;
  const chars = Array.from(text);
  const made = new Map<string, number>();
  let line = 0;
  for (const [i, char] of chars.entries()) {
    if (char === ' ') {
      at += 0.8 + shake(0.08);
      open = undefined;
      drift = shake(0.07);
      into = 0;
      continue;
    }
    const last = !/\p{L}/u.test(chars[i + 1] ?? ' ');
    const forms = [LETTERS[char], ...(AGAIN[char] ?? [])].filter(
      (l) => l !== undefined && (!l.within || (open !== undefined && !last)),
    );
    const turn = made.get(char) ?? Math.floor(next() * forms.length);
    made.set(char, turn + 1);
    const letter = forms[turn % forms.length];
    if (!letter) throw new Error(`the hand has not learned ${char}`);
    // Each letter a little other: its width, its height, its lean, its place on the line.
    const hurry = Math.max(0.84, 1.07 - 0.035 * into++);
    const wide = (1 + shake(0.09)) * (last ? 1.06 : 1);
    const tall = (1 + shake(0.06)) * hurry;
    lean = lean * 0.5 + shake(0.045);
    // The line wanders as the arm moves along, and each letter a little about it.
    line = line * 0.86 + shake(0.05);
    drift = line + shake(0.045);
    const bend = shake(0.06);
    const place = ([px, py]: readonly [number, number]): Pt => {
      const ux = px * wide + bend * Math.sin(py * 2.2) + shake(0.028);
      const uy = py * tall + drift + shake(0.028);
      return [at + ux + uy * (SLANT + lean), uy];
    };
    const ways = letter.ways.map((way) => {
      const pieces: Pt[][] = [[]];
      for (const p of way) {
        if (p) pieces.at(-1)?.push(place(p));
        else pieces.push([pieces.at(-1)?.at(-1) as Pt]);
      }
      return pieces;
    });
    const thrown = last && !/[!?,]/.test(chars[i + 1] ?? ' ');
    if (thrown && letter.leave) {
      // The end of a word is thrown.
      const tail = ways[0]?.at(-1);
      const end = tail?.at(-1);
      if (tail && end) tail.push([end[0] + 0.2 + next() * 0.3, end[1] + 0.12 + next() * 0.2]);
    }
    if (char === 't' && thrown && ways[1]?.[0]) {
      const bar = ways[1][0];
      const end = bar.at(-1);
      if (end) bar.push([end[0] + 0.1 + next() * 0.45, end[1] + 0.02 + next() * 0.09]);
    }
    const [main, ...rest] = ways;
    if (main) {
      if (open && (letter.enter ? next() > 0.06 : letter.bowl && next() > 0.3)) {
        // Straight on from the letter before, and a turn at the top.
        const start = main[0]?.[0] as Pt;
        if (letter.bowl) open.at(-1)?.push(place([-0.03, 0.34]), place([0.16, 0.82]));
        open.at(-1)?.push(start);
        open.push(...main);
      } else {
        lines.push(main);
        open = main;
      }
      if (!letter.leave) open = undefined;
    }
    lines.push(...rest);
    at += letter.step * wide + 0.02;
  }
  const strokes = lines.map((pieces): Stroke => {
    const points = pieces.flatMap((piece, i) => {
      const line = through(piece, 0.09);
      return i === 0 ? line : line.slice(1);
    });
    const page = points.map(([px, py]): Pt => {
      const [u, v] = [px * h.size, py * h.size];
      return [x + u * c - v * s, y - u * s - v * c];
    });
    return stroke(page, h.nib, 0.12);
  });
  return { strokes, end: x + at * h.size * c };
}

/** A line, a ring or an arrow's shaft as the same hand draws it through `points` (y down). */
export const draw = (points: readonly Pt[], nib: number, thrown = 0.3): Stroke =>
  stroke(through(points, 1.1), nib, thrown);

/** The same line in dashes, `on` long and `off` apart: a thing that is not there yet. */
export function dashes(points: readonly Pt[], nib: number, on: number, off: number): Stroke[] {
  const line = through(points, 0.7);
  const out: Stroke[] = [];
  let run: Pt[] = [];
  let gone = 0;
  let part = 0;
  line.forEach((p, i) => {
    const before = line[i - 1] ?? p;
    gone += Math.hypot(p[0] - before[0], p[1] - before[1]);
    // No two dashes of a hand are one length.
    const long = on * (1 + 0.16 * Math.sin(part * 2.3));
    if (gone <= long) run.push(p);
    else if (run.length > 1) {
      out.push(stroke(run, nib, 0.25));
      run = [];
    }
    if (gone > long + off) {
      gone = 0;
      part++;
      run = [p];
    }
  });
  if (run.length > 3) out.push(stroke(run, nib, 0.25));
  return out;
}

/** An arrow's head at `tip`, pointing along `way` (radians, y down), in one stroke. */
export function head(tip: Pt, way: number, size: number, nib: number): Stroke {
  const barb = (a: number, long: number): Pt => [
    tip[0] - size * long * Math.cos(way + a),
    tip[1] - size * long * Math.sin(way + a),
  ];
  const [a, b] = [barb(0.62, 1), barb(-0.5, 1.16)];
  const half = (p: Pt): Pt => [(p[0] + tip[0]) / 2, (p[1] + tip[1]) / 2];
  return stroke(
    [...through([a, half(a), tip], 0.8), ...through([tip, half(b), b], 0.8).slice(1)],
    nib,
    0.2,
  );
}

/** Strokes turned half round about a point: written by one who had the leaf the other way up. */
export const turned = (strokes: readonly Stroke[], [cx, cy]: Pt): Stroke[] =>
  strokes.map((s) => ({
    points: s.points.map(([x, y]): Pt => [2 * cx - x, 2 * cy - y]),
    widths: s.widths,
  }));
