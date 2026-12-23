/**
 * What the phone takes of the screen (DSN-141): the safe areas at its top and bottom, what of the
 * screen lies under the browser's own bar (DSN-161), and the keyboard. The keyboard does not make
 * the page smaller (`interactive-widget=resizes-visual`, and Safari's own way), it lies over it: how
 * much is read from the visual viewport, and the bar rides on it. Safari may also push the page up
 * to bring the field in sight; the bar has brought it already, so the page is put back. So it is
 * after anything else that scrolls it: it is taller than the window by what lies under the bar, and
 * it is never what scrolls.
 */
import { useSyncExternalStore } from 'react';

export interface Edges {
  readonly top: number;
  readonly bottom: number;
  /** The keyboard's height over the page; 0 while it is down. */
  readonly keyboard: number;
  /** How far the screen may go on below the window, under the browser's own bar. */
  readonly under: number;
}

/** Less than this is the browser's own bar coming and going, not a keyboard. */
const KEYBOARD_MIN = 90;

/** No phone's bars take more than this together; two apps sharing the screen would. */
const UNDER_MAX = 200;

let edges: Edges = { top: 0, bottom: 0, keyboard: 0, under: 0 };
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

/**
 * How far below a window of `w` × `h` the screen can go on. What the browser takes at the top is
 * in it too, as no browser tells the two apart: drawn past the glass it costs nothing.
 */
export function underWindow(
  w: number,
  h: number,
  screen: { readonly width: number; readonly height: number },
): number {
  // An iPhone's `screen` does not turn with the phone.
  const sides = [screen.width, screen.height] as const;
  const tall = h > w ? Math.max(...sides) : Math.min(...sides);
  return Math.min(UNDER_MAX, Math.max(0, Math.round(tall - h)));
}

function read(): void {
  if (!probe) return;
  const style = getComputedStyle(probe);
  const view = window.visualViewport;
  const next: Edges = {
    top: Number.parseFloat(style.paddingTop) || 0,
    bottom: Number.parseFloat(style.paddingBottom) || 0,
    keyboard: view ? keyboardOver(window.innerHeight, view) : 0,
    under: underWindow(window.innerWidth, window.innerHeight, window.screen),
  };
  if (window.scrollY !== 0) window.scrollTo(0, 0);
  if (
    next.top === edges.top &&
    next.bottom === edges.bottom &&
    next.keyboard === edges.keyboard &&
    next.under === edges.under
  ) {
    return;
  }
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
    window.addEventListener('scroll', read);
  }
  read();
  return () => {
    listeners.delete(listener);
    if (listeners.size > 0) return;
    window.visualViewport?.removeEventListener('resize', read);
    window.visualViewport?.removeEventListener('scroll', read);
    window.removeEventListener('resize', read);
    window.removeEventListener('scroll', read);
    probe?.remove();
    probe = null;
  };
}

export const useEdges = (): Edges => useSyncExternalStore(subscribe, () => edges);
