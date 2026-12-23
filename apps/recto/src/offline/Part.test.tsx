// A part that does not load is left out and said; the screen round it stays (PF-41).
import { render, screen } from '@testing-library/react';
import { lazy, Suspense } from 'react';
import { expect, test, vi } from 'vitest';

import { didNotLoad, onMissing, sayMissing } from './missing';
import { Part } from './Part';

test('a part that does not load leaves the rest of the screen', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  const Lost = lazy(() => Promise.reject(new TypeError('Failed to fetch')));
  const missing = vi.fn();
  render(
    <main>
      <p>The document</p>
      <Part onMissing={missing}>
        <Suspense>
          <Lost />
        </Suspense>
      </Part>
    </main>,
  );
  await expect.poll(() => missing.mock.calls.length).toBe(1);
  expect(screen.getByText('The document')).toBeTruthy();
});

test('whoever listens hears it, until they stop', () => {
  const heard = vi.fn();
  const stop = onMissing(heard);
  const said = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  const error = new TypeError('Failed to fetch');
  sayMissing(error);
  expect(said).toHaveBeenCalledWith(error);
  stop();
  sayMissing();
  expect(heard).toHaveBeenCalledTimes(1);
});

test('a script or a font that did not come is told from an answer of the engine', () => {
  expect(didNotLoad(new TypeError('Failed to fetch dynamically imported module'))).toBe(true);
  expect(didNotLoad(Object.assign(new Error('Inter'), { code: 'font-load' }))).toBe(true);
  expect(didNotLoad(Object.assign(new Error('stale'), { code: 'internal' }))).toBe(false);
  expect(didNotLoad(undefined)).toBe(false);
});
