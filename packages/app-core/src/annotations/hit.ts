/**
 * Which mark a tap is on, and the change a drag of its box makes (DSN-116). `markAt` is the
 * topmost of `marks` under a user-space point, as a reader draws them (the last in /Annots
 * order is on top). An ink is under the point where a
 * stroke passes within `reach` of it, its own width counted, and a line (or an arrow) likewise
 * along its two ends, so the empty paper its /Rect spans beside a slanted line does not take a
 * tap; a box-shaped mark (a picture, a text box, a stamp, a rectangle or an ellipse) where its
 * /Rect, grown by `reach`, holds it, and a text mark where one of its rows does. `reach` is the finger's or
 * the mouse's slop in points (the interface turns CSS px into points).
 */
import type { Rect } from '@pdf-editor/document-model';
import type { Annotation, InkAnnotation, ShapeAnnotation } from '@pdf-editor/engine';

import type { Point } from '../ink/ink';
import { isTextMarkup, resizeAnnotation, translateAnnotation } from './geometry';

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

function onLine(line: ShapeAnnotation, p: Point, reach: number): boolean {
  const [a, b] = line.vertices ?? [];
  if (!a || !b) return onRect(line, p, reach);
  return toSegment(p, a, b) <= reach + line.strokeWidth / 2;
}

function onRect({ rect: r }: Pick<Annotation, 'rect'>, p: Point, reach: number): boolean {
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
    const on =
      mark.kind === 'ink'
        ? onInk(mark, p, reach)
        : mark.kind === 'line'
          ? onLine(mark, p, reach)
          : isTextMarkup(mark)
            ? mark.quads.some((rect) => onRect({ rect }, p, reach))
            : onRect(mark, p, reach);
    if (on) return mark;
  }
  return undefined;
}

/**
 * The topmost shape of `marks` whose drawn line passes within `reach` of `p` (DSN-131): a line
 * along its length, a rectangle or an ellipse on its outline and not in the paper it encloses, so
 * the shapes tool takes what is drawn and still draws inside it.
 */
export function shapeLineAt<T extends Annotation>(
  marks: readonly T[],
  p: Point,
  reach: number,
): T | undefined {
  return marks.findLast((mark) => {
    if (mark.kind === 'line') return onLine(mark, p, reach);
    if (mark.kind !== 'square' && mark.kind !== 'circle') return false;
    if (!onRect(mark, p, reach)) return false;
    const r = mark.rect;
    const within = reach + mark.strokeWidth;
    if (mark.kind === 'square') {
      return (
        p.x <= r.x + within ||
        p.x >= r.x + r.width - within ||
        p.y <= r.y + within ||
        p.y >= r.y + r.height - within
      );
    }
    // How far out p lies along its ray from the centre: 1 on the ellipse.
    const rx = Math.max(r.width / 2, 1e-3);
    const ry = Math.max(r.height / 2, 1e-3);
    const x = p.x - (r.x + rx);
    const y = p.y - (r.y + ry);
    const out = Math.hypot(x / rx, y / ry);
    if (out === 0) return Math.min(rx, ry) <= within;
    const from = Math.hypot(x, y);
    return Math.abs(from - from / out) <= within;
  });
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
