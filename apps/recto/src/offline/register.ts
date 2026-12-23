/**
 * Starts the service worker that keeps the app on this device (PF-40), once the first screen has
 * settled and the browser is idle: a first visit pays for none of it. Where there is none (an old
 * browser, a private window) the app works as before, with a connection.
 */
import { getLocale } from '../i18n';

/** After the first screen: its engine and its covers come first, and often a first press. */
const SETTLED_MS = 4000;

export function keepOffline(): void {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return;
  const base = import.meta.env.BASE_URL;
  const sample = [`recto-sample-${getLocale()}.pdf`, `cover-${getLocale()}.webp`].map(
    (name) => new URL(`${base}sample/${name}`, window.location.href).href,
  );
  const start = async () => {
    await navigator.serviceWorker.register(`${base}sw.js`, { scope: base });
    const { active } = await navigator.serviceWorker.ready;
    // The worker does not know the person's language.
    active?.postMessage(sample);
  };
  const run = () => void start().catch(() => undefined);
  window.setTimeout(() => {
    // Safari has no idle callback.
    if (typeof requestIdleCallback === 'function') requestIdleCallback(run, { timeout: 5000 });
    else run();
  }, SETTLED_MS);
}
