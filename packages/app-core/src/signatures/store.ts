// A vanilla store with zustand's `StoreApi` shape, kept here until app-core depends on zustand.
/**
 * app-core's stores are meant to be `zustand/vanilla` stores, but zustand is not one of this
 * package's dependencies yet and this lane may not add it. This is the same contract
 * (`getState`, `getInitialState`, `setState` with a partial or an updater, `subscribe`), so
 * swapping it for `createStore` from `zustand/vanilla` changes one import and nothing else;
 * the React app reads it with zustand's `useStore` either way.
 */
export interface VanillaStore<T> {
  getState(): T;
  getInitialState(): T;
  setState(partial: Partial<T> | ((state: T) => Partial<T>)): void;
  subscribe(listener: (state: T, previous: T) => void): () => void;
}

export function createVanillaStore<T extends object>(initial: T): VanillaStore<T> {
  let state = initial;
  const listeners = new Set<(state: T, previous: T) => void>();
  return {
    getState: () => state,
    getInitialState: () => initial,
    setState: (partial) => {
      const next = typeof partial === 'function' ? partial(state) : partial;
      if (Object.is(next, state)) return;
      const previous = state;
      state = { ...state, ...next };
      for (const listener of listeners) listener(state, previous);
    },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
