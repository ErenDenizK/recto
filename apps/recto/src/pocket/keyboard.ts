/**
 * What the phone takes of the screen (DSN-141): the safe areas at its top and bottom, and the
 * keyboard. The keyboard does not make the page smaller (`interactive-widget=resizes-visual`,
 * and Safari's own way), it lies over it: how much is read from the visual viewport, and the bar
 * rides on it. Safari may also push the page up to bring the field in sight; the bar has brought
 * it already, so the page is put back.
 */
import { useSyncExternalStore } from 'react';

export interface Edges {
  readonly top: number;
  readonly bottom: number;
  /** The keyboard's height over the page; 0 while it is down. */
  readonly keyboard: number;
}

/** Less than this is the browser's own bar coming and going, not a keyboard. */
const KEYBOARD_MIN = 90;

let edges: Edges = { top: 0, bottom: 0, keyboard: 0 };
const listeners = new Set<() => void>();
let probe: HTMLElement | null = null;

/** How much of a window `inner` tall the visual viewport leaves uncovered at the bottom. */
export function keyboardOver(
  inner: number,
  view: { readonly height: number; readonly offsetTop: number; readonly scale: number },
): number {
  // Zoomed by the browser, the visual viewport is smaller for another reason.
  if (view.scale > 1.01) return 0;
  const over = inner - view.height - view.offsetTop;
  return over > KEYBOARD_MIN ? Math.round(over) : 0;
}

function read(): void {
  if (!probe) return;
  const style = getComputedStyle(probe);
  const view = window.visualViewport;
  const next: Edges = {
    top: Number.parseFloat(style.paddingTop) || 0,
    bottom: Number.parseFloat(style.paddingBottom) || 0,
    keyboard: view ? keyboardOver(window.innerHeight, view) : 0,
  };
  if (window.scrollY !== 0) window.scrollTo(0, 0);
  if (next.top === edges.top && next.bottom === edges.bottom && next.keyboard === edges.keyboard)
    return;
  edges = next;
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  if (!probe) {
    probe = document.createElement('div');
    probe.style.cssText =
      'position:fixed;visibility:hidden;pointer-events:none;padding:env(safe-area-inset-top) 0 env(safe-area-inset-bottom)';
    document.body.append(probe);
    window.visualViewport?.addEventListener('resize', read);
    window.visualViewport?.addEventListener('scroll', read);
    window.addEventListener('resize', read);
  }
  read();
  return () => {
    listeners.delete(listener);
    if (listeners.size > 0) return;
    window.visualViewport?.removeEventListener('resize', read);
    window.visualViewport?.removeEventListener('scroll', read);
    window.removeEventListener('resize', read);
    probe?.remove();
    probe = null;
  };
}

export const useEdges = (): Edges => useSyncExternalStore(subscribe, () => edges);
