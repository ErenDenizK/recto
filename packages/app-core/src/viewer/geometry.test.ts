/**
 * Coordinate mapping against the formulas (all four rotations, CropBox origin). The old app
 * also checks it against PDFium's own rendering (`viewer/geometry.test.ts` there: a glyph box
 * mapped to CSS lands on ink); that half needs the engine, which this package does not hold.
 */
import type { Rect, Rotation } from '@pdf-editor/document-model';
import { describe, expect, it } from 'vitest';

import {
  displayedSize,
  displayRectToUser,
  lineAngle,
  type PageFrame,
  userRectToCss,
} from './geometry';

const A4 = { width: 595.28, height: 841.89 };

function frame(rotation: Rotation, extra: Partial<PageFrame> = {}): PageFrame {
  return { size: A4, originX: 0, originY: 0, rotation, scale: 1, ...extra };
}

describe('userRectToCss (formulas)', () => {
  // A 100 x 20 box whose lower-left corner is 72 pt from the left and 60 pt from the top.
  const rect: Rect = { x: 72, y: A4.height - 80, width: 100, height: 20 };

  it('maps without rotation: y flips, origin top-left', () => {
    expect(userRectToCss(frame(0), rect)).toEqual({ left: 72, top: 60, width: 100, height: 20 });
  });

  it('maps a quarter turn clockwise: the top edge goes to the right', () => {
    const box = userRectToCss(frame(90), rect);
    // 60 pt below the top edge becomes 60 pt left of the right edge.
    expect(displayedSize(frame(90)).width - (box.left + box.width)).toBeCloseTo(60);
    expect(box.top).toBeCloseTo(72);
    expect([box.width, box.height]).toEqual([20, 100]);
  });

  it('maps a half turn: everything mirrors in both axes', () => {
    const box = userRectToCss(frame(180), rect);
    expect(box.left).toBeCloseTo(A4.width - 172);
    expect(box.top).toBeCloseTo(A4.height - 80);
  });

  it('maps three quarter turns: the top edge goes to the left', () => {
    const box = userRectToCss(frame(270), rect);
    expect(box.left).toBeCloseTo(60);
    expect(box.top).toBeCloseTo(A4.width - 172);
    expect([box.width, box.height]).toEqual([20, 100]);
  });

  it('subtracts the CropBox origin and applies the scale', () => {
    const cropped = frame(0, {
      size: { width: 468, height: 576 },
      originX: 72,
      originY: 144,
      scale: 2,
    });
    const box = userRectToCss(cropped, { x: 100, y: 650, width: 50, height: 10 });
    expect(box).toEqual({ left: 56, top: 2 * (144 + 576 - 660), width: 100, height: 20 });
  });

  it('displayRectToUser inverts userRectToCss at every rotation', () => {
    for (const rotation of [0, 90, 180, 270] as const) {
      const f = frame(rotation, { originX: 10, originY: 20 });
      const box = userRectToCss(f, rect);
      const back = displayRectToUser(f, box);
      expect(back.x).toBeCloseTo(rect.x + 0);
      expect(back.width).toBeCloseTo(rect.width);
      // The origin shifts the input once and the output once: round trip holds.
      const again = userRectToCss(f, back);
      expect(again.left).toBeCloseTo(box.left);
      expect(again.top).toBeCloseTo(box.top);
    }
  });

  it('reads a horizontal user-space line in the direction the page is turned', () => {
    const glyphs = [
      { rect: { x: 72, y: 700, width: 10, height: 12 } },
      { rect: { x: 150, y: 700, width: 10, height: 12 } },
    ];
    expect([0, 90, 180, 270].map((r) => lineAngle(frame(r as Rotation), glyphs))).toEqual([
      0, 90, 180, 270,
    ]);
    // Text drawn upward in user space (rotated content) on an unrotated page.
    const up = [
      { rect: { x: 72, y: 100, width: 12, height: 10 } },
      { rect: { x: 72, y: 300, width: 12, height: 10 } },
    ];
    expect(lineAngle(frame(0), up)).toBe(270);
  });
});
