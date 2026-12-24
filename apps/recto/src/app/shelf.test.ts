/**
 * The opening screen's grid (DSN-137): for every count and window the sheets are on the stage,
 * apart, on even lines; a few stand large, twenty are seen at once on a desktop, sixty scroll.
 */
import { describe, expect, it } from 'vitest';

import { FOOT, sheetShape, shelf } from './shelf';

const A4 = 595 / 842;
const room = (w: number, h: number) => ({ w, h, edge: 24, top: 88, bottom: 72 });
const pages = (count: number) => Array<number>(count).fill(A4);

describe('the shelf', () => {
  for (const [w, h] of [
    [1440, 900],
    [1180, 820],
    [820, 1180],
    [390, 844],
    [844, 390],
  ] as const) {
    for (const count of [1, 2, 3, 5, 8, 11, 20, 60]) {
      it(`${count} sheets on ${w}×${h}: inside it, apart, on one grid`, () => {
        const { cells, papers, rect, columns, scrolls } = shelf(pages(count), room(w, h));
        expect(cells).toHaveLength(count);
        expect(rect.x).toBeGreaterThanOrEqual(24);
        expect(rect.x + rect.w).toBeLessThanOrEqual(w - 24);
        expect(rect.y).toBeGreaterThanOrEqual(88);
        if (!scrolls) expect(rect.y + rect.h).toBeLessThanOrEqual(h - 72);
        const [first] = cells;
        if (first === undefined) throw new Error('no cell');
        for (const [i, cell] of cells.entries()) {
          expect(cell.w).toBe(first.w);
          // The step from a cell to its neighbour and to the row under it is the same everywhere.
          const next = cells[i + 1];
          if (next !== undefined && (i + 1) % columns !== 0) {
            expect([next.x - cell.x, next.y - cell.y]).toEqual([first.w + 36, 0]);
          }
          const under = cells[i + columns];
          if (under !== undefined) {
            expect([under.x - cell.x, under.y - cell.y]).toEqual([0, first.h + FOOT + 28]);
          }
          const paper = papers[i];
          expect(paper && paper.y + paper.h).toBe(cell.y + cell.h);
        }
      });
    }
  }

  it('goes down in steps: large for a few, twenty at once on a desktop, then it scrolls', () => {
    const at = (count: number) => shelf(pages(count), room(1440, 900));
    expect([1, 4].map((n) => at(n).cells[0]?.w)).toEqual([240, 240]);
    expect([5, 10].map((n) => at(n).cells[0]?.w)).toEqual([184, 184]);
    expect(at(8).columns).toBe(4);
    expect(at(20)).toMatchObject({ scrolls: false, columns: 7 });
    expect(at(24).scrolls).toBe(false);
    expect(at(60)).toMatchObject({ scrolls: true, columns: 8 });
  });

  it('is cut by the window through the paper of its last row, never through the words', () => {
    for (const [w, h] of [
      [1440, 900],
      [1180, 820],
      [1920, 1080],
      [820, 1180],
      [390, 844],
    ] as const) {
      const { cells, scrolls } = shelf(pages(60), room(w, h));
      expect(scrolls).toBe(true);
      const cut = cells.find((cell) => cell.y + cell.h + FOOT > h);
      if (cut === undefined) throw new Error('nothing is cut');
      expect((h - cut.y) / cut.h).toBeGreaterThanOrEqual(0.25);
      expect((h - cut.y) / cut.h).toBeLessThanOrEqual(0.75);
    }
  });

  it('keeps the size and the columns while the files are filtered', () => {
    const all = shelf(pages(20), room(1440, 900));
    const left = shelf(pages(3), room(1440, 900), 20);
    expect(left.cells).toEqual(all.cells.slice(0, 3));
  });

  it('stands paper of any shape whole on the row’s line, centred in its cell', () => {
    const { cells, papers } = shelf([A4, 1.5, 0.3], room(1440, 900));
    expect(new Set(papers.map((p) => p.y + p.h)).size).toBe(1);
    for (const [i, paper] of papers.entries()) {
      const cell = cells[i];
      if (cell === undefined) throw new Error('no cell');
      expect(paper.w).toBeLessThanOrEqual(cell.w);
      expect(paper.h).toBeLessThanOrEqual(cell.h);
      expect(Math.abs(paper.x + paper.w / 2 - (cell.x + cell.w / 2))).toBeLessThanOrEqual(1);
    }
  });

  it('keeps a very wide or very long page to a sheet that can stand in the row', () => {
    expect(sheetShape(5000, 500)).toBe(3);
    expect(sheetShape(200, 4000)).toBe(0.3);
  });
});
