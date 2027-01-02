/**
 * What the pages mode's two halves share while it is open (DSN-108): the grid on the stage's
 * backdrop and the pieces over the glass are rendered apart, so the place an insert will land
 * (shown in the grid as the insertion bar while the insert control is pointed at, open or busy) and
 * the line that says why an action did nothing live here, and the pages that are being cropped,
 * which the shell asks about over both. Nothing is kept: it empties when the
 * mode closes.
 */
import type { DocumentId, PageId } from '@pdf-editor/app-core/workspace';
import { useSyncExternalStore } from 'react';

/** A gap in a document: pages inserted there come before its page `index` (0-based). */
export interface Place {
  readonly document: DocumentId;
  readonly index: number;
}

/** Why an action changed nothing, in words the person reads. */
export type PagesNotice =
  | { readonly kind: 'every-page' }
  | { readonly kind: 'duplicate-failed' }
  | { readonly kind: 'insert-failed'; readonly name: string };

export interface PagesUi {
  /** Where an insert would land, shown as the insertion bar; none while undefined. */
  readonly insertAt: Place | undefined;
  readonly notice: PagesNotice | undefined;
  /** The pages the crop dialog is open for (DSN-195), the first of them shown in it. */
  readonly cropping: readonly PageId[] | undefined;
}

const EMPTY: PagesUi = { insertAt: undefined, notice: undefined, cropping: undefined };

let state: PagesUi = EMPTY;
const listeners = new Set<() => void>();

export const pagesUi = {
  get: (): PagesUi => state,
  set: (next: Partial<PagesUi>): void => {
    state = { ...state, ...next };
    for (const listener of listeners) listener();
  },
  reset: (): void => {
    if (state === EMPTY) return;
    state = EMPTY;
    for (const listener of listeners) listener();
  },
  subscribe: (listener: () => void): (() => void) => {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
};

export function usePagesUi<T>(select: (ui: PagesUi) => T): T {
  return useSyncExternalStore(pagesUi.subscribe, () => select(pagesUi.get()));
}
