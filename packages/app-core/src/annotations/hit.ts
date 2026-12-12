/**
 * Which mark a tap is on, and the change a drag of its box makes (DSN-116). `markAt` is the
 * topmost of `marks` under a user-space point, as a reader draws them (the last in /Annots
 * order is on top). An ink is under the point where a
 * stroke passes within `reach` of it, its own width counted; a box-shaped mark (a picture, a
 * text box, a stamp) where its /Rect, grown by `reach`, holds it. `reach` is the finger's or
 * the mouse's slop in points (the interface turns CSS px into points).
 */
import type { Rect } from '@pdf-editor/document-model';
import type { Annotation, InkAnnotation } from '@pdf-editor/engine';

import type { Point } from '../ink/ink';
import { resizeAnnotation, translateAnnotation } from './geometry';

/** The distance from `p` to the segment `a`–`b`. */
function toSegment(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const length = dx * dx + dy * dy;
  const t =
    length === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / length));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

function onInk(ink: InkAnnotation, p: Point, reach: number): boolean {
  return ink.paths.some((path, i) =>
    path.some((point, j) => {
      const half = (ink.widths?.[i]?.[j] ?? ink.strokeWidth) / 2;
      const next = path[j + 1] ?? point;
      return toSegment(p, point, next) <= reach + half;
    }),
  );
}

function onRect(a: Annotation, p: Point, reach: number): boolean {
  const r = a.rect;
  return (
    p.x >= r.x - reach &&
    p.x <= r.x + r.width + reach &&
    p.y >= r.y - reach &&
    p.y <= r.y + r.height + reach
  );
}

/** The topmost of `marks` under `p`, or undefined. */
export function markAt<T extends Annotation>(
  marks: readonly T[],
  p: Point,
  reach: number,
): T | undefined {
  for (let i = marks.length - 1; i >= 0; i--) {
    const mark = marks[i] as T;
    if (mark.kind === 'ink' ? onInk(mark, p, reach) : onRect(mark, p, reach)) return mark;
  }
  return undefined;
}

const same = (a: number, b: number) => Math.abs(a - b) < 0.01;
const q = (v: number) => Math.round(v * 100) / 100;

/**
 * `a` moved or sized so that its /Rect becomes `to` (user space): the same size moves it, another
 * scales its geometry, and an ink's line with it (a smaller stroke is a finer one, as a
 * signature's is).
 */
export function transformMark(a: Annotation, to: Rect): Annotation {
  const from = a.rect;
  if (same(to.width, from.width) && same(to.height, from.height)) {
    return translateAnnotation(a, to.x - from.x, to.y - from.y);
  }
  const resized = resizeAnnotation(a, from, to);
  if (resized.kind !== 'ink' || from.width <= 0 || from.height <= 0) return resized;
  const line = Math.sqrt((to.width / from.width) * (to.height / from.height));
  return {
    ...resized,
    strokeWidth: Math.max(0.01, q(resized.strokeWidth * line)),
    ...(resized.widths
      ? { widths: resized.widths.map((w) => w.map((v) => Math.max(0.01, q(v * line)))) }
      : {}),
  };
}
