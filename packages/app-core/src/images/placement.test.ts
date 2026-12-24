// Where an added picture goes. `placedImageRect` is ported from apps/web
// `annotations/stamps.test.ts` (`placedStampRect`).
import { describe, expect, it } from 'vitest';

import { imageStampDraft, naturalImageSize, placedImageRect } from './placement';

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
  const letter = { width: 612, height: 792 };

  it('places a picture at 150 dpi when it fits, the aspect kept (DSN-120)', () => {
    expect(naturalImageSize(300, 150, letter)).toEqual({ width: 144, height: 72 });
  });

  it('keeps a large picture within half the page wide and a third of it high', () => {
    // A wide photo: half the page's width decides.
    const wide = naturalImageSize(4000, 2000, letter);
    expect(wide.width).toBeCloseTo(306, 6);
    expect(wide.height).toBeCloseTo(153, 6);
    // A tall one: a third of the page's height decides.
    const tall = naturalImageSize(1000, 3000, letter);
    expect(tall.height).toBeCloseTo(264, 6);
    expect(tall.width).toBeCloseTo(88, 6);
    // On a landscape page the same picture is measured against it as seen.
    const landscape = naturalImageSize(4000, 2000, { width: 792, height: 612 });
    expect(landscape.width).toBeCloseTo(396, 6);
    expect(landscape.height).toBeCloseTo(198, 6);
  });

  it('gives a tiny picture a longer side of 24 pt, the aspect kept', () => {
    const tiny = naturalImageSize(10, 20, letter);
    expect(tiny.height).toBeCloseTo(24, 6);
    expect(tiny.width).toBeCloseTo(12, 6);
    const strip = naturalImageSize(1000, 10, letter);
    expect(strip.width / strip.height).toBeCloseTo(100, 6);
  });

  it('makes a stamp of the picture, its rect rounded to hundredths', () => {
    const image = new Blob([new Uint8Array([1])], { type: 'image/png' });
    expect(imageStampDraft(2, { x: 1.234, y: 5.678, width: 10.006, height: 3 }, image, 90)).toEqual(
      {
        kind: 'stamp',
        pageIndex: 2,
        rect: { x: 1.23, y: 5.68, width: 10.01, height: 3 },
        imageBlob: image,
        upright: 90,
      },
    );
  });
});
