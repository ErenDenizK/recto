/**
 * The two choices the more menu offers (DSN-110): the language and the appearance. Each is one
 * key in localStorage under `STORAGE_PREFIX`, because a person who chose expects it next time;
 * no key means the device's own (its language, its light or dark). Storage that is unavailable
 * or holds something else reads as no choice. `forgetPreferences` removes both keys.
 *
 * The language is read once at start (`i18n`), so a new language reloads the page: the session
 * brings the open documents back as they were (PF-28), and every string, number and date is
 * set again in the new language at once.
 */
import { STORAGE_PREFIX } from '@pdf-editor/app-core';
import { useSyncExternalStore } from 'react';

import { getLocale, type Locale, LOCALE_KEY } from '../i18n';

/** Light, night, or as the device is. */
export type Appearance = 'light' | 'night' | 'system';

export const APPEARANCE_KEY = `${STORAGE_PREFIX}appearance`;

function readAppearance(): Appearance {
  try {
    const value = globalThis.localStorage?.getItem(APPEARANCE_KEY);
    return value === 'light' || value === 'night' ? value : 'system';
  } catch {
    return 'system';
  }
}

let appearance: Appearance = readAppearance();
const listeners = new Set<() => void>();

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Sets the appearance; `system` removes the key, so the device decides again. */
export function setAppearance(next: Appearance): void {
  appearance = next;
  try {
    if (next === 'system') globalThis.localStorage?.removeItem(APPEARANCE_KEY);
    else globalThis.localStorage?.setItem(APPEARANCE_KEY, next);
  } catch {
    // Not remembered; it still holds for this page.
  }
  for (const listener of listeners) listener();
}

/**
 * The appearances the more menu offers: the look that does not show, and the device's own
 * while a look is chosen. So every one of the three is a row away, none is offered that would
 * change nothing on screen or in storage, and the look shown says which is current.
 */
export function appearanceChoices(chosen: Appearance, shown: 'day' | 'night'): Appearance[] {
  const other = shown === 'night' ? 'light' : 'night';
  return chosen === 'system' ? [other] : [other, 'system'];
}

/** The appearance chosen, re-rendering when it changes. */
export const useAppearance = (): Appearance => useSyncExternalStore(subscribe, () => appearance);

/** The other language: the one the menu offers, named in its own words. */
export function otherLocale(locale: Locale = getLocale()): Locale {
  return locale === 'tr' ? 'en' : 'tr';
}

/** Keeps `locale` as the person's choice and reloads the page in it. */
export function chooseLocale(locale: Locale): void {
  try {
    globalThis.localStorage?.setItem(LOCALE_KEY, locale);
  } catch {
    // Unavailable storage cannot keep a choice; the reload shows the device's language.
    return;
  }
  globalThis.location.reload();
}

/** Removes both choices: the device's language and appearance apply from the next start. */
export function forgetPreferences(): void {
  appearance = 'system';
  try {
    globalThis.localStorage?.removeItem(LOCALE_KEY);
    globalThis.localStorage?.removeItem(APPEARANCE_KEY);
  } catch {
    // Unavailable storage holds nothing of ours.
  }
  for (const listener of listeners) listener();
}
