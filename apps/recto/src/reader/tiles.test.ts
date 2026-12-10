// Tiles: when a page needs them, and which ones cover the view.
import { expect, test } from 'vitest';

import { needsTiles, TILE_PX, tilesFor } from './tiles';

test('a Letter page needs tiles past the 4 MP whole-page budget', () => {
  // 1224 × 1584 device px at 150 % on DPR 1: 1.9 MP, drawn whole.
  expect(needsTiles(1224, 612, 792, 1)).toBe(false);
  // 250 % on DPR 2: 21.5 MP.
  expect(needsTiles(2040, 612, 792, 2)).toBe(true);
});

test('only the tiles that meet the visible box, cut at the page edge', () => {
  // A 1000 × 1000 pt page at 3 device px per point: 3000 px, 3 × 3 tiles.
  const all = tilesFor({ width: 1000, height: 1000 }, 3, {
    left: -50,
    top: -50,
    right: 2000,
    bottom: 2000,
  });
  expect(all).toHaveLength(9);
  const last = all[all.length - 1];
  expect(last?.width).toBeCloseTo((3000 - 2 * TILE_PX) / 3);
  const corner = tilesFor({ width: 1000, height: 1000 }, 3, {
    left: 0,
    top: 0,
    right: 100,
    bottom: 100,
  });
  expect(corner.map((t) => [t.col, t.row])).toEqual([[0, 0]]);
  expect(
    tilesFor({ width: 1000, height: 1000 }, 3, { left: 1200, top: 0, right: 1300, bottom: 50 }),
  ).toEqual([]);
});
