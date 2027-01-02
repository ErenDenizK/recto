/**
 * A page's picture in the grid (DSN-179). It begins as what is drawn of the page already, turns
 * with it, and keeps the last picture until the next is ready: a page not drawn yet is a white
 * sheet, never a sign of waiting. It gives its pixels back as its row leaves, as five hundred of
 * them would not fit a phone.
 */
import {
  type CachedBitmap,
  getEngineService,
  pageCutout,
  RENDER_PRIORITY,
} from '@pdf-editor/app-core/engine';
import { thumbnailRequest } from '@pdf-editor/app-core/pages';
import type { VirtualPage, Workspace } from '@pdf-editor/app-core/workspace';
import { useLayoutEffect, useRef } from 'react';

import { usePageRevision } from '../../reader/page-revision';
import styles from './pages.module.css';

const SHARP = 2;
/** While the grid runs a page that only passes is not asked for. */
const RUNNING_MS = 120;

function draw(canvas: HTMLCanvasElement, { bitmap, bucket }: CachedBitmap, most: number): boolean {
  // Closed by an eviction race: it is asked for again.
  if (bitmap.width === 0) return false;
  const scale = Math.min(1, most / bucket);
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const context = canvas.getContext('2d');
  if (!context) return false;
  context.imageSmoothingQuality = 'high';
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  return true;
}

/** Turns the picture by `degrees` clockwise with its page, until it is drawn so. */
function turnPicture(canvas: HTMLCanvasElement, degrees: number): void {
  const was = document.createElement('canvas');
  was.width = canvas.width;
  was.height = canvas.height;
  was.getContext('2d')?.drawImage(canvas, 0, 0);
  const side = Math.abs(degrees) % 180 === 90;
  canvas.width = side ? was.height : was.width;
  canvas.height = side ? was.width : was.height;
  const context = canvas.getContext('2d');
  context?.translate(canvas.width / 2, canvas.height / 2);
  context?.rotate((degrees * Math.PI) / 180);
  context?.drawImage(was, -was.width / 2, -was.height / 2);
}

interface PictureProps {
  readonly ws: Workspace;
  readonly page: VirtualPage;
  /** The sheet's, CSS px. */
  readonly width: number;
  /** Its row is in view. */
  readonly near: boolean;
  /** When the grid was scrolled last. */
  readonly scrolledAt: () => number;
}

export function Picture({ ws, page, width, near, scrolledAt }: PictureProps) {
  const ref = useRef<HTMLCanvasElement>(null);
  const dpr = Math.min(SHARP, window.devicePixelRatio || 1);
  const priority = near ? RENDER_PRIORITY.visible : RENDER_PRIORITY.offscreen;
  const request = thumbnailRequest(ws, page, width, dpr, priority);
  const { sourceId, index = 0, rotation, bucket = 0, tile } = request ?? {};
  const { cropBox } = page;
  const revision = usePageRevision(sourceId, index);
  const turned = useRef(rotation);

  useLayoutEffect(() => {
    const canvas = ref.current;
    const was = turned.current;
    turned.current = rotation;
    if (!canvas || was === undefined || rotation === undefined || was === rotation) return;
    if (canvas.width > 0) turnPicture(canvas, rotation - was);
    if (canvas.dataset.state === 'rendered') canvas.dataset.state = 'preview';
  }, [rotation]);

  useLayoutEffect(() => {
    const canvas = ref.current;
    return () => {
      // One that fades out with the grid keeps its picture until it is gone (`fly.ts`).
      if (canvas?.closest('[data-leaving]') === null) canvas.width = canvas.height = 0;
    };
  }, []);

  useLayoutEffect(() => {
    const canvas = ref.current;
    if (!canvas || sourceId === undefined || rotation === undefined) return;
    const service = getEngineService();
    const hit = service.peek(sourceId, index, rotation, bucket, tile);
    if (hit && draw(canvas, hit, bucket)) {
      canvas.dataset.state = 'rendered';
      return;
    }
    if (canvas.dataset.state === 'placeholder') {
      const some = service.preview(sourceId, index, rotation, bucket, tile);
      if (some && draw(canvas, some, bucket)) canvas.dataset.state = 'preview';
    }
    const own = new AbortController();
    const ask = () => {
      const { signal } = own;
      void service
        .renderPage({
          sourceId,
          index,
          rotation,
          bucket,
          priority,
          signal,
          ...pageCutout({ cropBox }),
        })
        .then((drawn) => {
          if (signal.aborted || !drawn.ok) return;
          if (draw(canvas, drawn.value, bucket)) canvas.dataset.state = 'rendered';
        });
    };
    const running = performance.now() - scrolledAt() < RUNNING_MS;
    const timer = running ? window.setTimeout(ask, RUNNING_MS) : undefined;
    if (!running) ask();
    return () => {
      window.clearTimeout(timer);
      // After the next one, if any, has joined the same work.
      queueMicrotask(() => own.abort());
    };
  }, [sourceId, index, rotation, bucket, tile, cropBox, priority, revision, scrolledAt]);

  return (
    <canvas
      ref={ref}
      className={styles.picture}
      width={0}
      height={0}
      data-state="placeholder"
      aria-hidden="true"
    />
  );
}

/** The picture of one sheet, on another: the pages in the hand. */
export function CopyOf({ page }: { readonly page: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useLayoutEffect(() => {
    const canvas = ref.current;
    const from = document.querySelector<HTMLCanvasElement>(
      `[data-cell][data-page-id="${CSS.escape(page)}"] canvas`,
    );
    if (!canvas || !from || from.width === 0) return;
    canvas.width = from.width;
    canvas.height = from.height;
    canvas.getContext('2d')?.drawImage(from, 0, 0);
  }, [page]);
  return <canvas ref={ref} className={styles.picture} aria-hidden="true" />;
}
