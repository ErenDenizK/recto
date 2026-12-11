// Where the text editor draws: the shown page to user space and back, and the piece's place.
import { type PageFrame, userPointToCss } from '@pdf-editor/app-core/viewer';
import { describe, expect, test } from 'vitest';

import { EDGE, GAP_OUT, rail, sys } from '../design';
import { cssToUser, piecePlace } from './geometry';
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

describe('piecePlace', () => {
  const s = sys('pointer');
  const left = { rect: rail(s, 'left', RAIL_ITEMS), dock: 'left' as const };
  const bottom = { rect: rail(s, 'bottom', RAIL_ITEMS), dock: 'bottom' as const };

  test('sits 8 below the block, at its left edge', () => {
    const anchor = { x: 400, y: 300, w: 400, h: 60 };
    expect(piecePlace(s, anchor, 200, left)).toEqual({
      x: 400,
      y: 300 + 60 + GAP_OUT,
      w: 200,
      h: s.T,
    });
  });

  test('goes 8 above the block when the bottom band leaves no room below', () => {
    const anchor = { x: 400, y: 760, w: 400, h: 40 };
    expect(piecePlace(s, anchor, 200, left).y).toBe(760 - GAP_OUT - s.T);
  });

  test('never goes under the top band', () => {
    const tall = { x: 400, y: -500, w: 400, h: 2000 };
    expect(piecePlace(s, tall, 200, left).y).toBe(EDGE + s.T + GAP_OUT);
    const high = { x: 400, y: -500, w: 400, h: 520 };
    expect(piecePlace(s, high, 200, left).y).toBe(EDGE + s.T + GAP_OUT);
  });

  test('keeps 8 clear of a left rail and 16 from the right edge', () => {
    const r = left.rect;
    expect(piecePlace(s, { x: 0, y: 400, w: 100, h: 20 }, 200, left).x).toBe(r.x + r.w + GAP_OUT);
    expect(piecePlace(s, { x: 1400, y: 400, w: 30, h: 20 }, 200, left).x).toBe(s.W - EDGE - 200);
  });

  test('stays above a bottom rail and the page pill', () => {
    const p = piecePlace(s, { x: 400, y: 880, w: 400, h: 15 }, 200, bottom);
    expect(p.y + p.h).toBeLessThanOrEqual(bottom.rect.y - GAP_OUT);
    const q = piecePlace(s, { x: 1200, y: 790, w: 200, h: 15 }, 200, left);
    expect(q.y + q.h).toBeLessThanOrEqual(s.H - EDGE - s.T - GAP_OUT);
  });
});
