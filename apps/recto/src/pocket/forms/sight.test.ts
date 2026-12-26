import { expect, test } from 'vitest';

import { labelBeside } from './label';
import { nearFor } from './sight';

const at = (now: number, rest = now, fit = Infinity) => ({ now, rest, fit });

test('letters too small to read bring the page nearer, and no others do', () => {
  expect(nearFor(12, at(1))).toBe(1);
  expect(nearFor(5.5, at(1))).toBe(2);
  // Near enough already.
  expect(nearFor(5.5, at(2.1))).toBe(2.1);
  expect(nearFor(4, at(1))).toBe(2.4);
  // The hand has gone nearer than the app would.
  expect(nearFor(2, at(3))).toBe(3);
});

test('the page comes no nearer than the label allows, and never goes back past where it was', () => {
  expect(nearFor(5.5, at(1, 1, 1.6))).toBe(1.6);
  // Too near for this one, from the field before.
  expect(nearFor(5.5, at(2, 1, 1.6))).toBe(1.6);
  expect(nearFor(5.5, at(1, 1, 0.8))).toBe(1);
  expect(nearFor(5.5, at(3, 3, 1.6))).toBe(3);
});

test('a label is the words on the left of a field, in its line', () => {
  const field = { left: 200, top: 100, width: 100, height: 20 };
  const letters = (text: string, left: number, top = 105) =>
    Array.from(text).flatMap((letter, i) =>
      letter === ' ' ? [] : [{ left: left + i * 6, top, width: 5, height: 10 }],
    );
  expect(labelBeside(letters('Your name', 90), field)).toBe(90);
  expect(labelBeside([], field)).toBeUndefined();
  // Over it, under it and on its right.
  const round = [...letters('up', 90, 80), ...letters('low', 90, 130), ...letters('right', 310)];
  expect(labelBeside(round, field)).toBeUndefined();
  // Another field's, further to the left.
  expect(labelBeside([...letters('Name', 20), ...letters('City', 170)], field)).toBe(170);
  // One of several lines beside a tall field.
  expect(labelBeside([...letters('Notes', 60), ...letters('here', 60, 116)], field)).toBe(60);
});
