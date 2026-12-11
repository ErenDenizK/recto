/**
 * What a mode lays over each page of the reader (the edit mode's text targets, DSN-109): one
 * at a time, set by the mode while it is on. The reader asks it for each mounted page and puts
 * what it gives beside the page, at the page's box, so it scrolls and zooms with the page; the
 * reader itself knows nothing of what it draws. It is a function that returns the mode's own
 * component, so no component is made during a render.
 */
import type { PageFrame } from '@pdf-editor/app-core/viewer';
import type { SourceId } from '@pdf-editor/app-core/workspace';
import { type ReactNode, useSyncExternalStore } from 'react';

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

let current: PageOverlay | null = null;
const listeners = new Set<() => void>();

/** Lays `overlay` over every page until the returned function takes it away. */
export function setPageOverlay(overlay: PageOverlay): () => void {
  current = overlay;
  for (const listener of listeners) listener();
  return () => {
    if (current !== overlay) return;
    current = null;
    for (const listener of listeners) listener();
  };
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** The overlay laid over the pages now, if any. */
export const usePageOverlay = (): PageOverlay | null =>
  useSyncExternalStore(subscribe, () => current);

/**
 * Lays the overlay over one page. The reader renders this host, not the overlay itself: its
 * page values stay plain props, so the reader's page loop keeps its memoised sheets.
 */
export function PageOverlayHost(page: PageOverlayProps): ReactNode {
  const overlay = usePageOverlay();
  return overlay === null ? null : overlay(page);
}
