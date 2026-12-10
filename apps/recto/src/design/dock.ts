/**
 * Where the tool rail is docked (DSN-101: left or bottom, the user moves it; right is the mirror
 * of left). Remembered in localStorage under `recto2:rail-dock`, because a person who moved the
 * rail expects it there next time. Storage that is unavailable or holds something else reads as
 * the default; `forgetDock()` clears the key (the clear path every stored setting needs).
 */
import { STORAGE_PREFIX } from '@pdf-editor/app-core';
import { useSyncExternalStore } from 'react';

import { DOCKS, type Dock } from './system';

export const DOCK_KEY = `${STORAGE_PREFIX}rail-dock`;
export const DEFAULT_DOCK: Dock = 'left';

/** The dock stored now, or the default. */
export function readDock(): Dock {
  try {
    const v = globalThis.localStorage?.getItem(DOCK_KEY);
    return DOCKS.find((d) => d === v) ?? DEFAULT_DOCK;
  } catch {
    return DEFAULT_DOCK;
  }
}

let current: Dock = readDock();
const listeners = new Set<() => void>();
const notify = () => {
  for (const l of listeners) l();
};

export const getDock = (): Dock => current;

export function setDock(dock: Dock): void {
  current = dock;
  try {
    globalThis.localStorage?.setItem(DOCK_KEY, dock);
  } catch {
    // Not remembered; the rail still moves.
  }
  notify();
}

/** Forgets the stored dock: the key is removed and the rail goes back to the default. */
export function forgetDock(): void {
  current = DEFAULT_DOCK;
  try {
    globalThis.localStorage?.removeItem(DOCK_KEY);
  } catch {
    // Unavailable storage holds nothing of ours.
  }
  notify();
}

export function subscribeDock(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** The rail's dock, re-rendering when it moves. */
export const useDock = (): Dock => useSyncExternalStore(subscribeDock, getDock);
