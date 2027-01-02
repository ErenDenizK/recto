/**
 * Whether Replace is at work (DSN-182), and its two actions. As find itself it is in the first load
 * (DSN-149), so what writes (`write.ts`: the text core and the edit mode's state) comes with the
 * first press; where it does not come, the shell says so (PF-41).
 */
import { workspaceStore } from '@pdf-editor/app-core/workspace';

import { didNotLoad, sayMissing } from '../offline/missing';

export interface Replacing {
  /** The match in view, or all of them, from the press until the last word is written. */
  readonly running: 'one' | 'all' | null;
  /** The document is being written: find does not search again at each word (`useSearchAgain`). */
  readonly writing: boolean;
  /**
   * What find's count said as the words were written, while it searches again for what is left: it
   * is shown until that search has ended, as the count streaming in would fall and climb back.
   */
  readonly counted: Counted | null;
}

export interface Counted {
  readonly current: number;
  readonly count: number;
}

/** What an action is given: the row's word, and how it says where it is. */
export interface Job {
  readonly words: string;
  readonly signal: AbortSignal;
  readonly writing: () => void;
}

let now: Replacing = { running: null, writing: false, counted: null };
let controller: AbortController | undefined;
/** The history as the last replacement left it: Mod+Z in the row's field takes that one back. */
let made: object | undefined;
const listeners = new Set<() => void>();

function set(next: Partial<Replacing>): void {
  now = { ...now, ...next };
  for (const listener of listeners) listener();
}

export const replacing = {
  getState: (): Replacing => now,
  subscribe: (listener: () => void): (() => void) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
};

const present = () => workspaceStore.getState().history.present;

async function run(kind: 'one' | 'all', words: string): Promise<void> {
  if (now.running !== null) return;
  const own = new AbortController();
  controller = own;
  made = undefined;
  set({ running: kind, writing: false });
  try {
    const write = await import('./write');
    const job: Job = {
      words,
      signal: own.signal,
      writing: () => set({ running: kind, writing: true }),
    };
    if (await write[kind](job)) made = present();
  } catch (error) {
    if (!didNotLoad(error)) throw error;
    sayMissing(error);
  } finally {
    set({ running: null, writing: false });
  }
}

/** Replaces the match in view by `words`. */
export const replaceOne = (words: string): void => void run('one', words);
/** Replaces every match by `words`, from the page being read on. */
export const replaceAll = (words: string): void => void run('all', words);

/** Ends "All" after the paragraph in hand; what is written stays. */
export function stopReplacing(): void {
  controller?.abort();
}

/**
 * Before the document is left: ends "All" and waits until it has said so, so what is left is a
 * document nothing is written in and no line comes up over the next screen.
 */
export function leaveReplacing(): Promise<void> {
  stopReplacing();
  return new Promise((resolve) => {
    if (now.running === null) {
      resolve();
      return;
    }
    const stop = replacing.subscribe(() => {
      if (now.running !== null) return;
      stop();
      resolve();
    });
  });
}

/** Keeps find's count as it stands until `search`, which looks for what is left, has ended. */
export function keepCount(count: Counted, search: () => Promise<void>): void {
  // Another word written before that ends goes on from the count that is shown.
  const counted = { ...(now.counted ?? count) };
  set({ counted });
  void search().finally(() => {
    if (now.counted === counted) set({ counted: null });
  });
}

/** The row's word was changed: Mod+Z is the field's own again. */
export function forgetMade(): void {
  made = undefined;
}

/** Takes the replacement just made back, when nothing has been done since; false otherwise. */
export function undoReplacement(): boolean {
  if (made === undefined || made !== present()) return false;
  made = undefined;
  void import('../edit/state').then((edit) => edit.step('undo'));
  return true;
}
