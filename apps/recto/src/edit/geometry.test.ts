// Where the text editor draws: the shown page to user space and back, and the piece's place.
import { type PageFrame, userPointToCss } from '@pdf-editor/app-core/viewer';
import { describe, expect, test } from 'vitest';

import { EDGE, GAP_OUT, rail, snap, sys } from '../design';
import { besidePlace, bitmapPlace, cssToUser, piecePlace } from './geometry';
import { RAIL_ITEMS } from './tools';

const frame = (rotation: PageFrame['rotation']): PageFrame => ({
  size: { width: 612, height: 792 },
  originX: 0,
  originY: 0,
  rotation,
  scale: 1.5,
});

describe('cssToUser', () => {
  test.each([0, 90, 180, 270] as const)('undoes userPointToCss at rotation %i', (rotation) => {
    const f = frame(rotation);
    const user = { x: 72, y: 700 };
    const css = userPointToCss(f, user);
    const back = cssToUser(f, css);
    expect(back.x).toBeCloseTo(user.x, 6);
    expect(back.y).toBeCloseTo(user.y, 6);
  });
});

describe('bitmapPlace', () => {
  test.each([
    // The page's own turn, the shown turn, and what is left for the view to turn.
    [0, 0, 0, [150, 30]],
    [0, 90, 90, [150, 30]],
    [90, 90, 0, [30, 150]],
    [90, 180, 90, [30, 150]],
    [270, 90, 180, [30, 150]],
  ] as const)(
    'lays the preview of a page turned %i, shown at %i, by %i',
    (intrinsicRotation, rotation, rotate, [width, height]) => {
      const f = { ...frame(rotation), intrinsicRotation };
      const place = bitmapPlace(f, { x: 72, y: 700, width: 100, height: 20 });
      expect(place).toMatchObject({ width, height, rotate });
      expect({ x: place.cx, y: place.cy }).toEqual(userPointToCss(f, { x: 122, y: 710 }));
    },
  );
});

describe('piecePlace', () => {
  const s = sys('pointer');
  const left = { rect: rail(s, 'left', RAIL_ITEMS), dock: 'left' as const };
  const bottom = { rect: rail(s, 'bottom', RAIL_ITEMS), dock: 'bottom' as const };
  const pill = { x: s.W - EDGE - 180, y: s.H - EDGE - s.T, w: 180, h: s.T };
  const block = { x: 400, y: 300, w: 400, h: 60 };

  test("stands on the page pill's line, centred on the stage, wherever the block is", () => {
    const place = { x: snap((s.W - 300) / 2), y: pill.y, w: 300, h: s.T };
    expect(piecePlace(s, block, 300, pill, left)).toEqual(place);
    expect(piecePlace(s, { ...block, y: 600 }, 300, pill, left)).toEqual(place);
    // Zoomed in: a block wider than the window.
    expect(piecePlace(s, { x: -200, y: 200, w: 2000, h: 400 }, 300, pill, left)).toEqual(place);
  });

  test('keeps 8 clear of the page pill, and goes a row up where its line has no room', () => {
    const wide = s.W - 2 * EDGE - pill.w - GAP_OUT - 100;
    const p = piecePlace(s, block, wide, pill, left);
    expect(p.y).toBe(pill.y);
    expect(p.x + p.w).toBeLessThanOrEqual(pill.x - GAP_OUT);
    const q = piecePlace(s, block, s.W - 2 * EDGE - 40, pill, left);
    expect(q.y).toBe(pill.y - GAP_OUT - s.T);
  });

  test('runs along a bottom rail, centred on it, 8 above it', () => {
    const r = bottom.rect;
    const p = piecePlace(s, block, 300, pill, bottom);
    expect(p.y).toBe(r.y - GAP_OUT - s.T);
    expect(p.x).toBe(snap(r.x + (r.w - 300) / 2));
  });

  test("stands under the top bar when the block being edited reaches its place's rows", () => {
    const low = { x: 500, y: s.H - 60, w: 400, h: 40 };
    expect(piecePlace(s, low, 300, pill, left)).toEqual({
      x: snap((s.W - 300) / 2),
      y: EDGE + s.T + GAP_OUT,
      w: 300,
      h: s.T,
    });
    // Beside it on the same rows, too: the person works at the window's foot.
    expect(piecePlace(s, { ...low, x: 20, w: 200 }, 300, pill, left).y).toBe(EDGE + s.T + GAP_OUT);
    // Clear of its rows, the place holds.
    expect(piecePlace(s, { ...low, y: pill.y - GAP_OUT - 41 }, 300, pill, left).y).toBe(pill.y);
  });
});

describe('besidePlace', () => {
  const s = sys('pointer');
  const left = { rect: rail(s, 'left', RAIL_ITEMS), dock: 'left' as const };
  const bottom = { rect: rail(s, 'bottom', RAIL_ITEMS), dock: 'bottom' as const };
  const pill = { x: s.W - EDGE - 180, y: s.H - EDGE - s.T, w: 180, h: s.T };
  const mark = { x: 600, y: 300, w: 120, h: 80 };

  test('stands 8 below the selected thing, centred on it', () => {
    expect(besidePlace(s, mark, 64, pill, left)).toEqual({
      x: 600 + (120 - 64) / 2,
      y: 300 + 80 + GAP_OUT,
      w: 64,
      h: s.T,
    });
  });

  test('goes 8 above it where the rows below are the bottom pills', () => {
    const low = { ...mark, y: pill.y - GAP_OUT - 80 - 20 };
    expect(besidePlace(s, low, 64, pill, left).y).toBe(low.y - GAP_OUT - s.T);
    // Above a bottom rail too.
    const over = { ...mark, y: bottom.rect.y - 90 };
    expect(besidePlace(s, over, 64, pill, bottom).y).toBe(over.y - GAP_OUT - s.T);
  });

  test('keeps clear of the top bar, the rail and the stage edges', () => {
    // Filling the window: the lowest free row, over the thing.
    const tall = { x: 300, y: 40, w: 600, h: 900 };
    expect(besidePlace(s, tall, 64, pill, left).y).toBe(pill.y - GAP_OUT - s.T);
    // Its foot under the top bar: under the top bar.
    const high = { ...mark, y: -30 };
    expect(besidePlace(s, high, 64, pill, left).y).toBe(EDGE + s.T + GAP_OUT);
    // Past both ends of the free rows: the lowest of them.
    const top = { x: 300, y: -400, w: 200, h: 1250 };
    expect(besidePlace(s, top, 64, pill, left).y).toBe(pill.y - GAP_OUT - s.T);
    // Beside the left rail: 8 right of it.
    const byRail = { ...mark, x: 0, w: 40 };
    expect(besidePlace(s, byRail, 64, pill, left).x).toBe(left.rect.x + left.rect.w + GAP_OUT);
    // At the right edge: 16 inside it.
    const byEdge = { ...mark, x: s.W - 30 };
    expect(besidePlace(s, byEdge, 64, pill, left).x).toBe(s.W - EDGE - 64);
  });

  test('beside a right rail, 8 left of it', () => {
    const right = { rect: rail(s, 'right', RAIL_ITEMS), dock: 'right' as const };
    const byRail = { ...mark, x: s.W - 60, w: 40 };
    expect(besidePlace(s, byRail, 64, pill, right).x).toBe(right.rect.x - GAP_OUT - 64);
  });
});
