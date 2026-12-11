/**
 * One thumbnail's pixels: the engine's bitmap of the page at the grid's shared thumbnail bucket
 * (app-core `thumbnailRequest`), drawn into a canvas that fills the sheet. A cached bitmap at the
 * bucket is drawn at once, else the best cached scale stretched, then the render replaces it.
 * Unmounting aborts the request and empties the canvas; the engine's cache keeps the bitmap.
 * The canvas registers with the reader's painted-canvas list, so the frame's glass refracts the
 * grid as it does the pages (GLS-29).
 *
 * `data-state` (placeholder | preview | rendered | error) is what the tests wait on.
 */
import { type CachedBitmap, getEngineService } from '@pdf-editor/app-core/engine';
import type { Rotation, SourceId } from '@pdf-editor/app-core/workspace';
import { useEffect, useRef } from 'react';

import { notePainted, registerCanvas } from '../reader/canvases';
import styles from './pages.module.css';

type DrawState = 'placeholder' | 'preview' | 'rendered' | 'error';

function draw(canvas: HTMLCanvasElement, entry: CachedBitmap, state: DrawState): boolean {
  const { bitmap } = entry;
  // Closed by an eviction race: ask again.
  if (bitmap.width === 0) return false;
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
  notePainted(canvas);
  return true;
}

interface ThumbProps {
  readonly sourceId: SourceId;
  readonly index: number;
  readonly rotation: Rotation;
  readonly bucket: number;
  readonly priority: number;
}

export function Thumb({ sourceId, index, rotation, bucket, priority }: ThumbProps) {
  const ref = useRef<HTMLCanvasElement>(null);
  /** The page (source:index:rotation) the canvas shows. */
  const shown = useRef('');

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const unregister = registerCanvas(canvas, 'page');
    return () => {
      unregister();
      // Give the backing store back now rather than at garbage collection.
      canvas.width = 0;
      canvas.height = 0;
    };
  }, []);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const service = getEngineService();
    const page = `${sourceId}:${index}:${rotation}`;
    if (shown.current !== page) {
      // A turned page: never show its pixels in the new shape.
      canvas.width = 0;
      canvas.height = 0;
      canvas.dataset.state = 'placeholder';
      shown.current = page;
    }
    const hit = service.peek(sourceId, index, rotation, bucket);
    if (hit && draw(canvas, hit, 'rendered')) return;
    if (canvas.dataset.state === 'placeholder') {
      const preview = service.preview(sourceId, index, rotation, bucket);
      if (preview) draw(canvas, preview, 'preview');
    }
    const controller = new AbortController();
    let cancelled = false;
    void service
      .renderPage({ sourceId, index, rotation, bucket, priority, signal: controller.signal })
      .then((result) => {
        if (cancelled) return;
        if (result.ok) draw(canvas, result.value, 'rendered');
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
  }, [sourceId, index, rotation, bucket, priority]);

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
