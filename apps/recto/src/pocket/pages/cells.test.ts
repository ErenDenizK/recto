// Where the pages lie on phones of every width, and where one lands at a row's end.
import { dropTargetAt } from '@pdf-editor/app-core/pages';
import type { VirtualDocument, Workspace } from '@pdf-editor/app-core/workspace';
import { expect, test } from 'vitest';

import { boxAt, cellsIn, middleOf, type Room, rowsAt } from './cells';

/** Pages the workspace knows nothing of are US Letter (`displaySize`). */
const WS = { documents: {}, sources: {} } as unknown as Workspace;
const docOf = (count: number) =>
  ({
    id: 'doc',
    pages: Array.from({ length: count }, (_, i) => ({ id: `p${i}`, rotation: 0 })),
  }) as unknown as VirtualDocument;
const roomOf = (width: number, height = 874): Room => ({ width, height, top: 0, foot: 60 });
const gridOf = (count: number, room: Room) => cellsIn(WS, docOf(count), room);

for (const [width, height, columns] of [
  [320, 640, 3],
  [360, 640, 3],
  [402, 874, 3],
  [844, 390, 6],
] as const) {
  test(`${width} wide: every page is on the screen, 16 from its sides`, () => {
    const room = roomOf(width, height);
    const grid = gridOf(500, room);
    expect(grid.metrics.columns).toBe(columns);
    const boxes = Array.from({ length: columns }, (_, i) => boxAt(WS, grid, i));
    expect(boxes[0]?.cell.left).toBeGreaterThanOrEqual(16);
    expect(boxes.at(-1)?.cell.right).toBeLessThanOrEqual(width - 16);
    expect(grid.metrics.cellWidth).toBeGreaterThanOrEqual(84);
  });
}

test('four pages stand two by two, five three across, one alone in the middle', () => {
  const room = roomOf(402);
  expect(gridOf(4, room).metrics.columns).toBe(2);
  expect(gridOf(5, room).metrics.columns).toBe(3);
  const alone = boxAt(WS, gridOf(1, room), 0);
  if (!alone) throw new Error('no page');
  expect(Math.abs((alone.cell.left + alone.cell.right) / 2 - 201)).toBeLessThanOrEqual(1);
  // One page of a phone lying down is whole over the bar.
  const low = boxAt(WS, gridOf(1, roomOf(844, 390)), 0);
  expect(low?.cell.bottom).toBeLessThanOrEqual(390 - 60);
});

test('at a row’s end the place is the one after its last page', () => {
  const grid = gridOf(8, roomOf(402));
  const last = boxAt(WS, grid, 2)?.cell;
  const middle = boxAt(WS, grid, 1)?.cell;
  if (!last || !middle) throw new Error('no page');
  const y = last.top + 20;
  expect(dropTargetAt(grid, last.right + 4, y)).toMatchObject({ index: 3, gap: { column: 3 } });
  expect(dropTargetAt(grid, middle.right + 4, y)).toMatchObject({ index: 2, gap: { column: 2 } });
  // Beside the last page of all.
  const end = boxAt(WS, grid, 7)?.cell;
  if (!end) throw new Error('no page');
  expect(dropTargetAt(grid, 390, end.top + 20)?.index).toBe(8);
});

test('of five hundred pages only the rows in view and a screen round them are there', () => {
  for (const room of [roomOf(402), roomOf(360, 640), roomOf(844, 390)]) {
    const grid = gridOf(500, room);
    const scroll = middleOf(grid, 250, room);
    const { from, to } = rowsAt(grid, scroll, room.height, 1);
    expect((to - from + 1) * grid.metrics.columns).toBeLessThan(60);
    const box = boxAt(WS, grid, 250);
    if (!box) throw new Error('no page');
    expect(box.row).toBeGreaterThan(from);
    expect(box.row).toBeLessThan(to);
    // The page asked for stands in the middle of what is clear.
    const middle = (box.cell.top + box.cell.bottom) / 2 - scroll;
    expect(Math.abs(middle - (room.height - room.foot) / 2)).toBeLessThan(20);
    expect(rowsAt(grid, 0, room.height, 1).from).toBe(0);
    expect(rowsAt(grid, 1e6, room.height, 1).to).toBe(Math.ceil(500 / grid.metrics.columns) - 1);
  }
});
