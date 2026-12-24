/**
 * The grid's geometry: metrics, the section stack, insertion gaps, marquee hits and edge
 * scrolling (ported from the old app's `dnd/geometry.test.ts`), the thumbnail box and centred
 * columns (from `stage/grid/pages-grid.test.ts`), and the pages' boxes for mixed sizes and
 * rotations, the sections each scope shows and the reveal offset.
 */
import { type DocumentId, rotatePages, setActiveDocument } from '@pdf-editor/document-model';
import { describe, expect, it } from 'vitest';

import {
  boxAspectOf,
  cellRect,
  cellsInRect,
  computeLayout,
  edgeScrollSpeed,
  gapAt,
  gapBar,
  gapForIndex,
  GRID,
  GRID_SIZES,
  type GridMetrics,
  gridMetrics,
  gridSections,
  layoutPagesGrid,
  normalizeRect,
  PAD_TOP_PLAIN,
  pageBoxes,
  revealOffset,
  rowItemIndex,
  sectionAtY,
} from './grid';
import { open, pageIds } from './test-workspace';

/** 4 columns of 100px cells, 20px gutters, 32px side padding, 200px rows. */
const M: GridMetrics = {
  cellWidth: 100,
  boxHeight: 130,
  rowHeight: 200,
  columns: 4,
  padX: 32,
  gapX: 20,
  gapY: 20,
};
const PITCH = M.cellWidth + M.gapX;
/** x at the centre of the gutter before column c. */
const gutter = (c: number) => M.padX + c * PITCH - M.gapX / 2;
/** x at the centre of cell c. */
const centre = (c: number) => M.padX + c * PITCH + M.cellWidth / 2;

describe('gridMetrics', () => {
  it('fits as many columns as the width allows, at least one', () => {
    // 32 + 4 × 144 + 3 × 20 + 32 = 700
    expect(gridMetrics(700, 144).columns).toBe(4);
    expect(gridMetrics(699, 144).columns).toBe(3);
    expect(gridMetrics(50, 400).columns).toBe(1);
    const m = gridMetrics(1000, 200);
    expect(m.boxHeight).toBe(Math.round(200 * GRID.boxAspect));
    expect(m.rowHeight).toBe(m.boxHeight + GRID.metaHeight + GRID.gapY);
  });

  it('spaces the cells by `gap` across and down when given', () => {
    // 32 + 4 × 144 + 3 × 32 + 32 = 736
    expect(gridMetrics(736, 144, { gap: 32 }).columns).toBe(4);
    expect(gridMetrics(735, 144, { gap: 32 }).columns).toBe(3);
    const m = gridMetrics(736, 144, { gap: 32 });
    expect(m.gapX).toBe(32);
    expect(m.rowHeight).toBe(m.boxHeight + GRID.metaHeight + 32);
    // The cell ends at its label; the gap is below it.
    const section = computeLayout([{ id: 'a', count: 8, collapsed: false }], m).sections[0];
    if (!section) throw new Error('no section');
    expect(cellRect(section, m, 4).bottom - cellRect(section, m, 4).top).toBe(
      m.boxHeight + GRID.metaHeight,
    );
  });
});

describe('gapAt', () => {
  it('snaps to the nearest gutter within a row', () => {
    expect(gapAt(M, 10, gutter(0), 50)).toEqual({ index: 0, row: 0, column: 0 });
    expect(gapAt(M, 10, centre(0) - 1, 50).index).toBe(0);
    expect(gapAt(M, 10, centre(0) + 1, 50).index).toBe(1);
    expect(gapAt(M, 10, gutter(2), 50)).toEqual({ index: 2, row: 0, column: 2 });
    // Second row.
    expect(gapAt(M, 10, gutter(1), 250)).toEqual({ index: 5, row: 1, column: 1 });
  });

  it('distinguishes a row end from the next row start (same index, different bar)', () => {
    const end = gapAt(M, 10, centre(3) + 30, 50);
    const start = gapAt(M, 10, gutter(0), 250);
    expect(end).toEqual({ index: 4, row: 0, column: 4 });
    expect(start).toEqual({ index: 4, row: 1, column: 0 });
    expect(gapBar(M, end).x).toBeGreaterThan(gapBar(M, start).x);
    expect(gapBar(M, end).y).toBe(0);
    expect(gapBar(M, start).y).toBe(M.rowHeight);
  });

  it('clamps to the cells of a short last row and far-right pointers', () => {
    // 10 pages: last row (row 2) has 2 cells.
    expect(gapAt(M, 10, centre(3), 450)).toEqual({ index: 10, row: 2, column: 2 });
    expect(gapAt(M, 10, 5000, 50)).toEqual({ index: 4, row: 0, column: 4 });
    expect(gapAt(M, 10, -100, 50)).toEqual({ index: 0, row: 0, column: 0 });
  });

  it('means "end of section" below the last row and "first row" above the grid', () => {
    expect(gapAt(M, 10, gutter(0), 10_000)).toEqual({ index: 10, row: 2, column: 2 });
    expect(gapAt(M, 8, gutter(0), 400)).toEqual({ index: 8, row: 1, column: 4 });
    expect(gapAt(M, 10, gutter(1), -30)).toEqual({ index: 1, row: 0, column: 1 });
  });

  it('returns gap 0 in an empty section', () => {
    expect(gapAt(M, 0, 999, 999)).toEqual({ index: 0, row: 0, column: 0 });
  });

  it('works with a single column', () => {
    const one = { ...M, columns: 1 };
    expect(gapAt(one, 3, centre(0) + 1, 250)).toEqual({ index: 2, row: 1, column: 1 });
    expect(gapAt(one, 3, gutter(0), 250)).toEqual({ index: 1, row: 1, column: 0 });
  });
});

describe('gapForIndex / gapBar', () => {
  it('maps indices to bars, with the section end at the last row end', () => {
    expect(gapForIndex(M, 10, 0)).toEqual({ index: 0, row: 0, column: 0 });
    expect(gapForIndex(M, 10, 5)).toEqual({ index: 5, row: 1, column: 1 });
    expect(gapForIndex(M, 10, 10)).toEqual({ index: 10, row: 2, column: 2 });
    expect(gapForIndex(M, 8, 8)).toEqual({ index: 8, row: 1, column: 4 });
    expect(gapForIndex(M, 0, 3)).toEqual({ index: 0, row: 0, column: 0 });
  });

  it('centres the 2px bar in the gutter, spanning the thumbnail box', () => {
    const bar = gapBar(M, { index: 1, row: 0, column: 1 });
    expect(bar.x + 1).toBe(gutter(1));
    expect(bar.height).toBe(M.boxHeight);
  });
});

describe('computeLayout', () => {
  const layout = computeLayout(
    [
      { id: 'a', count: 10, collapsed: false },
      { id: 'b', count: 0, collapsed: false },
      { id: 'c', count: 5, collapsed: true },
    ],
    M,
  );

  it('stacks header, rows and a trailing gap per section', () => {
    const [a, b, c] = layout.sections;
    expect(a).toMatchObject({ top: GRID.padTop, rows: 3, gridHeight: 600 });
    expect(a?.gridTop).toBe(GRID.padTop + GRID.headerHeight);
    expect(b).toMatchObject({ rows: 1, gridHeight: GRID.emptyRowHeight, top: a?.bottom });
    expect(c).toMatchObject({ rows: 0, gridHeight: 0, collapsed: true });
    expect(layout.totalHeight).toBe((c?.bottom ?? 0) + GRID.padBottom);
  });

  it('produces virtualizer items whose starts are contiguous', () => {
    expect(layout.items.map((i) => i.kind)).toEqual([
      'header',
      'row',
      'row',
      'row',
      'gap',
      'header',
      'row',
      'gap',
      'header',
      'gap',
    ]);
    for (let i = 1; i < layout.items.length; i++) {
      const previous = layout.items[i - 1]!;
      expect(layout.items[i]!.start).toBe(previous.start + previous.size);
    }
  });

  it('finds the row item of a page and the section at a y', () => {
    const [a, , c] = layout.sections;
    expect(rowItemIndex(a!, 5, M.columns)).toBe(2);
    expect(rowItemIndex(c!, 3, M.columns)).toBe(c!.firstItem);
    expect(sectionAtY(layout, (a?.gridTop ?? 0) + 10)?.id).toBe('a');
    expect(sectionAtY(layout, -5)).toBeUndefined();
  });
});

describe('cellsInRect (marquee)', () => {
  const layout = computeLayout(
    [
      { id: 'a', count: 10, collapsed: false },
      { id: 'b', count: 6, collapsed: false },
    ],
    M,
  );
  const [a, b] = layout.sections;

  it('hits the cells a rectangle touches, in page order', () => {
    const first = cellRect(a!, M, 1);
    const sixth = cellRect(a!, M, 6);
    const hits = cellsInRect(
      layout,
      M,
      normalizeRect(sixth.right - 5, sixth.bottom - 5, first.left + 5, first.top + 5),
    );
    expect(hits).toEqual([{ section: 'a', indices: [1, 2, 5, 6] }]);
  });

  it('ignores gutters and empty slots of a short last row', () => {
    const gap = {
      left: gutter(1) - 2,
      right: gutter(1) + 2,
      top: a!.gridTop,
      bottom: a!.gridTop + 50,
    };
    expect(cellsInRect(layout, M, gap)).toEqual([]);
    // Row 2 of section a has cells 8, 9 only.
    const row2 = a!.gridTop + 2 * M.rowHeight + 10;
    const hits = cellsInRect(layout, M, { left: 0, right: 2000, top: row2, bottom: row2 + 5 });
    expect(hits).toEqual([{ section: 'a', indices: [8, 9] }]);
  });

  it('spans sections', () => {
    const from = cellRect(a!, M, 9);
    const to = cellRect(b!, M, 0);
    const hits = cellsInRect(
      layout,
      M,
      normalizeRect(from.left + 1, from.top + 1, to.left + 1, to.top + 1),
    );
    expect(hits).toEqual([
      { section: 'a', indices: [8, 9] },
      { section: 'b', indices: [0, 1] },
    ]);
  });
});

describe('edgeScrollSpeed', () => {
  it('is zero in the middle and ramps up towards either edge', () => {
    expect(edgeScrollSpeed(500, 0, 1000)).toBe(0);
    expect(edgeScrollSpeed(10, 0, 1000)).toBeLessThan(0);
    expect(edgeScrollSpeed(0, 0, 1000)).toBe(-24);
    expect(edgeScrollSpeed(990, 0, 1000)).toBeGreaterThan(0);
    expect(Math.abs(edgeScrollSpeed(40, 0, 1000))).toBeLessThan(
      Math.abs(edgeScrollSpeed(5, 0, 1000)),
    );
  });
});

describe('the thumbnail box (plan E6a)', () => {
  it('takes the tallest page, between the flattest box and Letter', () => {
    expect(boxAspectOf([])).toBe(GRID.boxAspect);
    expect(boxAspectOf([{ width: 200, height: 100 }])).toBe(0.5);
    expect(boxAspectOf([{ width: 400, height: 50 }])).toBe(GRID.minBoxAspect);
    // A4 portrait is taller than the box: the box stays Letter's, the page fits it narrower.
    expect(
      boxAspectOf([
        { width: 842, height: 595 },
        { width: 595, height: 842 },
      ]),
    ).toBe(GRID.boxAspect);
  });

  it('sizes the box and the row from it', () => {
    const flat = gridMetrics(1000, 200, { boxAspect: 0.5 });
    expect(flat.boxHeight).toBe(100);
    expect(flat.rowHeight).toBe(100 + GRID.metaHeight + GRID.gapY);
    expect(gridMetrics(1000, 200, { boxAspect: 3 }).boxHeight).toBe(
      Math.round(200 * GRID.boxAspect),
    );
  });
});

describe('centred columns (PG1 §2)', () => {
  it('shares what the columns leave between both sides, never less than the gutter', () => {
    const left = gridMetrics(1440, 144);
    const centred = gridMetrics(1440, 144, { centre: true });
    expect(centred.columns).toBe(left.columns);
    expect(left.padX).toBe(GRID.padX);
    const used = centred.columns * 144 + (centred.columns - 1) * GRID.gapX;
    expect(centred.padX).toBe(Math.floor((1440 - used) / 2));
    expect(gridMetrics(150, 144, { centre: true }).padX).toBe(GRID.padX);
  });

  it('centres the cells a short document has, not empty columns (I-34)', () => {
    const full = gridMetrics(1440, 144, { centre: true });
    const five = gridMetrics(1440, 144, { centre: true, items: 5 });
    expect(five.columns).toBe(full.columns);
    expect(five.padX).toBe(Math.floor((1440 - (5 * 144 + 4 * GRID.gapX)) / 2));
    // As many pages as columns or more: the full block.
    expect(gridMetrics(1440, 144, { centre: true, items: 400 }).padX).toBe(full.padX);
  });

  it('lays out a section without a header (This document) from its first row', () => {
    const metrics = gridMetrics(1000, 144);
    const layout = computeLayout(
      [{ id: 'a' as DocumentId, count: 3, collapsed: false, header: false }],
      metrics,
      40,
      24,
    );
    const section = layout.sections[0];
    expect(section?.top).toBe(24);
    expect(section?.gridTop).toBe(24);
    expect(layout.totalHeight).toBe((section?.bottom ?? 0) + 40);
  });
});

describe('the sections each scope shows (PG2, PG3)', () => {
  it('shows the active document alone in This document, every open one in All open', () => {
    const { ws, docs } = open(['a', 2], ['b', 3], ['c', 1]);
    const [a, b, c] = docs as [DocumentId, DocumentId, DocumentId];
    const active = setActiveDocument(ws, b);
    expect(gridSections(active, 'document').map((s) => [s.doc.id, s.header])).toEqual([[b, false]]);
    // Collapsing applies in All open only, and every section has its header there.
    expect(gridSections(active, 'document', [b])[0]?.collapsed).toBe(false);
    expect(gridSections(active, 'all', [c]).map((s) => [s.doc.id, s.header, s.collapsed])).toEqual([
      [a, true, false],
      [b, true, false],
      [c, true, true],
    ]);
    // One document open: All open shows it as This document does.
    const single = open(['solo', 2]).ws;
    expect(gridSections(single, 'all').map((s) => s.header)).toEqual([false]);
  });
});

describe('the pages in the grid (mixed sizes and rotations)', () => {
  // A4 portrait, Letter, A4 turned by its own /Rotate, a landscape MediaBox and a square.
  const { ws, docs } = open([
    'mixed',
    [
      { width: 595, height: 842 },
      { width: 612, height: 792 },
      { width: 595, height: 842, rotation: 90 },
      { width: 842, height: 595 },
      { width: 200, height: 200 },
    ],
  ]);
  const doc = docs[0] as DocumentId;
  const grid = layoutPagesGrid(ws, gridSections(ws, 'document'), { width: 1440 });

  it('sizes every box from the tallest page and stands each page on its foot line', () => {
    const { metrics } = grid;
    expect(metrics.cellWidth).toBe(GRID_SIZES[1]);
    expect(metrics.boxHeight).toBe(Math.round(144 * GRID.boxAspect));
    // Five pages centred in 1440 px: the side padding shares what they leave.
    expect(metrics.padX).toBe(Math.floor((1440 - (5 * 144 + 4 * GRID.gapX)) / 2));
    const boxes = pageBoxes(ws, grid, 0);
    expect(boxes.map((b) => b.pageId)).toEqual(pageIds(ws, doc));
    for (const box of boxes) {
      expect(box.sheet.bottom).toBe(box.cell.top + metrics.boxHeight);
      // Centred across the cell.
      expect(box.sheet.left - box.cell.left).toBeCloseTo(box.cell.right - box.sheet.right, 5);
      expect(box.cell.top).toBe(grid.layout.sections[0]!.gridTop);
    }
    const size = (i: number) => {
      const s = boxes[i]!.sheet;
      return [s.right - s.left, s.bottom - s.top];
    };
    // A4 portrait is taller than the Letter box: it fills the height, narrower.
    expect(size(0)).toEqual([Math.round(595 * (187 / 842)), 187]);
    expect(size(1)).toEqual([144, Math.round(792 * (144 / 612))]);
    // The intrinsic /Rotate turns the page: landscape, like the landscape MediaBox.
    expect(size(2)).toEqual([144, Math.round(595 * (144 / 842))]);
    expect(size(3)).toEqual(size(2));
    expect(size(4)).toEqual([144, 144]);
    // The first row starts a header's air below the top in This document.
    expect(grid.layout.sections[0]!.gridTop).toBe(PAD_TOP_PLAIN);
  });

  it('follows a page the person turns, and wide pages flatten the box', () => {
    const square = pageIds(ws, doc)[4]!;
    const portrait = pageIds(ws, doc)[1]!;
    const turned = rotatePages(ws, [portrait], 90);
    const after = layoutPagesGrid(turned, gridSections(turned, 'document'), { width: 1440 });
    const sheet = pageBoxes(turned, after, 0, 0, 0)[1]!.sheet;
    expect([sheet.right - sheet.left, sheet.bottom - sheet.top]).toEqual([
      144,
      Math.round(612 * (144 / 792)),
    ]);
    const wide = open(['wide', [{ width: 842, height: 595 }]]).ws;
    const flat = layoutPagesGrid(wide, gridSections(wide, 'document'), { width: 1440 });
    expect(flat.metrics.boxHeight).toBe(Math.round(144 * (595 / 842)));
    expect(pageBoxes(ws, grid, 0, 1, 1)).toEqual([]);
    expect(pageBoxes(ws, grid, 0).find((b) => b.pageId === square)?.row).toBe(0);
  });

  it('wraps rows by the columns the width allows and gives row and column', () => {
    const many = open(['many', 9]).ws;
    // 32 + 4 × 144 + 3 × 20 + 32 = 700 px fit four columns.
    const small = layoutPagesGrid(many, gridSections(many, 'document'), { width: 700 });
    const boxes = pageBoxes(many, small, 0);
    expect(boxes.map((b) => [b.row, b.column])).toEqual([
      [0, 0],
      [0, 1],
      [0, 2],
      [0, 3],
      [1, 0],
      [1, 1],
      [1, 2],
      [1, 3],
      [2, 0],
    ]);
    expect(boxes[4]!.cell.top - boxes[0]!.cell.top).toBe(small.metrics.rowHeight);
    expect(pageBoxes(many, small, 0, 1, 1).map((b) => b.index)).toEqual([4, 5, 6, 7]);
  });

  it('centres a page in what the glass leaves clear, within the scroll range', () => {
    const many = open(['many', 40]).ws;
    const tall = layoutPagesGrid(many, gridSections(many, 'document'), { width: 700 });
    const { rowHeight } = tall.metrics;
    const gridTop = tall.layout.sections[0]!.gridTop;
    // Page 21 sits in row 5.
    expect(revealOffset(tall, 0, 21, 800, { top: 60, bottom: 100 })).toBe(
      gridTop + 5 * rowHeight - 60 - (800 - 160 - rowHeight) / 2,
    );
    expect(revealOffset(tall, 0, 0, 800)).toBe(0);
    expect(revealOffset(tall, 0, 39, 800)).toBe(tall.layout.totalHeight - 800);
  });
});
