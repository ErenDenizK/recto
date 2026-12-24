/**
 * The pixels of the drawing layer (DSN-115) that the ink core does not draw itself: where the
 * live canvas lies, the highlighter's line, and the wait for the page to paint what was committed.
 *
 * - **The highlighter** is a constant-width line, round at its ends and joins as the engine
 *   writes a Multiply ink (EmbedPDF's own appearance), stroked on a canvas the layer blends with
 *   Multiply, so black text stays black under it, live as in the file.
 * - **Settling.** A finished stroke stays on a small canvas of its own, drawn from the committed
 *   centre line, until the page has painted it (`whenPainted`): the page canvas, and every tile
 *   over it, repainted after the commit. Then the page's own pixels show it and the canvas goes,
 *   so nothing jumps, flashes or doubles at pen-up.
 */
import type { DeviceBox, InkContext } from '@pdf-editor/app-core/ink';

export interface Point {
  readonly x: number;
  readonly y: number;
}

/** A dropped stroke's canvas waits at most this long for the page to paint it (ms). */
export const SETTLE_MAX_MS = 2000;

/** Where the live canvas lies on a page: CSS px of the page, and its device pixels. */
export interface LivePlace {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
  readonly pixelWidth: number;
  readonly pixelHeight: number;
  /** The device pixel of the page at the canvas's pixel (0, 0). */
  readonly originX: number;
  readonly originY: number;
}

/**
 * The live canvas on a page `rect` (its client origin, its size in CSS px) in a view of
 * `viewWidth` × `viewHeight`: as large as the part of the page in view can ever be, inside the
 * page, over the part in view now. Its size does not change as the page scrolls, nor from one
 * page to another of the same size, so a press only moves it: giving a canvas a new size makes
 * its pixels again, and that, at the first press on each page, held the stroke's first frames
 * back (lane Q2).
 */
export function livePlace(
  rect: {
    readonly left: number;
    readonly top: number;
    readonly width: number;
    readonly height: number;
  },
  viewWidth: number,
  viewHeight: number,
  dpr: number,
): LivePlace {
  const pageWidth = Math.ceil(rect.width * dpr);
  const pageHeight = Math.ceil(rect.height * dpr);
  const pixelWidth = Math.max(1, Math.min(pageWidth, Math.ceil(viewWidth * dpr)));
  const pixelHeight = Math.max(1, Math.min(pageHeight, Math.ceil(viewHeight * dpr)));
  const clamp = (v: number, max: number) => Math.max(0, Math.min(v, max));
  const originX = clamp(Math.floor(Math.max(0, -rect.left) * dpr), pageWidth - pixelWidth);
  const originY = clamp(Math.floor(Math.max(0, -rect.top) * dpr), pageHeight - pixelHeight);
  return {
    left: originX / dpr,
    top: originY / dpr,
    width: pixelWidth / dpr,
    height: pixelHeight / dpr,
    pixelWidth,
    pixelHeight,
    originX,
    originY,
  };
}

/**
 * Strokes `points` (CSS px of the page) `width` CSS px wide in `color` on `ctx`, whose pixel
 * (0, 0) is device pixel (`originX`, `originY`) of the page at `scale` device px a CSS px.
 */
export function strokeLine(
  ctx: InkContext,
  points: readonly Point[],
  width: number,
  color: string,
  scale: number,
  originX: number,
  originY: number,
): void {
  const first = points[0];
  if (!first) return;
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.lineWidth = width * scale;
  ctx.strokeStyle = color;
  ctx.beginPath();
  ctx.moveTo(first.x * scale - originX, first.y * scale - originY);
  // One point: a dot, as a tap leaves.
  if (points.length === 1) ctx.lineTo(first.x * scale - originX + 0.01, first.y * scale - originY);
  for (let i = 1; i < points.length; i++) {
    const p = points[i] as Point;
    ctx.lineTo(p.x * scale - originX, p.y * scale - originY);
  }
  ctx.stroke();
  ctx.restore();
}

/** The whole device-pixel box a line of `points` `width` CSS px wide covers at `scale`. */
export function lineBox(points: readonly Point[], width: number, scale: number): DeviceBox {
  const reach = (width / 2 + 1) * scale;
  let x1 = Infinity;
  let y1 = Infinity;
  let x2 = -Infinity;
  let y2 = -Infinity;
  for (const p of points) {
    x1 = Math.min(x1, p.x * scale - reach);
    y1 = Math.min(y1, p.y * scale - reach);
    x2 = Math.max(x2, p.x * scale + reach);
    y2 = Math.max(y2, p.y * scale + reach);
  }
  const left = Math.floor(x1);
  const top = Math.floor(y1);
  return {
    x1: left,
    y1: top,
    x2: Math.max(left + 1, Math.ceil(x2)),
    y2: Math.max(top + 1, Math.ceil(y2)),
  };
}

/**
 * Calls `done` once the page sheet `sheet` has painted again: its page canvas, and every tile
 * canvas holding pixels, rendered after this call. Called when the commit has resolved, so the
 * page's revision already includes it and any paint from now on shows it. A sheet that is gone,
 * or a paint that never comes (the page scrolled away), lets go after `SETTLE_MAX_MS`. Returns
 * the cancel.
 */
export function whenPainted(sheet: Element | null, done: () => void): () => void {
  let finished = false;
  const seen = new Set<Element>();
  const finish = () => {
    if (finished) return;
    finished = true;
    observer?.disconnect();
    window.clearTimeout(timer);
    done();
  };
  const check = () => {
    if (!sheet) return;
    const page = sheet.querySelector('canvas[data-layer="page"]');
    if (page === null || !seen.has(page)) return;
    // A tile that holds no pixels yet shows the page beneath it, which is new.
    const tiles = sheet.querySelectorAll<HTMLCanvasElement>('canvas[data-layer="tile"]');
    for (const tile of tiles) {
      if (tile.dataset.state === 'rendered' && !seen.has(tile)) return;
    }
    finish();
  };
  const observer =
    sheet === null
      ? null
      : new MutationObserver((records) => {
          for (const record of records) {
            const target = record.target;
            if (target instanceof HTMLCanvasElement && target.dataset.state === 'rendered') {
              seen.add(target);
            }
          }
          check();
        });
  observer?.observe(sheet as Element, {
    attributes: true,
    attributeFilter: ['data-state'],
    subtree: true,
  });
  const timer = window.setTimeout(finish, sheet === null ? 0 : SETTLE_MAX_MS);
  return () => {
    finished = true;
    observer?.disconnect();
    window.clearTimeout(timer);
  };
}
