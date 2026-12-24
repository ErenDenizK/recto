// Which mark a tap is on, and how a drag of its box changes it (DSN-116).
import type {
  Annotation,
  InkAnnotation,
  MarkupAnnotation,
  ShapeAnnotation,
  StampAnnotation,
} from '@pdf-editor/engine';
import { describe, expect, it } from 'vitest';

import { markAt, shapeLineAt, transformMark } from './hit';

const ink: InkAnnotation = {
  id: 'ink',
  kind: 'ink',
  pageIndex: 0,
  rect: { x: 0, y: 0, width: 100, height: 4 },
  strokeWidth: 2,
  paths: [
    [
      { x: 2, y: 2 },
      { x: 98, y: 2 },
    ],
  ],
  widths: [[2, 2]],
};
const picture: StampAnnotation = {
  id: 'picture',
  kind: 'stamp',
  pageIndex: 0,
  rect: { x: 40, y: -20, width: 20, height: 40 },
};

const arrow: ShapeAnnotation = {
  id: 'arrow',
  kind: 'line',
  pageIndex: 0,
  rect: { x: -10, y: -10, width: 120, height: 120 },
  strokeWidth: 2,
  vertices: [
    { x: 0, y: 0 },
    { x: 100, y: 100 },
  ],
  lineEndings: { end: 'open-arrow' },
};
const square: ShapeAnnotation = {
  id: 'square',
  kind: 'square',
  pageIndex: 0,
  rect: { x: 0, y: 0, width: 100, height: 50 },
  strokeWidth: 2,
};

describe('markAt', () => {
  it('finds a line or an arrow along its two ends, not in the empty corners of its box', () => {
    expect(markAt([arrow], { x: 51, y: 49 }, 1)?.id).toBe('arrow');
    expect(markAt([arrow], { x: 90, y: 10 }, 1)).toBeUndefined();
    expect(markAt([arrow], { x: 52, y: 48 }, 1)).toBeUndefined();
    expect(markAt([arrow], { x: 52, y: 48 }, 2)?.id).toBe('arrow');
  });

  it('finds a rectangle anywhere in its box', () => {
    expect(markAt([square], { x: 50, y: 25 }, 0)?.id).toBe('square');
  });

  it('finds an ink near its stroke, not anywhere in its box', () => {
    expect(markAt([ink], { x: 50, y: 4 }, 1)?.id).toBe('ink');
    expect(markAt([ink], { x: 50, y: 6 }, 1)).toBeUndefined();
    expect(markAt([ink], { x: 50, y: 6 }, 3)?.id).toBe('ink');
  });

  it('finds a box-shaped mark inside its rect, grown by the reach', () => {
    expect(markAt([picture], { x: 39, y: 0 }, 0)).toBeUndefined();
    expect(markAt([picture], { x: 39, y: 0 }, 2)?.id).toBe('picture');
  });

  it('finds a text mark on its rows, not on the words between them', () => {
    const mark: MarkupAnnotation = {
      id: 'mark',
      kind: 'highlight',
      pageIndex: 0,
      rect: { x: 0, y: 0, width: 200, height: 40 },
      quads: [
        { x: 100, y: 20, width: 100, height: 20 },
        { x: 0, y: 0, width: 50, height: 20 },
      ],
    };
    expect(markAt([mark], { x: 150, y: 30 }, 1)).toBe(mark);
    expect(markAt([mark], { x: 25, y: 10 }, 1)).toBe(mark);
    expect(markAt([mark], { x: 150, y: 10 }, 1)).toBeUndefined();
  });

  it('takes the topmost: the last in the page’s order', () => {
    const marks: Annotation[] = [ink, picture];
    expect(markAt(marks, { x: 50, y: 2 }, 1)?.id).toBe('picture');
    expect(markAt([picture, ink], { x: 50, y: 2 }, 1)?.id).toBe('ink');
    expect(markAt(marks, { x: 10, y: 2 }, 1)?.id).toBe('ink');
  });
});

describe('transformMark', () => {
  it('moves a mark of the same size', () => {
    const moved = transformMark(ink, { x: 10, y: 20, width: 100, height: 4 }) as InkAnnotation;
    expect(moved.rect).toEqual({ x: 10, y: 20, width: 100, height: 4 });
    expect(moved.paths[0]).toEqual([
      { x: 12, y: 22 },
      { x: 108, y: 22 },
    ]);
    expect(moved.widths).toEqual([[2, 2]]);
  });

  it('scales an ink’s line with its box', () => {
    const half = transformMark(ink, { x: 0, y: 0, width: 50, height: 2 }) as InkAnnotation;
    expect(half.paths[0]).toEqual([
      { x: 1, y: 1 },
      { x: 49, y: 1 },
    ]);
    expect(half.strokeWidth).toBe(1);
    expect(half.widths).toEqual([[1, 1]]);
  });

  it('sizes a picture by its rect', () => {
    expect(transformMark(picture, { x: 0, y: 0, width: 10, height: 20 }).rect).toEqual({
      x: 0,
      y: 0,
      width: 10,
      height: 20,
    });
  });
});

describe('shapeLineAt', () => {
  const shape = (kind: 'square' | 'circle') =>
    ({
      id: kind,
      kind,
      pageIndex: 0,
      rect: { x: 0, y: 0, width: 200, height: 100 },
      strokeWidth: 2,
    }) as Annotation;

  it('takes a rectangle on its edges, not the paper it encloses', () => {
    expect(shapeLineAt([shape('square')], { x: 100, y: 3 }, 4)?.id).toBe('square');
    expect(shapeLineAt([shape('square')], { x: 100, y: 50 }, 4)).toBeUndefined();
  });

  it('takes an ellipse on its ring, not at its box’s corner', () => {
    expect(shapeLineAt([shape('circle')], { x: 100, y: 3 }, 4)?.id).toBe('circle');
    expect(shapeLineAt([shape('circle')], { x: 3, y: 3 }, 4)).toBeUndefined();
    expect(shapeLineAt([shape('circle')], { x: 100, y: 50 }, 4)).toBeUndefined();
  });

  it('takes no other mark', () => {
    expect(shapeLineAt([ink, picture], { x: 50, y: 2 }, 4)).toBeUndefined();
  });
});
