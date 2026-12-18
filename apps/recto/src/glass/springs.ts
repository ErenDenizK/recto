/**
 * Stepped springs for the glass's frame loop: one animated number each, stepped by the frame's
 * time with app-core's closed-form solver, so a spring retargeted mid-flight keeps its velocity.
 */
import { reducedMotion, solve, type Spring as SpringSpec } from '@pdf-editor/app-core/motion';

import { type OmegaZeta, POP } from './look';

export type { SpringSpec };

/** The reference's form, speed ω (rad/s) and damping ratio ζ, as stiffness and damping. */
export function fromOmega({ omega, zeta }: OmegaZeta): SpringSpec {
  return { stiffness: omega * omega, damping: 2 * zeta * omega };
}

/** One animated number. `eps` is the rest tolerance in its own units. */
export class Spring {
  x: number;
  v = 0;
  target: number;
  private spec: SpringSpec;
  private readonly eps: number;

  constructor(x: number, spec: SpringSpec, eps = 0.001) {
    this.x = x;
    this.target = x;
    this.spec = spec;
    this.eps = eps;
  }

  /** Aims at `target` (with `spec` if given); under reduced motion it is there at once. */
  to(target: number, spec?: SpringSpec): void {
    this.target = target;
    if (spec) this.spec = spec;
    if (reducedMotion()) this.jump(target);
  }

  jump(x: number): void {
    this.x = x;
    this.target = x;
    this.v = 0;
  }

  get moving(): boolean {
    return this.x !== this.target || this.v !== 0;
  }

  /** Advances `dt` seconds; returns whether it still moves. */
  step(dt: number): boolean {
    if (!this.moving) return false;
    const [d, v] = solve(this.spec, this.x - this.target, this.v, dt);
    this.x = this.target + d;
    this.v = v;
    if (Math.abs(d) < this.eps && Math.abs(v) < this.eps * 8) {
      this.x = this.target;
      this.v = 0;
      return false;
    }
    return true;
  }
}

/** A linear fade over `seconds`, for reduced motion (a fade is kept where a spring would move). */
export class Fade {
  x = 0;
  target = 0;
  constructor(private readonly seconds = 0.16) {}
  step(dt: number): boolean {
    if (this.x === this.target) return false;
    const d = dt / this.seconds;
    this.x =
      this.target > this.x ? Math.min(this.target, this.x + d) : Math.max(this.target, this.x - d);
    return true;
  }
}

/** The `--ease` curve (tokens.css) at time `t` in 0–1: its cubic Bézier, solved for x by halves. */
export function ease(t: number): number {
  const [x1, y1, x2, y2] = POP.ease;
  const at = (a: number, b: number, u: number) =>
    3 * (1 - u) * (1 - u) * u * a + 3 * (1 - u) * u * u * b + u * u * u;
  let lo = 0;
  let hi = 1;
  for (let i = 0; i < 24; i++) {
    const mid = (lo + hi) / 2;
    if (at(x1, x2, mid) < t) lo = mid;
    else hi = mid;
  }
  return at(y1, y2, (lo + hi) / 2);
}

/**
 * A popup's content coming and going (DSN-123): in over `--pop-in` and out over `--pop-out` on
 * `--ease`, as the popups' CSS keyframes are; turned on the way, it goes on from where it is.
 */
export class Pop {
  x = 0;
  target = 0;
  private from = 0;
  private t = 0;

  /** Aims at `target` (0 or 1) from where it is now. */
  to(target: number): void {
    if (target === this.target) return;
    this.from = this.x;
    this.t = 0;
    this.target = target;
  }

  jump(x: number): void {
    this.x = x;
    this.from = x;
    this.target = x;
  }

  /** Advances `dt` seconds; returns whether it still moves. */
  step(dt: number): boolean {
    if (this.x === this.target) return false;
    const span = this.target > this.from ? (reducedMotion() ? POP.reducedIn : POP.in) : POP.out;
    this.t = Math.min(span, this.t + dt);
    this.x =
      this.t >= span ? this.target : this.from + (this.target - this.from) * ease(this.t / span);
    return true;
  }
}
