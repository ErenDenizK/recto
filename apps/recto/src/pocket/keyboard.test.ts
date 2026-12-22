import { expect, test } from 'vitest';

import { keyboardOver } from './keyboard';

const view = (height: number, offsetTop = 0, scale = 1) => ({ height, offsetTop, scale });

test('the keyboard is what the visual viewport loses at the bottom', () => {
  expect(keyboardOver(844, view(544))).toBe(300);
  // Safari pushed the page up by 120 to show the field: that much of the page is in sight.
  expect(keyboardOver(844, view(544, 120))).toBe(180);
});

test('a browser bar and a zoomed page are no keyboard', () => {
  expect(keyboardOver(844, view(788))).toBe(0);
  expect(keyboardOver(844, view(422, 0, 2))).toBe(0);
});
