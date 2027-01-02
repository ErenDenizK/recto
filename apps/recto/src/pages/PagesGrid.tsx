/**
 * The pages mode's grid (DSN-108): the active document's pages as thumbnails on the stage's
 * ground, under the frame's glass, the way the approved frame's pages screen lays them (a page
 * the size `cellWidth` gives, its number under it, 16 between the 8-padded cells, the first row
 * and the last clear of the pieces). Geometry, selection, drop targets and the operations are
 * app-core's (`@pdf-editor/app-core/pages`); this file owns the pointer, the keys and the motion.
 *
 * - **Windowed.** Only the rows within a screen of the view are mounted (with the focused page,
 *   which holds the keyboard), so a 500-page file keeps a few dozen cells; the engine renders the
 *   rows in view first (`RENDER_PRIORITY.visible`), their neighbours after (`offscreen`). As the
 *   mode opens only the rows in view are mounted, until its pages have landed (DSN-132).
 * - **Selecting.** A click selects a page, Shift a range, Ctrl or Cmd one more; a press on the
 *   ground and a sweep draws a marquee; a click on the ground clears. A finger held on a page
 *   lifts it into the selection, then taps add or remove pages (app-core `gridClick`); a tap
 *   with nothing selected opens the page. Keys: arrows, Home and End take the selection along
 *   (Shift grows it, Ctrl or Cmd leaves it), Space, Ctrl+A, Enter opens, Delete, R turns, Ctrl+D
 *   duplicates, Alt+arrows move the pages, Ctrl+Z and Ctrl+Shift+Z or Ctrl+Y undo and redo,
 *   Escape lets go of a drag, then of the selection, then goes back to reading.
 * - **Dragging.** A press that travels (a held finger that moves) picks up the page, or the
 *   selection that holds it; the 2 px bar shows where it will land, the pages beside the bar
 *   step aside, the grid scrolls under a pointer held near the pieces, and the drop is one move
 *   (`movePagesTo`). Lifting selects nothing. A second finger lets go of it: the page comes down
 *   where it was, as a pen's line goes (`mark/input.ts`).
 * - **Inserting.** PDF files dropped on the grid land at the gap under the pointer; the insert
 *   control shows its place with the same bar (`pagesUi.insertAt`).
 * - **Motion.** Cells sit at a `transform` that eases over `--dur` when they move (a move, a
 *   delete, an undo, making way), so a change is seen, not jumped; reduced motion makes it zero.
 *   Each commit is compared with the last one shown: a turned sheet turns, a page that went is
 *   turned out like a leaf of a book before the gap closes, and in again when it comes back, one
 *   that changes rows goes out at the end of its own (DSN-151), a copy comes from the page it
 *   copies, and a dragged page lifts from its place and comes down into its cell (`motion.ts`,
 *   DSN-125). Moves farther than half a row are not travelled: the pages settle in their places.
 *   Another document's pages are simply there.
 *   Opened from reading, every cell in view comes from its page's place in the reading column
 *   (`flight.ts`, DSN-132).
 * - **Escape** with nothing to let go of goes back to reading on the page the grid opened on,
 *   wherever it now stands, or its nearest neighbour if it was deleted (`returnPage`, DSN-125).
 */
import { RENDER_PRIORITY } from '@pdf-editor/app-core/engine';
import { dragHasFiles, filesFromDataTransfer } from '@pdf-editor/app-core/files';
import { pressDuringStroke } from '@pdf-editor/app-core/ink';
import {
  cellsInRect,
  clickSelection,
  type DropTarget,
  dropTargetAt,
  edgeScrollSpeed,
  focusSelection,
  type Gap,
  gapForIndex,
  gapBar,
  gridClick,
  gridNavigate,
  gridSelecting,
  makeWayNeighbours,
  marqueeSelection,
  movePagesBy,
  movePagesTo,
  originalOf,
  normalizeRect,
  type PageBox,
  pageBoxes,
  pageSelectionStore,
  type PagesGrid as Grid,
  pagesForDrag,
  revealOffset,
  selectAllOf,
  selectionSnapshot,
  thumbnailRequest,
  toggleSelection,
} from '@pdf-editor/app-core/pages';
import { viewStore } from '@pdf-editor/app-core/viewer';
import {
  activeDocument,
  type PageId,
  type VirtualDocument,
  type Workspace,
  workspaceStore,
} from '@pdf-editor/app-core/workspace';
import {
  type CSSProperties,
  type DragEvent as ReactDragEvent,
  type PointerEvent as ReactPointerEvent,
  startTransition,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import { useStage } from '../design';
import { m } from '../i18n';
import { notePainted, registerCanvas } from '../reader/canvases';
import { useStore } from '../reader/use-store';
import * as act from './actions';
import { type Arrival, land } from './flight';
import {
  type GridAction,
  gridAction,
  LONG_PRESS_MS,
  MAKE_WAY,
  MOUSE_SLOP,
  returnPage,
  scrollToShow,
  TOUCH_SLOP,
} from './input';
import { CELL_PAD, layoutGrid } from './layout';
import * as motion from './motion';
import styles from './pages.module.css';
import { Thumb } from './Thumb';
import { type Place, pagesUi, usePagesUi } from './ui';

/** Over this depth into the pieces' strip, a drag or a marquee scrolls the grid. */
const SCROLL_ZONE = 48;

interface GridProps {
  /** The room the frame's pieces take at the top and the bottom (16 + T + 16). */
  readonly insetY: number;
  /** Goes back to reading, at the focused page. */
  readonly onRead: () => void;
}

/** The grid of the workspace's active document; nothing without one. */
export function PagesGrid({ insetY, onRead }: GridProps) {
  const ws = useStore(workspaceStore, (s) => s.workspace);
  const doc = activeDocument(ws);
  if (doc === undefined) return null;
  return <DocumentGrid ws={ws} doc={doc} insetY={insetY} onRead={onRead} />;
}

/** A gesture in progress: from the press to the lift of the pointer. */
interface Press {
  readonly pointerId: number;
  readonly pointerType: string;
  readonly touch: boolean;
  readonly startX: number;
  readonly startY: number;
  x: number;
  y: number;
  readonly page: PageId | null;
  readonly shift: boolean;
  readonly mod: boolean;
  phase: 'press' | 'held' | 'drag' | 'marquee';
  timer: number;
  /** A marquee's start in table px and the selection it adds to. */
  origin?: { x: number; y: number };
  additive?: boolean;
  base?: ReturnType<typeof selectionSnapshot>;
}

/** Pages being dragged, the preview's size, and where the grabbed page's sheet stood (grid px). */
interface Drag {
  readonly pages: readonly PageId[];
  readonly grabbed: PageId;
  readonly w: number;
  readonly h: number;
  readonly from: motion.Box | null;
}

/** A cell as a commit showed it: its place (table px), its sheet in it, what it shows. */
interface Shown {
  readonly x: number;
  readonly y: number;
  readonly sheet: motion.Box;
  readonly rotation: number;
  /** The page it shows (source and index): a copy shows the same as its page. */
  readonly source: string;
  readonly index: number;
  /** In the hand: its place stands faint. */
  readonly held: boolean;
}

/** A cell just unmounted, and where it was drawn (table px) if it was on its way to its place. */
interface Gone {
  readonly el: HTMLElement;
  readonly on: { readonly x: number; readonly y: number } | undefined;
}

/** A commit of the grid, for the next one to compare with. */
interface Commit {
  readonly document: string;
  readonly columns: number;
  readonly order: ReadonlySet<PageId>;
  readonly cells: ReadonlyMap<PageId, Shown>;
  readonly scroll: number;
}

/**
 * What a page shows, the same for a page and its copy: a copy is a page of a file of its own
 * (DSN-168), and an extracted page has a source of its own over the same file.
 */
function showsOf(ref: VirtualDocument['pages'][number]['ref']): string {
  if (ref.kind !== 'source') return JSON.stringify(ref);
  const { source, index } = originalOf(ref);
  return `${workspaceStore.getState().files[source]?.bytes ?? source}:${index}`;
}

/** A mounted cell as its commit laid it out (its inline place and its sheet's box). */
function shownOf(el: HTMLElement): Shown | undefined {
  const place = /translate\(([-\d.]+)px, ([-\d.]+)px\)/.exec(el.style.transform);
  const sheet = el.querySelector<HTMLElement>('[data-sheet]');
  if (place === null || sheet === null) return undefined;
  const n = (v: string) => Number.parseFloat(v) || 0;
  return {
    x: n(place[1] ?? ''),
    y: n(place[2] ?? ''),
    sheet: {
      left: n(sheet.style.left),
      top: n(sheet.style.top),
      width: n(sheet.style.width),
      height: n(sheet.style.height),
    },
    rotation: n(el.dataset.rotation ?? ''),
    source: el.dataset.shows ?? '',
    index: n(el.getAttribute('aria-posinset') ?? '') - 1,
    held: el.dataset.dragging !== undefined,
  };
}

/** Of the cells showing `source`, the one nearest `index` other than `self`. */
function nearestShowing(
  cells: ReadonlyMap<PageId, Shown>,
  source: string,
  index: number,
  self: PageId,
): Shown | undefined {
  let best: Shown | undefined;
  for (const [id, cell] of cells) {
    if (id === self || cell.source !== source) continue;
    if (!best || Math.abs(cell.index - index) < Math.abs(best.index - index)) best = cell;
  }
  return best;
}

/**
 * The drag preview is the grabbed page at this scale, hung above and right of the pointer
 * by `PREVIEW_OFF` (below it on the top row, clear of the top pieces): the point under the
 * pointer, where the insertion bar shows, stays clear, and a finger does not cover it.
 */
const PREVIEW_SCALE = 0.6;
const PREVIEW_OFF = 16;

const sameGap = (a: Gap | undefined, b: Gap | undefined) =>
  a?.index === b?.index && a?.row === b?.row && a?.column === b?.column;

function DocumentGrid({
  ws,
  doc,
  insetY,
  onRead,
}: {
  readonly ws: Workspace;
  readonly doc: VirtualDocument;
  readonly insetY: number;
  readonly onRead: () => void;
}) {
  const { sys: s, stage, wake } = useStage();
  const scrollerRef = useRef<HTMLDivElement>(null);
  const previewRef = useRef<HTMLDivElement>(null);
  /** Where pages that left are turned out, over the grid. */
  const goneRef = useRef<HTMLDivElement>(null);
  /** What lies under pages settling in their places. */
  const underRef = useRef<HTMLDivElement>(null);
  const marqueeRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [dpr, setDpr] = useState(() => window.devicePixelRatio || 1);
  const [rows, setRows] = useState({ from: 0, to: -1, inFrom: 0, inTo: -1 });
  const [drag, setDrag] = useState<Drag | null>(null);
  const [target, setTarget] = useState<DropTarget | null>(null);
  const [marquee, setMarquee] = useState(false);
  const [lifted, setLifted] = useState<PageId | null>(null);
  const selected = useStore(pageSelectionStore, (st) => st.selected);
  const focused = useStore(pageSelectionStore, (st) => st.focused);
  const insertAt = usePagesUi((ui) => ui.insertAt);

  const { C } = s;
  const grid = useMemo<Grid | null>(
    () => (size.width === 0 ? null : layoutGrid(ws, size.width, C, insetY)),
    [ws, size.width, C, insetY],
  );
  const order = useMemo(() => doc.pages.map((p) => p.id), [doc]);

  // What the handlers read: this render's values.
  const live = useRef({ ws, doc, grid, order, size, insetY, onRead, drag, target });
  useLayoutEffect(() => {
    live.current = { ws, doc, grid, order, size, insetY, onRead, drag, target };
  });
  const press = useRef<Press | null>(null);
  /** The page the grid opened on, and the order then: where Escape goes back to. */
  const cameFrom = useRef<{ id: PageId; order: readonly PageId[] } | null>(null);
  /** The mounted cells, and those just unmounted (their pixels still drawn) for this commit. */
  const cellEls = useRef(new Map<PageId, HTMLElement>());
  const goneEls = useRef(new Map<PageId, Gone>());
  const cellRef = useCallback((el: HTMLElement | null) => {
    const id = el?.dataset.pageId as PageId | undefined;
    if (!el || id === undefined) return;
    cellEls.current.set(id, el);
    goneEls.current.delete(id);
    return () => {
      if (cellEls.current.get(id) === el) cellEls.current.delete(id);
      // Read while it is still in the document.
      const moving = el.getAnimations().length > 0;
      const drawn = moving ? new DOMMatrixReadOnly(getComputedStyle(el).transform) : undefined;
      goneEls.current.set(id, { el, on: drawn && { x: drawn.e, y: drawn.f } });
    };
  }, []);
  /** The last commit, and the dragged page coming down at the next one (from the preview's box). */
  const lastCommit = useRef<Commit | null>(null);
  const landing = useRef<{ id: PageId; box: motion.Box } | null>(null);
  const started = useMemo(() => motion.awake(wake), [wake]);
  /** The page whose cell takes the keyboard's focus once it is rendered. */
  const pendingFocus = useRef<PageId | null>(null);
  const loop = useRef(0);

  /** A client box in the grid's own px (the preview's and the leaving pages' layer). */
  const localBox = (r: DOMRect): motion.Box => {
    const el = scrollerRef.current;
    const g = el?.getBoundingClientRect();
    const k = el && g && el.offsetWidth > 0 ? g.width / el.offsetWidth : 1;
    return {
      left: (r.left - (g?.left ?? 0)) / k,
      top: (r.top - (g?.top ?? 0)) / k,
      width: r.width / k,
      height: r.height / k,
    };
  };

  /** Table px (x from the grid's left, y from its top, scroll included) of a client point. */
  const tableAt = (clientX: number, clientY: number) => {
    const el = scrollerRef.current;
    if (!el) return { x: 0, y: 0 };
    const r = el.getBoundingClientRect();
    const k = el.offsetWidth > 0 ? r.width / el.offsetWidth : 1;
    return { x: (clientX - r.left) / k, y: (clientY - r.top) / k + el.scrollTop };
  };

  /** Whether the pages that flew in from reading lie in their places. */
  const landed = useRef(false);
  /** Reads the scroll position: the rows to mount and the rows in view. */
  const sync = useCallback(() => {
    const el = scrollerRef.current;
    const g = live.current.grid;
    const section = g?.layout.sections[0];
    if (!el || !g || !section) return;
    const top = el.scrollTop;
    const height = el.clientHeight;
    const pitch = g.metrics.rowHeight;
    const last = Math.max(0, section.rows - 1);
    const clamp = (r: number) => Math.min(last, Math.max(0, r));
    const inFrom = clamp(Math.floor((top - section.gridTop) / pitch));
    // The far end is not held to the rows there are: a row that comes (an undone delete) is shown
    // in the same commit, so the page that goes over to it is seen going.
    const inTo = Math.max(0, Math.floor((top + height - section.gridTop) / pitch));
    // The rows round the view wait until the pages have landed: nothing is built in flight.
    const overscan = landed.current ? Math.max(1, Math.ceil(height / pitch)) + 1 : 0;
    const next = {
      from: clamp(inFrom - overscan),
      to: inTo + overscan,
      inFrom,
      inTo,
    };
    setRows((was) =>
      was.from === next.from &&
      was.to === next.to &&
      was.inFrom === next.inFrom &&
      was.inTo === next.inTo
        ? was
        : next,
    );
  }, []);

  // The scroller's size and the screen's pixel ratio, measured before the first paint.
  useLayoutEffect(() => {
    const el = scrollerRef.current;
    if (!el) return;
    const measure = () => {
      setSize((was) =>
        was.width === el.clientWidth && was.height === el.clientHeight
          ? was
          : { width: el.clientWidth, height: el.clientHeight },
      );
      setDpr(window.devicePixelRatio || 1);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // The grid opens on the page being read: centred in the room the pieces leave, and focused.
  const revealed = useRef(false);
  useLayoutEffect(() => {
    const el = scrollerRef.current;
    if (!el || !grid || revealed.current) return;
    revealed.current = true;
    const index = Math.min(viewStore.getState().currentPage, doc.pages.length - 1);
    const page = doc.pages[Math.max(0, index)];
    el.scrollTop = revealOffset(grid, 0, Math.max(0, index), el.clientHeight, {
      top: insetY,
      bottom: insetY,
    });
    if (page !== undefined) {
      pageSelectionStore.getState().apply({ selected: new Set(), anchor: null, focused: page.id });
      pendingFocus.current = page.id;
      cameFrom.current = { id: page.id, order: doc.pages.map((p) => p.id) };
    }
    sync();
  });

  // The first window of cells: the pages flying in from reading land in it, before it is painted.
  const laid = useRef(false);
  useLayoutEffect(() => {
    const el = scrollerRef.current;
    if (laid.current || !el || rows.to < rows.from) return;
    laid.current = true;
    const view = el.getBoundingClientRect();
    const pages = new Map<number, Arrival>();
    for (const cell of el.querySelectorAll<HTMLElement>('[data-page-id]')) {
      const r = cell.getBoundingClientRect();
      const sheet = cell.querySelector<HTMLElement>('[data-sheet]');
      if (!sheet || r.bottom <= view.top || r.top >= view.bottom) continue;
      const number = cell.querySelector<HTMLElement>(`.${styles.number}`) ?? undefined;
      pages.set(Number(sheet.dataset.pageIndex), { sheet, cell, number });
    }
    land('pages', stage.current?.querySelector('[data-flight]') ?? null, pages, wake, () => {
      landed.current = true;
      startTransition(sync);
    });
  });

  // A new layout (a change to the pages, a new width) keeps the scroll and remounts the window.
  useLayoutEffect(() => {
    if (grid) sync();
  }, [grid, sync]);

  // The focused cell takes the keyboard's focus once it is in the DOM.
  useLayoutEffect(() => {
    const id = pendingFocus.current;
    if (id === null) return;
    const cell = scrollerRef.current?.querySelector<HTMLElement>(`[data-page-id="${id}"]`);
    if (!cell) return;
    pendingFocus.current = null;
    cell.focus({ preventScroll: true });
  });

  // Scrolling: the mounted rows, once a frame.
  useEffect(() => {
    const el = scrollerRef.current;
    if (!el) return;
    let frame = 0;
    const onScroll = () => {
      if (frame === 0) {
        frame = requestAnimationFrame(() => {
          frame = 0;
          sync();
        });
      }
    };
    el.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      el.removeEventListener('scroll', onScroll);
      cancelAnimationFrame(frame);
    };
  }, [sync]);

  /** Brings the page's row into the room the pieces leave, and gives its cell the focus. */
  const focusPage = (id: PageId, index: number) => {
    const el = scrollerRef.current;
    const g = live.current.grid;
    const section = g?.layout.sections[0];
    if (el && g && section) {
      const row = Math.floor(index / Math.max(1, g.metrics.columns));
      const top = section.gridTop + row * g.metrics.rowHeight;
      el.scrollTop = scrollToShow(
        top - CELL_PAD,
        top + g.metrics.rowHeight - g.metrics.gapY + CELL_PAD,
        el.scrollTop,
        el.clientHeight,
        live.current.insetY,
      );
    }
    const cell = el?.querySelector<HTMLElement>(`[data-page-id="${id}"]`);
    if (cell) cell.focus({ preventScroll: true });
    else pendingFocus.current = id;
  };

  const open = (id: PageId) => {
    pageSelectionStore.getState().setFocused(id);
    live.current.onRead();
  };

  // ---------------------------------------------------------------------------------------
  // Keys

  /** Lets go of a press, a drag or a marquee: nothing moves; a dragged page comes down. */
  const cancelGesture = () => {
    const d = live.current.drag;
    const preview = previewRef.current;
    if (d !== null && preview !== null) {
      landing.current = { id: d.grabbed, box: localBox(preview.getBoundingClientRect()) };
    }
    const p = press.current;
    if (p !== null) window.clearTimeout(p.timer);
    press.current = null;
    cancelAnimationFrame(loop.current);
    loop.current = 0;
    setDrag(null);
    setTarget(null);
    setMarquee(false);
    setLifted(null);
  };

  const run = (action: GridAction, inGrid: boolean): boolean => {
    const { ws: now, order: pages, grid: g } = live.current;
    const state = selectionSnapshot();
    const store = pageSelectionStore.getState();
    switch (action.kind) {
      case 'undo':
      case 'redo':
        act[action.kind]();
        // The focus went with a page that left, or to one that came.
        if (inGrid && selectionSnapshot().focused !== state.focused) refocus(now);
        return true;
      case 'escape':
        if (press.current !== null || live.current.drag !== null) {
          cancelGesture();
        } else if (pagesUi.get().notice !== undefined) {
          pagesUi.set({ notice: undefined });
        } else if (gridSelecting(pageSelectionStore.getState())) {
          store.endSelecting();
        } else {
          const from = cameFrom.current;
          const back = from === null ? undefined : returnPage(from.id, from.order, pages);
          if (back !== undefined) store.setFocused(back);
          live.current.onRead();
        }
        return true;
      default:
        break;
    }
    if (!inGrid || !g) return false;
    pagesUi.set({ notice: undefined });
    const at = state.focused === null ? -1 : pages.indexOf(state.focused);
    switch (action.kind) {
      case 'focus': {
        const next =
          at < 0
            ? { section: 0, index: 0 }
            : gridNavigate([pages.length], g.metrics.columns, 0, at, action.key);
        const id = next === null ? undefined : pages[next.index];
        if (next === null || id === undefined) return true;
        store.apply(focusSelection(state, pages, id, action.how));
        focusPage(id, next.index);
        return true;
      }
      case 'move': {
        const delta = (action.by === 'row' ? g.metrics.columns : 1) * (action.forward ? 1 : -1);
        movePagesBy(act.targets(), delta);
        const id = selectionSnapshot().focused;
        const index =
          id === null
            ? -1
            : (activeDocument(workspaceStore.getState().workspace)?.pages.findIndex(
                (p) => p.id === id,
              ) ?? -1);
        if (id !== null && index >= 0) focusPage(id, index);
        return true;
      }
      case 'toggle':
        if (state.focused !== null) store.apply(toggleSelection(state, state.focused));
        return true;
      case 'open':
        if (state.focused !== null) open(state.focused);
        return true;
      case 'all':
        store.apply(selectAllOf(pages, state.focused));
        return true;
      case 'delete':
        act.remove();
        refocus(now);
        return true;
      case 'rotate':
        act.rotate();
        return true;
      case 'duplicate':
        void act.duplicate();
        return true;
    }
  };

  /** After a delete, an undo or a redo, the focus lands where app-core put it. */
  const refocus = (before: Workspace) => {
    const id = selectionSnapshot().focused;
    const after = workspaceStore.getState().workspace;
    if (id === null || after === before) return;
    const index = activeDocument(after)?.pages.findIndex((p) => p.id === id) ?? -1;
    if (index >= 0) focusPage(id, index);
  };

  // Undo, redo and Escape work wherever the focus is in the mode; the rest in the grid.
  const keys = useRef(run);
  useLayoutEffect(() => {
    keys.current = run;
  });
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const t = event.target;
      // A disabled toolbar button keeps the focus and prevents every key (Base UI), so
      // Ctrl+Z still has to work after Redo greys out under the pointer.
      const disabledButton = t instanceof HTMLElement && t.closest('[aria-disabled="true"]');
      if (event.defaultPrevented && !disabledButton) return;
      if (
        t instanceof HTMLElement &&
        t.closest('input, textarea, [contenteditable], [role="menu"]')
      ) {
        return;
      }
      const action = gridAction({
        key: event.key,
        shift: event.shiftKey,
        mod: event.ctrlKey || event.metaKey,
        alt: event.altKey,
      });
      if (action === undefined) return;
      const inGrid = t instanceof Node && scrollerRef.current?.contains(t) === true;
      if (keys.current(action, inGrid)) event.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // ---------------------------------------------------------------------------------------
  // Pointer: select, marquee, lift and drag

  /** Where a drop at the press's point lands, the preview following it. */
  const followDrag = (p: Press) => {
    const { grid: g, drag: d, insetY: inset } = live.current;
    if (!g) return;
    const { x, y } = tableAt(p.x, p.y);
    const next = dropTargetAt(g, x, y);
    setTarget((was) =>
      was?.document === next?.document && sameGap(was?.gap, next?.gap) ? was : next,
    );
    const preview = previewRef.current;
    const el = scrollerRef.current;
    if (preview && el && d) {
      const at = y - el.scrollTop;
      // Below the pointer when above it would be under the top pieces.
      const above = at - PREVIEW_OFF - d.h;
      const below = above < inset;
      const top = below ? at + PREVIEW_OFF : above;
      const left = x + PREVIEW_OFF;
      // Going over to the other side of the pointer, it swings there instead of jumping.
      const side = below ? 'below' : 'above';
      if (preview.dataset.side !== undefined && preview.dataset.side !== side) {
        motion.swing(preview, top - (below ? above : at + PREVIEW_OFF), started);
      }
      preview.dataset.side = side;
      preview.style.translate = `${left.toFixed(1)}px ${top.toFixed(1)}px`;
    }
  };

  /** The marquee's rectangle at the press's point, and the pages it holds. */
  const followMarquee = (p: Press) => {
    const { grid: g, order: pages } = live.current;
    const box = marqueeRef.current;
    if (!g || !p.origin || !p.base) return;
    const { x, y } = tableAt(p.x, p.y);
    const rect = normalizeRect(p.origin.x, p.origin.y, x, y);
    if (box) {
      box.style.transform = `translate(${rect.left}px, ${rect.top}px)`;
      box.style.width = `${rect.right - rect.left}px`;
      box.style.height = `${rect.bottom - rect.top}px`;
    }
    const hits = cellsInRect(g.layout, g.metrics, rect).flatMap((h) =>
      h.indices.flatMap((i) => (pages[i] === undefined ? [] : [pages[i]])),
    );
    pageSelectionStore.getState().apply(marqueeSelection(p.base, hits, p.additive === true));
  };

  /** Scrolls under a pointer held near the pieces, while a drag or a marquee runs. */
  const scrollLoop = () => {
    loop.current = 0;
    const p = press.current;
    const el = scrollerRef.current;
    if (!p || !el || (p.phase !== 'drag' && p.phase !== 'marquee')) return;
    const r = el.getBoundingClientRect();
    const inset = live.current.insetY;
    const speed = edgeScrollSpeed(p.y, r.top + inset - SCROLL_ZONE, r.bottom - inset + SCROLL_ZONE);
    if (speed !== 0) {
      const before = el.scrollTop;
      el.scrollTop = before + speed;
      if (el.scrollTop !== before) {
        if (p.phase === 'drag') followDrag(p);
        else followMarquee(p);
      }
    }
    loop.current = requestAnimationFrame(scrollLoop);
  };

  const startDrag = (p: Press) => {
    const { ws: now } = live.current;
    if (p.page === null) return;
    const sheet = scrollerRef.current?.querySelector<HTMLElement>(
      `[data-page-id="${p.page}"] [data-sheet]`,
    );
    const from = sheet ? localBox(sheet.getBoundingClientRect()) : null;
    p.phase = 'drag';
    const d: Drag = {
      pages: pagesForDrag(now, selectionSnapshot(), p.page),
      grabbed: p.page,
      w: (from?.width ?? 0) * PREVIEW_SCALE,
      h: (from?.height ?? 0) * PREVIEW_SCALE,
      from,
    };
    live.current.drag = d;
    setDrag(d);
    setLifted(null);
    if (loop.current === 0) loop.current = requestAnimationFrame(scrollLoop);
  };

  const startMarquee = (p: Press) => {
    p.phase = 'marquee';
    setMarquee(true);
    if (loop.current === 0) loop.current = requestAnimationFrame(scrollLoop);
  };

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (press.current !== null) {
      if (pressDuringStroke(press.current.pointerType, event.pointerType) === 'drop') {
        cancelGesture();
      }
      return;
    }
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    const cell = (event.target as HTMLElement).closest<HTMLElement>('[data-page-id]');
    const page = (cell?.dataset.pageId as PageId | undefined) ?? null;
    const touch = event.pointerType !== 'mouse';
    const p: Press = {
      pointerId: event.pointerId,
      pointerType: event.pointerType,
      touch,
      startX: event.clientX,
      startY: event.clientY,
      x: event.clientX,
      y: event.clientY,
      page,
      shift: event.shiftKey,
      mod: event.ctrlKey || event.metaKey,
      phase: 'press',
      timer: 0,
    };
    if (page === null) {
      // The ground: a sweep draws a marquee (a finger scrolls instead).
      if (touch) return;
      // The keyboard's focus stays where it is.
      event.preventDefault();
      p.origin = tableAt(event.clientX, event.clientY);
      p.additive = p.shift || p.mod;
      p.base = selectionSnapshot();
    } else if (touch) {
      // A held finger lifts the page into the selection.
      p.timer = window.setTimeout(() => {
        if (press.current !== p || p.phase !== 'press') return;
        p.phase = 'held';
        const state = selectionSnapshot();
        if (!state.selected.has(page))
          pageSelectionStore.getState().apply(toggleSelection(state, page));
        setLifted(page);
      }, LONG_PRESS_MS);
    }
    press.current = p;
    pagesUi.set({ notice: undefined });

    const move = (e: PointerEvent) => {
      if (e.pointerId !== p.pointerId || press.current !== p) return;
      p.x = e.clientX;
      p.y = e.clientY;
      const travel = Math.hypot(p.x - p.startX, p.y - p.startY);
      if (p.phase === 'press') {
        if (p.touch) {
          // Moving before the hold is a scroll: the browser takes it.
          if (travel > TOUCH_SLOP) end();
          return;
        }
        if (travel <= MOUSE_SLOP) return;
        scrollerRef.current?.setPointerCapture(p.pointerId);
        if (p.page === null) startMarquee(p);
        else startDrag(p);
      } else if (p.phase === 'held') {
        if (travel > TOUCH_SLOP) startDrag(p);
      } else if (p.phase === 'drag') {
        followDrag(p);
      } else {
        followMarquee(p);
      }
    };
    const up = (e: PointerEvent) => {
      if (e.pointerId !== p.pointerId) return;
      // Let go of before it lifted (Escape, a second finger): it does nothing.
      if (press.current === p) {
        if (p.phase === 'drag') drop();
        else if (p.phase === 'press') click(p);
      }
      end();
    };
    const cancel = (e: PointerEvent) => {
      if (e.pointerId !== p.pointerId) return;
      end();
    };
    const end = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', cancel);
      if (press.current === p) cancelGesture();
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', cancel);
  };

  /** A press that did not travel: select (or open, a finger outside selection mode). */
  const click = (p: Press) => {
    const { order: pages } = live.current;
    const store = pageSelectionStore.getState();
    const state = selectionSnapshot();
    if (p.page === null) {
      if (!p.shift && !p.mod) store.clear();
      return;
    }
    const index = pages.indexOf(p.page);
    if (p.touch) {
      const result = gridClick(state, pages, p.page, {
        shift: false,
        mod: false,
        circle: false,
        selecting: gridSelecting(store),
      });
      if (result.kind === 'open') open(result.pageId);
      else store.apply(result.selection);
      return;
    }
    store.apply(clickSelection(state, pages, p.page, { shift: p.shift, mod: p.mod }));
    focusPage(p.page, index);
  };

  /** The dragged pages land at the bar: one move, the selection as it was. */
  const drop = () => {
    const { drag: d, target: t } = live.current;
    if (d === null || t === null || t.collapsed) return;
    movePagesTo(d.pages, { document: t.document, index: t.index }, { select: false });
    pageSelectionStore.getState().setFocused(d.grabbed);
  };

  // A held finger keeps the page: the grid does not scroll under it.
  useEffect(() => {
    const el = scrollerRef.current;
    if (!el) return;
    const hold = (event: TouchEvent) => {
      const p = press.current;
      if (p !== null && (p.phase === 'held' || p.phase === 'drag') && event.cancelable) {
        event.preventDefault();
      }
    };
    el.addEventListener('touchmove', hold, { passive: false });
    return () => el.removeEventListener('touchmove', hold);
  }, []);

  // Leaving: no gesture survives the grid.
  useEffect(
    () => () => {
      const p = press.current;
      if (p !== null) window.clearTimeout(p.timer);
      cancelAnimationFrame(loop.current);
    },
    [],
  );

  // The preview lifts from the grabbed page's place to the pointer, before it is first painted,
  // and shows the page's pixels, for the glass too.
  const follow = useRef(followDrag);
  useLayoutEffect(() => {
    follow.current = followDrag;
  });
  useLayoutEffect(() => {
    const preview = previewRef.current;
    if (!drag || !preview) return;
    const p = press.current;
    if (p !== null) follow.current(p);
    const [x = 0, y = 0] = preview.style.translate.split(' ').map((v) => Number.parseFloat(v));
    if (drag.from !== null) motion.lift(preview, drag.from, { x, y }, started);
    const canvas = preview.querySelector('canvas');
    const from = scrollerRef.current?.querySelector<HTMLCanvasElement>(
      `[data-page-id="${drag.grabbed}"] canvas`,
    );
    if (!canvas) return;
    const unregister = registerCanvas(canvas, 'page');
    if (from && from.width > 0) {
      canvas.width = from.width;
      canvas.height = from.height;
      canvas.getContext('2d')?.drawImage(from, 0, 0);
      notePainted(canvas);
    }
    return () => {
      unregister();
      canvas.width = 0;
      canvas.height = 0;
    };
  }, [drag, started]);

  // ---------------------------------------------------------------------------------------
  // Files dropped on the grid insert at the gap under them

  const dropPlace = (clientX: number, clientY: number): Place | undefined => {
    const { grid: g } = live.current;
    if (!g) return undefined;
    const { x, y } = tableAt(clientX, clientY);
    const t = dropTargetAt(g, x, y);
    return t === null ? undefined : { document: t.document, index: t.index };
  };
  const fileDrag = {
    onDragEnter: (event: ReactDragEvent) => {
      if (!dragHasFiles(event.dataTransfer)) return;
      event.stopPropagation();
    },
    onDragOver: (event: ReactDragEvent) => {
      if (!dragHasFiles(event.dataTransfer)) return;
      event.stopPropagation();
      event.preventDefault();
      event.dataTransfer.dropEffect = 'copy';
      const place = dropPlace(event.clientX, event.clientY);
      const was = pagesUi.get().insertAt;
      if (was?.document !== place?.document || was?.index !== place?.index) {
        pagesUi.set({ insertAt: place });
      }
    },
    onDragLeave: (event: ReactDragEvent) => {
      if (!dragHasFiles(event.dataTransfer)) return;
      event.stopPropagation();
      if (!scrollerRef.current?.contains(event.relatedTarget as Node | null)) {
        pagesUi.set({ insertAt: undefined });
      }
    },
    onDrop: (event: ReactDragEvent) => {
      if (!dragHasFiles(event.dataTransfer)) return;
      event.stopPropagation();
      event.preventDefault();
      const place = dropPlace(event.clientX, event.clientY);
      // Read now: the browser empties the transfer once this handler returns.
      const files = filesFromDataTransfer(event.dataTransfer, () => true);
      pagesUi.set({ insertAt: undefined, notice: undefined });
      if (place !== undefined) void files.then((list) => act.insertFiles(list, place));
    },
  };

  // ---------------------------------------------------------------------------------------
  // Motion: this commit against the last one shown (DSN-125)

  useLayoutEffect(() => {
    const was = lastCommit.current;
    const gone = [...goneEls.current];
    goneEls.current.clear();
    const scroll = scrollerRef.current?.scrollTop ?? 0;
    const cells = new Map<PageId, Shown>();
    for (const [id, el] of cellEls.current) {
      const shown = shownOf(el);
      if (shown !== undefined) cells.set(id, shown);
    }
    const columns = grid?.metrics.columns ?? 0;
    const now: Commit = { document: doc.id, columns, order: new Set(order), cells, scroll };
    lastCommit.current = now;
    // Another document (an extract, its undo, another file) is not a change of this one: its pages
    // are simply there.
    if (was?.document !== doc.id) {
      for (const el of cellEls.current.values()) {
        const same = gone.find(
          ([, g]) =>
            g.el.dataset.shows === el.dataset.shows &&
            g.el.dataset.rotation === el.dataset.rotation,
        );
        if (same) motion.keepPicture(el, same[1].el);
      }
      return;
    }
    const layer = goneRef.current;
    const under = underRef.current;
    if (grid === null || layer === null || under === null) return;
    // How far pages went on and back in the order. Both, and some were taken past the others: the
    // farther ones, as the pages they pass each step aside for them.
    let onward = 0;
    let back = 0;
    for (const [id, box] of now.cells) {
      const places = box.index - (was.cells.get(id)?.index ?? box.index);
      onward = Math.max(onward, places);
      back = Math.max(back, -places);
    }
    const passes = (places: number) =>
      onward > 0 && back > 0 && (onward > back ? places > 0 : back > onward && places < 0);
    // Farther than half a row, the pages do not travel: they settle in their places (DSN-151).
    const far = onward > 0 && back > 0 ? Math.min(onward, back) : Math.max(onward, back);
    const settles = far * 2 > columns;
    const near = (a: number, b: number) => Math.abs(a - b) <= MAKE_WAY;
    const seen = (y: number) => y < size.height && y + grid.metrics.rowHeight > 0;
    const remain = (el: HTMLElement, { x, y, held }: Shown) => {
      const at = { x, y: y - was.scroll + scroll };
      if (held || !seen(y - was.scroll)) return;
      const over = [...now.cells.values()].find((c) => near(c.x, at.x) && near(c.y, at.y));
      motion.remain(el, over ?? at, over !== undefined, under, started);
    };
    // Pages that went: a still copy is turned out where each stood, or goes into the page it copied.
    let turned = 0;
    for (const [id, { el, on }] of gone) {
      const box = was.cells.get(id);
      if (box === undefined || (now.order.has(id) && !settles)) continue;
      const into = nearestShowing(now.cells, box.source, box.index, id);
      if (settles && (into !== undefined || now.order.has(id))) {
        remain(el, box);
        continue;
      }
      const at = on ?? box;
      if (!seen(at.y - was.scroll)) continue;
      if (into === undefined) turned += 1;
      motion.leave(
        id,
        el,
        { x: at.x, y: at.y - was.scroll },
        into === undefined ? null : { x: into.x, y: into.y - scroll },
        layer,
        started,
      );
    }
    for (const [id, box] of now.cells) {
      const el = cellEls.current.get(id);
      const sheet = el?.querySelector<HTMLElement>('[data-sheet]') ?? null;
      if (!el || !sheet) continue;
      const old = was.cells.get(id);
      const places = old === undefined ? 0 : box.index - old.index;
      const lands = landing.current?.id === id;
      const moved = [el];
      if (settles) {
        const stays = old !== undefined && near(old.x, box.x) && near(old.y, box.y);
        const copied = !was.order.has(id) && nearestShowing(was.cells, box.source, box.index, id);
        if (old !== undefined && !stays) remain(el, old);
        if (!stays && !lands && (was.order.has(id) || copied)) motion.settle(el, sheet, started);
        if (copied) continue;
      } else if (old !== undefined && places !== 0 && !lands) {
        if (passes(places)) {
          motion.slide(el, old, box);
          motion.passUnder(el);
        } else if (
          was.columns === columns &&
          Math.floor(old.index / columns) !== Math.floor(box.index / columns)
        ) {
          const { cellWidth, gapX } = grid.metrics;
          const by = places * (cellWidth + gapX);
          const rolled = { was: was.scroll, now: scroll };
          const out = motion.wrap(id, el, old, box, by, size.width, rolled, layer);
          if (out) moved.push(out);
        } else motion.slide(el, old, box);
      }
      if (turned > 0 && !settles) for (const m of moved) motion.waitForLeaves(m, turned);
      if (!was.order.has(id)) {
        // A page that came: a copy from the page it copies, if that was shown, else turned in.
        const from = nearestShowing(was.cells, box.source, box.index, id);
        if (from === undefined) {
          if (seen(box.y - scroll)) motion.comeIn(id, el, sheet, started);
        } else {
          const dy = from.y - was.scroll + scroll - box.y;
          motion.appear(el, { dx: from.x - box.x, dy }, started);
        }
      } else if (
        old !== undefined &&
        (old.rotation !== box.rotation ||
          old.sheet.width !== box.sheet.width ||
          old.sheet.height !== box.sheet.height ||
          old.sheet.top !== box.sheet.top ||
          old.sheet.left !== box.sheet.left)
      ) {
        // A sheet turned, or its box changed: from where it stood to its new shape.
        motion.turn(
          sheet,
          old.sheet,
          box.sheet,
          motion.shortestTurn(box.rotation - old.rotation),
          started,
        );
      }
    }
    // The dragged page comes down from the preview into its cell.
    const l = landing.current;
    if (l !== null && drag === null) {
      landing.current = null;
      const el = cellEls.current.get(l.id);
      const sheet = el?.querySelector<HTMLElement>('[data-sheet]');
      const box = now.cells.get(l.id);
      if (el && sheet && box) {
        const own = {
          ...box.sheet,
          left: box.x + box.sheet.left,
          top: box.y + box.sheet.top - scroll,
        };
        motion.land(el, sheet, l.box, own);
      }
    }
  });

  // ---------------------------------------------------------------------------------------
  // Render

  if (!grid) {
    return (
      <div className={styles.grid}>
        <div ref={scrollerRef} className={styles.scroller} />
      </div>
    );
  }
  const { metrics } = grid;
  const section = grid.layout.sections[0];
  const count = doc.pages.length;

  // The bar: where dragged pages, or inserted ones, will land.
  const insertGap =
    insertAt?.document === doc.id ? gapForIndex(metrics, count, insertAt.index) : undefined;
  const gap = drag !== null ? target?.gap : insertGap;
  const way = new Map(
    makeWayNeighbours(
      grid,
      gap === undefined ? null : { document: doc.id, index: gap.index, gap, collapsed: false },
    ),
  );
  const bar = gap === undefined || section === undefined ? undefined : gapBar(metrics, gap);
  const dragging = new Set(drag?.pages ?? []);

  // The window of rows, and the focused page (it holds the keyboard) wherever it is.
  const boxes: PageBox[] = rows.to < rows.from ? [] : pageBoxes(ws, grid, 0, rows.from, rows.to);
  const keep = focused ?? order[0];
  const keepIndex = keep === undefined ? -1 : order.indexOf(keep);
  if (keepIndex >= 0 && !boxes.some((b) => b.index === keepIndex)) {
    const row = Math.floor(keepIndex / Math.max(1, metrics.columns));
    boxes.push(...pageBoxes(ws, grid, 0, row, row).filter((b) => b.index === keepIndex));
  }
  const tabStop = keepIndex >= 0 ? order[keepIndex] : undefined;

  const cells = boxes.map((box) => {
    const page = doc.pages[box.index];
    if (page === undefined) return null;
    const inView = box.row >= rows.inFrom && box.row <= rows.inTo;
    const width = box.sheet.right - box.sheet.left;
    const height = box.sheet.bottom - box.sheet.top;
    const request = thumbnailRequest(
      ws,
      page,
      width,
      dpr,
      inView ? RENDER_PRIORITY.visible : RENDER_PRIORITY.offscreen,
    );
    const isSelected = selected.has(page.id);
    const shift = (way.get(page.id) ?? 0) * MAKE_WAY;
    const x = box.cell.left - CELL_PAD + shift;
    const y = box.cell.top - CELL_PAD;
    const sheetBox = {
      left: box.sheet.left - box.cell.left + CELL_PAD,
      top: box.sheet.top - box.cell.top + CELL_PAD,
      width,
      height,
    };
    const style: CSSProperties = {
      width: metrics.cellWidth + 2 * CELL_PAD,
      height: metrics.rowHeight - metrics.gapY + 2 * CELL_PAD,
      transform: `translate(${x}px, ${y}px)`,
    };
    return (
      <div
        key={page.id}
        ref={cellRef}
        role="option"
        className={styles.cell}
        aria-selected={isSelected}
        aria-label={m.reader_page({ number: box.index + 1, count })}
        aria-posinset={box.index + 1}
        aria-setsize={count}
        tabIndex={page.id === tabStop ? 0 : -1}
        data-page-id={page.id}
        data-shows={showsOf(page.ref)}
        data-rotation={page.rotation}
        data-dragging={dragging.has(page.id) || undefined}
        data-lifted={lifted === page.id || undefined}
        style={style}
        onDoubleClick={() => open(page.id)}
        onFocus={() => {
          if (selectionSnapshot().focused !== page.id) {
            pageSelectionStore.getState().setFocused(page.id);
          }
        }}
      >
        <div className={styles.sheet} data-sheet="" data-page-index={box.index} style={sheetBox}>
          {page.ref.kind === 'source' && request !== undefined ? (
            <Thumb
              sourceId={page.ref.source}
              index={page.ref.index}
              rotation={page.rotation}
              bucket={request.bucket}
              priority={request.priority}
              crop={page.cropBox}
            />
          ) : null}
        </div>
        <span className={styles.number} style={{ top: metrics.boxHeight + CELL_PAD + 8 }}>
          {box.index + 1}
        </span>
      </div>
    );
  });

  return (
    <div className={styles.grid}>
      <div
        ref={scrollerRef}
        className={styles.scroller}
        role="listbox"
        aria-multiselectable="true"
        aria-label={m.reader_pages({ title: doc.title })}
        // Its pages hold the focus; the list itself only takes it from a script.
        tabIndex={-1}
        data-pages-grid=""
        data-columns={metrics.columns}
        onPointerDown={onPointerDown}
        onContextMenu={(event) => {
          // A held finger is a lift, not the browser's menu.
          if (press.current?.touch) event.preventDefault();
        }}
        {...fileDrag}
      >
        <div className={styles.sizer} style={{ height: grid.layout.totalHeight }}>
          <div ref={underRef} className={styles.settled} data-under="" aria-hidden="true" />
          {cells}
          {bar !== undefined && section !== undefined ? (
            <div
              className={styles.bar}
              data-insertion-bar=""
              data-index={gap?.index}
              style={{
                transform: `translate(${bar.x}px, ${section.gridTop + bar.y}px)`,
                height: bar.height,
              }}
            />
          ) : null}
          {marquee ? <div ref={marqueeRef} className={styles.marquee} data-marquee="" /> : null}
        </div>
      </div>
      <div ref={goneRef} className={styles.gone} data-gone="" aria-hidden="true" />
      {drag !== null ? (
        <div
          ref={previewRef}
          className={styles.preview}
          data-drag-preview=""
          style={{ width: drag.w, height: drag.h }}
        >
          <canvas className={styles.canvas} aria-hidden="true" />
          {drag.pages.length > 1 ? <span className={styles.count}>{drag.pages.length}</span> : null}
        </div>
      ) : null}
    </div>
  );
}
