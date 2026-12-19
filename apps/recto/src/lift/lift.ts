/**
 * Where the two renders of a lifted thing go (PF-34, DSN-120), apart from React: the page
 * without the thing over its old place, on the page bitmap's own pixel grid so it lies on the
 * painted page without a seam, and the thing alone, at a resolution that stays sharp up to the
 * largest size a drag can give it.
 */
import { bitmapSide, exactScale } from '@pdf-editor/app-core/engine';
import { type Box, displayRectToUser, type PageFrame } from '@pdf-editor/app-core/viewer';

/** A rect in the page's unrotated user space, points. */
type Rect = ReturnType<typeof displayRectToUser>;
type Rotation = PageFrame['rotation'];

/**
 * The most pixels the thing alone is rendered with (8 MP, 32 MB as RGBA): past it a thing
 * that fills a whole page at a high zoom on a dense screen is drawn a little softer while it
 * moves than once it is dropped.
 */
export const ALONE_PIXELS = 8 * 1024 * 1024;

/** The page's displayed size in points (its unrotated size turned). */
export function displaySize(frame: PageFrame): { width: number; height: number } {
  const odd = frame.rotation === 90 || frame.rotation === 270;
  return odd
    ? { width: frame.size.height, height: frame.size.width }
    : { width: frame.size.width, height: frame.size.height };
}

/** The view's rotation on top of the page's own /Rotate. */
export function viewRotation(frame: PageFrame): Rotation {
  return ((((frame.rotation - (frame.intrinsicRotation ?? 0)) % 360) + 360) % 360) as Rotation;
}

/** The device pixels per point the page is painted at, `box` CSS px wide on screen. */
export function pageScale(frame: PageFrame, boxWidth: number, dpr: number): number {
  return exactScale(boxWidth, displaySize(frame).width, dpr);
}

/** A part of the page on the page bitmap's pixel grid. */
export interface PixelRegion {
  /** What to render, user space. */
  readonly clip: Rect;
  /** Where it lies on the page, CSS px from the page's top left. */
  readonly box: Box;
}

/**
 * The page's pixels under `css` (CSS px of a page `boxWidth` wide), widened to whole device
 * pixels of the page bitmap at `scale` and by one more on each side (a thing's antialiased
 * edge), within the page. Its clip is rendered exactly as a tile is (`reader/tiles.ts`): the
 * engine maps it onto its rounded size at a whole-pixel offset, so its pixels are the page's.
 */
export function pixelRegion(
  frame: PageFrame,
  boxWidth: number,
  dpr: number,
  css: Box,
): PixelRegion {
  const size = displaySize(frame);
  const scale = pageScale(frame, boxWidth, dpr);
  const pageW = bitmapSide(size.width, scale);
  const pageH = bitmapSide(size.height, scale);
  const sx = pageW / size.width;
  const sy = pageH / size.height;
  // CSS px to the bitmap's pixels: the sheet is sized to them.
  const k = pageW / boxWidth;
  const x0 = Math.max(0, Math.floor(css.left * k) - 1);
  const y0 = Math.max(0, Math.floor(css.top * k) - 1);
  const x1 = Math.min(pageW, Math.ceil((css.left + css.width) * k) + 1);
  const y1 = Math.min(pageH, Math.ceil((css.top + css.height) * k) + 1);
  const shown = { left: x0 / sx, top: y0 / sy, width: (x1 - x0) / sx, height: (y1 - y0) / sy };
  return {
    clip: displayRectToUser({ ...frame, scale: 1 }, shown),
    box: { left: x0 / dpr, top: y0 / dpr, width: (x1 - x0) / dpr, height: (y1 - y0) / dpr },
  };
}

/**
 * The device pixels per point to render the thing alone at, `rect` its size in points: at
 * least as fine as the page shows it now (`now`), as fine as it would need to be if a drag
 * made it as large as the page on screen, and at most `ALONE_PIXELS`.
 */
export function aloneScale(
  frame: PageFrame,
  dpr: number,
  rect: { readonly width: number; readonly height: number },
): { readonly now: number; readonly reach: number } {
  const size = displaySize(frame);
  const now = frame.scale * dpr;
  const side = Math.max(rect.width, rect.height, 1e-3);
  const wanted = Math.max(now, (Math.max(size.width, size.height) * now) / side);
  const budget = Math.sqrt(ALONE_PIXELS / Math.max(1e-3, rect.width * rect.height));
  return { now: Math.min(now, budget), reach: Math.min(wanted, budget) };
}

/** The part of the page `sheet` shows on screen, CSS px of a page `page` large; null if none. */
export function shownPart(sheet: Element | null, page: Box): Box | null {
  if (!sheet) return null;
  const at = sheet.getBoundingClientRect();
  if (at.width <= 0 || at.height <= 0) return null;
  const k = page.width / at.width;
  const left = Math.max(0, -at.left);
  const top = Math.max(0, -at.top);
  const right = Math.min(at.width, window.innerWidth - at.left);
  const bottom = Math.min(at.height, window.innerHeight - at.top);
  if (right <= left || bottom <= top) return null;
  return { left: left * k, top: top * k, width: (right - left) * k, height: (bottom - top) * k };
}

/** A copy of one of a page's canvases and where it lies, CSS px of the page. */
export interface Shot {
  readonly canvas: HTMLCanvasElement;
  readonly box: Box;
}

/**
 * The page `sheet` shows as it is now: a copy of each of its painted canvases (the page and its
 * tiles) and where it lies, CSS px of a page `page` large. Held over the page while an undo or a
 * redo carries a mark across it (DSN-128), so the page's next paint, which draws the mark at
 * its new place, is not seen before the mark arrives there.
 */
export function stillOf(sheet: Element | null, page: Box): Shot[] {
  if (!sheet) return [];
  const at = sheet.getBoundingClientRect();
  if (at.width <= 0) return [];
  const k = page.width / at.width;
  return [...sheet.querySelectorAll<HTMLCanvasElement>('canvas[data-layer]')].flatMap((from) => {
    if (from.width === 0 || from.height === 0) return [];
    const canvas = document.createElement('canvas');
    canvas.width = from.width;
    canvas.height = from.height;
    canvas.getContext('2d')?.drawImage(from, 0, 0);
    const r = from.getBoundingClientRect();
    const box = {
      left: (r.left - at.left) * k,
      top: (r.top - at.top) * k,
      width: r.width * k,
      height: r.height * k,
    };
    return [{ canvas, box }];
  });
}
