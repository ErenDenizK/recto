// The line Print shows while it prepares (DSN-127): the count as pages are ready, Cancel, and its
// way out over the popups' exit (DSN-123) before it is gone.
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, test } from 'vitest';

import { Stage } from '../design';
import { PrintLine } from './PrintLine';
import { beginPrint, endPrint, pagesReady } from './progress';

afterEach(cleanup);

const line = () => document.querySelector<HTMLElement>('[data-print-line]');

test('counts the pages as they are ready, cancels, and leaves over the popups’ way out', async () => {
  render(
    <Stage size="pointer" theme="day" name="print-test" label="print">
      <PrintLine />
    </Stage>,
  );
  expect(line()).toBeNull();

  let signal: AbortSignal | undefined;
  act(() => {
    signal = beginPrint();
  });
  expect(line()?.textContent).toBe('Preparing to print…Cancel');
  expect(screen.getByRole('status').textContent).toBe('Preparing to print…');
  act(() => pagesReady(12, 80));
  expect(line()?.textContent).toBe('Preparing to print…12 / 80Cancel');

  act(() => screen.getByRole('button', { name: 'Cancel' }).click());
  expect(signal?.aborted).toBe(true);

  // Its way out is the popups' one, and it is gone once that has ended.
  const el = line();
  let ended = false;
  const ending = act(() => endPrint().then(() => (ended = true)));
  expect(el?.hasAttribute('data-leaving')).toBe(true);
  expect(el?.getAnimations().map((a) => (a as CSSAnimation).animationName)).toEqual(['pop-out']);
  expect(line()?.textContent).toBe('Preparing to print…12 / 80Cancel');
  await ending;
  expect(ended).toBe(true);
  expect(line()).toBeNull();
});
