/**
 * Dragging pages in the grid (light-table spec §3; `components/06-navigation.md` §2.4, PG5): where
 * a pointer would drop, which cells make way, and how fast the grid scrolls under a pointer
 * resting near an edge. Pure over a `PagesGrid` and plain numbers; the interface feeds it the
 * pointer and the scroller and draws the bar, the preview and the motion.
 *
 * - **Target:** a gap in an open section (`gapAt`, pre-removal, what `movePages` expects), or the
 *   end of a collapsed section, which the interface opens after a 600 ms hover
 *   (`EXPAND_DELAY_MS`). Outside every section, nothing.
 * - **Make way:** the two cells beside the gap step apart, so the gap opens where the page will
 *   land (PG5 §7); at a row's ends only one moves.
 * - **Auto-scroll:** `edgeScrollSpeed` by the pointer's depth into a 48 px zone at either edge,
 *   per frame; the target is read again after each scroll step.
 * - **Drop:** `movePagesTo` (operations.ts) with the last target: one move, one undo step. A
 *   drop where the pages already are changes nothing (`no-change`).
 *
 * Ported from the old app's `stage/grid/grid-pointer-drag.ts` (its `targetAt`, the hover timer
 * and the frame loop's scroll) and `stage/grid/make-way.ts` (`neighbours`), without the DOM.
 */
import type { PageId, PageTarget } from '@pdf-editor/document-model';

import { edgeScrollSpeed, type Gap, gapAt, type PagesGrid, sectionAtY } from './grid';

/** A collapsed section under a dragged page opens after this long (spec §3). */
export const EXPAND_DELAY_MS = 600;

/** Where a drop at a point lands. */
export interface DropTarget extends PageTarget {
  /** The insertion bar's gap; absent for a collapsed section (its outline shows instead). */
  readonly gap?: Gap;
  /** The section is collapsed: the drop appends, and a hover opens it. */
  readonly collapsed: boolean;
}

/**
 * Where a drop at `(x, y)` lands, in table coordinates (x from the table's left edge, y from its
 * top, scroll included): a gap in an open section, the end of a collapsed one, or null outside
 * every section.
 */
export function dropTargetAt(grid: PagesGrid, x: number, y: number): DropTarget | null {
  const section = sectionAtY(grid.layout, y);
  if (!section) return null;
  if (section.collapsed) {
    return { document: section.id, index: section.count, collapsed: true };
  }
  const gap = gapAt(grid.metrics, section.count, x, y - section.gridTop);
  return { document: section.id, index: gap.index, gap, collapsed: false };
}

/**
 * The pages beside a drop target's gap, with the side each steps to (−1 left, 1 right). None
 * without a gap.
 */
export function makeWayNeighbours(grid: PagesGrid, target: DropTarget | null): [PageId, -1 | 1][] {
  if (target?.gap === undefined) return [];
  const pages = grid.sections.find((s) => s.doc.id === target.document)?.doc.pages;
  if (!pages) return [];
  const columns = Math.max(1, grid.metrics.columns);
  const { row, column } = target.gap;
  const at = row * columns + column;
  const out: [PageId, -1 | 1][] = [];
  const left = column > 0 ? pages[at - 1]?.id : undefined;
  const right = column < columns ? pages[at]?.id : undefined;
  if (left !== undefined) out.push([left, -1]);
  if (right !== undefined) out.push([right, 1]);
  return out;
}

/** The scroller a drag runs in, at one moment. */
export interface DragViewport {
  /** The scroller's top and bottom edges, in the pointer's coordinates (client px). */
  readonly top: number;
  readonly bottom: number;
  /** How far the scroller is scrolled. */
  readonly scrollTop: number;
  /** The table's left edge and the top of its content, in client px, at `scrollTop` 0. */
  readonly tableLeft: number;
  readonly tableTop: number;
}

/** One frame of a drag: where it would land, and how far the grid scrolled this frame. */
export interface DragFrame {
  readonly target: DropTarget | null;
  /** Pixels to add to the scroller's `scrollTop` this frame (negative = up). */
  readonly scrollBy: number;
}

/** The drop target under client point `(x, y)` with the scroller at `view` (a pointer move). */
export function dragTargetAt(
  grid: PagesGrid,
  x: number,
  y: number,
  view: DragViewport,
): DropTarget | null {
  return dropTargetAt(grid, x - view.tableLeft, y - view.tableTop + view.scrollTop);
}

/**
 * One animation frame of a page drag whose pointer rests at client point `(x, y)`: the
 * auto-scroll step (clamped to the grid's scroll range), then the drop target under the pointer
 * once scrolled, as the grid moves under a still finger. The interface applies `scrollBy` and
 * keeps the last target for the drop; on a pointer move it asks `dragTargetAt`.
 */
export function dragFrame(grid: PagesGrid, x: number, y: number, view: DragViewport): DragFrame {
  const speed = edgeScrollSpeed(y, view.top, view.bottom);
  const max = Math.max(0, grid.layout.totalHeight - (view.bottom - view.top));
  const scrollTop = Math.min(max, Math.max(0, view.scrollTop + speed));
  return {
    target: dragTargetAt(grid, x, y, { ...view, scrollTop }),
    scrollBy: scrollTop - view.scrollTop,
  };
}
