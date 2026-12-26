/**
 * What stands over the top of the pages for a while, below the frame's own bar: Replace's row
 * (DSN-182), set by its owner while it is there, as `overlay.ts` takes what lies over a page. The
 * reader counts it in the room above the first page and in where it brings a found word, so the
 * match being replaced can always stand clear of the row; the pages keep their place as it comes.
 */
import { useSyncExternalStore } from 'react';

let head = 0;
const listeners = new Set<() => void>();

function set(next: number): void {
  if (next === head) return;
  head = next;
  for (const listener of listeners) listener();
}

/** Keeps `room` CSS px clear at the top of the viewport until the returned function. */
export function keepHead(room: number): () => void {
  set(room);
  return () => set(0);
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** The room asked for at the top now; 0 while nothing stands there. */
export const useHead = (): number => useSyncExternalStore(subscribe, () => head);
