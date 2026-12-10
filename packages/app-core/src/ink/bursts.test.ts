/**
 * Pen bursts (experience-redesign spec §6.4): the join rule with each condition and its
 * boundaries (pause N, gap D, the path limit, preset, page) and the stored overrides.
 */
import type { Rect } from '@pdf-editor/document-model';
import { describe, expect, it } from 'vitest';

import {
  burstLimits,
  type BurstStroke,
  type BurstTarget,
  DEFAULT_BURST_LIMITS,
  horizontalGap,
  INK_BURST_GAP_PT,
  INK_BURST_LINE_GAP,
  INK_BURST_LINE_OVERLAP,
  INK_BURST_MAX_PATHS,
  INK_BURST_MIN_BAND_PT,
  INK_BURST_PAUSE_MS,
  type InkBurst,
  joinsBurst,
  onBurstLine,
} from './bursts';
import { DEFAULT_PRESETS } from './presets';

const T1: BurstTarget = { source: 's1' as never, pageIndex: 0, pageId: 'p1' as never };

const box = (x: number, y: number, width = 40, height = 10): Rect => ({ x, y, width, height });

function burst(over: Partial<InkBurst> = {}): InkBurst {
  const bounds = over.bounds ?? box(100, 100);
  return {
    target: T1,
    presetIndex: 0,
    preset: DEFAULT_PRESETS[0],
    bounds,
    strokes: [bounds],
    lastUpAt: 10_000,
    paths: 3,
    ...over,
  };
}

function next(over: Partial<BurstStroke> = {}): BurstStroke {
  return {
    target: T1,
    presetIndex: 0,
    preset: DEFAULT_PRESETS[0],
    // 10 pt to the right of the burst.
    bounds: box(150, 100),
    downAt: 10_400,
    ...over,
  };
}

describe('joinsBurst (spec §6.4)', () => {
  it('has the spec defaults: N = 1,500 ms, D = 36 pt, 64 paths', () => {
    expect([INK_BURST_PAUSE_MS, INK_BURST_GAP_PT, INK_BURST_MAX_PATHS]).toEqual([1500, 36, 64]);
    expect(DEFAULT_BURST_LIMITS).toEqual({ pauseMs: 1500, gapPt: 36, maxPaths: 64 });
  });

  it('joins a near stroke soon after on the same page with the same preset', () => {
    expect(joinsBurst(burst(), next())).toBe(true);
    expect(joinsBurst(null, next())).toBe(false);
  });

  it('pause: up to N joins; N + 1 ms and N + 200 ms do not', () => {
    expect(joinsBurst(burst(), next({ downAt: 10_000 + 1500 }))).toBe(true);
    expect(joinsBurst(burst(), next({ downAt: 10_000 + 1501 }))).toBe(false);
    expect(joinsBurst(burst(), next({ downAt: 10_000 + INK_BURST_PAUSE_MS + 200 }))).toBe(false);
    // A press before the last release (a second pointer) is no pause.
    expect(joinsBurst(burst(), next({ downAt: 9_900 }))).toBe(true);
  });

  it('gap: up to D across in page space joins, beyond does not', () => {
    expect(horizontalGap(box(0, 0), box(20, 5))).toBe(0);
    expect(horizontalGap(box(0, 0), box(43, 14))).toBe(3);
    expect(horizontalGap(box(50, 0), box(0, 30))).toBe(10);
    expect(joinsBurst(burst(), next({ bounds: box(140 + 36, 100) }))).toBe(true);
    expect(joinsBurst(burst(), next({ bounds: box(140 + 36.5, 100) }))).toBe(false);
    expect(joinsBurst(burst(), next({ bounds: box(100 - 40 - 36.5, 100) }))).toBe(false);
  });

  it('line: the next line of writing starts a new burst; a dot or a bar on the line joins', () => {
    expect([INK_BURST_LINE_OVERLAP, INK_BURST_LINE_GAP, INK_BURST_MIN_BAND_PT]).toEqual([
      0.3, 0.6, 4,
    ]);
    // Letters 8 pt tall on a line at y 100–108 (user space, y up).
    const word = [box(100, 100, 6, 8), box(108, 100, 6, 8), box(116, 100, 6, 8)];
    const line = burst({ strokes: word, bounds: box(100, 100, 22, 8), paths: 3 });
    // The next letter on the line, even shifted down a little: joins.
    expect(joinsBurst(line, next({ bounds: box(124, 98, 6, 8) }))).toBe(true);
    // The next line 18 pt lower (a 10 pt gap between the bands): a new burst, although it
    // is well within D = 36 pt.
    expect(joinsBurst(line, next({ bounds: box(100, 82, 6, 8) }))).toBe(false);
    // A tall letter of the next line reaching 1.5 pt into this one (< 30 % overlap): new.
    expect(joinsBurst(line, next({ bounds: box(100, 91.5, 6, 10) }))).toBe(false);
    // The dot of an i just above (its 4 pt band 1.25 pt above, ≤ 0.6 × 8 pt) and the bar of
    // a t across: join.
    expect(joinsBurst(line, next({ bounds: box(117, 111, 0.5, 0.5) }))).toBe(true);
    expect(joinsBurst(line, next({ bounds: box(114, 104, 8, 0) }))).toBe(true);
    // A dot whose band is 5.25 pt above is beyond 0.6 × 8 = 4.8 pt.
    expect(joinsBurst(line, next({ bounds: box(117, 115, 0.5, 0.5) }))).toBe(false);
    // Flat strokes (a dash, a line) 5 pt apart: their 4 pt bands are 1 pt apart, which joins;
    // 10 pt apart they do not.
    const dash = burst({ strokes: [box(100, 100, 20, 0)], bounds: box(100, 100, 20, 0) });
    expect(joinsBurst(dash, next({ bounds: box(124, 95, 20, 0) }))).toBe(true);
    expect(joinsBurst(dash, next({ bounds: box(124, 90, 20, 0) }))).toBe(false);
    // The band is the last stroke's: after a dot, the letters under it still join.
    expect(onBurstLine([...word, box(117, 111, 0, 0)], box(124, 100, 6, 8))).toBe(true);
    expect(onBurstLine([], box(0, 0, 1, 1))).toBe(true);
  });

  it('count: a burst of 63 paths takes one more, one of 64 none', () => {
    expect(joinsBurst(burst({ paths: 63 }), next())).toBe(true);
    expect(joinsBurst(burst({ paths: 64 }), next())).toBe(false);
  });

  it('preset: another preset, or the same one edited, does not join', () => {
    expect(joinsBurst(burst(), next({ presetIndex: 1, preset: DEFAULT_PRESETS[1] }))).toBe(false);
    expect(joinsBurst(burst(), next({ preset: { ...DEFAULT_PRESETS[0], width: 3 } }))).toBe(false);
  });

  it('page: another page, document page or source does not join', () => {
    expect(joinsBurst(burst(), next({ target: { ...T1, pageIndex: 1 } }))).toBe(false);
    expect(joinsBurst(burst(), next({ target: { ...T1, pageId: 'p2' as never } }))).toBe(false);
    expect(joinsBurst(burst(), next({ target: { ...T1, source: 's2' as never } }))).toBe(false);
  });

  it('takes the stored overrides', () => {
    const limits = burstLimits({ burstPauseMs: 300, burstGapPt: 6 });
    expect(limits).toEqual({ pauseMs: 300, gapPt: 6, maxPaths: 64 });
    const near = box(144, 100);
    expect(joinsBurst(burst(), next({ bounds: near, downAt: 10_300 }), limits)).toBe(true);
    expect(joinsBurst(burst(), next({ bounds: near, downAt: 10_301 }), limits)).toBe(false);
    expect(joinsBurst(burst(), next({ bounds: box(146, 100), downAt: 10_200 }), limits)).toBe(true);
    expect(joinsBurst(burst(), next({ bounds: box(147, 100), downAt: 10_200 }), limits)).toBe(
      false,
    );
    expect(burstLimits({})).toEqual(DEFAULT_BURST_LIMITS);
  });
});
