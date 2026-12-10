// Hitting, finding again and the size readout of a page's images, on made-up listings.
import type { Rect } from '@pdf-editor/document-model';
import type { LocatedImage, StampAnnotation, TextMatrix } from '@pdf-editor/engine';
import { describe, expect, it } from 'vitest';

import { findImage, hitImage, objectImage, sizeReadout, stampImage } from './page-images';

function bounds(m: TextMatrix): Rect {
  const xs = [m[4], m[0] + m[4], m[2] + m[4], m[0] + m[2] + m[4]];
  const ys = [m[5], m[1] + m[5], m[3] + m[5], m[1] + m[3] + m[5]];
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  return { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y };
}

function located(matrix: TextMatrix, path: number[], pixels = 100): LocatedImage {
  return {
    source: 'src' as LocatedImage['source'],
    pageIndex: 0,
    objectPath: path,
    pixelWidth: pixels,
    pixelHeight: pixels,
    bounds: bounds(matrix),
    matrix,
    filters: [],
    hasSMask: false,
    inForm: false,
    bitsPerPixel: 24,
    colorSpace: 'DeviceRGB',
    dpi: { x: 72, y: 72 },
  };
}

function stamp(id: string, rect: Rect): StampAnnotation {
  return { id, kind: 'stamp', pageIndex: 0, rect };
}

describe('the images of a page', () => {
  // A 100 × 100 pt image turned 45° about its corner at (200, 200).
  const c = Math.SQRT1_2 * 100;
  const turned = objectImage(located([c, c, -c, c, 200, 200], [0]));
  const plain = objectImage(located([100, 0, 0, 100, 400, 400], [1]));
  const picture = stampImage(stamp('p1', { x: 420, y: 420, width: 40, height: 40 }));
  const images = [turned, plain, picture];

  it('hits an object on its own turned square, not on its bounding box', () => {
    expect(hitImage(images, { x: 200, y: 250 })).toBe(turned);
    // Inside the bounds, outside the turned square.
    expect(hitImage(images, { x: 140, y: 210 })).toBeUndefined();
  });

  it('hits the image on top: a picture over an object, then the object', () => {
    expect(hitImage(images, { x: 440, y: 440 })).toBe(picture);
    expect(hitImage(images, { x: 480, y: 480 })).toBe(plain);
    expect(hitImage(images, { x: 10, y: 10 })).toBeUndefined();
  });

  it('finds an image again in a new listing: a picture by id, an object by its box and pixels', () => {
    const moved = stampImage(stamp('p1', { x: 0, y: 0, width: 40, height: 40 }));
    const repathed = objectImage(located([100, 0, 0, 100, 400.2, 400], [0]));
    const again = [repathed, moved];
    expect(findImage(again, picture)).toBe(moved);
    expect(findImage(again, plain)).toBe(repathed);
    const otherPixels = objectImage(located([100, 0, 0, 100, 400, 400], [0], 50));
    expect(findImage([otherPixels], plain)).toBeUndefined();
  });

  it('reads out size and the effective resolution while a resize is dragged', () => {
    if (plain.kind !== 'object') throw new Error('not an object');
    expect(sizeReadout(plain.image)).toEqual({
      width: 100,
      height: 100,
      pixelWidth: 100,
      pixelHeight: 100,
      dpi: 72,
    });
    expect(sizeReadout(plain.image, { x: 400, y: 400, width: 50, height: 25 }).dpi).toBe(144);
  });
});
