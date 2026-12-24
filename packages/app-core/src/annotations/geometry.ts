/**
 * Annotation geometry on top of the viewer's page frame (`viewer/geometry.ts` is the one place
 * where rotation and the CropBox origin are applied). Annotations are written in absolute,
 * unrotated PDF user space and displayed rotated; pointer positions arrive in CSS pixels of the
 * displayed page.
 *
 * Ported from the old app's `annotations/geometry.ts`, with the resize of a selection by its
 * handles (`resizeBox`, `resizedByHandle`) from `AnnotationLayer.tsx`.
 */
import type { Rect } from '@pdf-editor/document-model';
import type { Annotation, MarkupAnnotation } from '@pdf-editor/engine';

import { cssPointToUser, roundRect, userToCss } from '../ink/commit';
import { boundsOf, type Point, snapAngle } from '../ink/ink';
import { type Box, displayRectToUser, type PageFrame, userRectToCss } from '../viewer/geometry';

/** A CSS-pixel box on the displayed page → a user-space rect. */
export function cssBoxToUser(frame: PageFrame, box: Box): Rect {
  const s = frame.scale;
  return displayRectToUser(frame, {
    left: box.left / s,
    top: box.top / s,
    width: box.width / s,
    height: box.height / s,
  });
}

/** A user-space rect → its CSS-pixel box on the displayed page. */
export function rectToCss(frame: PageFrame, r: Rect): Box {
  return userRectToCss(frame, r);
}

/** Box spanned by two CSS points (any order). */
export function boxFromPoints(a: Point, b: Point): Box {
  return {
    left: Math.min(a.x, b.x),
    top: Math.min(a.y, b.y),
    width: Math.abs(b.x - a.x),
    height: Math.abs(b.y - a.y),
  };
}

/** Rect spanned by two user points (any order). */
export function rectFromPoints(a: Point, b: Point): Rect {
  return {
    x: Math.min(a.x, b.x),
    y: Math.min(a.y, b.y),
    width: Math.abs(b.x - a.x),
    height: Math.abs(b.y - a.y),
  };
}

/** Marks over text (a file may hold squiggly and redaction marks too; the app makes neither). */
export function isTextMarkup(a: Annotation): a is MarkupAnnotation {
  return (
    a.kind === 'highlight' ||
    a.kind === 'underline' ||
    a.kind === 'strikeout' ||
    a.kind === 'squiggly' ||
    a.kind === 'redact'
  );
}

/** Whether an annotation's geometry can be moved with a drag. */
export function canMove(a: Annotation): boolean {
  return a.kind !== 'link' && !isTextMarkup(a);
}

/** Whether an annotation can be resized by its box's handles. */
export function canResize(a: Annotation): boolean {
  return (
    a.kind === 'square' ||
    a.kind === 'circle' ||
    a.kind === 'free-text' ||
    a.kind === 'stamp' ||
    a.kind === 'ink'
  );
}

/** The rect an annotation occupies, derived from its geometry when it has one. */
export function geometryRect(a: Annotation): Rect {
  switch (a.kind) {
    case 'ink':
      return a.paths.length > 0 ? boundsOf(a.paths, a.strokeWidth / 2 + 1) : a.rect;
    case 'line':
    case 'polygon':
    case 'polyline':
      return a.vertices && a.vertices.length > 0
        ? boundsOf([a.vertices], a.strokeWidth / 2 + (a.kind === 'line' ? 6 : 1))
        : a.rect;
    default:
      return a.rect;
  }
}

/**
 * Where the renderer draws a note (/Text) icon, as a user-space rect. Our notes carry
 * NoRotate: on a page with an intrinsic /Rotate, PDFium keeps the /Rect's upper-left corner
 * (x1, y2) fixed and draws the icon upright from there, `width` × `height` in display space
 * extending right and down. The app's own view rotation is not countered: the renderer turns
 * the icon with the page, so the frame's view part applies as usual. Pure translation of
 * `rect` for a given /Rotate, so moving the /Rect by a delta moves the icon by the same delta.
 */
export function noteIconRect(frame: PageFrame, rect: Rect): Rect {
  const { x, y, width: w, height: h } = rect;
  switch (frame.intrinsicRotation ?? 0) {
    case 90:
      // Display right is user +y, display down is user +x.
      return { x, y: y + h, width: h, height: w };
    case 180:
      // Display right is user -x, display down is user +y.
      return { x: x - w, y: y + h, width: w, height: h };
    case 270:
      // Display right is user -y, display down is user -x.
      return { x: x - h, y: y + h - w, width: h, height: w };
    default:
      return rect;
  }
}

/** The inverse of `noteIconRect`: the /Rect whose icon is drawn over `icon` (user space). */
export function noteRectForIcon(frame: PageFrame, icon: Rect): Rect {
  const { x, y, width: w, height: h } = icon;
  switch (frame.intrinsicRotation ?? 0) {
    case 90:
      return { x, y: y - w, width: h, height: w };
    case 180:
      return { x: x + w, y: y - h, width: w, height: h };
    case 270:
      return { x: x + w, y: y + h - w, width: h, height: w };
    default:
      return icon;
  }
}

/**
 * The user-space rect an annotation occupies on screen: what its hit target, selection,
 * handles and anchored popovers use. Notes are where their icon is drawn (`noteIconRect`);
 * everything else is its geometry.
 */
export function displayRect(frame: PageFrame, a: Annotation): Rect {
  return a.kind === 'text' ? noteIconRect(frame, a.rect) : geometryRect(a);
}

/** The annotation with its geometry mapped by an affine user-space map `f`. */
function mapGeometry(a: Annotation, f: (p: Point) => Point, rect: Rect): Annotation {
  switch (a.kind) {
    case 'ink':
      return { ...a, paths: a.paths.map((path) => path.map(f)), rect: roundRect(rect) };
    case 'line':
    case 'polygon':
    case 'polyline':
      return {
        ...a,
        rect: roundRect(rect),
        ...(a.vertices ? { vertices: a.vertices.map(f) } : {}),
      };
    case 'highlight':
    case 'underline':
    case 'strikeout':
    case 'squiggly':
    case 'redact':
      return {
        ...a,
        rect: roundRect(rect),
        quads: a.quads.map((q) => {
          const p = f({ x: q.x, y: q.y });
          const r = f({ x: q.x + q.width, y: q.y + q.height });
          return rectFromPoints(p, r);
        }),
      };
    default:
      return { ...a, rect: roundRect(rect) };
  }
}

/** Moves an annotation by a user-space delta. */
export function translateAnnotation(a: Annotation, dx: number, dy: number): Annotation {
  const r = a.rect;
  const q = (v: number) => Math.round(v * 100) / 100;
  return mapGeometry(a, (p) => ({ x: q(p.x + dx), y: q(p.y + dy) }), {
    x: r.x + dx,
    y: r.y + dy,
    width: r.width,
    height: r.height,
  });
}

/** Scales an annotation so that its rect `from` becomes `to` (both user space). */
export function resizeAnnotation(a: Annotation, from: Rect, to: Rect): Annotation {
  const sx = from.width > 0 ? to.width / from.width : 1;
  const sy = from.height > 0 ? to.height / from.height : 1;
  const q = (v: number) => Math.round(v * 100) / 100;
  const f = (p: Point) => ({ x: q(to.x + (p.x - from.x) * sx), y: q(to.y + (p.y - from.y) * sy) });
  const r = a.rect;
  const p0 = f({ x: r.x, y: r.y });
  const p1 = f({ x: r.x + r.width, y: r.y + r.height });
  return mapGeometry(a, f, rectFromPoints(p0, p1));
}

/**
 * Moves an annotation so that what is drawn follows a pointer drag from CSS point `from` to
 * `to`. A note's /Rect is recovered from its dragged icon box (`noteRectForIcon`).
 */
export function dragAnnotation(
  frame: PageFrame,
  a: Annotation,
  from: Point,
  to: Point,
): Annotation {
  if (a.kind === 'text') {
    const icon = rectToCss(frame, noteIconRect(frame, a.rect));
    const moved = { ...icon, left: icon.left + to.x - from.x, top: icon.top + to.y - from.y };
    return { ...a, rect: roundRect(noteRectForIcon(frame, cssBoxToUser(frame, moved))) };
  }
  const p0 = cssPointToUser(frame, from);
  const p1 = cssPointToUser(frame, to);
  return translateAnnotation(a, p1.x - p0.x, p1.y - p0.y);
}

/** A selection handle: the box's corners and sides, or a line's two ends. */
export type Handle = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w' | 'start' | 'end';

/**
 * The box with `handle` dragged by (dx, dy) CSS px: at least 4 px a side, the opposite corner
 * or side staying put, and the box's aspect kept when `keepAspect`.
 */
export function resizeBox(
  box: Box,
  handle: Handle,
  dx: number,
  dy: number,
  keepAspect: boolean,
): Box {
  let left = box.left;
  let top = box.top;
  let right = box.left + box.width;
  let bottom = box.top + box.height;
  if (handle.includes('w')) left += dx;
  if (handle.includes('e')) right += dx;
  if (handle.startsWith('n')) top += dy;
  if (handle.startsWith('s')) bottom += dy;
  let width = Math.max(4, right - left);
  let height = Math.max(4, bottom - top);
  if (keepAspect && box.width > 0 && box.height > 0) {
    const ratio = box.height / box.width;
    if (handle === 'n' || handle === 's') width = height / ratio;
    else height = width * ratio;
  }
  if (handle.includes('w')) left = right - width;
  if (handle.startsWith('n')) top = bottom - height;
  return { left, top, width, height };
}

/**
 * The annotation after its `handle` was dragged from CSS point `start` to `current`, or
 * undefined when it moved less than half a pixel. A line's end handles move that end (Shift
 * snaps it to 45°); any other handle resizes the geometry's box, keeping the aspect with Shift
 * and always for a stamp.
 */
export function resizedByHandle(
  frame: PageFrame,
  a: Annotation,
  handle: Handle,
  start: Point,
  current: Point,
  shift: boolean,
): Annotation | undefined {
  const dx = current.x - start.x;
  const dy = current.y - start.y;
  if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) return undefined;
  if (a.kind === 'line' && a.vertices?.length === 2 && (handle === 'start' || handle === 'end')) {
    const [v0, v1] = a.vertices as [Point, Point];
    const moving = handle === 'start' ? v0 : v1;
    const fixed = handle === 'start' ? v1 : v0;
    const fixedCss = userToCss(frame, fixed);
    const css = userToCss(frame, moving);
    let next: Point = { x: css.x + dx, y: css.y + dy };
    if (shift) next = snapAngle(fixedCss, next);
    const user = cssPointToUser(frame, next);
    const vertices = handle === 'start' ? [user, fixed] : [fixed, user];
    return { ...a, vertices, rect: roundRect(boundsOf([vertices], a.strokeWidth / 2 + 6)) };
  }
  const from = geometryRect(a);
  const box = rectToCss(frame, from);
  const next = resizeBox(box, handle, dx, dy, shift || a.kind === 'stamp');
  return resizeAnnotation(a, from, cssBoxToUser(frame, next));
}

/** The kind as the interface names it: arrows are lines with an arrow end. */
export type DisplayKind = Annotation['kind'] | 'arrow' | 'signature';

export function displayKind(a: Annotation): DisplayKind {
  if (a.kind === 'line' && a.lineEndings?.end !== undefined && a.lineEndings.end !== 'none') {
    return 'arrow';
  }
  return a.kind;
}
