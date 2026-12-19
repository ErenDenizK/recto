/**
 * The zoom as the pages show it now, and the page pill's zoom step (DSN-126).
 *
 * A pinch, a Mod+wheel notch and the pill's step scale the reader's column by a transform and
 * commit the zoom once at rest (`Reader.tsx`, app-core's zoom controller), so the view store
 * holds the last committed zoom while the pages move. The reader writes the zoom its transform
 * shows in each frame it changes and clears it at rest: the frame's readout, and the name block
 * that takes its body when a page comes under it, follow the pages in the same frame.
 */
import { viewStore } from '@pdf-editor/app-core/viewer';
import { useSyncExternalStore } from 'react';

import { useStore } from './use-store';

let shown: number | null = null;
const listeners = new Set<() => void>();

/** The zoom the column's transform shows now; null at rest (the store's zoom is shown). */
export function setShownZoom(zoom: number | null): void {
  if (zoom === shown) return;
  shown = zoom;
  for (const listener of listeners) listener();
}

/** Hears every change of the zoom shown while the column moves. */
export function subscribeShownZoom(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

const shownNow = () => shown;

/** The zoom the pages show in this frame: the moving one, else the committed one. */
export function useShownZoom(): number {
  const moving = useSyncExternalStore(subscribeShownZoom, shownNow);
  const zoom = useStore(viewStore, (view) => view.zoom);
  return moving ?? zoom;
}

let stepper: ((zoom: number) => void) | null = null;

/**
 * Takes the reader to `zoom` the way the pill's step does: the pages scale about the point in
 * view on the notch's spring and the zoom is committed at rest. Without a reader, the store.
 */
export function stepZoom(zoom: number): void {
  if (stepper) stepper(zoom);
  else viewStore.getState().setZoom(zoom);
}

/** The reader's own step, while it is mounted; returns its removal. */
export function setZoomStepper(step: (zoom: number) => void): () => void {
  stepper = step;
  return () => {
    if (stepper === step) stepper = null;
  };
}
