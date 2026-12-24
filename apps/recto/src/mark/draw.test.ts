// Where the live canvas lies (lane Q2): one size for a page wherever it has scrolled, inside the
// page, over the part in view.
import { expect, test } from 'vitest';

import { livePlace } from './draw';

const PAGE = { width: 816, height: 1056 };
const VIEW = { width: 1440, height: 900 };

test('the canvas keeps one size as the page scrolls, inside the page, over the part in view', () => {
  const sizes = new Set<string>();
  for (const top of [120, 0, -300, -156, -1000, 800]) {
    const p = livePlace({ left: 312, top, ...PAGE }, VIEW.width, VIEW.height, 2);
    sizes.add(`${p.pixelWidth}x${p.pixelHeight}`);
    // Inside the page.
    expect(p.originY).toBeGreaterThanOrEqual(0);
    expect(p.originY + p.pixelHeight).toBeLessThanOrEqual(PAGE.height * 2);
    // Over the part in view (device px of the page).
    const from = Math.max(0, -top) * 2;
    const to = Math.min(PAGE.height, VIEW.height - top) * 2;
    if (to > from) {
      expect(p.originY).toBeLessThanOrEqual(from);
      expect(p.originY + p.pixelHeight).toBeGreaterThanOrEqual(to);
    }
    expect(p.top).toBe(p.originY / 2);
    expect(p.height).toBe(p.pixelHeight / 2);
  }
  expect([...sizes]).toEqual(['1632x1800']);
});

test('a page smaller than the view gets a canvas its own size', () => {
  const p = livePlace({ left: 10, top: 20, width: 300.4, height: 400 }, 1440, 900, 1.5);
  expect([p.pixelWidth, p.pixelHeight, p.originX, p.originY]).toEqual([451, 600, 0, 0]);
});

test('a page wider than the view, scrolled to its right, keeps the canvas on the page', () => {
  const p = livePlace({ left: -2000, top: 0, width: 2448, height: 3168 }, 1440, 900, 1);
  expect(p.pixelWidth).toBe(1440);
  expect(p.originX).toBe(2448 - 1440);
});
