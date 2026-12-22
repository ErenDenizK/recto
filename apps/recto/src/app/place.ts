/**
 * The browser's Back and Forward between the opening screen and the document (DSN-137). The tab's
 * history has one entry for each of the two, the opening screen under the document: Back from a
 * document goes home, Forward returns to it. An entry says only which of the two it is, in its
 * `state`; the address never changes, so a reload finds the session as it always does. Going home
 * by the app steps back too, so however often a person goes there and back, one more Back leaves
 * Recto, as it did before.
 */
import { useEffect, useRef } from 'react';

type Place = 'home' | 'document';

const KEY = 'recto2:place';

function placeNow(): Place | undefined {
  const state: unknown = history.state;
  if (typeof state !== 'object' || state === null) return undefined;
  const place = (state as Record<string, unknown>)[KEY];
  return place === 'home' || place === 'document' ? place : undefined;
}

const entry = (place: Place) => ({ [KEY]: place });

/**
 * Keeps the history at `place` (undefined: not known yet), and calls `onHome` and `onDocument` as
 * the person goes there by the browser. Each answers whether it goes: when it does not (an editor
 * still asks something, no document is open any more), the history is set back.
 */
export function usePlace(
  place: Place | undefined,
  onHome: () => Promise<boolean>,
  onDocument: () => Promise<boolean>,
): void {
  const live = useRef({ place, onHome, onDocument });
  useEffect(() => {
    live.current = { place, onHome, onDocument };
  });
  useEffect(() => {
    if (place === undefined) return;
    const now = placeNow();
    if (now === undefined) history.replaceState(entry('home'), '');
    if (place === 'document' && now !== 'document') history.pushState(entry('document'), '');
    else if (place === 'home' && now === 'document') history.back();
  }, [place]);
  useEffect(() => {
    const go = () => {
      const now = placeNow();
      const { place, onHome, onDocument } = live.current;
      if (now === undefined || place === undefined || now === place) return;
      if (now === 'home') {
        void onHome().then((goes) => {
          if (!goes) history.pushState(entry('document'), '');
        });
      } else {
        void onDocument().then((goes) => {
          if (!goes) history.back();
        });
      }
    };
    window.addEventListener('popstate', go);
    return () => window.removeEventListener('popstate', go);
  }, []);
}
