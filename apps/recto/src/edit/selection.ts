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

/** `box` moved so that the whole of it lies in `limit` (its left and top first if it is larger). */
export function keepWholeIn(box: Box, limit: Box): Box {
  const left = Math.max(limit.left, Math.min(box.left, limit.left + limit.width - box.width));
  const top = Math.max(limit.top, Math.min(box.top, limit.top + limit.height - box.height));
  return left === box.left && top === box.top ? box : { ...box, left, top };
}

/**
 * `resizeBox` kept in `limit`: the edges `handle` moves stop at its edges, a corner's box
 * shrinking about the corner it holds, so it keeps its ratio. An edge it does not move is left.
 */
function resizeWithin(
  start: Box,
  handle: Handle,
  dx: number,
  dy: number,
  limit: Box,
  keepAspect: boolean,
): Box {
  const box = resizeBox(start, handle, dx, dy, { keepAspect });
  const { sx, sy } = handleSides(handle);
  const room = (s: -1 | 0 | 1, from: number, size: number, low: number, high: number) =>
    s === 1 ? high - from : s === -1 ? from + size - low : Infinity;
  const maxW = room(sx, start.left, start.width, limit.left, limit.left + limit.width);
  const maxH = room(sy, start.top, start.height, limit.top, limit.top + limit.height);
  if (box.width <= maxW && box.height <= maxH) return box;
  const k = keepAspect ? Math.min(maxW / box.width, maxH / box.height) : 1;
  const width = keepAspect ? box.width * k : Math.min(box.width, maxW);
  const height = keepAspect ? box.height * k : Math.min(box.height, maxH);
  return {
    left: sx === -1 ? start.left + start.width - width : box.left,
    top: sy === -1 ? start.top + start.height - height : box.top,
    width,
    height,
  };
}

/**
 * The box `start` after `grip` was dragged by (dx, dy): its centre kept in `limit`, or the whole
 * of it kept in `within` (a shape, which the page would clip, DSN-128). A corner keeps the ratio
 * unless `free` (DSN-131).
 */
export function dragBox(
  start: Box,
  grip: Grip,
  dx: number,
  dy: number,
  limit?: Box,
  within?: Box,
  free = false,
): Box {
  if (grip === 'body') {
    const moved = moveBox(start, dx, dy);
    return within ? keepWholeIn(moved, within) : limit ? keepCentreIn(moved, limit) : moved;
  }
  const keepAspect = isCorner(grip) && !free;
  return within
    ? resizeWithin(start, grip, dx, dy, within, keepAspect)
    : resizeBox(start, grip, dx, dy, { keepAspect });
}

/** One press of a key that sizes: slow enough to hold it down. */
const KEY_STEP = 1.05;

/**
 * `box` a step larger (`way` 1) or smaller (-1) about its middle, its ratio kept: no smaller than
 * a press can take, and whole in `page`.
 */
export function sizeBox(box: Box, way: 1 | -1, page: Box): Box {
  const least = Math.min(1, MIN_GRIP / Math.max(box.width, box.height));
  const most = Math.min(page.width / box.width, page.height / box.height);
  const k = Math.min(most, Math.max(least, way === 1 ? KEY_STEP : 1 / KEY_STEP));
  const width = box.width * k;
  const height = box.height * k;
  return keepWholeIn(
    {
      left: box.left + (box.width - width) / 2,
      top: box.top + (box.height - height) / 2,
      width,
      height,
    },
    page,
  );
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
