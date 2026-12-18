/**
 * Find in the document (DSN-111): the top right piece turned into one row of the field,
 * previous, next and close, and quiet marks over the matches on the pages. The search itself is
 * the core's (`@pdf-editor/app-core/search`): from the reader's page, streamed, cancelled by the
 * next query, matched across composed and decomposed letters and Turkish case.
 *
 * - **Opening.** The search control, Mod+F, F3 and Mod+G (the browser's own find only while no
 *   document is open: the frame is mounted with one). In the pages mode they go back to reading
 *   first; the pages mode closes find. Opened again, the field takes focus with its text
 *   selected.
 * - **Searching.** The query is searched 150 ms after typing stops (as the old app's field);
 *   Enter searches at once. The count ("3 / 17") follows the hits as they stream in, or says
 *   that nothing matched. The reader lands on the first hit from its page as soon as it is
 *   found, which makes it the chosen one (DSN-123), so the first step goes on to the next.
 * - **Stepping.** Enter and Shift+Enter in the field, the two controls, F3 and Shift+F3, Mod+G
 *   and Shift+Mod+G. The reader lands on each hit with the core's jump (`reader/Reader.tsx`).
 * - **Closing.** Escape anywhere in the piece, or its close control: its content fades out over
 *   `--pop-out` as every popup's does (DSN-123), then the piece shrinks back, the search is
 *   cleared, the marks go and focus goes back to where it was (the search control, when that
 *   opened it).
 * - **Content changes.** While find is open, an edit committed, undone or redone and a change of
 *   the document's pages search again (`useSearchAgain`), so no mark stands where the text was.
 */
import { Toolbar } from '@base-ui/react/toolbar';
import { getEngineService } from '@pdf-editor/app-core/engine';
import {
  clearSearch,
  type DocumentHit,
  revealHit,
  runSearch,
  searchStep,
  searchStore,
  selectHit,
  setSearchQuery,
} from '@pdf-editor/app-core/search';
import { userRectToCss } from '@pdf-editor/app-core/viewer';
import { activeDocument, workspaceStore } from '@pdf-editor/app-core/workspace';
import {
  type KeyboardEvent as ReactKeyboardEvent,
  type RefObject,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';

import { IconButton, IconClose, IconSearch, useStage } from '../design';
import { m } from '../i18n';
import { type PageOverlayProps, setPageOverlay } from '../reader/overlay';
import { useStore } from '../reader/use-store';
import styles from './find.module.css';
import { hitsOnPage } from './hits';
import { IconNext, IconPrevious } from './icons';

/** Pause after typing before the query is searched. */
const TYPING_DELAY_MS = 150;

/**
 * Fades `el`'s content out over the tokens' `--pop-out` (DSN-123); its glass body is the
 * stage's, which shrinks once find has closed. Held at its end until cancelled.
 */
function fadeOut(el: HTMLElement): Animation {
  const style = getComputedStyle(el);
  // A time token reads as written, in ms or s.
  const time = style.getPropertyValue('--pop-out').trim();
  const ms = Number.parseFloat(time) * (time.endsWith('ms') ? 1 : 1000);
  return el.animate(
    { opacity: 0 },
    {
      duration: Number.isFinite(ms) ? ms : 0,
      easing: style.getPropertyValue('--ease').trim() || 'ease',
      fill: 'forwards',
    },
  );
}

/** Mod (Ctrl, or Cmd on a Mac) with `key` and nothing but Shift. */
const mod = (event: KeyboardEvent, key: string) =>
  (event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === key;

interface FindOptions {
  /** The pages mode is on: find is not open there, and opening it goes back to reading. */
  readonly inPages: boolean;
  readonly toReading: () => void;
  /** Called as find opens (the frame drops the more menu's fill: the piece becomes find). */
  readonly onShow?: () => void;
}

export interface Find {
  readonly open: boolean;
  readonly show: () => void;
  readonly close: () => void;
  readonly field: RefObject<HTMLInputElement | null>;
}

/** Whether find is open, the ways to open and close it, and its keys while a document is open. */
export function useFind({ inPages, toReading, onShow }: FindOptions): Find {
  const { stage } = useStage();
  const [open, setOpen] = useState(false);
  const field = useRef<HTMLInputElement>(null);
  /** Where focus was before find opened, and whether it goes back there as find closes. */
  const back = useRef<HTMLElement | null>(null);
  const returning = useRef(false);
  /** The content's way out while find closes. */
  const leaving = useRef<Animation | null>(null);

  const show = () => {
    if (leaving.current) {
      // Opened again on its way out: it stays.
      leaving.current.cancel();
      leaving.current = null;
      returning.current = false;
    }
    if (!open) {
      const active = document.activeElement;
      back.current = active instanceof HTMLElement ? active : null;
      onShow?.();
      if (inPages) toReading();
      setOpen(true);
    } else {
      field.current?.focus();
      field.current?.select();
    }
  };
  const close = () => {
    if (leaving.current) return;
    returning.current = true;
    const piece = field.current?.closest<HTMLElement>('[data-piece]');
    if (!piece) {
      setOpen(false);
      return;
    }
    const out = fadeOut(piece);
    leaving.current = out;
    out.finished.then(
      () => {
        if (leaving.current === out) setOpen(false);
      },
      () => undefined,
    );
  };

  // Closed: the piece's own content shows again as it shrinks back.
  useLayoutEffect(() => {
    if (open || !leaving.current) return;
    leaving.current.cancel();
    leaving.current = null;
  }, [open]);

  // The pages mode closes find; focus stays where that mode puts it.
  if (open && inPages) setOpen(false);

  useEffect(() => {
    if (open || !returning.current) return;
    returning.current = false;
    const to = back.current?.isConnected
      ? back.current
      : stage.current?.querySelector<HTMLElement>('[data-find-toggle]');
    to?.focus({ preventScroll: true });
  }, [open, stage]);

  const live = useRef({ open, show });
  useEffect(() => {
    live.current = { open, show };
  });
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const f3 = event.key === 'F3' && !event.ctrlKey && !event.metaKey && !event.altKey;
      if (mod(event, 'f') && !event.shiftKey) {
        event.preventDefault();
        live.current.show();
      } else if (f3 || mod(event, 'g')) {
        event.preventDefault();
        if (live.current.open) searchStep(event.shiftKey ? -1 : 1);
        else live.current.show();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return { open, show, close, field };
}

/** The marks over one page's matches, laid at the page's box; the current one apart. */
function FindMarks({ pageIndex, frame, box }: PageOverlayProps) {
  const hits = useStore(searchStore, (s) => s.hits);
  const current = useStore(searchStore, (s) => s.current);
  const searched = useStore(searchStore, (s) => s.documentId);
  const documentId = useStore(workspaceStore, (s) => activeDocument(s.workspace)?.id);
  const pageId = useStore(workspaceStore, (s) => activeDocument(s.workspace)?.pages[pageIndex]?.id);
  const mine = hitsOnPage(hits, searched, documentId, pageId);
  if (mine.length === 0) return null;
  return (
    <div
      className={styles.marks}
      style={{ left: box.left, top: box.top, width: box.width, height: box.height }}
      data-find-marks={pageIndex}
      aria-hidden="true"
    >
      {mine.flatMap((i) =>
        (hits[i]?.rects ?? []).map((rect, k) => {
          const b = userRectToCss(frame, rect);
          return (
            <span
              // A hit's rows, in order.
              key={`${i}:${k}`}
              className={styles.mark}
              data-current={i === current || undefined}
              style={{ left: b.left, top: b.top, width: b.width, height: b.height }}
            />
          );
        }),
      )}
    </div>
  );
}

type Rect = DocumentHit['rects'][number];
/** How far apart two rectangles' corners are, to find the match nearest to where one was. */
const apart = (a: Rect | undefined, b: Rect | undefined) =>
  a && b ? Math.hypot(a.x - b.x, a.y - b.y) : Number.MAX_VALUE;

/**
 * Searches again while find is open whenever the document's content changes: a page's engine
 * content (an edit committed, undone or redone; the revision `reader/PageSheet.tsx` redraws on,
 * bumped once the engine holds the change and its text is read anew) or the active document's
 * pages (page operations, which never reach the engine). The search starts from the current
 * match's page, so the core makes a match there current; a match the person chose becomes the
 * one on that page nearest to where it was.
 */
function useSearchAgain(): void {
  useEffect(() => {
    let queued = false;
    /** The match a search started here is still placing (a burst of changes searches again). */
    let placing: { readonly was: DocumentHit; readonly chosen: boolean } | undefined;
    let follow: (() => void) | undefined;
    const again = () => {
      queued = false;
      const state = searchStore.getState();
      if (state.status === 'idle') return;
      const was = placing?.was ?? state.hits[state.current];
      const chosen = placing?.chosen ?? state.currentChosen;
      const doc = activeDocument(workspaceStore.getState().workspace);
      const start = was ? (doc?.pages.findIndex((page) => page.id === was.pageId) ?? -1) : -1;
      follow?.();
      follow = undefined;
      placing = undefined;
      void runSearch(start >= 0 ? start : undefined);
      if (!was || start < 0) return;
      placing = { was, chosen };
      // The search reads that page first: its matches arrive with the first results.
      follow = searchStore.subscribe((next) => {
        let nearest = -1;
        let distance = Infinity;
        next.hits.forEach((hit, i) => {
          const d = hit.pageId === was.pageId ? apart(hit.rects[0], was.rects[0]) : Infinity;
          if (d < distance) [nearest, distance] = [i, d];
        });
        if (nearest < 0 && next.status === 'searching') return;
        follow?.();
        follow = undefined;
        placing = undefined;
        if (chosen && nearest >= 0) selectHit(nearest);
      });
    };
    const soon = () => {
      if (queued) return;
      queued = true;
      queueMicrotask(again);
    };
    const revisions = getEngineService().subscribeRevisions(soon);
    const pages = workspaceStore.subscribe((state, previous) => {
      if (activeDocument(state.workspace)?.pages !== activeDocument(previous.workspace)?.pages) {
        soon();
      }
    });
    return () => {
      revisions();
      pages();
      follow?.();
    };
  }, []);
}

interface FindControlsProps {
  /** The field's length (`findPlace`). */
  readonly field: number;
  readonly fieldRef: RefObject<HTMLInputElement | null>;
  readonly onClose: () => void;
}

/** The open piece's content: the field with its count, previous, next and close. */
export function FindControls({ field, fieldRef, onClose }: FindControlsProps) {
  const [text, setText] = useState(() => searchStore.getState().query);
  const status = useStore(searchStore, (s) => s.status);
  const count = useStore(searchStore, (s) => s.hits.length);
  const current = useStore(searchStore, (s) => s.current);
  const timer = useRef<number | undefined>(undefined);
  /** Waits for a typed query's first hit, to land on it. */
  const landing = useRef<(() => void) | undefined>(undefined);
  useSearchAgain();

  // The marks lie over the pages while find is open; closing clears the search.
  useEffect(() => {
    fieldRef.current?.focus({ preventScroll: true });
    const remove = setPageOverlay((page) => <FindMarks {...page} />);
    return () => {
      window.clearTimeout(timer.current);
      landing.current?.();
      remove();
      clearSearch();
    };
  }, [fieldRef]);

  /**
   * Searches `query` now (a newer query cancels the running search) and lands on its first hit
   * from the reader's page once it is found, unless a step has chosen one first: typing shows
   * hit 1, the first step goes to hit 2 (DSN-123).
   */
  const search = (query: string) => {
    window.clearTimeout(timer.current);
    timer.current = undefined;
    landing.current?.();
    setSearchQuery(query);
    void runSearch();
    const stop = searchStore.subscribe((state) => {
      if (state.query !== query || state.currentChosen || state.status === 'idle') stop();
      else if (state.current >= 0) {
        stop();
        revealHit(selectHit(state.current));
      } else if (state.status !== 'searching') stop();
    });
    landing.current = () => {
      stop();
      landing.current = undefined;
    };
  };
  const type = (query: string) => {
    setText(query);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => search(query), TYPING_DELAY_MS);
  };
  const onKeyDown = (event: ReactKeyboardEvent) => {
    if (event.key === 'Escape') {
      // Find closes first: nothing behind it hears this Escape.
      event.preventDefault();
      event.stopPropagation();
      onClose();
    } else if (event.key === 'Enter' && event.target === fieldRef.current) {
      event.preventDefault();
      if (timer.current !== undefined || text !== searchStore.getState().query) search(text);
      searchStep(event.shiftKey ? -1 : 1);
    }
  };

  const shown =
    text === '' || status === 'idle'
      ? ''
      : count > 0
        ? `${current + 1} / ${count}`
        : status === 'done'
          ? m.find_none()
          : status === 'error'
            ? m.find_failed()
            : '';
  // Said once the search has finished or a hit is chosen, not at every streamed page.
  const said =
    status === 'searching' || shown === ''
      ? ''
      : count > 0
        ? m.find_count({ current: current + 1, total: count })
        : shown;

  return (
    <>
      <label className={styles.field} style={{ width: field }}>
        <span className={styles.lead}>
          <IconSearch />
        </span>
        <Toolbar.Input
          ref={fieldRef}
          className={styles.input}
          data-find-field=""
          type="text"
          value={text}
          placeholder={m.find_field()}
          aria-label={m.find_field()}
          autoComplete="off"
          spellCheck={false}
          enterKeyHint="search"
          onChange={(event) => type(event.target.value)}
          onKeyDown={onKeyDown}
        />
        <span className={styles.count} data-find-count="" aria-hidden="true">
          {shown}
        </span>
        <span className={styles.said} role="status">
          {said}
        </span>
      </label>
      <IconButton
        label={m.find_previous()}
        disabled={count === 0}
        onClick={() => searchStep(-1)}
        onKeyDown={onKeyDown}
      >
        <IconPrevious />
      </IconButton>
      <IconButton
        label={m.find_next()}
        disabled={count === 0}
        onClick={() => searchStep(1)}
        onKeyDown={onKeyDown}
      >
        <IconNext />
      </IconButton>
      <IconButton label={m.find_close()} onClick={onClose} onKeyDown={onKeyDown}>
        <IconClose />
      </IconButton>
    </>
  );
}
