/**
 * Edit pressed, slid and lifted (DSN-174): the press opens the tray, the finger goes to a choice
 * without leaving the glass, and the lift takes it. Nobody is told of it; a plain tap opens the tray
 * by itself and a second one chooses. A choice lies where Edit was, so a hand that is quick or not
 * quite still has chosen nothing: a press shorter than it takes to read the tray is a tap wherever
 * it lifts, and a second tap at once in the same place is the first one again.
 *
 * The pressed button leaves the page under the finger, as the tray takes its place, and browsers
 * differ in who hears the rest of the press then: the button that is gone, or the window. Both
 * are listened to. The click that ends the press belongs to whatever lies there by now, so it is
 * kept from it.
 */
import type { MouseEventHandler, PointerEventHandler } from 'react';

import { tick } from '../motion';

interface Dot {
  readonly x: number;
  readonly y: number;
}

/** A finger that went no further than this has not slid, CSS px. */
const STILL = 12;
/** The tray stands and can be read this long after the press. */
const READ_MS = 300;
/** Two taps as near as this in time, from press to press, and in place are one double tap. */
const AGAIN_MS = 450;
const AGAIN = 44;

const slid = ([start, ...rest]: readonly Dot[]): boolean =>
  start !== undefined && rest.some(({ x, y }) => Math.hypot(x - start.x, y - start.y) > STILL);

/**
 * What the end of a press does, by the way the finger went, whether the tray could be read by then
 * and whether it lifted on a choice: that is taken, though it lies where the press began; the tray
 * stays open after a tap; it closes when the finger slid and found nothing.
 */
export function slideEnd(
  path: readonly Dot[],
  read: boolean,
  onChoice: boolean,
): 'open' | 'take' | 'close' {
  if (!read || !slid(path)) return 'open';
  return onChoice ? 'take' : 'close';
}

interface Press extends Dot {
  readonly at: number;
}
/** Whether the press `next` is the second tap of a double tap that began with `first`. */
export const isAgain = (first: Press, next: Press): boolean =>
  next.at - first.at <= AGAIN_MS && Math.hypot(next.x - first.x, next.y - first.y) <= AGAIN;

const choiceAt = ({ x, y }: Dot): HTMLElement | undefined =>
  document.elementFromPoint(x, y)?.closest<HTMLElement>('[data-form="edit"] [data-choice]') ??
  undefined;

const place = ({ clientX, clientY }: { readonly clientX: number; readonly clientY: number }) => ({
  x: clientX,
  y: clientY,
});

const pressOf = (event: PointerEvent): Press => ({ ...place(event), at: event.timeStamp });

/** Keeps the click of the press `first`, and of a double tap's second, from what lies under it. */
function swallowClick(first: Press): void {
  const over = new AbortController();
  const click = (event: MouseEvent) => {
    // A key's has no count, and the one that takes a choice (`up`) is not the browser's.
    if (event.detail === 0 || !event.isTrusted) return;
    event.preventDefault();
    event.stopPropagation();
  };
  const next = (event: PointerEvent) => {
    if (!isAgain(first, pressOf(event))) over.abort();
  };
  window.addEventListener('click', click, { capture: true, signal: over.signal });
  window.addEventListener('pointerdown', next, { capture: true, signal: over.signal });
}

/** What the Edit button does with a press; `onClick` alone is enough for a key or a screen reader. */
export function slideIn(
  onOpen: () => void,
  onClose: () => void,
): {
  readonly onPointerDown: PointerEventHandler<HTMLButtonElement>;
  readonly onClick: MouseEventHandler;
} {
  return {
    onClick: onOpen,
    onPointerDown: (event) => {
      if (!event.isPrimary || event.button !== 0) return;
      const { currentTarget: pressed, pointerId } = event;
      const path = [place(event)];
      let under: HTMLElement | undefined;
      const light = (next: HTMLElement | undefined) => {
        if (next === under) return;
        delete under?.dataset.under;
        under = next;
        if (next === undefined) return;
        next.dataset.under = '';
        tick();
      };
      let read = false;
      const look = () => {
        const now = path.at(-1);
        light(read && now && slid(path) ? choiceAt(now) : undefined);
      };
      const reading = window.setTimeout(() => {
        read = true;
        look();
      }, READ_MS);
      const over = new AbortController();
      const own = (heard: (event: PointerEvent) => void) => (event: Event) => {
        if (event instanceof PointerEvent && event.pointerId === pointerId) heard(event);
      };
      const move = own((event) => {
        path.push(place(event));
        look();
      });
      const up = own((event) => {
        // Heard twice where both hear it, answered once.
        over.abort();
        window.clearTimeout(reading);
        path.push(place(event));
        const choice = event.type === 'pointerup' ? choiceAt(place(event)) : undefined;
        const end = slideEnd(path, read, choice !== undefined);
        light(undefined);
        if (end === 'take') choice?.click();
        else if (end === 'close') onClose();
      });
      for (const target of [pressed, window]) {
        target.addEventListener('pointermove', move, { signal: over.signal });
        target.addEventListener('pointerup', up, { signal: over.signal });
        target.addEventListener('pointercancel', up, { signal: over.signal });
      }
      swallowClick(pressOf(event.nativeEvent));
      onOpen();
    },
  };
}
