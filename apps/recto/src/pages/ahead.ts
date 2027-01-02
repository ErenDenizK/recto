/**
 * The pages mode's pictures, made while a document is read (DSN-132): once the reading has held
 * still on a page, the thumbnails the grid would open on are asked of the engine, one at a time
 * and after everything else, so that the pages laid out on the table carry their pictures from
 * the first frame instead of arriving as blank paper. They stay in the engine's bitmap cache and
 * its budget; a page turned stops the rest.
 */
import { getEngineService } from '@pdf-editor/app-core/engine';
import { revealOffset, thumbnailRenders } from '@pdf-editor/app-core/pages';
import { viewStore } from '@pdf-editor/app-core/viewer';
import { workspaceStore } from '@pdf-editor/app-core/workspace';

import { barEnd, EDGE, sys } from '../design';
import { layoutGrid } from './layout';

/** The page being read has held still this long. */
const STILL_MS = 700;

const reader = () => document.querySelector<HTMLElement>('[data-reader-viewport]');

async function make(signal: AbortSignal): Promise<void> {
  const viewport = reader();
  if (viewport === null) return;
  const { clientWidth: w, clientHeight: h } = viewport;
  const touch = getComputedStyle(viewport).getPropertyValue('--C').trim() === '44px';
  const s = sys(touch ? 'touch' : 'pointer', { w, h });
  const over = barEnd(s) + EDGE;
  const ws = workspaceStore.getState().workspace;
  const grid = layoutGrid(ws, w, s.C, over);
  const page = viewStore.getState().currentPage;
  const top = revealOffset(grid, 0, page, h, { top: over, bottom: over });
  const all = thumbnailRenders(ws, grid, top, h, window.devicePixelRatio || 1);
  const shown = Math.max(0, ...all.map(({ request }) => request.priority));
  const service = getEngineService();
  for (const { request } of all) {
    const { sourceId, index, rotation, bucket, priority, tile } = request;
    if (priority < shown || service.peek(sourceId, index, rotation, bucket, tile)) continue;
    await service.renderPage({ ...request, priority: 0, signal });
    // The grid asks for its own once it is open.
    if (signal.aborted || reader() === null) return;
  }
}

let watching = false;

/** Makes them from now on, whenever the reading holds still; called as the reader's pages land. */
export function makeAhead(): void {
  if (watching) return;
  watching = true;
  let timer = 0;
  let stop = new AbortController();
  let last = '';
  const again = () => {
    const at = `${workspaceStore.getState().workspace.activeDocument}:${viewStore.getState().currentPage}`;
    if (at === last) return;
    last = at;
    window.clearTimeout(timer);
    stop.abort();
    stop = new AbortController();
    const { signal } = stop;
    timer = window.setTimeout(() => void make(signal), STILL_MS);
  };
  viewStore.subscribe(again);
  workspaceStore.subscribe(again);
  again();
}
