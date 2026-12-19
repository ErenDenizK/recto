/**
 * What Print is doing, for the line that says so (DSN-127): the pages prepared so far, a way to
 * cancel, and the line's way out before the browser's print dialog opens. `print.ts` writes it;
 * `PrintLine.tsx` reads it. Kept apart from `print.ts` so the line is in the frame while Print
 * itself loads when first used.
 */

/** Preparing: `done` of `total` pages are ready (`total` is 0 until the first page is). */
export type PrintProgress =
  | { readonly phase: 'idle' }
  | { readonly phase: 'preparing'; readonly done: number; readonly total: number }
  | { readonly phase: 'leaving'; readonly done: number; readonly total: number };

const IDLE: PrintProgress = { phase: 'idle' };

let state: PrintProgress = IDLE;
const listeners = new Set<() => void>();
/** Cancels the print being prepared. */
let controller: AbortController | undefined;
/** The shown line's way out; none when no line is shown. */
let exit: (() => Promise<void>) | undefined;
/** The line's way out once it has started: Cancel starts it, the print's end waits for it. */
let leaving: Promise<void> | undefined;

function set(next: PrintProgress): void {
  state = next;
  for (const listener of listeners) listener();
}

/** Print's state, readable with `useStore`. */
export const printProgress = {
  getState: (): PrintProgress => state,
  subscribe: (listener: () => void): (() => void) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
};

/** A print starts preparing: its signal says when it is cancelled. */
export function beginPrint(): AbortSignal {
  controller = new AbortController();
  leaving = undefined;
  set({ phase: 'preparing', done: 0, total: 0 });
  return controller.signal;
}

/** `done` of `total` pages are ready. */
export function pagesReady(done: number, total: number): void {
  if (state.phase === 'preparing') set({ phase: 'preparing', done, total });
}

/**
 * Cancels the print being prepared (the line's Cancel): the line leaves at once, while the page
 * in hand is still finished behind it (the engine cannot stop mid-page). Nothing once it leaves.
 */
export function cancelPrint(): void {
  if (state.phase !== 'preparing') return;
  controller?.abort();
  void endPrint();
}

/**
 * The line leaves over the popups' way out (DSN-123), saying what it said last; resolves once it
 * has gone. Called again while it leaves, it waits for the same way out.
 */
export function endPrint(): Promise<void> {
  leaving ??= (async () => {
    controller = undefined;
    const last = state.phase === 'idle' ? { done: 0, total: 0 } : state;
    set({ phase: 'leaving', done: last.done, total: last.total });
    await exit?.().catch(() => undefined);
    set(IDLE);
  })();
  return leaving;
}

/** The shown line gives its way out; the returned function takes it back. */
export function lineExit(run: () => Promise<void>): () => void {
  exit = run;
  return () => {
    if (exit === run) exit = undefined;
  };
}
