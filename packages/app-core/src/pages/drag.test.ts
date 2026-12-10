/**
 * Dragging pages: given the grid's boxes and a pointer path, the insertion index and the reorder
 * it implies; collapsed sections and the space outside them; the cells that make way (ported
 * from the old app's `stage/grid/cell-motion.test.ts`); and the auto-scroll under a pointer
 * resting at an edge, with the target following the scroll.
 */
import { type DocumentId, type PageId, setActiveDocument } from '@pdf-editor/document-model';
import { describe, expect, it } from 'vitest';

import {
  dragFrame,
  dragTargetAt,
  type DragViewport,
  type DropTarget,
  dropTargetAt,
  makeWayNeighbours,
} from './drag';
import { edgeScrollSpeed, gridSections, layoutPagesGrid, type PagesGrid, pageBoxes } from './grid';
import { type PageMovePlan, type PageRefusal, planPageMove } from './operations';
import { open, pageIds } from './test-workspace';

function planned(plan: PageMovePlan | PageRefusal): PageMovePlan {
  if (!('workspace' in plan)) throw new Error(`refused: ${plan.code}`);
  return plan;
}

/** The centre of a page's sheet, in table coordinates. */
function centreOf(grid: PagesGrid, ws: Parameters<typeof pageBoxes>[0], page: PageId) {
  const box = pageBoxes(ws, grid, 0).find((b) => b.pageId === page);
  if (!box) throw new Error(`no box for ${page}`);
  return { x: (box.sheet.left + box.sheet.right) / 2, y: (box.sheet.top + box.sheet.bottom) / 2 };
}

describe('a pointer path to an insertion index', () => {
  // Ten Letter pages, 700 px wide: four 144 px columns, three rows.
  const { ws, ids, docs } = open(['report', 10]);
  const doc = docs[0] as DocumentId;
  const pages = pageIds(ws, doc);
  const grid = layoutPagesGrid(ws, gridSections(ws, 'document'), { width: 700 });

  it('follows the gutters the pointer passes and drops at the last one', () => {
    const { metrics } = grid;
    const pitch = metrics.cellWidth + metrics.gapX;
    // Lift page 0 left of its centre (the centre itself is the tie, which goes right), then
    // move right along row 0 and down into row 1.
    const start = centreOf(grid, ws, pages[0]!);
    const path = [
      { x: start.x - 10, y: start.y },
      { x: start.x + pitch / 2 + 1, y: start.y },
      { x: start.x + pitch + pitch / 2 + 1, y: start.y },
      { x: start.x + pitch + pitch / 2 + 1, y: start.y + metrics.rowHeight },
    ];
    const targets = path.map((p) => dropTargetAt(grid, p.x, p.y));
    expect(targets.map((t) => t?.index)).toEqual([0, 1, 2, 6]);
    expect(targets.map((t) => (t?.gap ? [t.gap.row, t.gap.column] : null))).toEqual([
      [0, 0],
      [0, 1],
      [0, 2],
      [1, 2],
    ]);
    // The drop at the gap before page 6 (pre-removal) puts page 0 after page 5.
    const last = targets[targets.length - 1] as DropTarget;
    const plan = planned(planPageMove(ws, [pages[0]!], last, false, ids));
    expect(pageIds(plan.workspace, doc)).toEqual([
      ...pages.slice(1, 6),
      pages[0],
      ...pages.slice(6),
    ]);
    expect(plan.position).toBe(6);
  });

  it('drops a selection where it was taken from: no change', () => {
    const start = centreOf(grid, ws, pages[4]!);
    // Just left of page 4's centre is the gap before it.
    const target = dropTargetAt(grid, start.x - 5, start.y) as DropTarget;
    expect(target.index).toBe(4);
    expect(planPageMove(ws, [pages[4]!, pages[5]!], target, false, ids)).toMatchObject({
      code: 'no-change',
    });
  });

  it('means the row end past the last cell, the section end below the last row', () => {
    const end = centreOf(grid, ws, pages[3]!);
    expect(dropTargetAt(grid, end.x + grid.metrics.cellWidth, end.y)).toMatchObject({
      index: 4,
      gap: { row: 0, column: 4 },
    });
    const below = grid.layout.sections[0]!.gridTop + 3 * grid.metrics.rowHeight + 2;
    expect(dropTargetAt(grid, 40, below)).toMatchObject({ index: 10, collapsed: false });
  });

  it('parts the two cells beside a gap, one at a row end, none without a gap', () => {
    const at = (row: number, column: number): DropTarget => ({
      document: doc,
      index: row * 4 + column,
      gap: { index: row * 4 + column, row, column },
      collapsed: false,
    });
    expect(makeWayNeighbours(grid, at(0, 2))).toEqual([
      [pages[1], -1],
      [pages[2], 1],
    ]);
    expect(makeWayNeighbours(grid, at(0, 0))).toEqual([[pages[0], 1]]);
    expect(makeWayNeighbours(grid, at(0, 4))).toEqual([[pages[3], -1]]);
    expect(makeWayNeighbours(grid, { document: doc, index: 10, collapsed: true })).toEqual([]);
    expect(makeWayNeighbours(grid, null)).toEqual([]);
  });
});

describe('sections in All open', () => {
  const { ws, ids, docs } = open(['a', 3], ['b', 4], ['c', 2]);
  const [a, b, c] = docs as [DocumentId, DocumentId, DocumentId];
  const shown = setActiveDocument(ws, a);
  const grid = layoutPagesGrid(shown, gridSections(shown, 'all', [c]), { width: 1000 });

  it('drops into another section at its gap, and at the end of a collapsed one', () => {
    const [sa, sb, sc] = grid.layout.sections;
    const intoB = dropTargetAt(grid, grid.metrics.padX - 5, sb!.gridTop + 10) as DropTarget;
    expect(intoB).toMatchObject({ document: b, index: 0, collapsed: false });
    const plan = planned(planPageMove(shown, [pageIds(ws, a)[2]!], intoB, false, ids));
    expect(pageIds(plan.workspace, b)).toEqual([pageIds(ws, a)[2], ...pageIds(ws, b)]);
    expect(plan.crossDocument).toBe(true);
    // A collapsed section: its end, and no bar.
    expect(dropTargetAt(grid, 300, sc!.top + 10)).toEqual({
      document: c,
      index: 2,
      collapsed: true,
    });
    // A section's header still belongs to it: the pointer snaps to its first row.
    expect(dropTargetAt(grid, grid.metrics.padX - 5, sa!.top + 5)).toMatchObject({
      document: a,
      index: 0,
    });
    // Above every section (the top padding) and past the last one, nowhere.
    expect(dropTargetAt(grid, 300, 2)).toBeNull();
    expect(dropTargetAt(grid, 300, grid.layout.totalHeight - 5)).toBeNull();
  });
});

describe('auto-scroll while dragging', () => {
  const { ws } = open(['long', 60]);
  // 700 px wide: four columns, fifteen rows, far taller than the 600 px scroller.
  const grid = layoutPagesGrid(ws, gridSections(ws, 'document'), { width: 700 });
  const view: DragViewport = { top: 100, bottom: 700, scrollTop: 0, tableLeft: 0, tableTop: 100 };

  it('scrolls by depth into the edge zone and reads the target after the step', () => {
    // In the middle: no scroll, the target under the pointer.
    const still = dragFrame(grid, 200, 400, view);
    expect(still.scrollBy).toBe(0);
    expect(still.target).toEqual(dragTargetAt(grid, 200, 400, view));
    // At the bottom edge: full speed down, and the target moves with the content.
    const edge = dragFrame(grid, 200, 699, view);
    expect(edge.scrollBy).toBe(edgeScrollSpeed(699, 100, 700));
    expect(edge.scrollBy).toBeGreaterThan(20);
    expect(edge.target).toEqual(
      dragTargetAt(grid, 200, 699, { ...view, scrollTop: edge.scrollBy }),
    );
    // Half way into the zone: a quarter of the speed (quadratic ramp).
    expect(dragFrame(grid, 200, 700 - 24, view).scrollBy).toBe(6);
    // At the top with nothing above: no scroll.
    expect(dragFrame(grid, 200, 101, view).scrollBy).toBe(0);
  });

  it('carries a resting pointer down the grid frame by frame until the end', () => {
    let scrollTop = 0;
    const seen: number[] = [];
    for (let frame = 0; frame < 1000; frame++) {
      const step = dragFrame(grid, 40, 690, { ...view, scrollTop });
      scrollTop += step.scrollBy;
      if (step.target !== null) seen.push(step.target.index);
      if (step.scrollBy === 0) break;
    }
    // The scroll stops at the end of the grid, the pointer then over the room under it.
    expect(scrollTop).toBe(grid.layout.totalHeight - 600);
    // On the way the gap ran down the first column, row by row from the third row (where the
    // pointer started), through the last row's start (56) to the section's end (60).
    expect(seen).toEqual([...seen].sort((x, y) => x - y));
    const rows = Array.from({ length: 13 }, (_, i) => 8 + 4 * i);
    expect([...new Set(seen)]).toEqual([...rows, 60]);
  });
});
