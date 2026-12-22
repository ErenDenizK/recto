/**
 * Saturn as it is, and as it was drawn. The planet is worked out, not painted: a flattened globe
 * and a flat ring of real widths (km from the centre), lit by a sun a little to one side, each
 * one's shadow cast on the other. Light lines on a dark plate, as thick as the thing is bright.
 */
import {
  type Plate,
  type Pt,
  TAU,
  type V3,
  chance,
  clamp,
  dot,
  mix,
  smooth,
  unit,
} from '../engrave.ts';

/** Kilometres: the planet's equator, and the edges of the ring's parts. */
export const RADIUS = 60268;
const POLAR = 54364 / RADIUS;
export const RING = {
  c: [74658, 92000],
  b: [92000, 117580],
  cassini: [117580, 122170],
  a: [122170, 136775],
  encke: [133423, 133745],
} as const;

/** How bright the ring is at a distance from the centre: its parts, and their finer grooves. */
function ringLight(km: number): number {
  const [c, b, gap, a, encke] = [RING.c, RING.b, RING.cassini, RING.a, RING.encke];
  const groove = (f: number, p: number) => 0.5 + 0.5 * Math.sin(km * f + p);
  if (km < c[0] || km > a[1]) return 0;
  if (km < c[1]) {
    const t = (km - c[0]) / (c[1] - c[0]);
    return mix(0.07, 0.3, t * t) * (0.75 + 0.4 * groove(0.0042, 1));
  }
  if (km < b[1]) {
    const t = (km - b[0]) / (b[1] - b[0]);
    return clamp(
      mix(0.55, 0.9, smooth(0.12, 0.45, t)) *
        (0.8 + 0.13 * groove(0.0011, 2) + 0.13 * groove(0.0043, 0.4)),
    );
  }
  if (km < gap[1]) return 0.05;
  if (km > encke[0] && km < encke[1]) return 0.04;
  const t = (km - a[0]) / (a[1] - a[0]);
  return mix(0.72, 0.55, t) * (0.9 + 0.14 * groove(0.0047, 0));
}

export interface SaturnPlace {
  readonly x: number;
  readonly y: number;
  readonly r: number;
  /** How far the ring opens towards the eye, and how far the whole leans on the page. */
  readonly open: number;
  readonly lean: number;
  /** The gap between two lines of the ring, pt. */
  readonly pitch: number;
}

export function saturn(plate: Plate, s: SaturnPlace, ink: V3): void {
  const [so, co, sl, cl] = [Math.sin(s.open), Math.cos(s.open), Math.sin(s.lean), Math.cos(s.lean)];
  /** Planet's frame (z its pole, y towards the eye before tipping) to the page; depth third. */
  const see = ([x, y, z]: V3): V3 => {
    const up = z * co - y * so;
    const near = z * so + y * co;
    return [s.x + s.r * (x * cl - up * sl), s.y - s.r * (x * sl + up * cl), near];
  };
  const sun = unit([-0.62, 0.9, 0.34]);
  const flat: V3 = [1, 1, 1 / POLAR];
  /** Whether the way from `p` to the sun meets the globe. */
  const behind = (p: V3): number => {
    const a = p.map((v, i) => v * (flat[i] ?? 1)) as unknown as V3;
    const d = sun.map((v, i) => v * (flat[i] ?? 1)) as unknown as V3;
    const b = dot(a, d) / dot(d, d);
    if (b > 0) return 0;
    const near = Math.sqrt(Math.max(0, dot(a, a) - b * b * dot(d, d)));
    return smooth(1.004, 0.985, near);
  };
  /** The light the ring takes from a spot on the globe. */
  const veil = (p: V3): number => {
    const t = -p[2] / sun[2];
    if (t <= 0) return 0;
    const km = Math.hypot(p[0] + t * sun[0], p[1] + t * sun[1]) * RADIUS;
    if (km < RING.c[0] || km > RING.a[1]) return 0;
    return km < RING.c[1] ? 0.3 : clamp(ringLight(km) * 1.3);
  };

  // The globe: lines of latitude, bands as the planet has them.
  const globe: number[][][] = [];
  const band = (lat: number) =>
    0.8 +
    0.12 * Math.cos(lat * 9.5) +
    0.09 * Math.cos(lat * 23 + 1) +
    0.05 * Math.cos(lat * 47 + 2) -
    0.24 * smooth(1.05, 1.45, Math.abs(lat));
  const rows = Math.round((s.r * 2) / s.pitch);
  for (let i = 0; i < rows; i++) {
    const lat = Math.asin(mix(-0.999, 0.999, (i + 0.5) / rows));
    let run: number[][] = [];
    const steps = 420;
    for (let k = 0; k <= steps; k++) {
      const lon = (k / steps) * TAU;
      const p: V3 = [
        Math.cos(lat) * Math.cos(lon),
        Math.cos(lat) * Math.sin(lon),
        POLAR * Math.sin(lat),
      ];
      const n = unit([p[0], p[1], p[2] / POLAR ** 2]);
      const q = see(p);
      const facing = see(n)[2];
      // The ring's near half hides what it covers; the crêpe ring only dims it.
      let hidden = 0;
      if (facing > 0) {
        // Along the eye's line to the ring's plane.
        const eye: V3 = [0, co, so];
        const at = -p[2] / eye[2];
        if (at > 0) {
          const km = Math.hypot(p[0] + at * eye[0], p[1] + at * eye[1]) * RADIUS;
          if (km > RING.c[0] && km < RING.a[1])
            hidden = km < RING.c[1] ? 0.35 : km > RING.cassini[0] && km < RING.cassini[1] ? 0.2 : 1;
        }
      }
      const lit = clamp(dot(n, sun));
      const light =
        lit ** 0.72 *
        band(lat) *
        (1 - 0.86 * veil(p)) *
        (1 - hidden) *
        smooth(0, 0.16, facing + 0.05);
      const w = facing > 0.005 ? s.pitch * 0.9 * clamp(light, 0, 0.98) : 0;
      if (w > 0.05) run.push([q[0], q[1], w]);
      else {
        if (run.length > 1) globe.push(run);
        run = [];
      }
    }
    if (run.length > 1) globe.push(run);
  }

  // The ring: circles about the planet, one line each.
  const ring: number[][][] = [];
  const count = Math.round(((RING.a[1] - RING.c[0]) / RADIUS) * (s.r / s.pitch));
  for (let i = 0; i <= count; i++) {
    const km = mix(RING.c[0], RING.a[1], i / count);
    const bright = ringLight(km);
    const rr = km / RADIUS;
    let run: number[][] = [];
    const steps = 900;
    for (let k = 0; k <= steps; k++) {
      const a = (k / steps) * TAU + Math.PI / 2;
      const p: V3 = [rr * Math.cos(a), rr * Math.sin(a), 0];
      const q = see(p);
      // The globe's shadow leaves the ring a trace, so it reads as one ring and not a broken one.
      let light = bright * (1 - 0.82 * behind(p));
      if (p[1] < 0) {
        // The far half goes behind the globe.
        const [ex, up] = [p[0], -p[1] * so];
        const tall = Math.hypot(POLAR * co, so);
        if (Math.hypot(ex, up / tall) < 1.004) light = 0;
      }
      // Lines crowd where the ring turns edge-on, so they thin there.
      const crowd = Math.hypot(Math.cos(a), Math.sin(a) * so);
      const w = s.pitch * 0.94 * light * mix(1, crowd, 0.96);
      if (w > 0.035) run.push([q[0], q[1], w]);
      else {
        if (run.length > 1) ring.push(run);
        run = [];
      }
    }
    if (run.length > 1) ring.push(run);
  }
  plate
    .color(...ink)
    .swell(globe)
    .swell(ring);
}

/** The stars about the plate: small and few, of a natural spread. */
export function field(plate: Plate, w: number, h: number, count: number, ink: V3): void {
  const next = chance(1610);
  plate.color(...ink);
  const all: Pt[][] = [];
  for (let i = 0; i < count; i++) {
    const [x, y] = [next() * w, next() * h];
    // None among the words.
    if (x < 330 && y < 180) continue;
    const r = 0.16 + 0.5 * next() ** 7;
    all.push(
      Array.from(
        { length: 10 },
        (_, k): Pt => [x + r * Math.cos((k / 10) * TAU), y + r * Math.sin((k / 10) * TAU)],
      ),
    );
  }
  plate.fill(all);
}

/** A globe in the hand of an old book plate, `y` its middle: ruled lines that swell in shade. */
export function globeCut(plate: Plate, x: number, y: number, r: number, rows = 26): void {
  const light = unit([-0.5, -0.6, 0.62]);
  const lines: number[][][] = [];
  for (let i = 0; i < rows; i++) {
    const v = mix(-0.97, 0.97, i / (rows - 1));
    const half = Math.sqrt(1 - v * v);
    const run: number[][] = [];
    for (let k = 0; k <= 60; k++) {
      const a = (k / 60) * Math.PI;
      const px = -half * Math.cos(a);
      const pz = half * Math.sin(a);
      // Seen a little from above, so the lines bow.
      const py = v * 0.97 + pz * 0.2;
      const n: V3 = [px, v, pz];
      const w = ((r * 2) / rows) * clamp(0.92 - 1.02 * clamp(dot(n, light)), 0, 0.85);
      if (Math.hypot(px, py) < 1.0) run.push([x + r * px, y + r * py, Math.max(w, 0.05)]);
    }
    lines.push(run);
  }
  plate.clip([circle(x, y, r)], () => plate.swell(lines));
  plate.line(circle(x, y, r), 0.6, true);
}

export const circle = (x: number, y: number, r: number, ry = r, lean = 0): Pt[] =>
  Array.from({ length: 96 }, (_, i): Pt => {
    const [a, b] = [r * Math.cos((i / 96) * TAU), ry * Math.sin((i / 96) * TAU)];
    return [
      x + a * Math.cos(lean) - b * Math.sin(lean),
      y + a * Math.sin(lean) + b * Math.cos(lean),
    ];
  });
