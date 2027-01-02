/**
 * The crop dialog (DSN-195): the first of the chosen pages as large as the window lets it be, all
 * of it, in a question's paper and place, with the frame of what stays over it. The frame's sides
 * and corners are dragged, or moved by the arrow keys; its inside moves it whole. What is outside
 * is dimmed. Cropping cuts the same margins from every chosen page, as the eye sees them.
 */
import { animateStyle, reducedMotion } from '@pdf-editor/app-core/motion';
import {
  type CachedBitmap,
  chooseBucket,
  getEngineService,
  RENDER_PRIORITY,
} from '@pdf-editor/app-core/engine';
import {
  cropPage,
  cropPages,
  dragMargins,
  type Handle,
  type Margins,
  NO_MARGINS,
} from '@pdf-editor/app-core/pages';
import type { PageId } from '@pdf-editor/app-core/workspace';
import {
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';

import { leaveCopy } from '../app/leave';
import shell from '../app/shell.module.css';
import { Button, EDGE, GAP_IN, PAD, useStage } from '../design';
import { fromOmega } from '../glass';
import { m } from '../i18n';
import { IconCrop } from '../pages/icons';
import styles from './crop.module.css';

/** As a question arrives and goes (DSN-147). */
const ARRIVES = fromOmega({ omega: 16, zeta: 0.6 });
const OUT_MS = 150;
/** As narrow as the card gets: a question's width. */
const LEAST_W = 400;
/** The room round the page inside the card: half a handle hangs over the page's edge. */
const ROOM = 24;
/** An arrow key moves what it holds by this much, CSS px, and by this much with Shift. */
const STEP = 2;
const BIG_STEP = 20;

/** In the order the keys go through them: the whole frame, then clockwise from the top left. */
const HANDLES: readonly (readonly [Handle, () => string])[] = [
  ['move', () => m.crop_frame()],
  ['nw', () => m.crop_top_left()],
  ['n', () => m.crop_top()],
  ['ne', () => m.crop_top_right()],
  ['e', () => m.crop_right()],
  ['se', () => m.crop_bottom_right()],
  ['s', () => m.crop_bottom()],
  ['sw', () => m.crop_bottom_left()],
  ['w', () => m.crop_left()],
];

const ARROWS: Record<string, readonly [number, number]> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
};

interface CropDialogProps {
  readonly pages: readonly PageId[];
  readonly onClose: () => void;
}

export function CropDialog({ pages, onClose }: CropDialogProps) {
  // The page as it was when it was asked for: nothing changes it while the dialog has the screen.
  const [page] = useState(() => {
    for (const id of pages) {
      const found = cropPage(id);
      if (found !== undefined) return found;
    }
    return undefined;
  });
  useEffect(() => {
    if (page === undefined) onClose();
  }, [page, onClose]);
  return page === undefined ? null : <Dialog page={page} pages={pages} onClose={onClose} />;
}

type Page = NonNullable<ReturnType<typeof cropPage>>;

function Dialog({ page, pages, onClose }: CropDialogProps & { readonly page: Page }) {
  const { sys: s, toStage } = useStage();
  const [margins, setMargins] = useState(page.margins);
  const card = useRef<HTMLFormElement>(null);
  const dim = useRef<HTMLDivElement>(null);
  const main = useRef<HTMLButtonElement>(null);
  const held = useRef<{ id: number; x: number; y: number; from: Margins } | null>(null);

  useLayoutEffect(() => {
    const el = card.current;
    const behind = dim.current;
    const asker = document.activeElement;
    if (!el || !behind) return;
    if (!reducedMotion()) {
      animateStyle(el, 'transform', [0, 0, 0.92], [0, 0, 1], { spring: ARRIVES });
    }
    main.current?.focus({ preventScroll: true });
    return () => {
      leaveCopy(behind, OUT_MS);
      // Once the page is within reach again.
      queueMicrotask(() => {
        if (asker instanceof HTMLElement) asker.focus({ preventScroll: true });
      });
    };
  }, []);

  // The dialog's keys, before the pages behind it hear them: Escape is the quiet way out wherever
  // the focus is, and no step is undone under it.
  const cancel = useRef(onClose);
  useLayoutEffect(() => {
    cancel.current = onClose;
  });
  useLayoutEffect(() => {
    const key = (event: globalThis.KeyboardEvent) => {
      const undoes =
        (event.ctrlKey || event.metaKey) && ['z', 'y'].includes(event.key.toLowerCase());
      if (event.key !== 'Escape' && !undoes) return;
      event.preventDefault();
      event.stopPropagation();
      if (!undoes) cancel.current();
    };
    window.addEventListener('keydown', key, true);
    return () => window.removeEventListener('keydown', key, true);
  }, []);

  // The page as large as the card's other rows let it be: two lines of words, and the answers.
  const { size } = page;
  const maxW = s.W - 2 * (EDGE + PAD + ROOM);
  const maxH = s.H - 2 * (EDGE + PAD + ROOM) - 2 * s.C - 24 - 2 * GAP_IN;
  const scale = Math.min(maxW / size.width, maxH / size.height);
  const width = Math.round(size.width * scale);
  const height = Math.round(size.height * scale);
  const frame = {
    left: margins.left * scale,
    top: margins.top * scale,
    width: width - (margins.left + margins.right) * scale,
    height: height - (margins.top + margins.bottom) * scale,
  };

  const grab = (event: PointerEvent<HTMLButtonElement>) => {
    if (held.current !== null || event.button !== 0) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    const [x, y] = toStage(event.clientX, event.clientY);
    held.current = { id: event.pointerId, x, y, from: margins };
  };
  const drag = (handle: Handle) => (event: PointerEvent<HTMLButtonElement>) => {
    const from = held.current;
    if (from?.id !== event.pointerId) return;
    const [x, y] = toStage(event.clientX, event.clientY);
    setMargins(dragMargins(from.from, handle, (x - from.x) / scale, (y - from.y) / scale, size));
  };
  const drop = (event: PointerEvent<HTMLButtonElement>) => {
    if (held.current?.id === event.pointerId) held.current = null;
  };
  const nudge = (handle: Handle) => (event: KeyboardEvent<HTMLButtonElement>) => {
    const way = ARROWS[event.key];
    if (way === undefined || event.ctrlKey || event.metaKey || event.altKey) return;
    event.preventDefault();
    const step = (event.shiftKey ? BIG_STEP : STEP) / scale;
    setMargins((now) => dragMargins(now, handle, way[0] * step, way[1] * step, size));
  };
  const isWhole = Object.values(margins).every((cut) => cut === 0);

  return (
    <>
      <div ref={dim} className={shell.dim} data-dim="" aria-hidden="true" />
      <form
        ref={card}
        className={`${shell.form} ${styles.card}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby="crop-title"
        aria-describedby="crop-text"
        data-crop=""
        style={{ width: Math.max(LEAST_W, width + 2 * (ROOM + PAD)) }}
        onSubmit={(event) => {
          event.preventDefault();
          cropPages(pages, margins);
          onClose();
        }}
      >
        <div className={shell.formHead}>
          <IconCrop />
          <h2 id="crop-title" className={shell.formTitle}>
            {pages.length === 1 ? m.crop_title() : m.crop_title_many({ count: pages.length })}
          </h2>
          <p id="crop-text" className={shell.formText}>
            {m.crop_honest()}
          </p>
        </div>
        <div className={styles.area} style={{ padding: ROOM }}>
          <div className={styles.page} style={{ width, height }}>
            <Picture page={page} width={width} />
            <div
              className={styles.outside}
              style={{
                borderWidth: [margins.top, margins.right, margins.bottom, margins.left]
                  .map((cut) => `${cut * scale}px`)
                  .join(' '),
              }}
            />
            <div
              className={styles.frame}
              role="group"
              aria-label={m.crop_frame()}
              data-crop-frame=""
              style={
                {
                  ...frame,
                  '--w': `${frame.width}px`,
                  '--h': `${frame.height}px`,
                } as CSSProperties
              }
            >
              {HANDLES.map(([handle, name]) => (
                <button
                  key={handle}
                  type="button"
                  className={handle === 'move' ? styles.inside : styles.handle}
                  data-handle={handle}
                  aria-label={name()}
                  onPointerDown={grab}
                  onPointerMove={drag(handle)}
                  onPointerUp={drop}
                  onPointerCancel={drop}
                  onKeyDown={nudge(handle)}
                />
              ))}
            </div>
          </div>
        </div>
        <div className={shell.answers}>
          <button
            type="button"
            className={`${shell.quiet} ${styles.whole}`}
            disabled={isWhole}
            onClick={() => {
              setMargins(NO_MARGINS);
              // There is nothing left for it to do: the focus goes on to what does it.
              main.current?.focus({ preventScroll: true });
            }}
          >
            {m.crop_whole()}
          </button>
          <button type="button" className={shell.quiet} onClick={onClose}>
            {m.crop_cancel()}
          </button>
          <Button ref={main} type="submit">
            {m.pages_crop()}
          </Button>
        </div>
      </form>
    </>
  );
}

/** All of the page, its crop aside, as it is drawn now. */
function Picture({ page, width }: { readonly page: Page; readonly width: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const { source: sourceId, index, turn: rotation, size, cutout } = page;
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const service = getEngineService();
    const device = (width * Math.max(1, window.devicePixelRatio)) / size.width;
    const bucket = chooseBucket(device, size.width, size.height);
    const draw = ({ bitmap }: CachedBitmap) => {
      canvas.width = bitmap.width;
      canvas.height = bitmap.height;
      canvas.getContext('2d')?.drawImage(bitmap, 0, 0);
    };
    const soft = service.preview(sourceId, index, rotation, bucket, cutout?.tile);
    if (soft) draw(soft);
    const asked = new AbortController();
    const { signal } = asked;
    const priority = RENDER_PRIORITY.page;
    void service
      .renderPage({ sourceId, index, rotation, bucket, priority, signal, ...cutout })
      .then((result) => {
        if (!result.ok || signal.aborted) return;
        draw(result.value);
        canvas.dataset.state = 'rendered';
      });
    return () => asked.abort();
  }, [sourceId, index, rotation, size, cutout, width]);
  return <canvas ref={ref} className={styles.picture} aria-hidden="true" />;
}
