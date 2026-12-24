/**
 * The Pages grid's selection (light-table spec §2; `components/06-navigation.md` PG4 §6): a set
 * of page ids, the range anchor for Shift, and the keyboard-focused page (the grid's roving
 * tabindex). Pure helpers compute the next selection from an ordered page list; one vanilla
 * store (`zustand/vanilla`) holds it.
 *
 * Selection may span documents. Pages that leave the workspace (a delete, the undo of an
 * insert, a closed tab) are pruned from it automatically; the focus goes to the page before.
 *
 * The grid has a selection mode (PG4 §6, owner feedback F4, the Photos model): outside it a
 * click or a tap opens the page, inside it a click or a tap toggles. `gridSelecting` says
 * whether it is on: while anything is selected, or after the grid's Select (`selecting`), which
 * holds with nothing selected until Done or Esc, as Photos' Select does.
 *
 * Nothing here is persisted: a selection lives for the session.
 *
 * Ported from the old app's `state/selection-store.ts` without the page clipboard (cut, copy and
 * paste of pages are not in the new app's page operations) and without the reading view's
 * navigator rules (`navigatorClick`, `visibleSelection`: they belong to the thumbnail list of
 * the page view), and with the grid's click, menu and arrow-key rules from
 * `stage/ArrangeView.tsx`.
 */
import type { PageId, Workspace } from '@pdf-editor/document-model';
import { createStore } from 'zustand/vanilla';

import { workspaceStore } from '../workspace';

export interface SelectionSnapshot {
  readonly selected: ReadonlySet<PageId>;
  readonly anchor: PageId | null;
  readonly focused: PageId | null;
}

export interface ClickModifiers {
  readonly shift: boolean;
  /** Cmd on macOS, Ctrl elsewhere. */
  readonly mod: boolean;
}

export const EMPTY_SELECTION: SelectionSnapshot = {
  selected: new Set(),
  anchor: null,
  focused: null,
};

/** Pages between `from` and `to` (inclusive) in `order`; just `to` if `from` is absent. */
export function rangeBetween(order: readonly PageId[], from: PageId | null, to: PageId): PageId[] {
  const end = order.indexOf(to);
  if (end < 0) return [];
  const start = from === null ? -1 : order.indexOf(from);
  if (start < 0) return [to];
  const [lo, hi] = start <= end ? [start, end] : [end, start];
  return order.slice(lo, hi + 1);
}

/**
 * Click semantics: plain click selects one page; Mod toggles; Shift selects the range from the
 * anchor (Shift+Mod adds that range to the selection). The anchor moves on plain and Mod clicks
 * only, so repeated Shift clicks pivot around it.
 */
export function clickSelection(
  state: SelectionSnapshot,
  order: readonly PageId[],
  id: PageId,
  modifiers: ClickModifiers,
): SelectionSnapshot {
  if (modifiers.shift) {
    const anchor = state.anchor !== null && order.includes(state.anchor) ? state.anchor : null;
    const range = rangeBetween(order, anchor, id);
    const selected = modifiers.mod ? new Set([...state.selected, ...range]) : new Set(range);
    return { selected, anchor: anchor ?? id, focused: id };
  }
  if (modifiers.mod) {
    const selected = new Set(state.selected);
    if (selected.has(id)) selected.delete(id);
    else selected.add(id);
    return { selected, anchor: id, focused: id };
  }
  return { selected: new Set([id]), anchor: id, focused: id };
}

/** Shift+Arrow: select the range from the anchor to `id` and focus it. */
export function extendSelection(
  state: SelectionSnapshot,
  order: readonly PageId[],
  id: PageId,
): SelectionSnapshot {
  const anchor =
    state.anchor !== null && order.includes(state.anchor) ? state.anchor : (state.focused ?? id);
  return { selected: new Set(rangeBetween(order, anchor, id)), anchor, focused: id };
}

/** Space, a tap in selection mode, a touch hold released in place: toggle one page. */
export function toggleSelection(state: SelectionSnapshot, id: PageId): SelectionSnapshot {
  return clickSelection(state, [id], id, { shift: false, mod: true });
}

export function selectAllOf(order: readonly PageId[], focused: PageId | null): SelectionSnapshot {
  return {
    selected: new Set(order),
    anchor: order[0] ?? null,
    focused: focused ?? order[0] ?? null,
  };
}

/**
 * Focus movement in one run of pages. Left/Right step through pages and wrap across row ends;
 * Up/Down move by a row (clamped); Home/End go to the first/last page. Returns the new index.
 */
export function moveFocusIndex(
  index: number,
  count: number,
  key: 'ArrowLeft' | 'ArrowRight' | 'ArrowUp' | 'ArrowDown' | 'Home' | 'End',
  columns: number,
): number {
  if (count <= 0) return -1;
  const cols = Math.max(1, columns);
  const current = index < 0 ? 0 : Math.min(index, count - 1);
  switch (key) {
    case 'ArrowLeft':
      return Math.max(0, current - 1);
    case 'ArrowRight':
      return Math.min(count - 1, current + 1);
    case 'ArrowUp':
      return current - cols >= 0 ? current - cols : current;
    case 'ArrowDown':
      return current + cols < count ? current + cols : current;
    case 'Home':
      return 0;
    case 'End':
      return count - 1;
  }
}

export type GridKey = 'ArrowLeft' | 'ArrowRight' | 'ArrowUp' | 'ArrowDown' | 'Home' | 'End';

/**
 * Focus movement across the grid's sections (All open): Left/Right wrap into the previous or
 * next open section, Up/Down keep the column into the neighbour section's nearest row, and a
 * Down from a short last row's column lands on the section's last page first. Home/End stay in
 * the section. `counts` holds each section's page count, 0 for a collapsed one (skipped).
 * Null when there is nowhere to go.
 */
export function gridNavigate(
  counts: readonly number[],
  columns: number,
  section: number,
  index: number,
  key: GridKey,
): { readonly section: number; readonly index: number } | null {
  const cols = Math.max(1, columns);
  const count = counts[section] ?? 0;
  const open = (i: number) => (counts[i] ?? 0) > 0;
  const previous = () => {
    for (let i = section - 1; i >= 0; i--) if (open(i)) return i;
    return -1;
  };
  const next = () => {
    for (let i = section + 1; i < counts.length; i++) if (open(i)) return i;
    return -1;
  };
  const countOf = (i: number) => counts[i] ?? 0;
  const column = index % cols;
  switch (key) {
    case 'ArrowLeft': {
      if (index > 0) return { section, index: index - 1 };
      const p = previous();
      return p < 0 ? null : { section: p, index: countOf(p) - 1 };
    }
    case 'ArrowRight': {
      if (index < count - 1) return { section, index: index + 1 };
      const n = next();
      return n < 0 ? null : { section: n, index: 0 };
    }
    case 'ArrowUp': {
      if (index - cols >= 0) return { section, index: index - cols };
      const p = previous();
      if (p < 0) return null;
      const c = countOf(p);
      const lastRowStart = Math.floor((c - 1) / cols) * cols;
      return { section: p, index: Math.min(lastRowStart + column, c - 1) };
    }
    case 'ArrowDown': {
      if (index + cols < count) return { section, index: index + cols };
      if (Math.floor(index / cols) < Math.floor((count - 1) / cols)) {
        return { section, index: count - 1 };
      }
      const n = next();
      return n < 0 ? null : { section: n, index: Math.min(column, countOf(n) - 1) };
    }
    case 'Home':
      return { section, index: 0 };
    case 'End':
      return { section, index: count - 1 };
  }
}

/** What a key that moves the focus does with the selection (`focusSelection`). */
export type FocusMove = 'move' | 'extend' | 'keep';

/**
 * A key in the grid moved focus to `id` of `order` (its section's pages). Plain (`move`), a
 * selection goes with it, as a click on `id` would leave it: what the keys act on is the page
 * just reached, never pages left behind out of sight. Shift (`extend`) selects the range within
 * the section. Ctrl or Cmd (`keep`) moves the focus alone, so that Space can add pages that do
 * not follow each other. With nothing selected only the focus and the anchor move.
 */
export function focusSelection(
  state: SelectionSnapshot,
  order: readonly PageId[],
  id: PageId,
  how: FocusMove,
): SelectionSnapshot {
  if (how === 'extend' && order.includes(id)) return extendSelection(state, order, id);
  if (state.selected.size === 0) return { ...state, focused: id, anchor: id };
  if (how === 'keep') return { ...state, focused: id };
  return { selected: new Set([id]), anchor: id, focused: id };
}

/**
 * Marquee selection (spec §2): the pages under the rectangle, added to `base` when the marquee
 * is additive (Shift or Mod held at press). Focus and anchor move to the first hit so a
 * following Shift+Click extends from where the marquee started.
 */
export function marqueeSelection(
  base: SelectionSnapshot,
  hits: readonly PageId[],
  additive: boolean,
): SelectionSnapshot {
  const selected = new Set(additive ? [...base.selected, ...hits] : hits);
  const first = hits[0];
  if (first === undefined) return { ...base, selected };
  return { selected, anchor: first, focused: first };
}

/** What a click or a tap on a cell does: open the page, or a new selection. */
export type GridClick =
  | { readonly kind: 'open'; readonly pageId: PageId }
  | { readonly kind: 'select'; readonly selection: SelectionSnapshot };

/**
 * A click or a tap on a cell (PG4 §6, the Photos model). Outside selection mode a plain one
 * opens the page, so someone who came to look and jump never selects by accident. Shift, Mod
 * or the cell's check circle (`circle`) select; in selection mode a plain click or tap toggles,
 * so a finger selects many without modifiers (INV-R8), and Shift ranges from the anchor within
 * the section (`order`).
 */
export function gridClick(
  state: SelectionSnapshot,
  order: readonly PageId[],
  id: PageId,
  input: ClickModifiers & { readonly circle: boolean; readonly selecting: boolean },
): GridClick {
  const { shift, mod, circle, selecting } = input;
  if (!selecting && !shift && !mod && !circle) return { kind: 'open', pageId: id };
  const selection = shift
    ? clickSelection(state, order, id, { shift, mod })
    : toggleSelection(state, id);
  return { kind: 'select', selection };
}

/**
 * A context menu on a cell: outside selection mode it acts on the page under it (the focused
 * cell, `targetPages`) and selects nothing; in it, on the selection that holds the page, or on
 * that page alone, selected.
 */
export function contextMenuSelection(
  state: SelectionSnapshot,
  id: PageId,
  selecting: boolean,
): SelectionSnapshot {
  if (!selecting) return { ...state, focused: id, anchor: id };
  if (!state.selected.has(id)) return { selected: new Set([id]), anchor: id, focused: id };
  return { ...state, focused: id };
}

/** Same members, regardless of order. */
export function sameSelection(a: ReadonlySet<PageId>, b: ReadonlySet<PageId>): boolean {
  if (a.size !== b.size) return false;
  for (const id of a) if (!b.has(id)) return false;
  return true;
}

/** Drops ids for which `exists` is false; returns `state` itself when nothing changed. */
export function pruneSelection(
  state: SelectionSnapshot,
  exists: (id: PageId) => boolean,
): SelectionSnapshot {
  const selected = [...state.selected].filter(exists);
  const anchor = state.anchor !== null && exists(state.anchor) ? state.anchor : null;
  const focused = state.focused !== null && exists(state.focused) ? state.focused : null;
  if (
    selected.length === state.selected.size &&
    anchor === state.anchor &&
    focused === state.focused
  ) {
    return state;
  }
  return { selected: new Set(selected), anchor, focused };
}

/** Page ids in tab order, then page order: the order moves keep and announcements read. */
export function inDocumentOrder(ws: Workspace, ids: Iterable<PageId>): PageId[] {
  const wanted = new Set(ids);
  const ordered: PageId[] = [];
  for (const docId of ws.documentOrder) {
    for (const page of ws.documents[docId]?.pages ?? []) {
      if (wanted.has(page.id)) ordered.push(page.id);
    }
  }
  return ordered;
}

/**
 * The pages the grid's commands act on: the selection, in document order; the keyboard-focused
 * page when nothing is selected.
 */
export function targetPages(ws: Workspace, state: SelectionSnapshot): PageId[] {
  if (state.selected.size > 0) return inDocumentOrder(ws, state.selected);
  return state.focused === null ? [] : [state.focused];
}

/**
 * The pages a drag starting on `pageId` carries: the selection when it holds that page (in
 * document order), else that page alone. The selection is left as it is (§2.4: lifting never
 * selects).
 */
export function pagesForDrag(ws: Workspace, state: SelectionSnapshot, pageId: PageId): PageId[] {
  return state.selected.has(pageId) ? inDocumentOrder(ws, state.selected) : [pageId];
}

export interface PageSelectionState extends SelectionSnapshot {
  /**
   * The grid's Select (PG4 §6): selection mode held on with nothing selected, until Done, Esc,
   * leaving the grid, or a removal that takes every selected page.
   */
  readonly selecting: boolean;
  apply: (next: SelectionSnapshot) => void;
  /** Deselects everything; focus stays where it was. */
  clear: () => void;
  setFocused: (id: PageId | null) => void;
  setSelecting: (on: boolean) => void;
  /** Done and Esc in selection mode: the selection cleared and the mode off. */
  endSelecting: () => void;
}

export const pageSelectionStore = createStore<PageSelectionState>()((set) => ({
  ...EMPTY_SELECTION,
  selecting: false,
  apply: (next) => set({ selected: next.selected, anchor: next.anchor, focused: next.focused }),
  clear: () => set((s) => (s.selected.size === 0 ? s : { selected: new Set(), anchor: null })),
  setFocused: (focused) => set({ focused }),
  setSelecting: (selecting) => set((s) => (s.selecting === selecting ? s : { selecting })),
  endSelecting: () =>
    set((s) =>
      s.selected.size === 0 && !s.selecting
        ? s
        : { selected: new Set(), anchor: null, selecting: false },
    ),
}));

/**
 * Whether the grid is in selection mode (PG4 §6): a tap toggles instead of opening, every cell
 * shows its check circle, and the grid's bar shows the selection's actions. On while anything
 * is selected, so a Mod-click, a long press, Space or a marquee start it and deselecting the
 * last page ends it; held on with nothing selected after Select.
 */
export function gridSelecting(state: {
  readonly selected: ReadonlySet<PageId>;
  readonly selecting: boolean;
}): boolean {
  return state.selecting || state.selected.size > 0;
}

/** The selection as it is now, without the store's actions. */
export function selectionSnapshot(): SelectionSnapshot {
  const { selected, anchor, focused } = pageSelectionStore.getState();
  return { selected, anchor, focused };
}

/** Forgets the selection, its focus and Select (leaving a session, tests). */
export function resetPageSelection(): void {
  pageSelectionStore.setState({ ...EMPTY_SELECTION, selecting: false });
}

/**
 * The page the focus goes to when `id` left the workspace: the nearest one before it in its
 * document that is still here, so that after an insert is undone the next one lands where the
 * undone one did. None where nothing stood before it.
 */
function pageBefore(
  previous: Workspace,
  id: PageId,
  exists: (id: PageId) => boolean,
): PageId | null {
  const order = Object.values(previous.documents)
    .map((doc) => doc.pages.map((page) => page.id))
    .find((pages) => pages.includes(id));
  return order?.slice(0, order.indexOf(id)).findLast(exists) ?? null;
}

function pageExistsIn(ws: Workspace): (id: PageId) => boolean {
  const live = new Set<PageId>();
  for (const doc of Object.values(ws.documents)) for (const page of doc.pages) live.add(page.id);
  return (id) => live.has(id);
}

// Keep the selection consistent with the model (deletes, undo, closed tabs).
workspaceStore.subscribe((state, previous) => {
  if (state.workspace === previous.workspace) return;
  const current = selectionSnapshot();
  if (current.selected.size === 0 && current.anchor === null && current.focused === null) return;
  const exists = pageExistsIn(state.workspace);
  const next = pruneSelection(current, exists);
  if (next === current) return;
  const focused =
    current.focused === null || next.focused !== null
      ? next.focused
      : pageBefore(previous.workspace, current.focused, exists);
  pageSelectionStore.getState().apply({ ...next, focused });
  // A removal that took every selected page ends Select too (Photos after a delete).
  if (current.selected.size > 0 && next.selected.size === 0) {
    pageSelectionStore.getState().setSelecting(false);
  }
});
