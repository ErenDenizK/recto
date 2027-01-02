/**
 * The sheet of paper in a photo (PF-60), found by its outline and laid straight. A phone's photo of
 * a page shows the table too, and the paper a little from the side. Tesseract read the table's grain
 * as letters, cut lines that run together towards one side into columns, and gave up on a receipt
 * that lay in the middle of a dark table. What is read is the sheet alone, seen from above.
 *
 * Found only where there is no doubt: a region brighter than what is round it whose outline is four
 * straight sides or nearly, and that leaves the table in view on three sides at least. The light side
 * of a shadow across a page is such a region too, but reaches the photo's edge on two sides or more.
 * A white box on a dark slide is told from it by its sides, which are straight to the pixel.
 * A scan, and a photo the paper fills, have none: one that leans is only turned upright (`level`).
 */

export interface Point {
  readonly x: number;
  readonly y: number;
}

/** A projection of the plane by rows, the last number 1. */
export type Projection = readonly [
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
];

export interface Paper {
  /** Its corners in the picture: top left, top right, bottom right, bottom left. */
  readonly corners: readonly [Point, Point, Point, Point];
  /** Its outline, which bends where the paper does. */
  readonly outline: readonly Point[];
}

/** Cells along the longer side. */
const CELLS = 200;
/** A letter and the gap between two lines are smaller than this many cells. */
const CLOSE = 4;
/** Levels of light between the darkest and the brightest at which a region is looked for. */
const LEVELS = 24;
/** The paper's share of the photo. */
const LEAST = 0.08;
const MOST = 0.97;
/** How much of its four-sided shape a region may miss, or stand out of it. */
const UNLIKE = 0.08;
/** A side this near the photo's edge, as a share of its length, is at the edge. */
const AT_EDGE = 0.015;
/** A corner of a sheet photographed by hand, as the cosine of its angle: 90° give or take 30°. */
const CORNER = 0.5;
/** Places along a side where the light is compared, this many cells inside and outside of it. */
const SAMPLES = 24;
const BESIDE = 4;
/** How much brighter the sheet is there, and at what share of the places at least. */
const FALL = 1.1;
const ALONG = 0.8;
/** Room round the straightened sheet for an edge that bends outwards. */
const MARGIN = 0.04;

type Pick = (a: number, b: number) => number;

/** `cells` with each the `pick` of those within `CLOSE`. */
function around(cells: Float32Array, columns: number, rows: number, pick: Pick): Float32Array {
  const pass = (from: Float32Array, step: number, size: number, other: number, jump: number) => {
    const out = new Float32Array(from.length);
    for (let line = 0; line < other; line++)
      for (let i = 0; i < size; i++) {
        let best = from[line * jump + i * step] ?? 0;
        const last = Math.min(size - 1, i + CLOSE);
        for (let k = Math.max(0, i - CLOSE); k <= last; k++)
          best = pick(best, from[line * jump + k * step] ?? 0);
        out[line * jump + i * step] = best;
      }
    return out;
  };
  return pass(pass(cells, 1, columns, rows, columns), columns, rows, columns, 1);
}

/** The largest region of cells brighter than `level`: its cells, and how many they are. */
function largest(
  cells: Float32Array,
  columns: number,
  rows: number,
  level: number,
): { readonly inside: Uint8Array; readonly count: number; readonly mark: number } {
  const inside = new Uint8Array(cells.length);
  const stack: number[] = [];
  let best = { count: 0, mark: 0 };
  let mark = 1;
  for (let start = 0; start < cells.length; start++) {
    if (inside[start] !== 0 || (cells[start] ?? 0) <= level) continue;
    // More regions than a byte tells apart are specks: the last ones are counted as one.
    mark = Math.min(254, mark + 1);
    let count = 0;
    inside[start] = mark;
    stack.push(start);
    for (let at = stack.pop(); at !== undefined; at = stack.pop()) {
      count++;
      const x = at % columns;
      const visit = (next: number, there: boolean) => {
        if (!there || inside[next] !== 0 || (cells[next] ?? 0) <= level) return;
        inside[next] = mark;
        stack.push(next);
      };
      visit(at - 1, x > 0);
      visit(at + 1, x < columns - 1);
      visit(at - columns, at >= columns);
      visit(at + columns, at < columns * (rows - 1));
    }
    if (count > best.count) best = { count, mark };
  }
  return { inside, ...best };
}

/** The point of a closed outline, counted on past its end. */
const at = (points: readonly Point[], i: number): Point =>
  points[i % points.length] ?? { x: 0, y: 0 };

const cross = (o: Point, a: Point, b: Point): number =>
  (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);

function hullOf(points: readonly Point[]): Point[] {
  const sorted = [...points].sort((a, b) => a.x - b.x || a.y - b.y);
  const half = (from: readonly Point[]) => {
    const out: Point[] = [];
    for (const point of from) {
      while (out.length > 1) {
        const [a, b] = [out.at(-2), out.at(-1)];
        if (a === undefined || b === undefined || cross(a, b, point) > 0) break;
        out.pop();
      }
      out.push(point);
    }
    out.pop();
    return out;
  };
  return [...half(sorted), ...half(sorted.reverse())];
}

const areaOf = (points: readonly Point[]): number =>
  Math.abs(
    points.reduce((sum, a, i) => {
      const b = points[(i + 1) % points.length] ?? a;
      return sum + a.x * b.y - b.x * a.y;
    }, 0),
  ) / 2;

/** The largest four-sided shape whose corners are corners of `hull`, in the hull's order. */
function cornersOf(hull: readonly Point[]): Point[] | undefined {
  let best: Point[] | undefined;
  let most = 0;
  hull.forEach((a, i) => {
    for (let k = i + 2; k < hull.length; k++) {
      const c = hull[k];
      if (c === undefined) continue;
      const far = (from: number, to: number) => {
        let point: Point | undefined;
        let reach = 0;
        for (let j = from; j < to; j++) {
          const one = hull[j % hull.length];
          const off = one === undefined ? 0 : Math.abs(cross(a, c, one));
          if (off > reach) [point, reach] = [one, off];
        }
        return { point, reach };
      };
      const b = far(i + 1, k);
      const d = far(k + 1, i + hull.length);
      if (b.point === undefined || d.point === undefined || b.reach + d.reach <= most) continue;
      most = b.reach + d.reach;
      best = [a, b.point, c, d.point];
    }
  });
  return best;
}

interface Region {
  readonly hull: Point[];
  readonly corners: Point[];
  readonly area: number;
}

/** `light` without its even fall from one side of the photo to the other. */
function withoutSlope(light: Float32Array, columns: number, rows: number): Float32Array {
  // On the cells' own grid the two directions do not touch, so each slope stands by itself.
  const [cx, cy] = [(columns - 1) / 2, (rows - 1) / 2];
  const sums = { x: 0, y: 0, xx: 0, yy: 0 };
  const logs = light.map((value) => Math.log(Math.max(1, value)));
  logs.forEach((value, i) => {
    const [x, y] = [(i % columns) - cx, Math.floor(i / columns) - cy];
    sums.x += x * value;
    sums.y += y * value;
    sums.xx += x * x;
    sums.yy += y * y;
  });
  const [sx, sy] = [sums.x / sums.xx, sums.y / sums.yy];
  return logs.map((value, i) =>
    Math.exp(value - sx * ((i % columns) - cx) - sy * (Math.floor(i / columns) - cy)),
  );
}

/** The largest region of `light` that is a sheet. */
function sheetIn(light: Float32Array, columns: number, rows: number): Region | undefined {
  let best: Region | undefined;
  const sorted = light.slice().sort();
  const darkest = sorted[Math.floor(sorted.length * 0.02)] ?? 0;
  const brightest = sorted[Math.floor(sorted.length * 0.98)] ?? 0;
  const whole = columns * rows;
  for (let n = 1; n < LEVELS; n++) {
    const level = darkest + ((brightest - darkest) * n) / LEVELS;
    const { inside, count, mark } = largest(light, columns, rows, level);
    if (count < LEAST * whole || count > MOST * whole) continue;
    const ends: Point[] = [];
    for (let row = 0; row < rows; row++) {
      const line = inside.subarray(row * columns, (row + 1) * columns);
      const first = line.indexOf(mark);
      if (first < 0) continue;
      const last = line.lastIndexOf(mark) + 1;
      ends.push({ x: first, y: row }, { x: first, y: row + 1 });
      ends.push({ x: last, y: row }, { x: last, y: row + 1 });
    }
    const hull = hullOf(ends);
    const corners = cornersOf(hull);
    if (corners === undefined) continue;
    const area = areaOf(corners);
    if (Math.abs(count / area - 1) > UNLIKE || areaOf(hull) > area * (1 + UNLIKE)) continue;
    if (best !== undefined && area <= best.area) continue;
    if (!isSheet(corners, columns, rows) || !hasEdges(corners, light, columns, rows)) continue;
    best = { hull, corners, area };
  }
  return best;
}

/** The sheet in `grey`, or undefined where there is none to be sure of. */
export function findPaper(grey: Uint8Array, width: number, height: number): Paper | undefined {
  const cell = Math.max(4, Math.round(Math.max(width, height) / CELLS));
  const columns = Math.floor(width / cell);
  const rows = Math.floor(height / cell);
  if (columns < 2 * CLOSE || rows < 2 * CLOSE) return undefined;
  const means = new Float32Array(columns * rows);
  for (let row = 0; row < rows; row++)
    for (let column = 0; column < columns; column++) {
      let sum = 0;
      for (let y = row * cell; y < (row + 1) * cell; y += 2)
        for (let x = column * cell; x < (column + 1) * cell; x += 2)
          sum += grey[y * width + x] ?? 0;
      means[row * columns + column] = sum / Math.ceil(cell / 2) ** 2;
    }
  // Without the letters: what is dark and small is as what is round it.
  const light = around(around(means, columns, rows, Math.max), columns, rows, Math.min);
  // Where light falls from one side, a light table there is as bright as the dim side of the sheet.
  const best =
    sheetIn(light, columns, rows) ?? sheetIn(withoutSlope(light, columns, rows), columns, rows);
  if (best === undefined) return undefined;
  const scaled = (point: Point) => ({ x: point.x * cell, y: point.y * cell });
  const [a, b, c, d] = upright(best.corners.map(scaled));
  if (a === undefined || b === undefined || c === undefined || d === undefined) return undefined;
  return { corners: [a, b, c, d], outline: best.hull.map(scaled) };
}

/** Whether the corners are a sheet's, with the table in view on three sides of it at least. */
function isSheet(corners: readonly Point[], columns: number, rows: number): boolean {
  const near = AT_EDGE * Math.max(columns, rows);
  const edges: ((point: Point) => boolean)[] = [
    (p) => p.x <= near,
    (p) => p.y <= near,
    (p) => p.x >= columns - near,
    (p) => p.y >= rows - near,
  ];
  if (edges.filter((at) => corners.some(at)).length > 1) return false;
  // Laid out to the pixel, it is a box drawn in a picture, and what is round it is read too.
  const drawn = corners.every((a, i) => {
    const b = at(corners, i + 1);
    return Math.min(Math.abs(a.x - b.x), Math.abs(a.y - b.y)) <= 1;
  });
  if (drawn) return false;
  return corners.every((point, i) => {
    const before = corners[(i + 3) % 4] ?? point;
    const after = corners[(i + 1) % 4] ?? point;
    const [ax, ay] = [before.x - point.x, before.y - point.y];
    const [bx, by] = [after.x - point.x, after.y - point.y];
    const size = Math.hypot(ax, ay) * Math.hypot(bx, by);
    return size > 0 && Math.abs(ax * bx + ay * by) / size <= CORNER;
  });
}

/**
 * Whether the light falls off at once at each side of the sheet, all along it. Light that comes from
 * one side makes a region with straight sides too, and its dim side is a line across the text.
 */
function hasEdges(
  corners: readonly Point[],
  light: Float32Array,
  columns: number,
  rows: number,
): boolean {
  const turn = Math.sign(
    corners.reduce((sum, p, i) => sum + p.x * at(corners, i + 1).y - at(corners, i + 1).x * p.y, 0),
  );
  return corners.every((a, i) => {
    const b = at(corners, i + 1);
    const size = Math.hypot(b.x - a.x, b.y - a.y);
    /** Inwards, across the side. */
    const [nx, ny] = [(-turn * (b.y - a.y)) / size, (turn * (b.x - a.x)) / size];
    let falls = 0;
    let places = 0;
    for (let n = 2; n <= SAMPLES - 2; n++) {
      const [x, y] = [a.x + ((b.x - a.x) * n) / SAMPLES, a.y + ((b.y - a.y) * n) / SAMPLES];
      const cell = (off: number) => {
        const [column, row] = [Math.floor(x + nx * off), Math.floor(y + ny * off)];
        const there = column >= 0 && row >= 0 && column < columns && row < rows;
        return there ? light[row * columns + column] : undefined;
      };
      const [inside, outside] = [cell(BESIDE), cell(-BESIDE)];
      // The photo ends here.
      if (inside === undefined || outside === undefined) continue;
      places++;
      if (inside > outside * FALL) falls++;
    }
    return falls >= places * ALONG;
  });
}

/** The corners from the one that is the sheet's top left, clockwise as seen: it leans under 45°. */
function upright(corners: readonly Point[]): Point[] {
  const turn = corners.reduce((sum, a, i) => {
    const b = corners[(i + 1) % 4] ?? a;
    return sum + a.x * b.y - b.x * a.y;
  }, 0);
  const clockwise = turn > 0 ? [...corners] : [...corners].reverse();
  const x = clockwise.reduce((sum, p) => sum + p.x, 0) / 4;
  const y = clockwise.reduce((sum, p) => sum + p.y, 0) / 4;
  let first = 0;
  clockwise.forEach((a, i) => {
    const middle = (k: number) => {
      const [p, q] = [clockwise[k] ?? a, clockwise[(k + 1) % 4] ?? a];
      return { dx: (p.x + q.x) / 2 - x, dy: (p.y + q.y) / 2 - y };
    };
    const rise = ({ dx, dy }: { dx: number; dy: number }) => dy / Math.hypot(dx, dy);
    if (rise(middle(i)) < rise(middle(first))) first = i;
  });
  return [...clockwise.slice(first), ...clockwise.slice(0, first)];
}

/** Where `m` (a projection by rows) takes a point. */
export const project = (m: readonly number[], x: number, y: number): Point => {
  const [a = 1, b = 0, c = 0, d = 0, e = 1, f = 0, g = 0, h = 0, i = 1] = m;
  const w = g * x + h * y + i;
  return { x: (a * x + b * y + c) / w, y: (d * x + e * y + f) / w };
};

function inverse([a, b, c, d, e, f, g, h, i]: Projection): Projection {
  return [
    e * i - f * h,
    c * h - b * i,
    b * f - c * e,
    f * g - d * i,
    a * i - c * g,
    c * d - a * f,
    d * h - e * g,
    b * g - a * h,
    a * e - b * d,
  ];
}

/** The projection that takes the unit square to `corners` (Heckbert's square to quadrilateral). */
function fromSquare([a, b, c, d]: Paper['corners']): Projection {
  const sx = a.x - b.x + c.x - d.x;
  const sy = a.y - b.y + c.y - d.y;
  const [dx1, dy1] = [b.x - c.x, b.y - c.y];
  const [dx2, dy2] = [d.x - c.x, d.y - c.y];
  const det = dx1 * dy2 - dx2 * dy1;
  const g = (sx * dy2 - dx2 * sy) / det;
  const h = (dx1 * sy - sx * dy1) / det;
  return [
    b.x - a.x + g * b.x,
    d.x - a.x + h * d.x,
    a.x,
    b.y - a.y + g * b.y,
    d.y - a.y + h * d.y,
    a.y,
    g,
    h,
    1,
  ];
}

export interface Straight {
  readonly grey: Uint8Array;
  readonly width: number;
  readonly height: number;
  /** From this picture to the one it was taken out of. */
  readonly toPhoto: Projection;
  /** Paints what is not the sheet as `paper`. */
  readonly clear: (paper: number) => void;
}

/** What `toPhoto` sees of `grey`, `w` by `h` pixels; beside the photo its nearest edge. */
function taken(
  grey: Uint8Array,
  width: number,
  height: number,
  toPhoto: Projection,
  w: number,
  h: number,
): Uint8Array {
  const out = new Uint8Array(w * h);
  const [p0, p1, p2, p3, p4, p5, p6, p7] = toPhoto;
  for (let y = 0; y < h; y++) {
    const [nx, ny, nw] = [p1 * (y + 0.5) + p2, p4 * (y + 0.5) + p5, p7 * (y + 0.5) + 1];
    for (let x = 0; x < w; x++) {
      const by = 1 / (p6 * (x + 0.5) + nw);
      const px = Math.min(width - 1.001, Math.max(0, (p0 * (x + 0.5) + nx) * by - 0.5));
      const py = Math.min(height - 1.001, Math.max(0, (p3 * (x + 0.5) + ny) * by - 0.5));
      const left = Math.floor(px);
      const above = Math.floor(py);
      const o = above * width + left;
      const fx = px - left;
      const top = (grey[o] ?? 0) * (1 - fx) + (grey[o + 1] ?? 0) * fx;
      const foot = (grey[o + width] ?? 0) * (1 - fx) + (grey[o + width + 1] ?? 0) * fx;
      out[y * w + x] = top + (foot - top) * (py - above);
    }
  }
  return out;
}

/** The sheet alone, seen from above, as large as it is in the photo. */
export function straighten(
  grey: Uint8Array,
  width: number,
  height: number,
  { corners, outline }: Paper,
): Straight {
  const [a, b, c, d] = corners;
  const long = (p: Point, q: Point) => Math.hypot(p.x - q.x, p.y - q.y);
  const across = Math.max(long(a, b), long(d, c)) * (1 + 2 * MARGIN);
  const down = Math.max(long(a, d), long(b, c)) * (1 + 2 * MARGIN);
  const w = Math.round(across);
  const h = Math.round(down);
  const [q0, q1, q2, q3, q4, q5, q6, q7] = fromSquare(corners);
  // A pixel's place in the square: the margin lies outside it.
  const kx = (1 + 2 * MARGIN) / w;
  const ky = (1 + 2 * MARGIN) / h;
  const e = -MARGIN;
  const last = (q6 + q7) * e + 1;
  const toPhoto: Projection = [
    (q0 * kx) / last,
    (q1 * ky) / last,
    ((q0 + q1) * e + q2) / last,
    (q3 * kx) / last,
    (q4 * ky) / last,
    ((q3 + q4) * e + q5) / last,
    (q6 * kx) / last,
    (q7 * ky) / last,
    1,
  ];
  const out = taken(grey, width, height, toPhoto, w, h);
  // The outline is as fine as the cells, and the paper's own edge is a dark line.
  const inset = (2 * Math.max(width, height)) / CELLS;
  const back = inverse(toPhoto);
  const edge = outline.map(({ x, y }) => project(back, x, y));
  const turn = Math.sign(
    edge.reduce((sum, p, i) => sum + p.x * at(edge, i + 1).y - at(edge, i + 1).x * p.y, 0),
  );
  const clear = (paper: number) => {
    for (let y = 0; y < h; y++) {
      let from = 0;
      let to = w;
      edge.forEach((p, i) => {
        const q = at(edge, i + 1);
        // Inside where `slope * x >= rest`.
        const slope = -turn * (q.y - p.y);
        const rest = inset * long(p, q) - turn * (q.x - p.x) * (y + 0.5 - p.y) + slope * p.x;
        if (slope > 0) from = Math.max(from, rest / slope);
        else if (slope < 0) to = Math.min(to, rest / slope);
        else if (rest > 0) to = 0;
      });
      const row = y * w;
      const first = Math.min(w, Math.ceil(from));
      out.fill(paper, row, row + first);
      out.fill(paper, row + Math.max(first, Math.floor(to)), row + w);
    }
  };
  return { grey: out, width: w, height: h, toPhoto, clear };
}

/** Pixels along the longer side in which a page's lean is looked for. */
const LEAN_SIZE = 800;
/** The most a page held by hand leans, and how finely it is measured, degrees. */
const LEAN_MOST = 12;
const LEAN_STEP = 0.25;
/** Under this Tesseract follows the lines itself: a scan stays as it is. */
const LEAN_LEAST = 2;

/**
 * How many degrees the lines of text in `grey` lean, downwards to the right being more than 0: along
 * the lean the ink stands in rows with empty ones between them, along any other way it is spread.
 */
function leanOf(grey: Uint8Array, width: number, height: number): number {
  const step = Math.max(1, Math.round(Math.max(width, height) / LEAN_SIZE));
  const w = Math.floor(width / step);
  const h = Math.floor(height / step);
  const small = new Float32Array(w * h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let sum = 0;
      for (let k = 0; k < step; k++) sum += grey[(y * step + k) * width + x * step + k] ?? 0;
      small[y * w + x] = sum / step;
    }
  const ink: { readonly x: number; readonly y: number }[] = [];
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) if ((small[y * w + x] ?? 255) < 150) ink.push({ x, y });
  // Next to nothing on it, or a picture: nothing to lean.
  if (ink.length < 200 || ink.length > 0.4 * w * h) return 0;
  const rows = (degrees: number): number => {
    const slope = Math.tan((degrees * Math.PI) / 180);
    const counts = new Float64Array(h + 2 * w);
    for (const { x, y } of ink) {
      const row = Math.round(y - slope * x) + w;
      counts[row] = (counts[row] ?? 0) + 1;
    }
    return counts.reduce((sum, count) => sum + count * count, 0);
  };
  let best = 0;
  let most = rows(0);
  for (let degrees = -LEAN_MOST; degrees <= LEAN_MOST; degrees += LEAN_STEP) {
    const found = rows(degrees);
    if (found > most) [best, most] = [degrees, found];
  }
  return best;
}

/** A page that leans, turned upright and `paper` in the corners; undefined where it is upright. */
export function level(
  grey: Uint8Array,
  width: number,
  height: number,
  paper: number,
): Omit<Straight, 'clear'> | undefined {
  const lean = leanOf(grey, width, height);
  if (Math.abs(lean) < LEAN_LEAST) return undefined;
  const cos = Math.cos((lean * Math.PI) / 180);
  const sin = Math.sin((lean * Math.PI) / 180);
  const w = Math.round(width * cos + height * Math.abs(sin));
  const h = Math.round(height * cos + width * Math.abs(sin));
  const toPhoto: Projection = [
    cos,
    -sin,
    (width - w * cos + h * sin) / 2,
    sin,
    cos,
    (height - w * sin - h * cos) / 2,
    0,
    0,
    1,
  ];
  const out = taken(grey, width, height, toPhoto, w, h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const from = project(toPhoto, x + 0.5, y + 0.5);
      if (from.x < 0 || from.y < 0 || from.x > width || from.y > height) out[y * w + x] = paper;
    }
  return { grey: out, width: w, height: h, toPhoto };
}
