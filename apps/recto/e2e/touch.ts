/**
 * Fingers that press, move and lift. Playwright has a tap for every engine and nothing more: a
 * finger that moves goes through Chromium's protocol, where the browser itself scrolls and pinches
 * with it too. In the other engines the page is handed the pointer events such fingers would give
 * it, so what the app does with them is tested there, and what the browser does by itself (a
 * scroll, taking the pointer away for one) is not: a test of that says it runs in Chromium only.
 */
import type { Page } from '@playwright/test';

/** Why a test runs in Chromium only when the browser's own answer to a finger is what it tests. */
export const NATIVE_TOUCH =
  'The browser scrolls under a finger only through the CDP (Input.dispatchTouchEvent).';
/** And when it needs a stylus. */
export const STYLUS = 'A stylus exists only through the CDP (Input.dispatchMouseEvent).';

export interface TouchPoint {
  readonly x: number;
  readonly y: number;
  /** Which finger; the first one is 0 where it is left out. */
  readonly id?: number;
}

/** Sends every finger on the glass now: a finger left out of a `touchEnd` has been lifted. */
export type Touch = (
  type: 'touchStart' | 'touchMove' | 'touchEnd',
  points: readonly TouchPoint[],
) => Promise<void>;

export async function touches(page: Page): Promise<Touch> {
  if (page.context().browser()?.browserType().name() !== 'chromium') return handedTo(page);
  const cdp = await page.context().newCDPSession(page);
  return async (type, points) => {
    await cdp.send('Input.dispatchTouchEvent', { type, touchPoints: [...points] });
  };
}

interface Down extends Required<TouchPoint> {
  /** Where its events go: what it pressed, or what has taken it since. */
  target: Element;
}
type Fingered = Window & { fingers?: Map<number, Down> };

function handedTo(page: Page): Touch {
  return (type, points) =>
    page.evaluate(
      async ({ type, points }) => {
        const own = window as Fingered;
        // Numbers no real pointer has.
        const FIRST = 9000;
        if (own.fingers === undefined) {
          const down = (own.fingers = new Map<number, Down>());
          const proto = Element.prototype;
          // eslint-disable-next-line @typescript-eslint/unbound-method -- called on their own elements below
          const { setPointerCapture, releasePointerCapture, hasPointerCapture } = proto;
          proto.setPointerCapture = function (id) {
            const finger = down.get(id - FIRST);
            if (finger) finger.target = this;
            else setPointerCapture.call(this, id);
          };
          proto.releasePointerCapture = function (id) {
            if (!down.has(id - FIRST)) releasePointerCapture.call(this, id);
          };
          proto.hasPointerCapture = function (id) {
            const finger = down.get(id - FIRST);
            return finger ? finger.target === this : hasPointerCapture.call(this, id);
          };
        }
        const { fingers } = own;
        const send = (type: string, { x, y, id, target }: Down, pressed: boolean) =>
          target.dispatchEvent(
            new PointerEvent(type, {
              pointerId: FIRST + id,
              pointerType: 'touch',
              isPrimary: id === Math.min(...fingers.keys()),
              clientX: x,
              clientY: y,
              button: type === 'pointermove' ? -1 : 0,
              buttons: pressed ? 1 : 0,
              pressure: pressed ? 0.5 : 0,
              width: 10,
              height: 10,
              bubbles: true,
              cancelable: true,
              composed: true,
            }),
          );
        const now = new Map(points.map(({ x, y, id }, i) => [id ?? i, { x, y }]));
        for (const [id, at] of now) {
          const was = fingers.get(id);
          if (was === undefined) {
            const target = document.elementFromPoint(at.x, at.y) ?? document.documentElement;
            const down = { ...at, id, target };
            fingers.set(id, down);
            send('pointerdown', down, true);
          } else if (was.x !== at.x || was.y !== at.y) {
            Object.assign(was, at);
            send('pointermove', was, true);
          }
        }
        for (const [id, finger] of [...fingers]) {
          if (type !== 'touchEnd' || now.has(id)) continue;
          send('pointerup', finger, false);
          fingers.delete(id);
        }
        // A browser gives a finger's moves once a frame.
        await new Promise(requestAnimationFrame);
      },
      { type, points },
    );
}
