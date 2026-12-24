/**
 * What a shape looks like on the shown page (DSN-117), drawn the way the engine writes its
 * appearance, so the live shape and the committed one are the same pixels. Read from the
 * appearance streams the engine generates:
 *
 * - **Rectangle and ellipse** (/Square, /Circle): stroked inside their /Rect, the path inset by
 *   half the width, so the dragged box is the shape's outer edge.
 * - **Line** (/Line): a stroke between its two ends, butt caps.
 * - **Arrow** (/Line, /LE OpenArrow at its end): the line, and one open head at the end whose
 *   two wings are 9 widths long, 30° either side of the line, joined at the tip (miter).
 *
 * Each is drawn from the annotation itself (a draft or one the page lists), its geometry in
 * user space mapped to CSS px of the page through the page frame.
 */
import { lineRect, rectToCss } from '@pdf-editor/app-core/annotations';
import { cssPointToUser, userToCss } from '@pdf-editor/app-core/ink';
import type { Box, PageFrame } from '@pdf-editor/app-core/viewer';
import type { Annotation, NewAnnotation, ShapeAnnotation } from '@pdf-editor/engine';

export interface Point {
  readonly x: number;
  readonly y: number;
}

/** An open arrow's wing, in line widths. */
export const HEAD_LENGTH = 9;
/** An open arrow's wing, from the line: 30°. */
export const HEAD_ANGLE = Math.PI / 6;

/** The two wing ends of an open arrow at `end` of a line from `start`, `width` wide. */
export function arrowWings(start: Point, end: Point, width: number): readonly [Point, Point] {
  const angle = Math.atan2(end.y - start.y, end.x - start.x);
  const length = HEAD_LENGTH * width;
  const wing = (side: number): Point => ({
    x: end.x - length * Math.cos(angle + side * HEAD_ANGLE),
    y: end.y - length * Math.sin(angle + side * HEAD_ANGLE),
  });
  return [wing(1), wing(-1)];
}

/** A shape on the shown page: its stroke's centre line, CSS px, and its width. */
export type Outline =
  | { readonly kind: 'rectangle'; readonly box: Box; readonly width: number }
  | { readonly kind: 'ellipse'; readonly box: Box; readonly width: number }
  | {
      readonly kind: 'line';
      readonly paths: readonly (readonly Point[])[];
      readonly width: number;
    };

/** A rectangle, an ellipse, a line or an arrow, made or listed. */
type Shape = Pick<ShapeAnnotation, 'kind' | 'rect' | 'strokeWidth' | 'vertices' | 'lineEndings'>;

/** Whether `a` is a shape this module draws. */
export const isShape = <T extends NewAnnotation | Annotation>(a: T): a is T & Shape =>
  a.kind === 'square' || a.kind === 'circle' || a.kind === 'line';

/** The outline of `a` on the page shown in `frame`. */
export function outlineOf(frame: PageFrame, a: Shape): Outline {
  const width = a.strokeWidth * frame.scale;
  if (a.kind === 'line') {
    const [start, end] = a.vertices ?? [];
    if (!start || !end) return { kind: 'line', paths: [], width };
    const css = (p: Point) => userToCss(frame, p);
    const paths: Point[][] = [[css(start), css(end)]];
    if (a.lineEndings?.end === 'open-arrow') {
      const [left, right] = arrowWings(start, end, a.strokeWidth);
      paths.push([css(left), css(end), css(right)]);
    }
    return { kind: 'line', paths, width };
  }
  const half = a.strokeWidth / 2;
  const r = a.rect;
  const inset = {
    x: r.x + half,
    y: r.y + half,
    width: Math.max(0, r.width - a.strokeWidth),
    height: Math.max(0, r.height - a.strokeWidth),
  };
  const box = rectToCss(frame, inset);
  return a.kind === 'square' ? { kind: 'rectangle', box, width } : { kind: 'ellipse', box, width };
}

/** An outline as one line of numbers (CSS px, two decimals), for the end-to-end checks. */
export function outlineText(o: Outline): string {
  const q = (v: number) => v.toFixed(2);
  if (o.kind === 'line') {
    return `line ${o.paths.map((path) => path.map((p) => `${q(p.x)},${q(p.y)}`).join(' ')).join(' | ')}`;
  }
  return `${o.kind} ${[o.box.left, o.box.top, o.box.width, o.box.height].map(q).join(' ')}`;
}

/** A line's two ends on the shown page, CSS px; undefined for any other mark. */
export function lineEnds(frame: PageFrame, a: Annotation): readonly [Point, Point] | undefined {
  const [start, end] = a.kind === 'line' ? (a.vertices ?? []) : [];
  return start && end ? [userToCss(frame, start), userToCss(frame, end)] : undefined;
}

/**
 * `a`, a line, with its ends at `ends` (CSS px of the shown page) and its /Rect following them
 * as a drawn line's does (DSN-122); any other mark as it is.
 */
export function withEnds(
  frame: PageFrame,
  a: Annotation,
  ends: readonly [Point, Point],
): Annotation {
  if (a.kind !== 'line') return a;
  const vertices = ends.map((p) => cssPointToUser(frame, p));
  return { ...a, vertices, rect: lineRect(vertices, a.strokeWidth) };
}
