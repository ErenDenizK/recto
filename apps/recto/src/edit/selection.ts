/**
 * The selection box's drag maths (DSN-112), apart from the pointer: what a drag of the body or
 * of a handle makes of the box it started from, in CSS px of the page. A corner keeps the box's
 * ratio; a side stretches it; the body moves it, its centre kept on the page (`limit`), so a
 * drag never loses what it moves off the sheet. The handles' own maths is the image core's
 * (`handles.ts`); nothing here knows what the box selects.
 */
import { cssBoxToUser } from '@pdf-editor/app-core/annotations';
import { type Handle, handleSides, moveBox, resizeBox } from '@pdf-editor/app-core/images';
import type { Box, PageFrame } from '@pdf-editor/app-core/viewer';

/** What a press grabbed: the body, or one of the eight handles. */
export type Grip = 'body' | Handle;

/**
 * How far a box moved from `from` to `to`, in user space, rounded as the engine keeps it: a
 * nudge is written as this offset (`useMove`).
 */
export function userOffset(frame: PageFrame, from: Box, to: Box): { x: number; y: number } {
  const a = cssBoxToUser(frame, from);
  const b = cssBoxToUser(frame, to);
  const q = (v: number) => Math.round(v * 1000) / 1000;
  return { x: q(b.x - a.x), y: q(b.y - a.y) };
}

/** Whether a handle is a corner (it keeps the ratio). */
export function isCorner(handle: Handle): boolean {
  const { sx, sy } = handleSides(handle);
  return sx !== 0 && sy !== 0;
}

/** `box` moved so that its centre lies in `limit` (unchanged when it already does). */
export function keepCentreIn(box: Box, limit: Box): Box {
  const cx = box.left + box.width / 2;
  const cy = box.top + box.height / 2;
  const x = Math.min(Math.max(cx, limit.left), limit.left + limit.width);
  const y = Math.min(Math.max(cy, limit.top), limit.top + limit.height);
  return x === cx && y === cy ? box : moveBox(box, x - cx, y - cy);
}

/** The box `start` after `grip` was dragged by (dx, dy). */
export function dragBox(start: Box, grip: Grip, dx: number, dy: number, limit?: Box): Box {
  if (grip === 'body') {
    const moved = moveBox(start, dx, dy);
    return limit ? keepCentreIn(moved, limit) : moved;
  }
  return resizeBox(start, grip, dx, dy, { keepAspect: isCorner(grip) });
}

/** The least a thing on the page is wide and high to a press, CSS px (DSN-120). */
export const MIN_GRIP = 24;

/**
 * Where a press takes a thing `box` large, laid over it (its own px): the box itself, widened
 * about its centre to at least `MIN_GRIP` each way, so a thin picture or stroke can be taken
 * without its look or its size changing.
 */
export function gripArea(box: { readonly width: number; readonly height: number }) {
  const x = box.width < MIN_GRIP ? (box.width - MIN_GRIP) / 2 : 0;
  const y = box.height < MIN_GRIP ? (box.height - MIN_GRIP) / 2 : 0;
  return { left: x, top: y, right: x, bottom: y };
}
