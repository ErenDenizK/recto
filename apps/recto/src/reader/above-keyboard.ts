/** Room kept between a field and the keyboard, CSS px. */
const KEYBOARD_GAP = 16;

/**
 * Keeps `el`, a field on a page, clear of the on-screen keyboard while it comes up, where the
 * browser says how much of the window that leaves (`visualViewport`). Until the returned function.
 */
export function keepAboveKeyboard(el: HTMLElement): () => void {
  const viewport = window.visualViewport;
  if (!viewport) return () => undefined;
  const keep = () => {
    const r = el.getBoundingClientRect();
    const bottom = viewport.offsetTop + viewport.height - KEYBOARD_GAP;
    if (r.bottom <= bottom) return;
    el.closest<HTMLElement>('[data-reader-viewport]')?.scrollBy({ top: r.bottom - bottom });
  };
  keep();
  viewport.addEventListener('resize', keep);
  return () => viewport.removeEventListener('resize', keep);
}
