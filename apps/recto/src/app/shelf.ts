/**
 * Where the sheets of the opening screen stand (DSN-133): the recent files and the sample as
 * paper in one row, their feet on one line, centred on the stage a little above its middle. As
 * many recent files as fit are shown, four at most, and the sheets are as tall as the stage and
 * the row leave them; a narrow window sets them in two rows. Plain numbers, so it is tested
 * without a screen.
 */
import type { Rect } from '../design';

/** The most recent files shown. */
export const RECENTS_SHOWN = 4;
/** Between two sheets, and between two rows of them. */
const GAP = 36;
const ROW_GAP = 28;
/** Under a sheet: 12, its name's line, its pages and day. */
export const FOOT = 12 + 20 + 20;
/** A sheet's width over its height: a page's own, kept between these. */
const NARROW = 0.6;
const WIDE = 1.2;
const TALLEST = 340;
const SHORTEST = 132;

export interface Shelf {
  /** The box round all of it. */
  readonly rect: Rect;
  /** Each sheet's paper, in the order given, in stage px. */
  readonly sheets: readonly Rect[];
}

/** The width over height a sheet is shown at, for a page of this shape. */
export function sheetShape(width: number, height: number): number {
  return Math.min(WIDE, Math.max(NARROW, width / height));
}

/**
 * Sets sheets of these shapes on a stage `w` by `h`, clear of `edge` at the sides and of what
 * floats at the top and the bottom (`clear`).
 */
export function shelf(
  shapes: readonly number[],
  stage: { readonly w: number; readonly h: number; readonly edge: number; readonly clear: number },
): Shelf {
  const room = stage.w - 2 * stage.edge;
  const free = stage.h - 2 * stage.clear;
  const tall = (rows: readonly (readonly number[])[]) =>
    Math.min(
      TALLEST,
      (free * (rows.length === 1 ? 0.52 : 0.92)) / rows.length - FOOT,
      ...rows.map((row) => (room - GAP * (row.length - 1)) / row.reduce((a, b) => a + b, 0)),
    );
  let rows: (readonly number[])[] = [shapes];
  if (tall(rows) < SHORTEST && shapes.length > 2) {
    const half = Math.ceil(shapes.length / 2);
    const two = [shapes.slice(0, half), shapes.slice(half)];
    if (tall(two) > tall(rows)) rows = two;
  }
  const height = Math.max(80, Math.round(tall(rows)));
  const all = rows.length * (height + FOOT) + (rows.length - 1) * ROW_GAP;
  let y = Math.round((stage.h - all) / 2 - (rows.length === 1 ? stage.h * 0.02 : 0));
  const top = y;
  const sheets: Rect[] = [];
  let widest = 0;
  for (const row of rows) {
    const widths = row.map((shape) => Math.round(height * shape));
    const length = widths.reduce((a, b) => a + b, 0) + GAP * (row.length - 1);
    widest = Math.max(widest, length);
    let x = Math.round((stage.w - length) / 2);
    for (const w of widths) {
      sheets.push({ x, y, w, h: height });
      x += w + GAP;
    }
    y += height + FOOT + ROW_GAP;
  }
  return { rect: { x: Math.round((stage.w - widest) / 2), y: top, w: widest, h: all }, sheets };
}
