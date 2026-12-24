/**
 * When the shell's own files do not arrive (DSN-149): a connection lost as the page starts, or a
 * page kept from before a release that asks for files no longer there. The page is loaded once
 * more by itself. That is the second try, and not another `import()`: a module or a style that
 * failed stays failed for the page, and only a fresh page knows a release's new names. If that
 * does not help either it is said, with a button; the page would be blank otherwise.
 */
import { STORAGE_PREFIX } from '@pdf-editor/app-core';

import { m } from './i18n';
import { loadAgain } from './offline/load-again';
import styles from './start.module.css';

/** Set while a start is the second try; the tab's own, and it holds nothing of the person's. */
const AGAIN_KEY = `${STORAGE_PREFIX}start-again`;

/** Loads the page again if this start was the first try; false when it was the second. */
export function startAgain(): boolean {
  // Without a connection the page itself might not come back.
  if (!navigator.onLine) return false;
  try {
    if (sessionStorage.getItem(AGAIN_KEY) !== null) return false;
    sessionStorage.setItem(AGAIN_KEY, '1');
    // Not kept (storage is refused): it would load again without end.
    if (sessionStorage.getItem(AGAIN_KEY) === null) return false;
  } catch {
    return false;
  }
  loadAgain();
  return true;
}

/** The shell is here. */
export function started(): void {
  try {
    sessionStorage.removeItem(AGAIN_KEY);
  } catch {
    // Refused: nothing was kept.
  }
}

/** Says that the app did not load, with a way to try again. */
export function sayNotLoaded(root: HTMLElement): void {
  const box = document.createElement('main');
  box.className = styles.failed ?? '';
  const text = document.createElement('p');
  text.setAttribute('role', 'alert');
  text.textContent = m.start_failed();
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = m.start_reload();
  button.addEventListener('click', loadAgain);
  box.append(text, button);
  root.replaceChildren(box);
}
