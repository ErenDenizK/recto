/**
 * Installing the app from the more menu (DSN-167). A browser that can do it says so once with
 * `beforeinstallprompt`, early in the page's life, so this is listened for from the entry
 * (`main.tsx`); the event is kept and nothing is shown until the person chooses the row, which asks
 * the browser's own question. An installed app, and a browser that cannot, never send it, so there
 * is no row. An iPhone and an iPad send nothing either: there the row says how, in one line.
 */
import { useSyncExternalStore } from 'react';

/** Chromium's event; not in TypeScript's DOM. */
interface InstallPrompt extends Event {
  prompt(): Promise<unknown>;
}

let kept: InstallPrompt | undefined;
const listeners = new Set<() => void>();

function keep(next: InstallPrompt | undefined): void {
  kept = next;
  for (const listener of listeners) listener();
}

window.addEventListener('beforeinstallprompt', (event) => {
  // Without this an Android phone shows a bar of its own.
  event.preventDefault();
  keep(event as InstallPrompt);
});
window.addEventListener('appinstalled', () => keep(undefined));

/** Asks the browser's question. It answers once; after a no the browser sends the event again. */
function ask(): void {
  const event = kept;
  keep(undefined);
  void event?.prompt().catch(() => undefined);
}

/** An iPhone's or iPad's browser, outside the app on the Home Screen. */
export function byHand(
  nav: Pick<Navigator, 'maxTouchPoints'> & { readonly standalone?: boolean } = navigator,
): boolean {
  // Only WebKit's `standalone` says it, and a Mac's Safari has no touch.
  return nav.standalone === false && nav.maxTouchPoints > 1;
}

/** What the menu's Install row does, or undefined for no row; `say` shows how where nothing asks. */
export function useInstall(say: () => void): (() => void) | undefined {
  const event = useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => kept,
  );
  if (event !== undefined) return ask;
  return byHand() ? say : undefined;
}
