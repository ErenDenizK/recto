// Where an added picture goes. `placedImageRect` is ported from apps/web
// `annotations/stamps.test.ts` (`placedStampRect`).
import { describe, expect, it } from 'vitest';

import { IMAGE_MAX_WIDTH, imageStampDraft, naturalImageSize, placedImageRect } from './placement';

describe('placedImageRect (DSN-81)', () => {
  const natural = { width: 120, height: 40 };

  it('centres a click at the natural size, sides swapped on a quarter turn', () => {
    const at = { x: 300, y: 400 };
    expect(placedImageRect(natural, 0, { at })).toEqual({ x: 240, y: 380, width: 120, height: 40 });
    expect(placedImageRect(natural, 180, { at })).toEqual({
      x: 240,
      y: 380,
      width: 120,
      height: 40,
    });
    expect(placedImageRect(natural, 90, { at })).toEqual({
      x: 280,
      y: 340,
      width: 40,
      height: 120,
    });
    expect(placedImageRect(natural, 270, { at })).toEqual({
      x: 280,
      y: 340,
      width: 40,
      height: 120,
    });
  });

  it.each([
    // The dragged width runs along user x (0°, 180°) or user y (90°, 270°); the picture sits at
    // the viewer's top of the box: user top on 0°, user bottom on 180°, left on 90°, right on 270°.
    [0, { x: 100, y: 160, width: 90, height: 30 }],
    [90, { x: 100, y: 100, width: 30, height: 90 }],
    [180, { x: 100, y: 100, width: 90, height: 30 }],
    [270, { x: 160, y: 100, width: 30, height: 90 }],
  ] as const)(
    'takes the width the viewer dragged, at the box top as seen, on %i°',
    (rotation, rect) => {
      const drag = { x: 100, y: 100, width: 90, height: 90 };
      expect(placedImageRect(natural, rotation, { drag })).toEqual(rect);
    },
  );
});

describe('naturalImageSize', () => {
  it('places at 72 dpi, at most 200 pt and at least 24 pt wide, the aspect kept', () => {
    expect(naturalImageSize(160, 120)).toEqual({ width: 160, height: 120 });
    expect(naturalImageSize(1600, 800)).toEqual({ width: IMAGE_MAX_WIDTH, height: 100 });
    expect(naturalImageSize(10, 20)).toEqual({ width: 24, height: 48 });
    // A thin strip is never thinner than 8 pt.
    expect(naturalImageSize(1000, 10).height).toBe(8);
  });

  it('makes a stamp of the picture, its rect rounded to hundredths', () => {
    const image = new Blob([new Uint8Array([1])], { type: 'image/png' });
    expect(imageStampDraft(2, { x: 1.234, y: 5.678, width: 10.006, height: 3 }, image)).toEqual({
      kind: 'stamp',
      pageIndex: 2,
      rect: { x: 1.23, y: 5.68, width: 10.01, height: 3 },
      imageBlob: image,
    });
  });
});
