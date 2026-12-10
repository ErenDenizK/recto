/**
 * The one ink palette (craft spec §6, ADR-0021 §3): every contrast ratio of the spec's
 * tables (writing inks ≥ 4.5:1 and accent inks ≥ 3:1 on white; black text on each tint,
 * drawn with Multiply at opacity 1, ≥ 10:1), the helpers, and that the presets and swatches
 * read from the module: no other source file in `ink/` spells a palette colour or one of the
 * colours it replaced.
 *
 * The contrast maths is WCAG 2.2 relative luminance.
 */
import { describe, expect, it } from 'vitest';

import {
  contrastRatio,
  hexRgb,
  INK,
  INK_CONTRAST_MIN,
  INKS,
  isDefaultInk,
  isTint,
  multiplyRgb,
  paletteId,
  PURE_BLACK,
  TINT,
  TINT_CONTRAST_MIN,
  TINTS,
  WHITE,
} from './palette';
import { DEFAULT_PRESETS, HIGHLIGHTER_SWATCHES, PEN_SWATCHES } from './presets';

/** The spec's ink table (§6): role, id, hex as written there, ratio on white. */
const INK_TABLE = [
  ['writing', 'black', '#1a1a1a', 17.4],
  ['writing', 'blue', '#1760ee', 5.32],
  ['writing', 'red', '#db1c22', 5.0],
  ['writing', 'green', '#02853c', 4.75],
  ['writing', 'purple', '#8036d3', 6.2],
  ['accent', 'orange', '#e46910', 3.32],
  ['accent', 'pink', '#e02c8a', 4.29],
  ['accent', 'cyan', '#0891c9', 3.56],
] as const;

/** The spec's tint table (§6): id, hex, black `#000` on it, our black ink on it. */
const TINT_TABLE = [
  ['yellow', '#FFEA00', 17.02, 14.11],
  ['green', '#8CF26B', 15.03, 12.46],
  ['blue', '#8FD3FF', 12.93, 10.72],
  ['pink', '#FF9AD5', 10.84, 8.98],
] as const;

/** The colours the palette replaced (pen presets, style swatches, tool defaults, stamps). */
const OLD_COLOURS = [
  '#1E5BD8',
  '#FFD400',
  '#E53935',
  '#FFEB3B',
  '#1E88E5',
  '#43A047',
  '#FB8C00',
  '#8E24AA',
  '#D81B60',
  '#1F1F1F',
  '#2E7D32',
  '#C62828',
];

const ratio = (a: string, b: string) => contrastRatio(hexRgb(a), hexRgb(b));

describe('palette: the spec tables', () => {
  it('has the eight inks with their roles, ids and ratios on white', () => {
    expect(INKS.map((ink) => [ink.role, ink.id, ink.hex.toLowerCase()])).toEqual(
      INK_TABLE.map(([role, id, hex]) => [role, id, hex]),
    );
    for (const [role, , hex, onWhite] of INK_TABLE) {
      const r = contrastRatio(hexRgb(hex), WHITE);
      expect(r, hex).toBeCloseTo(onWhite, 2);
      expect(r, hex).toBeGreaterThanOrEqual(INK_CONTRAST_MIN[role]);
    }
    expect(INK_CONTRAST_MIN).toEqual({ writing: 4.5, accent: 3 });
  });

  it('has the four tints with their ids', () => {
    expect(TINTS.map((tint) => [tint.id, tint.hex])).toEqual(
      TINT_TABLE.map(([id, hex]) => [id, hex]),
    );
  });

  it('keeps black text on each tint at ≥ 10:1 with Multiply at opacity 1', () => {
    expect(TINT_CONTRAST_MIN).toBe(10);
    for (const [, hex, black, ours] of TINT_TABLE) {
      const tint = hexRgb(hex);
      // Multiply at full opacity over white paper is the tint itself, and over black text
      // it leaves the text black: the ratio is that of black on the tint.
      const paper = multiplyRgb(tint, WHITE);
      const text = multiplyRgb(tint, hexRgb(PURE_BLACK));
      expect(paper).toEqual(tint);
      expect(text).toEqual([0, 0, 0]);
      expect(contrastRatio(text, paper), hex).toBeCloseTo(black, 2);
      expect(contrastRatio(text, paper), hex).toBeGreaterThanOrEqual(TINT_CONTRAST_MIN);
      // Our black ink on the tint: the spec's column, and Multiply only darkens the ink.
      expect(ratio(INK.black, hex), hex).toBeCloseTo(ours, 2);
      const inked = multiplyRgb(tint, hexRgb(INK.black));
      expect(contrastRatio(inked, paper), hex).toBeGreaterThanOrEqual(ratio(INK.black, hex));
    }
  });

  it('tells the spec where our black ink stays under 10:1 on a tint', () => {
    // The spec's tint table lists 8.98:1 for our black on pink (9.61:1 once Multiply darkens
    // it); every other tint keeps our black at ≥ 10:1 too.
    const under = TINT_TABLE.filter(([, hex]) => {
      const tint = hexRgb(hex);
      return contrastRatio(multiplyRgb(tint, hexRgb(INK.black)), tint) < TINT_CONTRAST_MIN;
    }).map(([id]) => id);
    expect(under).toEqual(['pink']);
  });
});

describe('palette: helpers', () => {
  it('tells inks and tints from custom colours, in any case', () => {
    for (const ink of INKS) {
      expect(isDefaultInk(ink.hex)).toBe(true);
      expect(isDefaultInk(ink.hex.toLowerCase())).toBe(true);
      expect(isTint(ink.hex)).toBe(false);
    }
    for (const tint of TINTS) {
      expect(isTint(tint.hex.toLowerCase())).toBe(true);
      expect(isDefaultInk(tint.hex)).toBe(false);
    }
    for (const old of OLD_COLOURS) expect(isDefaultInk(old)).toBe(false);
    expect(isDefaultInk(PURE_BLACK)).toBe(false);
    expect(paletteId('#1760ee')).toBe('blue');
    expect(paletteId(TINT.pink)).toBe('pink');
    expect(paletteId('#123456')).toBeUndefined();
  });
});

describe('palette: the one source', () => {
  it('feeds the presets and the swatches', () => {
    expect(DEFAULT_PRESETS.map((p) => p.color)).toEqual([
      INK.black,
      INK.blue,
      INK.red,
      TINT.yellow,
    ]);
    expect(PEN_SWATCHES.map((s) => s.color)).toEqual(INKS.map((ink) => ink.hex));
    expect(HIGHLIGHTER_SWATCHES.map((s) => s.color)).toEqual(TINTS.map((tint) => tint.hex));
  });

  it('no other source file in ink/ spells a palette colour or a replaced one', () => {
    const sources = import.meta.glob<string>(['./*.ts', '!./*.test.ts', '!./palette.ts'], {
      query: '?raw',
      import: 'default',
      eager: true,
    });
    expect(Object.keys(sources)).toContain('./presets.ts');
    const forbidden = [
      ...OLD_COLOURS,
      ...INKS.map((ink) => ink.hex),
      ...TINTS.map((tint) => tint.hex),
    ];
    const found = Object.entries(sources).flatMap(([path, text]) =>
      forbidden.filter((hex) => text.toUpperCase().includes(hex)).map((hex) => `${path} ${hex}`),
    );
    expect(found).toEqual([]);
  });
});
