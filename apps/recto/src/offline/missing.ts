/**
 * A part of the app that did not load (PF-41): the connection went before it was kept here, or a
 * release took away the files of a tab left open. The person stays where they are, with their
 * document, and the shell says it in one line. Only a fresh page can bring the part (`start.ts`),
 * so the line offers that; the session keeps the work.
 */
import { useSyncExternalStore } from 'react';

import { appSession } from '../app/session';
import { loadAgain } from './load-again';

const listeners = new Set<() => void>();

/**
 * Says that something the person asked for did not load. `error` goes to the console: a fault of
 * our own can look the same (`didNotLoad`).
 */
export function sayMissing(error?: unknown): void {
  if (error !== undefined) console.error(error);
  for (const listener of listeners) listener();
}

/** Calls `heard` whenever a part did not load; the shell says it. */
export function onMissing(heard: () => void): () => void {
  listeners.add(heard);
  return () => listeners.delete(heard);
}

/**
 * Whether `error` is that of a file of the app that did not come: a script (the browser's own
 * `TypeError`), or a font the engine writes with.
 */
export const didNotLoad = (error: unknown): boolean =>
  error instanceof TypeError ||
  (error instanceof Error && 'code' in error && error.code === 'font-load');

/** Loads the page again, the work of this one kept first. */
export function reload(): void {
  void appSession()
    .then((session) => session.flush())
    .finally(loadAgain);
}

function watchLine(changed: () => void): () => void {
  window.addEventListener('online', changed);
  window.addEventListener('offline', changed);
  return () => {
    window.removeEventListener('online', changed);
    window.removeEventListener('offline', changed);
  };
}

/** Whether loading the page again brings it back: there is a connection, or it is kept here. */
export const useCanReload = (): boolean =>
  useSyncExternalStore(
    watchLine,
    () => navigator.onLine || Boolean(navigator.serviceWorker?.controller),
  );
