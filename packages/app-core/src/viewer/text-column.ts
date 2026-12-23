/**
 * The column of text under a point of the page, for the phone's double tap (DSN-141): what a
 * person wants to fill the screen with is not "250 %" but the text they pressed, from its left
 * edge to its right one. On a page set in one column that is all of its text; on one set in two
 * or three, the column pressed.
 *
 * Two columns are told from a table or a list of names and values by their body: a gutter that
 * next to no row crosses, with several rows on both sides, each side's rows as wide as lines of
 * text are. Boxes are the page's lines as displayed, in points (`userRectToCss` at scale 1).
 */
import type { Box } from './geometry';

/** Fewer rows than this on a side make no column; fewer on the page, nothing to fill it with. */
const LEAST_ROWS = 5;
/** The share of the rows a gutter may be crossed by: a title, a wide figure's caption. */
const CROSSED = 0.12;
/** A column's rows are at least this share of the page's width, at the median. */
const LEAST_WIDTH = 0.2;
/** The rows that say where the gutter is: those this share of the page's height from the point. */
const REACH = 0.4;
/** Strays, such as a number out in the margin, at either end of the edges. */
const STRAY = 0.03;

interface Span {
  readonly left: number;
  readonly right: number;
}
interface Row extends Span {
  readonly top: number;
  readonly bottom: number;
}

/** Pieces of one printed line, set closer than its height, as one row. */
function rowsOf(lines: readonly Box[]): Row[] {
  const rows: { left: number; right: number; top: number; bottom: number }[] = [];
  for (const line of lines) {
    // Text up the margin is no row of the column.
    if (line.width <= 0 || line.height <= 0 || line.height > 2 * line.width) continue;
    const right = line.left + line.width;
    const bottom = line.top + line.height;
    const row = rows.findLast(
      (r) =>
        Math.min(r.bottom, bottom) - Math.max(r.top, line.top) > line.height / 2 &&
        line.left - r.right < line.height &&
        r.left - right < line.height,
    );
    if (row === undefined) rows.push({ left: line.left, right, top: line.top, bottom });
    else {
      row.left = Math.min(row.left, line.left);
      row.right = Math.max(row.right, right);
      row.top = Math.min(row.top, line.top);
      row.bottom = Math.max(row.bottom, bottom);
    }
  }
  return rows;
}

function spanOf(rows: readonly Row[]): Span {
  const skip = Math.floor(rows.length * STRAY);
  const lefts = rows.map((r) => r.left).sort((a, b) => a - b);
  const rights = rows.map((r) => r.right).sort((a, b) => b - a);
  return { left: lefts[skip] ?? 0, right: rights[skip] ?? 0 };
}

const medianWidth = (rows: readonly Row[]) =>
  rows.map((r) => r.right - r.left).sort((a, b) => a - b)[rows.length >> 1] ?? 0;

/** Where `rows` part in two columns near `y`, or undefined when they are one. */
function gutter(
  rows: readonly Row[],
  span: Span,
  page: { readonly width: number; readonly height: number },
  y: number,
): number | undefined {
  const near = rows.filter((r) => Math.abs((r.top + r.bottom) / 2 - y) < REACH * page.height);
  let best: number | undefined;
  let fewest = near.length * CROSSED + 1e-9;
  for (let k = 20; k <= 80; k += 1) {
    const x = span.left + ((span.right - span.left) * k) / 100;
    const before = near.filter((r) => r.right <= x);
    const after = near.filter((r) => r.left >= x);
    const crossed = near.length - before.length - after.length;
    if (crossed >= fewest && !(crossed === 0 && best === undefined)) continue;
    if (before.length < LEAST_ROWS || after.length < LEAST_ROWS) continue;
    const least = LEAST_WIDTH * page.width;
    if (medianWidth(before) < least || medianWidth(after) < least) continue;
    best = x;
    fewest = crossed;
  }
  return best;
}

/** The left and right edges of the column of text at `at`; undefined on a page without one. */
export function textColumn(
  lines: readonly Box[],
  page: { readonly width: number; readonly height: number },
  at: { readonly x: number; readonly y: number },
): Span | undefined {
  let rows = rowsOf(lines);
  if (rows.length < LEAST_ROWS) return undefined;
  let span = spanOf(rows);
  // Two columns, or three.
  for (let n = 0; n < 2; n += 1) {
    const x = gutter(rows, span, page, at.y);
    if (x === undefined) break;
    rows = rows.filter((r) => (at.x < x ? r.right <= x : r.left >= x));
    span = spanOf(rows);
  }
  return span;
}
