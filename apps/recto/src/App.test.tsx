// The app renders its line in the active locale, chosen from the browser's language.
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, test } from 'vitest';

import { App } from './App';
import { browserLocale, getLocale } from './i18n';

afterEach(cleanup);

test('Turkish browsers get Turkish, every other language English', () => {
  expect(browserLocale('tr')).toBe('tr');
  expect(browserLocale('tr-TR')).toBe('tr');
  expect(browserLocale('en-GB')).toBe('en');
  expect(browserLocale('de-DE')).toBe('en');
  expect(browserLocale('')).toBe('en');
});

test('the app shows its name and the line in the active locale', () => {
  // vitest.config.ts runs the browser in en-US.
  expect(getLocale()).toBe('en');
  render(<App />);
  expect(screen.getByRole('heading', { level: 1, name: 'recto' })).toBeTruthy();
  expect(screen.getByText('The new Recto is being built here.')).toBeTruthy();
});
