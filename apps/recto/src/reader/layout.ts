/**
 * The reader's page column as pure numbers: where each page sits at a zoom, which pages a
 * scroll position shows, which ones stay mounted, the fit zooms, and the anchor a zoom keeps in
 * place. `Reader.tsx` lays out from here; nothing here touches the DOM.
 *
 * Every sheet is snapped to whole device pixels (`sheetSize`), and so are the offsets (the
 * gaps and padding are whole CSS px and the sheets are multiples of a device pixel), so the
 * exact-scale bitmap of each page lands 1:1 on the screen and is never resampled.
 */
import { MAX_ZOOM, MIN_ZOOM } from '@pdf-editor/app-core/viewer';
import { sheetSize } from '@pdf-editor/app-core/engine';

/** CSS pixels per PDF point at 100 % (a 96 dpi CSS inch over 72 points). */
export const CSS_PX_PER_PT = 96 / 72;
/** Room left and right of the widest page, CSS px. */
export const PAD_X = 24;
/** Room above the first page and below the last, CSS px. */
export const PAD_Y = 24;
/** Space between pages, CSS px: the approved frame's (DSN-102, DSN-105). */
export const GAP = 40;
/** The room a column keeps round its pages and between them. */
export interface Room {
  readonly padX: number;
  readonly gap: number;
}
/** The desktop's and the tablet's; a phone's pages run from edge to edge (DSN-141). */
const ROOM: Room = { padX: PAD_X, gap: GAP };
/**
 * Pages mounted beyond the viewport, in viewport heights above and below: the neighbours
 * render before they scroll in, and everything further away gives its canvas back.
 */
export const OVERSCAN_SCREENS = 1;

/** A page's displayed size in points (rotation applied). */
export interface PageSize {
  readonly width: number;
  readonly height: number;
}

/** A box in column CSS px (the scroll content's coordinates). */
export interface Box {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

export interface ColumnLayout {
  readonly boxes: readonly Box[];
  /** The column's size: at least the viewport's width. */
  readonly width: number;
  readonly height: number;
}

/** Inclusive page indices; `last < first` when there are no pages. */
export interface PageRange {
  readonly first: number;
  readonly last: number;
}

const snap = (value: number, dpr: number) => Math.round(value * dpr) / dpr;

/** Lays the pages out top to bottom, centred, at `zoom` (1 = 100 %) on a `dpr` screen. */
export function layoutColumn(
  sizes: readonly PageSize[],
  zoom: number,
  dpr: number,
  viewportWidth: number,
  room: Room = ROOM,
): ColumnLayout {
  const cssScale = zoom * CSS_PX_PER_PT;
  const sheets = sizes.map((size) => sheetSize(size.width, size.height, cssScale, dpr));
  let widest = 0;
  for (const sheet of sheets) widest = Math.max(widest, sheet.width);
  const width = Math.max(viewportWidth, widest + 2 * room.padX);
  const boxes: Box[] = [];
  let top = PAD_Y;
  for (const sheet of sheets) {
    boxes.push({ left: snap((width - sheet.width) / 2, dpr), top, ...sheet });
    top += sheet.height + room.gap;
  }
  const height = sheets.length === 0 ? 2 * PAD_Y : top - room.gap + PAD_Y;
  return { boxes, width, height };
}

/** Whether every page lies in `b` where it does in `a`. */
export const sameColumn = (a: ColumnLayout, b: ColumnLayout): boolean =>
  a.width === b.width &&
  a.height === b.height &&
  a.boxes.length === b.boxes.length &&
  a.boxes.every((box, i) => {
    const other = b.boxes[i];
    return (
      box.left === other?.left &&
      box.top === other.top &&
      box.width === other.width &&
      box.height === other.height
    );
  });

/** The zooms that fit the widest page's width, and the tallest page whole, in the viewport. */
export function fitZooms(
  sizes: readonly PageSize[],
  viewportWidth: number,
  viewportHeight: number,
  room: Room = ROOM,
): { readonly width: number; readonly page: number } {
  let widest = 1;
  let tallest = 1;
  for (const size of sizes) {
    widest = Math.max(widest, size.width);
    tallest = Math.max(tallest, size.height);
  }
  const clamp = (zoom: number) => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom));
  const byWidth = (viewportWidth - 2 * room.padX) / (widest * CSS_PX_PER_PT);
  const byHeight = (viewportHeight - 2 * PAD_Y) / (tallest * CSS_PX_PER_PT);
  return { width: clamp(byWidth), page: clamp(Math.min(byWidth, byHeight)) };
}

/**
 * The pages all of one width, each as high as its shape makes it: on a phone every page fills the
 * screen from edge to edge, whatever size it would print at, and a plan on A0 is as far from the
 * zoom's limits as a letter (DSN-141). An A4 page keeps its own size.
 */
export function evenSizes(sizes: readonly PageSize[]): readonly PageSize[] {
  return sizes.map(({ width, height }) => ({
    width: EVEN_WIDTH,
    height: (height * EVEN_WIDTH) / width,
  }));
}
const EVEN_WIDTH = 595;

/**
 * How a document opened for the first time is shown (DSN-105): at 100 %, its pages at their
 * printed size, unless the widest page at 100 % does not fit the viewport's width; then fit
 * width. A remembered zoom wins over this (`Reader.tsx`).
 */
export function startFit(sizes: readonly PageSize[], viewportWidth: number): 'width' | null {
  let widest = 1;
  for (const size of sizes) widest = Math.max(widest, size.width);
  return widest * CSS_PX_PER_PT + 2 * PAD_X > viewportWidth ? 'width' : null;
}

/** The first page whose bottom edge is below `y` (binary search; `boxes.length` when none). */
function firstEndingBelow(boxes: readonly Box[], y: number): number {
  let lo = 0;
  let hi = boxes.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    const box = boxes[mid];
    if (box !== undefined && box.top + box.height <= y) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/**
 * The pages that reach into the band from `top` to `bottom` (column px). A band that falls
 * between two pages, or past either end, gets the nearest page, so a range is never empty
 * while there are pages.
 */
export function pagesInBand(boxes: readonly Box[], top: number, bottom: number): PageRange {
  const count = boxes.length;
  if (count === 0) return { first: 0, last: -1 };
  const first = Math.min(count - 1, firstEndingBelow(boxes, top));
  let last = Math.min(count - 1, firstEndingBelow(boxes, bottom));
  // `last` may start below the band: step back to the last page that starts above its end.
  while (last > first && (boxes[last]?.top ?? 0) >= bottom) last -= 1;
  return { first, last };
}

/**
 * The pages to mount for a viewport at `scrollTop` of height `viewportHeight`: those in view
 * plus `OVERSCAN_SCREENS` of neighbours each way, and at least the page before and the page
 * after (a page taller than the screen still has its neighbour ready). While a zoom gesture
 * shrinks the column to `minScale` of its size, the band grows so the shrunk pages still cover
 * the viewport.
 */
export function mountedPages(
  boxes: readonly Box[],
  scrollTop: number,
  viewportHeight: number,
  minScale = 1,
  overscan = OVERSCAN_SCREENS,
): PageRange {
  const reach = viewportHeight * (overscan + Math.max(0, 1 / minScale - 1));
  const band = pagesInBand(boxes, scrollTop - reach, scrollTop + viewportHeight + reach);
  const shown = pagesInBand(boxes, scrollTop, scrollTop + viewportHeight);
  if (band.last < band.first) return band;
  return {
    first: Math.max(0, Math.min(band.first, shown.first - 1)),
    last: Math.min(boxes.length - 1, Math.max(band.last, shown.last + 1)),
  };
}

/** The most visible page between `top` and `bottom`; the first one on a tie. */
export function mostVisiblePage(boxes: readonly Box[], top: number, bottom: number): number {
  const { first, last } = pagesInBand(boxes, top, bottom);
  let best = first;
  let bestShown = Number.NEGATIVE_INFINITY;
  for (let i = first; i <= last; i++) {
    const box = boxes[i];
    if (box === undefined) continue;
    const shown = Math.min(box.top + box.height, bottom) - Math.max(box.top, top);
    if (shown > bestShown + 0.5) {
      best = i;
      bestShown = shown;
    }
  }
  return best;
}

/** A point of the document a zoom keeps in place: a page and where on it, as fractions. */
export interface Anchor {
  readonly page: number;
  readonly x: number;
  readonly y: number;
}

/**
 * The anchor of column point `p`: the page under it (in a gap, the one below; past the end,
 * the last) and its place on that page as fractions of the page's size, which may fall outside
 * 0…1 for a point in the margin.
 */
export function anchorAt(layout: ColumnLayout, p: { readonly x: number; readonly y: number }) {
  const { first } = pagesInBand(layout.boxes, p.y, p.y);
  const box = layout.boxes[first];
  if (box === undefined) return { page: 0, x: 0, y: 0 };
  return {
    page: first,
    x: (p.x - box.left) / box.width,
    y: (p.y - box.top) / box.height,
  } satisfies Anchor;
}

/** Where an anchor is in a (new) layout, in column px. */
export function pointOf(layout: ColumnLayout, anchor: Anchor): { x: number; y: number } {
  const box = layout.boxes[anchor.page];
  if (box === undefined) return { x: 0, y: 0 };
  return { x: box.left + anchor.x * box.width, y: box.top + anchor.y * box.height };
}

/**
 * The scroll position that shows column point `point` at viewport position `at`, clamped to
 * what a column of `layout`'s size can scroll to in a `viewport`-sized scroller.
 */
export function scrollToShow(
  layout: ColumnLayout,
  point: { readonly x: number; readonly y: number },
  at: { readonly x: number; readonly y: number },
  viewport: { readonly width: number; readonly height: number },
): { left: number; top: number } {
  const maxLeft = Math.max(0, layout.width - viewport.width);
  const maxTop = Math.max(0, layout.height - viewport.height);
  return {
    left: Math.min(maxLeft, Math.max(0, point.x - at.x)),
    top: Math.min(maxTop, Math.max(0, point.y - at.y)),
  };
}

/** A link's point in this share of its page from the top is the page's top (DSN-148). */
const NEAR_TOP = 0.1;
/** The room a link's point keeps above it, besides the page's gap to the top bar, CSS px. */
const BREATH = 8;

/**
 * How far below its page's top edge a landing on a link's point `y` (CSS px on a page of `box`'s
 * height) puts the view (DSN-148): at the edge for a point at or near it, so that the page is
 * whole as when one goes to a page; else at the point, a little room kept above its line.
 */
export function pointTop(y: number, box: { readonly height: number }): number {
  return y <= box.height * NEAR_TOP ? 0 : Math.min(y, box.height) - BREATH;
}
