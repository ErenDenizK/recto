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
}

/** What an action is given: the row's word, and how it says where it is. */
export interface Job {
  readonly words: string;
  readonly signal: AbortSignal;
  readonly writing: () => void;
}

let now: Replacing = { running: null, writing: false };
let controller: AbortController | undefined;
/** The history as the last replacement left it: Mod+Z in the row's field takes that one back. */
let made: object | undefined;
const listeners = new Set<() => void>();

function set(next: Replacing): void {
  now = next;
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
