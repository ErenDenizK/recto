/**
 * Straight pen lines (craft spec §5.6; motion-2026-10/ink-shapes.md): the hold rule (timing
 * threshold, tolerance per pointer, a press held before moving), Shift's 45° steps, and a
 * Shift line with the Highlighter along text becoming a Highlight by the usual rule. The hold
 * on a running stroke is in `stroke.test.ts`.
 */
import type { Rect } from '@pdf-editor/document-model';
import type { Glyph, TextRun } from '@pdf-editor/engine';
import { describe, expect, it } from 'vitest';

import type { PageFrame } from '../engine/page-geometry';
import { highlighterPath, snapHighlighter } from './highlighter';
import {
  HOLD_PEN_PX,
  HOLD_STRAIGHTEN_MS,
  HOLD_STRAIGHTEN_PX,
  HOLD_TOUCH_PX,
  HOLD_WRITING_MS,
  holdRadius,
  HoldStill,
  straightEnd,
  WRITING_GAP_MS,
} from './straighten';
import type { InkStrokeInput } from './stroke';

describe('the hold rule', () => {
  it('is due 500 ms after the pointer last left its 3 px circle', () => {
    const hold = new HoldStill();
    expect(HOLD_STRAIGHTEN_MS).toBe(500);
    expect(HOLD_STRAIGHTEN_PX).toBe(3);
    hold.begin(0, 0, 1000);
    // Nothing drawn yet: a press held still is not a stroke to straighten.
    expect(hold.remaining(5000)).toBe(Number.POSITIVE_INFINITY);
    hold.add(20, 0, 1100);
    expect(hold.remaining(1100)).toBe(500);
    expect(hold.remaining(1599)).toBe(1);
    expect(hold.remaining(1600)).toBe(0);
  });

  it('moves within the tolerance keep the hold; one beyond restarts it', () => {
    const hold = new HoldStill();
    hold.begin(0, 0, 0);
    hold.add(30, 0, 100);
    hold.add(32, 1, 200);
    hold.add(29, -2, 300);
    hold.add(30 + HOLD_STRAIGHTEN_PX, 0, 400);
    expect(hold.remaining(600)).toBe(0);
    hold.add(34, 0, 650);
    expect(hold.remaining(650)).toBe(500);
  });

  it('pens and fingers may tremble more than a mouse; writing holds longer', () => {
    expect(holdRadius('mouse')).toBe(HOLD_STRAIGHTEN_PX);
    expect(holdRadius('pen')).toBe(HOLD_PEN_PX);
    expect(holdRadius('touch')).toBe(HOLD_TOUCH_PX);
    expect(HOLD_WRITING_MS).toBeGreaterThan(HOLD_STRAIGHTEN_MS);
    expect(WRITING_GAP_MS).toBe(600);
  });

  it('Shift snaps the end to 45° steps; a hold keeps it as it is', () => {
    const start = { x: 0, y: 0 };
    const end = straightEnd(start, { x: 100, y: 8 }, true);
    expect(end.x).toBeCloseTo(Math.hypot(100, 8), 6);
    expect(end.y).toBeCloseTo(0, 6);
    const diagonal = straightEnd(start, { x: 50, y: 46 }, true);
    expect(diagonal.x).toBeCloseTo(diagonal.y, 6);
    expect(straightEnd(start, { x: 100, y: 8 }, false)).toEqual({ x: 100, y: 8 });
  });
});

// ---------------------------------------------------------------------------
// The Highlighter
// ---------------------------------------------------------------------------

/** One line of text: glyphs 6 × 10 pt from x = 72, bottom at y = 700. */
function textRun(): TextRun {
  const glyphs: Glyph[] = [];
  for (let i = 0; i < 40; i++) {
    const rect: Rect = { x: 72 + i * 6, y: 700, width: 6, height: 10 };
    glyphs.push({ text: 'a', rect, fontSize: 12 });
  }
  return {
    text: 'a'.repeat(40),
    rect: { x: 72, y: 700, width: 240, height: 10 },
    glyphs,
  };
}

describe('Shift with the Highlighter', () => {
  it('a slanted Shift stroke along a line snaps level and becomes a Highlight', () => {
    // An identity-like frame: CSS px = pt, y down from the top of a 792 pt page.
    const frame: PageFrame = {
      size: { width: 612, height: 792 },
      originX: 0,
      originY: 0,
      rotation: 0,
      scale: 1,
    };
    // From the line's centre (y = 705 pt, 87 CSS px from the top), slanting 13° down: free
    // ink as drawn, a level line along the text with Shift.
    const slanted: InkStrokeInput = {
      points: [
        { x: 80, y: 87 },
        { x: 300, y: 140 },
      ],
      widths: [12, 12],
      pointerType: 'mouse',
      widthSource: 'constant',
      straight: false,
    };
    const free = highlighterPath(slanted, frame, 12);
    expect(snapHighlighter([textRun()], free, 12, { alt: false }).kind).toBe('ink');
    const level = highlighterPath({ ...slanted, straight: true }, frame, 12);
    expect(level).toHaveLength(2);
    expect(level[1]?.y).toBeCloseTo(level[0]?.y ?? 0, 6);
    expect(snapHighlighter([textRun()], level, 12, { alt: false }).kind).toBe('highlight');
  });
});
