/**
 * The pages mode's grid (DSN-108): the active document's pages as thumbnails on the stage's
 * ground, under the frame's glass, the way the approved frame's pages screen lays them (a page
 * the size `cellWidth` gives, its number under it, 16 between the 8-padded cells, the first row
 * and the last clear of the pieces). Geometry, selection, drop targets and the operations are
 * app-core's (`@pdf-editor/app-core/pages`); this file owns the pointer, the keys and the motion.
 *
 * - **Windowed.** Only the rows within a screen of the view are mounted (with the focused page,
 *   which holds the keyboard), so a 500-page file keeps a few dozen cells; the engine renders the
 *   rows in view first (`RENDER_PRIORITY.visible`), their neighbours after (`offscreen`).
 * - **Selecting.** A click selects a page, Shift a range, Ctrl or Cmd one more; a press on the
 *   ground and a sweep draws a marquee; a click on the ground clears. A finger held on a page
 *   lifts it into the selection, then taps add or remove pages (app-core `gridClick`); a tap
 *   with nothing selected opens the page. Keys: arrows (Shift grows the selection), Space,
 *   Ctrl+A, Enter opens, Delete, R turns, Ctrl+D duplicates, Alt+arrows move the pages, Ctrl+Z
 *   and Ctrl+Shift+Z or Ctrl+Y undo and redo, Escape lets go of a drag, then of the selection,
 *   then goes back to reading.
 * - **Dragging.** A press that travels (a held finger that moves) picks up the page, or the
 *   selection that holds it; the 2 px bar shows where it will land, the pages beside the bar
 *   step aside, the grid scrolls under a pointer held near the pieces, and the drop is one move
 *   (`movePagesTo`). Lifting selects nothing.
 * - **Inserting.** PDF files dropped on the grid land at the gap under the pointer; the insert
 *   control shows its place with the same bar (`pagesUi.insertAt`).
 * - **Motion.** Cells sit at a `transform` that eases over `--dur` when they move (a move, a
 *   delete, an undo, making way), so a change is seen, not jumped; reduced motion makes it zero.
 *   Opened from reading, the pages that were on screen land in their cells and the others in
 *   view appear round them (`flight.ts`, DSN-119).
 */
import { RENDER_PRIORITY } from '@pdf-editor/app-core/engine';
import { dragHasFiles, filesFromDataTransfer } from '@pdf-editor/app-core/files';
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
  gridSections,
  gridSelecting,
  layoutPagesGrid,
  makeWayNeighbours,
  marqueeSelection,
  movePagesBy,
  movePagesTo,
  normalizeRect,
  PAD_TOP_PLAIN,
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
  scrollToShow,
  TOUCH_SLOP,
} from './input';
import styles from './pages.module.css';
import { Thumb } from './Thumb';
import { type Place, pagesUi, usePagesUi } from './ui';

/**
 * The thumbnail's width: the approved frame's pages screen, 164 for a fine pointer and 148 for
 * a finger (DSN-108). One size, no slider (DSN-100).
 */
export const THUMB = { pointer: 164, touch: 148 } as const;
/** A cell's padding round its page and number: its focus ring and press area (the prototype's). */
const CELL_PAD = 8;
/** Between the pages: 16 between the padded cells, 32 between the pages themselves. */
const CELL_GAP = 16 + 2 * CELL_PAD;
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

/** Pages being dragged, and the preview's size. */
interface Drag {
  readonly pages: readonly PageId[];
  readonly grabbed: PageId;
  readonly w: number;
  readonly h: number;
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

  const cellWidth = s.C === 44 ? THUMB.touch : THUMB.pointer;
  const grid = useMemo<Grid | null>(
    () =>
      size.width === 0
        ? null
        : layoutPagesGrid(ws, gridSections(ws, 'document'), {
            width: size.width,
            cellWidth,
            gap: CELL_GAP,
            overTop: insetY - PAD_TOP_PLAIN,
            padBottom: insetY,
          }),
    [ws, size.width, cellWidth, insetY],
  );
  const order = useMemo(() => doc.pages.map((p) => p.id), [doc]);

  // What the handlers read: this render's values.
  const live = useRef({ ws, doc, grid, order, size, insetY, onRead, drag, target });
  useLayoutEffect(() => {
    live.current = { ws, doc, grid, order, size, insetY, onRead, drag, target };
  });
  const press = useRef<Press | null>(null);
  /** The page whose cell takes the keyboard's focus once it is rendered. */
  const pendingFocus = useRef<PageId | null>(null);
  const loop = useRef(0);

  /** Table px (x from the grid's left, y from its top, scroll included) of a client point. */
  const tableAt = (clientX: number, clientY: number) => {
    const el = scrollerRef.current;
    if (!el) return { x: 0, y: 0 };
    const r = el.getBoundingClientRect();
    const k = el.offsetWidth > 0 ? r.width / el.offsetWidth : 1;
    return { x: (clientX - r.left) / k, y: (clientY - r.top) / k + el.scrollTop };
  };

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
    const inTo = clamp(Math.floor((top + height - section.gridTop) / pitch));
    const overscan = Math.max(1, Math.ceil(height / pitch)) + 1;
    const next = {
      from: clamp(inFrom - overscan),
      to: clamp(inTo + overscan),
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
    }
    sync();
  });

  // The first window of cells: the pages flying in from reading land in it, before it is painted.
  const landed = useRef(false);
  useLayoutEffect(() => {
    const el = scrollerRef.current;
    if (landed.current || !el || rows.to < rows.from) return;
    landed.current = true;
    const view = el.getBoundingClientRect();
    const pages = new Map<number, Arrival>();
    for (const cell of el.querySelectorAll<HTMLElement>('[data-page-id]')) {
      const r = cell.getBoundingClientRect();
      const sheet = cell.querySelector<HTMLElement>('[data-sheet]');
      if (!sheet || r.bottom <= view.top || r.top >= view.bottom) continue;
      const number = cell.querySelector<HTMLElement>(`.${styles.number}`) ?? undefined;
      pages.set(Number(sheet.dataset.pageIndex), { sheet, cell, number });
    }
    land('pages', stage.current?.querySelector('[data-flight]') ?? null, pages, wake);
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

  /** Lets go of a press, a drag or a marquee: nothing moves. */
  const cancelGesture = () => {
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
        act.undo();
        return true;
      case 'redo':
        act.redo();
        return true;
      case 'escape':
        if (press.current !== null || live.current.drag !== null) {
          cancelGesture();
        } else if (pagesUi.get().notice !== undefined) {
          pagesUi.set({ notice: undefined });
        } else if (gridSelecting(pageSelectionStore.getState())) {
          store.endSelecting();
        } else {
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
        store.apply(focusSelection(state, pages, id, action.extend));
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
        act.duplicate();
        return true;
    }
  };

  /** After a delete, the focus lands where app-core put it. */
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
      const top = (above < inset ? at + PREVIEW_OFF : above).toFixed(1);
      const left = (x + PREVIEW_OFF).toFixed(1);
      preview.style.transform = `translate(${left}px, ${top}px)`;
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
    const r = sheet?.getBoundingClientRect();
    const el = scrollerRef.current;
    const k = el && el.offsetWidth > 0 ? el.getBoundingClientRect().width / el.offsetWidth : 1;
    p.phase = 'drag';
    const d: Drag = {
      pages: pagesForDrag(now, selectionSnapshot(), p.page),
      grabbed: p.page,
      w: r ? (r.width / k) * PREVIEW_SCALE : 0,
      h: r ? (r.height / k) * PREVIEW_SCALE : 0,
    };
    live.current.drag = d;
    setDrag(d);
    setLifted(null);
    followDrag(p);
    if (loop.current === 0) loop.current = requestAnimationFrame(scrollLoop);
  };

  const startMarquee = (p: Press) => {
    p.phase = 'marquee';
    setMarquee(true);
    if (loop.current === 0) loop.current = requestAnimationFrame(scrollLoop);
  };

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (press.current !== null) return;
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    const cell = (event.target as HTMLElement).closest<HTMLElement>('[data-page-id]');
    const page = (cell?.dataset.pageId as PageId | undefined) ?? null;
    const touch = event.pointerType !== 'mouse';
    const p: Press = {
      pointerId: event.pointerId,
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
      if (e.pointerId !== p.pointerId || press.current !== p) return;
      if (p.phase === 'drag') drop();
      else if (p.phase === 'press') click(p);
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

  // The preview shows the grabbed page's pixels, for the glass too.
  useLayoutEffect(() => {
    const preview = previewRef.current;
    if (!drag || !preview) return;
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
  }, [drag]);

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
    const style: CSSProperties = {
      width: metrics.cellWidth + 2 * CELL_PAD,
      height: metrics.rowHeight - metrics.gapY + 2 * CELL_PAD,
      transform: `translate(${box.cell.left - CELL_PAD + shift}px, ${box.cell.top - CELL_PAD}px)`,
    };
    return (
      <div
        key={page.id}
        role="option"
        className={styles.cell}
        aria-selected={isSelected}
        aria-label={m.reader_page({ number: box.index + 1, count })}
        aria-posinset={box.index + 1}
        aria-setsize={count}
        tabIndex={page.id === tabStop ? 0 : -1}
        data-page-id={page.id}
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
        <div
          className={styles.sheet}
          data-sheet=""
          data-page-index={box.index}
          style={{
            left: box.sheet.left - box.cell.left + CELL_PAD,
            top: box.sheet.top - box.cell.top + CELL_PAD,
            width,
            height,
          }}
        >
          {page.ref.kind === 'source' && request !== undefined ? (
            <Thumb
              sourceId={page.ref.source}
              index={page.ref.index}
              rotation={page.rotation}
              bucket={request.bucket}
              priority={request.priority}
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
