/** The longest the page waits for its scripts and styles to answer before it loads again, ms. */
const ASK_MS = 3000;

/**
 * Loads the page again after a part of it did not come (`missing.ts`, `start.ts`), its scripts and
 * styles asked for once more first. Safari keeps one that did not come as failed and gives that
 * failure to the next page too, without asking the server, so the part would not load after the
 * reload either; asked for by hand, it forgets. What did come is in the browser's own cache.
 */
export function loadAgain(): void {
  const parts = document.querySelectorAll<HTMLLinkElement>(
    'link[rel="modulepreload"], link[rel="stylesheet"]',
  );
  const signal = AbortSignal.timeout(ASK_MS);
  void Promise.allSettled(Array.from(parts, ({ href }) => fetch(href, { signal }))).then(() =>
    window.location.reload(),
  );
}
