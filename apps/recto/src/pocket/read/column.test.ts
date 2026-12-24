import { expect, test } from 'vitest';

import { nearFor } from './column';

test('a column is brought edge to edge, 12 px from both sides of the screen', () => {
  const { times, middle } = nearFor(0.1, 0.9, 390);
  expect(times * 0.8 * 390).toBeCloseTo(390 - 24);
  expect(middle).toBeCloseTo(0.5);
});

test('a narrow column comes no nearer than 2.4 screens; a full page stays as it is', () => {
  expect(nearFor(0.1, 0.3, 390).times).toBe(2.4);
  expect(nearFor(0, 1, 390).times).toBe(1);
});
