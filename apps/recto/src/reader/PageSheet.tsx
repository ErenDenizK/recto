/**
 * One page of the reader: a white sheet at its laid-out box, and a canvas the engine's bitmap
 * is drawn into. Carried over from the old app's `PageCanvas` and `TiledPage` (their technique,
 * not their look):
 *
 * - **Exact scale.** The page renders at exactly the sheet's device pixels per point
 *   (`chooseScale(exactScale(…))`), and the sheet is snapped to device pixels (`layout.ts`), so
 *   the bitmap lands 1:1 and the browser never resamples the glyphs.
 * - **Never bare.** An exact bitmap in the cache is drawn at once; else the best cached scale is
 *   drawn stretched (`preview`); else, once anything has rendered in this session, a quarter-scale
 *   render comes first (a sixteenth of the pixels), and the sharp render replaces it. The very
 *   first bitmap of a session is the first page's own, so the first sharp page is not delayed.
 * - **Arrival.** Until its first bitmap a sheet is quiet paper (the frame dresses it so); the
 *   first bitmap fades the page in over the tokens' `--pop-in` instead of popping it onto a white
 *   sheet (DSN-126). A sheet hidden under a page flying in from the pages mode (DSN-119) shows at
 *   once: the flight's copy is what is seen until then.
 * - **Under a flight.** A sheet that comes hidden under its picture from the pages mode is drawn
 *   one frame later: the picture is what is seen, and drawing the page first kept the flight on
 *   the ground (DSN-153).
 * - **Zoom.** During a gesture the reader scales the column by `transform`, so the canvas shows
 *   what it has. Once the zoom is committed the sheet takes its new size (the bitmap stretches)
 *   and the sharp render is asked for after `ZOOM_RENDER_DELAY_MS`, so a run of key presses
 *   renders once.
 * - **Tiles.** Above Read mode's whole-page budget (`READ_BITMAP_PIXELS`, PF-19) the page bitmap
 *   is capped and the part near the viewport is covered with exact-scale tiles (`tiles.ts`).
 * - **Edits.** An edit of the page bumps its revision in the engine service; the canvas keeps its
 *   pixels and asks for the page again, so the change shows without a blank.
 * - **Release.** Unmounting aborts the request and empties the canvas, so its memory goes at once;
 *   the engine's bitmap cache keeps the bitmap for a page scrolled back to.
 *
 * The canvas exposes `data-state` (placeholder | preview | rendered | error; "rendered" only at
 * the requested scale) and `data-bucket` (the scale it shows), which the tests wait on.
 */
import {
  bitmapSide,
  type CachedBitmap,
  chooseBucket,
  chooseScale,
  exactScale,
  getEngineService,
  pageCutout,
  READ_BITMAP_PIXELS,
  RENDER_PRIORITY,
} from '@pdf-editor/app-core/engine';
import { displayRectToUser, type PageFrame } from '@pdf-editor/app-core/viewer';
import type { Rotation, SourceId, VirtualPage } from '@pdf-editor/app-core/workspace';
import { useEffect, useRef, useState } from 'react';

import { notePainted, registerCanvas } from './canvases';
import type { Box } from './layout';
import styles from './Reader.module.css';
import { usePageRevision } from './page-revision';
import { usePageText } from './text/pages';
import { TextLayer } from './text/TextLayer';
import { needsTiles, type Tile, TILE_PX, tilesFor } from './tiles';

/** Wait after a committed zoom before the sharp render is asked for. */
export const ZOOM_RENDER_DELAY_MS = 80;
/** The placeholder render's scale, as a fraction of the page's exact scale. */
const SOFT_FRACTION = 0.25;
/** Room around the viewport (CSS px) in which tiles are prepared. */
const TILE_MARGIN_PX = 256;

type DrawState = 'placeholder' | 'preview' | 'rendered' | 'error';

/**
 * A page's first bitmap: the sheet, quiet until now, and the bitmap fade in over `--pop-in` on
 * `--ease` (DSN-126). Read while the canvas is still a placeholder, so the sheet's quiet look is
 * where the fade starts; returns its start, or nothing for a sheet not shown (a flight's copy over
 * it shows instead) or no time to fade in.
 */
function arrival(canvas: HTMLCanvasElement): (() => void) | undefined {
  const sheet = canvas.parentElement;
  if (
    !sheet ||
    ('checkVisibility' in sheet && !sheet.checkVisibility({ visibilityProperty: true }))
  )
    return undefined;
  const style = getComputedStyle(sheet);
  // A time token reads as written, in ms or s.
  const time = style.getPropertyValue('--pop-in').trim();
  const ms = Number.parseFloat(time) * (time.endsWith('ms') ? 1 : 1000);
  if (!(ms > 0)) return undefined;
  const timing = { duration: ms, easing: style.getPropertyValue('--ease').trim() || 'ease' };
  const { opacity: quiet, backgroundColor: paper } = style;
  return () => {
    // The paper stays under it until it is all there (`.sheet`, Reader.module.css).
    sheet.animate({ opacity: [quiet, '1'], backgroundColor: [paper, paper] }, timing);
    canvas.animate({ opacity: [0, 1] }, timing);
  };
}

function draw(canvas: HTMLCanvasElement, entry: CachedBitmap, state: DrawState): boolean {
  const { bitmap } = entry;
  // Closed by an eviction race: ask again.
  if (bitmap.width === 0) return false;
  const arrive =
    canvas.dataset.layer === 'page' && canvas.dataset.state === 'placeholder'
      ? arrival(canvas)
      : undefined;
  try {
    if (canvas.width !== bitmap.width) canvas.width = bitmap.width;
    if (canvas.height !== bitmap.height) canvas.height = bitmap.height;
    const context = canvas.getContext('2d');
    if (!context) return false;
    context.drawImage(bitmap, 0, 0);
  } catch {
    return false;
  }
  canvas.dataset.state = state;
  canvas.dataset.bucket = String(entry.bucket);
  notePainted(canvas);
  arrive?.();
  return true;
}

/** Registers `canvas` with the painted-canvas list and empties it on unmount. */
function useRegistered(kind: 'page' | 'tile') {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const unregister = registerCanvas(canvas, kind);
    return () => {
      unregister();
      // Give the backing store back now rather than at garbage collection.
      canvas.width = 0;
      canvas.height = 0;
    };
  }, [kind]);
  return ref;
}

export interface PageSheetProps {
  /** The source page drawn; undefined for a page with no source (drawn as a blank sheet). */
  readonly sourceId: SourceId | undefined;
  readonly index: number;
  /** Rotation on top of the page's /Rotate (`VirtualPage.rotation`). */
  readonly rotation: Rotation;
  /** The page's own crop (PF-59). */
  readonly crop: VirtualPage['cropBox'];
  /** The overlay frame of the page (rotation, CropBox origin), for the tiles' clips. */
  readonly frame: PageFrame;
  /** Displayed size in points. */
  readonly widthPt: number;
  readonly heightPt: number;
  readonly box: Box;
  readonly dpr: number;
  /** In view (`RENDER_PRIORITY.page`) or a neighbour (`RENDER_PRIORITY.visible`). */
  readonly priority: number;
  readonly pageNumber: number;
  readonly label: string;
  /** The page whose text is laid over it, to select, copy and hear (DSN-162): only in reading. */
  readonly read: VirtualPage | undefined;
}

export function PageSheet(props: PageSheetProps) {
  const { box, widthPt, heightPt, dpr, sourceId } = props;
  const revision = usePageRevision(sourceId, props.index);
  const text = usePageText(props.read, revision, props.priority >= RENDER_PRIORITY.page);
  const tiled = sourceId !== undefined && needsTiles(box.width, widthPt, heightPt, dpr);
  return (
    <div
      className={styles.sheet}
      // A page with its text is read by a screen reader; one without is a picture with a name.
      role={text !== undefined && text.lines.length > 0 ? 'group' : 'img'}
      aria-label={props.label}
      data-page-index={props.pageNumber - 1}
      style={{ left: box.left, top: box.top, width: box.width, height: box.height }}
    >
      {sourceId === undefined ? null : <PageCanvas {...props} sourceId={sourceId} />}
      {tiled ? <TileLayer {...props} sourceId={sourceId} /> : null}
      {text === undefined ? null : (
        <TextLayer
          text={text}
          pageIndex={props.pageNumber - 1}
          widthPt={widthPt}
          heightPt={heightPt}
          scale={box.width / widthPt}
        />
      )}
    </div>
  );
}

function PageCanvas({
  sourceId,
  index,
  rotation,
  crop,
  widthPt,
  heightPt,
  box,
  dpr,
  priority,
}: PageSheetProps & { readonly sourceId: SourceId }) {
  const ref = useRegistered('page');
  const revision = usePageRevision(sourceId, index);
  /** The page (source:index:rotation:crop) the canvas shows. */
  const shown = useRef('');
  /** The scale last asked for: only a change of it waits (a zoom). */
  const asked = useRef<number | null>(null);
  const bucket = chooseScale(
    exactScale(box.width, widthPt, dpr),
    widthPt,
    heightPt,
    READ_BITMAP_PIXELS,
  );

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const service = getEngineService();
    const cutout = pageCutout({ cropBox: crop });
    const page = `${sourceId}:${index}:${rotation}:${cutout?.tile ?? ''}`;
    if (shown.current !== page) {
      // Another page: never show its pixels in the new shape.
      canvas.width = 0;
      canvas.height = 0;
      canvas.dataset.state = 'placeholder';
      delete canvas.dataset.bucket;
      shown.current = page;
      asked.current = null;
    }
    const controller = new AbortController();
    let cancelled = false;
    let timer: number | undefined;
    const show = () => {
      const hit = service.peek(sourceId, index, rotation, bucket, cutout?.tile);
      if (hit && draw(canvas, hit, 'rendered')) {
        asked.current = bucket;
        return;
      }
      if (canvas.dataset.state === 'rendered') canvas.dataset.state = 'preview';
      const shownBucket = Number(canvas.dataset.bucket ?? 0);
      const preview = service.preview(sourceId, index, rotation, bucket, cutout?.tile);
      if (preview && preview.bucket > shownBucket && preview.bucket !== bucket) {
        draw(canvas, preview, 'preview');
      }

      const render = (scale: number) =>
        service.renderPage({
          sourceId,
          index,
          rotation,
          bucket: scale,
          priority,
          signal: controller.signal,
          ...cutout,
        });
      if (
        canvas.dataset.state === 'placeholder' &&
        service.cacheStats.entries > 0 &&
        priority >= RENDER_PRIORITY.page
      ) {
        void render(chooseBucket(bucket * SOFT_FRACTION, widthPt, heightPt)).then((result) => {
          if (cancelled || !result.ok || canvas.dataset.state !== 'placeholder') return;
          draw(canvas, result.value, 'preview');
        });
      }
      const request = () => {
        asked.current = bucket;
        void render(bucket).then((result) => {
          if (cancelled) return;
          if (result.ok) draw(canvas, result.value, 'rendered');
          else if (result.error.code !== 'aborted' && canvas.dataset.state === 'placeholder') {
            canvas.dataset.state = 'error';
          }
        });
      };
      const zoomed = asked.current !== null && asked.current !== bucket;
      if (zoomed && canvas.dataset.state === 'preview') {
        timer = window.setTimeout(request, ZOOM_RENDER_DELAY_MS);
      } else {
        request();
      }
    };
    // Hidden by the flight before this effect runs; a timer set in a frame runs after its paint.
    const covered = canvas.parentElement?.style.visibility === 'hidden';
    const frame = covered
      ? requestAnimationFrame(() => {
          timer = window.setTimeout(show, 0);
        })
      : undefined;
    if (!covered) show();
    return () => {
      cancelled = true;
      if (frame !== undefined) cancelAnimationFrame(frame);
      window.clearTimeout(timer);
      // After the next run (if any) has joined the same job, so a priority change never
      // restarts a running render.
      queueMicrotask(() => controller.abort());
    };
  }, [ref, sourceId, index, rotation, crop, bucket, priority, widthPt, heightPt, revision]);

  return (
    <canvas
      ref={ref}
      className={styles.canvas}
      data-layer="page"
      data-state="placeholder"
      aria-hidden="true"
    />
  );
}

/** The tiles that cover the part of a capped page near the viewport. */
function TileLayer({
  sourceId,
  index,
  rotation,
  crop,
  frame,
  widthPt,
  heightPt,
  box,
  dpr,
}: PageSheetProps & { readonly sourceId: SourceId }) {
  const ref = useRef<HTMLDivElement>(null);
  const [tiles, setTiles] = useState<readonly Tile[]>([]);
  const scale = exactScale(box.width, widthPt, dpr);

  useEffect(() => {
    const layer = ref.current;
    const viewport = layer?.closest<HTMLElement>('[data-reader-viewport]');
    if (!layer || !viewport) return;
    let frameId = 0;
    let key = '';
    const update = () => {
      frameId = 0;
      const page = layer.getBoundingClientRect();
      const view = viewport.getBoundingClientRect();
      // The page's on-screen scale (a zoom gesture's transform included) maps the view to points.
      const shownPerPt = page.width / widthPt;
      const next = tilesFor({ width: widthPt, height: heightPt }, scale, {
        left: (view.left - TILE_MARGIN_PX - page.left) / shownPerPt,
        top: (view.top - TILE_MARGIN_PX - page.top) / shownPerPt,
        right: (view.right + TILE_MARGIN_PX - page.left) / shownPerPt,
        bottom: (view.bottom + TILE_MARGIN_PX - page.top) / shownPerPt,
      });
      const nextKey = next.map((t) => `${t.col},${t.row}`).join(';');
      if (nextKey !== key) {
        key = nextKey;
        setTiles(next);
      }
    };
    const schedule = () => {
      if (frameId === 0) frameId = requestAnimationFrame(update);
    };
    update();
    viewport.addEventListener('scroll', schedule, { passive: true });
    const observer = new ResizeObserver(schedule);
    observer.observe(viewport);
    return () => {
      viewport.removeEventListener('scroll', schedule);
      observer.disconnect();
      if (frameId !== 0) cancelAnimationFrame(frameId);
    };
  }, [scale, widthPt, heightPt]);

  return (
    <div ref={ref} className={styles.tiles} aria-hidden="true">
      {tiles.map((tile) => (
        <TileCanvas
          key={`${scale}:${tile.col},${tile.row}`}
          sourceId={sourceId}
          index={index}
          rotation={rotation}
          crop={crop}
          frame={frame}
          scale={scale}
          dpr={dpr}
          tile={tile}
        />
      ))}
    </div>
  );
}

function TileCanvas({
  sourceId,
  index,
  rotation,
  crop,
  frame,
  scale,
  dpr,
  tile,
}: {
  readonly sourceId: SourceId;
  readonly index: number;
  readonly rotation: Rotation;
  readonly crop: VirtualPage['cropBox'];
  readonly frame: PageFrame;
  /** Device pixels per point: the page's exact scale. */
  readonly scale: number;
  readonly dpr: number;
  readonly tile: Tile;
}) {
  const ref = useRegistered('tile');
  const revision = usePageRevision(sourceId, index);
  const { col, row, left, top, width, height } = tile;
  const { originX, originY, rotation: total } = frame;
  const { width: unrotatedWidth, height: unrotatedHeight } = frame.size;

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const controller = new AbortController();
    const clip = displayRectToUser(
      {
        size: { width: unrotatedWidth, height: unrotatedHeight },
        originX,
        originY,
        rotation: total,
        scale: 1,
      },
      { left, top, width, height },
    );
    void getEngineService()
      .renderPage({
        sourceId,
        index,
        rotation,
        bucket: scale,
        priority: RENDER_PRIORITY.page,
        signal: controller.signal,
        clip,
        // A cropped page has a grid of its own: its tiles are not the whole page's.
        tile: `t${TILE_PX}:${col},${row}${pageCutout({ cropBox: crop })?.tile ?? ''}`,
      })
      .then((result) => {
        if (controller.signal.aborted || !result.ok) return;
        draw(canvas, result.value, 'rendered');
      });
    return () => controller.abort();
  }, [
    ref,
    sourceId,
    index,
    rotation,
    crop,
    scale,
    unrotatedWidth,
    unrotatedHeight,
    originX,
    originY,
    total,
    col,
    row,
    left,
    top,
    width,
    height,
    revision,
  ]);

  // Whole device pixels on the sheet, sized like the bitmap the engine renders for the clip,
  // so the tile maps 1:1.
  return (
    <canvas
      ref={ref}
      className={styles.tile}
      data-layer="tile"
      data-state="placeholder"
      style={{
        left: Math.round(left * scale) / dpr,
        top: Math.round(top * scale) / dpr,
        width: bitmapSide(width, scale) / dpr,
        height: bitmapSide(height, scale) / dpr,
      }}
    />
  );
}
