/**
 * The engraver (DSN-136): every illustration of the sample is lines cut from a real form. A form
 * is a surface `(u, v) → x, y, z`; its lines are the curves of one family on it, seen only where
 * nothing stands before them, and as thick as the form is dark there. A line is one closed shape
 * (a "swelled" line, as a burin cuts it), never a stroke of one width, so it stays true at any
 * zoom. Lengths are PDF points; y runs down the page.
 */
export type Pt = readonly [number, number];
export type V3 = readonly [number, number, number];

export const TAU = Math.PI * 2;
export const clamp = (v: number, lo = 0, hi = 1): number => Math.min(hi, Math.max(lo, v));
export const mix = (a: number, b: number, t: number): number => a + (b - a) * t;
export const smooth = (a: number, b: number, v: number): number => {
  const t = clamp((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};
export const dot = (a: V3, b: V3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: V3, b: V3): V3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
export const unit = (a: V3): V3 => {
  const n = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / n, a[1] / n, a[2] / n];
};

/** The same chance every time: a small seeded generator (mulberry32). */
export function chance(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Where a value stands in a sorted list by nearest cell; -1 under the first. */
const at = <T>(list: ArrayLike<T>, i: number): T => list[i] as T;

/** Douglas–Peucker on points that carry a width: `tolerance` pt off the line, or off the width. */
export function thin(points: readonly number[][], tolerance: number): number[][] {
  const n = points.length;
  if (n < 3) return [...points];
  const keep = new Uint8Array(n);
  keep[0] = 1;
  keep[n - 1] = 1;
  const stack: [number, number][] = [[0, n - 1]];
  for (let next = stack.pop(); next; next = stack.pop()) {
    const [i, j] = next;
    const a = at(points, i);
    const b = at(points, j);
    const [ax, ay, aw] = [at(a, 0), at(a, 1), at(a, 2)];
    const [dx, dy, dw] = [at(b, 0) - ax, at(b, 1) - ay, at(b, 2) - aw];
    const len = dx * dx + dy * dy;
    let worst = tolerance;
    let which = -1;
    for (let k = i + 1; k < j; k++) {
      const p = at(points, k);
      const t = len === 0 ? 0 : clamp(((at(p, 0) - ax) * dx + (at(p, 1) - ay) * dy) / len);
      const off = Math.hypot(at(p, 0) - ax - t * dx, at(p, 1) - ay - t * dy);
      const w = Math.abs(at(p, 2) - aw - t * dw) * 0.5;
      const d = Math.max(off, w);
      if (d > worst) {
        worst = d;
        which = k;
      }
    }
    if (which >= 0) {
      keep[which] = 1;
      stack.push([i, which], [which, j]);
    }
  }
  return points.filter((_, i) => keep[i] === 1);
}

/** Twentieths of a point: a quarter of a px at 400 %, and light to pack. */
const GRID = 20;
const n2 = (v: number): string => String(Math.round(v * GRID));
const nw = (v: number): string => String(Math.round(v * GRID * 100) / 100);

/** The operators of one drawing, measured from the page's top left. */
export class Plate {
  private readonly ops: string[] = [];
  /** Corners written, to keep a page light. */
  points = 0;
  tolerance = 0.04;

  color(r: number, g: number, b: number): this {
    const c = [r, g, b].map((v) => Math.round(v * 1000) / 1000).join(' ');
    this.ops.push(`${c} rg ${c} RG`);
    return this;
  }
  /** Draws `body` inside the closed shapes only. */
  clip(shapes: readonly (readonly Pt[])[], body: () => void): this {
    this.ops.push('q');
    for (const shape of shapes) this.ops.push(this.path(shape, true));
    this.ops.push('W* n');
    body();
    this.ops.push('Q');
    return this;
  }
  raw(op: string): this {
    this.ops.push(op);
    return this;
  }

  private path(points: readonly (readonly number[])[], close: boolean): string {
    this.points += points.length;
    const out = points.map((p, i) => `${n2(at(p, 0))} ${n2(at(p, 1))} ${i === 0 ? 'm' : 'l'}`);
    if (close) out.push('h');
    return out.join('\n');
  }

  /** Closed shapes filled as one (holes by the even–odd rule). */
  fill(shapes: readonly (readonly Pt[])[]): this {
    const drawn = shapes.filter((s) => s.length > 2);
    if (drawn.length === 0) return this;
    for (const s of drawn)
      this.ops.push(
        this.path(
          thin(
            s.map((p) => [p[0], p[1], 0]),
            this.tolerance,
          ),
          true,
        ),
      );
    this.ops.push('f*');
    return this;
  }

  /** A line of one width. */
  line(points: readonly Pt[], width: number, close = false): this {
    const p = thin(
      points.map((q) => [q[0], q[1], 0]),
      this.tolerance,
    );
    if (p.length < 2) return this;
    this.ops.push(`${nw(width)} w`, this.path(p, close), 'S');
    return this;
  }

  /** Many lines of one width as one path. */
  lines(list: readonly (readonly Pt[])[], width: number): this {
    const drawn = list.filter((l) => l.length > 1);
    if (drawn.length === 0) return this;
    this.ops.push(`${nw(width)} w`);
    for (const l of drawn)
      this.ops.push(
        this.path(
          thin(
            l.map((q) => [q[0], q[1], 0]),
            this.tolerance,
          ),
          false,
        ),
      );
    this.ops.push('S');
    return this;
  }

  /** Swelled lines: points with their width as a third number, filled together. */
  swell(list: readonly (readonly (readonly number[])[])[]): this {
    let any = false;
    for (const raw of list) {
      if (raw.length < 2) continue;
      const p = thin(raw as number[][], this.tolerance);
      const left: Pt[] = [];
      const right: Pt[] = [];
      for (let i = 0; i < p.length; i++) {
        const a = at(p, Math.max(0, i - 1));
        const b = at(p, Math.min(p.length - 1, i + 1));
        const q = at(p, i);
        const dx = at(b, 0) - at(a, 0);
        const dy = at(b, 1) - at(a, 1);
        const len = Math.hypot(dx, dy) || 1;
        const h = at(q, 2) / 2 / len;
        left.push([at(q, 0) - dy * h, at(q, 1) + dx * h]);
        right.push([at(q, 0) + dy * h, at(q, 1) - dx * h]);
      }
      this.ops.push(this.path([...left, ...right.reverse()], true));
      any = true;
    }
    if (any) this.ops.push('f');
    return this;
  }

  /** The content stream, for a form as large as the page. */
  content(pageHeight: number): string {
    return `q\n1 J 1 j\n${1 / GRID} 0 0 ${-1 / GRID} 0 ${pageHeight} cm\n${this.ops.join('\n')}\nQ`;
  }
}

/** What stands in front at every spot: the nearest depth of the triangles drawn into it. */
export class Depth {
  readonly z: Float32Array;
  private readonly w: number;
  private readonly h: number;
  private readonly x0: number;
  private readonly y0: number;
  private readonly k: number;
  /** A field over the box at `x0, y0`, `width` by `height` pt, `k` cells a point. */
  constructor(x0: number, y0: number, width: number, height: number, k: number) {
    this.x0 = x0;
    this.y0 = y0;
    this.k = k;
    this.w = Math.ceil(width * k);
    this.h = Math.ceil(height * k);
    this.z = new Float32Array(this.w * this.h).fill(-1e9);
  }
  triangle(a: V3, b: V3, c: V3): void {
    const s = (p: V3): V3 => [(p[0] - this.x0) * this.k, (p[1] - this.y0) * this.k, p[2]];
    const [p, q, r] = [s(a), s(b), s(c)];
    const area = (q[0] - p[0]) * (r[1] - p[1]) - (r[0] - p[0]) * (q[1] - p[1]);
    if (area === 0) return;
    const left = Math.max(0, Math.ceil(Math.min(p[0], q[0], r[0]) - 0.5));
    const right = Math.min(this.w - 1, Math.floor(Math.max(p[0], q[0], r[0]) - 0.5));
    const top = Math.max(0, Math.ceil(Math.min(p[1], q[1], r[1]) - 0.5));
    const low = Math.min(this.h - 1, Math.floor(Math.max(p[1], q[1], r[1]) - 0.5));
    for (let y = top; y <= low; y++)
      for (let x = left; x <= right; x++) {
        const [X, Y] = [x + 0.5, y + 0.5];
        const u = ((q[0] - X) * (r[1] - Y) - (r[0] - X) * (q[1] - Y)) / area;
        const v = ((r[0] - X) * (p[1] - Y) - (p[0] - X) * (r[1] - Y)) / area;
        const w = 1 - u - v;
        if (u < 0 || v < 0 || w < 0) continue;
        const z = u * p[2] + v * q[2] + w * r[2];
        const i = y * this.w + x;
        if (z > at(this.z, i)) this.z[i] = z;
      }
  }
  /** The depth at a point of the page, the nearest of the four cells about it. */
  near(x: number, y: number): number {
    const X = Math.floor((x - this.x0) * this.k);
    const Y = Math.floor((y - this.y0) * this.k);
    if (X < 0 || Y < 0 || X >= this.w || Y >= this.h) return -1e9;
    return at(this.z, Y * this.w + X);
  }
  /** Whether anything was drawn at a point of the page. */
  covered(x: number, y: number): boolean {
    return this.near(x, y) > -1e8;
  }
  /** The outline of all that was drawn: closed shapes, by marching the covered cells. */
  outline(): Pt[][] {
    const f = (x: number, y: number) =>
      x < 0 || y < 0 || x >= this.w || y >= this.h ? 0 : at(this.z, y * this.w + x) > -1e8 ? 1 : 0;
    return contour(this.w + 2, this.h + 2, (x, y) => f(x - 1, y - 1), 0.5).map((l) =>
      relax(l, 2).map(([x, y]): Pt => [(x - 0.5) / this.k + this.x0, (y - 0.5) / this.k + this.y0]),
    );
  }
}

/** Rounds the steps out of a closed line drawn from cells. */
export function relax(line: readonly Pt[], times: number): Pt[] {
  let out: readonly Pt[] = line;
  const n = line.length - 1;
  for (let t = 0; t < times; t++)
    out = out.map((p, i): Pt => {
      const a = at(out, (i - 1 + n) % n);
      const b = at(out, (i + 1) % n);
      return [(a[0] + 2 * p[0] + b[0]) / 4, (a[1] + 2 * p[1] + b[1]) / 4];
    });
  return [...out];
}

/** Lines of equal value over a grid (marching squares), joined; closed ones end where they start. */
export function contour(
  w: number,
  h: number,
  value: (x: number, y: number) => number,
  level: number,
): Pt[][] {
  const grid = new Float64Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) grid[y * w + x] = value(x, y) - level;
  const g = (x: number, y: number) => at(grid, y * w + x) || 1e-9;
  // An edge's id: twice its cell, odd when it runs down.
  const point = (id: number): Pt => {
    const c = id >> 1;
    const [x, y] = [c % w, Math.floor(c / w)];
    const a = g(x, y);
    if (id & 1) return [x, y + a / (a - g(x, y + 1))];
    return [x + a / (a - g(x + 1, y)), y];
  };
  const next = new Map<number, number[]>();
  const join = (a: number, b: number) => {
    next.set(a, [...(next.get(a) ?? []), b]);
    next.set(b, [...(next.get(b) ?? []), a]);
  };
  for (let y = 0; y < h - 1; y++)
    for (let x = 0; x < w - 1; x++) {
      const s =
        (g(x, y) > 0 ? 1 : 0) |
        (g(x + 1, y) > 0 ? 2 : 0) |
        (g(x + 1, y + 1) > 0 ? 4 : 0) |
        (g(x, y + 1) > 0 ? 8 : 0);
      if (s === 0 || s === 15) continue;
      const c = y * w + x;
      const [top, right, low, left] = [c * 2, (c + 1) * 2 + 1, (c + w) * 2, c * 2 + 1];
      if (s === 5 || s === 10) {
        const mid = g(x, y) + g(x + 1, y) + g(x + 1, y + 1) + g(x, y + 1) > 0;
        if ((s === 5) === mid) {
          join(top, right);
          join(low, left);
        } else {
          join(top, left);
          join(low, right);
        }
        continue;
      }
      const ends: number[] = [];
      if ((s & 1) > 0 !== (s & 2) > 0) ends.push(top);
      if ((s & 2) > 0 !== (s & 4) > 0) ends.push(right);
      if ((s & 8) > 0 !== (s & 4) > 0) ends.push(low);
      if ((s & 1) > 0 !== (s & 8) > 0) ends.push(left);
      join(at(ends, 0), at(ends, 1));
    }
  const out: Pt[][] = [];
  const seen = new Set<number>();
  const walk = (start: number) => {
    const line = [start];
    seen.add(start);
    for (let here = start; ; ) {
      const on = next.get(here)?.find((id) => !seen.has(id));
      if (on === undefined) {
        if (line.length > 2 && next.get(here)?.includes(start)) line.push(start);
        break;
      }
      seen.add(on);
      line.push(on);
      here = on;
    }
    out.push(line.map(point));
  };
  for (const [id, to] of next) if (to.length === 1 && !seen.has(id)) walk(id);
  for (const id of next.keys()) if (!seen.has(id)) walk(id);
  return out;
}

/** A curved surface seen from the front (z towards the eye), already placed on the page. */
export type Surface = (u: number, v: number) => V3;

/** Lays a surface into the depth field. */
export function solid(
  depth: Depth,
  s: Surface,
  [u0, u1, nu]: readonly [number, number, number],
  [v0, v1, nv]: readonly [number, number, number],
): void {
  let before: V3[] | null = null;
  for (let i = 0; i <= nu; i++) {
    const u = mix(u0, u1, i / nu);
    const row = Array.from({ length: nv + 1 }, (_, j) => s(u, mix(v0, v1, j / nv)));
    if (before)
      for (let j = 0; j < nv; j++) {
        const [a, b, c, d] = [at(before, j), at(before, j + 1), at(row, j), at(row, j + 1)];
        depth.triangle(a, b, c);
        depth.triangle(b, d, c);
      }
    before = row;
  }
}

export function normal(s: Surface, u: number, v: number, eps = 1e-3): V3 {
  const [a, b, c, d] = [s(u + eps, v), s(u - eps, v), s(u, v + eps), s(u, v - eps)];
  const n = unit(
    cross([a[0] - b[0], a[1] - b[1], a[2] - b[2]], [c[0] - d[0], c[1] - d[1], c[2] - d[2]]),
  );
  return n[2] < 0 ? [-n[0], -n[1], -n[2]] : n;
}

/** How far apart two lines a step `du, dv` from each other lie on the page at `(u, v)`. */
export function spacing(s: Surface, u: number, v: number, du: number, dv: number): number {
  const e = 1e-3;
  const [a, b, c] = [s(u, v), s(u + e, v), s(u, v + e)];
  const [ux, uy] = [(b[0] - a[0]) / e, (b[1] - a[1]) / e];
  const [vx, vy] = [(c[0] - a[0]) / e, (c[1] - a[1]) / e];
  // The line runs along the direction that is not stepped.
  const [lx, ly] = dv !== 0 ? [ux, uy] : [vx, vy];
  const [sx, sy] = dv !== 0 ? [vx * dv, vy * dv] : [ux * du, uy * du];
  return Math.abs(sx * ly - sy * lx) / (Math.hypot(lx, ly) || 1);
}

/**
 * One line on a surface, cut where it goes out of sight: `path` gives its `(u, v)`, `width` its
 * thickness from the facing normal; thinner than `least` it is not cut at all.
 */
export function cut(
  depth: Depth,
  s: Surface,
  path: (t: number) => readonly [number, number],
  steps: number,
  width: (n: V3, u: number, v: number, p: V3) => number,
  slack: number,
  least = 0.05,
): number[][][] {
  const out: number[][][] = [];
  let run: number[][] = [];
  for (let i = 0; i <= steps; i++) {
    const [u, v] = path(i / steps);
    const p = s(u, v);
    const w = p[2] >= depth.near(p[0], p[1]) - slack ? width(normal(s, u, v), u, v, p) : 0;
    if (w >= least) run.push([p[0], p[1], w]);
    else {
      if (run.length > 1) out.push(run);
      run = [];
    }
  }
  if (run.length > 1) out.push(run);
  return out;
}
