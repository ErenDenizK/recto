/**
 * Brings whoever used the app at `next/` before its first release to the released one (PRC-50).
 * Until then both had one storage, and it is the released app's now, one folder up: their documents
 * are there as they left them, while a build at `next/` starts with a storage of its own.
 *
 * Who came before is told by the page the service worker kept for them then (PF-40), under the
 * prefix the released app has now, and a tab open since by the session it had. In a tab it happens
 * once: whoever comes to `next/` after that means it. An icon made then only ever meant Recto, so
 * it opens the released app every time; and while the old app's worker still answers there (a tab
 * of it is open and keeps it), who came before is taken past it every time.
 *
 * Only the kept page goes: a tab of the build before may be open and still needs that build's files.
 * The released app's worker lets go of them (`dropMoved`).
 */
import { STORAGE_PREFIX } from '@pdf-editor/app-core';

/** Set for whoever came before; holds nothing of the person's. */
export const CAME_BEFORE_KEY = `${STORAGE_PREFIX}came-before`;
/** Set in each tab this build has started in: a session there is no longer from before. */
export const STARTED_KEY = `${STORAGE_PREFIX}started`;
/** Where the build before kept the tab's session (`TAB_ID_KEY` under the prefix it had). */
export const SESSION_BEFORE_KEY = 'recto2:session:tab:v1';

/** The released app has to answer in this time, or the person stays until the next start. */
const PATIENCE_MS = 5000;

/** How this page came to be. */
interface Start {
  /** From an icon. */
  readonly asIcon: boolean;
  /** The tab had it before: a reload, a step back, a tab the browser brought back. */
  readonly again: boolean;
}

function thisStart(): Start {
  const [entry] = performance.getEntriesByType('navigation') as PerformanceNavigationTiming[];
  return {
    asIcon: window.matchMedia('(display-mode: standalone)').matches,
    again: entry !== undefined && entry.type !== 'navigate',
  };
}

/** Leaves `base` for the released app when the person has to. */
export async function goToReleased(
  base: string,
  go: (home: string) => void,
  { asIcon, again }: Start = thisStart(),
): Promise<void> {
  const before = `recto2:app:${base}`;
  const home = new URL(`${base}../`, window.location.href).href;
  const leftOpen =
    again &&
    sessionStorage.getItem(SESSION_BEFORE_KEY) !== null &&
    sessionStorage.getItem(STARTED_KEY) === null;
  const kept = (await caches.match(base, { cacheName: before })) !== undefined;
  const root = (await navigator.serviceWorker.getRegistrations()).find((one) => one.scope === home);
  const old = await caches.has(`workbox-precache-v2-${home}`);
  const came = localStorage.getItem(CAME_BEFORE_KEY) !== null;
  if (!kept && !leftOpen && !(came && (asIcon || (old && root !== undefined)))) {
    sessionStorage.setItem(STARTED_KEY, '1');
    return;
  }
  // Only what is kept here already opens for sure. Otherwise it is asked for now: the browser may
  // still hold the page that was there before, for some minutes.
  if (old || !root?.active) {
    const signal = AbortSignal.timeout(PATIENCE_MS);
    if (!(await fetch(home, { cache: 'reload', signal })).ok) return;
  }
  localStorage.setItem(CAME_BEFORE_KEY, '1');
  sessionStorage.setItem(STARTED_KEY, '1');
  if (kept) await (await caches.open(before)).delete(base);
  // Whoever had the old app too would get that, from its worker's own store (PF-43). A tab of it
  // that is open keeps the worker until it closes.
  if (old) await root?.unregister();
  go(home);
}
