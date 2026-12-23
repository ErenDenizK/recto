/**
 * What the phone takes of the screen (DSN-141): the safe areas at its top and bottom, what of the
 * screen lies under the browser's own bar (DSN-161), and the keyboard. The keyboard does not make
 * the page smaller (`interactive-widget=resizes-visual`, and Safari's own way), it lies over it: how
 * much is read from the visual viewport, and the bar rides on it. Safari may also push the page up
 * to bring the field in sight; the bar has brought it already, so the page is put back. So it is
 * after anything else that scrolls it: it is never what scrolls.
 *
 * **Where it stands** (DSN-161). The page is taller than the window by what lies under the bar.
 * Behind the status bar no page can draw, but Safari shows there what has been scrolled past the
 * window's upper edge. So in a Safari whose bars float over the page the app begins `over` px above
 * the window, and the page stands scrolled by just that. A tap on the clock is how an iPhone goes to
 * the top: it scrolls this page, and so it is heard here.
 */
import { useEffect, useLayoutEffect, useRef, useSyncExternalStore } from 'react';

export interface Edges {
  readonly top: number;
  readonly bottom: number;
  /** The keyboard's height over the page; 0 while it is down. */
  readonly keyboard: number;
  /** How far the screen may go on below the window, under the browser's own bar. */
  readonly under: number;
  /** How far the app begins above the window, for what shows behind the status bar. */
  readonly over: number;
}

/** Less than this is the browser's own bar coming and going, not a keyboard. */
const KEYBOARD_MIN = 90;

/** No phone's bars take more than this together; two apps sharing the screen would. */
const UNDER_MAX = 200;

/** For this long after the window changed, a scroll of the page is the browser's own. */
const SETTLING_MS = 1000;

let edges: Edges = { top: 0, bottom: 0, keyboard: 0, under: 0, over: 0 };
let changed = 0;
const listeners = new Set<() => void>();
/** Those who go to their top at a tap on the clock. */
const tops = new Set<() => void>();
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

/**
 * Whether the browser's bars float over the page, which shows behind them: Safari from version 26
 * on. Nothing but its name tells: older ones, and the other browsers of an iPhone, end the page at
 * their bars. From the Home Screen the page has no bars, and no such name.
 */
export const barsFloat = (agent: string): boolean =>
  /iPhone|Macintosh/.test(agent) && Number(/ Version\/(\d+)\S* .*Safari\//.exec(agent)?.[1]) >= 26;

/** Puts the page where it stands. */
function stand(): void {
  if (Math.abs(window.scrollY - edges.over) >= 1) window.scrollTo(0, edges.over);
}

/** As the app is laid out for `over`: before that the page has no room to stand there. */
export const useStanding = (over: number): void => useLayoutEffect(stand, [over]);

function scrolled(): void {
  const up =
    window.scrollY < edges.over - 1 &&
    edges.keyboard === 0 &&
    !(document.activeElement instanceof HTMLInputElement);
  // A change of the window that is not told of yet is found here.
  read();
  if (up && performance.now() - changed > SETTLING_MS) for (const go of tops) go();
}

/** `go` is told of a tap on the clock. */
export function useClockTap(go: () => void): void {
  const live = useRef(go);
  useEffect(() => {
    live.current = go;
  });
  useEffect(() => {
    const told = () => live.current();
    tops.add(told);
    return () => {
      tops.delete(told);
    };
  }, []);
}

function read(): void {
  if (!probe) return;
  const style = getComputedStyle(probe);
  const view = window.visualViewport;
  const under = underWindow(window.innerWidth, window.innerHeight, window.screen);
  const next: Edges = {
    top: Number.parseFloat(style.paddingTop) || 0,
    bottom: Number.parseFloat(style.paddingBottom) || 0,
    keyboard: view ? keyboardOver(window.innerHeight, view) : 0,
    under,
    // As much as below: more than any status bar, and what is past the glass costs only its px.
    over: barsFloat(navigator.userAgent) ? under : 0,
  };
  if (
    next.top === edges.top &&
    next.bottom === edges.bottom &&
    next.keyboard === edges.keyboard &&
    next.under === edges.under &&
    next.over === edges.over
  ) {
    stand();
    return;
  }
  edges = next;
  changed = performance.now();
  for (const listener of listeners) listener();
  stand();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  if (!probe) {
    history.scrollRestoration = 'manual';
    probe = document.createElement('div');
    probe.style.cssText =
      'position:fixed;visibility:hidden;pointer-events:none;padding:env(safe-area-inset-top) 0 env(safe-area-inset-bottom)';
    document.body.append(probe);
    window.visualViewport?.addEventListener('resize', read);
    window.visualViewport?.addEventListener('scroll', read);
    window.addEventListener('resize', read);
    window.addEventListener('scroll', scrolled);
  }
  read();
  return () => {
    listeners.delete(listener);
    if (listeners.size > 0) return;
    window.visualViewport?.removeEventListener('resize', read);
    window.visualViewport?.removeEventListener('scroll', read);
    window.removeEventListener('resize', read);
    window.removeEventListener('scroll', scrolled);
    probe?.remove();
    probe = null;
  };
}

export const useEdges = (): Edges => useSyncExternalStore(subscribe, () => edges);
