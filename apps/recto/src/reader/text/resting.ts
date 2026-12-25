/**
 * When a text selection rests (DSN-164): nothing is being pressed, the selection has not changed
 * for a moment and the pages stand still. Then its pill may come (`TextPill`); it goes as any of
 * these ends, and comes back when the pages rest with some of the selection in view. Escape sends
 * it away until the selection is another one; the selection itself stays.
 *
 * A mouse's release says that its selection is made. A finger on the system's handles tells the
 * page nothing but the selection's changes, so there, and for the keys, a longer quiet says it.
 */
import type { VirtualPage } from '@pdf-editor/app-core/workspace';

import { watchPages } from './pages';
import type { ClientBox, TextSelection } from './selection';

/** The quiet after a mouse's selection (a third press may follow a second), and after others, ms. */
const QUIET = { mouse: 200, other: 400 } as const;

/** The pill's own element (`data-piece`). */
export const PILL = 'text-marks';

export interface Resting {
  readonly selection: TextSelection;
  readonly pages: readonly VirtualPage[];
  /** The selected rows laid in the window. */
  readonly rows: readonly ClientBox[];
  /** Made by a finger or a pen: the system shows its handles and its menu. */
  readonly touch: boolean;
  /** Sends the pill away, and gives the keyboard back to the pages: something was pressed in it. */
  readonly leave: () => void;
}

let resting: Resting | null = null;
const listeners = new Set<() => void>();

function set(next: Resting | null): void {
  if (next === resting) return;
  resting = next;
  for (const listener of listeners) listener();
}

export const restingStore = {
  getState: (): Resting | null => resting,
  subscribe: (listener: () => void): (() => void) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
};

/** Follows `selection` over `viewport`, the pages' scroller, until the returned function. */
export function watchRest(
  selection: TextSelection,
  viewport: HTMLElement,
  pages: readonly VirtualPage[],
): () => void {
  const own = new AbortController();
  const { signal } = own;
  let touch = false;
  let pressed = false;
  let quiet = true;
  let still = true;
  let sentAway = false;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const pill = () => document.querySelector<HTMLElement>(`[data-piece="${PILL}"]`);
  const giveBack = () => {
    if (pill()?.contains(document.activeElement)) viewport.focus({ preventScroll: true });
  };
  const update = () => {
    const rests = !pressed && quiet && still && !sentAway && selection.range !== undefined;
    const rows = rests ? selection.rows() : [];
    if (rows.length > 0) set({ selection, pages, rows, touch, leave });
    else if (resting !== null) {
      giveBack();
      set(null);
    }
  };
  // Until the selection is another one: a mark being made keeps it for a moment (`marking.ts`).
  const leave = () => {
    sentAway = true;
    update();
  };
  const wait = () => {
    quiet = false;
    clearTimeout(timer);
    timer = setTimeout(
      () => {
        quiet = true;
        update();
      },
      touch ? QUIET.other : QUIET.mouse,
    );
    update();
  };

  const unwatch = selection.watch((changed) => {
    if (!changed) {
      update();
      return;
    }
    sentAway = false;
    wait();
  });
  const unwatchPages = watchPages((rests) => {
    still = rests;
    update();
  });
  window.addEventListener('resize', wait, { signal });
  viewport.addEventListener(
    'pointerdown',
    (event) => {
      touch = event.pointerType !== 'mouse';
      if (event.button !== 0) return;
      pressed = true;
      update();
    },
    { capture: true, signal },
  );
  const released = () => {
    if (!pressed) return;
    pressed = false;
    wait();
  };
  for (const type of ['pointerup', 'pointercancel', 'blur'] as const) {
    window.addEventListener(type, released, { signal });
  }
  window.addEventListener(
    'keydown',
    (event) => {
      if (resting === null || event.defaultPrevented) return;
      const target = event.target as Element;
      const inPill = pill()?.contains(target) === true;
      // A menu or a field open over the pages has the keys.
      if (!inPill && !viewport.contains(target) && target !== document.body) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        leave();
      } else if (event.key === 'Tab' && !event.shiftKey && !inPill) {
        event.preventDefault();
        pill()?.querySelector<HTMLElement>('[data-control]')?.focus();
      }
    },
    { capture: true, signal },
  );
  // Safari and Firefox let the page's selection go when the focus moves to a button: it is shown
  // again before `selection` hears of it (it listens at the document), or the pill would leave as
  // soon as the keyboard reached it.
  window.addEventListener(
    'selectionchange',
    () => {
      const gone = document.getSelection()?.isCollapsed;
      if (gone && pill()?.contains(document.activeElement)) selection.show();
    },
    { capture: true, signal },
  );
  return () => {
    own.abort();
    clearTimeout(timer);
    unwatch();
    unwatchPages();
    giveBack();
    set(null);
  };
}
