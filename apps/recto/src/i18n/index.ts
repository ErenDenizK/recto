// The app's locale and messages: import `m` from here, never from `./paraglide` directly.
import { type Locale, overwriteGetLocale } from './paraglide/runtime.js';

export type { Locale } from './paraglide/runtime.js';
export { m } from './paraglide/messages.js';

/** Turkish when the browser's language is Turkish, else English. */
export function browserLocale(language: string): Locale {
  return language.toLowerCase().startsWith('tr') ? 'tr' : 'en';
}

const current = browserLocale(globalThis.navigator?.language ?? '');

// Every `m.*()` call reads this one value, decided once at startup.
overwriteGetLocale(() => current);

/** The active locale. */
export function getLocale(): Locale {
  return current;
}
