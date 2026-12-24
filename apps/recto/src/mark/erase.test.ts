// What the eraser touches (DSN-115, DSN-164): ink and the text marks made here, nothing else.
import { TEXT_MARK_ID_PREFIX } from '@pdf-editor/app-core/annotations';
import type { Annotation, InkAnnotation, MarkupAnnotation } from '@pdf-editor/engine';
import { describe, expect, test } from 'vitest';

import { reaches } from './erase';

type Path = { x: number; y: number }[];

const ink = (id: string, paths: Path[], strokeWidth = 2): InkAnnotation => ({
  id,
  kind: 'ink',
  pageIndex: 0,
  rect: { x: 0, y: 0, width: 600, height: 800 },
  color: '#1A1A1A',
  paths,
  strokeWidth,
});

const level = (y: number, x0 = 100, x1 = 300): Path => [
  { x: x0, y },
  { x: (x0 + x1) / 2, y },
  { x: x1, y },
];

/** A vertical pass of the eraser at `x`, from y0 to y1, radius `r` (points). */
const pass = (x: number, y0: number, y1: number, r = 6) => ({
  points: [
    { x, y: y0 },
    { x, y: y1 },
  ],
  radius: r,
});

describe('what the eraser reaches', () => {
  test('ink its circle meets, whole or in part', () => {
    const marks: Annotation[] = [ink('a', [level(100)], 4)];
    for (const mode of ['stroke', 'partial'] as const) {
      expect(reaches(marks, pass(200, 90, 110), mode)).toBe(true);
      // Radius 6 plus half of 4: 8 pt reaches.
      expect(reaches(marks, pass(200, 107.5, 120), mode)).toBe(true);
      expect(reaches(marks, pass(200, 108.5, 120), mode)).toBe(false);
    }
  });

  test('a text mark made here whole, not one the file came with, nor bare paper', () => {
    const highlight: MarkupAnnotation = {
      id: 'h',
      kind: 'highlight',
      pageIndex: 0,
      rect: { x: 100, y: 90, width: 200, height: 20 },
      color: '#FFEA00',
      quads: [{ x: 100, y: 90, width: 200, height: 20 }],
    };
    expect(reaches([highlight], pass(200, 90, 110), 'stroke')).toBe(false);
    const own = { ...highlight, id: `${TEXT_MARK_ID_PREFIX}1` };
    for (const kind of ['highlight', 'underline', 'strikeout'] as const) {
      expect(reaches([{ ...own, kind }], pass(200, 90, 110), 'stroke')).toBe(true);
      expect(reaches([{ ...own, kind }], pass(200, 90, 110), 'partial')).toBe(true);
    }
    expect(reaches([], pass(200, 90, 110), 'partial')).toBe(false);
  });
});
