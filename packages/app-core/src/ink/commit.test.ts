/**
 * What a held shape commits as (motion-2026-10/ink-shapes.md §4): /Line (an arrow with an
 * open arrow end), /Square, /Polygon, /Circle, and clean ink for a turned ellipse.
 */
import type { ShapeAnnotation } from '@pdf-editor/engine';
import { describe, expect, it } from 'vitest';

import type { PageFrame } from '../engine/page-geometry';
import { shapeDraft } from './commit';
import type { ShapeGeometry, ShapeKind } from './shapes';

/** CSS px = pt, y down from the top of a 792 pt page. */
const FRAME: PageFrame = {
  size: { width: 612, height: 792 },
  originX: 0,
  originY: 0,
  rotation: 0,
  scale: 1,
};

const STYLE = { color: '#1e88e5', opacity: 1, strokeWidth: 2 } as const;

function rectangle(cx: number, cy: number, w: number, h: number, deg = 0) {
  const a = (deg * Math.PI) / 180;
  return [
    [-w / 2, -h / 2],
    [w / 2, -h / 2],
    [w / 2, h / 2],
    [-w / 2, h / 2],
  ].map(([x = 0, y = 0]) => ({
    x: cx + x * Math.cos(a) - y * Math.sin(a),
    y: cy + x * Math.sin(a) + y * Math.cos(a),
  }));
}

const draft = (kind: ShapeKind, g: ShapeGeometry) => shapeDraft(kind, g, FRAME, 0, STYLE);

describe('what a shape commits as', () => {
  it('a line is a /Line; an arrow a /Line with an open arrow at its end', () => {
    const line = draft('line', {
      type: 'line',
      a: { x: 10, y: 10 },
      b: { x: 110, y: 10 },
      arrow: false,
    });
    expect(line.draft.kind).toBe('line');
    expect((line.draft as ShapeAnnotation).vertices).toEqual([
      { x: 10, y: 782 },
      { x: 110, y: 782 },
    ]);
    const arrow = draft('arrow', {
      type: 'line',
      a: { x: 10, y: 10 },
      b: { x: 110, y: 10 },
      arrow: true,
    });
    expect(arrow.label).toBe('arrow');
    expect((arrow.draft as ShapeAnnotation).lineEndings).toEqual({
      start: 'none',
      end: 'open-arrow',
    });
  });

  it('a rectangle on the axes is a /Square whose border is centred on the drawn line', () => {
    const square = draft('rectangle', { type: 'polygon', vertices: rectangle(200, 200, 100, 60) });
    expect(square.draft.kind).toBe('square');
    // The border (2 pt) is drawn inside /Rect: the box grows by half of it.
    expect(square.draft.rect).toEqual({ x: 149, y: 561, width: 102, height: 62 });
  });

  it('a turned rectangle, a triangle and a hexagon are /Polygons', () => {
    const turned = draft('rectangle', {
      type: 'polygon',
      vertices: rectangle(200, 200, 100, 60, 20),
    });
    expect(turned.draft.kind).toBe('polygon');
    expect((turned.draft as ShapeAnnotation).vertices).toHaveLength(4);
    const triangle = draft('triangle', {
      type: 'polygon',
      vertices: [
        { x: 0, y: 0 },
        { x: 50, y: 80 },
        { x: -50, y: 80 },
      ],
    });
    expect(triangle.draft.kind).toBe('polygon');
  });

  it('a circle and an ellipse on the axes are /Circles; a turned ellipse is clean ink', () => {
    const circle = draft('circle', { type: 'ellipse', cx: 100, cy: 100, rx: 40, ry: 40, angle: 0 });
    expect(circle.draft.kind).toBe('circle');
    expect(circle.draft.rect.width).toBeCloseTo(82, 0);
    const level = draft('ellipse', {
      type: 'ellipse',
      cx: 100,
      cy: 100,
      rx: 60,
      ry: 30,
      angle: Math.PI / 2,
    });
    expect(level.draft.kind).toBe('circle');
    expect(level.draft.rect.height).toBeCloseTo(122, 0);
    const turned = draft('ellipse', {
      type: 'ellipse',
      cx: 100,
      cy: 100,
      rx: 60,
      ry: 30,
      angle: 0.5,
    });
    expect(turned.draft.kind).toBe('ink');
  });
});
