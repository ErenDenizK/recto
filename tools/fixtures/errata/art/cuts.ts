/** The small cuts of the dictionary page, in the hand of an old dictionary's engraver. */
import {
  Depth,
  type Plate,
  type Pt,
  type Surface,
  TAU,
  type V3,
  chance,
  clamp,
  cut,
  dot,
  mix,
  smooth,
  solid,
  spacing,
  unit,
} from '../engrave.ts';
import { circle } from './saturn.ts';

const INK: V3 = [0.075, 0.085, 0.11];

/** A Doric column: twenty flutes, the swelling of its shaft, cushion and slab above. */
export function doric(plate: Plate, x: number, y: number, h: number): void {
  const r0 = h * 0.135;
  const light = unit([-0.62, 0, 0.66]);
  const shaftTop = y + h * 0.2;
  const shaftLow = y + h * 0.9;
  const half = (t: number) => r0 * (0.77 + 0.23 * t + 0.035 * Math.sin(Math.PI * t));
  const lines: number[][][] = [];
  const edges: Pt[][] = [];
  const FLUTES = 20;
  for (let f = 0; f < FLUTES / 2; f++)
    for (let k = 0; k < 6; k++) {
      const a = Math.PI * ((f + (k + 0.5) / 6) / (FLUTES / 2));
      // The hollow of a flute turns its face as it is crossed.
      const inner = ((k + 0.5) / 6 - 0.5) * 1.5;
      const nx = -Math.cos(a - 0) * Math.cos(inner) + Math.sin(a) * Math.sin(inner);
      const nz = Math.sin(a) * Math.cos(inner) + Math.cos(a) * Math.sin(inner);
      const lit = clamp(nx * light[0] + nz * light[2]);
      const gap = (Math.abs(Math.sin(a)) * Math.PI) / (FLUTES / 2) / 6;
      const run: number[][] = [];
      for (let i = 0; i <= 24; i++) {
        const t = i / 24;
        const w = half(t);
        const shade = clamp(1.02 - 1.12 * lit + 0.35 * smooth(0.09, 0, t));
        run.push([
          x - w * Math.cos(a),
          mix(shaftTop, shaftLow, t),
          Math.max(0.03, w * gap * shade),
        ]);
      }
      lines.push(run);
    }
  for (let f = 0; f <= FLUTES / 2; f++) {
    const a = (Math.PI * f) / (FLUTES / 2);
    edges.push(
      Array.from({ length: 13 }, (_, i): Pt => {
        const t = i / 12;
        return [x - half(t) * Math.cos(a), mix(shaftTop, shaftLow, t)];
      }),
    );
  }
  plate
    .color(...INK)
    .swell(lines)
    .lines(edges, 0.28);
  // The cushion and its rings, then the slab.
  const cushion: number[][][] = [];
  const top = y + h * 0.125;
  for (let i = 0; i < 11; i++) {
    const t = i / 10;
    const w = mix(r0 * 1.32, half(0) * 1.01, t ** 1.7);
    const yy = mix(top, shaftTop, t);
    const run: number[][] = [];
    for (let k = 0; k <= 30; k++) {
      const s = mix(-1, 1, k / 30);
      const n = unit([s, 0.55 * (1 - t), Math.sqrt(1 - s * s * 0.98)]);
      const lit = clamp(n[0] * light[0] + n[2] * light[2] - 0.35 * t);
      run.push([
        x + s * w,
        yy + 0.9 * Math.sqrt(1 - s * s),
        ((h * 0.075) / 10) * clamp(1 - 1.15 * lit, 0.08, 0.9),
      ]);
    }
    cushion.push(run);
  }
  plate.swell(cushion);
  const box = (cx: number, y0: number, w: number, hh: number, rows: number) => {
    const ruled: number[][][] = [];
    for (let i = 0; i < rows; i++) {
      const yy = y0 + ((i + 0.5) * hh) / rows;
      ruled.push([
        [cx - w + 1, yy, 0.05],
        [cx - w * 0.2, yy, 0.12],
        [cx + w, yy, (hh / rows) * 0.55],
      ]);
    }
    plate.swell(ruled).line(
      [
        [cx - w, y0],
        [cx + w, y0],
        [cx + w, y0 + hh],
        [cx - w, y0 + hh],
      ],
      0.45,
      true,
    );
  };
  box(x, y + h * 0.055, r0 * 1.42, h * 0.07, 6);
  box(x, y, r0 * 1.9, h * 0.055, 4);
  box(x, shaftLow, r0 * 1.36, h * 0.035, 3);
  box(x, shaftLow + h * 0.035, r0 * 1.66, h * 0.035, 3);
  box(x, shaftLow + h * 0.07, r0 * 1.98, h * 0.03, 3);
}

/** A dory: flat bottom, flaring sides, a high stem and a narrow stern, seen from off the bow. */
export function dory(plate: Plate, x: number, y: number, w: number): void {
  const half = w * 0.52;
  const [yaw, pitch] = [0.34, 0.4];
  const [cy, sy, cp, sp] = [Math.cos(yaw), Math.sin(yaw), Math.cos(pitch), Math.sin(pitch)];
  const see = (px: number, py: number, pz: number): V3 => {
    const X = px * cy - pz * sy;
    const Z = px * sy + pz * cy;
    return [x + half * X, y - half * (py * cp - Z * sp), half * (Z * cp + py * sp)];
  };
  const beam = (t: number) => 0.29 * (1 - Math.abs(t) ** 2.3) + 0.012;
  const floor = (t: number) => 0.15 * (1 - Math.abs(t) ** 2) + 0.006;
  const sheer = (t: number) => 0.25 + 0.15 * t * t + 0.03 * t;
  const keel = (t: number) => 0.045 * t * t;
  const long = (t: number, v: number) => t * mix(0.86, 1.02, v);
  const wall =
    (side: number): Surface =>
    (t, v) =>
      see(long(t, v), mix(keel(t), sheer(t), v), side * mix(floor(t), beam(t), v ** 0.9));
  const bottom: Surface = (t, v) => see(long(t, 0), keel(t), mix(-1, 1, v) * floor(t));
  const depth = new Depth(x - w, y - w, w * 2, w * 2, 6);
  for (const s of [wall(1), wall(-1), bottom]) solid(depth, s, [-1, 1, 120], [0, 1, 24]);
  const light = unit([-0.5, -0.7, 0.5]);
  const paper = depth.outline();
  plate
    .color(1, 1, 1)
    .fill(paper)
    .color(...INK);
  const lines: number[][][] = [];
  const near = wall(1);
  for (const [s, rows, base] of [
    [near, 30, 0.12],
    [wall(-1), 26, 0.34],
    [bottom, 12, 0.5],
  ] as const)
    for (let i = 0; i < rows; i++) {
      const v = (i + 0.5) / rows;
      lines.push(
        ...cut(
          depth,
          s,
          (t) => [mix(-1, 1, t), v],
          90,
          (n, u) => {
            const plank = s === near && i % 7 === 6 ? 0.42 : 0;
            const shade = base + plank + 0.75 * (1 - clamp(dot(n, light)));
            return spacing(s, u, v, 0, 1 / rows) * clamp(shade - 0.28 * (1 - v), 0.05, 0.86);
          },
          w * 0.012,
          0.04,
        ),
      );
    }
  plate.swell(lines);
  // The three seats, the rails, stem and stern.
  for (const t of [-0.46, 0.02, 0.5]) {
    const [a, b] = [t - 0.045, t + 0.045];
    const h = (k: number) => sheer(k) * 0.74;
    const wide = (k: number) => beam(k) * 0.86;
    const seat = [
      see(a, h(a), wide(a)),
      see(b, h(b), wide(b)),
      see(b, h(b), -wide(b)),
      see(a, h(a), -wide(a)),
    ].map((p): Pt => [p[0], p[1]]);
    const shown = seat;
    plate
      .color(1, 1, 1)
      .fill([shown])
      .color(...INK)
      .line(shown, 0.4, true);
  }
  for (const s of [wall(-1), near]) {
    const rail = Array.from({ length: 80 }, (_, i): Pt => {
      const p = s(mix(-1, 1, i / 79), 1);
      return [p[0], p[1]];
    });
    plate
      .color(1, 1, 1)
      .line(rail, 1.7)
      .color(...INK);
    const under = Array.from({ length: 80 }, (_, i): Pt => {
      const p = s(mix(-1, 1, i / 79), 0.95);
      return [p[0], p[1] + 0.2];
    });
    plate.line(rail, 0.55).line(under, 0.4);
  }
  for (const l of paper) plate.line(l, 0.5, true);
  // The water it stands on.
  const ripples: number[][][] = [];
  for (let i = 0; i < 9; i++) {
    const yy = y + half * (0.02 + i * 0.045) + 2;
    const run: number[][] = [];
    for (let k = 0; k <= 60; k++) {
      const s = k / 60;
      const xx = x + mix(-1.15, 1.15, s) * half * (1 - i * 0.05);
      const under = depth.covered(xx, yy);
      const wave = Math.sin(s * 40 + i * 2.2);
      const d = under ? 0 : clamp(0.5 + 0.7 * wave) * Math.sin(Math.PI * s) * 0.75;
      if (d > 0.08) run.push([xx, yy + 0.7 * Math.sin(s * 40 + i * 2.2 + 1), d]);
      else {
        if (run.length > 1) ripples.push([...run]);
        run.length = 0;
      }
    }
    if (run.length > 1) ripples.push(run);
  }
  plate.swell(ripples);
}

/** A dormer in a slate roof. */
export function dormer(plate: Plate, x: number, y: number, w: number): void {
  const h = w * 0.86;
  plate.color(...INK);
  const slates: Pt[][] = [];
  const shades: number[][][] = [];
  const rows = 15;
  for (let r = 0; r < rows; r++) {
    const y0 = y + (h * r) / rows;
    const tall = h / rows;
    const inset = (1 - r / rows) * w * 0.09;
    slates.push([
      [x + inset, y0 + tall],
      [x + w - inset, y0 + tall],
    ]);
    const n = 17;
    for (let i = 0; i <= n; i++) {
      const xx = x + inset + ((w - 2 * inset) * (i + (r % 2) * 0.5)) / n;
      if (xx < x + w - inset - 0.5)
        slates.push([
          [xx, y0],
          [xx, y0 + tall],
        ]);
      if ((i * 7 + r * 5) % 4 === 0 && xx < x + w - inset - 5)
        for (let k = 1; k < 5; k++)
          shades.push([
            [xx + k, y0 + 0.4, 0.34],
            [xx + k, y0 + tall * 0.85, 0.12],
          ]);
    }
  }
  plate.lines(slates, 0.26).swell(shades);
  // The window: its roof, its cheek in shade, the sash and the dark behind it.
  const [cx, top] = [x + w * 0.47, y + h * 0.17];
  const [bw, bh] = [w * 0.17, h * 0.46];
  const body: Pt[] = [
    [cx - bw, top + h * 0.2],
    [cx + bw, top + h * 0.2],
    [cx + bw, top + h * 0.2 + bh],
    [cx - bw, top + h * 0.2 + bh],
  ];
  const cheek: Pt[] = [
    [cx + bw, top + h * 0.2],
    [cx + bw * 2.05, top + h * 0.06],
    [cx + bw, top + h * 0.2 + bh],
  ];
  const gable: Pt[] = [
    [cx - bw * 1.3, top + h * 0.215],
    [cx, top],
    [cx + bw * 1.3, top + h * 0.215],
  ];
  const roof: Pt[] = [
    [cx, top],
    [cx + bw * 1.15, top - h * 0.1],
    [cx + bw * 2.35, top + h * 0.05],
    [cx + bw * 1.3, top + h * 0.215],
  ];
  plate
    .color(1, 1, 1)
    .fill([body])
    .fill([cheek])
    .fill([gable])
    .fill([roof])
    .color(...INK);
  const hatch = (shape: readonly Pt[], dx: number, dy: number, gap: number, wide: number) =>
    plate.clip([shape], () => {
      const l: Pt[][] = [];
      for (let k = -80; k < 80; k++) {
        const o = k * gap;
        l.push(
          Math.abs(dx) > Math.abs(dy)
            ? [
                [cx - 90, top + 40 + o - (90 * dy) / dx],
                [cx + 90, top + 40 + o + (90 * dy) / dx],
              ]
            : [
                [cx + o - (90 * dx) / dy, top - 60],
                [cx + o + (90 * dx) / dy, top + 120],
              ],
        );
      }
      plate.lines(l, wide);
    });
  hatch(cheek, 0.6, 1, 1.05, 0.55);
  hatch(roof, 1.3, -1, 1.7, 0.3);
  hatch(gable, 1, 0, 1.5, 0.22);
  const pane = (a: number, b: number, c: number, d: number): Pt[] => [
    [cx + bw * a, top + h * 0.2 + bh * b],
    [cx + bw * c, top + h * 0.2 + bh * b],
    [cx + bw * c, top + h * 0.2 + bh * d],
    [cx + bw * a, top + h * 0.2 + bh * d],
  ];
  for (const col of [
    [-0.74, -0.06],
    [0.06, 0.74],
  ] as const)
    for (let r = 0; r < 3; r++) {
      const p = pane(col[0], 0.09 + r * 0.29, col[1], 0.34 + r * 0.29);
      hatch(p, 0.35, 1, 0.82, 0.5);
      plate.line(p, 0.35, true);
    }
  for (const s of [body, cheek, gable, roof]) plate.line(s, 0.55, true);
  plate.line(
    [
      [cx - bw * 1.15, top + h * 0.2 + bh],
      [cx + bw * 1.15, top + h * 0.2 + bh],
    ],
    1.3,
  );
}

/**
 * Dorado, the goldfish of the southern sky, from its stars' places (J2000; Hipparcos), on the
 * lines of the sky; the Large Magellanic Cloud as a stipple.
 */
export function dorado(plate: Plate, x: number, y: number, w: number): void {
  const stars = [
    [4.267, -51.487, 4.25],
    [4.567, -55.045, 3.27],
    [5.0915, -57.473, 4.72],
    [5.5604, -62.49, 3.76],
    [5.7462, -65.7355, 4.35],
  ] as const;
  const R = w * 0.5;
  const middle: Pt = [x + w / 2, y + R];
  const deg = R / 13.2;
  /** Seen from inside the sphere: hours run to the left. */
  const at = (ra: number, dec: number): Pt => {
    const [a, d, d0] = [
      ((ra - 5.05) * Math.PI) / 12,
      (dec * Math.PI) / 180,
      (-60.8 * Math.PI) / 180,
    ];
    const k = (deg * 180) / Math.PI;
    const px = Math.cos(d) * Math.sin(a);
    const py = Math.cos(d0) * Math.sin(d) - Math.sin(d0) * Math.cos(d) * Math.cos(a);
    return [middle[0] - px * k, middle[1] - py * k];
  };
  const edge = circle(middle[0], middle[1], R);
  plate.color(...INK);
  plate.clip([edge], () => {
    const net: Pt[][] = [];
    for (let d = -80; d <= -45; d += 5)
      net.push(Array.from({ length: 60 }, (_, i) => at(1.5 + i * 0.12, d)));
    for (let h = 2; h <= 8; h += 1)
      net.push(Array.from({ length: 30 }, (_, i) => at(h, -80 + i * 1.3)));
    plate.lines(net, 0.2);
    // The cloud: thicker along its bar.
    const next = chance(1603);
    const dots: Pt[][] = [];
    for (let i = 0; i < 420; i++) {
      const a = next() * TAU;
      const r = next() ** 0.8;
      const [cx, cy] = at(5.39, -69.75);
      const [u, v] = [r * Math.cos(a) * 4.3 * deg, r * Math.sin(a) * 2.7 * deg];
      const size = 0.2 + 0.34 * (1 - r) * next();
      dots.push(
        circle(cx + u * 0.94 + v * 0.34, cy - u * 0.34 + v * 0.94, size).filter(
          (_, k) => k % 12 === 0,
        ),
      );
    }
    plate.fill(dots);
    plate.line(
      stars.map(([a, d]) => at(a, d)),
      0.6,
    );
  });
  plate.line(edge, 0.9, true).line(circle(middle[0], middle[1], R + 1.9), 0.3, true);
  for (const [ra, dec, m] of stars) {
    const [px, py] = at(ra, dec);
    const r = 1.1 + (5.4 - m) * 1.15;
    plate.color(1, 1, 1).fill([circle(px, py, r + 0.7)]);
    const points: Pt[] = Array.from({ length: 12 }, (_, i): Pt => {
      const a = (i / 12) * TAU - Math.PI / 2;
      const q = i % 2 ? r * 0.45 : r;
      return [px + q * Math.cos(a), py + q * Math.sin(a)];
    });
    plate.color(...INK).fill([points]);
  }
}
