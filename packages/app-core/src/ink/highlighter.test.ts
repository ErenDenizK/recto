/**
 * The Highlighter (craft spec §5.4): the snapping rule on synthetic text (along a line →
 * Highlight quads; across lines, on paper, Alt or under 70 % coverage → free ink), the
 * Highlighter preset, and what either outcome commits. Vitest browser mode.
 */
import type { Rect } from '@pdf-editor/document-model';
import type { Glyph, TextRun } from '@pdf-editor/engine';
import { describe, expect, it } from 'vitest';

import type { PageFrame } from '../engine/page-geometry';
import {
  extendToWords,
  glyphHit,
  highlighterAnnotation,
  highlighterPath,
  SNAP_COVERAGE,
  snapHighlighter,
} from './highlighter';
import type { Point } from './ink';
import { DEFAULT_PEN_SETTINGS, highlighterIndex } from './presets';
import { textLines } from './quads';

// ---------------------------------------------------------------------------
// Synthetic text: lines of eight five-letter words, glyphs 6 × 10 pt, spaces without area
// ---------------------------------------------------------------------------

const GLYPH_W = 6;
const GLYPH_H = 10;
const SPACE_W = 3;
const LEFT = 72;
/** Bottoms of three lines, 14 pt apart. */
const LINES = [700, 686, 672] as const;
const WORDS = 8;
/** Where each line's text ends: 8 × 30 + 7 × 3 pt after LEFT. */
const RIGHT = LEFT + WORDS * 5 * GLYPH_W + (WORDS - 1) * SPACE_W;

function line(bottom: number): TextRun {
  const glyphs: Glyph[] = [];
  let x = LEFT;
  for (let w = 0; w < WORDS; w++) {
    if (w > 0) {
      glyphs.push({ text: ' ', rect: { x, y: bottom, width: 0, height: 0 }, fontSize: 12 });
      x += SPACE_W;
    }
    for (let c = 0; c < 5; c++) {
      const rect: Rect = { x, y: bottom, width: GLYPH_W, height: GLYPH_H };
      glyphs.push({ text: 'abcde'[c] ?? 'a', rect, fontSize: 12 });
      x += GLYPH_W;
    }
  }
  return {
    text: glyphs.map((g) => g.text).join(''),
    rect: { x: LEFT, y: bottom, width: x - LEFT, height: GLYPH_H },
    glyphs,
  };
}

const RUNS: readonly TextRun[] = LINES.map(line);
/** The centre of line `i`'s band. */
const mid = (i: number) => (LINES[i] ?? 0) + GLYPH_H / 2;
const WIDTH = 12;

function along(i: number, from: number, to: number, points = 12): Point[] {
  return Array.from({ length: points }, (_, k) => ({
    x: from + ((to - from) * k) / (points - 1),
    y: mid(i),
  }));
}

describe('snapping rule', () => {
  it('groups runs into lines', () => {
    const lines = textLines(RUNS);
    expect(lines.map((l) => l.runs)).toEqual([[0], [1], [2]]);
    expect(lines.every((l) => l.dir === 'h')).toBe(true);
  });

  it('a glyph is hit when the band covers half its height at its centre', () => {
    const glyph = { x: 100, y: 700, width: 6, height: 10 };
    const path = [
      { x: 90, y: 0 },
      { x: 120, y: 0 },
    ];
    // The band's top edge at 700 + 5: half the glyph.
    expect(
      glyphHit(
        glyph,
        'h',
        path.map((p) => ({ ...p, y: 699 })),
        6,
      ),
    ).toBe(true);
    // Its top edge at 704: 40 % of the glyph.
    expect(
      glyphHit(
        glyph,
        'h',
        path.map((p) => ({ ...p, y: 698 })),
        6,
      ),
    ).toBe(false);
    // Outside the centre line's extent: not hit, however covered.
    expect(
      glyphHit(
        glyph,
        'h',
        [
          { x: 60, y: 705 },
          { x: 102, y: 705 },
        ],
        6,
      ),
    ).toBe(false);
  });

  it('a stroke along a line becomes a Highlight from its first to its last hit glyph', () => {
    const result = snapHighlighter(RUNS, along(0, LEFT + 1, RIGHT - 1), WIDTH);
    expect(result).toEqual({
      kind: 'highlight',
      quads: [{ x: LEFT, y: LINES[0], width: RIGHT - LEFT, height: GLYPH_H }],
      lines: 1,
    });
    // Starting in the third word with less than half of it covered (its last two glyphs): the
    // quad starts at its first hit glyph.
    const start = LEFT + 2 * 33 + 20;
    const partial = snapHighlighter(RUNS, along(0, start, RIGHT - 1), WIDTH);
    expect(partial.kind).toBe('highlight');
    if (partial.kind !== 'highlight') return;
    expect(partial.quads[0]?.x).toBe(LEFT + 2 * 33 + 18);
    expect(partial.quads[0]?.x).toBeLessThanOrEqual(start);
  });

  it('a highlight extends to the word boundary when more than half of the word is covered', () => {
    // Three of the third word's five glyphs at the start, four of the last word's at the end.
    const start = LEFT + 2 * 33 + 14;
    const end = RIGHT - GLYPH_W - 2;
    const result = snapHighlighter(RUNS, along(0, start, end), WIDTH);
    expect(result.kind).toBe('highlight');
    if (result.kind !== 'highlight') return;
    const quad = result.quads[0];
    expect(quad?.x).toBe(LEFT + 2 * 33);
    expect((quad?.x ?? 0) + (quad?.width ?? 0)).toBe(RIGHT);
    // Two of the last word's glyphs (less than half): the end stays at the last hit glyph.
    const short = snapHighlighter(RUNS, along(0, LEFT + 1, RIGHT - 3 * GLYPH_W - 2), WIDTH);
    expect(short.kind).toBe('highlight');
    if (short.kind !== 'highlight') return;
    const q = short.quads[0];
    expect((q?.x ?? 0) + (q?.width ?? 0)).toBe(RIGHT - 3 * GLYPH_W);
  });

  it('words end at spaces or, without space glyphs, at wide gaps; the wider share counts', () => {
    // "we" "ok": no space glyphs, a 4 pt gap between the words; 'w' is wider than 'e'.
    const g = (flat: number, lo: number, hi: number, text: string) => ({
      flat,
      lo,
      hi,
      text,
      fontSize: 10,
    });
    const order = [g(0, 0, 7, 'w'), g(1, 7, 11, 'e'), g(2, 15, 20, 'o'), g(3, 20, 25, 'k')];
    // Only 'w' hit: 7 of 11 covered, so the word is taken whole.
    expect(extendToWords(order, 0, 0)).toEqual([0, 1]);
    // Only 'e' hit: 4 of 11, so it stays.
    expect(extendToWords(order, 1, 1)).toEqual([1, 1]);
    // 'e' to 'o': 'e' alone at the start (stays), 'o' is half of "ok" (not more): stays.
    expect(extendToWords(order, 1, 2)).toEqual([1, 2]);
    // A space glyph ends a word even without a gap.
    const spaced = [g(0, 0, 5, 'a'), g(1, 5, 5, ' '), g(2, 5, 10, 'b'), g(3, 10, 15, 'c')];
    expect(extendToWords(spaced, 0, 3)).toEqual([0, 3]);
    expect(extendToWords(spaced, 2, 2)).toEqual([2, 2]);
  });

  it('a slightly wavy or sloped stroke along a line still snaps', () => {
    const path = along(1, LEFT + 2, RIGHT - 2, 40).map((p, k) => ({
      x: p.x,
      y: p.y + Math.sin(k / 3) * 1.5 + (k / 40) * 2,
    }));
    const result = snapHighlighter(RUNS, path, WIDTH);
    expect(result.kind).toBe('highlight');
    if (result.kind === 'highlight') expect(result.quads[0]?.y).toBe(LINES[1]);
  });

  it('two lines drawn in one stroke give one quad per line', () => {
    const path = [...along(0, LEFT + 1, RIGHT - 1), ...along(1, RIGHT - 1, LEFT + 1)];
    const result = snapHighlighter(RUNS, path, WIDTH);
    expect(result.kind).toBe('highlight');
    if (result.kind !== 'highlight') return;
    expect(result.lines).toBe(2);
    expect(result.quads.map((q) => q.y)).toEqual([LINES[0], LINES[1]]);
  });

  it('a stroke across lines stays ink', () => {
    const down = [
      { x: 110, y: mid(0) + 10 },
      { x: 110, y: mid(2) - 10 },
    ];
    expect(snapHighlighter(RUNS, down, WIDTH)).toEqual({ kind: 'ink', reason: 'off-text' });
    // At 45° over the text: it crosses the lines, it does not run along them.
    const diagonal = [
      { x: 120, y: mid(0) + 6 },
      { x: 160, y: mid(2) - 6 },
    ];
    expect(snapHighlighter(RUNS, diagonal, WIDTH).kind).toBe('ink');
    // Along the gap between two lines: the band covers neither line's glyphs by half.
    const between = along(0, LEFT + 1, RIGHT - 1).map((p) => ({ ...p, y: 698 }));
    expect(snapHighlighter(RUNS, between, WIDTH).kind).toBe('ink');
  });

  it('a stroke on paper, or on a page without text, stays ink', () => {
    expect(
      snapHighlighter(
        RUNS,
        along(0, LEFT, RIGHT).map((p) => ({ ...p, y: 500 })),
        WIDTH,
      ),
    ).toEqual({ kind: 'ink', reason: 'off-text' });
    expect(snapHighlighter([], along(0, LEFT, RIGHT), WIDTH)).toEqual({
      kind: 'ink',
      reason: 'no-text',
    });
  });

  it('Alt at release forces ink', () => {
    expect(snapHighlighter(RUNS, along(0, LEFT + 1, RIGHT - 1), WIDTH, { alt: true })).toEqual({
      kind: 'ink',
      reason: 'alt',
    });
  });

  it('coverage just under 70 % stays ink; just over snaps', () => {
    // The text covers [LEFT, RIGHT]; the stroke runs on past its end on the same line.
    const start = LEFT + 1;
    const covered = RIGHT - start;
    const under = start + covered / (SNAP_COVERAGE - 0.01);
    const over = start + covered / (SNAP_COVERAGE + 0.01);
    expect(snapHighlighter(RUNS, along(0, start, under, 2), WIDTH).kind).toBe('ink');
    expect(snapHighlighter(RUNS, along(0, start, over, 2), WIDTH).kind).toBe('highlight');
  });

  it('a short wobble into the next line does not count as crossing it', () => {
    const path = [
      ...along(0, LEFT + 1, 250),
      { x: 252, y: mid(0) - 8 },
      { x: 254, y: mid(0) },
      ...along(0, 256, RIGHT - 1),
    ];
    const result = snapHighlighter(RUNS, path, WIDTH);
    expect(result.kind).toBe('highlight');
    if (result.kind === 'highlight') expect(result.lines).toBe(1);
  });
});

describe('the Highlighter preset and its commit', () => {
  const FRAME: PageFrame = {
    size: { width: 612, height: 792 },
    originX: 0,
    originY: 0,
    rotation: 0,
    scale: 1,
  };
  const STYLE = { color: '#FFEA00', opacity: 0.4, strokeWidth: WIDTH };

  it('the Highlighter is the fourth preset', () => {
    expect(highlighterIndex(DEFAULT_PEN_SETTINGS)).toBe(3);
  });

  it('a snapped stroke commits a Highlight, opaque, its rect the union of its quads', () => {
    const path = [...along(0, LEFT + 1, RIGHT - 1), ...along(1, RIGHT - 1, LEFT + 1)];
    const outcome = snapHighlighter(RUNS, path, WIDTH);
    expect(highlighterAnnotation(outcome, path, 2, STYLE)).toEqual({
      kind: 'highlight',
      pageIndex: 2,
      quads: [
        { x: LEFT, y: LINES[0], width: RIGHT - LEFT, height: GLYPH_H },
        { x: LEFT, y: LINES[1], width: RIGHT - LEFT, height: GLYPH_H },
      ],
      rect: { x: LEFT, y: LINES[1], width: RIGHT - LEFT, height: LINES[0] - LINES[1] + GLYPH_H },
      color: '#FFEA00',
      opacity: 1,
    });
  });

  it('free ink commits with Multiply at the constant width', () => {
    // A tap: CSS px through the frame (y flips), then a short dot.
    const path = highlighterPath(
      {
        points: [{ x: 100, y: 92 }],
        widths: [WIDTH],
        pointerType: 'mouse',
        widthSource: 'constant',
        straight: false,
      },
      FRAME,
      WIDTH,
    );
    expect(path).toEqual([
      { x: 100, y: 700 },
      { x: 100.5, y: 700 },
    ]);
    const draft = highlighterAnnotation({ kind: 'ink', reason: 'off-text' }, path, 0, STYLE);
    expect(draft).toMatchObject({
      kind: 'ink',
      opacity: 1,
      blendMode: 'multiply',
      strokeWidth: WIDTH,
      widths: [[WIDTH, WIDTH]],
    });
  });
});
