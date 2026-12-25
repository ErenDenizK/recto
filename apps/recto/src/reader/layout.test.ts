// The reader's column as numbers: layout, fit, the pages in view and mounted, and zoom anchors.
import { describe, expect, test } from 'vitest';

import {
  anchorAt,
  CSS_PX_PER_PT,
  evenSizes,
  fitZooms,
  GAP,
  layoutColumn,
  mostVisiblePage,
  mountedPages,
  PAD_X,
  PAD_Y,
  pagesInBand,
  pointOf,
  pointTop,
  sameColumn,
  scrollToShow,
  startFit,
} from './layout';

const LETTER = { width: 612, height: 792 };
const LANDSCAPE = { width: 792, height: 612 };

describe('layoutColumn', () => {
  test('stacks the pages with gaps and centres each one in the column', () => {
    const layout = layoutColumn([LETTER, LANDSCAPE, LETTER], 1, 1, 1200);
    const [a, b, c] = layout.boxes;
    expect(a).toEqual({ left: 192, top: PAD_Y, width: 816, height: 1056 });
    expect(b?.top).toBe(PAD_Y + 1056 + GAP);
    expect(b?.width).toBe(1056);
    expect(b?.left).toBe(72);
    expect(c?.top).toBe((b?.top ?? 0) + 816 + GAP);
    expect(layout.width).toBe(1200);
    expect(layout.height).toBe((c?.top ?? 0) + 1056 + PAD_Y);
  });

  test('a column wider than the viewport keeps room on both sides of the widest page', () => {
    const layout = layoutColumn([LETTER], 2, 1, 800);
    expect(layout.width).toBeCloseTo(612 * CSS_PX_PER_PT * 2 + 2 * PAD_X);
    expect(layout.boxes[0]?.left).toBe(PAD_X);
  });

  test('sheets and offsets land on whole device pixels', () => {
    const dpr = 2;
    const layout = layoutColumn([LETTER, LANDSCAPE, { width: 200, height: 100 }], 1.37, dpr, 999);
    for (const box of layout.boxes) {
      for (const value of [box.left, box.top, box.width, box.height]) {
        expect(Math.abs(value * dpr - Math.round(value * dpr))).toBeLessThan(1e-6);
      }
    }
  });

  test('an empty document is only its padding', () => {
    expect(layoutColumn([], 1, 1, 500)).toEqual({ boxes: [], width: 500, height: 2 * PAD_Y });
  });
});

test('two columns are the same when no page moved', () => {
  const lay = (sizes: Parameters<typeof layoutColumn>[0], zoom = 1) =>
    layoutColumn(sizes, zoom, 1, 1200);
  const column = lay([LETTER, LETTER]);
  expect(sameColumn(column, lay([{ ...LETTER }, { ...LETTER }]))).toBe(true);
  expect(sameColumn(column, lay([LETTER, LETTER, LETTER]))).toBe(false);
  expect(sameColumn(column, lay([LETTER, LETTER], 1.1))).toBe(false);
  // As high and as wide as before, its pages in another order.
  expect(sameColumn(lay([LETTER, LANDSCAPE]), lay([LANDSCAPE, LETTER]))).toBe(false);
});

describe('a phone’s column (DSN-141)', () => {
  const room = { padX: 0, gap: 10 };
  const pages = evenSizes([LETTER, LANDSCAPE, { width: 2384, height: 3370 }]);

  test('every page runs from edge to edge, whatever size it would print at', () => {
    const { width } = fitZooms(pages, 390, 700, room);
    const layout = layoutColumn(pages, width, 1, 390, room);
    expect(layout.width).toBe(390);
    for (const box of layout.boxes) {
      expect(box.left).toBe(0);
      expect(box.width).toBe(390);
    }
    const [a, b] = layout.boxes;
    expect(b?.top).toBe((a?.top ?? 0) + (a?.height ?? 0) + 10);
  });

  test('a page keeps its shape, and an A4 page its size', () => {
    const [even] = evenSizes([LANDSCAPE]);
    expect((even?.width ?? 0) / (even?.height ?? 1)).toBeCloseTo(792 / 612);
    expect(evenSizes([{ width: 595, height: 842 }])).toEqual([{ width: 595, height: 842 }]);
  });
});

describe('fitZooms', () => {
  test('fit width uses the widest page; fit page also the tallest', () => {
    const fits = fitZooms([LETTER, LANDSCAPE], 1104 + 2 * PAD_X, 600 + 2 * PAD_Y);
    expect(fits.width).toBeCloseTo(1104 / (792 * CSS_PX_PER_PT));
    expect(fits.page).toBeCloseTo(600 / (792 * CSS_PX_PER_PT));
  });

  test('stays within the core zoom limits', () => {
    const tiny = fitZooms([{ width: 20, height: 10 }], 4000, 3000);
    expect(tiny.width).toBe(5);
    const huge = fitZooms([{ width: 14_400, height: 14_400 }], 300, 300);
    expect(huge.width).toBe(0.25);
  });
});

describe('startFit', () => {
  test('a document starts at 100 % where its widest page fits, else at fit width', () => {
    // A4 at 100 % is 793.7 CSS px: it fits 1440 and 1180, not a 600 px window.
    const A4 = { width: 595.28, height: 841.89 };
    expect(startFit([A4], 1440)).toBeNull();
    expect(startFit([A4], 1180)).toBeNull();
    expect(startFit([A4], 600)).toBe('width');
    // The widest page decides, with the column's side room.
    expect(startFit([LETTER, LANDSCAPE], 792 * CSS_PX_PER_PT + 2 * PAD_X)).toBeNull();
    expect(startFit([LETTER, LANDSCAPE], 792 * CSS_PX_PER_PT + 2 * PAD_X - 1)).toBe('width');
  });
});

describe('the pages in a band', () => {
  // Pages 100 px tall from y = 24, 40 px apart: page i spans 24 + 140i … 124 + 140i.
  const boxes = layoutColumn(
    Array.from({ length: 10 }, () => ({ width: 75, height: 75 })),
    1,
    1,
    300,
  ).boxes;

  test('a band over pages gives every page it touches', () => {
    expect(pagesInBand(boxes, 0, 130)).toEqual({ first: 0, last: 0 });
    expect(pagesInBand(boxes, 100, 310)).toEqual({ first: 0, last: 2 });
    expect(pagesInBand(boxes, 100, 300)).toEqual({ first: 0, last: 1 });
  });

  test('a band in a gap gives the page below; past either end, the nearest', () => {
    expect(pagesInBand(boxes, 126, 160)).toEqual({ first: 1, last: 1 });
    expect(pagesInBand(boxes, -500, -10)).toEqual({ first: 0, last: 0 });
    expect(pagesInBand(boxes, 9000, 9500)).toEqual({ first: 9, last: 9 });
    expect(pagesInBand([], 0, 100)).toEqual({ first: 0, last: -1 });
  });

  test('mounted pages reach a screen beyond the viewport each way', () => {
    // Viewport 0…232 shows pages 0 and 1; a screen more each way reaches page 3.
    expect(mountedPages(boxes, 0, 232)).toEqual({ first: 0, last: 3 });
    // Mid-document: one screen above and below (464 … 812 reaches pages 3 to 5).
    expect(mountedPages(boxes, 580, 116)).toEqual({ first: 3, last: 5 });
  });

  test('pages taller than the screen still have both neighbours mounted', () => {
    const tall = layoutColumn([LETTER, LETTER, LETTER, LETTER], 2, 1, 1000).boxes;
    const second = tall[1];
    if (second === undefined) throw new Error('no page');
    // Inside page 1, more than a screen from either edge.
    expect(mountedPages(tall, second.top + 1000, 200)).toEqual({ first: 0, last: 2 });
  });

  test('a zoom gesture shrinking the column mounts what the shrunk view needs', () => {
    // At half scale two screens each way: 348 … 928 reaches pages 2 to 6.
    expect(mountedPages(boxes, 580, 116, 0.5)).toEqual({ first: 2, last: 6 });
  });

  test('a long document mounts a few pages wherever it is scrolled', () => {
    const long = layoutColumn(
      Array.from({ length: 500 }, () => LETTER),
      1,
      2,
      1200,
    ).boxes;
    const range = mountedPages(long, 250_000, 900);
    expect(range.last - range.first + 1).toBeLessThanOrEqual(5);
  });

  test('the current page is the most visible one, the first on a tie', () => {
    expect(mostVisiblePage(boxes, 100, 232)).toBe(1);
    expect(mostVisiblePage(boxes, 24, 240)).toBe(0);
  });
});

describe('zoom anchors', () => {
  test('a point keeps its place on its page across a zoom', () => {
    const before = layoutColumn([LETTER, LETTER], 1, 1, 1000);
    const page1 = before.boxes[1];
    if (page1 === undefined) throw new Error('no page');
    const p = { x: page1.left + page1.width * 0.25, y: page1.top + page1.height * 0.5 };
    const anchor = anchorAt(before, p);
    expect(anchor).toEqual({ page: 1, x: 0.25, y: 0.5 });
    const after = layoutColumn([LETTER, LETTER], 2, 1, 1000);
    const moved = pointOf(after, anchor);
    const box = after.boxes[1];
    expect(moved.x).toBeCloseTo((box?.left ?? 0) + (box?.width ?? 0) * 0.25);
    expect(moved.y).toBeCloseTo((box?.top ?? 0) + (box?.height ?? 0) * 0.5);
  });

  test('the scroll that shows a point is clamped to the column', () => {
    const layout = layoutColumn([LETTER], 1, 1, 1000);
    const viewport = { width: 1000, height: 600 };
    expect(scrollToShow(layout, { x: 500, y: 700 }, { x: 500, y: 300 }, viewport)).toEqual({
      left: 0,
      top: 400,
    });
    expect(scrollToShow(layout, { x: 500, y: 100 }, { x: 500, y: 300 }, viewport).top).toBe(0);
    expect(scrollToShow(layout, { x: 500, y: 9000 }, { x: 0, y: 0 }, viewport).top).toBe(
      layout.height - 600,
    );
  });
});

describe('pointTop', () => {
  test('a point at or near the page’s top shows the page’s edge, one below keeps 8 px above it', () => {
    const page = { height: 1000 };
    expect([-20, 0, 60, 100].map((y) => pointTop(y, page))).toEqual([0, 0, 0, 0]);
    expect(pointTop(500, page)).toBe(492);
    expect(pointTop(1200, page)).toBe(992);
  });
});
