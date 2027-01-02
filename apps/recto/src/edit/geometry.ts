/**
 * Where the text editor's pieces stand on the stage of a large screen. What it draws on the page
 * itself is in `on-sheet.ts`, free of the stage, and is handed on from here.
 */
import {
  barEnd,
  type Dock,
  EDGE,
  GAP_OUT,
  type Rect as StageRect,
  type Sys,
  snap,
} from '../design';

export * from './on-sheet';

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
