import { expect, test } from 'vitest';

import type { Box } from '../../reader/layout';
import { reach } from './reach';

const box = (left: number, top: number, width: number, height: number): Box => ({
  left,
  top,
  width,
  height,
});
/** The press areas themselves. */
const areas = (boxes: readonly Box[]) =>
  reach(boxes).map((by, i) => {
    const { left, top, width, height } = boxes[i] as Box;
    return [left - by.left, top - by.top, left + width + by.right, top + height + by.bottom];
  });

test('one alone grows evenly to what a finger wants, and one that is as large does not', () => {
  expect(areas([box(100, 100, 14, 14)])).toEqual([[85, 85, 129, 129]]);
  expect(areas([box(100, 100, 200, 13)])).toEqual([[100, 84.5, 300, 128.5]]);
  expect(areas([box(100, 100, 200, 60)])).toEqual([[100, 100, 300, 160]]);
});

test('two close rows share the gap between them', () => {
  expect(areas([box(100, 100, 200, 14), box(100, 120, 200, 14)])).toEqual([
    [100, 85, 300, 117],
    [100, 117, 300, 149],
  ]);
});

test('two boxes side by side share theirs, and one far away takes nothing', () => {
  expect(areas([box(100, 100, 10, 10), box(116, 100, 10, 10), box(300, 100, 10, 10)])).toEqual([
    [83, 83, 113, 127],
    [113, 83, 143, 127],
    [283, 83, 327, 127],
  ]);
});

test('two at a corner of each other do not meet', () => {
  const [a = [], b = []] = areas([box(100, 100, 10, 10), box(114, 120, 10, 10)]);
  expect(a[3]).toBeLessThanOrEqual(b[1] as number);
});

test('one inside another does not grow over it', () => {
  expect(areas([box(100, 100, 200, 60), box(110, 110, 10, 10)])).toEqual([
    [100, 100, 300, 160],
    [110, 110, 120, 120],
  ]);
});
