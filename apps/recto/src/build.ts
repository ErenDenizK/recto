// Build identity (ADR-0017 §6): which build a page came from, so a report such as "it looks
// wrong" can be tied to one commit. vite.config.ts injects the same values as `define`
// constants and writes `BUILD_STAMP` into `<html data-build>` at build time, so the stamp is
// in the page even when the app's script fails to run. The more menu's last line shows it
// to a reader (DSN-121).
import type { Locale } from './i18n';

/** The build's version, short commit SHA and ISO 8601 build time. */
export const BUILD = {
  version: __APP_VERSION__,
  commit: __APP_COMMIT__,
  date: __BUILD_DATE__,
} as const;

/**
 * Opens the licences of what this build holds (`licenses.txt`, PRC-49) in a new tab, from the more
 * menu (DSN-167). The service worker keeps the file, so it opens without a connection too.
 */
export function openLicences(): void {
  window.open(`${import.meta.env.BASE_URL}licenses.txt`, '_blank', 'noopener');
}

/** "<short sha> <build time>", the value of `<html data-build>`. */
export const BUILD_STAMP = `${__APP_COMMIT__} ${__BUILD_DATE__}`;

/**
 * The more menu's build line (DSN-121): "3faef1d · 12 Ara 14:05", the short commit and the build
 * time in the reader's language and time zone.
 */
export function buildLine(
  locale: Locale,
  { commit, date }: { commit: string; date: string } = BUILD,
): string {
  const time = new Intl.DateTimeFormat(locale, {
    day: 'numeric',
    month: 'short',
    hour: 'numeric',
    minute: '2-digit',
  });
  return `${commit} · ${time.format(new Date(date))}`;
}
