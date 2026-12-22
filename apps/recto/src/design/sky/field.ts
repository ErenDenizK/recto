/** The picture's geometry and its two grids (DSN-130). */
import type { Vec3 } from './atmosphere';

export const RAD = Math.PI / 180;
/** The picture's shape: a window of another shape shows a part of the same sky. */
const ASPECT = 1.6;

/** From the picture to the sky: x to the right, y up, z ahead. Places are CSS px. */
export class Camera {
  /** Half the picture's height, CSS px. */
  readonly half: number;
  private readonly sin: number;
  private readonly cos: number;
  private readonly focal: number;

  constructor(
    view: readonly [height: number, half: number],
    private readonly w: number,
    private readonly h: number,
  ) {
    this.half = Math.max(w / ASPECT, h) / 2;
    this.sin = Math.sin(view[0] * RAD);
    this.cos = Math.cos(view[0] * RAD);
    this.focal = 1 / Math.tan(view[1] * RAD);
  }

  /** The way from the eye through (x, y), into `out`; never under the horizon, not unit long. */
  ray(x: number, y: number, out: Vec3): Vec3 {
    const up = (this.h / 2 - y) / this.half;
    out[0] = (x - this.w / 2) / this.half;
    out[1] = Math.max(up * this.cos + this.focal * this.sin, 0.02);
    out[2] = -up * this.sin + this.focal * this.cos;
    return out;
  }

  /** Where a point of the sky is seen. */
  place(x: number, y: number, z: number): [number, number] {
    const ahead = y * this.sin + z * this.cos;
    const up = y * this.cos - z * this.sin;
    const k = (this.focal * this.half) / ahead;
    return [this.w / 2 + x * k, this.h / 2 - up * k];
  }
}

export function unit(d: Vec3): Vec3 {
  const l = Math.hypot(d[0], d[1], d[2]);
  return [d[0] / l, d[1] / l, d[2] / l];
}

/** One number per cell of a `w` × `h` grid, read between cells; outside it, its edge. */
export function sample(a: Float32Array, w: number, h: number, x: number, y: number): number {
  const cx = x < 0 ? 0 : x > w - 1.001 ? w - 1.001 : x;
  const cy = y < 0 ? 0 : y > h - 1.001 ? h - 1.001 : y;
  const i = Math.floor(cx);
  const j = Math.floor(cy);
  const u = cx - i;
  const k = j * w + i;
  const top = (a[k] as number) * (1 - u) + (a[k + 1] as number) * u;
  const low = (a[k + w] as number) * (1 - u) + (a[k + w + 1] as number) * u;
  return top + (low - top) * (cy - j);
}

/** A node of the slow grid stands every this many cells. */
const EVERY = 16;

/**
 * What changes slowly over the picture (the air's colour, the wind): `n` numbers at every 16th
 * cell of a `w` × `h` grid, read between them.
 */
export class Slow {
  private readonly nodes: Float32Array;
  private readonly across: number;
  private readonly down: number;
  private readonly line: Float32Array;

  constructor(
    private readonly n: number,
    private readonly w: number,
    h: number,
    fill: (x: number, y: number) => readonly number[],
  ) {
    this.across = Math.ceil(w / EVERY) + 1;
    this.down = Math.ceil(h / EVERY) + 1;
    this.nodes = new Float32Array(this.across * this.down * n);
    this.line = new Float32Array(w * n);
    for (let j = 0; j < this.down; j++) {
      for (let i = 0; i < this.across; i++) {
        this.nodes.set(fill(i * EVERY, j * EVERY), (j * this.across + i) * n);
      }
    }
  }

  /** The numbers of every cell of row `y`, one cell after the other (the same array each time). */
  row(y: number): Float32Array {
    const { n, w, nodes, line } = this;
    const a = Math.floor(y / EVERY) * this.across * n;
    const b = a + this.across * n;
    const v = (y % EVERY) / EVERY;
    for (let i = 0; i < w; i++) {
      const g = Math.floor(i / EVERY) * n;
      const u = (i % EVERY) / EVERY;
      for (let c = g; c < g + n; c++) {
        const top = (nodes[a + c] as number) * (1 - u) + (nodes[a + c + n] as number) * u;
        const low = (nodes[b + c] as number) * (1 - u) + (nodes[b + c + n] as number) * u;
        line[i * n + c - g] = top + (low - top) * v;
      }
    }
    return line;
  }

  /** Number `c` at any place. */
  at(x: number, y: number, c: number): number {
    const { n, nodes, across } = this;
    const cx = Math.min(across - 1.001, Math.max(0, x / EVERY));
    const cy = Math.min(this.down - 1.001, Math.max(0, y / EVERY));
    const i = Math.floor(cx);
    const j = Math.floor(cy);
    const a = (j * across + i) * n + c;
    const b = a + across * n;
    const top = (nodes[a] as number) * (1 - cx + i) + (nodes[a + n] as number) * (cx - i);
    const low = (nodes[b] as number) * (1 - cx + i) + (nodes[b + n] as number) * (cx - i);
    return top + (low - top) * (cy - j);
  }
}
