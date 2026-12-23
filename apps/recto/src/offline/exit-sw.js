/**
 * The way out of the service worker (PF-40). When a release without the worker must go out (a
 * rollback), copy this file to `apps/recto/public/sw.js` in it: a build that only lacks `sw.js`
 * leaves the old worker in place. Each visitor's browser takes this one on the next visit; it
 * deletes what the worker kept at its own address and unregisters. The person's work is not in it.
 */
const { caches, registration, URL } = globalThis;

globalThis.addEventListener('install', () => void globalThis.skipWaiting());
globalThis.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .delete(`recto2:app:${new URL(registration.scope).pathname}`)
      .finally(() => registration.unregister()),
  );
});
