// The reader's reading of the model: displayed size and total rotation of a page.
import { expect, test } from 'vitest';

import { pageGeometry, type VirtualPage, type Workspace } from './model';

const ws = {
  sources: {
    s: {
      pages: [
        { size: { width: 595, height: 842 }, rotation: 0 },
        { size: { width: 595, height: 842 }, rotation: 90 },
      ],
    },
  },
} as unknown as Workspace;

const page = (index: number, extra: Partial<VirtualPage> = {}) =>
  ({
    id: `p${index}`,
    ref: { kind: 'source', source: 's', index },
    rotation: 0,
    overlays: [],
    ...extra,
  }) as unknown as VirtualPage;

test('a quarter turn, the page’s own or the model’s, swaps width and height', () => {
  expect(pageGeometry(ws, page(0))).toEqual({ size: { width: 595, height: 842 }, rotation: 0 });
  expect(pageGeometry(ws, page(1))).toEqual({ size: { width: 842, height: 595 }, rotation: 90 });
  expect(pageGeometry(ws, page(1, { rotation: 90 }))).toEqual({
    size: { width: 595, height: 842 },
    rotation: 180,
  });
  expect(pageGeometry(ws, page(0, { rotation: 270 })).size).toEqual({ width: 842, height: 595 });
});

test('a resize, then a crop, then the source size; an unknown source falls back to Letter', () => {
  const resize = { width: 300, height: 200, mode: 'fit', anchor: 'center' };
  expect(pageGeometry(ws, page(0, { resize } as Partial<VirtualPage>)).size).toEqual({
    width: 300,
    height: 200,
  });
  const cropBox = { x: 10, y: 10, width: 100, height: 400 };
  expect(pageGeometry(ws, page(0, { cropBox })).size).toEqual({ width: 100, height: 400 });
  const lost = {
    id: 'x',
    ref: { kind: 'source', source: 'gone', index: 0 },
    rotation: 0,
    overlays: [],
  } as unknown as VirtualPage;
  expect(pageGeometry(ws, lost).size).toEqual({ width: 612, height: 792 });
});
