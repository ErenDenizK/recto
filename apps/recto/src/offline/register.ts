/**
 * Starts the service worker that keeps the app on this device (PF-40), once the first screen has
 * settled and the browser is idle: a first visit pays for none of it. Where there is none (an old
 * browser, a private window) the app works as before, with a connection.
 *
 * The preview slot has none (PRC-43): it serves branches of any age, and one from before the worker
 * would leave the worker of the last in place. One found there goes, with what it kept.
 */
import { STORAGE_PREFIX } from '@pdf-editor/app-core';

import { getLocale } from '../i18n';

/** After the first screen: its engine and its covers come first, and often a first press. */
const SETTLED_MS = 4000;

async function leave(base: string): Promise<void> {
  const { href } = new URL(base, window.location.href);
  // By its own scope: the old app's worker covers this address too, and stays.
  const all = await navigator.serviceWorker.getRegistrations();
  await all.find(({ scope }) => scope === href)?.unregister();
  await caches.delete(`${STORAGE_PREFIX}app:${base}`);
}

export function keepOffline(): void {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return;
  const base = import.meta.env.BASE_URL;
  if (document.documentElement.dataset.slot === 'preview') {
    void leave(base).catch(() => undefined);
    return;
  }
  // What the build has under names that stay: the samples in the person's language, which the worker
  // does not know, and the licences (DSN-167).
  const named = [
    `sample/recto-sample-${getLocale()}.pdf`,
    `sample/cover-${getLocale()}.webp`,
    'licenses.txt',
  ].map((name) => new URL(base + name, window.location.href).href);
  const start = async () => {
    await navigator.serviceWorker.register(`${base}sw.js`, { scope: base });
    const { active } = await navigator.serviceWorker.ready;
    active?.postMessage(named);
  };
  const run = () => void start().catch(() => undefined);
  window.setTimeout(() => {
    // Safari has no idle callback.
    if (typeof requestIdleCallback === 'function') requestIdleCallback(run, { timeout: 5000 });
    else run();
  }, SETTLED_MS);
}
