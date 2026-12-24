// Where the pill of a selection stands (DSN-164): by the text, never over it.
import { describe, expect, test } from 'vitest';

import type { Rect } from '../../design';
import { pillPlace } from './pill-place';

const ROOM: Rect = { x: 16, y: 72, w: 1408, h: 764 };
const SIZE = { w: 200, h: 48 };
const row = (y: number, x = 400, w = 600): Rect => ({ x, y, w, h: 20 });

const covers = (pill: Rect, rows: readonly Rect[]) =>
  rows.some(
    (r) =>
      pill.x < r.x + r.w && r.x < pill.x + pill.w && pill.y < r.y + r.h && r.y < pill.y + pill.h,
  );

describe('with a mouse', () => {
  test('8 under the last row, centred on it', () => {
    const rows = [row(300), row(320), row(340, 400, 100)];
    expect(pillPlace(rows, SIZE, ROOM, false)).toEqual({
      rect: { x: 350, y: 368, ...SIZE },
      tipSide: 'bottom',
    });
  });

  test('8 over the first row where there is no room under the last', () => {
    expect(pillPlace([row(760), row(780)], SIZE, ROOM, false)).toEqual({
      rect: { x: 600, y: 704, ...SIZE },
      tipSide: 'top',
    });
  });

  test('inside the edges for a word at one', () => {
    expect(pillPlace([row(300, 20, 30)], SIZE, ROOM, false)?.rect.x).toBe(16);
    expect(pillPlace([row(300, 1390, 30)], SIZE, ROOM, false)?.rect.x).toBe(1224);
  });

  test('beside a selection as tall as the window, and nowhere without room', () => {
    const tall = (x: number, w: number) =>
      Array.from({ length: 40 }, (_, i) => row(70 + i * 20, x, w));
    expect(pillPlace(tall(400, 600), SIZE, ROOM, false)?.rect.x).toBe(1008);
    expect(pillPlace(tall(700, 600), SIZE, ROOM, false)?.rect.x).toBe(492);
    expect(pillPlace(tall(100, 1240), SIZE, ROOM, false)).toBeNull();
  });
});

describe('with a finger', () => {
  test('clear of the handles under the text', () => {
    expect(pillPlace([row(300)], SIZE, ROOM, true)?.rect.y).toBe(348);
  });

  test('over it only above the system’s menu', () => {
    expect(pillPlace([row(780)], SIZE, ROOM, true)?.rect.y).toBe(672);
  });
});

test('it never covers what is selected', () => {
  for (const touch of [false, true]) {
    for (let from = -100; from < 900; from += 37) {
      for (let count = 1; count < 60; count += 7) {
        const rows = Array.from({ length: count }, (_, i) =>
          row(from + i * 20, 80 + (i % 3) * 300, 300),
        );
        const place = pillPlace(rows, SIZE, ROOM, touch);
        if (place) expect(covers(place.rect, rows)).toBe(false);
      }
    }
  }
});
