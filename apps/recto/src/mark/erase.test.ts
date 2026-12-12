// What the eraser touches (DSN-115): whole ink strokes, and nothing else.
import type { Annotation, InkAnnotation, MarkupAnnotation } from '@pdf-editor/engine';
import { describe, expect, test } from 'vitest';

import { eraseKey, eraserDiameter } from './erase';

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

describe('the eraser', () => {
  test('a pass over a stroke takes the whole stroke', () => {
    const marks: Annotation[] = [ink('a', [level(100)]), ink('b', [level(300)])];
    expect(eraseKey(marks, pass(200, 90, 110))).toBe('a:0');
    expect(eraseKey(marks, pass(200, 90, 310))).toBe('a:0 b:0');
  });

  test('a stroke is taken when the eraser comes within half its width of its line', () => {
    const marks = [ink('a', [level(100)], 4)];
    // Radius 6 plus half of 4: 8 pt reaches.
    expect(eraseKey(marks, pass(200, 107.5, 120))).toBe('a:0');
    expect(eraseKey(marks, pass(200, 108.5, 120))).toBeNull();
  });

  test('of an ink with several strokes, only the stroke touched goes', () => {
    const marks = [ink('a', [level(100), level(300)])];
    expect(eraseKey(marks, pass(200, 90, 110))).toBe('a:1');
  });

  test('bare paper and marks that are not ink are left alone', () => {
    const highlight: MarkupAnnotation = {
      id: 'h',
      kind: 'highlight',
      pageIndex: 0,
      rect: { x: 100, y: 90, width: 200, height: 20 },
      color: '#FFEA00',
      quads: [{ x: 100, y: 90, width: 200, height: 20 }],
    };
    const marks: Annotation[] = [highlight, ink('a', [level(100)])];
    expect(eraseKey(marks, pass(500, 0, 800))).toBeNull();
    expect(eraseKey([highlight], pass(200, 80, 120))).toBeNull();
    expect(eraseKey(marks, pass(200, 80, 120))).toBe('a:0');
  });

  test('a fingertip erases wider than a tip', () => {
    expect(eraserDiameter('touch')).toBeGreaterThan(eraserDiameter('pen'));
    expect(eraserDiameter('mouse')).toBe(eraserDiameter('pen'));
  });
});
