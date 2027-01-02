/**
 * What of a page is not set as text (PRD-48), as a sharp picture of the page: drawn at the
 * screen's own pixels when it comes within a screen of the view, and let go three screens away, so
 * a long text holds a handful of them. Its room is there before it is drawn. A press on it shows
 * the page.
 */
import type { PicturePiece } from '@pdf-editor/app-core/article';
import {
  chooseScale,
  exactScale,
  getEngineService,
  pageCutout,
  READ_BITMAP_PIXELS,
  RENDER_PRIORITY,
} from '@pdf-editor/app-core/engine';
import { displayRectToUser, pageFrame } from '@pdf-editor/app-core/viewer';
import { pageGeometry, type VirtualPage, workspaceStore } from '@pdf-editor/app-core/workspace';
import { type RefObject, useEffect, useRef, useState } from 'react';

import { m } from '../i18n';
import styles from './article.module.css';
import { pictureWidth } from './place';

/** How near the view a picture is drawn, and how far from it it is let go, in screens. */
const DRAWN = 1;
const LET_GO = 3;

interface PictureProps {
  readonly page: VirtualPage;
  readonly number: number;
  readonly piece: PicturePiece;
  /** The size of the document's running text, points. */
  readonly body: number;
  readonly onShow: () => void;
}

export function Picture({ page, number, piece, body, onShow }: PictureProps) {
  const button = useRef<HTMLButtonElement>(null);
  const width = useNearWidth(button);
  const { box, shows } = piece;
  const { size } = pageGeometry(workspaceStore.getState().workspace, page);
  const label =
    shows === 'whole'
      ? m.text_whole({ number })
      : shows === 'table'
        ? m.text_table({ number })
        : m.text_figure({ number });
  return (
    <div className={styles.frame} data-piece={piece.y} data-tall={box.height / size.height}>
      <button
        ref={button}
        type="button"
        className={styles.picture}
        aria-label={label}
        data-shows={shows}
        style={{
          width: pictureWidth(piece, body),
          aspectRatio: `${box.width} / ${box.height}`,
        }}
        onClick={onShow}
      >
        {width === 0 ? null : <Drawing page={page} piece={piece} width={width} />}
      </button>
    </div>
  );
}

function Drawing({
  page,
  piece,
  width,
}: Pick<PictureProps, 'page' | 'piece'> & { readonly width: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const job = new AbortController();
    void draw(canvas, page, piece, width, job.signal);
    return () => job.abort();
  }, [page, piece, width]);
  useEffect(() => {
    const canvas = ref.current;
    return () => {
      if (!canvas) return;
      // Give the backing store back now rather than at garbage collection.
      canvas.width = 0;
      canvas.height = 0;
    };
  }, []);
  return <canvas ref={ref} aria-hidden="true" />;
}

/** The picture's width while it is near enough to be drawn; else 0. */
function useNearWidth(ref: RefObject<HTMLElement | null>): number {
  const [near, setNear] = useState(false);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const root = el.closest('[data-text-view]');
    const watch = (screens: number, seen: (inside: boolean) => void) => {
      const observer = new IntersectionObserver(
        (entries) => seen(entries.at(-1)?.isIntersecting === true),
        { root, rootMargin: `${screens * 100}% 0px` },
      );
      observer.observe(el);
      return observer;
    };
    const observers = [
      watch(DRAWN, (inside) => {
        if (inside) setNear(true);
      }),
      watch(LET_GO, (inside) => {
        if (!inside) setNear(false);
      }),
      new ResizeObserver(() => setWidth(el.clientWidth)),
    ];
    observers.at(-1)?.observe(el);
    return () => {
      for (const observer of observers) observer.disconnect();
    };
  }, [ref]);
  return near ? width : 0;
}

/** Draws the part of `page` that `piece` is, `width` CSS px wide. */
async function draw(
  canvas: HTMLCanvasElement,
  page: VirtualPage,
  { box, shows }: PicturePiece,
  width: number,
  signal: AbortSignal,
): Promise<void> {
  if (page.ref.kind !== 'source') return;
  const { source: sourceId, index: sourceIndex } = page.ref;
  const { size, rotation } = pageGeometry(workspaceStore.getState().workspace, page);
  const frame = pageFrame({ sourceId, sourceIndex, sizePt: size, rotation, cssScale: 1, page });
  const { left, top, width: wide, height: high } = box;
  const part = shows !== 'whole';
  const drawn = await getEngineService().renderPage({
    sourceId,
    index: sourceIndex,
    rotation: page.rotation,
    bucket: chooseScale(
      exactScale(width, wide, window.devicePixelRatio || 1),
      wide,
      high,
      READ_BITMAP_PIXELS,
    ),
    priority: RENDER_PRIORITY.page,
    signal,
    ...(part
      ? { clip: displayRectToUser(frame, box), tile: `a${[left, top, wide, high].join(',')}` }
      : pageCutout(page)),
  });
  // One that cannot be drawn stays white paper, and a press still shows the page.
  if (!drawn.ok || signal.aborted) return;
  const { bitmap } = drawn.value;
  if (bitmap.width === 0) return;
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  canvas.getContext('2d')?.drawImage(bitmap, 0, 0);
}
