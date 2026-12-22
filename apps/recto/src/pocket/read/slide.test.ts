import { expect, test } from 'vitest';

import { slidePage } from './slide';

test('a short document goes by a page for each 26 px, from where the thumb is', () => {
  expect(slidePage(195, 195, 1, 5, 390)).toBe(1);
  expect(slidePage(195 + 26, 195, 1, 5, 390)).toBe(2);
  expect(slidePage(195 + 80, 195, 1, 5, 390)).toBe(4);
  expect(slidePage(195 - 300, 195, 1, 5, 390)).toBe(0);
});

test('the first and the last of a long document are both in reach', () => {
  expect(slidePage(370, 210, 40, 300, 390)).toBe(299);
  expect(slidePage(20, 210, 40, 300, 390)).toBe(0);
  expect(slidePage(390, 210, 299, 300, 390)).toBe(299);
});
