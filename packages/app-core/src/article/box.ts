/** Rectangles of a displayed page as the article's rules compare them: edges in points, y down. */
import type { PageBox } from './types';

export interface Edges {
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
}

export const edges = (box: PageBox): Edges => ({
  x0: box.left,
  y0: box.top,
  x1: box.left + box.width,
  y1: box.top + box.height,
});

export const pageBox = (e: Edges): PageBox => ({
  left: e.x0,
  top: e.y0,
  width: e.x1 - e.x0,
  height: e.y1 - e.y0,
});

export const area = (e: Edges): number => Math.max(0, e.x1 - e.x0) * Math.max(0, e.y1 - e.y0);

export const grown = (e: Edges, by: number): Edges => ({
  x0: e.x0 - by,
  y0: e.y0 - by,
  x1: e.x1 + by,
  y1: e.y1 + by,
});

export const union = (a: Edges, b: Edges): Edges => ({
  x0: Math.min(a.x0, b.x0),
  y0: Math.min(a.y0, b.y0),
  x1: Math.max(a.x1, b.x1),
  y1: Math.max(a.y1, b.y1),
});

/** How far two boxes share a stretch across the page; negative: the gap between them. */
export const overlapX = (a: Edges, b: Edges): number => Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0);
/** How far they share a stretch down the page; negative: the gap between them. */
export const overlapY = (a: Edges, b: Edges): number => Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0);

/** How far apart they stand; 0 when they touch. */
export const gapTo = (a: Edges, b: Edges): number => Math.max(0, -overlapX(a, b), -overlapY(a, b));

export const shared = (a: Edges, b: Edges): number =>
  Math.max(0, overlapX(a, b)) * Math.max(0, overlapY(a, b));

/** The part of `b` that lies in `a`, 0 to 1. */
export const covered = (a: Edges, b: Edges): number => shared(a, b) / Math.max(1e-6, area(b));
