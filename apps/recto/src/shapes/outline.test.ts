// The shapes as the engine draws them, from a drag (DSN-117): the Shift constraint, the inset
// box and the arrow's head.
import { dragShapeDraft, type DragShape } from '@pdf-editor/app-core/annotations';
import type { PageFrame } from '@pdf-editor/app-core/viewer';
import { describe, expect, test } from 'vitest';

import { arrowWings, isShape, type Outline, outlineOf } from './outline';

/** A Letter page at 2 CSS px a point: user y runs up from the bottom (792 pt). */
const frame: PageFrame = {
  size: { width: 612, height: 792 },
  originX: 0,
  originY: 0,
  rotation: 0,
  scale: 2,
};
const style = { color: '#1760EE', opacity: 1, strokeWidth: 2 };

function drawn(shape: DragShape, from: Point, to: Point, shift = false): Outline | undefined {
  const draft = dragShapeDraft(shape, frame, 0, from, to, shift, style);
  return draft && isShape(draft) ? outlineOf(frame, draft) : undefined;
}

interface Point {
  readonly x: number;
  readonly y: number;
}

const near = (a: number, b: number) => expect(a).toBeCloseTo(b, 1);

describe('a drag', () => {
  test('makes nothing when it is a press', () => {
    expect(drawn('rectangle', { x: 100, y: 100 }, { x: 102, y: 101 })).toBeUndefined();
  });

  test('draws a rectangle inside the dragged box: its outer edge is the box', () => {
    const o = drawn('rectangle', { x: 300, y: 100 }, { x: 100, y: 200 });
    expect(o?.kind).toBe('rectangle');
    if (o?.kind !== 'rectangle') return;
    // 2 pt is 4 px: the centre line runs 2 px inside.
    near(o.box.left, 102);
    near(o.box.top, 102);
    near(o.box.width, 196);
    near(o.box.height, 96);
    expect(o.width).toBe(4);
  });

  test('with Shift makes a square or a circle on the longer side', () => {
    const o = drawn('ellipse', { x: 100, y: 100 }, { x: 160, y: 300 }, true);
    if (o?.kind !== 'ellipse') throw new Error('no ellipse');
    near(o.box.width, 196);
    near(o.box.height, 196);
    const up = drawn('rectangle', { x: 100, y: 300 }, { x: 140, y: 100 }, true);
    if (up?.kind !== 'rectangle') throw new Error('no rectangle');
    near(up.box.top, 102);
    near(up.box.height, 196);
  });

  test('with Shift lays a line at 0, 45 or 90 degrees', () => {
    const flat = drawn('line', { x: 100, y: 100 }, { x: 300, y: 112 }, true);
    if (flat?.kind !== 'line') throw new Error('no line');
    near(flat.paths[0]?.[1]?.y ?? 0, 100);
    const slant = drawn('line', { x: 100, y: 100 }, { x: 200, y: 190 }, true);
    if (slant?.kind !== 'line') throw new Error('no line');
    const [a, b] = slant.paths[0] ?? [];
    near((b?.x ?? 0) - (a?.x ?? 0), (b?.y ?? 0) - (a?.y ?? 0));
    const down = drawn('arrow', { x: 100, y: 100 }, { x: 108, y: 300 }, true);
    if (down?.kind !== 'line') throw new Error('no arrow');
    near(down.paths[0]?.[1]?.x ?? 0, 100);
  });

  test('without Shift keeps the line where it was released', () => {
    const o = drawn('line', { x: 100, y: 100 }, { x: 300, y: 112 });
    if (o?.kind !== 'line') throw new Error('no line');
    expect(o.paths).toHaveLength(1);
    near(o.paths[0]?.[1]?.y ?? 0, 112);
  });
});

describe('the arrow', () => {
  test('has the engine’s open head: wings 9 widths long, 30° off the line', () => {
    // The engine's own appearance for a 4 pt arrow ending at (300, 500), drawn from the left:
    // `-31.1769 18 m 0 0 l -31.1769 -18 l S` about the end.
    const [left, right] = arrowWings({ x: 100, y: 500 }, { x: 300, y: 500 }, 4);
    expect(left.x).toBeCloseTo(300 - 31.1769, 3);
    expect(Math.abs(left.y - 500)).toBeCloseTo(18, 3);
    expect(right.x).toBeCloseTo(300 - 31.1769, 3);
    expect(left.y + right.y).toBeCloseTo(1000, 3);
  });

  test('turns its head with the line and draws it at the release end only', () => {
    const o = drawn('arrow', { x: 100, y: 100 }, { x: 100, y: 300 });
    if (o?.kind !== 'line') throw new Error('no arrow');
    expect(o.paths).toHaveLength(2);
    const [wing, tip, other] = o.paths[1] ?? [];
    near(tip?.x ?? 0, 100);
    near(tip?.y ?? 0, 300);
    // 2 pt wide: wings 18 pt (36 px) long, 18 px either side and 31.2 px back.
    near(Math.abs((wing?.x ?? 0) - 100), 18);
    near(wing?.y ?? 0, 300 - 31.18);
    near((wing?.x ?? 0) + (other?.x ?? 0), 200);
  });
});
