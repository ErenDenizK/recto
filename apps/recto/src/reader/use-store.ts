/**
 * Reads a slice of an app-core store (`zustand/vanilla`, which gives the app no React binding):
 * React re-renders when the slice changes. The selector must return the same value for an
 * unchanged state (a field, not a new object).
 */
import { useSyncExternalStore } from 'react';

interface ReadableStore<S> {
  readonly getState: () => S;
  readonly subscribe: (listener: () => void) => () => void;
}

export function useStore<S, T>(store: ReadableStore<S>, select: (state: S) => T): T {
  return useSyncExternalStore(store.subscribe, () => select(store.getState()));
}
