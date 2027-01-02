// What the end of a press on Edit does, and which press after it is still the same tap (DSN-174).
import { expect, test } from 'vitest';

import { isAgain, slideEnd } from './slide-in';

const start = { x: 200, y: 800 };
const far = { x: 120, y: 700 };

test('a tap leaves the tray open, though a choice lies under it by then', () => {
  expect(slideEnd([start, start], true, true)).toBe('open');
  expect(slideEnd([start, { x: 208, y: 794 }], true, false)).toBe('open');
});

test('a press that ends before the tray can be read is a tap, however untidy', () => {
  expect(slideEnd([start, { x: 200, y: 780 }], false, true)).toBe('open');
  expect(slideEnd([start, far], false, true)).toBe('open');
  expect(slideEnd([start, far], false, false)).toBe('open');
});

test('a slide takes the choice it lifts on, where it began too', () => {
  expect(slideEnd([start, far], true, true)).toBe('take');
  expect(slideEnd([start, far, start], true, true)).toBe('take');
});

test('a slide that lifts beside them closes the tray', () => {
  expect(slideEnd([start, far], true, false)).toBe('close');
  expect(slideEnd([start, far, start], true, false)).toBe('close');
});

test('a second tap at once in the same place is the first one again', () => {
  const first = { ...start, at: 1000 };
  expect(isAgain(first, { x: 210, y: 790, at: 1140 })).toBe(true);
  expect(isAgain(first, { ...start, at: 1400 })).toBe(true);
  // A choice elsewhere is meant, however soon it is pressed; so is this one, once it was read.
  expect(isAgain(first, { ...far, at: 1140 })).toBe(false);
  expect(isAgain(first, { ...start, at: 1600 })).toBe(false);
});
