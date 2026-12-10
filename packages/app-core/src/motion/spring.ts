/**
 * The damped spring and its analytic solver (language.md §7.1; ADR-0026 §2 items 1–2; research
 * 18 §2, §3.1; 09-primitives §31): the maths `animate()` drives. Moved from the old app's
 * `motion/springs.ts` without its named tokens: the new design sets its own spring values and
 * hands them to the functions that move things.
 *
 * Mass is 1 unless a spring says otherwise (MOT-18). A spring is named by its perceptual duration
 * d and bounce b: stiffness k = (2π / d)², damping c = 2ζ√k with ζ = 1 − b (b ≥ 0) or
 * 1 / (1 + b) (b < 0), which for b ≥ 0 is §7.1's c = 4π(1 − b) / d.
 */

/**
 * A damped spring (language.md §7.1): m·x″ + c·x′ + k·x = 0. `mass` defaults to 1; only the
 * ratios k / m and c / m shape a move, so a heavier spring is the same curve with a slower,
 * larger-momentum response to the same push (MOT-18).
 */
export interface Spring {
  readonly stiffness: number;
  readonly damping: number;
  readonly mass?: number;
}

/** The spring of perceptual duration `duration` (seconds) and `bounce` (research 18 §2). */
export function spring(duration: number, bounce = 0): Spring {
  const w = (2 * Math.PI) / duration;
  return { stiffness: w * w, damping: 2 * w * (bounce < 0 ? 1 / (1 + bounce) : 1 - bounce) };
}

/** The spring per unit mass: what the solver integrates (k / m, c / m). */
const unit = (s: Spring): Spring => {
  const m = s.mass ?? 1;
  return m === 1 ? s : { stiffness: s.stiffness / m, damping: s.damping / m };
};

/**
 * The closed-form solution of x″ + c·x′ + k·x = 0: displacement from the target and velocity
 * at `t` seconds for a spring released at displacement `x0` with velocity `v0` (units per
 * second). Under-, critically and over-damped springs each have their own form; springs with
 * zero bounce are exactly critical (ζ = 1).
 */
export function solve(spec: Spring, x0: number, v0: number, t: number): [x: number, v: number] {
  const s = unit(spec);
  const k = s.stiffness;
  const w = Math.sqrt(k);
  const z = s.damping / (2 * w);
  if (Math.abs(z - 1) < 1e-6) {
    const b = v0 + w * x0;
    const e = Math.exp(-w * t);
    return [(x0 + b * t) * e, (v0 - w * b * t) * e];
  }
  if (z < 1) {
    const wd = w * Math.sqrt(1 - z * z);
    const e = Math.exp(-z * w * t);
    const cos = Math.cos(wd * t);
    const sin = Math.sin(wd * t);
    return [
      e * (x0 * cos + ((v0 + z * w * x0) / wd) * sin),
      e * (v0 * cos - ((k * x0 + z * w * v0) / wd) * sin),
    ];
  }
  const root = w * Math.sqrt(z * z - 1);
  const r1 = -z * w + root;
  const r2 = -z * w - root;
  const a = (v0 - r2 * x0) / (r1 - r2);
  const e1 = a * Math.exp(r1 * t);
  const e2 = (x0 - a) * Math.exp(r2 * t);
  return [e1 + e2, r1 * e1 + r2 * e2];
}

/**
 * The spring's energy over its stiffness, x² + v² / k. Damping only ever removes energy, so a
 * spring whose energy is inside a band can never leave it: the settle test of the module.
 */
export const energy = (s: Spring, x: number, v: number) =>
  x * x + (v * v * (s.mass ?? 1)) / s.stiffness;
