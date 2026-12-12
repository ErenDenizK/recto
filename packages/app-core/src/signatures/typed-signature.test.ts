// A typed signature's picture (PRC-47): sized by its ink, so no stroke is cut at the edge.
import { describe, expect, it } from 'vitest';

import { SIGNATURE_INK } from './placement';
import { TYPED_IMAGE_SCALE, TYPED_SIGNATURE_SIZE, typedSignatureImage } from './typed-signature';

/** The rows and columns of a picture that hold ink, and its size. */
async function inkBounds(blob: Blob) {
  const bitmap = await createImageBitmap(blob);
  const g = new OffscreenCanvas(bitmap.width, bitmap.height).getContext('2d');
  if (!g) throw new Error('No 2D context');
  g.drawImage(bitmap, 0, 0);
  const { data, width, height } = g.getImageData(0, 0, bitmap.width, bitmap.height);
  let left = width;
  let right = -1;
  let top = height;
  let bottom = -1;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if ((data[(y * width + x) * 4 + 3] ?? 0) === 0) continue;
      left = Math.min(left, x);
      right = Math.max(right, x);
      top = Math.min(top, y);
      bottom = Math.max(bottom, y);
    }
  }
  return { left, right, top, bottom, width, height };
}

describe('a typed signature’s picture', () => {
  // A name ending in a tail, one starting with a wide capital, and the Turkish marks.
  it.each(['Adolf Graf', 'Wiltrud Öğüt', 'İ. Işık Gündoğdu'])(
    'holds all of “%s”, with a clear margin and no more',
    async (name) => {
      const picture = await typedSignatureImage(name, SIGNATURE_INK);
      const ink = await inkBounds(picture.blob);
      expect([ink.width, ink.height]).toEqual([picture.width, picture.height]);
      // Four points clear on each side, give or take a pixel of the ink's antialiasing.
      const margin = 4 * TYPED_IMAGE_SCALE;
      expect(Math.abs(ink.left - margin)).toBeLessThanOrEqual(1);
      expect(Math.abs(picture.width - 1 - ink.right - margin)).toBeLessThanOrEqual(1);
      expect(ink.top).toBeGreaterThanOrEqual(margin - 1);
      expect(picture.height - 1 - ink.bottom).toBeGreaterThanOrEqual(margin - 1);
      // The band of one and a half em it always had.
      expect(picture.height).toBe(Math.round(TYPED_SIGNATURE_SIZE * TYPED_IMAGE_SCALE * 1.5));
    },
  );
});
