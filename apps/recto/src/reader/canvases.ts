/**
 * The reader's painted canvases, for whatever draws over the pages and needs them as pixels
 * (the frame's glass refracts what is behind it, GLS-29). Every page and tile canvas the reader
 * mounts registers here, and its revision changes each time it is repainted, so a consumer
 * uploads a texture again only when the pixels changed. Read once per frame; nothing here
 * schedules work.
 */

/** A canvas the reader shows, where it is now, and the revision of its pixels. */
export interface ReaderCanvas {
  readonly canvas: HTMLCanvasElement;
  /** `page` for a whole-page bitmap, `tile` for a sharp tile drawn over it. */
  readonly kind: 'page' | 'tile';
  /** Its box in viewport coordinates (CSS px from the window's top-left, as `getBoundingClientRect`). */
  readonly box: {
    readonly left: number;
    readonly top: number;
    readonly width: number;
    readonly height: number;
  };
  /** Changes whenever the canvas is repainted; never repeats across canvases. */
  readonly revision: number;
}

const mounted = new Map<HTMLCanvasElement, { kind: 'page' | 'tile'; revision: number }>();
let counter = 0;

/** A page or tile canvas mounted; returns its removal. */
export function registerCanvas(canvas: HTMLCanvasElement, kind: 'page' | 'tile'): () => void {
  mounted.set(canvas, { kind, revision: 0 });
  return () => {
    mounted.delete(canvas);
  };
}

/** The canvas was repainted (a new bitmap drawn into it). */
export function notePainted(canvas: HTMLCanvasElement): void {
  const entry = mounted.get(canvas);
  if (entry === undefined) return;
  counter += 1;
  entry.revision = counter;
}

/**
 * The page and tile canvases that hold pixels, are shown and intersect the window's viewport, pages
 * before tiles (the order to draw them in), with their boxes in viewport coordinates. The boxes
 * include a zoom gesture's transform, so they follow the pages as the fingers move.
 */
export function readerCanvases(): ReaderCanvas[] {
  const pages: ReaderCanvas[] = [];
  const tiles: ReaderCanvas[] = [];
  const width = window.innerWidth;
  const height = window.innerHeight;
  for (const [canvas, { kind, revision }] of mounted) {
    if (revision === 0 || canvas.width === 0) continue;
    // A sheet hidden while its page is in flight (DSN-119) is not behind the glass.
    if ('checkVisibility' in canvas && !canvas.checkVisibility({ visibilityProperty: true }))
      continue;
    const rect = canvas.getBoundingClientRect();
    if (rect.right <= 0 || rect.bottom <= 0 || rect.left >= width || rect.top >= height) continue;
    const entry: ReaderCanvas = {
      canvas,
      kind,
      box: { left: rect.left, top: rect.top, width: rect.width, height: rect.height },
      revision,
    };
    (kind === 'page' ? pages : tiles).push(entry);
  }
  return [...pages, ...tiles];
}
