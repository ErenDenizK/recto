/** The glyphs a text selection covers (`glyphsInRects`), as text marks and the Highlighter read them. */
import type { TextRun } from '@pdf-editor/engine';
import { expect, it } from 'vitest';

import { glyphsInRects, quadsForGlyphs } from './quads';

/** One line of 10 pt glyphs from x = 0, at height y. */
const run = (y: number, count: number) =>
  ({
    glyphs: Array.from({ length: count }, (_, i) => ({
      rect: { x: i * 10, y, width: 10, height: 12 },
    })),
  }) as unknown as TextRun;

it('takes the glyphs whose centre lies in a rect, on every run it covers', () => {
  const runs = [run(100, 4), run(80, 4)];
  // From the middle of the second glyph of the first line to the first of the next.
  const covered = glyphsInRects(runs, [
    { x: 12, y: 100, width: 40, height: 12 },
    { x: 0, y: 80, width: 14, height: 12 },
  ]);
  expect(covered).toEqual([
    { run: 0, glyph: 1 },
    { run: 0, glyph: 2 },
    { run: 0, glyph: 3 },
    { run: 1, glyph: 0 },
  ]);
  expect(quadsForGlyphs(runs, covered)).toEqual([
    { x: 10, y: 100, width: 30, height: 12 },
    { x: 0, y: 80, width: 10, height: 12 },
  ]);
  expect(glyphsInRects(runs, [{ x: 200, y: 0, width: 10, height: 10 }])).toEqual([]);
});
