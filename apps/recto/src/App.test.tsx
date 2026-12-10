// The app opens on its opening screen in the active locale, chosen from the browser's language.
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, test } from 'vitest';

import { App } from './App';
import { bootEngine } from './engine/boot';
import { browserLocale, getLocale } from './i18n';

afterEach(cleanup);

test('Turkish browsers get Turkish, every other language English', () => {
  expect(browserLocale('tr')).toBe('tr');
  expect(browserLocale('tr-TR')).toBe('tr');
  expect(browserLocale('en-GB')).toBe('en');
  expect(browserLocale('de-DE')).toBe('en');
  expect(browserLocale('')).toBe('en');
});

test('the app opens on its name and its one main action, in the active locale', async () => {
  // vitest.config.ts runs the browser in en-US.
  expect(getLocale()).toBe('en');
  bootEngine();
  render(<App />);
  expect(await screen.findByRole('heading', { level: 1, name: 'recto' })).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Open a PDF' })).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Open the sample' })).toBeTruthy();
});
