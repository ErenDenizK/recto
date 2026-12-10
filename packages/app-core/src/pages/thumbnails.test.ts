/**
 * What the grid asks the engine to render: the rows in view at the visible priority first, the
 * virtualizer's window around them at the offscreen priority, nothing beyond it, each page at
 * the thumbnail bucket for its sheet's width, turned as the person turned it, blank pages never.
 */
import { type DocumentId, insertBlankPage, rotatePages } from '@pdf-editor/document-model';
import { describe, expect, it } from 'vitest';

import { chooseBucket, RENDER_PRIORITY } from '../engine';
import { gridSections, layoutPagesGrid, pageBoxes } from './grid';
import { open, pageIds } from './test-workspace';
import { thumbnailRenders, thumbnailRequest } from './thumbnails';

describe('thumbnail renders', () => {
  // Sixty Letter pages at 700 px: four columns, fifteen rows of 235 px.
  const { ws, docs } = open(['long', 60]);
  const doc = docs[0] as DocumentId;
  const pages = pageIds(ws, doc);
  const grid = layoutPagesGrid(ws, gridSections(ws, 'document'), { width: 700 });
  const { rowHeight } = grid.metrics;
  const gridTop = grid.layout.sections[0]!.gridTop;

  it('renders the rows in view first, then the window of items around them', () => {
    // Scrolled to the top of row 5, a 500 px scroller shows rows 5, 6 and 7 (part of it).
    const scrollTop = gridTop + 5 * rowHeight;
    const renders = thumbnailRenders(ws, grid, scrollTop, 500, 2);
    const visible = renders.filter((r) => r.request.priority === RENDER_PRIORITY.visible);
    const around = renders.filter((r) => r.request.priority === RENDER_PRIORITY.offscreen);
    expect(visible.map((r) => r.pageId)).toEqual(pages.slice(20, 32));
    // A screen's rows rounded up, plus one: four items either side, rows 1–4 and 8–11.
    expect(around.map((r) => r.pageId)).toEqual([...pages.slice(4, 20), ...pages.slice(32, 48)]);
    expect(renders.slice(0, visible.length)).toEqual(visible);
  });

  it('asks the shared bucket for the sheet width at the pixel ratio, turned as shown', () => {
    const turned = rotatePages(ws, [pages[1]!], 90);
    const shown = layoutPagesGrid(turned, gridSections(turned, 'document'), { width: 700 });
    const [first, second] = thumbnailRenders(turned, shown, 0, 500, 2);
    const boxes = pageBoxes(turned, shown, 0, 0, 0);
    const width = (i: number) => boxes[i]!.sheet.right - boxes[i]!.sheet.left;
    expect(first?.request).toEqual({
      sourceId: expect.any(String) as unknown,
      index: 0,
      rotation: 0,
      bucket: chooseBucket((width(0) * 2) / 612, 612, 792),
      priority: RENDER_PRIORITY.visible,
    });
    // Turned a quarter: the request carries the turn, the bucket the landscape width.
    expect(second?.request).toMatchObject({
      index: 1,
      rotation: 90,
      bucket: chooseBucket((width(1) * 2) / 792, 792, 612),
    });
  });

  it('asks nothing for a blank page or beyond the window', () => {
    const { ws: one, docs: oneDoc, ids } = open(['one', 1]);
    const withBlank = insertBlankPage(one, { document: oneDoc[0]!, index: 1 }, ids);
    const blank = withBlank.documents[oneDoc[0]!]!.pages[1]!;
    expect(thumbnailRequest(withBlank, blank, 144, 2, RENDER_PRIORITY.visible)).toBeUndefined();
    const small = layoutPagesGrid(withBlank, gridSections(withBlank, 'document'), { width: 700 });
    expect(thumbnailRenders(withBlank, small, 0, 500, 1).map((r) => r.pageId)).toEqual([
      pageIds(one, oneDoc[0])[0],
    ]);
    // Scrolled past everything: nothing in view, nothing asked.
    expect(thumbnailRenders(ws, grid, grid.layout.totalHeight + 10, 500, 1)).toEqual([]);
  });
});
