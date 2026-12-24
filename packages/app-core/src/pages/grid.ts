/**
 * The Pages grid's geometry (light-table spec §1–§3; `components/06-navigation.md` PG1–PG3), as
 * pure functions over plain numbers, so layout, hit testing, marquees and drops work on a
 * virtualized grid without asking the DOM where cells are.
 *
 * The table is a vertical stack of sections (one per shown document). A section is a header
 * followed by rows of fixed-size cells laid out left to right:
 *
 *   x of column c = padX + c * (cellWidth + gapX)
 *   y of row r    = gridTop + r * rowHeight          (rowHeight includes the row gap)
 *
 * Each cell is a thumbnail box (`boxHeight` tall) and a label line under it. The page sheet sits
 * in the box at its own aspect (rotation applied), centred across and standing on the box's foot
 * line, so in a grid of mixed pages the tallest sets the box and the others stand beside it.
 *
 * Drop targets are **gaps**, never cells: gap `column` k of a row sits in the gutter before cell
 * k; k = cells-in-row is the row end. The gutter (gapX) is reserved space, so the 2 px insertion
 * bar never shifts anything.
 *
 * Ported from the old app's `dnd/geometry.ts`, the cell fit of `pages/page-geometry.ts`, the
 * grid shape and reveal of `stage/ArrangeView.tsx` and the sections of `stage/arrange-data.ts`.
 * Every constant is the old app's.
 */
import {
  type DocumentId,
  pageDisplaySize,
  type PageId,
  type Size,
  type VirtualDocument,
  type VirtualPage,
  type Workspace,
} from '@pdf-editor/document-model';

import { clamp } from '../motion/velocity';

/** Spacing constants (CSS pixels). */
export const GRID = {
  padX: 32,
  gapX: 20,
  gapY: 20,
  /** Label line under the thumbnail (the reserved gutter of spec §4). */
  metaHeight: 28,
  /** Thumbnail box aspect (height / width): fits Letter; A4 portrait is narrower. */
  boxAspect: 1.3,
  /**
   * The flattest box a grid of wide pages takes (`boxAspectOf`): it still holds the check badge
   * clear of the page's edges at the smallest cell size.
   */
  minBoxAspect: 0.4,
  headerHeight: 48,
  /** Space after a section's last row. */
  sectionGap: 16,
  padTop: 8,
  /** Room for the floating tool bar under the last row. */
  padBottom: 112,
  /** Height of the drop row of a section without pages. */
  emptyRowHeight: 120,
} as const;

/** The cell widths the grid steps through (S, M, L, XL, XXL; PG1 §6). */
export const GRID_SIZES = [96, 144, 200, 280, 400] as const;
/** The grid's cell size until the person picks (PG2: Medium). */
export const DEFAULT_GRID_SIZE = 1;

export interface GridMetrics {
  readonly cellWidth: number;
  readonly boxHeight: number;
  /** boxHeight + metaHeight + gapY. */
  readonly rowHeight: number;
  readonly columns: number;
  readonly padX: number;
  readonly gapX: number;
  /** The space between rows, under each row's label line. */
  readonly gapY: number;
}

export interface GridMetricsOptions {
  /** Centre the columns in the width (the Pages grid, PG1 §2). */
  readonly centre?: boolean;
  /**
   * The most cells any row will hold (the longest section): with `centre`, a document with
   * fewer pages than the width has columns centres the cells it has, not empty columns, so a
   * short document does not sit in the top-left of a wide window (system-audit-2026-10 I-34).
   */
  readonly items?: number;
  /** The thumbnail box's aspect, height / width (`boxAspectOf`); defaults to `GRID.boxAspect`. */
  readonly boxAspect?: number;
  /**
   * The space between cells, across and down; defaults to `GRID.gapX` and `GRID.gapY`. The new
   * app's grid spaces its cells on its own proportion system (DSN-108).
   */
  readonly gap?: number;
}

/**
 * The box every thumbnail of a grid fits in, as height / width: the tallest shown page's
 * aspect, between `GRID.minBoxAspect` and `GRID.boxAspect` (plan E6a). A grid of wide pages
 * gets flat boxes, so its labels sit under the pages rather than a box's height below them; in
 * a grid of mixed pages the portraits set the box and the others stand on its foot line.
 */
export function boxAspectOf(
  sizes: Iterable<{ readonly width: number; readonly height: number }>,
): number {
  let tallest = 0;
  for (const size of sizes) {
    if (size.width > 0 && size.height > 0) tallest = Math.max(tallest, size.height / size.width);
  }
  return tallest === 0 ? GRID.boxAspect : clamp(tallest, GRID.minBoxAspect, GRID.boxAspect);
}

/**
 * The grid's metrics for a container `width` wide. With `centre`, the columns sit in the
 * middle (the Pages grid, PG1 §2): the side padding grows from `GRID.padX` to share what the
 * columns leave, so the grid reads as one block, as a contact sheet does.
 */
export function gridMetrics(
  width: number,
  cellWidth: number,
  options: GridMetricsOptions = {},
): GridMetrics {
  const aspect = clamp(options.boxAspect ?? GRID.boxAspect, GRID.minBoxAspect, GRID.boxAspect);
  const boxHeight = Math.round(cellWidth * aspect);
  const gapX = options.gap ?? GRID.gapX;
  const gapY = options.gap ?? GRID.gapY;
  const columns = Math.max(1, Math.floor((width - GRID.padX * 2 + gapX) / (cellWidth + gapX)));
  const filled = Math.max(1, Math.min(columns, options.items ?? columns));
  const used = filled * cellWidth + (filled - 1) * gapX;
  return {
    cellWidth,
    boxHeight,
    rowHeight: boxHeight + GRID.metaHeight + gapY,
    columns,
    padX: options.centre === true ? Math.max(GRID.padX, Math.floor((width - used) / 2)) : GRID.padX,
    gapX,
    gapY,
  };
}

export function rowCount(count: number, columns: number): number {
  return Math.ceil(count / Math.max(1, columns));
}

// ---------------------------------------------------------------------------
// Section stack layout
// ---------------------------------------------------------------------------

export interface SectionSpec<Id extends string = string> {
  readonly id: Id;
  readonly count: number;
  readonly collapsed: boolean;
  /**
   * Whether the section has a header (default true). The Pages grid's This document scope
   * draws none: the grid header's title stands for it (06-navigation PG2, PG3).
   */
  readonly header?: boolean;
}

export interface SectionLayout<Id extends string = string> {
  readonly id: Id;
  /** Position in the section list. */
  readonly index: number;
  readonly count: number;
  readonly collapsed: boolean;
  /** Top of the section (its header), in table coordinates. */
  readonly top: number;
  /** Top of the first row. */
  readonly gridTop: number;
  /** Rendered rows: 0 when collapsed, 1 (a drop row) when the section has no pages. */
  readonly rows: number;
  readonly gridHeight: number;
  /** Bottom of the section including the trailing gap. */
  readonly bottom: number;
  /** Index of the section's header item in `GridLayout.items`. */
  readonly firstItem: number;
}

/** One virtualizer item: a section header, a row of cells, or the gap after a section. */
export type LayoutItem =
  | {
      readonly kind: 'header';
      readonly section: number;
      readonly start: number;
      readonly size: number;
    }
  | {
      readonly kind: 'row';
      readonly section: number;
      readonly row: number;
      readonly start: number;
      readonly size: number;
    }
  | {
      readonly kind: 'gap';
      readonly section: number;
      readonly start: number;
      readonly size: number;
    };

export interface GridLayout<Id extends string = string> {
  readonly sections: readonly SectionLayout<Id>[];
  readonly items: readonly LayoutItem[];
  /** Includes padTop and padBottom. */
  readonly totalHeight: number;
}

/**
 * Stacks sections vertically. Item starts match what a virtualizer computes for the same sizes
 * with `paddingStart: padTop`, so either can be used to position rows.
 */
export function computeLayout<Id extends string>(
  specs: readonly SectionSpec<Id>[],
  metrics: GridMetrics,
  /** Room under the last section: the Pages grid passes the Pages bar's inset + 16 (PG1). */
  padBottom: number = GRID.padBottom,
  /** Room above the first section. */
  padTop: number = GRID.padTop,
): GridLayout<Id> {
  const sections: SectionLayout<Id>[] = [];
  const items: LayoutItem[] = [];
  let y = padTop;
  specs.forEach((spec, index) => {
    const top = y;
    const firstItem = items.length;
    const headerHeight = spec.header === false ? 0 : GRID.headerHeight;
    items.push({ kind: 'header', section: index, start: y, size: headerHeight });
    y += headerHeight;
    const gridTop = y;
    let rows = 0;
    let gridHeight = 0;
    if (!spec.collapsed) {
      if (spec.count === 0) {
        rows = 1;
        gridHeight = GRID.emptyRowHeight;
        items.push({ kind: 'row', section: index, row: 0, start: y, size: gridHeight });
        y += gridHeight;
      } else {
        rows = rowCount(spec.count, metrics.columns);
        for (let row = 0; row < rows; row++) {
          items.push({ kind: 'row', section: index, row, start: y, size: metrics.rowHeight });
          y += metrics.rowHeight;
        }
        gridHeight = rows * metrics.rowHeight;
      }
    }
    items.push({ kind: 'gap', section: index, start: y, size: GRID.sectionGap });
    y += GRID.sectionGap;
    sections.push({
      id: spec.id,
      index,
      count: spec.count,
      collapsed: spec.collapsed,
      top,
      gridTop,
      rows,
      gridHeight,
      bottom: y,
      firstItem,
    });
  });
  return { sections, items, totalHeight: y + padBottom };
}

/** Item index of a cell's row (for a virtualizer's scroll to index). */
export function rowItemIndex(section: SectionLayout, pageIndex: number, columns: number): number {
  if (section.collapsed) return section.firstItem;
  const row = section.count === 0 ? 0 : Math.floor(pageIndex / Math.max(1, columns));
  return section.firstItem + 1 + clamp(row, 0, Math.max(0, section.rows - 1));
}

/** The section whose vertical extent contains `y` (table coordinates), if any. */
export function sectionAtY<Id extends string>(
  layout: GridLayout<Id>,
  y: number,
): SectionLayout<Id> | undefined {
  return layout.sections.find((s) => y >= s.top && y < s.bottom);
}

// ---------------------------------------------------------------------------
// Insertion gaps
// ---------------------------------------------------------------------------

export interface Gap {
  /** Insertion index in the document, pre-removal (what `movePages` expects). */
  readonly index: number;
  /** Row the bar is drawn in. */
  readonly row: number;
  /** Gutter within the row: 0 = before the first cell, cells-in-row = after the last. */
  readonly column: number;
}

/**
 * The gap nearest to a point, in coordinates relative to the section's first row (x from the
 * section's left edge, y from `gridTop`). Points above the grid snap to the first row, points
 * below the last row mean "end of section", and a row's trailing gutter (column = cells in that
 * row) is distinct from the next row's leading gutter even though both insert at the same index,
 * so the bar follows the pointer.
 */
export function gapAt(metrics: GridMetrics, count: number, x: number, y: number): Gap {
  if (count <= 0) return { index: 0, row: 0, column: 0 };
  const columns = Math.max(1, metrics.columns);
  const rows = rowCount(count, columns);
  const lastRowCells = count - (rows - 1) * columns;
  if (y >= rows * metrics.rowHeight) return { index: count, row: rows - 1, column: lastRowCells };
  const row = clamp(Math.floor(y / metrics.rowHeight), 0, rows - 1);
  const rowStart = row * columns;
  const cellsInRow = Math.min(columns, count - rowStart);
  const pitch = metrics.cellWidth + metrics.gapX;
  const column = clamp(Math.round((x - metrics.padX + metrics.gapX / 2) / pitch), 0, cellsInRow);
  return { index: rowStart + column, row, column };
}

/** The gap for an insertion index (keyboard moves, collapsed-section drops). */
export function gapForIndex(metrics: GridMetrics, count: number, index: number): Gap {
  const columns = Math.max(1, metrics.columns);
  const i = clamp(index, 0, Math.max(0, count));
  if (count === 0) return { index: 0, row: 0, column: 0 };
  if (i === count) {
    const rows = rowCount(count, columns);
    return { index: i, row: rows - 1, column: count - (rows - 1) * columns };
  }
  return { index: i, row: Math.floor(i / columns), column: i % columns };
}

/** Where to draw the 2 px bar for a gap, relative to the section's first row. */
export function gapBar(
  metrics: GridMetrics,
  gap: Gap,
): { readonly x: number; readonly y: number; readonly height: number } {
  const pitch = metrics.cellWidth + metrics.gapX;
  return {
    x: Math.round(metrics.padX + gap.column * pitch - metrics.gapX / 2 - 1),
    y: gap.row * metrics.rowHeight,
    height: metrics.boxHeight,
  };
}

// ---------------------------------------------------------------------------
// Cells and marquee
// ---------------------------------------------------------------------------

/** An axis-aligned rectangle in table coordinates (CSS px). */
export interface GridRect {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

export function normalizeRect(x1: number, y1: number, x2: number, y2: number): GridRect {
  return {
    left: Math.min(x1, x2),
    top: Math.min(y1, y2),
    right: Math.max(x1, x2),
    bottom: Math.max(y1, y2),
  };
}

/** The rectangle of a cell's thumbnail box and label, in table coordinates. */
export function cellRect(section: SectionLayout, metrics: GridMetrics, index: number): GridRect {
  const columns = Math.max(1, metrics.columns);
  const row = Math.floor(index / columns);
  const column = index % columns;
  const left = metrics.padX + column * (metrics.cellWidth + metrics.gapX);
  const top = section.gridTop + row * metrics.rowHeight;
  return {
    left,
    top,
    right: left + metrics.cellWidth,
    bottom: top + metrics.rowHeight - metrics.gapY,
  };
}

/**
 * Cells a marquee rectangle (table coordinates) touches, per section, in page order. Only rows
 * overlapping the rectangle are visited, so this is cheap on huge tables.
 */
export function cellsInRect<Id extends string>(
  layout: GridLayout<Id>,
  metrics: GridMetrics,
  rect: GridRect,
): { readonly section: Id; readonly indices: readonly number[] }[] {
  const columns = Math.max(1, metrics.columns);
  const pitch = metrics.cellWidth + metrics.gapX;
  const colFrom = clamp(Math.floor((rect.left - metrics.padX) / pitch), 0, columns - 1);
  const colTo = clamp(Math.floor((rect.right - metrics.padX) / pitch), 0, columns - 1);
  const result: { section: Id; indices: number[] }[] = [];
  for (const section of layout.sections) {
    if (section.collapsed || section.count === 0) continue;
    if (rect.bottom < section.gridTop || rect.top >= section.gridTop + section.gridHeight) continue;
    const rowFrom = clamp(
      Math.floor((rect.top - section.gridTop) / metrics.rowHeight),
      0,
      section.rows - 1,
    );
    const rowTo = clamp(
      Math.floor((rect.bottom - section.gridTop) / metrics.rowHeight),
      0,
      section.rows - 1,
    );
    const indices: number[] = [];
    for (let row = rowFrom; row <= rowTo; row++) {
      for (let column = colFrom; column <= colTo; column++) {
        const index = row * columns + column;
        if (index >= section.count) break;
        const cell = cellRect(section, metrics, index);
        const hit =
          cell.left <= rect.right &&
          cell.right >= rect.left &&
          cell.top <= rect.bottom &&
          cell.bottom >= rect.top;
        if (hit) indices.push(index);
      }
    }
    if (indices.length > 0) result.push({ section: section.id, indices });
  }
  return result;
}

/**
 * Auto-scroll speed for a pointer near the top or bottom edge of a scroll container (a marquee,
 * a dragged page). Pixels per frame, negative = up; ramps up quadratically inside `zone`.
 */
export function edgeScrollSpeed(
  pointerY: number,
  top: number,
  bottom: number,
  zone = 48,
  max = 24,
): number {
  if (pointerY < top + zone) {
    const t = clamp((top + zone - pointerY) / zone, 0, 1);
    return -Math.ceil(max * t * t);
  }
  if (pointerY > bottom - zone) {
    const t = clamp((pointerY - (bottom - zone)) / zone, 0, 1);
    return Math.ceil(max * t * t);
  }
  return 0;
}

// ---------------------------------------------------------------------------
// Pages in the grid
// ---------------------------------------------------------------------------

/** A page's size when the model cannot say (a source that went away): US Letter. */
const FALLBACK_SIZE: Size = { width: 612, height: 792 };

/** Displayed page size in points (rotation applied); never throws. */
export function displaySize(ws: Workspace, page: VirtualPage): Size {
  try {
    const size = pageDisplaySize(ws, page);
    return size.width > 0 && size.height > 0 ? size : FALLBACK_SIZE;
  } catch {
    return FALLBACK_SIZE;
  }
}

/** Scales `size` to fit a `boxWidth` × `boxHeight` box, preserving aspect ratio. */
export function fitInBox(size: Size, boxWidth: number, boxHeight: number): Size {
  const scale = Math.min(boxWidth / size.width, boxHeight / size.height);
  return {
    width: Math.max(1, Math.round(size.width * scale)),
    height: Math.max(1, Math.round(size.height * scale)),
  };
}

/** Which documents the grid shows: the active one (This document) or every open one (PG2). */
export type GridScope = 'document' | 'all';

export interface GridSection {
  readonly doc: VirtualDocument;
  /** Collapsed to its header (All open only). */
  readonly collapsed: boolean;
  /**
   * Whether the section draws its header (PG3): in All open. In This document the grid
   * header's title stands for it (PG2), so the section has none.
   */
  readonly header: boolean;
}

/** Whether the grid shows every open document: All open, with a second document to show. */
export function showsAllDocuments(ws: Workspace, scope: GridScope): boolean {
  return scope === 'all' && ws.documentOrder.length > 1;
}

/**
 * Sections in tab order (PG3): the active document alone in This document, every open document
 * in All open. Collapsing applies in All open only.
 */
export function gridSections(
  ws: Workspace,
  scope: GridScope,
  collapsed: readonly DocumentId[] = [],
): GridSection[] {
  const all = showsAllDocuments(ws, scope);
  return ws.documentOrder.flatMap((id): GridSection[] => {
    const doc = ws.documents[id];
    if (doc === undefined || (!all && id !== ws.activeDocument)) return [];
    return [{ doc, collapsed: all && collapsed.includes(id), header: all }];
  });
}

/** Room above the first row when no section header stands there (This document). */
export const PAD_TOP_PLAIN = 24;

export interface PagesGrid {
  readonly metrics: GridMetrics;
  readonly layout: GridLayout<DocumentId>;
  readonly sections: readonly GridSection[];
}

export interface PagesGridOptions {
  /** The scroller's inner width (CSS px). */
  readonly width: number;
  /** The cell width, one of `GRID_SIZES` (default Medium). */
  readonly cellWidth?: number;
  /** Room the glass over the top of the scroller takes (the strip's pieces). */
  readonly overTop?: number;
  /** Room under the last row (the Pages bar's inset and its clearance). */
  readonly padBottom?: number;
  /** The space between cells (`GridMetricsOptions.gap`). */
  readonly gap?: number;
}

/**
 * The whole grid for `sections` at `width`: the thumbnail box from the tallest page shown
 * (`boxAspectOf`, collapsed sections count too, so expanding one moves nothing sideways), the
 * columns centred on the longest section (I-34), and the section stack. A first section with no
 * header keeps a header's air above it (`PAD_TOP_PLAIN`).
 */
export function layoutPagesGrid(
  ws: Workspace,
  sections: readonly GridSection[],
  options: PagesGridOptions,
): PagesGrid {
  let items = 0;
  const sizes: Size[] = [];
  for (const { doc } of sections) {
    items = Math.max(items, doc.pages.length);
    for (const page of doc.pages) sizes.push(displaySize(ws, page));
  }
  const cellWidth = options.cellWidth ?? GRID_SIZES[DEFAULT_GRID_SIZE];
  const metrics = gridMetrics(options.width, cellWidth, {
    centre: true,
    items,
    boxAspect: boxAspectOf(sizes),
    ...(options.gap === undefined ? {} : { gap: options.gap }),
  });
  const specs = sections.map((s) => ({
    id: s.doc.id,
    count: s.doc.pages.length,
    collapsed: s.collapsed,
    header: s.header,
  }));
  const padTop = (options.overTop ?? 0) + (sections[0]?.header === false ? PAD_TOP_PLAIN : 8);
  const layout = computeLayout(specs, metrics, options.padBottom ?? GRID.padBottom, padTop);
  return { metrics, layout, sections };
}

/** Where one page sits in the grid, in table coordinates (CSS px). */
export interface PageBox {
  readonly pageId: PageId;
  /** 0-based position in its document. */
  readonly index: number;
  readonly row: number;
  readonly column: number;
  /** The whole cell: the thumbnail box and the label line under it. */
  readonly cell: GridRect;
  /** The page sheet in the thumbnail box: its own aspect, centred, on the box's foot line. */
  readonly sheet: GridRect;
}

/**
 * The boxes of the pages of section `section` in rows `fromRow` to `toRow` (inclusive; every
 * row by default), in page order. None for a collapsed section.
 */
export function pageBoxes(
  ws: Workspace,
  grid: PagesGrid,
  section: number,
  fromRow = 0,
  toRow = Number.POSITIVE_INFINITY,
): PageBox[] {
  const shown = grid.sections[section];
  const layout = grid.layout.sections[section];
  if (shown === undefined || layout === undefined || layout.collapsed) return [];
  const { metrics } = grid;
  const columns = Math.max(1, metrics.columns);
  const pages = shown.doc.pages;
  const first = Math.max(0, fromRow) * columns;
  const last = Math.min(pages.length, (Math.min(toRow, layout.rows - 1) + 1) * columns);
  const boxes: PageBox[] = [];
  for (let index = first; index < last; index++) {
    const page = pages[index];
    if (page === undefined) break;
    const cell = cellRect(layout, metrics, index);
    const fitted = fitInBox(displaySize(ws, page), metrics.cellWidth, metrics.boxHeight);
    const left = cell.left + (metrics.cellWidth - fitted.width) / 2;
    const bottom = cell.top + metrics.boxHeight;
    boxes.push({
      pageId: page.id,
      index,
      row: Math.floor(index / columns),
      column: index % columns,
      cell,
      sheet: { left, top: bottom - fitted.height, right: left + fitted.width, bottom },
    });
  }
  return boxes;
}

/**
 * The scroll offset that centres page `index` of section `section` in what the glass leaves
 * clear (`over`), as the grid's entrance reveals the page that was being read.
 */
export function revealOffset(
  grid: PagesGrid,
  section: number,
  index: number,
  viewportHeight: number,
  over: { readonly top: number; readonly bottom: number } = { top: 0, bottom: 0 },
): number {
  const { layout, metrics } = grid;
  const sectionLayout = layout.sections[section];
  if (!sectionLayout) return 0;
  const row = sectionLayout.count === 0 ? 0 : Math.floor(index / Math.max(1, metrics.columns));
  const top = sectionLayout.gridTop + row * metrics.rowHeight;
  const clear = viewportHeight - over.top - over.bottom;
  const centred = top - over.top - (clear - metrics.rowHeight) / 2;
  return Math.max(0, Math.min(centred, layout.totalHeight - viewportHeight));
}
