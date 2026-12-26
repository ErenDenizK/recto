/**
 * The way back (DSN-146): one line that says what was removed and offers Undo for `OFFER_MS`. Two
 * things are offered it, a file taken off the opening screen and pages deleted, because their
 * other way back is none or out of sight; nothing the eye already sees done is said. A third is
 * text left where it runs into what is below (DSN-157): that it does is news.
 *
 * One at a time: a new offer ends the one before it. The clock stands still while the pointer is
 * on the line, while the focus is in it, while a question covers it and while the tab is hidden,
 * so it never runs out unseen or under the hand. An offer ends once, by its undo or by its `end` (the time, the close button,
 * a swipe, whatever makes it untrue), which is when what was removed goes for good.
 */
export const OFFER_MS = 5000;

export interface Offer {
  /** What was done: "3 pages deleted". */
  readonly text: string;
  /** The way back, where there is one: without it the line only says what was done. */
  readonly undo?: () => void;
  /** It ended without its undo. */
  readonly end: () => void;
}

/** What holds the clock still. */
type Hold = 'pointer' | 'focus' | 'hidden' | 'covered';

let current: Offer | undefined;
let left = 0;
let since = 0;
let timer: ReturnType<typeof setTimeout> | undefined;
const holds = new Set<Hold>();
const listeners = new Set<() => void>();

function stop(): void {
  if (timer === undefined) return;
  clearTimeout(timer);
  timer = undefined;
  left -= Date.now() - since;
}

function run(): void {
  if (current === undefined || timer !== undefined || holds.size > 0) return;
  since = Date.now();
  timer = setTimeout(offers.end, left);
}

const seen = () => (document.hidden ? offers.hold('hidden') : offers.free('hidden'));

/** Takes the offer off the screen; returns it for its last word. */
function take(): Offer | undefined {
  const taken = current;
  if (taken === undefined) return undefined;
  stop();
  current = undefined;
  holds.clear();
  document.removeEventListener('visibilitychange', seen);
  for (const listener of listeners) listener();
  return taken;
}

export const offers = {
  get: (): Offer | undefined => current,
  make(offer: Offer): void {
    offers.end();
    current = offer;
    left = OFFER_MS;
    document.addEventListener('visibilitychange', seen);
    if (document.hidden) holds.add('hidden');
    run();
    for (const listener of listeners) listener();
  },
  /** One without a way back stays until it ends. */
  undo: (): void => (current?.undo === undefined ? undefined : take()?.undo?.()),
  end: (): void => take()?.end(),
  hold(why: Hold): void {
    if (current === undefined) return;
    holds.add(why);
    stop();
  },
  free(why: Hold): void {
    holds.delete(why);
    run();
  },
  subscribe: (listener: () => void): (() => void) => {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
};
