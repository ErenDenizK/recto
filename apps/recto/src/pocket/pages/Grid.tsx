/**
 * The document's pages on the phone (DSN-179): three across on the sky, white sheets in their own
 * shape on one line in each row, the number under each and the page being read in blue. It lies
 * over the reader and scrolls under the clock and the bar.
 *
 * - **Windowed.** Only the rows in view are there, and one screen round them once the grid has
 *   come: five hundred pages are a few dozen cells.
 * - **Every change is a way.** A page that has another place goes there, one that is turned turns,
 *   one let go lands from the finger, and what is new fades in. Reduced motion keeps the fades.
 * - **A list of buttons,** and a `listbox` while pages are chosen; one stop for Tab, arrows inside.
 *   In Move each page is named as the place before it, with one more for the end.
 */
import { reducedMotion } from '@pdf-editor/app-core/motion';
import {
  type DropTarget,
  gapBar,
  gridNavigate,
  makeWayNeighbours,
  pageBoxes,
  pageSelectionStore,
  type PagesGrid,
  pagesForDrag,
  selectionSnapshot,
} from '@pdf-editor/app-core/pages';
import { type PageId, type Workspace, workspaceStore } from '@pdf-editor/app-core/workspace';
import {
  type CSSProperties,
  type KeyboardEvent,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';

import { m } from '../../i18n';
import { gridAction, MAKE_WAY, scrollToShow } from '../../pages/input';
import { useStore } from '../../reader/use-store';
import { BAR, barRest } from '../bar/Bar';
import { IconDone } from '../icons';
import { useEdges } from '../keyboard';
import { comeIn, FLY } from '../motion';
import type { Arranging } from './arranging';
import { boxAt, cellsIn, middleOf, type Room, type Rows, rowsAt } from './cells';
import { flyIn, flyOut, seenFrom, uncover } from './fly';
import { attachHand, type Ground, type Point } from './hand';
import styles from './pages.module.css';
import { CopyOf, Picture } from './Sheet';

/** Screens of rows kept round those in view. */
const BEYOND = 1;
/** Between a row brought into view and what lies over the grid. */
const CLEAR = 12;

/** Pages in the hand. */
interface Held {
  readonly pages: readonly PageId[];
  /** The one that was pressed. */
  readonly page: PageId;
  /** It follows the finger. */
  readonly dragged: boolean;
  /** Where its sheet lay as it was lifted, px of the grid. */
  readonly at: { readonly x: number; readonly y: number; readonly w: number; readonly h: number };
  /** Where on it the finger is, px from its corner: it grows small round that. */
  readonly grip: Point;
}

/** What the last commit showed, for the ways to the next. */
interface Shown {
  readonly ws: Workspace;
  readonly grid: PagesGrid;
}

const cellIn = (el: HTMLElement | null, page: PageId | undefined) =>
  page === undefined
    ? null
    : (el?.querySelector<HTMLElement>(`[data-page-id="${CSS.escape(page)}"]`) ?? null);
const sheetIn = (el: HTMLElement | null, page: PageId | undefined) =>
  cellIn(el, page)?.querySelector<HTMLElement>('[data-sheet]') ?? null;

export function Grid({ own }: { readonly own: Arranging }) {
  const stand = useSyncExternalStore(own.subscribe, own.getStand);
  const ws = useStore(workspaceStore, (state) => state.workspace);
  const selected = useStore(pageSelectionStore, (state) => state.selected);
  const focused = useStore(pageSelectionStore, (state) => state.focused);
  const edges = useEdges();
  const root = useRef<HTMLDivElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const table = useRef<HTMLDivElement>(null);
  const pile = useRef<HTMLDivElement>(null);
  /** How far the hand has carried it. */
  const carried = useRef('none');
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [rows, setRows] = useState<Rows>({ from: 0, to: -1 });
  /** The page read has come to its place, and there may be more than what is seen. */
  const [landed, setLanded] = useState(false);
  const [held, setHeld] = useState<Held | undefined>(undefined);
  const [target, setTarget] = useState<DropTarget | null>(null);

  const { kind } = stand;
  const choosing = kind === 'chosen' || kind === 'none' || kind === 'share';
  const moving = kind === 'move';
  const doc = own.document === undefined ? undefined : ws.documents[own.document];
  const foot = barRest(edges) + BAR + edges.under;
  const room: Room = { ...size, top: edges.over + edges.top, foot };
  const grid = doc === undefined || size.width === 0 ? undefined : cellsIn(ws, doc, room);
  const count = doc?.pages.length ?? 0;
  const reading = own.reading(doc);
  const readAt = doc?.pages.findIndex(({ id }) => id === reading) ?? -1;
  const boxes = grid === undefined ? [] : pageBoxes(ws, grid, 0, rows.from, rows.to);
  // The page under the finger keeps its place in the page: a finger whose element goes is lost.
  const grabbed = held && doc?.pages.findIndex(({ id }) => id === held.page);
  if (grid && grabbed !== undefined && !boxes.some(({ index }) => index === grabbed)) {
    const box = boxAt(ws, grid, grabbed);
    if (box) boxes.push(box);
  }
  const stop = boxes.some(({ pageId }) => pageId === focused) ? focused : boxes[0]?.pageId;
  const way = new Map(grid ? makeWayNeighbours(grid, target) : []);
  const line = grid && target?.gap ? gapBar(grid.metrics, target.gap) : undefined;
  const beyond = landed ? BEYOND : 0;

  const live = useRef({ grid, room, held, moving, beyond, doc, focused });
  useLayoutEffect(() => {
    live.current = { grid, room, held, moving, beyond, doc, focused };
  });
  const last = useRef<Shown | undefined>(undefined);
  /** The table's height in the middle of the screen. */
  const middleY = useRef(0);
  const scrolled = useRef(-Infinity);
  const [scrolledAt] = useState(() => () => scrolled.current);

  /** Which rows are there, by where the grid is scrolled to. */
  const [look] = useState(() => () => {
    const el = scroller.current;
    const { grid, beyond } = live.current;
    if (!el || !grid) return;
    const next = rowsAt(grid, el.scrollTop, el.clientHeight, beyond);
    middleY.current = el.scrollTop + el.clientHeight / 2;
    setRows((was) => (was.from === next.from && was.to === next.to ? was : next));
  });
  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const measure = () => {
      const { clientWidth: width, clientHeight: height } = el;
      setSize((was) => (was.width === width && was.height === height ? was : { width, height }));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    const scroll = () => {
      scrolled.current = performance.now();
      look();
    };
    el.addEventListener('scroll', scroll, { passive: true });
    return () => {
      observer.disconnect();
      el.removeEventListener('scroll', scroll);
    };
  }, [look]);

  // It is there with the page being read in the middle, which comes to its place from the reader.
  const placed = useRef(false);
  const flight = useRef<() => void>(() => undefined);
  const readBox = useRef({ page: reading, index: readAt });
  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el || !grid) return;
    if (!placed.current) {
      placed.current = true;
      el.scrollTop = middleOf(grid, readBox.current.index, live.current.room);
    } else if (last.current && last.current.grid.metrics.cellWidth !== grid.metrics.cellWidth) {
      // Another size of the screen, or of the pages: what was in the middle stays there.
      const { grid: was } = last.current;
      const row = Math.max(0, rowsAt(was, middleY.current, 1, 0).to);
      el.scrollTop = middleOf(grid, row * was.metrics.columns, live.current.room);
    }
    look();
  }, [grid, beyond, look]);
  const came = rows.to >= rows.from;
  useLayoutEffect(() => {
    const el = scroller.current;
    if (!came || !el || !root.current) return;
    const { page, index } = readBox.current;
    flight.current = flyIn(root.current, el, sheetIn(el, page), index, () => setLanded(true));
    return () => {
      flight.current();
      uncover();
    };
  }, [came]);
  useLayoutEffect(
    () =>
      own.onOpen((page, index, view) => {
        const el = scroller.current;
        if (!root.current || !el) return;
        flight.current();
        flyOut(root.current, el, sheetIn(el, page), index, view);
      }),
    [own],
  );

  // --- The ways from the last commit to this one --------------------------------------------------
  /** Pages let go, and where the hand had them, window px. */
  const thrown = useRef<{ readonly pages: readonly PageId[]; readonly from: DOMRect } | undefined>(
    undefined,
  );
  useLayoutEffect(() => {
    if (!grid || !came) return;
    const was = last.current;
    last.current = { ws, grid };
    const { current: hand } = thrown;
    thrown.current = undefined;
    if (was === undefined || (was.grid === grid && hand === undefined)) return;
    // Another size of the screen: everything is in its new place at once.
    if (was.grid.metrics.cellWidth !== grid.metrics.cellWidth && !hand) return;
    const before = new Map(was.grid.sections[0]?.doc.pages.map(({ id }, i) => [id, i]));
    const now = grid.sections[0]?.doc.pages ?? [];
    for (const cell of table.current?.querySelectorAll<HTMLElement>('[data-cell]') ?? []) {
      const index = Number(cell.dataset.cell);
      const page = now[index];
      const sheet = cell.querySelector<HTMLElement>('[data-sheet]');
      if (page === undefined || !sheet) continue;
      if (hand?.pages.includes(page.id) === true) {
        cell.dataset.landing = '';
        const to = sheet.getBoundingClientRect();
        const motion = comeIn(sheet, { transform: seenFrom(hand.from, to) }, FLY);
        const end = () => delete cell.dataset.landing;
        motion.finished.then(end, end);
        continue;
      }
      const at = before.get(page.id);
      const from = at === undefined ? undefined : boxAt(was.ws, was.grid, at);
      const to = boxAt(ws, grid, index);
      if (from === undefined || to === undefined) {
        comeIn(cell, { opacity: 0 }, FLY);
        continue;
      }
      const old = was.grid.sections[0]?.doc.pages[from.index];
      const turn = ((page.rotation - (old?.rotation ?? 0) + 540) % 360) - 180;
      const x = from.cell.left - to.cell.left;
      const y = from.cell.top - to.cell.top;
      if (x !== 0 || y !== 0) {
        // One on its way goes on from where it is.
        const { e, f } = new DOMMatrixReadOnly(getComputedStyle(cell).transform);
        for (const motion of cell.getAnimations()) motion.cancel();
        // Farther than the eye follows it is there at once.
        if (Math.abs(y) > size.height) comeIn(cell, { opacity: 0 }, FLY);
        else comeIn(cell, { transform: `translate(${x + e}px, ${y + f}px)` }, FLY);
      }
      if (turn !== 0) {
        const { a, b } = new DOMMatrixReadOnly(getComputedStyle(sheet).transform);
        for (const motion of sheet.getAnimations()) motion.cancel();
        const [w, h] = [from.sheet.right - from.sheet.left, from.sheet.bottom - from.sheet.top];
        const [tw, th] = [to.sheet.right - to.sheet.left, to.sheet.bottom - to.sheet.top];
        const scale = (w / (turn % 180 === 0 ? tw : th)) * Math.hypot(a, b);
        const angle = (Math.atan2(b, a) * 180) / Math.PI - turn;
        // Both stand on the row's line; the middle is what it turns about.
        const down = (th - h) / 2;
        comeIn(
          sheet,
          reducedMotion()
            ? { opacity: 0 }
            : { transform: `translate(0px, ${down}px) rotate(${angle}deg) scale(${scale})` },
          FLY,
        );
      }
    }
  });

  const carrying = held?.dragged === true;
  useLayoutEffect(() => {
    if (carrying) pile.current?.style.setProperty('translate', carried.current);
  }, [carrying]);

  // --- Bringing a page into view, and the focus to it ---------------------------------------------
  const show = (page: PageId, smooth: boolean) => {
    const el = scroller.current;
    const { grid, doc, room } = live.current;
    const index = doc?.pages.findIndex(({ id }) => id === page) ?? -1;
    const box = grid && index >= 0 ? boxAt(ws, grid, index) : undefined;
    if (!el || !box) return;
    const { cell } = box;
    const clear = room.height - room.top - room.foot;
    const from = el.scrollTop + room.top;
    const top = scrollToShow(cell.top, cell.bottom, from, clear, CLEAR) - room.top;
    el.scrollTo({ top, behavior: smooth && !reducedMotion() ? 'smooth' : 'auto' });
  };
  const bring = useRef(show);
  useLayoutEffect(() => {
    bring.current = show;
  });
  const { aim } = stand;
  useLayoutEffect(() => {
    if (aim) bring.current(aim.page, true);
  }, [aim]);
  /** A key moved the focus, or what had it is gone: the page it is on now takes it. */
  const wanted = useRef(false);
  useLayoutEffect(() => {
    if (!wanted.current || focused === null) return;
    const cell = cellIn(table.current, focused);
    if (!cell) return;
    wanted.current = false;
    cell.focus({ preventScroll: true });
  });
  const key = (event: KeyboardEvent) => {
    const { key, shiftKey: shift, altKey: alt } = event;
    const page = (event.target as Element).closest<HTMLElement>('[data-cell]')?.dataset.pageId as
      | PageId
      | undefined;
    const index = doc?.pages.findIndex(({ id }) => id === page) ?? -1;
    if (!grid || !doc || page === undefined || index < 0) return;
    const action = gridAction({ key, shift, mod: event.ctrlKey || event.metaKey, alt });
    const { setFocused } = pageSelectionStore.getState();
    const { columns } = grid.metrics;
    switch (action?.kind) {
      case 'focus': {
        const next = gridNavigate([count], columns, 0, index, action.key);
        const to = next && doc.pages[next.index]?.id;
        if (to) {
          setFocused(to);
          show(to, false);
        }
        break;
      }
      case 'move':
        setFocused(page);
        own.step((action.by === 'row' ? columns : 1) * (action.forward ? 1 : -1));
        break;
      case 'open':
        own.press(page);
        break;
      case 'toggle':
        if (moving) own.press(page);
        else own.toggle(page);
        break;
      case 'delete':
        if (moving) return;
        if (!selected.has(page)) setFocused(page);
        own.remove();
        break;
      default:
        return;
    }
    wanted.current = true;
    event.preventDefault();
  };

  // --- The fingers --------------------------------------------------------------------------------
  const lift = (page: PageId, dragged: boolean) => {
    const sheet = sheetIn(table.current, page);
    const origin = root.current?.getBoundingClientRect();
    if (!sheet || !origin) return;
    const box = sheet.getBoundingClientRect();
    const at = { x: box.x - origin.x, y: box.y - origin.y, w: box.width, h: box.height };
    const pages = pagesForDrag(ws, selectionSnapshot(), page);
    setHeld({ pages, page, dragged, at, grip: { x: 0, y: 0 } });
  };
  /** The pages in the hand land where they belong now, from where the hand had them. */
  const letGo = () => {
    const from = pile.current?.getBoundingClientRect();
    if (held?.dragged && from) thrown.current = { pages: held.pages, from };
    setHeld(undefined);
    setTarget(null);
  };
  const ground: Ground = {
    grid: () => live.current.grid,
    table: () => table.current,
    clear: () => ({ top: edges.top, bottom: window.innerHeight - foot + edges.under }),
    placing: () => live.current.moving,
    settled: () => own.settled,
    onLift: (page) => {
      flight.current();
      lift(page, false);
    },
    onDrag: ({ x, y }) => {
      const origin = root.current?.getBoundingClientRect();
      if (moving || !origin) return;
      const grip = ({ at }: Held) => ({ x: x - origin.x - at.x, y: y - origin.y - at.y });
      setHeld((was) => was && { ...was, dragged: true, grip: grip(was) });
    },
    onMove: ({ x, y }: Point) => {
      carried.current = `${x}px ${y}px`;
      pile.current?.style.setProperty('translate', carried.current);
    },
    onTarget: setTarget,
    onChoose: () => {
      if (held) own.hold(held.page);
      letGo();
    },
    onDrop: (to) => {
      if (moving) {
        if (to) own.place(to.index);
        setTarget(null);
        return;
      }
      letGo();
      if (held && to) own.drop(held.pages, to.index);
    },
    onBack: letGo,
  };
  const hand = useRef(ground);
  useLayoutEffect(() => {
    hand.current = ground;
  });
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    return attachHand(el, {
      grid: () => hand.current.grid(),
      table: () => hand.current.table(),
      clear: () => hand.current.clear(),
      placing: () => hand.current.placing(),
      settled: () => hand.current.settled(),
      onLift: (page) => hand.current.onLift(page),
      onDrag: (at) => hand.current.onDrag(at),
      onMove: (by) => hand.current.onMove(by),
      onTarget: (to) => hand.current.onTarget(to),
      onChoose: () => hand.current.onChoose(),
      onDrop: (to) => hand.current.onDrop(to),
      onBack: () => hand.current.onBack(),
    });
  }, []);

  const inHand = new Set(held?.pages);
  const said =
    stand.moved !== undefined
      ? m.pocket_pages_moved({ number: stand.moved })
      : choosing && selected.size > 0
        ? m.pages_selected({ count: selected.size })
        : '';
  return (
    <div ref={root} className={styles.pages} data-pocket-pages={kind}>
      <div
        ref={scroller}
        className={styles.scroller}
        role={choosing ? 'listbox' : 'group'}
        aria-multiselectable={choosing || undefined}
        aria-label={m.pocket_pages_all()}
        data-moving={moving || undefined}
      >
        <div ref={table} className={styles.table} style={{ height: grid?.layout.totalHeight }}>
          {boxes.map(({ pageId, index, row, cell, sheet }) => {
            const page = doc?.pages[index];
            if (page === undefined || !grid) return null;
            const isHeld = inHand.has(pageId);
            const at: CSSProperties = {
              left: cell.left,
              top: cell.top,
              width: cell.right - cell.left,
              height: cell.bottom - cell.top,
            };
            const width = sheet.right - sheet.left;
            const middle = rows.to - rows.from;
            const near = !landed || (row >= rows.from + middle / 3 && row <= rows.to - middle / 3);
            return (
              <div
                key={pageId}
                className={styles.cell}
                style={at}
                role={choosing ? 'option' : 'button'}
                aria-label={
                  moving
                    ? m.pocket_pages_before({ number: index + 1 })
                    : m.pocket_pages_page({ number: index + 1 })
                }
                aria-selected={choosing ? selected.has(pageId) : undefined}
                aria-setsize={choosing ? count : undefined}
                aria-posinset={choosing ? index + 1 : undefined}
                aria-current={pageId === reading ? 'page' : undefined}
                tabIndex={pageId === stop ? 0 : -1}
                data-cell={index}
                data-page-id={pageId}
                data-held={(isHeld && held?.dragged === false) || undefined}
                data-gone={(isHeld && held?.dragged === true) || undefined}
                data-chosen={selected.has(pageId) || undefined}
                onClick={() => own.press(pageId)}
                onKeyDown={key}
                onFocus={() => pageSelectionStore.getState().setFocused(pageId)}
              >
                <div
                  className={styles.stand}
                  style={{
                    height: grid.metrics.boxHeight,
                    translate: `${(way.get(pageId) ?? 0) * MAKE_WAY}px 0`,
                  }}
                >
                  <div
                    className={styles.sheet}
                    data-sheet=""
                    style={{ width, height: sheet.bottom - sheet.top }}
                  >
                    <Picture
                      ws={ws}
                      page={page}
                      width={width}
                      near={near}
                      scrolledAt={scrolledAt}
                    />
                    <span className={styles.check}>
                      <IconDone />
                    </span>
                  </div>
                </div>
                <span className={styles.number}>{index + 1}</span>
              </div>
            );
          })}
          {line === undefined || !grid ? null : (
            <div
              className={styles.line}
              data-gap={target?.index}
              style={{
                left: line.x - 1,
                top: (grid.layout.sections[0]?.gridTop ?? 0) + line.y,
                height: line.height,
              }}
            />
          )}
          {moving && grid ? (
            <div
              role="button"
              aria-label={m.pocket_pages_end()}
              tabIndex={0}
              className={styles.end}
              style={{ top: grid.layout.totalHeight - foot, height: foot }}
              onClick={() => own.place(count)}
              onKeyDown={(event) => {
                if (event.key === 'Enter' || event.key === ' ') own.place(count);
              }}
            />
          ) : null}
        </div>
      </div>
      {held && carrying ? (
        <div
          ref={pile}
          className={styles.pile}
          data-pile={held.pages.length}
          data-many={held.pages.length > 1 || undefined}
          style={{
            left: held.at.x,
            top: held.at.y,
            width: held.at.w,
            height: held.at.h,
            transformOrigin: `${held.grip.x}px ${held.grip.y}px`,
          }}
        >
          <CopyOf page={held.page} />
          {held.pages.length > 1 ? <b className={styles.count}>{held.pages.length}</b> : null}
        </div>
      ) : null}
      <p className={styles.said} role="status">
        {said}
      </p>
    </div>
  );
}
