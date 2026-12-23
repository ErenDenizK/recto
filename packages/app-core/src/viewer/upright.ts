/**
 * Upright here (DSN-159): the one notion of how what a person puts on a page stands on it. The
 * page they see is turned by its own /Rotate, by the app, or by both, and what they put down
 * reads upright to them at that turn, their *turn* (`PageFrame.rotation`, never the /Rotate
 * alone). In the page's user space it is then turned back by as much, and stays so: it is the
 * page's from then on and turns with it.
 *
 * A box *as read* is the box as whoever reads its content upright sees it: its first corner is
 * the top left, its width runs along the lines. On a quarter turn that width is the /Rect's
 * height.
 */
import type { Rect, Rotation, Size } from '@pdf-editor/document-model';

import type { PageFrame } from './geometry';

interface Point {
  readonly x: number;
  readonly y: number;
}

/** `size` with its sides swapped on a quarter turn: from user space to as read, and back. */
export function readSize({ width, height }: Size, turn: Rotation): Size {
  return turn === 90 || turn === 270 ? { width: height, height: width } : { width, height };
}

/** The point `u` right and `v` down from the first corner of the box as read, in user space. */
export function readPoint(rect: Rect, turn: Rotation, u: number, v: number): Point {
  switch (turn) {
    case 90:
      return { x: rect.x + v, y: rect.y + u };
    case 180:
      return { x: rect.x + rect.width - u, y: rect.y + v };
    case 270:
      return { x: rect.x + rect.width - v, y: rect.y + rect.height - u };
    default:
      return { x: rect.x + u, y: rect.y + rect.height - v };
  }
}

/** The user-space rect of a box whose first corner is `corner`, `size` large as read. */
export function readRect(corner: Point, size: Size, turn: Rotation): Rect {
  const { width, height } = readSize(size, turn);
  return {
    x: turn === 180 || turn === 270 ? corner.x - width : corner.x,
    y: turn === 0 || turn === 270 ? corner.y - height : corner.y,
    width,
    height,
  };
}

/** `frame` as if the page were shown at `turn`: what was put down at that turn is upright in it. */
export function frameAt(frame: PageFrame, turn: Rotation): PageFrame {
  return frame.rotation === turn ? frame : { ...frame, rotation: turn };
}

/** How far what reads upright at `turn` is turned on the page as it is shown now, clockwise. */
export function turnedBy(frame: PageFrame, turn: Rotation): Rotation {
  return ((frame.rotation - turn + 360) % 360) as Rotation;
}
