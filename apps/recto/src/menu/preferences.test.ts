// The language and appearance choices are kept under the new app's prefix and forgotten whole.
import { STORAGE_PREFIX } from '@pdf-editor/app-core';
import { afterEach, expect, test } from 'vitest';

import { LOCALE_KEY } from '../i18n';
import {
  APPEARANCE_KEY,
  appearanceChoices,
  forgetPreferences,
  otherLocale,
  setAppearance,
} from './preferences';

afterEach(() => localStorage.clear());

test('an appearance is kept until it is the device’s again', () => {
  expect(APPEARANCE_KEY.startsWith(STORAGE_PREFIX)).toBe(true);
  setAppearance('night');
  expect(localStorage.getItem(APPEARANCE_KEY)).toBe('night');
  setAppearance('system');
  expect(localStorage.getItem(APPEARANCE_KEY)).toBeNull();
});

test('forgetting removes the language and the appearance', () => {
  expect(LOCALE_KEY.startsWith(STORAGE_PREFIX)).toBe(true);
  localStorage.setItem(LOCALE_KEY, 'tr');
  setAppearance('light');
  forgetPreferences();
  expect(localStorage.getItem(LOCALE_KEY)).toBeNull();
  expect(localStorage.getItem(APPEARANCE_KEY)).toBeNull();
});

test('the menu offers the look that does not show, and the device’s while a look is chosen', () => {
  expect(appearanceChoices('system', 'day')).toEqual(['night']);
  expect(appearanceChoices('system', 'night')).toEqual(['light']);
  expect(appearanceChoices('light', 'day')).toEqual(['night', 'system']);
  expect(appearanceChoices('night', 'night')).toEqual(['light', 'system']);
});

test('the menu offers the other language', () => {
  expect(otherLocale('en')).toBe('tr');
  expect(otherLocale('tr')).toBe('en');
});
