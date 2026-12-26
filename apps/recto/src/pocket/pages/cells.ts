/**
 * Where the pages lie on the phone (DSN-179), as plain numbers. The core's grid does the arithmetic
 * (gaps, boxes, drops); only its measures are the phone's own, as `gridMetrics` is made for wide
 * windows and steps through fixed sizes.
 */
import {
  computeLayout,
  displaySize,
  type GridMetrics,
  type PageBox,
  pageBoxes,
  type PagesGrid,
  revealOffset,
} from "@pdf-editor/app-core/pages";
import type { VirtualDocument, Workspace } from "@pdf-editor/app-core/workspace";

/** Between the sheets and the screen's sides: nothing starts at the phone's own way back. */
const SIDE = 16;
const GAP = 12;
/** The number under a sheet, and the air under that. */
const NUMBER = 26;
const UNDER = 12;
/** Over the first row, under the clock. */
const AIR = 16;
/** Three across; two while no more pages than this are there; lying down, this many at most. */
const FEW = 4;
const MOST = 6;
/** A page alone is as large as this share of the screen's width. */
const ALONE = 0.62;
/** A sheet's room is as tall as the tallest page asks, up to the shape of A4, whose sheets so fill
 * their width; a long receipt is fitted into it. */
const TALLEST = Math.SQRT2;
const FLATTEST = 0.4;

export interface Room {
  /** Of the grid, CSS px. */
  readonly width: number;
  readonly height: number;
  /** What lies over its upper end (the clock) and its lower one (the bar). */
  readonly top: number;
  readonly foot: number;
}

/** The pages of `doc` as they lie in `room`. */
export function cellsIn(ws: Workspace, doc: VirtualDocument, room: Room): PagesGrid {
  const count = doc.pages.length;
  let aspect = 0;
  for (const page of doc.pages) {
    const { width, height } = displaySize(ws, page);
    aspect = Math.max(aspect, height / width);
  }
  aspect = Math.min(TALLEST, Math.max(FLATTEST, aspect));
  const inner = room.width - 2 * SIDE;
  const upright = Math.min(room.width, room.height) - 2 * SIDE;
  const across = count > FEW ? 3 : 2;
  const least = (upright - (across - 1) * GAP) / across;
  const columns =
    count === 1 ? 1 : Math.max(across, Math.min(MOST, Math.floor((inner + GAP) / (least + GAP))));
  const clear = room.height - room.top - room.foot - AIR - NUMBER - UNDER;
  const cellWidth = Math.floor(
    count === 1
      ? Math.min(upright * ALONE, clear / aspect)
      : (inner - (columns - 1) * GAP) / columns,
  );
  const boxHeight = Math.round(cellWidth * aspect);
  const filled = Math.min(count, columns);
  const metrics: GridMetrics = {
    cellWidth,
    boxHeight,
    rowHeight: boxHeight + NUMBER + UNDER,
    columns,
    padX: Math.round((room.width - filled * cellWidth - (filled - 1) * GAP) / 2),
    gapX: GAP,
    gapY: UNDER,
  };
  const layout = computeLayout(
    [{ id: doc.id, count, collapsed: false, header: false }],
    metrics,
    room.foot,
    room.top + AIR,
  );
  return { metrics, layout, sections: [{ doc, collapsed: false, header: false }] };
}

/** Where page `index` lies. */
export const boxAt = (ws: Workspace, grid: PagesGrid, index: number): PageBox | undefined => {
  const row = Math.floor(index / grid.metrics.columns);
  return pageBoxes(ws, grid, 0, row, row).find((box) => box.index === index);
};

/** The scroll that has page `index` in the middle of what is clear. */
export const middleOf = (grid: PagesGrid, index: number, room: Room): number =>
  revealOffset(grid, 0, index, room.height, { top: room.top, bottom: room.foot });

export interface Rows {
  readonly from: number;
  readonly to: number;
}

/** The rows that are there at a scroll: those in view and `beyond` screens round them. */
export function rowsAt(grid: PagesGrid, scrollTop: number, height: number, beyond: number): Rows {
  const section = grid.layout.sections[0];
  if (section === undefined) return { from: 0, to: -1 };
  const { rowHeight } = grid.metrics;
  const row = (y: number) => Math.floor((y - section.gridTop) / rowHeight);
  return {
    from: Math.max(0, row(scrollTop - beyond * height)),
    to: Math.min(section.rows - 1, row(scrollTop + (1 + beyond) * height)),
  };
}
