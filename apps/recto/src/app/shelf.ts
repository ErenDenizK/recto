/**
 * Where the sheets of the opening screen stand (DSN-133, DSN-137): one grid for every count. Each
 * sheet has a cell of one width, its paper stands on the row's one foot line whatever its shape,
 * and its words lie under it, so names and gaps are even across the screen. A few files stand
 * large; as more come the sheets go down in steps, never file by file, to a size at which some
 * twenty of them are seen at once; from there the grid scrolls, sized so that the window's edge
 * cuts its last row through the paper, never through the words. Plain numbers, so it is tested
 * without a screen.
 */
import type { Rect } from '../design';

/** Between two sheets, and between two rows of them. */
const GAP = 36;
const ROW_GAP = 28;
/** Under a sheet: 12, its name's line, its state's or its day's. */
export const FOOT = 12 + 20 + 20;
/** A cell's height over its width: an A4 page fills it. */
const TALL = Math.SQRT2;
/** A sheet's width over its height: a page's own, kept between these (a receipt, a banner). */
export const NARROW = 0.3;
export const WIDE = 3;
/** The sizes a sheet has: its cell's width, and the most of them in a row. */
const SIZES = [
  { w: 240, across: 4 },
  { w: 184, across: 5 },
  { w: 148, across: 6 },
  { w: 124, across: 9 },
] as const;
/** A grid that scrolls: its cells' widths, and how much of the last row's paper is in view. */
const SCROLLED = { from: 124, to: 160, least: 0.25, most: 0.75 } as const;

export interface Shelf {
  /** The box round all of it, in stage px while it is not scrolled. */
  readonly rect: Rect;
  /** Each sheet's cell without its words, in the order given. */
  readonly cells: readonly Rect[];
  /** Its paper, standing on its cell's foot. */
  readonly papers: readonly Rect[];
  readonly columns: number;
  /** Whether it is longer than the stage has room for. */
  readonly scrolls: boolean;
}

export interface Room {
  readonly w: number;
  readonly h: number;
  /** Kept clear at the sides, at the top and at the bottom. */
  readonly edge: number;
  readonly top: number;
  readonly bottom: number;
}

/** The width over height a sheet is shown at, for a page of this shape. */
export function sheetShape(width: number, height: number): number {
  return Math.min(WIDE, Math.max(NARROW, width / height));
}

const tall = (w: number) => Math.round(w * TALL);
const fitting = (across: number, w: number) => Math.max(1, Math.floor((across + GAP) / (w + GAP)));

/** The size and the columns of `count` sheets in this room, and the height of all their rows. */
function plan(count: number, room: Room) {
  const across = room.w - 2 * room.edge;
  const height = (rows: number, w: number) => rows * (tall(w) + FOOT + ROW_GAP) - ROW_GAP;
  for (const size of SIZES) {
    const w = Math.min(size.w, across);
    const rows = Math.max(1, Math.ceil(count / Math.min(size.across, fitting(across, w))));
    const all = height(rows, w);
    // Rows of about one length.
    if (all <= room.h - room.top - room.bottom)
      return { w, all, columns: Math.max(1, Math.ceil(count / rows)), scrolls: false };
  }
  const narrow = Math.min(SCROLLED.from, across);
  let w = narrow;
  for (let wider = narrow; wider <= Math.min(SCROLLED.to, across); wider += 4) {
    const seen = ((room.h - room.top) % (tall(wider) + FOOT + ROW_GAP)) / tall(wider);
    if (seen >= SCROLLED.least && seen <= SCROLLED.most) {
      w = wider;
      break;
    }
  }
  const columns = fitting(across, w);
  return { w, all: height(Math.ceil(count / columns), w), columns, scrolls: true };
}

/**
 * Sets sheets of these shapes in `room`. `of` is how many there are in all: while the files are
 * filtered by name the ones left keep the size and the columns, so nothing grows under the eye.
 */
export function shelf(shapes: readonly number[], room: Room, of = shapes.length): Shelf {
  const { w, columns, all, scrolls } = plan(of, room);
  const cell = tall(w);
  const free = room.h - room.top - room.bottom;
  const width = columns * w + (columns - 1) * GAP;
  const x = Math.round((room.w - width) / 2);
  // Centred, a little above the middle where there is room for it.
  const y = Math.round(room.top + (scrolls ? 0 : (free - all) * 0.44));
  const cells = shapes.map((_, i) => ({
    x: x + (i % columns) * (w + GAP),
    y: y + Math.floor(i / columns) * (cell + FOOT + ROW_GAP),
    w,
    h: cell,
  }));
  const papers = cells.map((at, i) => {
    const shape = shapes[i] ?? 1 / TALL;
    const wide = Math.round(Math.min(at.w, at.h * shape));
    const tall = Math.round(Math.min(at.h, at.w / shape));
    return {
      x: at.x + Math.round((at.w - wide) / 2),
      y: at.y + at.h - tall,
      w: wide,
      h: tall,
    };
  });
  return { rect: { x, y, w: width, h: all }, cells, papers, columns, scrolls };
}
