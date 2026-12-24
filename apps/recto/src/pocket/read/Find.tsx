/**
 * Find on the phone (DSN-141): the bar becomes the field, over the keyboard. The search is the
 * core's, as on a larger screen (DSN-111): 150 ms after the last letter, streamed, the first word
 * found from the page being read shown as soon as it is there (DSN-123). A word is brought to
 * where the keyboard leaves it in sight, with its column as wide as the screen, so it can be read
 * where it stands and not only seen.
 */
import {
  clearSearch,
  type DocumentHit,
  runSearch,
  searchStore,
  selectHit,
  setSearchQuery,
} from '@pdf-editor/app-core/search';
import { userRectToCss } from '@pdf-editor/app-core/viewer';
import { activeDocument, workspaceStore } from '@pdf-editor/app-core/workspace';
import {
  type KeyboardEvent,
  type MouseEvent,
  type RefObject,
  useEffect,
  useRef,
  useState,
} from 'react';

import { IconClose, IconSearch } from '../../design/icons';
import { hitsOnPage } from '../../find/hits';
import { IconNext, IconPrevious } from '../../find/icons';
import { m } from '../../i18n';
import { type PageOverlayProps, setPageOverlay } from '../../reader/overlay';
import { useStore } from '../../reader/use-store';
import bar from '../bar/bar.module.css';
import { Control } from '../bar/controls';
import { nearHit } from './column';
import type { ReadHandle } from './Read';
import styles from './read.module.css';

/** Pause after typing before the query is searched. */
const TYPING_DELAY_MS = 150;
/** Where a found word stands: this far down what is left of the screen over the bar. */
const DOWN = 0.45;

/** The marks over one page's matches; the one shown now apart. */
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
              style={{ left: b.left - 1, top: b.top - 1, width: b.width + 2, height: b.height + 2 }}
            />
          );
        }),
      )}
    </div>
  );
}

interface FindProps {
  readonly field: RefObject<HTMLInputElement | null>;
  readonly handle: RefObject<ReadHandle | null>;
  /** The bar's upper edge, CSS px from the window's top: a found word stands over it. */
  readonly over: number;
  readonly onClose: () => void;
}

/** A press on a control leaves the field its focus, so the keyboard stays. */
const keepFocus = (event: MouseEvent) => event.preventDefault();

export function Find({ field, handle, over, onClose }: FindProps) {
  const [text, setText] = useState('');
  const status = useStore(searchStore, (s) => s.status);
  const count = useStore(searchStore, (s) => s.hits.length);
  const current = useStore(searchStore, (s) => s.current);
  const timer = useRef<number | undefined>(undefined);
  /** Waits for a typed query's first hit, to land on it. */
  const landing = useRef<(() => void) | undefined>(undefined);
  /** The word on screen, and the walk that is bringing one. */
  const shown = useRef<DocumentHit | undefined>(undefined);

  const bring = async (hit: DocumentHit | undefined, y: number) => {
    shown.current = hit;
    if (hit === undefined) return;
    const doc = activeDocument(workspaceStore.getState().workspace);
    const index = doc?.pages.findIndex((page) => page.id === hit.pageId) ?? -1;
    if (index < 0) return;
    const screen = window.innerWidth;
    const near = await nearHit(hit, index, screen);
    // Another word was asked for meanwhile.
    if (near === undefined || shown.current !== hit) return;
    handle.current?.show({
      page: index,
      x: near.middle,
      y: near.y,
      times: near.times,
      at: { x: screen / 2, y: y * DOWN },
    });
  };

  useEffect(() => {
    const remove = setPageOverlay((page) => <FindMarks {...page} />);
    return () => {
      window.clearTimeout(timer.current);
      landing.current?.();
      shown.current = undefined;
      remove();
      clearSearch();
    };
  }, []);
  // The keyboard came or went: the word goes to where it is in sight now.
  const bringing = useRef(bring);
  useEffect(() => {
    bringing.current = bring;
  });
  useEffect(() => {
    void bringing.current(shown.current, over);
  }, [over]);

  const search = (query: string) => {
    window.clearTimeout(timer.current);
    timer.current = undefined;
    landing.current?.();
    shown.current = undefined;
    setSearchQuery(query);
    void runSearch();
    const stop = searchStore.subscribe((state) => {
      if (state.query !== query || state.currentChosen || state.status === 'idle') stop();
      else if (state.current >= 0) {
        stop();
        void bringing.current(selectHit(state.current), over);
      } else if (state.status !== 'searching') stop();
    });
    landing.current = stop;
  };
  const step = (by: 1 | -1) => {
    const { hits, current: at } = searchStore.getState();
    if (hits.length > 0) void bring(selectHit((at + by + hits.length) % hits.length), over);
  };
  const key = (event: KeyboardEvent) => {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    if (timer.current !== undefined || text !== searchStore.getState().query) search(text);
    else step(event.shiftKey ? -1 : 1);
  };

  const said =
    text === '' || status === 'idle'
      ? ''
      : count > 0
        ? `${current + 1} / ${count}`
        : status === 'done'
          ? m.pocket_find_none()
          : status === 'error'
            ? m.find_failed()
            : '';
  return (
    <>
      <label className={bar.field} data-item="">
        <IconSearch />
        <input
          ref={field}
          className={bar.input}
          data-find-field=""
          type="text"
          value={text}
          placeholder={m.find_field()}
          aria-label={m.find_field()}
          autoComplete="off"
          autoCorrect="off"
          autoCapitalize="none"
          spellCheck={false}
          enterKeyHint="search"
          onChange={(event) => {
            const query = event.target.value;
            setText(query);
            window.clearTimeout(timer.current);
            timer.current = window.setTimeout(() => search(query), TYPING_DELAY_MS);
          }}
          onKeyDown={key}
        />
        <span className={bar.hits} data-find-count="" aria-hidden="true">
          {said}
        </span>
        <span className={bar.unseen} role="status">
          {status === 'searching' || said === ''
            ? ''
            : count > 0
              ? m.find_count({ current: current + 1, total: count })
              : m.find_none()}
        </span>
      </label>
      <Control
        label={m.find_previous()}
        disabled={count === 0}
        onMouseDown={keepFocus}
        onClick={() => step(-1)}
      >
        <IconPrevious />
      </Control>
      <Control
        label={m.find_next()}
        disabled={count === 0}
        onMouseDown={keepFocus}
        onClick={() => step(1)}
      >
        <IconNext />
      </Control>
      <Control label={m.find_close()} onClick={onClose}>
        <IconClose />
      </Control>
    </>
  );
}
