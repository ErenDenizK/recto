/**
 * The spring and its analytic solver (language.md §7.1; research 18 §2–§3): the solver's tests
 * of the old app's `motion/springs.test.ts`, with its tokens written out as `spring()` calls.
 */
import { describe, expect, it } from 'vitest';

import { type Spring, solve, spring } from './spring';

/** The old app's seven tokens (its `motion/springs.ts`, language.md §7.1). */
const TOKENS = {
  press: spring(0.2),
  quick: spring(0.28),
  smooth: spring(0.36),
  glide: spring(0.46),
  fling: spring(0.4, 0.15),
  pop: spring(0.32, 0.25),
  track: spring(0.1),
} as const;

const ratio = (s: Spring) => s.damping / (2 * Math.sqrt(s.stiffness));

/** A fourth-order Runge–Kutta integration of x″ = −k·x − c·x′, as an independent check. */
function integrate(s: Spring, x0: number, v0: number, t: number): [number, number] {
  const n = 20000;
  const h = t / n;
  let x = x0;
  let v = v0;
  const a = (px: number, pv: number) => -s.stiffness * px - s.damping * pv;
  for (let i = 0; i < n; i++) {
    const k1x = v;
    const k1v = a(x, v);
    const k2x = v + (h / 2) * k1v;
    const k2v = a(x + (h / 2) * k1x, v + (h / 2) * k1v);
    const k3x = v + (h / 2) * k2v;
    const k3v = a(x + (h / 2) * k2x, v + (h / 2) * k2v);
    const k4x = v + h * k3v;
    const k4v = a(x + h * k3x, v + h * k3v);
    x += (h / 6) * (k1x + 2 * k2x + 2 * k3x + k4x);
    v += (h / 6) * (k1v + 2 * k2v + 2 * k3v + k4v);
  }
  return [x, v];
}

describe('spring()', () => {
  it('a negative bounce gives an over-damped spring (research 18 §2: ζ = 1 / (1 + b))', () => {
    expect(ratio(spring(0.3, -0.2))).toBeCloseTo(1.25, 9);
  });
});

describe('solve: the analytic solution', () => {
  it('matches closed forms in all three damping regimes', () => {
    // Critically damped, ω = 1: x = (1 + t) e^−t, v = −t e^−t.
    const [xc, vc] = solve({ stiffness: 1, damping: 2 }, 1, 0, 1);
    expect(xc).toBeCloseTo(2 / Math.E, 12);
    expect(vc).toBeCloseTo(-1 / Math.E, 12);
    // Under-damped, ω = 2, ζ = 0.5, ωd = √3: x = e^−t (cos √3t + sin √3t / √3).
    const t = 0.7;
    const r3 = Math.sqrt(3);
    const [xu, vu] = solve({ stiffness: 4, damping: 2 }, 1, 0, t);
    expect(xu).toBeCloseTo(Math.exp(-t) * (Math.cos(r3 * t) + Math.sin(r3 * t) / r3), 12);
    expect(vu).toBeCloseTo(Math.exp(-t) * (-(4 / r3) * Math.sin(r3 * t)), 12);
    // Undamped: x = cos t, v = −sin t.
    const [xn, vn] = solve({ stiffness: 1, damping: 0 }, 1, 0, Math.PI / 2);
    expect(xn).toBeCloseTo(0, 12);
    expect(vn).toBeCloseTo(-1, 12);
    // Over-damped, ω = 1, ζ = 1.25: roots −0.5 and −2, x = 4/3 e^−t/2 − 1/3 e^−2t.
    const [xo, vo] = solve({ stiffness: 1, damping: 2.5 }, 1, 0, 1);
    expect(xo).toBeCloseTo((4 / 3) * Math.exp(-0.5) - (1 / 3) * Math.exp(-2), 12);
    expect(vo).toBeCloseTo((-2 / 3) * Math.exp(-0.5) + (2 / 3) * Math.exp(-2), 12);
  });

  it('agrees with a numerical integration, with an initial velocity, in each regime', () => {
    const cases: [Spring, number, number][] = [
      [TOKENS.quick, 120, -900],
      [TOKENS.fling, -40, 1500],
      [TOKENS.pop, 1, 0],
      [spring(0.3, -0.4), 60, 300],
    ];
    for (const [s, x0, v0] of cases) {
      for (const t of [0, 0.03, 0.12, 0.35]) {
        const [x, v] = solve(s, x0, v0, t);
        const [ix, iv] = integrate(s, x0, v0, t);
        expect(Math.abs(x - ix)).toBeLessThan(1e-6 * (Math.abs(x0) + Math.abs(v0)));
        expect(Math.abs(v - iv)).toBeLessThan(1e-5 * (Math.abs(x0) + Math.abs(v0)));
      }
    }
  });

  it('starts at the given displacement and velocity', () => {
    for (const s of Object.values(TOKENS)) {
      expect(solve(s, 42, -7, 0)).toEqual([42, -7]);
    }
  });
});

describe('mass (MOT-18)', () => {
  it('normalises mass: k, c and m move exactly as k / m and c / m', () => {
    const heavy: Spring = { stiffness: 2 * 305, damping: 2 * 34.9, mass: 2 };
    const unit: Spring = { stiffness: 305, damping: 34.9 };
    for (const t of [0.01, 0.1, 0.3]) {
      const [xh, vh] = solve(heavy, 1, -4, t);
      const [xu, vu] = solve(unit, 1, -4, t);
      expect(xh).toBeCloseTo(xu, 12);
      expect(vh).toBeCloseTo(vu, 12);
    }
  });
});
