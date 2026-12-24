/** Annotation geometry: user space and CSS on rotated pages, note icons, text-mark quads. */
import type { TextRun } from '@pdf-editor/engine';
import { describe, expect, it } from 'vitest';

import { cssPointToUser, userToCss } from '../ink/commit';
import { mergeLineQuads } from '../ink/quads';
import type { PageFrame } from '../viewer/geometry';
import { dragShapeDraft, lineRect, textMarkDraft } from './drafts';
import { correctRotatedRect } from './engine-quirks';
import {
  cssBoxToUser,
  displayRect,
  dragAnnotation,
  noteIconRect,
  noteRectForIcon,
  rectToCss,
  resizeAnnotation,
  translateAnnotation,
} from './geometry';

const A4 = { width: 595.28, height: 841.89 };
const frame = (rotation: 0 | 90 | 180 | 270, scale = 2) => ({
  size: A4,
  originX: 0,
  originY: 0,
  rotation,
  scale,
});

describe('page geometry', () => {
  it('maps CSS points to unrotated user space for every rotation', () => {
    // The top-left corner of the displayed page.
    expect(cssPointToUser(frame(0), { x: 0, y: 0 })).toEqual({ x: 0, y: A4.height });
    expect(cssPointToUser(frame(90), { x: 0, y: 0 })).toEqual({ x: 0, y: 0 });
    expect(cssPointToUser(frame(180), { x: 0, y: 0 })).toEqual({ x: A4.width, y: 0 });
    expect(cssPointToUser(frame(270), { x: 0, y: 0 })).toEqual({ x: A4.width, y: A4.height });
  });

  it('round-trips rectangles through CSS on rotated pages', () => {
    const rect = { x: 100, y: 200, width: 50, height: 30 };
    for (const rotation of [0, 90, 180, 270] as const) {
      const f = frame(rotation, 1.5);
      const back = cssBoxToUser(f, rectToCss(f, rect));
      expect(back.x).toBeCloseTo(rect.x, 6);
      expect(back.y).toBeCloseTo(rect.y, 6);
      expect(back.width).toBeCloseTo(rect.width, 6);
      expect(back.height).toBeCloseTo(rect.height, 6);
    }
  });

  it('on a /Rotate 90 page a CSS box maps with axes swapped', () => {
    // Displayed 841.89 × 595.28; CSS x runs along user y, CSS y along user x.
    const rect = cssBoxToUser(frame(90, 1), { left: 200, top: 100, width: 80, height: 40 });
    expect(rect).toEqual({ x: 100, y: 200, width: 40, height: 80 });
  });

  it('moves and resizes annotations with their geometry', () => {
    const ink = {
      id: 'a',
      kind: 'ink' as const,
      pageIndex: 0,
      rect: { x: 0, y: 0, width: 10, height: 10 },
      strokeWidth: 1,
      paths: [
        [
          { x: 0, y: 0 },
          { x: 10, y: 10 },
        ],
      ],
    };
    const moved = translateAnnotation(ink, 5, -2);
    expect(moved.kind === 'ink' && moved.paths[0]).toEqual([
      { x: 5, y: -2 },
      { x: 15, y: 8 },
    ]);
    const big = resizeAnnotation(ink, ink.rect, { x: 0, y: 0, width: 20, height: 20 });
    expect(big.rect).toEqual({ x: 0, y: 0, width: 20, height: 20 });
    expect(big.kind === 'ink' && big.paths[0]?.[1]).toEqual({ x: 20, y: 20 });
  });

  it('inverts the EmbedPDF rotated /Rect read-back', () => {
    // Square written at {100, 200, 50, 30} on /Rotate 90, read back as {100, 230, 30, 50}.
    expect(correctRotatedRect({ x: 100, y: 230, width: 30, height: 50 }, 1)).toEqual({
      x: 100,
      y: 200,
      width: 50,
      height: 30,
    });
    expect(correctRotatedRect({ x: 50, y: 230, width: 50, height: 30 }, 2)).toEqual({
      x: 100,
      y: 200,
      width: 50,
      height: 30,
    });
    expect(correctRotatedRect({ x: 70, y: 180, width: 30, height: 50 }, 3)).toEqual({
      x: 100,
      y: 200,
      width: 50,
      height: 30,
    });
  });
});

describe('note icons (NoRotate)', () => {
  type Turn = 0 | 90 | 180 | 270;
  const TURNS: readonly Turn[] = [0, 90, 180, 270];
  /** A frame for a page with /Rotate `intrinsic`, turned `view` more in the app. */
  const noteFrame = (intrinsic: Turn, view: Turn = 0, scale = 1.5): PageFrame => ({
    size: A4,
    originX: 10,
    originY: 20,
    rotation: ((intrinsic + view) % 360) as Turn,
    intrinsicRotation: intrinsic,
    scale,
  });
  // Not square, so a swapped width and height would show.
  const rect = { x: 72, y: 580, width: 24, height: 16 };
  const note = { id: 'n', kind: 'text' as const, pageIndex: 0, rect };
  const close = (actual: Record<string, number>, expected: Record<string, number>) => {
    for (const key of Object.keys(expected)) expect(actual[key]).toBeCloseTo(expected[key] ?? 0, 6);
  };

  it('on a /Rotate 90 page the icon hangs right of the /Rect, not on it', () => {
    const f: PageFrame = {
      size: A4,
      originX: 0,
      originY: 0,
      rotation: 90,
      intrinsicRotation: 90,
      scale: 1,
    };
    const r = { x: 72, y: 580, width: 20, height: 20 };
    // The /Rect's own footprint is display x 580–600, y 72–92; PDFium draws at x 600–620.
    expect(rectToCss(f, r)).toEqual({ left: 580, top: 72, width: 20, height: 20 });
    expect(rectToCss(f, noteIconRect(f, r))).toEqual({ left: 600, top: 72, width: 20, height: 20 });
  });

  it('draws the icon upright from the upper-left corner at every /Rotate', () => {
    for (const intrinsic of TURNS) {
      const f = noteFrame(intrinsic);
      const anchor = userToCss(f, { x: rect.x, y: rect.y + rect.height });
      close(
        { ...rectToCss(f, displayRect(f, note)) },
        {
          left: anchor.x,
          top: anchor.y,
          width: rect.width * f.scale,
          height: rect.height * f.scale,
        },
      );
    }
    // /Rotate 0: the icon is the /Rect.
    expect(noteIconRect(noteFrame(0), rect)).toEqual(rect);
  });

  it('turns the icon with the page for the app view rotation', () => {
    for (const intrinsic of TURNS) {
      const upright = rectToCss(
        noteFrame(intrinsic, 0, 1),
        noteIconRect(noteFrame(intrinsic), rect),
      );
      // The displayed page before the view rotation, turned 90° clockwise by it.
      const quarter = intrinsic === 90 || intrinsic === 270;
      const shownHeight = quarter ? A4.width : A4.height;
      const turned = rectToCss(
        noteFrame(intrinsic, 90, 1),
        displayRect(noteFrame(intrinsic, 90), note),
      );
      close(
        { ...turned },
        {
          left: shownHeight - (upright.top + upright.height),
          top: upright.left,
          width: upright.height,
          height: upright.width,
        },
      );
    }
    // Without an intrinsic /Rotate the icon sits on its /Rect however the app turns it.
    for (const view of TURNS) {
      const f = noteFrame(0, view);
      expect(rectToCss(f, displayRect(f, note))).toEqual(rectToCss(f, rect));
    }
  });

  it('recovers the /Rect from the icon', () => {
    for (const intrinsic of TURNS) {
      const f = noteFrame(intrinsic);
      expect(noteRectForIcon(f, noteIconRect(f, rect))).toEqual(rect);
    }
  });

  it('a dragged note lands its icon where it was dropped', () => {
    const from = { x: 300, y: 200 };
    const to = { x: 345, y: 182 };
    for (const intrinsic of TURNS) {
      for (const view of TURNS) {
        const f = noteFrame(intrinsic, view);
        const before = rectToCss(f, displayRect(f, note));
        const moved = dragAnnotation(f, note, from, to);
        const after = rectToCss(f, displayRect(f, moved));
        close(
          { ...after },
          {
            left: before.left + to.x - from.x,
            top: before.top + to.y - from.y,
            width: before.width,
            height: before.height,
          },
        );
        // The /Rect keeps its meaning and size: it moved by the user-space drag.
        const p0 = cssPointToUser(f, from);
        const p1 = cssPointToUser(f, to);
        close({ ...moved.rect }, { ...translateAnnotation(note, p1.x - p0.x, p1.y - p0.y).rect });
        expect(moved.rect.width).toBe(rect.width);
        expect(moved.rect.height).toBe(rect.height);
      }
    }
  });

  it('other annotations keep their rect', () => {
    const square = { id: 's', kind: 'square' as const, pageIndex: 0, rect, strokeWidth: 1 };
    const f = noteFrame(90);
    expect(displayRect(f, square)).toEqual(rect);
    const p0 = cssPointToUser(f, { x: 0, y: 0 });
    const p1 = cssPointToUser(f, { x: 10, y: 4 });
    expect(dragAnnotation(f, square, { x: 0, y: 0 }, { x: 10, y: 4 })).toEqual(
      translateAnnotation(square, p1.x - p0.x, p1.y - p0.y),
    );
  });
});

describe('text markup quads', () => {
  const glyphs = (text: string, x: number, y: number) =>
    Array.from(text, (ch, i) => ({
      text: ch,
      rect: { x: x + i * 6, y, width: ch === ' ' ? 0 : 5, height: 10 },
      fontSize: 10,
    }));
  const runs: readonly TextRun[] = [
    {
      text: 'Hello',
      rect: { x: 72, y: 700, width: 29, height: 10 },
      glyphs: glyphs('Hello', 72, 700),
    },
    {
      text: 'world',
      rect: { x: 104, y: 700, width: 29, height: 10 },
      glyphs: glyphs('world', 104, 700),
    },
    {
      text: 'Second',
      rect: { x: 72, y: 680, width: 35, height: 10 },
      glyphs: glyphs('Second', 72, 680),
    },
  ];

  it('merges runs on one line into one quad per line', () => {
    // A selection from the "e" of "Hello" to the "c" of "Second", as client rects per line.
    const selection = [
      { x: 77, y: 700, width: 60, height: 10 },
      { x: 70, y: 680, width: 19, height: 10 },
    ];
    const draft = textMarkDraft('highlight', 0, runs, selection, { color: '#FFE500', opacity: 1 });
    const quads = draft && 'quads' in draft ? draft.quads : [];
    expect(quads).toHaveLength(2);
    expect(quads[0]).toEqual({ x: 78, y: 700, width: 55, height: 10 });
    expect(quads[1]).toEqual({ x: 72, y: 680, width: 17, height: 10 });
  });

  it('keeps lines that do not touch apart', () => {
    const merged = mergeLineQuads([
      { rect: { x: 0, y: 0, width: 10, height: 10 }, dir: 'h' },
      { rect: { x: 200, y: 0, width: 10, height: 10 }, dir: 'h' },
    ]);
    expect(merged).toHaveLength(2);
  });
});

describe('a line’s /Rect', () => {
  it('holds its two ends and its caps, as drawn and as either end is moved', () => {
    const style = { color: '#1A1A1A', opacity: 1, strokeWidth: 4 };
    const drawn = dragShapeDraft(
      'line',
      frame(0, 1),
      0,
      { x: 100, y: 100 },
      { x: 180, y: 140 },
      false,
      style,
    );
    const vertices = drawn && 'vertices' in drawn ? (drawn.vertices ?? []) : [];
    expect(drawn?.rect).toEqual(lineRect(vertices, 4));
    // One end moved past the other: the box holds both, 2 + 6 clear of each.
    expect(
      lineRect(
        [
          { x: 50, y: 300 },
          { x: 20, y: 310.5 },
        ],
        4,
      ),
    ).toEqual({ x: 12, y: 292, width: 46, height: 26.5 });
  });
});
