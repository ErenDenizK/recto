/**
 * The pages grid's input rules (DSN-108), apart from the DOM so they can be tested: which key
 * does what, how far a press travels before it is a drag, how long a finger holds before a page
 * lifts, and how far the grid scrolls to bring a row into the room the frame's pieces leave.
 */
import type { FocusMove, GridKey } from '@pdf-editor/app-core/pages';

/** A mouse press that travels this far (CSS px) is a drag or a marquee, not a click. */
export const MOUSE_SLOP = 4;
/** A finger that travels this far before it has held long enough is scrolling. */
export const TOUCH_SLOP = 8;
/** A finger held this long on a page lifts it: it is selected and can be dragged (ms). */
export const LONG_PRESS_MS = 450;
/** How far each page beside the insertion bar steps aside while pages are dragged (CSS px). */
export const MAKE_WAY = 8;

export interface KeyInput {
  readonly key: string;
  readonly shift: boolean;
  /** Ctrl, or Cmd on macOS. */
  readonly mod: boolean;
  readonly alt: boolean;
}

export type GridAction =
  /** Focus moves, and the selection with it (Shift: it grows; Ctrl or Cmd: it stays). */
  | { readonly kind: 'focus'; readonly key: GridKey; readonly how: FocusMove }
  /** The selected pages (else the focused one) move by one place or one row (`by`: columns). */
  | { readonly kind: 'move'; readonly by: 'one' | 'row'; readonly forward: boolean }
  | {
      readonly kind:
        | 'toggle'
        | 'open'
        | 'all'
        | 'delete'
        | 'rotate'
        | 'duplicate'
        | 'undo'
        | 'redo'
        | 'escape';
    };

const ARROWS: readonly string[] = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'];

/** What a key pressed in the grid does, or undefined for a key it leaves alone. */
export function gridAction({ key, shift, mod, alt }: KeyInput): GridAction | undefined {
  if (ARROWS.includes(key) && alt && !mod) {
    return {
      kind: 'move',
      by: key === 'ArrowUp' || key === 'ArrowDown' ? 'row' : 'one',
      forward: key === 'ArrowRight' || key === 'ArrowDown',
    };
  }
  if ((ARROWS.includes(key) || key === 'Home' || key === 'End') && !alt && !(mod && shift)) {
    return {
      kind: 'focus',
      key: key as GridKey,
      how: shift ? 'extend' : mod ? 'keep' : 'move',
    };
  }
  const lower = key.toLowerCase();
  if (mod && !alt) {
    if (lower === 'a' && !shift) return { kind: 'all' };
    if (lower === 'd' && !shift) return { kind: 'duplicate' };
    if (lower === 'z') return { kind: shift ? 'redo' : 'undo' };
    if (lower === 'y' && !shift) return { kind: 'redo' };
    return undefined;
  }
  if (alt) return undefined;
  if (key === ' ') return { kind: 'toggle' };
  if (key === 'Enter') return { kind: 'open' };
  if (key === 'Delete' || key === 'Backspace') return { kind: 'delete' };
  if (lower === 'r' && !shift) return { kind: 'rotate' };
  if (key === 'Escape') return { kind: 'escape' };
  return undefined;
}

/**
 * The scroll offset that shows a row from `top` to `bottom` (table px) in a viewport
 * `height` tall whose ends the frame covers by `inset`: unchanged when it already shows, else
 * the least scroll that brings it in.
 */
export function scrollToShow(
  top: number,
  bottom: number,
  scrollTop: number,
  height: number,
  inset: number,
): number {
  const clearTop = scrollTop + inset;
  const clearBottom = scrollTop + height - inset;
  if (top < clearTop) return Math.max(0, top - inset);
  if (bottom > clearBottom) return bottom - height + inset;
  return scrollTop;
}

/**
 * The page Escape takes the reader back to (DSN-125): the page it came from (`from`), wherever
 * it now stands; if it was deleted, its nearest neighbour that is still here (`now`) in the order
 * the pages had when the grid opened (`was`), the one after it first; none when none is left.
 */
export function returnPage<Id>(from: Id, was: readonly Id[], now: readonly Id[]): Id | undefined {
  const here = new Set(now);
  if (here.has(from)) return from;
  const at = was.indexOf(from);
  if (at < 0) return undefined;
  for (let d = 1; d < was.length; d++) {
    const after = was[at + d];
    if (after !== undefined && here.has(after)) return after;
    const before = was[at - d];
    if (before !== undefined && here.has(before)) return before;
  }
  return undefined;
}
