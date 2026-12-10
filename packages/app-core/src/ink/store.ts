/**
 * A store with `zustand/vanilla`'s shape (`getState`, `setState`, `subscribe` with the state
 * and the previous one), and localStorage access that never throws. The core's stores are to
 * run on `zustand/vanilla`, which is not yet a dependency of app-core (adding it takes a
 * decision row, PRC-37): `createStore` here is the stand-in, call for call, so the swap is one
 * import.
 *
 * Storage can be unavailable (private windows, blocked site data, sandboxed iframes, quota
 * exceeded); preferences are a convenience, so every failure degrades to "not persisted".
 */

export interface StoreApi<T> {
  getState(): T;
  setState(partial: Partial<T> | ((state: T) => Partial<T>)): void;
  subscribe(listener: (state: T, previous: T) => void): () => void;
}

/** A store whose state `init` builds from `set` and `get` (zustand's `createStore`). */
export function createStore<T extends object>(
  init: (set: StoreApi<T>['setState'], get: () => T) => T,
): StoreApi<T> {
  let state: T;
  const listeners = new Set<(state: T, previous: T) => void>();
  const get = () => state;
  const set: StoreApi<T>['setState'] = (partial) => {
    const patch = typeof partial === 'function' ? partial(state) : partial;
    if (Object.is(patch, state)) return;
    const previous = state;
    state = { ...state, ...patch };
    for (const listener of listeners) listener(state, previous);
  };
  state = init(set, get);
  return {
    getState: get,
    setState: set,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

export function readJson(key: string): unknown {
  try {
    const raw = globalThis.localStorage?.getItem(key);
    return raw == null ? undefined : (JSON.parse(raw) as unknown);
  } catch {
    return undefined;
  }
}

export function writeJson(key: string, value: unknown): void {
  try {
    globalThis.localStorage?.setItem(key, JSON.stringify(value));
  } catch {
    // Not persisted; the in-memory state is still correct.
  }
}

/** Removes a stored value (a store's forget). */
export function removeKey(key: string): void {
  try {
    globalThis.localStorage?.removeItem(key);
  } catch {
    // Nothing stored that we can reach.
  }
}
