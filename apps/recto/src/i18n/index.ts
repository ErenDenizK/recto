// The app's locale and messages: import `m` from here, never from `./paraglide` directly.
import { STORAGE_PREFIX } from '@pdf-editor/app-core';

import { type Locale, overwriteGetLocale } from './paraglide/runtime.js';

export type { Locale } from './paraglide/runtime.js';
export { m } from './paraglide/messages.js';

/** The language chosen in the more menu (DSN-110), kept on this device until forgotten. */
export const LOCALE_KEY = `${STORAGE_PREFIX}locale`;

/** Turkish when the browser's language is Turkish, else English. */
export function browserLocale(language: string): Locale {
  return language.toLowerCase().startsWith('tr') ? 'tr' : 'en';
}

/** The language the person chose, if they chose one; unavailable storage chose none. */
function chosenLocale(): Locale | undefined {
  try {
    const value = globalThis.localStorage?.getItem(LOCALE_KEY);
    return value === 'en' || value === 'tr' ? value : undefined;
  } catch {
    return undefined;
  }
}

const current = chosenLocale() ?? browserLocale(globalThis.navigator?.language ?? '');

// Every `m.*()` call reads this one value, decided once at startup: a new choice reloads.
overwriteGetLocale(() => current);

/** The active locale. */
export function getLocale(): Locale {
  return current;
}
