import { expect, test } from 'vitest';

import { nearFor } from './sight';

test('letters too small to read bring the page nearer, and no others do', () => {
  expect(nearFor(12, 1)).toBe(1);
  expect(nearFor(5.5, 1)).toBe(2);
  // Near enough already.
  expect(nearFor(7, 1.8)).toBe(1.8);
  expect(nearFor(4, 1)).toBe(2.4);
  // The hand has gone nearer than the app would.
  expect(nearFor(2, 3)).toBe(3);
});
