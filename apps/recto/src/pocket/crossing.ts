/**
 * From the home page into a document and back (DSN-141): one goes nearer to the sheet that was
 * pressed, which fades as the document comes, and going home is the same way back. The home page
 * stands until the document has a page to show, so nothing blank ever comes in. Returns what ends
 * it early.
 */
import { whenPainted } from '../reader';
import { comeIn, FLY, goOut } from './motion';

/** The home page as it goes by, and the document as it comes. */
const NEAR = 'scale(1.12)';
const FAR = 'scale(.94)';
const OUT_MS = 260;
/** The home page stands this long at most for a page still being drawn. */
const PATIENCE_MS = 900;

export function cross(
  home: HTMLElement,
  layer: HTMLElement | null,
  reading: boolean,
  first: boolean,
  /** The document is on its way in: the bar and the sky are its own now. */
  onArrive: () => void,
): (() => void) | undefined {
  if (!reading) {
    home.style.visibility = '';
    comeIn(home, first ? { opacity: 0 } : { opacity: 0, transform: NEAR }, FLY);
    return undefined;
  }
  if (first) {
    // Brought back to the document it was left in: the home page was never there.
    home.style.visibility = 'hidden';
    onArrive();
    return undefined;
  }
  if (layer) layer.style.opacity = '0';
  let out: Animation | undefined;
  const stop = whenPainted(layer ?? home, undefined, PATIENCE_MS, () => {
    const sheet =
      home.querySelector('[aria-busy] [data-paper]') ?? home.querySelector('[data-paper]');
    const box = sheet?.getBoundingClientRect();
    if (box) {
      home.style.transformOrigin = `${box.x + box.width / 2}px ${box.y + box.height / 2}px`;
    }
    const leaving = goOut(home, { transform: NEAR }, OUT_MS);
    out = leaving;
    if (layer) {
      layer.style.opacity = '';
      comeIn(layer, { opacity: 0, transform: FAR }, FLY);
    }
    leaving.finished.then(
      () => {
        home.style.visibility = 'hidden';
        leaving.cancel();
      },
      () => undefined,
    );
    onArrive();
  });
  return () => {
    stop();
    out?.cancel();
  };
}
