// Build identity (ADR-0017 §6): which build a page came from, so a report such as "it looks
// wrong" can be tied to one commit. vite.config.ts injects the same values as `define`
// constants and writes `BUILD_STAMP` into `<html data-build>` at build time, so the stamp is
// in the page even when the app's script fails to run.

/** The build's version, short commit SHA and ISO 8601 build time. */
export const BUILD = {
  version: __APP_VERSION__,
  commit: __APP_COMMIT__,
  date: __BUILD_DATE__,
} as const;

/** "<short sha> <build time>", the value of `<html data-build>`. */
export const BUILD_STAMP = `${__APP_COMMIT__} ${__BUILD_DATE__}`;
