// The highlighter's straight line along a line of text (DSN-115).
import { describe, expect, test } from 'vitest';

import { HighlightLine, JUDGE_AFTER_PT, LEAVE_PT, LEVEL_MAX_DEG } from './straighten';

/** Feeds `points` to a line pressed at (100, 100) at `scale` CSS px a point. */
function drawn(points: readonly (readonly [number, number])[], scale = 1): HighlightLine {
  const line = new HighlightLine({ x: 100, y: 100 }, scale);
  for (const [x, y] of points) line.add({ x, y });
  return line;
}

const along = (deg: number, length: number): [number, number] => [
  100 + length * Math.cos((deg * Math.PI) / 180),
  100 + length * Math.sin((deg * Math.PI) / 180),
];

describe('the highlighter', () => {
  test('a roughly level start is a straight line at the press’s height', () => {
    const line = drawn([along(LEVEL_MAX_DEG - 2, 20), [160, 106], [240, 95]]);
    expect(line.straight).toBe(true);
    expect(line.line()).toEqual([
      { x: 100, y: 100 },
      { x: 240, y: 100 },
    ]);
  });

  test('a steep start is free from the start, for good', () => {
    const line = drawn([along(LEVEL_MAX_DEG + 5, 20), [200, 102]]);
    expect(line.straight).toBe(false);
    expect(line.free).toBe(true);
  });

  test('the direction is judged only once the hand has gone far enough', () => {
    const line = drawn([[100, 100 + JUDGE_AFTER_PT - 1]]);
    expect(line.straight).toBe(false);
    expect(line.free).toBe(false);
    line.add({ x: 100 + JUDGE_AFTER_PT * 3, y: 100 + JUDGE_AFTER_PT - 1 });
    expect(line.straight).toBe(true);
  });

  test('a wobble within the line keeps it; leaving it frees the stroke for good', () => {
    const line = drawn([
      [130, 100],
      [160, 100 + LEAVE_PT - 1],
    ]);
    expect(line.straight).toBe(true);
    line.add({ x: 190, y: 100 + LEAVE_PT + 1 });
    expect(line.free).toBe(true);
    line.add({ x: 220, y: 100 });
    expect(line.straight).toBe(false);
  });

  test('the thresholds are in points, whatever the zoom', () => {
    // At 200 %, 12 pt is 24 CSS px: 20 px off the line is still on it.
    const line = drawn(
      [
        [140, 100],
        [180, 120],
      ],
      2,
    );
    expect(line.straight).toBe(true);
    line.add({ x: 200, y: 100 + LEAVE_PT * 2 + 1 });
    expect(line.free).toBe(true);
  });
});
