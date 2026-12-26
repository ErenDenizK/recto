/**
 * The fingers on the grid (DSN-179): what `holding.ts` makes of them, the place the pages in the
 * hand would land at, once a frame, and the scroll at the screen's ends.
 */
import {
  dragFrame,
  type DragViewport,
  dragTargetAt,
  type DropTarget,
  type PagesGrid,
} from '@pdf-editor/app-core/pages';
import type { PageId } from '@pdf-editor/app-core/workspace';

import { LONG_PRESS_MS } from '../../pages/input';
import { tick } from '../motion';
import { Holding } from './holding';

/** A tap for a place near an end scrolls nothing: the finger has to stay this long. */
const LINGER_MS = 300;
/** A click that belongs to a finger has come by now; one after that is a screen reader's. */
const CLICK_MS = 400;

export interface Point {
  readonly x: number;
  readonly y: number;
}

/** What the hand asks of the grid, and tells it. */
export interface Ground {
  readonly grid: () => PagesGrid | undefined;
  readonly table: () => HTMLElement | null;
  /** What is clear of the grid, window px from the top. */
  readonly clear: () => { readonly top: number; readonly bottom: number };
  /** The chosen pages wait for their place. */
  readonly placing: () => boolean;
  /** The pages stay as they are for now: a finger only scrolls. */
  readonly settled: () => boolean;
  readonly onLift: (page: PageId) => void;
  readonly onDrag: (at: Point) => void;
  /** `by`: how far from where it was lifted. */
  readonly onMove: (by: Point) => void;
  readonly onTarget: (target: DropTarget | null) => void;
  readonly onChoose: () => void;
  readonly onDrop: (target: DropTarget | null) => void;
  readonly onBack: () => void;
}

/** What a screen reader presses for the person has no size, and lands in the middle of a page. */
const unseen = ({ width, height, pressure, pointerType }: PointerEvent) =>
  (width === 0 && height === 0) ||
  (width === 1 && height === 1 && pressure === 0 && pointerType === 'mouse');

const same = (a: DropTarget | null, b: DropTarget | null) =>
  a?.gap?.row === b?.gap?.row && a?.gap?.column === b?.gap?.column;

export function attachHand(el: HTMLElement, ground: Ground): () => void {
  const holding = new Holding();
  let timer = 0;
  let forgetting = 0;
  let frame = 0;
  let from: Point = { x: 0, y: 0 };
  let at = from;
  let since = 0;
  let target: DropTarget | null = null;

  const viewport = (): DragViewport | undefined => {
    const box = ground.table()?.getBoundingClientRect();
    if (box === undefined) return undefined;
    const { scrollTop } = el;
    return { ...ground.clear(), scrollTop, tableLeft: box.left, tableTop: box.top + scrollTop };
  };
  /** Over the first row it is that row, under the last one the end. */
  const targetNow = (grid: PagesGrid, view: DragViewport): DropTarget | null => {
    const section = grid.layout.sections[0];
    if (section === undefined) return null;
    const zero = view.tableTop - view.scrollTop;
    const y = Math.min(section.bottom - 1, Math.max(section.top, at.y - zero));
    return dragTargetAt(grid, at.x, y + zero, view);
  };
  const aim = () => {
    const grid = ground.grid();
    const view = viewport();
    if (grid === undefined || view === undefined) return;
    if (performance.now() - since > LINGER_MS) {
      const { scrollBy } = dragFrame(grid, at.x, at.y, view);
      if (scrollBy !== 0) el.scrollTop += scrollBy;
    }
    const next = targetNow(grid, { ...view, scrollTop: el.scrollTop });
    if (same(next, target)) return;
    target = next;
    ground.onTarget(next);
  };
  const run = () => {
    aim();
    frame = holding.dragging ? requestAnimationFrame(run) : 0;
  };
  const drag = () => {
    since = performance.now();
    target = null;
    ground.onDrag(from);
    aim();
    if (frame === 0) frame = requestAnimationFrame(run);
  };
  const rest = () => {
    window.clearTimeout(timer);
    cancelAnimationFrame(frame);
    frame = 0;
  };
  const back = () => {
    rest();
    if (holding.cancel() === 'back') ground.onBack();
  };

  const down = (event: PointerEvent) => {
    window.clearTimeout(forgetting);
    if (unseen(event)) holding.wasMore();
    if (event.button !== 0 || unseen(event) || ground.settled()) return;
    const page = (event.target as Element).closest<HTMLElement>('[data-cell]')?.dataset.pageId;
    const placing = ground.placing();
    if (page === undefined && !placing && !holding.own) return;
    const word = holding.press(event.pointerId, event.clientX, event.clientY, placing);
    if (word === 'back') {
      rest();
      ground.onBack();
      return;
    }
    from = at = { x: event.clientX, y: event.clientY };
    window.clearTimeout(timer);
    if (word === 'drag') {
      drag();
      return;
    }
    timer = window.setTimeout(() => {
      if (!holding.hold()) return;
      tick(10);
      ground.onLift(page as PageId);
    }, LONG_PRESS_MS);
  };
  const move = (event: PointerEvent) => {
    const { pointerId, clientX, clientY } = event;
    const word = holding.move(pointerId, clientX, clientY);
    if (word === 'scroll') window.clearTimeout(timer);
    if (!holding.own) return;
    at = { x: clientX, y: clientY };
    if (word === 'drag') drag();
    if (holding.dragging) ground.onMove({ x: at.x - from.x, y: at.y - from.y });
  };
  const up = ({ pointerId }: PointerEvent) => {
    if (holding.dragging) aim();
    const word = holding.lift(pointerId);
    if (word === undefined && holding.own) return;
    rest();
    forgetting = window.setTimeout(() => holding.wasMore(), CLICK_MS);
    if (word === 'choose') ground.onChoose();
    else if (word === 'drop') ground.onDrop(target);
  };
  // Heard from before the finger lands: one added as the page lifts comes too late to keep the
  // browser from taking the finger for a scroll.
  const hold = (event: TouchEvent) => {
    if (holding.own && event.cancelable) event.preventDefault();
  };
  const menu = (event: Event) => event.preventDefault();
  const click = (event: MouseEvent) => {
    // A keyboard's or a screen reader's follows no finger.
    if (!holding.wasMore()) return;
    event.preventDefault();
    event.stopPropagation();
  };
  const hidden = () => {
    if (document.hidden) back();
  };
  el.addEventListener('pointerdown', down);
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', up);
  window.addEventListener('pointercancel', back);
  el.addEventListener('touchmove', hold, { passive: false });
  el.addEventListener('contextmenu', menu);
  el.addEventListener('click', click);
  document.addEventListener('visibilitychange', hidden);
  return () => {
    rest();
    window.clearTimeout(forgetting);
    el.removeEventListener('pointerdown', down);
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', up);
    window.removeEventListener('pointercancel', back);
    el.removeEventListener('touchmove', hold);
    el.removeEventListener('contextmenu', menu);
    el.removeEventListener('click', click);
    document.removeEventListener('visibilitychange', hidden);
  };
}
