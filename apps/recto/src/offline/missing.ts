/**
 * A part of the app that did not load (PF-41): the connection went before it was kept here, or a
 * release took away the files of a tab left open. The person stays where they are, with their
 * document, and the shell says it in one line. Only a fresh page can bring the part (`start.ts`),
 * so the line offers that; the session keeps the work.
 */
import { useSyncExternalStore } from 'react';

import { appSession } from '../app/session';

const listeners = new Set<() => void>();

/** Says that something the person asked for did not load. */
export function sayMissing(): void {
  for (const listener of listeners) listener();
}

/** Calls `heard` whenever a part did not load; the shell says it. */
export function onMissing(heard: () => void): () => void {
  listeners.add(heard);
  return () => listeners.delete(heard);
}

/** The engine's word for a paragraph none of whose fonts came; it gives it no code of its own. */
const NO_FACE = 'No bundled face could be loaded';

/**
 * Whether `error` is that of a file of the app that did not come: a script (the browser's own
 * `TypeError`), or a font the engine writes with.
 */
export function didNotLoad(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  return (
    error instanceof TypeError ||
    ('code' in error && error.code === 'font-load') ||
    error.message === NO_FACE
  );
}

/** Loads the page again, the work of this one kept first. */
export function reload(): void {
  void appSession()
    .then((session) => session.flush())
    .finally(() => window.location.reload());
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
