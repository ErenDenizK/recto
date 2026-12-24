/**
 * The document's outline (DSN-163): a control at the start of the page pill and the list it opens
 * over it, whose headings the reader jumps to as a link does. The body is a menu's (rows C tall, 4
 * apart, glass that grows out of its control and melts with its piece), grown upwards; it is wider
 * than a menu, for headings are longer than actions, and as tall as its rows up to `TALLEST` of
 * the stage, past which it scrolls. The section in view wears the selection fill and is in sight
 * as the list opens.
 *
 * To assistive technology it is a tree, so each heading's depth is heard: every branch is open.
 * The arrow keys, Home, End and a heading's first letter move in it; Enter goes there; Escape and
 * a press outside close it and give focus back to the control. Non-modal: the page stays usable.
 */
import { Popover } from '@base-ui/react/popover';
import { type OutlineRow, rowInView } from '@pdf-editor/app-core/outline';
import { viewStore } from '@pdf-editor/app-core/viewer';
import { type KeyboardEvent, useLayoutEffect, useRef, useState } from 'react';

import { GAP_IN, GAP_OUT, IconButton, MenuMotion, PAD, type Rect, useStage } from '../design';
import pieces from '../design/pieces/pieces.module.css';
import { useGlassEntry } from '../design/pieces/stage';
import type { Tone } from '../glass';
import { getLocale, m } from '../i18n';
import { useStore } from '../reader/use-store';
import { IconOutline } from './icons';
import styles from './outline.module.css';

const WIDTH = 320;
/** How much of the stage's height the list takes at most. */
const TALLEST = 0.6;
/** Deeper headings than this are set in no further: their words keep their room. */
const DEEPEST = 5;

interface OutlineProps {
  readonly rows: readonly OutlineRow[];
  /** The page pill, and the control on it. */
  readonly piece: Rect;
  readonly opener: Rect;
  readonly open: boolean;
  /** The pill puts a selection fill under the control of an open list. */
  readonly onOpenChange: (open: boolean) => void;
}

export function Outline({ rows, piece, opener, open, onOpenChange }: OutlineProps) {
  const { sys, stage, wake } = useStage();
  const popupRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const page = useStore(viewStore, (v) => v.currentPage);
  // Several headings may start on one page: the one gone to is the one in view there.
  const [gone, setGone] = useState(-1);
  const now = rows[gone]?.page === page ? gone : rowInView(rows, page);

  // Cut in the middle of a row, so it is seen that more follow.
  const step = sys.C + GAP_IN;
  const whole = Math.floor((sys.H * TALLEST) / step);
  const h = rows.length > whole ? 2 * PAD + whole * step + sys.C / 2 : PAD + rows.length * step;
  const rect = { x: piece.x + piece.w - WIDTH, y: piece.y - GAP_OUT - h, w: WIDTH, h };
  const geometry = useRef({ rect, opener, T: sys.T, up: true });
  useLayoutEffect(() => {
    geometry.current = { rect, opener, T: sys.T, up: true };
  });
  const [motion] = useState(() => new MenuMotion());
  const [entry] = useState(() => ({
    name: 'outline',
    group: 'pill',
    layer: 1,
    step: (dt: number) => motion.step(dt),
    part: (tone: Tone) => motion.part(tone, geometry.current, popupRef.current),
  }));
  useGlassEntry(entry);
  useLayoutEffect(() => {
    motion.setOpen(open);
    wake();
  }, [motion, open, wake]);

  const go = (row: OutlineRow, i: number) => {
    if (row.target?.kind === 'page') {
      const { pageId, at } = row.target;
      viewStore.getState().scrollToPage(pageId, at ? { at } : undefined);
      setGone(i);
    }
    if (row.target) onOpenChange(false);
  };

  // Placed by the pill's rest rect, not its swollen box, as a menu is.
  const anchor = {
    getBoundingClientRect: () => {
      const s = stage.current?.getBoundingClientRect();
      const k = s ? s.width / sys.W : 1;
      return new DOMRect(
        (s?.left ?? 0) + piece.x * k,
        (s?.top ?? 0) + piece.y * k,
        piece.w * k,
        piece.h * k,
      );
    },
  };

  return (
    <Popover.Root open={open} onOpenChange={(next) => onOpenChange(next)}>
      <Popover.Trigger
        render={
          <IconButton label={m.outline()} expanded={open} data-outline-toggle="">
            <IconOutline />
          </IconButton>
        }
      />
      <Popover.Portal container={stage}>
        <Popover.Positioner
          anchor={anchor}
          side="top"
          align="end"
          sideOffset={GAP_OUT}
          collisionAvoidance={{ side: 'none', align: 'none' }}
          className={pieces.menuPositioner}
        >
          <Popover.Popup
            ref={popupRef}
            className={`${pieces.menu} ${styles.popup}`}
            data-piece="outline"
            aria-label={m.outline()}
            style={{ width: WIDTH, height: h }}
            initialFocus={() => (listRef.current && rowAt(listRef.current, now)) ?? true}
          >
            <List rows={rows} now={now} listRef={listRef} onGo={go} />
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}

/** The list's rows, and the one at `i` (the first before any section). */
const rowsIn = (list: HTMLElement) => [...list.children] as HTMLElement[];
const rowAt = (list: HTMLElement, i: number) => rowsIn(list)[Math.max(0, i)];

interface ListProps {
  readonly rows: readonly OutlineRow[];
  readonly now: number;
  readonly listRef: React.RefObject<HTMLDivElement | null>;
  readonly onGo: (row: OutlineRow, i: number) => void;
}

function List({ rows, now, listRef, onGo }: ListProps) {
  // The section in view is in the middle of the list as it opens; it stays put while open.
  const [first] = useState(now);
  useLayoutEffect(() => {
    const list = listRef.current;
    const row = list && rowAt(list, first);
    if (row) list.scrollTop = row.offsetTop - (list.clientHeight - row.offsetHeight) / 2;
  }, [listRef, first]);

  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const all = rowsIn(event.currentTarget);
    const at = all.indexOf(document.activeElement as HTMLElement);
    const lower = (text: string) => text.toLocaleLowerCase(getLocale());
    const letter = (): HTMLElement | undefined => {
      if (event.key.length !== 1 || event.key === ' ') return undefined;
      const next = [...rows.keys()].map((i) => (at + 1 + i) % rows.length);
      return all[next.find((i) => lower(rows[i]?.title ?? '').startsWith(lower(event.key))) ?? -1];
    };
    const to =
      {
        ArrowDown: all[at + 1],
        ArrowUp: all[at - 1],
        Home: all[0],
        End: all.at(-1),
      }[event.key] ?? letter();
    if (to === undefined) return;
    event.preventDefault();
    // One Tab stop: where the keys left it.
    for (const row of all) if (row.tabIndex === 0) row.tabIndex = -1;
    to.tabIndex = 0;
    to.focus();
  };

  return (
    // The rows take the focus; the tree reads the keys that move it among them.
    <div
      ref={listRef}
      className={styles.list}
      role="tree"
      aria-label={m.outline()}
      tabIndex={-1}
      onKeyDown={onKeyDown}
    >
      {rows.map((row, i) => {
        const shared = {
          className: styles.row,
          role: 'treeitem',
          tabIndex: i === Math.max(0, first) ? 0 : -1,
          'aria-level': row.level + 1,
          'aria-current': i === now ? ('location' as const) : undefined,
          style: { '--level': Math.min(row.level, DEEPEST) } as React.CSSProperties,
          onClick: () => onGo(row, i),
        };
        const words = (
          <>
            <span className={styles.title}>{row.title}</span>
            {row.page === undefined ? null : <span className={styles.page}>{row.page + 1}</span>}
          </>
        );
        return row.target?.kind === 'web' ? (
          // Headings may be alike; their place is what tells them apart.
          <a key={i} {...shared} href={row.target.href} target="_blank" rel="noopener noreferrer">
            {words}
          </a>
        ) : (
          <button key={i} {...shared} type="button" aria-disabled={!row.target || undefined}>
            {words}
          </button>
        );
      })}
    </div>
  );
}
