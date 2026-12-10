/**
 * A stroke held into a shape (motion-2026-10/ink-shapes.md §3): what `stroke.ts` draws
 * between the hold and the release.
 *
 * - **Morph.** The stroke morphs into the fit on the `smooth` spring: both are resampled to
 *   `MORPH_POINTS` points by length, the outline starting where the stroke started and turning
 *   the way it turned, and each frame draws the points in between. At rest the outline itself
 *   is drawn (sharp corners). Reduced motion: no morph, the shape is there at once.
 * - **Adjust.** While the pen stays down, the shape follows it: a line's end is the pointer;
 *   a closed shape scales and rotates about its centre by the pointer's move from where the
 *   hold fired (as in Apple Notes), its angles snapping to 45° steps within 5°.
 * - **Chip.** A small pill above the shape names it ("Rectangle"); a tap on it (another
 *   finger while the pen holds, or the mouse within `CHIP_LINGER_MS` of the release) cycles
 *   to the next-best fit (`ShapeFit`s past the first). The chip is the interface's: this
 *   class says where it goes (`chipAt`) and what a tap does (`next` while held, `cycle` after
 *   the release).
 *
 * The spring is not run here: the interface hands in a `MorphDriver` (the motion core's
 * `animate(0, 1, { spring: smooth, onUpdate, onComplete })`, `packages/app-core/src/motion/
 * animate.ts`), or none under reduced motion.
 */
import type { Point } from './ink';
import {
  centreOf,
  outline,
  resample,
  type ShapeFit,
  type ShapeGeometry,
  transformShape,
} from './shapes';

/** Points the stroke and its shape are matched by while they morph. */
export const MORPH_POINTS = 96;
/** How long the chip stays after the release to be tapped (ms). */
export const CHIP_LINGER_MS = 2500;
/** The chip sits this far above the shape (CSS px). */
export const CHIP_GAP_PX = 10;
/** The drag scales between these factors. */
const MIN_SCALE = 0.2;
const MAX_SCALE = 5;
/** Below this distance from the centre (CSS px) the hold point cannot scale or rotate. */
const MIN_LEVER_PX = 8;

/**
 * Runs the morph's progress from 0 to 1 on the `smooth` spring, calling `onUpdate` each frame
 * and `onComplete` at rest; `stop()` ends it where it is.
 */
export type MorphDriver = (
  onUpdate: (progress: number) => void,
  onComplete: () => void,
) => { stop(): void };

function signedArea(points: readonly Point[]): number {
  let s = 0;
  for (let i = 0; i < points.length; i++) {
    const a = points[i] as Point;
    const b = points[(i + 1) % points.length] as Point;
    s += a.x * b.y - b.x * a.y;
  }
  return s / 2;
}

/**
 * The outline resampled to `n` points to match `from` (the drawn stroke): a closed outline
 * starts at its point nearest the stroke's start and runs the way the stroke turns.
 */
export function morphTarget(g: ShapeGeometry, from: readonly Point[], n = MORPH_POINTS): Point[] {
  const line = outline(g);
  if (g.type === 'line') return resample(line, n);
  const loop = resample(line.slice(0, -1), n, true);
  if (Math.sign(signedArea(loop)) !== Math.sign(signedArea(from)) && signedArea(from) !== 0) {
    loop.reverse();
  }
  const start = from[0] ?? { x: 0, y: 0 };
  let best = 0;
  let bestD = Number.POSITIVE_INFINITY;
  loop.forEach((p, i) => {
    const d = Math.hypot(p.x - start.x, p.y - start.y);
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  });
  const out = [...loop.slice(best), ...loop.slice(0, best)];
  // The stroke ends where it started: so does its shape, closing the loop.
  out.push(out[0] as Point);
  return resample(out, n);
}

/** The held shape of one stroke (CSS px at the stroke's starting zoom). */
export class ShapeHold {
  index = 0;
  /** The pointer now. */
  private pointer: Point;
  /** What the morph starts from: the stroke, or the shape shown when the fit changed. */
  private from: Point[];
  private progress = 0;
  private motion: { stop(): void } | null = null;

  constructor(
    readonly fits: readonly ShapeFit[],
    stroke: readonly Point[],
    /** Where the pointer was when the hold fired. */
    readonly anchor: Point,
    /** Asks for a frame. */
    private readonly redraw: () => void,
    /** The spring of the morph; none (reduced motion): the shape is there at once. */
    private readonly morph: MorphDriver | null = null,
    /** CSS px of the layer per CSS px at the starting zoom. */
    private zoom = 1,
  ) {
    this.pointer = anchor;
    this.from = resample(stroke, MORPH_POINTS);
    this.play();
  }

  get fit(): ShapeFit {
    return this.fits[this.index] as ShapeFit;
  }

  /** The morph is still running. */
  get morphing(): boolean {
    return this.progress < 1;
  }

  /** The pointer moved (CSS px at the starting zoom). */
  move(p: Point, zoom = this.zoom): void {
    this.pointer = p;
    this.zoom = zoom;
  }

  /** The current fit as the pointer has adjusted it. */
  geometry(): ShapeGeometry {
    const g = this.fit.geometry;
    if (g.type === 'line') {
      // A line's end is the pointer; an arrow's tip moves with it (the pen rests on a barb).
      const end = g.arrow
        ? { x: g.b.x + this.pointer.x - this.anchor.x, y: g.b.y + this.pointer.y - this.anchor.y }
        : this.pointer;
      return g.arrow && end.x === g.b.x && end.y === g.b.y ? g : transformShape(g, g.a, 1, 0, end);
    }
    const c = centreOf(g);
    const v0 = { x: this.anchor.x - c.x, y: this.anchor.y - c.y };
    const v1 = { x: this.pointer.x - c.x, y: this.pointer.y - c.y };
    const lever = Math.hypot(v0.x, v0.y);
    if (lever < MIN_LEVER_PX || Math.hypot(v1.x, v1.y) < 1) return g;
    const scale = Math.min(MAX_SCALE, Math.max(MIN_SCALE, Math.hypot(v1.x, v1.y) / lever));
    const angle = Math.atan2(v1.y, v1.x) - Math.atan2(v0.y, v0.x);
    if (Math.abs(scale - 1) < 1e-3 && Math.abs(angle) < 1e-3) return g;
    return transformShape(g, c, scale, angle);
  }

  /** What to draw now: the outline at rest, the points in between while morphing. */
  points(): Point[] {
    const g = this.geometry();
    if (this.progress >= 1) return outline(g);
    const to = morphTarget(g, this.from);
    const t = this.progress;
    return this.from.map((p, i) => {
      const q = to[i] ?? p;
      return { x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t };
    });
  }

  /** A tap on the chip while held: the next-best fit, morphing from what is drawn now. */
  next(): void {
    if (this.fits.length < 2) return;
    this.from = resample(this.points(), MORPH_POINTS);
    this.index = (this.index + 1) % this.fits.length;
    this.progress = 0;
    this.play();
    this.redraw();
  }

  /** A tap on the lingering chip after the release: the next-best fit, without a morph. */
  cycle(): void {
    this.index = (this.index + 1) % this.fits.length;
  }

  /**
   * Where the chip goes: centred above the shape by `CHIP_GAP_PX`, CSS px of the layer now
   * (the chip's anchor is its bottom centre).
   */
  chipAt(): Point {
    const pts = outline(this.geometry());
    let minX = Number.POSITIVE_INFINITY;
    let maxX = Number.NEGATIVE_INFINITY;
    let minY = Number.POSITIVE_INFINITY;
    for (const p of pts) {
      minX = Math.min(minX, p.x);
      maxX = Math.max(maxX, p.x);
      minY = Math.min(minY, p.y);
    }
    return { x: ((minX + maxX) / 2) * this.zoom, y: minY * this.zoom - CHIP_GAP_PX };
  }

  private play(): void {
    this.motion?.stop();
    this.motion = null;
    if (!this.morph) {
      this.progress = 1;
      return;
    }
    this.motion = this.morph(
      (v) => {
        this.progress = v;
        this.redraw();
      },
      () => {
        this.progress = 1;
        this.motion = null;
        this.redraw();
      },
    );
  }

  /** The release: the morph jumps to its end (the commit draws the shape). */
  release(): void {
    this.motion?.stop();
    this.motion = null;
    this.progress = 1;
  }

  /** The stroke was dropped. */
  destroy(): void {
    this.release();
  }
}
