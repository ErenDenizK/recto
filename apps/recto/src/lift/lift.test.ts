// Where a lifted thing's renders go (PF-34): on the page bitmap's pixels, and sharp enough.
import type { PageFrame } from '@pdf-editor/app-core/viewer';
import { describe, expect, test } from 'vitest';

import { cssBox } from '../edit/geometry';
import { ALONE_PIXELS, aloneScale, pixelRegion, viewRotation } from './lift';

const frame = (rotation: PageFrame['rotation'], scale = 1.5): PageFrame => ({
  size: { width: 612, height: 792 },
  originX: 0,
  originY: 0,
  rotation,
  scale,
});

/** The sheet's CSS width at `f`'s scale. */
const widthOf = (f: PageFrame) => (f.rotation % 180 === 0 ? 612 : 792) * f.scale;

describe('pixelRegion', () => {
  test.each([0, 90, 180, 270] as const)(
    'covers the box on whole device pixels, one more each side, at rotation %i',
    (rotation) => {
      const f = frame(rotation);
      const dpr = 2;
      const css = { left: 100.3, top: 200.7, width: 50.2, height: 30.1 };
      const { clip, box } = pixelRegion(f, widthOf(f), dpr, css);
      for (const v of [box.left, box.top, box.width, box.height]) {
        expect(v * dpr).toBeCloseTo(Math.round(v * dpr), 6);
      }
      expect(box.left).toBeLessThanOrEqual(css.left - 1 / dpr + 1e-9);
      expect(box.top).toBeLessThanOrEqual(css.top - 1 / dpr + 1e-9);
      expect(box.left + box.width).toBeGreaterThanOrEqual(css.left + css.width + 1 / dpr - 1e-9);
      expect(box.top + box.height).toBeGreaterThanOrEqual(css.top + css.height + 1 / dpr - 1e-9);
      // The clip is that box in user space.
      const back = cssBox(f, clip);
      expect(back.left).toBeCloseTo(box.left, 6);
      expect(back.top).toBeCloseTo(box.top, 6);
      expect(back.width).toBeCloseTo(box.width, 6);
      expect(back.height).toBeCloseTo(box.height, 6);
    },
  );

  test('stays within the page', () => {
    const f = frame(0);
    const { box } = pixelRegion(f, widthOf(f), 1, { left: -20, top: -20, width: 60, height: 60 });
    expect(box.left).toBe(0);
    expect(box.top).toBe(0);
  });
});

describe('aloneScale', () => {
  test('a small thing is rendered fine enough to fill the page on screen', () => {
    const { now, reach } = aloneScale(frame(0), 2, { width: 100, height: 50 });
    expect(now).toBe(3);
    expect(reach).toBeCloseTo((792 * 3) / 100, 6);
  });

  test('a thing as large as the page is rendered as the page shows it', () => {
    const { now, reach } = aloneScale(frame(0), 1, { width: 612, height: 792 });
    expect(reach).toBe(now);
  });

  test('no render holds more than the pixel budget', () => {
    const rect = { width: 600, height: 780 };
    const { now, reach } = aloneScale(frame(0, 4), 3, rect);
    expect(now * now * rect.width * rect.height).toBeLessThanOrEqual(ALONE_PIXELS * (1 + 1e-9));
    expect(reach * reach * rect.width * rect.height).toBeLessThanOrEqual(ALONE_PIXELS * (1 + 1e-9));
  });
});

test('the view turns on top of the page’s own /Rotate', () => {
  expect(viewRotation({ ...frame(90), intrinsicRotation: 90 })).toBe(0);
  expect(viewRotation({ ...frame(0), intrinsicRotation: 90 })).toBe(270);
  expect(viewRotation(frame(180))).toBe(180);
});
