/**
 * A long piece of work, for the line that says so (`PrintLine.tsx`): the pages done so far, a way
 * to cancel, and the line's way out. Print writes one (DSN-127), its line gone before the browser's
 * print dialog opens; marking a long selection writes another (DSN-164). Kept apart from
 * `print.ts` so the line is in the frame while Print itself loads when first used.
 */

/** Preparing: `done` of `total` pages are ready (`total` is 0 until the first page is). */
export type PrintProgress =
  | { readonly phase: 'idle' }
  | { readonly phase: 'preparing'; readonly done: number; readonly total: number }
  | { readonly phase: 'leaving'; readonly done: number; readonly total: number };

const IDLE: PrintProgress = { phase: 'idle' };

export type Progress = ReturnType<typeof createProgress>;

export function createProgress() {
  let state: PrintProgress = IDLE;
  const listeners = new Set<() => void>();
  /** Cancels the work. */
  let controller: AbortController | undefined;
  /** The shown line's way out; none when no line is shown. */
  let exit: (() => Promise<void>) | undefined;
  /** The line's way out once it has started: Cancel starts it, the work's end waits for it. */
  let leaving: Promise<void> | undefined;

  const set = (next: PrintProgress): void => {
    state = next;
    for (const listener of listeners) listener();
  };

  /**
   * The line leaves over the popups' way out (DSN-123), saying what it said last; resolves once it
   * has gone. Called again while it leaves, it waits for the same way out.
   */
  const end = (): Promise<void> => {
    leaving ??= (async () => {
      controller = undefined;
      const last = state.phase === 'idle' ? { done: 0, total: 0 } : state;
      set({ phase: 'leaving', done: last.done, total: last.total });
      await exit?.().catch(() => undefined);
      set(IDLE);
    })();
    return leaving;
  };

  return {
    /** The state, readable with `useStore`. */
    getState: (): PrintProgress => state,
    subscribe: (listener: () => void): (() => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    /** The work starts, or shows its line: its signal says when it is cancelled. */
    begin: (own = new AbortController()): AbortSignal => {
      controller = own;
      leaving = undefined;
      set({ phase: 'preparing', done: 0, total: 0 });
      return own.signal;
    },
    /** `done` of `total` pages are ready. */
    ready: (done: number, total: number): void => {
      if (state.phase === 'preparing') set({ phase: 'preparing', done, total });
    },
    /**
     * Cancels the work (the line's Cancel): the line leaves at once, while the page in hand is
     * still finished behind it (the engine cannot stop mid-page). Nothing once it leaves.
     */
    cancel: (): void => {
      if (state.phase !== 'preparing') return;
      controller?.abort();
      void end();
    },
    end,
    /** The shown line gives its way out; the returned function takes it back. */
    lineExit: (run: () => Promise<void>): (() => void) => {
      exit = run;
      return () => {
        if (exit === run) exit = undefined;
      };
    },
  };
}

/** Print's own. */
export const printProgress = createProgress();
export const {
  begin: beginPrint,
  ready: pagesReady,
  cancel: cancelPrint,
  end: endPrint,
} = printProgress;
