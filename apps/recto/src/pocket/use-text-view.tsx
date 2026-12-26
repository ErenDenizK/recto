/**
 * The text view, as the phone's shell knows it (DSN-180): on its way, on, or going, and the place
 * it was opened at. The view itself is in `article/`, loaded as the finger lands on its control.
 *
 * The pages stay mounted under it, where nothing can press them. Leaving puts them at the line
 * that was at the top in the press itself, so whatever comes next (find, a tool) begins there; the
 * text fades as soon as that page has something to show.
 */
import { displayRectToUser, viewStore } from '@pdf-editor/app-core/viewer';
import type { DocumentId, VirtualDocument } from '@pdf-editor/app-core/workspace';
import { type ReactNode, type RefObject, useEffect, useRef, useState } from 'react';

import type { ArticleHandle, Place } from '../article';
import { sayMissing } from '../offline/missing';
import { whenPainted } from '../reader';
import { pointsOf } from './read/column';
import { type ReadHandle, watchFold } from './read/Read';

const load = () => import('../article');
type View = Awaited<ReturnType<typeof load>>['ArticleView'];

/** The page being shown again is waited for this long, ms. */
const PATIENCE_MS = 300;
/** Where a page that is gone to begins, below the window's top; and a point of it, below that. */
const LAND = 10;
const BREATH = 8;

/** One opening from the next, also while the one before still fades. */
let openings = 0;

interface Open {
  readonly key: number;
  readonly document: DocumentId;
  readonly start: Place;
  /** `coming` until its first page is set; `left` until the pages can be seen; then `going`. */
  readonly stage: 'coming' | 'on' | 'left' | 'going';
  readonly View?: View;
}

export interface TextView {
  /** Pressed, and not there yet. */
  readonly coming: boolean;
  /** It is what is read. */
  readonly on: boolean;
  readonly load: () => void;
  /** Its control: brings it, takes it back while it is on its way, or leaves it. */
  readonly press: () => void;
  /** Back to the pages; nothing while they are there. */
  readonly leave: () => void;
  /** Goes to a page in the text; false while the pages are what is read. */
  readonly goTo: (page: number) => boolean;
  readonly screen: ReactNode;
}

export function useTextView({
  document,
  pages,
  top,
  over,
  foot,
  onReady,
  onFold,
  onTap,
}: {
  readonly document: VirtualDocument | undefined;
  readonly pages: RefObject<ReadHandle | null>;
  /** The safe area over the text, how far it begins above the window, and the bar under it. */
  readonly top: number;
  readonly over: number;
  readonly foot: number;
  readonly onReady: () => void;
  readonly onFold: (folded: boolean) => void;
  /** A tap on the text, and on nothing in it. */
  readonly onTap: () => void;
}): TextView {
  const [open, setOpen] = useState<Open | undefined>(undefined);
  // Another document, or none: its reading is over.
  if (open !== undefined && open.document !== document?.id) setOpen(undefined);
  const handle = useRef<ArticleHandle | null>(null);
  const live = useRef({ onFold, onTap });
  useEffect(() => {
    live.current = { onFold, onTap };
  });
  const unwatch = useRef<(() => void) | undefined>(undefined);
  const stage = open?.stage;

  const show = ({ page, y }: Place) => {
    const id = document?.pages[page]?.id;
    const reader = pages.current;
    if (id === undefined || reader === null) return;
    const points = pointsOf(page);
    const at =
      points &&
      displayRectToUser(points.frame, {
        left: points.w / 2,
        top: y * points.h,
        width: 0,
        height: 0,
      });
    viewStore.getState().scrollToPage(id, { motion: 'instant', ...(at ? { at } : {}) });
    whenPainted(reader.viewport, page, PATIENCE_MS, () =>
      setOpen((was) => (was?.stage === 'left' ? { ...was, stage: 'going' } : was)),
    );
  };
  const leave = (to?: Place) => {
    if (stage === 'coming') setOpen(undefined);
    if (stage !== 'on' || handle.current === null) return;
    const stood = handle.current.leave();
    setOpen((was) => was && { ...was, stage: 'left' });
    show(to ?? stood);
  };
  const press = () => {
    if (stage === 'coming' || stage === 'on') {
      leave();
      return;
    }
    const reader = pages.current;
    if (document === undefined || reader === null) return;
    const line = Math.max(LAND, top) + BREATH;
    const { page, y } = reader.under({ x: window.innerWidth / 2, y: line });
    const mine: Open = {
      key: ++openings,
      document: document.id,
      start: { page, y: Math.min(1, Math.max(0, y)) },
      stage: 'coming',
    };
    setOpen(mine);
    load().then(
      ({ ArticleView }) => setOpen((was) => (was === mine ? { ...mine, View: ArticleView } : was)),
      (error: unknown) => {
        setOpen((was) => (was === mine ? undefined : was));
        sayMissing(error);
      },
    );
  };

  const View = open?.View;
  return {
    coming: stage === 'coming',
    on: stage === 'on',
    load: () => void load().catch(() => undefined),
    press,
    leave: () => leave(),
    goTo: (page) => {
      if (stage !== 'on') return false;
      handle.current?.show({ page, y: 0 });
      return true;
    },
    screen:
      open === undefined || document === undefined || View === undefined ? null : (
        <View
          key={open.key}
          document={document}
          start={open.start}
          top={over + top}
          foot={foot}
          leaving={stage === 'going'}
          onHandle={(next) => {
            handle.current = next;
            unwatch.current?.();
            unwatch.current = next === null ? undefined : watch(next, live);
          }}
          onReady={() => {
            setOpen((was) => was && { ...was, stage: 'on' });
            onReady();
          }}
          onGone={() => setOpen(undefined)}
          onShowPage={leave}
        />
      ),
  };
}

/** The bar folds as the text is read, and a tap on the text is for the bar, as over the pages. */
function watch(
  { viewport, still }: ArticleHandle,
  live: RefObject<{ onFold: (folded: boolean) => void; onTap: () => void }>,
): () => void {
  const folding = watchFold(viewport, still, (folded) => live.current.onFold(folded));
  let selected = false;
  const down = () => {
    selected = window.getSelection()?.type === 'Range';
  };
  const click = ({ target }: MouseEvent) => {
    const control = target instanceof Element && target.closest('button') !== null;
    if (!control && !selected && window.getSelection()?.type !== 'Range') live.current.onTap();
  };
  viewport.addEventListener('pointerdown', down, { capture: true, passive: true });
  viewport.addEventListener('click', click);
  return () => {
    folding();
    viewport.removeEventListener('pointerdown', down, { capture: true });
    viewport.removeEventListener('click', click);
  };
}
