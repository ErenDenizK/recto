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

/**
 * Calls `run` once page `index` inside `root` shows something of itself (a first, coarse picture
 * will do), or after `patience` ms: what brings it on screen then never shows an empty sheet that
 * fills afterwards (DSN-141). Any page when no index is given. Returns what gives up waiting.
 */
export function whenPainted(
  root: HTMLElement,
  index: number | undefined,
  patience: number,
  run: () => void,
): () => void {
  const page = index === undefined ? '[data-page-index]' : `[data-page-index="${index}"]`;
  const painted = `${page} canvas[data-layer='page']:not([data-state='placeholder'])`;
  if (root.querySelector(painted) !== null) {
    run();
    return () => undefined;
  }
  const stop = () => {
    observer.disconnect();
    clearTimeout(timer);
  };
  const go = () => {
    stop();
    run();
  };
  const observer = new MutationObserver(() => {
    if (root.querySelector(painted) !== null) go();
  });
  observer.observe(root, { subtree: true, childList: true, attributeFilter: ['data-state'] });
  const timer = setTimeout(go, patience);
  return stop;
}

/**
 * Lays a still picture of what the reader shows over it, so a jump to another page passes from one
 * to the other and not through blank paper (DSN-141). Returns what fades it out.
 */
export function holdLast(viewport: HTMLElement): () => void {
  const last = document.createElement('canvas');
  const view = viewport.getBoundingClientRect();
  const scale = Math.min(2, window.devicePixelRatio || 1);
  last.width = Math.round(view.width * scale);
  last.height = Math.round(view.height * scale);
  const context = last.getContext('2d');
  if (!context || !viewport.parentElement) return () => undefined;
  context.scale(scale, scale);
  for (const { canvas, box } of readerCanvases()) {
    context.drawImage(canvas, box.left - view.left, box.top - view.top, box.width, box.height);
  }
  last.setAttribute('aria-hidden', 'true');
  last.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none';
  viewport.after(last);
  return () => {
    if (!last.isConnected) return;
    const fade = last.animate({ opacity: [1, 0] }, { duration: 160, easing: 'ease' });
    const gone = () => last.remove();
    fade.finished.then(gone, gone);
  };
}
