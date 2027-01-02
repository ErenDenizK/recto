/**
 * One thumbnail's pixels: the engine's bitmap of the page at the grid's shared thumbnail bucket
 * (app-core `thumbnailRequest`), drawn into a canvas that fills the sheet. A cached bitmap at the
 * bucket is drawn at once, else the best cached scale stretched, then the render replaces it.
 * Unmounting aborts the request and empties the canvas (once it has landed, when it flies on into
 * the reader, `flight.ts`); the engine's cache keeps the bitmap.
 * A page that changes while it is shown (a mark undone here, the marks of an extracted page
 * coming after it) keeps its pixels until it is drawn again, as in the reader.
 * The canvas registers with the reader's painted-canvas list, so the frame's glass refracts the
 * grid as it does the pages (GLS-29).
 *
 * `data-state` (placeholder | preview | rendered | error) is what the tests wait on.
 */
import { type CachedBitmap, getEngineService, pageCutout } from '@pdf-editor/app-core/engine';
import type { Rotation, SourceId, VirtualPage } from '@pdf-editor/app-core/workspace';
import { useEffect, useRef } from 'react';

import { notePainted, registerCanvas } from '../reader/canvases';
import { usePageRevision } from '../reader/page-revision';
import { flownAway } from './flight';
import styles from './pages.module.css';

type DrawState = 'placeholder' | 'preview' | 'rendered' | 'error';

/** Draws `entry` at `bucket` at most: a page's reading bitmap is no thumbnail to carry about. */
function draw(
  canvas: HTMLCanvasElement,
  entry: CachedBitmap,
  bucket: number,
  state: DrawState,
): boolean {
  const { bitmap } = entry;
  // Closed by an eviction race: ask again.
  if (bitmap.width === 0) return false;
  try {
    const scale = Math.min(1, bucket / entry.bucket);
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));
    if (canvas.width !== width) canvas.width = width;
    if (canvas.height !== height) canvas.height = height;
    const context = canvas.getContext('2d');
    if (!context) return false;
    context.imageSmoothingQuality = 'high';
    context.drawImage(bitmap, 0, 0, width, height);
  } catch {
    return false;
  }
  canvas.dataset.state = state;
  notePainted(canvas);
  return true;
}

/**
 * Redraws the canvas's pixels turned `degrees` clockwise (a multiple of 90), as a preview of the
 * page in its new rotation; false when there is nothing to turn.
 */
function turnPixels(canvas: HTMLCanvasElement, degrees: number): boolean {
  const turn = (((degrees % 360) + 360) % 360) / 90;
  const copy = document.createElement('canvas');
  copy.width = canvas.width;
  copy.height = canvas.height;
  const from = copy.getContext('2d');
  if (!from) return false;
  from.drawImage(canvas, 0, 0);
  const side = turn % 2 === 1;
  canvas.width = side ? copy.height : copy.width;
  canvas.height = side ? copy.width : copy.height;
  const context = canvas.getContext('2d');
  if (!context) return false;
  context.translate(canvas.width / 2, canvas.height / 2);
  context.rotate((turn * Math.PI) / 2);
  context.drawImage(copy, -copy.width / 2, -copy.height / 2);
  canvas.dataset.state = 'preview';
  notePainted(canvas);
  return true;
}

interface ThumbProps {
  readonly sourceId: SourceId;
  readonly index: number;
  readonly rotation: Rotation;
  readonly bucket: number;
  readonly priority: number;
  /** The page's own crop (PF-59). */
  readonly crop: VirtualPage['cropBox'];
}

export function Thumb({ sourceId, index, rotation, bucket, priority, crop }: ThumbProps) {
  const ref = useRef<HTMLCanvasElement>(null);
  const revision = usePageRevision(sourceId, index);
  /** The page (source:index:rotation:crop) the canvas shows. */
  const shown = useRef('');

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const unregister = registerCanvas(canvas, 'page');
    return () => {
      const clear = () => {
        unregister();
        // Give the backing store back now rather than at garbage collection.
        canvas.width = 0;
        canvas.height = 0;
      };
      // A page on its way back to the reader keeps its picture until it is there.
      if (!flownAway(canvas, clear)) clear();
    };
  }, []);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const service = getEngineService();
    const cutout = pageCutout({ cropBox: crop });
    const tile = cutout?.tile;
    const page = [sourceId, index, rotation, tile].join(' ');
    if (shown.current !== page) {
      // A turned page keeps its pixels, turned with it, until the render in its new shape
      // comes: the grid turns the sheet from where it stood (DSN-125), never through a blank.
      const was = shown.current.split(' ');
      const turned =
        was[0] === sourceId &&
        Number(was[1]) === index &&
        was[3] === (tile ?? '') &&
        canvas.width > 0
          ? turnPixels(canvas, rotation - Number(was[2]))
          : false;
      // Or it came with its picture: the page it was extracted from (`keepPicture`).
      const kept = shown.current === '' && canvas.dataset.state === 'preview';
      if (!turned && !kept) {
        canvas.width = 0;
        canvas.height = 0;
        canvas.dataset.state = 'placeholder';
      }
      shown.current = page;
    }
    const hit = service.peek(sourceId, index, rotation, bucket, tile);
    if (hit && draw(canvas, hit, bucket, 'rendered')) return;
    if (canvas.dataset.state === 'rendered') canvas.dataset.state = 'preview';
    if (canvas.dataset.state === 'placeholder') {
      const preview = service.preview(sourceId, index, rotation, bucket, tile);
      if (preview) draw(canvas, preview, bucket, 'preview');
    }
    const controller = new AbortController();
    let cancelled = false;
    void service
      .renderPage({
        sourceId,
        index,
        rotation,
        bucket,
        priority,
        signal: controller.signal,
        ...cutout,
      })
      .then((result) => {
        if (cancelled) return;
        if (result.ok) draw(canvas, result.value, bucket, 'rendered');
        else if (result.error.code !== 'aborted' && canvas.dataset.state === 'placeholder') {
          canvas.dataset.state = 'error';
        }
      });
    return () => {
      cancelled = true;
      // After the next run (if any) has joined the same job, so a priority change never
      // restarts a running render.
      queueMicrotask(() => controller.abort());
    };
  }, [sourceId, index, rotation, bucket, crop, priority, revision]);

  return (
    <canvas
      ref={ref}
      className={styles.canvas}
      data-layer="thumb"
      data-state="placeholder"
      aria-hidden="true"
    />
  );
}
