// What the end of a press on Edit does (DSN-174).
import { expect, test } from 'vitest';

import { slideEnd } from './slide-in';

const start = { x: 200, y: 800 };
const far = { x: 120, y: 700 };

test('a tap leaves the tray open, though a choice lies under it by then', () => {
  expect(slideEnd([start, start], true)).toBe('open');
  expect(slideEnd([start, { x: 208, y: 794 }], false)).toBe('open');
});

test('a slide takes the choice it lifts on, where it began too', () => {
  expect(slideEnd([start, far], true)).toBe('take');
  expect(slideEnd([start, far, start], true)).toBe('take');
});

test('a slide that lifts beside them closes the tray', () => {
  expect(slideEnd([start, far], false)).toBe('close');
  expect(slideEnd([start, far, start], false)).toBe('close');
});
