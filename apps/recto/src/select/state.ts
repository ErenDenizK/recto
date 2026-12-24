/**
 * What the select, text box and shapes tools have selected (DSN-116): one mark, or several of a
 * page the lasso took together (`group`, DSN-131), never both; apart from how it is drawn. And
 * every change made to it, each through the annotations core, so it is one history entry the edit
 * runner replays, kept by the session and written by save. Changes asked for quickly (arrow
 * presses) wait in line, each made on the mark as the one before left it.
 *
 * The selection follows its page's listing (`noteListed`): a new listing gives the mark as it is
 * now; one that no longer holds it (an undo of its making, a delete) deselects it, once the
 * engine confirms it is gone, so a listing begun before the change that made it does not.
 */
import {
  annotationStore,
  deleteAnnotations,
  pageKey,
  type PageTarget,
  transformMark,
  updateAnnotations,
  visibleAnnotations,
} from '@pdf-editor/app-core/annotations';
import type { PageId, SourceId } from '@pdf-editor/app-core/workspace';
import type { Annotation } from '@pdf-editor/engine';

/** A rect in the page's unrotated user space, points. */
export interface Rect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** A page of the open document, and its source page. */
export interface MarkPlace {
  readonly source: SourceId;
  readonly index: number;
  readonly pageIndex: number;
  readonly pageId: PageId;
}

export interface MarkSelected {
  readonly place: MarkPlace;
  readonly mark: Annotation;
  /** Just drawn (the shapes tool): its pill waits until it is tapped or taken. */
  readonly fresh?: boolean;
}

/** Several marks of one page, in its order. */
export interface GroupSelected {
  readonly place: MarkPlace;
  readonly marks: readonly Annotation[];
}

export interface MarkState {
  readonly selected: MarkSelected | null;
  readonly group: GroupSelected | null;
}

const START: MarkState = { selected: null, group: null };
let state: MarkState = START;
const listeners = new Set<() => void>();

function set(next: Partial<MarkState>): void {
  state = { ...state, ...next };
  for (const listener of listeners) listener();
}

export const markStore = {
  getState: (): MarkState => state,
  subscribe: (listener: () => void): (() => void) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
};

export const targetOf = (place: MarkPlace): PageTarget => ({
  source: place.source,
  pageIndex: place.index,
  pageId: place.pageId,
  position: place.pageIndex + 1,
});

export function selectMark(place: MarkPlace, mark: Annotation, fresh = false): void {
  const was = state.selected;
  if (was?.place.pageId === place.pageId && was.mark === mark && !was.fresh) return;
  set({ selected: { place, mark, ...(fresh ? { fresh } : {}) }, group: null });
}

/** Selects what a lasso took: nothing, one mark as a tap does, or several together. */
export function selectMarks(place: MarkPlace, marks: readonly Annotation[]): void {
  const [only] = marks;
  if (only === undefined) deselectMark();
  else if (marks.length === 1) selectMark(place, only);
  else set({ selected: null, group: { place, marks } });
}

export function deselectMark(): void {
  if (state.selected !== null || state.group !== null) set({ selected: null, group: null });
}

/**
 * The page at `place` listed `marks`: the selected mark there is taken from the list; when the
 * list has it no more, the engine is asked, and it is deselected if it is gone.
 */
export function noteListed(place: MarkPlace, marks: readonly Annotation[]): void {
  noteGroupListed(place, marks);
  const selected = state.selected;
  if (selected?.place.pageId !== place.pageId) return;
  const found = marks.find((m) => m.id === selected.mark.id);
  if (found) {
    if (found !== selected.mark) set({ selected: { ...selected, place, mark: found } });
    return;
  }
  const store = annotationStore.getState();
  void store.reloadPage(place.source, place.index).then(() => {
    const current = state.selected;
    if (current?.place.pageId !== place.pageId || current.mark.id !== selected.mark.id) return;
    const entry = annotationStore.getState().pages[pageKey(place.source, place.index)];
    const still = visibleAnnotations(entry).find((m) => m.id === selected.mark.id);
    set({ selected: still ? { place, mark: still } : null });
  });
}

/** The group's marks as `marks` lists them now; one no longer there leaves the group. */
function noteGroupListed(place: MarkPlace, marks: readonly Annotation[]): void {
  const group = state.group;
  if (group?.place.pageId !== place.pageId) return;
  const now = group.marks.flatMap((was) => marks.filter((mark) => mark.id === was.id));
  if (now.length === group.marks.length && now.every((mark, i) => mark === group.marks[i])) return;
  selectMarks(place, now);
}

/** The changes asked for: each waits for the one before. */
let queue: Promise<unknown> = Promise.resolve();

/** Runs `change` after those asked for before it. */
export function serial<T>(change: () => Promise<T>): Promise<T> {
  const made = queue.then(change);
  queue = made.catch(() => undefined);
  return made;
}

/** The mark an action gave back, selected. */
export function keepMark(place: MarkPlace, marks: readonly Annotation[] | undefined): boolean {
  const mark = marks?.[0];
  if (!mark) return false;
  set({ selected: { place, mark }, group: null });
  return true;
}

const same = (a: number, b: number) => Math.abs(a - b) < 0.01;

/**
 * Moves or sizes the selected mark so that its /Rect is `to` (user space); one history step.
 * `change` makes the new mark from the current one instead (a text box's lines flow again).
 */
export function transformSelected(
  to: Rect,
  change?: (current: Annotation) => Annotation | undefined,
): Promise<boolean> {
  return serial(async () => {
    const selected = state.selected;
    if (selected === null) return false;
    const { place, mark } = selected;
    const moved = same(to.width, mark.rect.width) && same(to.height, mark.rect.height);
    const updated = await updateAnnotations(
      targetOf(place),
      [mark.id],
      (current) => (change ? change(current) : transformMark(current, to)),
      { action: moved ? 'move' : 'resize' },
    );
    return keepMark(place, updated);
  });
}

/**
 * Moves the selected mark by `by` (user space) from where the change before it left it: a nudge,
 * written once those asked for before it are (`useMove`); one history step.
 */
export function nudgeSelected(by: { readonly x: number; readonly y: number }): Promise<boolean> {
  return serial(async () => {
    const selected = state.selected;
    if (selected === null) return false;
    const { place, mark } = selected;
    const updated = await updateAnnotations(
      targetOf(place),
      [mark.id],
      (current) =>
        transformMark(current, {
          ...current.rect,
          x: current.rect.x + by.x,
          y: current.rect.y + by.y,
        }),
      { action: 'move' },
    );
    return keepMark(place, updated);
  });
}

/** Moves the group by `by` (user space) together; one history step. */
export function moveGroup(by: { readonly x: number; readonly y: number }): Promise<boolean> {
  return serial(async () => {
    const group = state.group;
    if (group === null) return false;
    const updated = await updateAnnotations(
      targetOf(group.place),
      group.marks.map((mark) => mark.id),
      (current) =>
        transformMark(current, {
          ...current.rect,
          x: current.rect.x + by.x,
          y: current.rect.y + by.y,
        }),
      { action: 'move' },
    );
    if (updated === undefined) return false;
    const made = new Map(updated.map((mark) => [mark.id, mark]));
    if (state.group?.place.pageId === group.place.pageId) {
      set({
        group: {
          place: group.place,
          marks: state.group.marks.map((mark) => made.get(mark.id) ?? mark),
        },
      });
    }
    return true;
  });
}

/** Gives the selected mark another ink or width (`change`); one history step. */
export function restyleSelected(
  action: 'color' | 'stroke',
  change: (current: Annotation) => Annotation,
): Promise<boolean> {
  return serial(async () => {
    const selected = state.selected;
    if (selected === null) return false;
    const { place, mark } = selected;
    const updated = await updateAnnotations(targetOf(place), [mark.id], change, { action });
    return keepMark(place, updated);
  });
}

/** Deletes the selected mark, or the group together; one history step. */
export function deleteSelected(): Promise<boolean> {
  return serial(async () => {
    const group = state.group;
    if (group !== null) {
      const count = await deleteAnnotations(
        targetOf(group.place),
        group.marks.map((mark) => mark.id),
      );
      set({ group: null });
      return (count ?? 0) > 0;
    }
    const selected = state.selected;
    if (selected === null) return false;
    const count = await deleteAnnotations(targetOf(selected.place), [selected.mark.id]);
    if (state.selected?.mark.id === selected.mark.id) set({ selected: null });
    return (count ?? 0) > 0;
  });
}

/** Forgets the selection (the tool or the mode is left). */
export function resetMarks(): void {
  state = START;
  for (const listener of listeners) listener();
}
