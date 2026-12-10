/** A paragraph move kept on the page (moved from the old app's frame-drag.test.ts). */
import { describe, expect, it } from 'vitest';

import { clampMove } from './apply';

describe('clampMove', () => {
  it('keeps the paragraph inside the CropBox', () => {
    const box = { x: 100, y: 100, width: 200, height: 50 };
    const crop = { x: 0, y: 0, width: 612, height: 792 };
    expect(clampMove(box, crop, { dx: -500, dy: 900 })).toEqual({ dx: -100, dy: 642 });
    expect(clampMove(box, crop, { dx: 5, dy: -5 })).toEqual({ dx: 5, dy: -5 });
  });
});
