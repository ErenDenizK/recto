/** The words of a line on one baseline, and the lines of a slanted photo as one text (DSN-193). */
import { expect, it } from 'vitest';

import { onOneBaseline } from './geometry';

const word = (x: number, y: number, width: number, fontSize: number, angle = 0) => ({
  origin: { x, y },
  width,
  fontSize,
  angle,
});

it('gives the words of a line one height and one baseline, and keeps where each stands', () => {
  // "ve" on the baseline, and "yağmur" that reaches under it and over it.
  const [ve, yagmur] = onOneBaseline([word(100, 203, 12, 5), word(120, 200, 40, 12)]);
  expect(ve).toMatchObject({ origin: { x: 100, y: 200 }, width: 12, fontSize: 12 });
  expect(yagmur).toMatchObject({ origin: { x: 120, y: 200 }, width: 40, fontSize: 12 });
  expect(onOneBaseline([word(1, 2, 3, 4)])).toEqual([word(1, 2, 3, 4)]);
});

it('does so along a line that leans or stands', () => {
  for (const angle of [5, 90, 180, 270]) {
    const rad = (angle * Math.PI) / 180;
    const at = (along: number, across: number) => ({
      x: along * Math.cos(rad) - across * Math.sin(rad),
      y: along * Math.sin(rad) + across * Math.cos(rad),
    });
    const line = onOneBaseline([
      { ...word(0, 0, 12, 5, angle), origin: at(100, 3) },
      { ...word(0, 0, 40, 12, angle), origin: at(120, 0) },
    ]);
    for (const [i, along] of [100, 120].entries()) {
      expect(line[i]?.fontSize).toBeCloseTo(12);
      expect(line[i]?.origin.x).toBeCloseTo(at(along, 0).x);
      expect(line[i]?.origin.y).toBeCloseTo(at(along, 0).y);
    }
  }
});
