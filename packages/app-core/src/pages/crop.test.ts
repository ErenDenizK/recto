import type { Rect, Rotation } from '@pdf-editor/document-model';
import { describe, expect, it } from 'vitest';

import { cropBoxFor, dragMargins, type Handle, LEAST, marginsOf, NO_MARGINS } from './crop';

/** A page of a file whose boxes do not begin at 0. */
const whole: Rect = { x: 10, y: 20, width: 200, height: 400 };
const TURNS: readonly Rotation[] = [0, 90, 180, 270];

describe('the frame as a crop box', () => {
  // 30 cut from the side that is on top as the page is seen: which side of the page that is.
  it.each([
    [0, { x: 10, y: 20, width: 200, height: 370 }],
    [90, { x: 40, y: 20, width: 170, height: 400 }],
    [180, { x: 10, y: 50, width: 200, height: 370 }],
    [270, { x: 10, y: 20, width: 170, height: 400 }],
  ] as const)('cuts the seen top of a page turned by %i', (rotation, box) => {
    expect(cropBoxFor(whole, { ...NO_MARGINS, top: 30 }, rotation)).toEqual(box);
  });

  it.each(TURNS)('is read back as the margins it was made from at %i', (rotation) => {
    const margins = { top: 11, right: 22, bottom: 33, left: 44 };
    expect(marginsOf(whole, cropBoxFor(whole, margins, rotation), rotation)).toEqual(margins);
  });

  it('leaves the least of a page too small for the margins, as they are to one another', () => {
    const box = cropBoxFor(whole, { top: 0, right: 100, bottom: 0, left: 300 }, 0);
    expect(box.width).toBeCloseTo(whole.width * LEAST);
    expect(box.x - whole.x).toBeCloseTo(0.75 * whole.width * (1 - LEAST));
    expect(box.height).toBe(whole.height);
  });

  it('reads a box that reaches beyond the page as nothing cut there', () => {
    expect(marginsOf(whole, { x: 0, y: 20, width: 300, height: 400 }, 0)).toEqual(NO_MARGINS);
  });
});

describe('dragging the frame', () => {
  const size = { width: 200, height: 400 };
  const from = { top: 10, right: 20, bottom: 30, left: 40 };
  it.each<[Handle, Partial<typeof from>]>([
    ['n', { top: 15 }],
    ['s', { bottom: 25 }],
    ['w', { left: 43 }],
    ['e', { right: 17 }],
    ['nw', { top: 15, left: 43 }],
    ['ne', { top: 15, right: 17 }],
    ['sw', { bottom: 25, left: 43 }],
    ['se', { bottom: 25, right: 17 }],
    ['move', { top: 15, right: 17, bottom: 25, left: 43 }],
  ])('%s moves only what it holds', (handle, moved) => {
    expect(dragMargins(from, handle, 3, 5, size)).toEqual({ ...from, ...moved });
  });

  it('stays on the page, and keeps its least', () => {
    expect(dragMargins(from, 'nw', -500, -500, size)).toEqual({ ...from, top: 0, left: 0 });
    const least = dragMargins(from, 'se', -500, -500, size);
    expect(size.width - least.left - least.right).toBeCloseTo(size.width * LEAST);
    expect(size.height - least.top - least.bottom).toBeCloseTo(size.height * LEAST);
    expect(dragMargins(from, 'move', 500, -500, size)).toEqual({
      top: 0,
      right: 0,
      bottom: 40,
      left: 60,
    });
  });
});
