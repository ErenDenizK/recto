// Where the text editor draws: the shown page to user space and back, and the piece's place.
import { type PageFrame, userPointToCss } from '@pdf-editor/app-core/viewer';
import { describe, expect, test } from 'vitest';

import { EDGE, GAP_OUT, rail, snap, sys } from '../design';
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
