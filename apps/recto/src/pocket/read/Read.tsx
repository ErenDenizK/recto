/**
 * Reading on the phone (DSN-141): the pages run downwards from edge to edge, and the hand does
 * the rest. The reader is the app's own (`reader/Reader.tsx`), laid for a phone.
 *
 * - **The bar folds** to the page's number once the reading has gone a little way down, and
 *   unfolds on the way up, at the document's ends and at a tap.
 * - **A double tap** fills the screen with the column of text under it; another goes back. A page
 *   without text is doubled under the finger.
 * - A tap that stops a page still running, presses a link or a field, or lets selected text go
 *   (DSN-162) is only that, however quickly another follows.
 */
import { attachTaps } from '@pdf-editor/app-core/motion';
import { type ReactNode, useCallback, useEffect, useMemo, useRef } from 'react';

import { pagesText } from '../../app/words';
import { m } from '../../i18n';
import { type PhoneColumn, Reader, type ReaderHandle } from '../../reader';
import { nearAt, readAhead } from './column';
import styles from './read.module.css';

/** Between two pages, CSS px. */
const GAP = 10;
/** The name over page 1 and the room round it. */
export const HEAD = 84;
/** Room between the last page and the bar. */
const OVER_BAR = 18;
/** Pages kept drawn beyond the screen, in its heights: a phone's memory is small. */
const OVERSCAN = 0.6;
/** How far down, and then up, the bar folds and unfolds; and what counts as the document's ends. */
const DOWN = 36;
const UP = 44;
const TOP = 60;
const FOOT = 24;
/** How the person takes hold of the pages. */
const THEIRS = ['pointerdown', 'wheel', 'keydown'] as const;
/** A page that moved this recently was running when the finger came down. */
const RUNNING_MS = 60;
/** Nearer than this a double tap goes back to the whole width. */
const NEAR = 1.04;

/** How the reader is taken somewhere, and who may listen. */
export type ReadHandle = ReaderHandle;

interface ReadProps {
  readonly name: string;
  readonly pages: number;
  readonly page: number;
  /** It has changes its file does not hold. */
  readonly changed: boolean;
  /** The safe area over the pages, and what the bar and the keyboard take under them. */
  readonly top: number;
  readonly foot: number;
  /** How far the reader begins above the window (`keyboard.ts`). */
  readonly over: number;
  readonly onHandle: (handle: ReadHandle | null) => void;
  readonly onFold: (folded: boolean) => void;
  /** A tap on the paper, and where in the window. */
  readonly onTap: (at: { readonly x: number; readonly y: number }) => void;
  /** Something is held over the pages, and the taps are its own (DSN-156). */
  readonly held: boolean;
}

export function Read(props: ReadProps) {
  const { name, pages, page, changed, top, over, foot, onHandle, onFold, onTap, held } = props;
  const live = useRef({ onHandle, onFold, onTap, held });
  useEffect(() => {
    live.current = { onHandle, onFold, onTap, held };
  });
  const detach = useRef<(() => void) | undefined>(undefined);
  const onReady = useCallback((handle: ReaderHandle | null) => {
    detach.current?.();
    detach.current = undefined;
    if (handle === null) {
      live.current.onHandle(null);
      return;
    }
    // Going somewhere is no reading: nothing folds until the person moves the pages again.
    let own = false;
    const theirs = () => {
      own = false;
    };
    for (const type of THEIRS) handle.viewport.addEventListener(type, theirs, { passive: true });
    const show: ReaderHandle['show'] = (place) => {
      own = true;
      handle.show(place);
    };
    const folding = watchFold(
      handle.viewport,
      () => own,
      (folded) => live.current.onFold(folded),
    );
    const tapping = watchTaps(
      handle,
      show,
      () => live.current.held,
      (at) => live.current.onTap(at),
    );
    detach.current = () => {
      for (const type of THEIRS) handle.viewport.removeEventListener(type, theirs);
      folding();
      tapping();
    };
    live.current.onHandle({ ...handle, show });
  }, []);

  // The text of the page being read, for the double tap that may come.
  useEffect(() => {
    const timer = window.setTimeout(() => readAhead(page), 400);
    return () => window.clearTimeout(timer);
  }, [page]);

  const head: ReactNode = (
    <header className={styles.head}>
      <div className={styles.headIn} style={{ bottom: -(over + top + HEAD) + 14 }}>
        <h1 className={styles.name}>{name}</h1>
        <span className={styles.pages}>
          {changed ? `${pagesText(pages)} · ${m.home_state_changed()}` : pagesText(pages)}
        </span>
      </div>
    </header>
  );
  const phone = useMemo<Omit<PhoneColumn, 'head'>>(
    () => ({
      gap: GAP,
      land: over + Math.max(GAP, top),
      floor: foot + OVER_BAR,
      overscan: OVERSCAN,
      onReady,
    }),
    [top, over, foot, onReady],
  );
  return (
    <div className={styles.read}>
      <Reader links insetY={over + top + HEAD} phone={{ ...phone, head }} />
    </div>
  );
}

/** Says when the bar folds and unfolds, by how the person scrolls: the pages, or their text. */
export function watchFold(
  el: HTMLElement,
  ours: () => boolean,
  onFold: (folded: boolean) => void,
): () => void {
  let last = el.scrollTop;
  let height = el.scrollHeight;
  /** How far it has gone one way, downwards positive. */
  let run = 0;
  const scrolled = () => {
    const now = el.scrollTop;
    const by = now - last;
    last = now;
    // A zoom moves the pages too, and so does the app.
    if (el.scrollHeight !== height || ours()) {
      height = el.scrollHeight;
      run = 0;
      return;
    }
    run = Math.sign(by) === Math.sign(run) ? run + by : by;
    if (now <= TOP || now >= height - el.clientHeight - FOOT) onFold(false);
    else if (run > DOWN) onFold(true);
    else if (run < -UP) onFold(false);
  };
  el.addEventListener('scroll', scrolled, { passive: true });
  return () => el.removeEventListener('scroll', scrolled);
}

/** One tap for the bar, two for the column of text. */
function watchTaps(
  handle: ReaderHandle,
  show: ReaderHandle['show'],
  held: () => boolean,
  onTap: (at: { readonly x: number; readonly y: number }) => void,
): () => void {
  const el = handle.viewport;
  let moved = 0;
  /** The press was for something else: a link, a page still running, selected text. */
  let other = false;
  /** This press, and the one before it, were on a link or a field: they answer it themselves. */
  let answered = false;
  let before = false;
  const scrolled = () => {
    moved = performance.now();
  };
  const down = (event: PointerEvent) => {
    before = answered;
    answered = event.target instanceof Element && event.target.closest('a, button') !== null;
    const selected = document.getSelection()?.type === 'Range';
    other = answered || selected || held() || performance.now() - moved < RUNNING_MS;
  };
  el.addEventListener('scroll', scrolled, { passive: true });
  el.addEventListener('pointerdown', down, { capture: true, passive: true });
  const taps = attachTaps(el, {
    exclusive: true,
    onTap: ({ clientX, clientY }) => {
      if (!other) onTap({ x: clientX, y: clientY });
    },
    onDoubleTap: ({ clientX, clientY }) => {
      if (answered || before || held()) return;
      const at = { x: clientX, y: clientY };
      const { page, x, y } = handle.under(at);
      if (handle.times() > NEAR) {
        show({ page, x: 0.5, y, at: { x: el.clientWidth / 2, y: clientY }, times: 1 });
        return;
      }
      void nearAt(page, x, y, el.clientWidth).then(({ times, middle }) => {
        if (!el.isConnected) return;
        const about = Number.isNaN(middle)
          ? { x, at }
          : { x: middle, at: { x: el.clientWidth / 2, y: clientY } };
        show({ page, y, times, ...about });
      });
    },
  });
  return () => {
    el.removeEventListener('scroll', scrolled);
    el.removeEventListener('pointerdown', down, { capture: true });
    taps();
  };
}
