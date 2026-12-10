/**
 * Stepped springs for the glass's frame loop: one animated number each, stepped by the frame's
 * time with app-core's closed-form solver, so a spring retargeted mid-flight keeps its velocity.
 */
import { reducedMotion, solve, type Spring as SpringSpec } from '@pdf-editor/app-core/motion';

import type { OmegaZeta } from './look';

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
