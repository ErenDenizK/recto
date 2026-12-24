/**
 * What a lasso takes (DSN-131): the closed polygon of the drawn points, the last joining the
 * first, against each mark's own shape. A mark is taken, whole, when it touches the region: a
 * point of it lies inside (even-odd), or a part of it crosses the edge. An ink is its paths, a
 * line its two ends, a rectangle its edges, an ellipse a ring of points, a text mark its rows,
 * anything else its box;
 * so a loop drawn inside a large empty rectangle does not take the rectangle. All of it runs in
 * page user space, so zoom and rotation do not change the result.
 *
 * Ported from the old app's `annotations/lasso/geometry.ts`; there an ink was taken path by path,
 * here every stroke is a mark of its own.
 */
import type { Rect } from '@pdf-editor/document-model';
import type { Annotation } from '@pdf-editor/engine';

import { boundsOf, type Point } from '../ink/ink';
import { isTextMarkup } from './geometry';

/** Points sampled on an ellipse. */
const ELLIPSE_SAMPLES = 32;

/** True when `p` lies inside `polygon` (even-odd rule; the edge counts as either side). */
export function pointInPolygon(p: Point, polygon: readonly Point[]): boolean {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const a = polygon[i] as Point;
    const b = polygon[j] as Point;
    if (a.y > p.y !== b.y > p.y && p.x < a.x + ((p.y - a.y) * (b.x - a.x)) / (b.y - a.y)) {
      inside = !inside;
    }
  }
  return inside;
}

/** Twice the signed area of the triangle a, b, c. */
const cross = (a: Point, b: Point, c: Point) =>
  (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);

/** Whether `p`, on the line a-b, lies between them. */
const between = (a: Point, b: Point, p: Point) =>
  Math.min(a.x, b.x) <= p.x &&
  p.x <= Math.max(a.x, b.x) &&
  Math.min(a.y, b.y) <= p.y &&
  p.y <= Math.max(a.y, b.y);

/** Whether the segments a-b and c-d share a point. */
export function segmentsIntersect(a: Point, b: Point, c: Point, d: Point): boolean {
  const d1 = cross(c, d, a);
  const d2 = cross(c, d, b);
  const d3 = cross(a, b, c);
  const d4 = cross(a, b, d);
  if (d1 * d2 < 0 && d3 * d4 < 0) return true;
  return (
    (d1 === 0 && between(c, d, a)) ||
    (d2 === 0 && between(c, d, b)) ||
    (d3 === 0 && between(a, b, c)) ||
    (d4 === 0 && between(a, b, d))
  );
}

const overlaps = (a: Rect, b: Rect) =>
  a.x <= b.x + b.width && b.x <= a.x + a.width && a.y <= b.y + b.height && b.y <= a.y + a.height;

function touches(path: readonly Point[], polygon: readonly Point[], bounds: Rect): boolean {
  if (path.length === 0 || !overlaps(boundsOf([path]), bounds)) return false;
  if (path.some((p) => pointInPolygon(p, polygon))) return true;
  return path.some((b, i) => {
    const a = path[i - 1];
    if (!a || !overlaps(boundsOf([[a, b]]), bounds)) return false;
    return polygon.some((d, k) =>
      segmentsIntersect(a, b, polygon[(k || polygon.length) - 1] as Point, d),
    );
  });
}

function rectOutline(r: Rect): Point[] {
  const x1 = r.x + r.width;
  const y1 = r.y + r.height;
  return [
    { x: r.x, y: r.y },
    { x: x1, y: r.y },
    { x: x1, y: y1 },
    { x: r.x, y: y1 },
    { x: r.x, y: r.y },
  ];
}

function ellipseOutline(r: Rect): Point[] {
  return Array.from({ length: ELLIPSE_SAMPLES + 1 }, (_, i) => {
    const t = ((i % ELLIPSE_SAMPLES) / ELLIPSE_SAMPLES) * 2 * Math.PI;
    return {
      x: r.x + (r.width / 2) * (1 + Math.cos(t)),
      y: r.y + (r.height / 2) * (1 + Math.sin(t)),
    };
  });
}

/** A text mark's rows; any other mark's box. */
const boxesOf = (a: Annotation): readonly Rect[] => (isTextMarkup(a) ? a.quads : [a.rect]);

function outlines(a: Annotation): readonly (readonly Point[])[] {
  if (a.kind === 'ink') return a.paths;
  if (a.kind === 'line' && a.vertices) return [a.vertices];
  if (a.kind === 'circle') return [ellipseOutline(a.rect)];
  return boxesOf(a).map(rectOutline);
}

/** The marks of `marks` the lasso `polygon` (user space) takes, in their order. */
export function lassoed<T extends Annotation>(marks: readonly T[], polygon: readonly Point[]): T[] {
  if (polygon.length < 3) return [];
  const bounds = boundsOf([polygon]);
  return marks.filter((a) => {
    if (outlines(a).some((path) => touches(path, polygon, bounds))) return true;
    // Text and pictures are full, not outlines: a loop drawn within one takes it.
    const full = a.kind === 'free-text' || a.kind === 'stamp' || isTextMarkup(a);
    return full && boxesOf(a).some((box) => pointInPolygon(polygon[0] as Point, rectOutline(box)));
  });
}
