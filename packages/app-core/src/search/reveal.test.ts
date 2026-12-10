/** Where the page view scrolls to show a hit: minimally, a third of the way in. */
import { describe, expect, it } from 'vitest';

import { revealScroll } from './reveal';

// A view scrolled to 1000, 56 px of bar over its top, 800 × 600 px left to read in.
const VIEW = {
  scrollTop: 1000,
  scrollLeft: 0,
  insetTop: 56,
  insetLeft: 0,
  visibleWidth: 800,
  visibleHeight: 600,
};
const box = (top: number, left = 100) => ({ top, left, width: 60, height: 14 });

describe('revealScroll', () => {
  it('stays put while the region is inside the view, clear of the margin', () => {
    // The unobscured area runs from 1056 to 1656; the margin is 96 px (a quarter is 150).
    expect(revealScroll(box(1152), VIEW)).toEqual({ top: 1000, left: 0 });
    expect(revealScroll(box(1546), VIEW)).toEqual({ top: 1000, left: 0 });
  });

  it('puts a region near or past an edge a third of the way into the view', () => {
    expect(revealScroll(box(1100), VIEW)).toEqual({ top: 1100 - 56 - 200, left: 0 });
    expect(revealScroll(box(3000), VIEW)).toEqual({ top: 3000 - 56 - 200, left: 0 });
    expect(revealScroll(box(50), VIEW)).toEqual({ top: 0, left: 0 });
  });

  it('scrolls sideways only for a region beyond the sides, and uses a smaller margin on a short view', () => {
    expect(revealScroll(box(1300, 900), VIEW)).toEqual({ top: 1000, left: 900 - 800 / 3 });
    // 200 px tall: the margin is 50 px, so 1060 is too close to the top edge at 1056.
    const short = { ...VIEW, visibleHeight: 200 };
    expect(revealScroll(box(1110), short).top).toBe(1000);
    expect(revealScroll(box(1060), short).top).toBeCloseTo(1060 - 56 - 200 / 3);
  });
});
