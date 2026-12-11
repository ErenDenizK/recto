/**
 * What the window is: its size, whether it is read with a finger (the 44 px circle) or a fine
 * pointer (40 px), and day or night. Night follows the system; `?theme=night` or `?theme=light`
 * in the address sets it, for screenshots and for comparing the two (DSN-105).
 */
import { useLayoutEffect, useState, useSyncExternalStore } from 'react';

import type { Size } from '../design';

function media(query: string) {
  return {
    subscribe: (listener: () => void) => {
      const list = matchMedia(query);
      list.addEventListener('change', listener);
      return () => list.removeEventListener('change', listener);
    },
    matches: () => matchMedia(query).matches,
  };
}

const dark = media('(prefers-color-scheme: dark)');
const coarse = media('(pointer: coarse)');

/** `night` or `light` from the address, if it says. */
function themeParam(): 'night' | 'light' | undefined {
  const value = new URLSearchParams(window.location.search).get('theme');
  return value === 'night' || value === 'light' ? value : undefined;
}

export function useTheme(): 'day' | 'night' {
  const system = useSyncExternalStore(dark.subscribe, dark.matches);
  const asked = themeParam();
  if (asked !== undefined) return asked === 'night' ? 'night' : 'day';
  return system ? 'night' : 'day';
}

/** A coarse primary pointer (a tablet) takes the touch size. */
export function useSize(): Size {
  return useSyncExternalStore(coarse.subscribe, coarse.matches) ? 'touch' : 'pointer';
}

/** The window's inner size in CSS px. */
export function useWindowSize(): { readonly w: number; readonly h: number } {
  const [size, setSize] = useState(() => ({ w: window.innerWidth, h: window.innerHeight }));
  useLayoutEffect(() => {
    const read = () =>
      setSize((was) =>
        was.w === window.innerWidth && was.h === window.innerHeight
          ? was
          : { w: window.innerWidth, h: window.innerHeight },
      );
    read();
    window.addEventListener('resize', read);
    return () => window.removeEventListener('resize', read);
  }, []);
  return size;
}
