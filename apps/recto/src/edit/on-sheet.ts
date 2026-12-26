/**
 * Where the text editor draws on a page: PDF user space, a paragraph's text space and the CSS
 * px of the shown page (`PageFrame`), for the targets, the caret, the selection and the
 * engine's preview of the edit. Rotated pages and turned lines are mapped, not assumed away.
 * Free of the large screen's glass, so the phone uses it too (DSN-178).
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

/** What an open paragraph covers, CSS px: its own box, and all that its text has grown over. */
export function openBox(
  frame: PageFrame,
  block: Direction & { readonly box: UserRect },
  lines: readonly CaretLine[],
  pad: number,
): Box {
  const own = cssBox(frame, block.box, pad);
  const now = linesBox(frame, block, lines, pad) ?? own;
  const left = Math.min(now.left, own.left);
  const top = Math.min(now.top, own.top);
  return {
    left,
    top,
    width: Math.max(now.left + now.width, own.left + own.width) - left,
    height: Math.max(now.top + now.height, own.top + own.height) - top,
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
