/**
 * The grid's selection rules (ported from the old app's `state/selection-store.test.ts`: clicks,
 * ranges, Space, arrow focus, marquee, pruning, the selection mode), then the grid's click, menu
 * and arrow-key rules of `stage/ArrangeView.tsx`, the pages a command or a drag acts on, and the
 * store following the workspace.
 */
import { deletePages, type PageId, pageId, type Workspace } from '@pdf-editor/document-model';
import { afterEach, describe, expect, it } from 'vitest';

import { resetWorkspace, workspaceStore } from '../workspace';
import {
  clickSelection,
  contextMenuSelection,
  EMPTY_SELECTION,
  extendSelection,
  focusSelection,
  gridClick,
  gridNavigate,
  gridSelecting,
  marqueeSelection,
  moveFocusIndex,
  pageSelectionStore,
  pagesForDrag,
  pruneSelection,
  rangeBetween,
  resetPageSelection,
  sameSelection,
  selectAllOf,
  type SelectionSnapshot,
  targetPages,
  toggleSelection,
} from './selection';
import { open, pageIds } from './test-workspace';

const order: PageId[] = ['a', 'b', 'c', 'd', 'e'].map(pageId);
const [a, b, c, d, e] = order as [PageId, PageId, PageId, PageId, PageId];
const ids = (state: SelectionSnapshot) => [...state.selected].sort();
const plain = { shift: false, mod: false };

describe('selection helpers', () => {
  it('plain click selects one page and sets the anchor', () => {
    const next = clickSelection(selectAllOf(order, null), order, c, plain);
    expect(ids(next)).toEqual([c]);
    expect(next.anchor).toBe(c);
    expect(next.focused).toBe(c);
  });

  it('Mod+click toggles without touching the rest', () => {
    let state = clickSelection(EMPTY_SELECTION, order, b, plain);
    state = clickSelection(state, order, d, { shift: false, mod: true });
    expect(ids(state)).toEqual([b, d]);
    state = clickSelection(state, order, b, { shift: false, mod: true });
    expect(ids(state)).toEqual([d]);
  });

  it('Shift+click selects the range from the anchor in either direction', () => {
    let state = clickSelection(EMPTY_SELECTION, order, c, plain);
    state = clickSelection(state, order, e, { shift: true, mod: false });
    expect(ids(state)).toEqual([c, d, e]);
    // The anchor stays, so a second Shift+click pivots around it.
    state = clickSelection(state, order, a, { shift: true, mod: false });
    expect(ids(state)).toEqual([a, b, c]);
    expect(state.anchor).toBe(c);
  });

  it('Shift+Mod+click adds the range to the selection', () => {
    let state = clickSelection(EMPTY_SELECTION, order, a, plain);
    state = clickSelection(state, order, d, { shift: false, mod: true });
    state = clickSelection(state, order, e, { shift: true, mod: true });
    expect(ids(state)).toEqual([a, d, e]);
  });

  it('Shift without an anchor selects just the clicked page', () => {
    const state = clickSelection(EMPTY_SELECTION, order, b, { shift: true, mod: false });
    expect(ids(state)).toEqual([b]);
    expect(state.anchor).toBe(b);
  });

  it('extends from the anchor for Shift+Arrow and toggles for Space', () => {
    let state: SelectionSnapshot = { selected: new Set([b]), anchor: b, focused: b };
    state = extendSelection(state, order, d);
    expect(ids(state)).toEqual([b, c, d]);
    expect(state.focused).toBe(d);
    state = toggleSelection(state, c);
    expect(ids(state)).toEqual([b, d]);
  });

  it('rangeBetween ignores unknown ids', () => {
    expect(rangeBetween(order, pageId('zz'), c)).toEqual([c]);
    expect(rangeBetween(order, a, pageId('zz'))).toEqual([]);
  });

  it('moves grid focus with wrapping across rows and clamping at the edges', () => {
    // 5 pages in 2 columns: rows [0,1] [2,3] [4].
    expect(moveFocusIndex(1, 5, 'ArrowRight', 2)).toBe(2);
    expect(moveFocusIndex(2, 5, 'ArrowLeft', 2)).toBe(1);
    expect(moveFocusIndex(4, 5, 'ArrowRight', 2)).toBe(4);
    expect(moveFocusIndex(0, 5, 'ArrowLeft', 2)).toBe(0);
    expect(moveFocusIndex(1, 5, 'ArrowDown', 2)).toBe(3);
    expect(moveFocusIndex(3, 5, 'ArrowDown', 2)).toBe(3);
    expect(moveFocusIndex(3, 5, 'ArrowUp', 2)).toBe(1);
    expect(moveFocusIndex(3, 5, 'Home', 2)).toBe(0);
    expect(moveFocusIndex(0, 5, 'End', 2)).toBe(4);
    expect(moveFocusIndex(-1, 5, 'ArrowRight', 2)).toBe(1);
    expect(moveFocusIndex(0, 0, 'ArrowRight', 2)).toBe(-1);
  });

  it('prunes pages that left the workspace and keeps identity otherwise', () => {
    const state: SelectionSnapshot = { selected: new Set([a, b]), anchor: b, focused: b };
    expect(pruneSelection(state, () => true)).toBe(state);
    const pruned = pruneSelection(state, (id) => id !== b);
    expect(ids(pruned)).toEqual([a]);
    expect(pruned.anchor).toBeNull();
    expect(pruned.focused).toBeNull();
  });
});

describe('marqueeSelection', () => {
  const base = { selected: new Set([a]), anchor: a, focused: a };

  it('replaces the selection with the hits, focusing the first', () => {
    const next = marqueeSelection(base, [c, d], false);
    expect([...next.selected]).toEqual([c, d]);
    expect(next.focused).toBe(c);
    expect(next.anchor).toBe(c);
  });

  it('adds to the selection at press time when additive (Shift / Mod)', () => {
    expect([...marqueeSelection(base, [b], true).selected]).toEqual([a, b]);
  });

  it('keeps focus when the marquee touches nothing', () => {
    const next = marqueeSelection(base, [], false);
    expect(next.selected.size).toBe(0);
    expect(next.focused).toBe(a);
    expect(sameSelection(marqueeSelection(base, [], true).selected, base.selected)).toBe(true);
  });
});

describe('the grid selection mode (PG4 §6, the Photos model)', () => {
  const one = new Set([pageId('p1')]);

  afterEach(() => {
    resetPageSelection();
  });

  it('is on while anything is selected, or while Select holds it with nothing selected', () => {
    expect(gridSelecting({ selected: new Set(), selecting: false })).toBe(false);
    expect(gridSelecting({ selected: one, selecting: false })).toBe(true);
    expect(gridSelecting({ selected: new Set(), selecting: true })).toBe(true);
  });

  it('Done and Esc clear the selection and end Select', () => {
    const store = pageSelectionStore.getState();
    store.apply({ selected: one, anchor: pageId('p1'), focused: pageId('p1') });
    store.setSelecting(true);
    pageSelectionStore.getState().endSelecting();
    const after = pageSelectionStore.getState();
    expect(after.selected.size).toBe(0);
    expect(after.selecting).toBe(false);
    // The keyboard focus stays where it was.
    expect(after.focused).toBe(pageId('p1'));
  });

  it('forgets the selection, its focus and Select', () => {
    pageSelectionStore.getState().apply({ selected: one, anchor: pageId('p1'), focused: a });
    pageSelectionStore.getState().setSelecting(true);
    resetPageSelection();
    const after = pageSelectionStore.getState();
    expect([after.selected.size, after.anchor, after.focused, after.selecting]).toEqual([
      0,
      null,
      null,
      false,
    ]);
  });
});

describe('a click, a menu and the arrow keys in the grid', () => {
  it('opens the page outside selection mode, and selects with Shift, Mod or the circle', () => {
    const state = { selected: new Set([b]), anchor: b, focused: b };
    const outside = { ...plain, circle: false, selecting: false };
    expect(gridClick(EMPTY_SELECTION, order, c, outside)).toEqual({ kind: 'open', pageId: c });
    const circle = gridClick(EMPTY_SELECTION, order, c, { ...outside, circle: true });
    expect(circle.kind === 'select' && ids(circle.selection)).toEqual([c]);
    const mod = gridClick(state, order, d, { ...outside, mod: true });
    expect(mod.kind === 'select' && ids(mod.selection)).toEqual([b, d]);
    // In selection mode a plain click toggles; Shift ranges from the anchor.
    const inside = { ...outside, selecting: true };
    const tap = gridClick(state, order, b, inside);
    expect(tap.kind === 'select' && ids(tap.selection)).toEqual([]);
    const range = gridClick(state, order, d, { ...inside, shift: true });
    expect(range.kind === 'select' && ids(range.selection)).toEqual([b, c, d]);
  });

  it('a menu acts on the page under it outside the mode, on the selection holding it inside', () => {
    const state = { selected: new Set([b, c]), anchor: b, focused: b };
    expect(contextMenuSelection(EMPTY_SELECTION, d, false)).toEqual({
      selected: new Set(),
      anchor: d,
      focused: d,
    });
    expect(contextMenuSelection(state, c, true)).toEqual({ ...state, focused: c });
    expect(ids(contextMenuSelection(state, e, true))).toEqual([e]);
  });

  it('moves focus across sections, keeping the column, skipping collapsed ones', () => {
    // Sections of 6, 0 (collapsed or empty) and 5 pages, 4 columns.
    const counts = [6, 0, 5];
    expect(gridNavigate(counts, 4, 0, 5, 'ArrowRight')).toEqual({ section: 2, index: 0 });
    expect(gridNavigate(counts, 4, 2, 0, 'ArrowLeft')).toEqual({ section: 0, index: 5 });
    // Down from row 0, column 3 of a 6-page section: its short last row's last page first.
    expect(gridNavigate(counts, 4, 0, 3, 'ArrowDown')).toEqual({ section: 0, index: 5 });
    expect(gridNavigate(counts, 4, 0, 5, 'ArrowDown')).toEqual({ section: 2, index: 1 });
    expect(gridNavigate(counts, 4, 2, 2, 'ArrowUp')).toEqual({ section: 0, index: 5 });
    expect(gridNavigate(counts, 4, 2, 4, 'ArrowUp')).toEqual({ section: 2, index: 0 });
    expect(gridNavigate(counts, 4, 0, 1, 'ArrowUp')).toBeNull();
    expect(gridNavigate(counts, 4, 2, 4, 'ArrowRight')).toBeNull();
    expect(gridNavigate(counts, 4, 2, 3, 'Home')).toEqual({ section: 2, index: 0 });
    expect(gridNavigate(counts, 4, 0, 0, 'End')).toEqual({ section: 0, index: 5 });
  });

  it('an arrow takes the selection along, Shift extends it, Ctrl leaves it', () => {
    // With nothing selected only the focus and the anchor move.
    for (const how of ['move', 'keep'] as const) {
      expect(focusSelection(EMPTY_SELECTION, order, c, how)).toEqual({
        selected: new Set(),
        anchor: c,
        focused: c,
      });
    }
    const state = { selected: new Set([a, b]), anchor: b, focused: b };
    expect(focusSelection(state, order, d, 'move')).toEqual({
      selected: new Set([d]),
      anchor: d,
      focused: d,
    });
    expect(ids(focusSelection(state, order, d, 'extend'))).toEqual([b, c, d]);
    expect(focusSelection(state, order, d, 'keep')).toEqual({ ...state, focused: d });
  });
});

describe('the pages a command or a drag acts on', () => {
  const { ws, docs } = open(['a', 3], ['b', 2]);
  const [p0, p1, p2] = pageIds(ws, docs[0]);
  const [q0] = pageIds(ws, docs[1]);

  it('takes the selection in document order, else the focused page', () => {
    const picked = { selected: new Set([q0!, p2!, p0!]), anchor: q0!, focused: q0! };
    expect(targetPages(ws, picked)).toEqual([p0, p2, q0]);
    expect(targetPages(ws, { ...EMPTY_SELECTION, focused: p1! })).toEqual([p1]);
    expect(targetPages(ws, EMPTY_SELECTION)).toEqual([]);
  });

  it('drags the selection when it holds the page, else the page alone, selecting nothing', () => {
    const picked = { selected: new Set([p2!, p0!]), anchor: p0!, focused: p0! };
    expect(pagesForDrag(ws, picked, p2!)).toEqual([p0, p2]);
    expect(pagesForDrag(ws, picked, p1!)).toEqual([p1]);
  });
});

describe('the store follows the workspace', () => {
  afterEach(() => {
    resetPageSelection();
    resetWorkspace();
  });

  function show(ws: Workspace): void {
    workspaceStore.setState({
      workspace: ws,
      history: { past: [], present: { label: 'start', at: 0, workspace: ws }, future: [] },
    });
  }

  it('drops pages that left, and ends Select when every selected page went', () => {
    const { ws, docs } = open(['a', 4]);
    const [p0, p1, p2] = pageIds(ws, docs[0]);
    show(ws);
    pageSelectionStore
      .getState()
      .apply({ selected: new Set([p1!, p2!]), anchor: p1!, focused: p0! });
    pageSelectionStore.getState().setSelecting(true);
    show(deletePages(ws, [p1!]));
    expect([...pageSelectionStore.getState().selected]).toEqual([p2]);
    expect(pageSelectionStore.getState().anchor).toBeNull();
    expect(pageSelectionStore.getState().focused).toBe(p0);
    expect(pageSelectionStore.getState().selecting).toBe(true);
    show(deletePages(ws, [p1!, p2!]));
    expect(pageSelectionStore.getState().selected.size).toBe(0);
    expect(pageSelectionStore.getState().selecting).toBe(false);
  });

  it('puts the focus on the page before one that left, on none where there is none', () => {
    const { ws, docs } = open(['a', 4]);
    const [p0, p1, p2] = pageIds(ws, docs[0]);
    show(ws);
    pageSelectionStore
      .getState()
      .apply({ selected: new Set([p1!, p2!]), anchor: p1!, focused: p2! });
    show(deletePages(ws, [p1!, p2!]));
    expect(pageSelectionStore.getState().focused).toBe(p0);
    show(deletePages(ws, [p0!]));
    expect(pageSelectionStore.getState().focused).toBeNull();
  });
});
