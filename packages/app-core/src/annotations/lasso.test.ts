// What a lasso takes (DSN-131).
import type { Annotation } from '@pdf-editor/engine';
import { describe, expect, test } from 'vitest';

import { lassoed, pointInPolygon, segmentsIntersect } from './lasso';

const base = { pageIndex: 0, color: '#1A1A1A', strokeWidth: 2 } as const;
const rect = (x: number, y: number, width: number, height: number) => ({ x, y, width, height });
const loop = (x: number, y: number, w: number, h: number) => [
  { x, y },
  { x: x + w, y },
  { x: x + w, y: y + h },
  { x, y: y + h },
];

const stroke = {
  ...base,
  id: 'stroke',
  kind: 'ink',
  rect: rect(100, 100, 100, 1),
  paths: [
    [
      { x: 100, y: 100 },
      { x: 200, y: 100 },
    ],
  ],
} as Annotation;
const box = { ...base, id: 'box', kind: 'square', rect: rect(300, 100, 200, 200) } as Annotation;
const oval = { ...base, id: 'oval', kind: 'circle', rect: rect(100, 400, 100, 100) } as Annotation;
const line = {
  ...base,
  id: 'line',
  kind: 'line',
  rect: rect(300, 400, 100, 100),
  vertices: [
    { x: 300, y: 400 },
    { x: 400, y: 500 },
  ],
} as Annotation;
const text = {
  id: 'text',
  kind: 'free-text',
  pageIndex: 0,
  rect: rect(100, 600, 200, 40),
  text: 'Words',
  fontSize: 14,
} as Annotation;
const all = [stroke, box, oval, line, text];
const taken = (polygon: { x: number; y: number }[]) => lassoed(all, polygon).map((a) => a.id);

describe('the lasso', () => {
  test('takes what it goes round, in the page order', () => {
    expect(taken(loop(50, 50, 500, 700))).toEqual(['stroke', 'box', 'oval', 'line', 'text']);
    expect(taken(loop(90, 90, 120, 20))).toEqual(['stroke']);
  });

  test('takes what its edge crosses, even with no point of it inside', () => {
    expect(taken(loop(140, 90, 20, 20))).toEqual(['stroke']);
    expect(taken(loop(340, 430, 20, 40))).toEqual(['line']);
  });

  test('leaves an empty outline it is drawn within, and the paper a slanted line spans', () => {
    expect(taken(loop(350, 150, 50, 50))).toEqual([]);
    expect(taken(loop(302, 480, 15, 15))).toEqual([]);
    // The corner of an ellipse's box is not the ellipse.
    expect(taken(loop(100, 400, 8, 8))).toEqual([]);
  });

  test('takes a text it is drawn within', () => {
    expect(taken(loop(150, 610, 20, 10))).toEqual(['text']);
  });

  test('takes a text mark by its rows', () => {
    const mark = {
      id: 'mark',
      kind: 'underline',
      pageIndex: 0,
      rect: rect(0, 0, 200, 40),
      quads: [rect(100, 20, 100, 20), rect(0, 0, 50, 20)],
    } as Annotation;
    expect(lassoed([mark], loop(120, 25, 10, 5))).toEqual([mark]);
    expect(lassoed([mark], loop(40, 5, 40, 5))).toEqual([mark]);
    expect(lassoed([mark], loop(120, 2, 20, 10))).toEqual([]);
  });

  test('takes nothing from fewer than three points', () => {
    expect(lassoed(all, [{ x: 150, y: 100 }])).toEqual([]);
  });
});

test('a point is in a polygon by the even-odd rule', () => {
  expect(pointInPolygon({ x: 5, y: 5 }, loop(0, 0, 10, 10))).toBe(true);
  expect(pointInPolygon({ x: 15, y: 5 }, loop(0, 0, 10, 10))).toBe(false);
});

test('segments meet by crossing, touching or overlapping', () => {
  const p = (x: number, y: number) => ({ x, y });
  expect(segmentsIntersect(p(0, 0), p(10, 10), p(0, 10), p(10, 0))).toBe(true);
  expect(segmentsIntersect(p(0, 0), p(10, 0), p(5, 0), p(5, 5))).toBe(true);
  expect(segmentsIntersect(p(0, 0), p(10, 0), p(5, 0), p(15, 0))).toBe(true);
  expect(segmentsIntersect(p(0, 0), p(10, 0), p(0, 1), p(10, 1))).toBe(false);
});
