/**
 * The pages mode on the stage's backdrop (DSN-108): the grid, feeding the glass its thumbnails
 * as the reader feeds it pages, and waking it when what is behind it changed (a scroll, a
 * repaint, a cell moving, a cell's eased move running). On leaving, the reader is told to land
 * on the page last focused, and the mode's selection and line are forgotten.
 */
import { resetPageSelection, selectionSnapshot } from '@pdf-editor/app-core/pages';
import { documentFingerprint, rememberPosition } from '@pdf-editor/app-core/viewer';
import { activeDocument, workspaceStore } from '@pdf-editor/app-core/workspace';
import { useEffect, useLayoutEffect, useRef } from 'react';

import { usePageSource, useStage } from '../design';
import { readerCanvases } from '../reader';
import { PagesGrid } from './PagesGrid';
import styles from './pages.module.css';
import { pagesUi } from './ui';

/** The grid's canvases as the glass's page sources: viewport px are stage px here. */
function readPages() {
  return readerCanvases().map((c) => ({
    canvas: c.canvas,
    revision: c.revision,
    box: { x: c.box.left, y: c.box.top, w: c.box.width, h: c.box.height },
  }));
}

/** The reader opens where the grid left the focus; the mode's own state goes. */
export function leavePages(): void {
  const { focused } = selectionSnapshot();
  const ws = workspaceStore.getState().workspace;
  const doc = activeDocument(ws);
  const index =
    doc === undefined || focused === null ? -1 : doc.pages.findIndex((p) => p.id === focused);
  const print = doc === undefined ? undefined : documentFingerprint(ws, doc);
  if (index >= 0 && print !== undefined) rememberPosition(print, { page: index });
  resetPageSelection();
  pagesUi.reset();
}

interface PagesLayerProps {
  readonly insetY: number;
  readonly onRead: () => void;
}

export function PagesLayer({ insetY, onRead }: PagesLayerProps) {
  const { wake } = useStage();
  const ref = useRef<HTMLDivElement>(null);
  usePageSource(readPages);

  // Before the reader mounts and reads where to start (its own layout effect).
  useLayoutEffect(() => leavePages, []);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const capture = { capture: true, passive: true } as const;
    el.addEventListener('scroll', wake, capture);
    const observer = new MutationObserver(wake);
    observer.observe(el, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ['style', 'data-state'],
    });
    // A cell easing to a new place moves under the glass every frame until it ends.
    let running = 0;
    let frame = 0;
    const tick = () => {
      frame = running > 0 ? requestAnimationFrame(tick) : 0;
      wake();
    };
    const start = () => {
      running += 1;
      if (frame === 0) frame = requestAnimationFrame(tick);
    };
    const stop = () => {
      running = Math.max(0, running - 1);
    };
    el.addEventListener('transitionrun', start);
    el.addEventListener('transitionend', stop);
    el.addEventListener('transitioncancel', stop);
    return () => {
      el.removeEventListener('scroll', wake, capture);
      observer.disconnect();
      el.removeEventListener('transitionrun', start);
      el.removeEventListener('transitionend', stop);
      el.removeEventListener('transitioncancel', stop);
      cancelAnimationFrame(frame);
    };
  }, [wake]);

  return (
    <div ref={ref} className={styles.layer}>
      <PagesGrid insetY={insetY} onRead={onRead} />
    </div>
  );
}
