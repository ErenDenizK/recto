/**
 * The phone's Back (DSN-141): it closes the innermost thing that is open, one press at a time,
 * and only from the home page with nothing open does it leave Recto. What is open is a pile, the
 * document at its foot; the tab's history has one entry for each thing in it, and says in its
 * `state` only how high the pile stood. The address never changes, so a reload finds the session
 * as it always does.
 *
 * Something closed by the app steps the history back as well, so Back never meets an entry of a
 * thing that is gone. Steps back are answered later (`popstate`), so one is waited for before the
 * next move is made.
 */
import { useEffect, useRef } from 'react';

const KEY = 'recto2:depth';

type Tab = Pick<History, 'state' | 'pushState' | 'replaceState' | 'go'>;

const entry = (depth: number) => ({ [KEY]: depth });

function depthOf(tab: Tab): number | undefined {
  const state: unknown = tab.state;
  if (typeof state !== 'object' || state === null) return undefined;
  const depth = (state as Record<string, unknown>)[KEY];
  return typeof depth === 'number' ? depth : undefined;
}

export class Pile {
  /** How high the pile stands. */
  private wanted = 0;
  /** A step back of ours the browser has not answered yet. */
  private stepping = false;

  constructor(
    private readonly tab: Tab,
    /** The person went back to `depth`: closes what lies over it. */
    private readonly onBack: (depth: number) => void,
    /** The person went forward from an empty pile; answers whether something opened. */
    private readonly onForward: () => boolean,
  ) {
    if (depthOf(tab) === undefined) tab.replaceState(entry(0), '');
  }

  /** The pile now stands `depth` high. */
  set(depth: number): void {
    this.wanted = depth;
    this.follow();
  }

  /** The browser moved through the history (`popstate`). */
  moved(): void {
    const now = depthOf(this.tab) ?? 0;
    if (this.stepping) {
      this.stepping = false;
      this.follow();
    } else if (now < this.wanted) this.onBack(now);
    else if (now > this.wanted && !(this.wanted === 0 && this.onForward())) this.follow();
  }

  private follow(): void {
    if (this.stepping) return;
    let now = depthOf(this.tab) ?? 0;
    if (now > this.wanted) {
      this.stepping = true;
      this.tab.go(this.wanted - now);
      return;
    }
    while (now < this.wanted) {
      now += 1;
      this.tab.pushState(entry(now), '');
    }
  }
}

/**
 * Keeps the history as high as what is open stands; undefined while the launch has not said yet
 * what is.
 */
export function useBack(
  depth: number | undefined,
  onBack: (depth: number) => void,
  onForward: () => boolean,
): void {
  const live = useRef({ onBack, onForward });
  useEffect(() => {
    live.current = { onBack, onForward };
  });
  const pile = useRef<Pile | null>(null);
  useEffect(() => {
    const own = new Pile(
      window.history,
      (to) => live.current.onBack(to),
      () => live.current.onForward(),
    );
    pile.current = own;
    const moved = () => own.moved();
    window.addEventListener('popstate', moved);
    return () => {
      window.removeEventListener('popstate', moved);
      pile.current = null;
    };
  }, []);
  useEffect(() => {
    if (depth !== undefined) pile.current?.set(depth);
  }, [depth]);
}
