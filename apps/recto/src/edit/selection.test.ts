// The selection box's drags (DSN-112): the body moves within the page, a corner keeps the
// ratio, a side stretches.
import { describe, expect, test } from 'vitest';

import type { PageFrame } from '@pdf-editor/app-core/viewer';

import { dragBox, gripArea, isCorner, keepCentreIn, sizeBox, userOffset } from './selection';

const box = { left: 100, top: 100, width: 200, height: 100 };
const page = { left: 0, top: 0, width: 600, height: 800 };

describe('dragBox', () => {
  test('moves the box with the body', () => {
    expect(dragBox(box, 'body', 30, -20, page)).toEqual({ ...box, left: 130, top: 80 });
  });

  test('keeps the centre on the page, however far the body goes', () => {
    expect(dragBox(box, 'body', -1000, 2000, page)).toEqual({
      left: -100,
      top: 750,
      width: 200,
      height: 100,
    });
    // A box that may leave partly, but never wholly.
    expect(dragBox(box, 'body', 395, 0, page).left).toBe(495);
    expect(dragBox(box, 'body', 395, 0).left).toBe(495);
  });

  test('keeps the ratio from a corner', () => {
    const r = dragBox(box, 'se', 100, 0);
    expect(r).toEqual({ left: 100, top: 100, width: 300, height: 150 });
    const nw = dragBox(box, 'nw', 50, 50);
    expect(nw.width / nw.height).toBeCloseTo(2, 6);
    // The opposite corner stays.
    expect(nw.left + nw.width).toBeCloseTo(300, 6);
    expect(nw.top + nw.height).toBeCloseTo(200, 6);
  });

  test('stretches from a side, the other axis untouched', () => {
    expect(dragBox(box, 'e', 40, 25)).toEqual({ ...box, width: 240 });
    expect(dragBox(box, 'n', 40, -25)).toEqual({ ...box, top: 75, height: 125 });
  });

  test('keeps the whole box on the page when told to (a shape), moved or sized', () => {
    expect(dragBox(box, 'body', 1000, -1000, page, page)).toEqual({ ...box, left: 400, top: 0 });
    // A side stops at the page's edge; a corner too, keeping its ratio about the corner it holds.
    expect(dragBox(box, 'e', 900, 0, page, page)).toEqual({ ...box, width: 500 });
    expect(dragBox(box, 'n', 0, -300, page, page)).toEqual({ ...box, top: 0, height: 200 });
    const se = dragBox(box, 'se', 900, 900, page, page);
    expect(se).toEqual({ left: 100, top: 100, width: 500, height: 250 });
    const nw = dragBox(box, 'nw', -900, -50, page, page);
    expect(nw.left).toBeCloseTo(0, 6);
    expect(nw.top).toBeCloseTo(50, 6);
    expect(nw.left + nw.width).toBeCloseTo(300, 6);
    expect(nw.top + nw.height).toBeCloseTo(200, 6);
    // Within the page, nothing changes.
    expect(dragBox(box, 'se', 20, 0, page, page)).toEqual(dragBox(box, 'se', 20, 0, page));
  });

  test('never turns a box inside out', () => {
    const r = dragBox(box, 'w', 500, 0);
    expect(r.width).toBeGreaterThan(0);
    expect(r.left + r.width).toBe(300);
  });
});

describe('the handles', () => {
  test('four corners keep the ratio, four sides do not', () => {
    expect((['nw', 'ne', 'se', 'sw'] as const).every(isCorner)).toBe(true);
    expect((['n', 'e', 's', 'w'] as const).some(isCorner)).toBe(false);
  });
});

describe('keepCentreIn', () => {
  test('leaves a box whose centre is inside as it is', () => {
    expect(keepCentreIn(box, page)).toBe(box);
  });
});

describe('sizeBox', () => {
  test('a key sizes about the middle, the ratio kept', () => {
    const larger = sizeBox(box, 1, page);
    expect(larger.width).toBeCloseTo(210);
    expect(larger.height).toBeCloseTo(105);
    expect(larger.left + larger.width / 2).toBeCloseTo(200);
    expect(larger.top + larger.height / 2).toBeCloseTo(150);
    expect(sizeBox(larger, -1, page).width).toBeCloseTo(200);
  });

  test('no larger than its page, and whole on it; no smaller than a press takes', () => {
    const wide = { left: 0, top: 400, width: 590, height: 295 };
    expect(sizeBox(wide, 1, page)).toMatchObject({ left: 0, width: 600, height: 300 });
    const least = { left: 100, top: 100, width: 24, height: 12 };
    expect(sizeBox(least, -1, page)).toEqual(least);
  });
});

describe('gripArea', () => {
  test('a thin box is taken across at least MIN_GRIP, about its centre', () => {
    expect(gripArea({ width: 300, height: 4 })).toEqual({
      left: 0,
      top: -10,
      right: 0,
      bottom: -10,
    });
    expect(gripArea({ width: 10, height: 30 })).toEqual({ left: -7, top: 0, right: -7, bottom: 0 });
  });
});

describe('userOffset', () => {
  const frame = (rotation: PageFrame['rotation']): PageFrame => ({
    size: { width: 612, height: 792 },
    originX: 0,
    originY: 0,
    rotation,
    scale: 1.5,
  });
  const right = { ...box, left: box.left + 3 };
  test('a nudge on the screen is its offset in user space, the page turned or not', () => {
    expect(userOffset(frame(0), box, right)).toEqual({ x: 2, y: 0 });
    expect(userOffset(frame(90), box, right)).toEqual({ x: 0, y: 2 });
  });
});
