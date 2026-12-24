import { describe, expect, test } from 'vitest';

import { fits, inside, placeOf, pulled, roomFor, seenOf, spotOf } from './place';

const page = { left: 0, top: -200, right: 400, bottom: 366 };
const window = { left: 6, top: 6, right: 394, bottom: 700 };

describe('where a held signature may be (DSN-156)', () => {
  test('inside its page and what is seen of it, never under the bar', () => {
    const seen = seenOf(page, { ...window, bottom: 300 });
    expect(seen).toEqual({ left: 6, top: 6, right: 394, bottom: 300 });
    expect(inside({ x: 390, y: 900, w: 100 }, 0.4, seen)).toEqual({ w: 100, x: 344, y: 280 });
    expect(inside({ x: -50, y: -50, w: 100 }, 0.4, seen)).toEqual({ w: 100, x: 56, y: 26 });
  });

  test('no wider and no higher than there is room for', () => {
    const { w } = inside({ x: 200, y: 100, w: 900 }, 0.4, seenOf(page, window));
    expect(w).toBe(388);
    expect(inside({ x: 200, y: 100, w: 900 }, 2, seenOf(page, window)).w).toBe(180);
  });

  test('a page has room for it where enough of the page is seen', () => {
    expect(fits(100, 40, page, window)).toBe(true);
    const foot = { ...page, top: 670, bottom: 1236 };
    expect(fits(100, 40, foot, window)).toBe(false);
    expect(fits(100, 20, foot, window)).toBe(true);
    // Larger than the screen, on a page that fills it.
    const near = { left: -400, top: -900, right: 1200, bottom: 1400 };
    expect(fits(600, 200, near, window)).toBe(true);
    expect(fits(600, 200, { ...near, top: 600 }, window)).toBe(false);
  });

  test('one larger than the screen fills it, wherever it was', () => {
    const near = { left: -400, top: -900, right: 1200, bottom: 1400 };
    const room = roomFor(600, 200, seenOf(near, window), near);
    expect(inside({ x: 900, y: 1200, w: 600 }, 1 / 3, room)).toEqual({ w: 600, x: 306, y: 600 });
    expect(inside({ x: -200, y: 300, w: 600 }, 1 / 3, room)).toEqual({ w: 600, x: 94, y: 300 });
    const small = seenOf(near, window);
    expect(roomFor(100, 40, small, near)).toEqual(small);
  });

  test('pulled by its corner it keeps the other one and its shape', () => {
    const from = { x: 100, y: 60, w: 100 };
    const seen = seenOf(page, window);
    const to = pulled(from, 0.4, { x: 250, y: 120 }, seen, 44);
    expect(to.w).toBeCloseTo(200);
    expect(to.x - to.w / 2).toBeCloseTo(50);
    expect(to.y - to.w * 0.2).toBeCloseTo(40);
    expect(pulled(from, 0.4, { x: 40, y: 30 }, seen, 44).w).toBe(44);
    expect(pulled(from, 0.4, { x: 900, y: 900 }, seen, 44).w).toBe(344);
  });

  test('it is kept as a place on the paper', () => {
    const spot = { x: 100, y: 83, w: 120 };
    const place = placeOf(spot, 2, page);
    expect(place).toEqual({ page: 2, x: 0.25, y: 0.5, w: 0.3 });
    expect(spotOf(place, page)).toEqual(spot);
  });
});
