/**
 * What is laid over each page of the reader (the edit mode's text targets, DSN-109; find's
 * marks, DSN-111), each set by its owner while it is on, laid in the order they came. The reader
 * asks them for each mounted page and puts what they give beside the page, at the page's box, so
 * it scrolls and zooms with the page; the reader itself knows nothing of what they draw. Each is
 * a function that returns its owner's own component, so no component is made during a render.
 */
import type { PageFrame } from '@pdf-editor/app-core/viewer';
import type { SourceId } from '@pdf-editor/app-core/workspace';
import { createElement, Fragment, type ReactNode, useSyncExternalStore } from 'react';

import type { Box } from './layout';

export interface PageOverlayProps {
  /** The source page shown; undefined for a page with no source (a blank sheet). */
  readonly sourceId: SourceId | undefined;
  readonly index: number;
  /** The page's place in the document (`data-page-index` of its sheet). */
  readonly pageIndex: number;
  readonly frame: PageFrame;
  readonly box: Box;
  readonly dpr: number;
}

/** What to lay over one page. */
export type PageOverlay = (page: PageOverlayProps) => ReactNode;

interface Laid {
  readonly key: number;
  readonly overlay: PageOverlay;
}

let laid: readonly Laid[] = [];
let nextKey = 0;
const listeners = new Set<() => void>();

const changed = (next: readonly Laid[]) => {
  laid = next;
  for (const listener of listeners) listener();
};

/** Lays `overlay` over every page, above those laid before it, until the returned function. */
export function setPageOverlay(overlay: PageOverlay): () => void {
  const own: Laid = { key: nextKey++, overlay };
  changed([...laid, own]);
  return () => {
    if (laid.includes(own)) changed(laid.filter((entry) => entry !== own));
  };
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Whether anything is laid over the pages now. */
export const usePageOverlay = (): boolean => useSyncExternalStore(subscribe, () => laid.length > 0);

/**
 * Lays the overlays over one page. The reader renders this host, not the overlays themselves:
 * its page values stay plain props, so the reader's page loop keeps its memoised sheets.
 */
export function PageOverlayHost(page: PageOverlayProps): ReactNode {
  const overlays = useSyncExternalStore(subscribe, () => laid);
  return overlays.map(({ key, overlay }) => createElement(Fragment, { key }, overlay(page)));
}
