/** Eggs for the leaf that strayed in from a cookery book: one whole, and four cut open. */
import { type Plate, type Pt, type V3, clamp, dot, mix, unit } from '../engrave.ts';
import { circle, globeCut } from './saturn.ts';

type Tone = readonly [number, number, number];

/** Half the egg's width at `v` (-1 the narrow end, 1 the broad one), its height taken as 2. */
const girth = (v: number): number => 0.76 * Math.sqrt(Math.max(0, 1 - v * v)) * (1 + 0.17 * v);

const shell = (x: number, y: number, r: number): Pt[] => {
  const side = (d: number) =>
    Array.from({ length: 90 }, (_, i): Pt => {
      const v = -Math.cos((Math.PI * i) / 89);
      return [x + d * r * girth(v), y + r * v];
    });
  return [...side(1), ...side(-1).reverse()];
};

export function wholeEgg(p: Plate, x: number, y: number, r: number, skin: Tone, line: Tone): void {
  const light = unit([-0.46, -0.6, 0.66]);
  // Its shadow, ruled on the table.
  const cast: number[][][] = [];
  for (let i = 0; i < 15; i++) {
    const v = i / 14;
    const yy = y + r * mix(0.8, 1.14, v);
    const half = r * 0.94 * Math.sqrt(clamp(1 - ((v - 0.5) / 0.5) ** 2));
    cast.push(
      Array.from({ length: 30 }, (_, k) => {
        const t = k / 29;
        return [x + r * 0.42 + half * mix(-1, 1, t), yy, 2.5 * Math.sin(Math.PI * t) ** 0.6];
      }),
    );
  }
  p.color(...line).swell(cast);
  const outline = shell(x, y, r);
  p.color(...skin).fill([outline]);
  const rows = Math.round(r * 0.42);
  const lines: number[][][] = [];
  for (let i = 0; i < rows; i++) {
    const v = mix(-1.12, 0.995, i / (rows - 1));
    const run: number[][] = [];
    for (let k = 0; k <= 90; k++) {
      const a = (k / 90) * Math.PI;
      const g = girth(clamp(v, -1, 1));
      const [px, pz] = [-g * Math.cos(a), g * Math.sin(a)];
      const slope = (girth(clamp(v + 0.01, -1, 1)) - girth(clamp(v - 0.01, -1, 1))) / 0.02;
      const n: V3 = unit([px / (g || 1), -slope, pz / (g || 1)]);
      const lit = dot(n, light);
      // Light thrown back up by the table.
      const back = 0.3 * clamp(n[1]) * clamp(n[0] + 0.5);
      const w = ((r * 2.1) / rows) * clamp(0.7 - 1.02 * clamp(lit) - back, 0, 0.8);
      run.push([x + r * px, y + r * (v + pz * 0.17), w < 0.12 ? 0 : w]);
    }
    const part: number[][] = [];
    for (const q of run) {
      if ((q[2] ?? 0) > 0) part.push(q);
      else if (part.length > 1) lines.push(part.splice(0));
      else part.length = 0;
    }
    if (part.length > 1) lines.push(part);
  }
  p.clip([outline], () => p.color(...line).swell(lines));
  p.color(...line).line(outline, 0.9, true);
}

export interface Yolk {
  /** The set rim's colour and the middle's; how much of the middle is still loose. */
  readonly rim: Tone;
  readonly middle: Tone;
  readonly loose: number;
}

export function halfEgg(p: Plate, x: number, y: number, r: number, yolk: Yolk, line: Tone): void {
  const outline = shell(x, y, r);
  const [cx, cy, k] = [x, y + r * 0.2, r * 0.44];
  p.color(1, 0.985, 0.95).fill([outline]);
  // The white, shaded where it falls away from the light.
  p.color(...line);
  p.clip([outline], () =>
    p.swell(
      Array.from({ length: 6 }, (_, i) =>
        Array.from({ length: 40 }, (_, j) => {
          const a = mix(-0.35, 1.9, j / 39);
          const d = 0.965 - i * 0.035;
          const v = Math.sin(a);
          return [
            x + r * d * girth(v) * Math.sign(Math.cos(a) || 1),
            y + r * d * v,
            (1.1 - i * 0.16) * Math.sin((Math.PI * (j + 1)) / 41),
          ];
        }),
      ),
    ),
  );
  p.line(outline, 0.9, true);
  p.color(...yolk.rim).fill([circle(cx, cy, k)]);
  if (yolk.loose > 0) {
    const q = k * yolk.loose;
    p.color(...yolk.middle).fill([circle(cx, cy, q)]);
    p.color(1, 0.97, 0.86).swell([
      Array.from({ length: 16 }, (_, i) => {
        const a = mix(3.5, 4.5, i / 15);
        return [
          cx + q * 0.68 * Math.cos(a),
          cy + q * 0.68 * Math.sin(a),
          k * 0.13 * Math.sin((Math.PI * (i + 0.5)) / 16),
        ];
      }),
    ]);
  }
  // Set right through, it takes the light as a ball does.
  if (yolk.loose === 0) globeCut(p.color(0.72, 0.45, 0.12), cx, cy, k, 15);
  p.color(...line).line(circle(cx, cy, k), 0.6, true);
}
