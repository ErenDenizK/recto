/**
 * What the grid asks the engine to draw (light-table spec §7): the pages of the rows in view at
 * `RENDER_PRIORITY.visible`, and those of the rows a virtualizer keeps around them (one screen
 * and one item either way) at `RENDER_PRIORITY.offscreen`, each at the shared thumbnail bucket
 * for its sheet's width (`chooseBucket`), so a cell size or a pixel ratio change reuses cached
 * bitmaps. Read-mode pages (`RENDER_PRIORITY.page`) outrank them all in the engine's queue.
 *
 * The window counts layout items (headers, rows, gaps) as the old grid's virtualizer did
 * (`overscan: screenRows + 1`). Blank pages are drawn by the interface and ask nothing.
 *
 * Ported from the old app's `stage/ArrangeView.tsx` (the virtualizer's window),
 * `stage/ArrangeSection.tsx` (a row's visibility) and `pages/PageCanvas.tsx` (the bucket).
 */
import type { PageId, VirtualPage, Workspace } from '@pdf-editor/document-model';

import { chooseBucket, pageCutout, RENDER_PRIORITY, type RenderRequest } from '../engine';
import { displaySize, type PagesGrid, pageBoxes } from './grid';

/** A thumbnail to render: the page and the engine request for it (without its abort signal). */
export interface ThumbnailRender {
  readonly pageId: PageId;
  readonly request: Omit<RenderRequest, 'signal'>;
}

/**
 * The engine request for `page` drawn `cssWidth` CSS px wide at `dpr`, or undefined for a page
 * the engine does not draw (a blank page).
 */
export function thumbnailRequest(
  ws: Workspace,
  page: VirtualPage,
  cssWidth: number,
  dpr: number,
  priority: number,
): Omit<RenderRequest, 'signal'> | undefined {
  if (page.ref.kind !== 'source') return undefined;
  const size = displaySize(ws, page);
  return {
    sourceId: page.ref.source,
    index: page.ref.index,
    rotation: page.rotation,
    bucket: chooseBucket((cssWidth * dpr) / Math.max(1, size.width), size.width, size.height),
    priority,
    ...pageCutout(page),
  };
}

/**
 * The thumbnails to render with the grid scrolled to `scrollTop` in a `viewportHeight` tall
 * scroller, rows in view first, then the window around them, each in page order.
 */
export function thumbnailRenders(
  ws: Workspace,
  grid: PagesGrid,
  scrollTop: number,
  viewportHeight: number,
  dpr: number,
): ThumbnailRender[] {
  const { items } = grid.layout;
  const { metrics } = grid;
  const viewBottom = scrollTop + viewportHeight;
  let first = -1;
  let last = -1;
  items.forEach((item, i) => {
    if (item.start + item.size > scrollTop && item.start < viewBottom) {
      if (first < 0) first = i;
      last = i;
    }
  });
  if (first < 0) return [];
  const overscan = Math.max(1, Math.ceil(viewportHeight / metrics.rowHeight)) + 1;
  const from = Math.max(0, first - overscan);
  const to = Math.min(items.length - 1, last + overscan);
  const visible: ThumbnailRender[] = [];
  const around: ThumbnailRender[] = [];
  for (let i = from; i <= to; i++) {
    const item = items[i];
    if (item?.kind !== 'row') continue;
    const shown = item.start + item.size > scrollTop && item.start < viewBottom;
    const priority = shown ? RENDER_PRIORITY.visible : RENDER_PRIORITY.offscreen;
    const pages = grid.sections[item.section]?.doc.pages ?? [];
    for (const box of pageBoxes(ws, grid, item.section, item.row, item.row)) {
      const page = pages[box.index];
      if (page === undefined) continue;
      const width = box.sheet.right - box.sheet.left;
      const request = thumbnailRequest(ws, page, width, dpr, priority);
      if (request !== undefined) (shown ? visible : around).push({ pageId: box.pageId, request });
    }
  }
  return [...visible, ...around];
}
