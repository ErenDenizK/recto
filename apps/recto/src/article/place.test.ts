import type { PicturePiece } from '@pdf-editor/app-core/article';
import { expect, test } from 'vitest';

import { moved, pictureWidth, pieceAt, standingAt } from './place';

test('from the pages: the nearest piece that starts at or before the line', () => {
  expect(pieceAt([0.1, 0.3, 0.6], 0.5)).toBe(1);
  expect(pieceAt([0.1, 0.3, 0.6], 0.3)).toBe(1);
  expect(pieceAt([0.1, 0.3], 0.05)).toBe(-1);
  // Two columns: the second begins at the top again.
  expect(pieceAt([0.1, 0.5, 0.12, 0.4], 0.45)).toBe(3);
});

test('back to the pages: the last page that starts at or over the line', () => {
  const tops = [-900, -200, 300, 800];
  const at = (line: number) => standingAt(tops.length, (i) => tops[i] ?? 0, line);
  expect(at(0)).toBe(1);
  expect(at(300)).toBe(2);
  expect(at(-1000)).toBe(0);
  expect(at(5000)).toBe(3);
});

test('what grows over the line is scrolled away; one that is gone leaves it to the next', () => {
  const tops = new Map([
    ['a', undefined],
    ['b', 260],
  ]);
  const topOf = (el: string) => tops.get(el);
  expect(moved([{ el: 'b', top: 20 }], topOf)).toBe(240);
  expect(
    moved(
      [
        { el: 'a', top: 0 },
        { el: 'b', top: 250 },
      ],
      topOf,
    ),
  ).toBe(10);
  expect(moved([{ el: 'a', top: 0 }], topOf)).toBe(0);
});

test('a picture’s letters are as large as the text, and never under 11 px in a table', () => {
  const picture = (shows: PicturePiece['shows'], letters?: number): PicturePiece => ({
    kind: 'picture',
    y: 0,
    shows,
    box: { left: 0, top: 0, width: 200, height: 100 },
    ...(letters === undefined ? {} : { letters }),
  });
  expect(pictureWidth(picture('figure', 5), 10)).toBe('min(100%, 20em)');
  expect(pictureWidth(picture('table'), 10)).toBe('min(100%, 20em)');
  expect(pictureWidth(picture('table', 5), 10)).toBe('max(min(100%, 20em), 440px)');
  expect(pictureWidth(picture('code', 10), 10)).toBe('max(min(100%, 20em), 220px)');
});
