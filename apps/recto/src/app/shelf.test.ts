/** The opening screen's sheets: on the stage, apart, on one line, in two rows where narrow. */
import { describe, expect, it } from 'vitest';

import { FOOT, sheetShape, shelf } from './shelf';

const A4 = 595 / 842;
const stage = (w: number, h: number) => ({ w, h, edge: 24, clear: 84 });

describe('the shelf', () => {
  for (const [w, h] of [
    [1440, 900],
    [1180, 820],
    [820, 1180],
    [390, 844],
    [844, 390],
  ] as const) {
    for (const count of [1, 2, 5]) {
      it(`${count} sheets stay on ${w}×${h}, clear of its edges and of each other`, () => {
        const { sheets, rect } = shelf(Array<number>(count).fill(A4), stage(w, h));
        expect(sheets).toHaveLength(count);
        expect(rect.x).toBeGreaterThanOrEqual(23);
        expect(rect.x + rect.w).toBeLessThanOrEqual(w - 23);
        expect(rect.y).toBeGreaterThan(60);
        expect(rect.y + rect.h).toBeLessThan(h - 60);
        for (const [i, a] of sheets.entries()) {
          for (const b of sheets.slice(i + 1)) {
            const apart = a.x + a.w < b.x || a.y + a.h + FOOT < b.y;
            expect(apart).toBe(true);
          }
        }
      });
    }
  }

  it('stands sheets of any shape on one line, centred', () => {
    const { sheets, rect } = shelf([A4, 1.2, 0.6], stage(1440, 900));
    expect(new Set(sheets.map((s) => s.y + s.h)).size).toBe(1);
    expect(Math.abs(rect.x + rect.w / 2 - 720)).toBeLessThanOrEqual(1);
  });

  it('keeps a very wide or very long page to a sheet that can stand in the row', () => {
    expect(sheetShape(3000, 500)).toBe(1.2);
    expect(sheetShape(200, 2000)).toBe(0.6);
  });
});
