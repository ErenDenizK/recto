/**
 * Where the text editor draws on a page: PDF user space, a paragraph's text space and the CSS
 * px of the shown page (`PageFrame`), for the targets, the caret, the selection and the
 * engine's preview of the edit. Rotated pages and turned lines are mapped, not assumed away.
 */
import type { CaretLine, TextRange } from '@pdf-editor/app-core/text-edit';
import { caretAt, fromTextSpace, selectionRects } from '@pdf-editor/app-core/text-edit';
import {
  type Box,
  displayRectToUser,
  type PageFrame,
  userPointToCss,
  userRectToCss,
} from '@pdf-editor/app-core/viewer';

import {
  barEnd,
  type Dock,
  EDGE,
  GAP_OUT,
  type Rect as StageRect,
  type Sys,
  snap,
} from '../design';
import { viewRotation } from '../lift/lift';

interface Point {
  readonly x: number;
  readonly y: number;
}
interface Direction {
  readonly direction: Point;
}
export interface UserRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** A point on the shown page (CSS px from its top-left) in user space. */
export function cssToUser(frame: PageFrame, p: Point): Point {
  const r = displayRectToUser(frame, {
    left: p.x / frame.scale,
    top: p.y / frame.scale,
    width: 0,
    height: 0,
  });
  return { x: r.x, y: r.y };
}

/** A user-space rect on the shown page, grown by `pad` CSS px a side. */
export function cssBox(frame: PageFrame, rect: UserRect, pad = 0): Box {
  const b = userRectToCss(frame, rect);
  return {
    left: b.left - pad,
    top: b.top - pad,
    width: b.width + 2 * pad,
    height: b.height + 2 * pad,
  };
}

/** A text-space point of a paragraph on the shown page. */
export function textToCss(frame: PageFrame, block: Direction, p: Point): Point {
  return userPointToCss(frame, fromTextSpace(block, p));
}

/** The caret at `offset`: a segment from below the baseline to above the line, CSS px. */
export function caretSegment(
  frame: PageFrame,
  block: Direction,
  lines: readonly CaretLine[],
  offset: number,
): { readonly from: Point; readonly to: Point } | undefined {
  const at = caretAt(lines, offset);
  const line = lines[at.line];
  if (!line) return undefined;
  return {
    from: textToCss(frame, block, { x: at.x, y: line.baseline - line.size * 0.25 }),
    to: textToCss(frame, block, { x: at.x, y: line.baseline + line.size * 0.9 }),
  };
}

/** The selection as one polygon per line (SVG `points`), CSS px. */
export function selectionPolygons(
  frame: PageFrame,
  block: Direction,
  lines: readonly CaretLine[],
  range: TextRange,
): string[] {
  return selectionRects(lines, range).map((r) =>
    [
      { x: r.x0, y: r.y0 },
      { x: r.x1, y: r.y0 },
      { x: r.x1, y: r.y1 },
      { x: r.x0, y: r.y1 },
    ]
      .map((p) => textToCss(frame, block, p))
      .map((p) => `${p.x.toFixed(2)},${p.y.toFixed(2)}`)
      .join(' '),
  );
}

/** The box (CSS px) holding every laid-out line, grown by `pad` a side. */
export function linesBox(
  frame: PageFrame,
  block: Direction,
  lines: readonly CaretLine[],
  pad = 0,
): Box | undefined {
  let left = Number.POSITIVE_INFINITY;
  let top = Number.POSITIVE_INFINITY;
  let right = Number.NEGATIVE_INFINITY;
  let bottom = Number.NEGATIVE_INFINITY;
  for (const line of lines) {
    const x0 = line.xs[0] ?? 0;
    const x1 = line.xs[line.xs.length - 1] ?? x0;
    for (const x of [x0, x1]) {
      for (const y of [line.baseline - line.size * 0.25, line.baseline + line.size * 0.9]) {
        const p = textToCss(frame, block, { x, y });
        left = Math.min(left, p.x);
        top = Math.min(top, p.y);
        right = Math.max(right, p.x);
        bottom = Math.max(bottom, p.y);
      }
    }
  }
  if (!Number.isFinite(left)) return undefined;
  return {
    left: left - pad,
    top: top - pad,
    width: right - left + 2 * pad,
    height: bottom - top + 2 * pad,
  };
}

/**
 * Where a bitmap of the user-space `clip` (the engine's preview) sits on the shown page: centred
 * on the clip's box. The engine draws it turned by the page's own /Rotate, so it is laid at that
 * size and turned by the view's rotation alone.
 */
export function bitmapPlace(
  frame: PageFrame,
  clip: UserRect,
): {
  readonly cx: number;
  readonly cy: number;
  readonly width: number;
  readonly height: number;
  readonly rotate: number;
} {
  const b = userRectToCss(frame, clip);
  const rotate = viewRotation(frame);
  // `b` is as shown: a quarter turn of the view swaps its sides.
  const quarter = rotate === 90 || rotate === 270;
  return {
    cx: b.left + b.width / 2,
    cy: b.top + b.height / 2,
    width: quarter ? b.height : b.width,
    height: quarter ? b.width : b.height,
    rotate,
  };
}

/**
 * Where the editor's piece (its one line and choices) sits on the stage: in the frame's bottom
 * band, where the page pill and a bottom rail already stand, so it covers no text the person is
 * working on whatever the page, the zoom or the window (DSN-109). On the page pill's line,
 * centred on the stage as the pages mode's selection bar is, and 8 clear of the pill and of a
 * side rail that reaches the band; a row up, 8 above the pill's line, where that line has no
 * room for it. Over a bottom rail it runs along the rail, centred on it, 8 above it (as a
 * flyout does). When the block being edited reaches the rows of that place (scrolled to the
 * window's foot), the piece stands 8 under the top bar instead, centred, away from where the
 * person works. A whole page's note speaks for no block (`anchor` null).
 */
export function piecePlace(
  s: Sys,
  anchor: StageRect | null,
  width: number,
  pill: StageRect,
  rail: { readonly rect: StageRect; readonly dock: Dock },
): StageRect {
  const h = s.T;
  const { rect: r, dock } = rail;
  const centred = (over: number, length: number) =>
    Math.max(EDGE, Math.min(snap(over + (length - width) / 2), s.W - EDGE - width));
  let place: StageRect;
  if (dock === 'bottom') {
    place = { x: centred(r.x, r.w), y: r.y - GAP_OUT - h, w: width, h };
  } else {
    // A side rail reaching down into the band narrows the line.
    const reaches = r.y + r.h > pill.y - GAP_OUT;
    const minX = dock === 'left' && reaches ? r.x + r.w + GAP_OUT : EDGE;
    const maxX = Math.min(
      pill.x - GAP_OUT - width,
      dock === 'right' && reaches ? r.x - GAP_OUT - width : Infinity,
    );
    const x = Math.min(centred(0, s.W), maxX);
    place =
      x >= minX
        ? { x, y: pill.y, w: width, h }
        : { x: centred(0, s.W), y: pill.y - GAP_OUT - h, w: width, h };
  }
  // The block reaches the place's rows: the person works there, whatever lies beside it.
  const near =
    anchor !== null &&
    anchor.y < place.y + place.h + GAP_OUT &&
    anchor.y + anchor.h > place.y - GAP_OUT;
  return near ? { x: centred(0, s.W), y: barEnd(s) + GAP_OUT, w: width, h } : place;
}

/**
 * Where the selection's pill sits on the stage (DSN-128): beside the selected thing, so what can
 * be done to it is where the eye already is. 8 below `anchor` (the thing's box with its
 * handles' reach), centred on it; 8 above it where the rows below belong to the bottom pills;
 * where neither fits (a thing as tall as the window), on the lowest free row, over it. Kept in
 * the free part of the stage: under the top bar, above the page pill's line and a bottom rail,
 * clear of a side rail by 8 and of the stage's edges by 16. Whole px, so a pill following a
 * drag does not step on the u grid.
 */
export function besidePlace(
  s: Sys,
  anchor: StageRect,
  width: number,
  pill: StageRect,
  rail: { readonly rect: StageRect; readonly dock: Dock },
): StageRect {
  const h = s.T;
  const { rect: r, dock } = rail;
  const top = barEnd(s) + GAP_OUT;
  const bottom = (dock === 'bottom' ? Math.min(pill.y, r.y) : pill.y) - GAP_OUT;
  const left = dock === 'left' ? r.x + r.w + GAP_OUT : EDGE;
  const right = dock === 'right' ? r.x - GAP_OUT : s.W - EDGE;
  const x = Math.max(left, Math.min(anchor.x + (anchor.w - width) / 2, right - width));
  const below = anchor.y + anchor.h + GAP_OUT;
  const above = anchor.y - GAP_OUT - h;
  const y =
    below >= top && below + h <= bottom
      ? below
      : above >= top && above + h <= bottom
        ? above
        : Math.max(top, Math.min(below, bottom - h));
  return { x: Math.round(x), y: Math.round(y), w: width, h };
}
