/**
 * What goes from the screen fades where it stands: React takes the element away at once, so a copy
 * of it, out of reach of the pointer, the keys and a screen reader, takes its place for `ms`.
 */
import { reducedMotion } from '@pdf-editor/app-core/motion';

import { strip } from '../design/pieces/slide';

/** Called from a layout effect's clean-up: the element is still there. Ends at `scale` of itself. */
export function leaveCopy(el: HTMLElement, ms: number, scale = 1): void {
  const parent = el.parentElement;
  if (!parent?.isConnected) return;
  const { opacity } = getComputedStyle(el);
  const copy = el.cloneNode(true) as HTMLElement;
  strip(copy);
  copy.inert = true;
  copy.setAttribute('aria-hidden', 'true');
  // What was typed is the field's value, which a copy does not take along.
  const typed = el.querySelectorAll('input');
  for (const [i, field] of copy.querySelectorAll('input').entries()) {
    field.value = typed[i]?.value ?? '';
  }
  copy.style.animation = 'none';
  parent.append(copy);
  const moves = scale !== 1 && !reducedMotion();
  copy
    .animate(
      { opacity: [opacity, '0'], ...(moves ? { scale: ['1', String(scale)] } : {}) },
      { duration: ms, easing: 'ease-out', fill: 'forwards' },
    )
    .finished.catch(() => undefined)
    .then(() => copy.remove())
    .catch(() => undefined);
}
