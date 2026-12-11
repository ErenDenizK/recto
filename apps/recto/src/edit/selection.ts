/**
 * The selection box's drag maths (DSN-112), apart from the pointer: what a drag of the body or
 * of a handle makes of the box it started from, in CSS px of the page. A corner keeps the box's
 * ratio; a side stretches it; the body moves it, its centre kept on the page (`limit`), so a
 * drag never loses what it moves off the sheet. The handles' own maths is the image core's
 * (`handles.ts`); nothing here knows what the box selects.
 */
import { type Handle, handleSides, moveBox, resizeBox } from '@pdf-editor/app-core/images';
import type { Box } from '@pdf-editor/app-core/viewer';

/** What a press grabbed: the body, or one of the eight handles. */
export type Grip = 'body' | Handle;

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
