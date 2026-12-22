/**
 * The cover's shell, a marbled cone (Conus marmoreus), grown as shells grow: one profile turned
 * about an axis and enlarged by the same factor at every turn. Seen from the top of its spire a
 * real one runs clockwise outwards; this one runs the other way, as Rembrandt's does in his
 * etching of 1650, because he drew what he saw and the press turned it round.
 */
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

/** How much larger each turn is than the one before. */
const GROWTH = 1.27;
const TURNS = 20;
const NODES = 13;
/** The profile of a turn, radius and height, from the seam over the shoulder to the tip. */
const SHOULDER = 0.2;
function profile(v: number): [number, number] {
  if (v < SHOULDER) {
    const t = v / SHOULDER;
    const r = mix(1 / GROWTH, 1, t);
    // The ramp of the spire, a little hollow.
    return [r, mix(-0.42 / GROWTH, -0.42, t) - 0.045 * Math.sin(Math.PI * t)];
  }
  const t = (v - SHOULDER) / (1 - SHOULDER);
  const round = Math.exp(-t * 26);
  const r = 0.085 + 0.955 * (1 - t) ** 0.94 + 0.07 * Math.sin(Math.PI * t) - 0.04 * round;
  return [r, -0.42 - 2.42 * t + 0.02 * (1 - round) * (1 - t)];
}

interface Spot {
  readonly u: number;
  readonly v: number;
  readonly size: number;
}
/** The white tents, scattered evenly over the body turn and the spire. */
const spots: Spot[] = (() => {
  const next = chance(1650);
  const list: Spot[] = [];
  // Rows along the profile; more to a turn where the shell is wide.
  for (let row = 0; row < 15; row++) {
    const v = 0.24 + row * 0.0505;
    const around = Math.max(5, Math.round(17 * (1.12 - 0.72 * ((v - 0.2) / 0.8))));
    for (let turn = -2; turn < 1; turn++)
      for (let i = 0; i < around; i++)
        list.push({
          u: ((i + (row % 2) * 0.5 + (next() - 0.5) * 0.55) / around + turn) * TAU,
          v: v + (next() - 0.5) * 0.026,
          size: 0.72 + next() * 0.62,
        });
  }
  return list;
})();

/** 1 on a white tent, 0 on the dark between them. */
function white(u: number, v: number): number {
  if (v < SHOULDER + 0.012) {
    // The spire: flames that swing with the ramp.
    const t = v / SHOULDER;
    const k = Math.sin(u * 9.3 + 1.3 * Math.sin(u * 2.7) + 1.9 * Math.sin(t * 2.6 + u * 0.8));
    return k + 0.5 * Math.sin(u * 4.1 + t * 3) > 0.02 ? 1 : 0;
  }
  const reach = mix(1, 0.5, (v - 0.2) / 0.8);
  let best = 9;
  let second = 9;
  for (const s of spots) {
    const dv = (v - s.v) / (0.031 * s.size);
    if (dv > 2.4 || dv < -2.4) continue;
    const du = ((u - s.u) * reach) / (0.158 * s.size);
    if (du > 2.4 || du < -2.4) continue;
    // Three sides of a tent, its point towards the growing edge.
    const d = Math.max(-du * 1.05, du * 0.62 + dv * 0.9, du * 0.62 - dv * 0.9);
    if (d < best) {
      second = best;
      best = d;
    } else if (d < second) second = d;
  }
  return best < 0.86 && second - best > 0.2 ? 1 : 0;
}

export interface ShellPlace {
  /** The middle of the shell on the page, and the widest turn's radius. */
  readonly x: number;
  readonly y: number;
  readonly r: number;
  /** Which way it winds: 1 as shells do, -1 as the press left it, light and all. */
  readonly hand: 1 | -1;
  /** Turned about the axis, tipped towards the eye, laid over on the page. */
  readonly spin: number;
  readonly tip: number;
  readonly lean: number;
  readonly lines: number;
}

export function shell(place: ShellPlace) {
  const { x, y, r, hand, spin, tip, lean } = place;
  const [ct, st, cl, sl] = [Math.cos(tip), Math.sin(tip), Math.cos(lean), Math.sin(lean)];
  const surface: Surface = (u, v) => {
    const [pr, ph] = profile(v);
    const s = GROWTH ** (u / TAU);
    const crown = Math.exp(-(((v - SHOULDER) / 0.035) ** 2));
    // The nodes on the shoulder, faint on the first turns.
    const node = crown * Math.cos(u * NODES) * smooth(-9 * TAU, -3 * TAU, u);
    const bump = 1 + 0.036 * node;
    const lift = 0.04 * node;
    // Seen from above the spire, this runs clockwise: as shells do.
    const a = u + spin;
    const X = s * pr * bump * Math.cos(a);
    const Z = s * pr * bump * Math.sin(a);
    const Y = s * (ph + lift) + 1.32;
    // Tipped so the spire is seen, then laid over on the page.
    const Y2 = Y * ct - Z * st;
    const Z2 = Y * st + Z * ct;
    return [x + hand * r * (X * cl - Y2 * sl), y - r * (X * sl + Y2 * cl), r * Z2];
  };
  const depth = new Depth(x - r * 2.4, y - r * 2.4, r * 4.8, r * 4.8, r > 100 ? 3 : 6);
  const from = -TURNS * TAU;
  solid(depth, surface, [from, 0, Math.round(TURNS * 150)], [0, 1, 180]);

  const light = unit([-hand * 0.62, -0.34, 0.74]);
  const half = unit([light[0], light[1], light[2] + 1]);
  const silhouette = depth.outline();

  /** How dark the form is, 0 to 1, before its markings. */
  const shade = (n: V3): number => {
    const lit = clamp(dot(n, light));
    const back = 0.16 * clamp(-dot(n, light) * 0.9 + 0.2) * (1 - n[2]);
    return clamp(0.97 - 0.98 * lit ** 0.85 - back);
  };
  const shine = (n: V3): number => clamp(dot(n, half)) ** 60;

  const draw = (plate: Plate): void => {
    const lines: number[][][] = [];
    // Around the shell, a line for every step down the profile, closer on the spire.
    const cutAt = (v: number, u0: number, u1: number, step: number, steps: number) => {
      lines.push(
        ...cut(
          depth,
          surface,
          (t) => [mix(u0, u1, t), v],
          steps,
          (n, u) => {
            const dark = shade(n);
            const w = white(u, v);
            const tone = w > 0.5 ? dark * dark * 0.62 : 0.8 + 0.2 * dark - 0.55 * shine(n);
            const taper = smooth(u1, u1 - 0.02, u) * 1;
            return spacing(surface, u, v, 0, step) * clamp(tone, 0, 0.94) * (taper || 1);
          },
          r * 0.02,
          0.07,
        ),
      );
    };
    const body = Math.round(place.lines * 0.92);
    for (let i = 0; i < body; i++) {
      const v = SHOULDER + 0.004 + ((1 - SHOULDER - 0.006) * i) / body;
      cutAt(v, -TAU * 1.7, 0, (1 - SHOULDER - 0.006) / body, 2600);
    }
    // The spire, its turns ever smaller: fewer lines the nearer the top.
    for (let turn = 0; turn < 17; turn++) {
      const size = GROWTH ** -turn;
      const count = Math.max(2, Math.round((place.lines * 0.088 * size) | 0));
      for (let i = 0; i < count; i++)
        cutAt(
          (SHOULDER * (i + 0.5)) / count,
          -TAU * (turn + 1),
          -TAU * turn,
          SHOULDER / count,
          900,
        );
    }
    plate.swell(lines);
    // The seams between turns, and the growing edge.
    const seams: number[][][] = [];
    seams.push(
      ...cut(
        depth,
        surface,
        (t) => [mix(-TAU * 14, 0, t), 0.004],
        9000,
        (_, u) => clamp((r / 170) * 1.15 * GROWTH ** (u / TAU), 0.2, 1.5),
        r * 0.03,
      ),
    );
    seams.push(
      ...cut(
        depth,
        surface,
        (t) => [0, t],
        400,
        () => r / 190,
        r * 0.03,
      ),
    );
    plate.swell(seams);
    for (const l of silhouette) plate.line(l, r / 210, true);
  };
  return { draw, silhouette, surface };
}

export type { Pt };
