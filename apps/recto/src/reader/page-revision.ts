import { getEngineService } from '@pdf-editor/app-core/engine';
import type { SourceId } from '@pdf-editor/app-core/workspace';
import { useSyncExternalStore } from 'react';

/**
 * The page's content revision: an edit of the page bumps it (`invalidatePage`), and what shows
 * the page (the reader's canvas and tiles, the grid's thumbnail) asks for it again.
 */
export function usePageRevision(sourceId: SourceId | undefined, index: number): number {
  const service = getEngineService();
  return useSyncExternalStore(service.subscribeRevisions, () =>
    sourceId === undefined ? 0 : service.pageRevision(sourceId, index),
  );
}
