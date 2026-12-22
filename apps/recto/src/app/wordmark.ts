/** The wordmark's capsule: as long in the reading frame's piece as it is on the opening screen. */
import { capLength } from '../design';
import { m } from '../i18n';

let probe: HTMLSpanElement | null = null;

/** The length of the wordmark's capsule, its letters measured as they are set (`--type-brand`). */
export function wordmarkCap(): number {
  if (!probe) {
    probe = document.createElement('span');
    probe.setAttribute('aria-hidden', 'true');
    probe.style.cssText =
      'position:absolute;left:-9999px;top:0;visibility:hidden;white-space:nowrap;font:var(--type-brand);letter-spacing:var(--type-brand-tracking)';
    document.body.append(probe);
  }
  probe.textContent = m.wordmark();
  return capLength(probe.getBoundingClientRect().width);
}
