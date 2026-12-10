/**
 * Content for a jump's landing (motion-2026-10 viewer.md §1): a far jump glides its last half
 * screen over pages that were never rendered, which used to show as white sheets. As the jump
 * starts, the target page is asked for at the exact scale its canvas will ask for (so the
 * canvas finds it in the cache and draws it on mount), and its neighbours at a quarter of it
 * (a soft preview the canvas draws at once and sharpens later), all at the page priority of the
 * render queue. A newer jump aborts what an older one still waits for; a bitmap already cached
 * costs nothing. The engine's cache, queue and render scales come in as a `PrefetchEngine`.
 */
import type { Rotation, SourceId } from '@pdf-editor/document-model';

/** A render the prefetch asks for (the engine's `RenderRequest`, at the page priority). */
export interface PrefetchRender {
  readonly sourceId: SourceId;
  readonly index: number;
  readonly rotation: Rotation;
  readonly bucket: number;
  readonly priority: number;
  readonly signal: AbortSignal;
}

/**
 * What the prefetch needs of the engine: its bitmap cache and render queue (`EngineService`'s
 * `peek` and `renderPage`, `RENDER_PRIORITY.page`) and its render scales (the engine's
 * `render-scale.ts`), so the target is asked for at exactly the scale its canvas will ask for.
 */
export interface PrefetchEngine {
  /** Whether a bitmap of the page at `bucket` is cached (truthy when it is). */
  peek(sourceId: SourceId, index: number, rotation: Rotation, bucket: number): unknown;
  /** Asks for a render; the prefetch does not wait for it. */
  renderPage(request: PrefetchRender): unknown;
  /** The render queue's page priority. */
  readonly pagePriority: number;
  sheetSize(
    widthPt: number,
    heightPt: number,
    cssScale: number,
    dpr: number,
  ): { readonly width: number };
  exactScale(cssWidth: number, widthPt: number, dpr: number): number;
  chooseScale(scale: number, widthPt: number, heightPt: number): number;
  chooseBucket(scale: number, widthPt: number, heightPt: number): number;
}

/** A page to prefetch: its source page and its displayed size in points. */
export interface PrefetchPage {
  readonly sourceId: SourceId;
  readonly index: number;
  readonly rotation: Rotation;
  readonly widthPt: number;
  readonly heightPt: number;
}

/** Neighbours render at this fraction of the exact scale. */
const PREVIEW_FRACTION = 0.25;

let running: AbortController | null = null;

/**
 * Renders `target` at its exact scale and `neighbours` at a preview scale on `engine`, for a
 * Read view at `cssScale` CSS px per point (module header). Returns how many renders it asked
 * for.
 */
export function prefetchLanding(
  engine: PrefetchEngine,
  target: PrefetchPage | undefined,
  neighbours: readonly PrefetchPage[],
  cssScale: number,
  dpr = window.devicePixelRatio || 1,
): number {
  running?.abort();
  const controller = new AbortController();
  running = controller;
  let asked = 0;
  const ask = (page: PrefetchPage, bucket: number) => {
    if (engine.peek(page.sourceId, page.index, page.rotation, bucket)) return;
    asked += 1;
    engine.renderPage({
      sourceId: page.sourceId,
      index: page.index,
      rotation: page.rotation,
      bucket,
      priority: engine.pagePriority,
      signal: controller.signal,
    });
  };
  const exactOf = (page: PrefetchPage) => {
    const { width } = engine.sheetSize(page.widthPt, page.heightPt, cssScale, dpr);
    return engine.chooseScale(
      engine.exactScale(width, page.widthPt, dpr),
      page.widthPt,
      page.heightPt,
    );
  };
  if (target) ask(target, exactOf(target));
  for (const page of neighbours) {
    ask(page, engine.chooseBucket(exactOf(page) * PREVIEW_FRACTION, page.widthPt, page.heightPt));
  }
  return asked;
}
