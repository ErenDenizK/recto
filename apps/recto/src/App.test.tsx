// The app opens on its opening screen in the active locale, chosen from the browser's language.
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, test } from 'vitest';

import { App } from './App';
import { fontsReady } from './design';
import { bootEngine } from './engine/boot';
import { browserLocale, getLocale, m } from './i18n';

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
  // The shell suspends until the interface's faces load: the render is awaited through that.
  await act(() => {
    render(<App />);
    return fontsReady();
  });
  // The session is looked at first, which takes a loaded machine more than the usual second.
  const name = { level: 1, name: 'recto' };
  expect(await screen.findByRole('heading', name, { timeout: 10_000 })).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Open a PDF' })).toBeTruthy();
  // Home's two sheets are called by the words on them, in their order (WCAG 2.5.3).
  const plain = (text: string | null) => (text ?? '').toLowerCase().replace(/[,:]/g, '');
  for (const name of ['Your PDF, From this device', 'Open the sample: try everything on it']) {
    const sheet = screen.getByRole('button', { name });
    expect(plain(name)).toContain(plain(sheet.textContent));
  }
});

test('the sample’s sheet is called by its words in Turkish too', () => {
  const tr = { locale: 'tr' } as const;
  expect(m.home_sample_label({}, tr).replace(':', '').toLocaleLowerCase('tr')).toBe(
    `${m.home_sample({}, tr)} ${m.home_sample_hint({}, tr)}`.toLocaleLowerCase('tr'),
  );
});
