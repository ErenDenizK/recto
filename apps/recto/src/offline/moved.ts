/**
 * Brings whoever used the app at `next/` before its first release to the released one (PRC-50).
 * Until then both had one storage, and it is the released app's now, one folder up: their documents
 * are there as they left them, while a build at `next/` starts with a storage of its own.
 *
 * Who came before is told by the page the service worker kept for them then (PF-40), under the
 * prefix the released app has now. In a tab it happens once: whoever comes to `next/` after that
 * means it. An icon made then only ever meant Recto, so it opens the released app every time.
 */
import { STORAGE_PREFIX } from '@pdf-editor/app-core';

/** Set for whoever came before; holds nothing of the person's. */
export const CAME_BEFORE_KEY = `${STORAGE_PREFIX}came-before`;

/** Leaves `base` for the released app when the person has to; `asIcon`: started from an icon. */
export async function goToReleased(
  base: string,
  go: (home: string) => void,
  asIcon = window.matchMedia('(display-mode: standalone)').matches,
): Promise<void> {
  const before = `recto2:app:${base}`;
  const home = new URL(`${base}../`, window.location.href).href;
  const first = (await caches.match(base, { cacheName: before })) !== undefined;
  if (!first && !(asIcon && localStorage.getItem(CAME_BEFORE_KEY) !== null)) return;
  const old = await caches.has(`workbox-precache-v2-${home}`);
  const root = (await navigator.serviceWorker.getRegistrations()).find((one) => one.scope === home);
  // Without a connection it opens only where it is kept already.
  if (!navigator.onLine && (old || !root?.active)) return;
  localStorage.setItem(CAME_BEFORE_KEY, '1');
  await caches.delete(before);
  // Whoever had the old app too would get that, from its worker's own store (PF-43). A tab of it
  // that is open keeps the worker until it closes.
  if (old) await root?.unregister();
  go(home);
}
