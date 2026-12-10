/**
 * The one ink palette (craft spec §6, ADR-0021 §3): the single source of the colours the
 * annotation tools offer. Pen presets and their editor, the contextual bar, the inspector,
 * the options tier, the tool defaults and the built-in stamps all read from here; no other
 * module in `annotations/` spells these colours.
 *
 * Two bands of inks near the sRGB gamut edge (research 13 §8): writing inks pass 4.5:1 on
 * white paper, accent inks pass 3:1 (WCAG 1.4.11). Yellow is no longer an ink: it is the
 * first of four highlighter tints, drawn with Multiply at full opacity so black text on them
 * stays black (≥ 10:1). All values stay in sRGB, because the PDF stores DeviceRGB.
 *
 * Hex values are upper case `#RRGGBB`, the form the stores normalise colours to. A colour's
 * name ("Blue", a swatch's accessible name) is the interface's message for its id.
 */
export type InkRole = 'writing' | 'accent';
export type InkId = 'black' | 'blue' | 'red' | 'green' | 'purple' | 'orange' | 'pink' | 'cyan';
export type TintId = 'yellow' | 'green' | 'blue' | 'pink';

export interface PaletteColor {
  /** Upper case `#RRGGBB`. */
  readonly hex: string;
}

export interface Ink extends PaletteColor {
  readonly id: InkId;
  /** Writing inks pass 4.5:1 on white, accent inks 3:1. */
  readonly role: InkRole;
}

export interface Tint extends PaletteColor {
  readonly id: TintId;
}

/** Ink hex by id. */
export const INK = {
  black: '#1A1A1A',
  blue: '#1760EE',
  red: '#DB1C22',
  green: '#02853C',
  purple: '#8036D3',
  orange: '#E46910',
  pink: '#E02C8A',
  cyan: '#0891C9',
} as const satisfies Record<InkId, string>;

/** Highlighter tint hex by id (Multiply, opacity 1). */
export const TINT = {
  yellow: '#FFEA00',
  green: '#8CF26B',
  blue: '#8FD3FF',
  pink: '#FF9AD5',
} as const satisfies Record<TintId, string>;

/** The eight inks in swatch order: the five writing inks, then the three accent inks. */
export const INKS: readonly Ink[] = [
  { id: 'black', role: 'writing', hex: INK.black },
  { id: 'blue', role: 'writing', hex: INK.blue },
  { id: 'red', role: 'writing', hex: INK.red },
  { id: 'green', role: 'writing', hex: INK.green },
  { id: 'purple', role: 'writing', hex: INK.purple },
  { id: 'orange', role: 'accent', hex: INK.orange },
  { id: 'pink', role: 'accent', hex: INK.pink },
  { id: 'cyan', role: 'accent', hex: INK.cyan },
];

/** The four highlighter tints in swatch order. */
export const TINTS: readonly Tint[] = [
  { id: 'yellow', hex: TINT.yellow },
  { id: 'green', hex: TINT.green },
  { id: 'blue', hex: TINT.blue },
  { id: 'pink', hex: TINT.pink },
];

/**
 * Pure black: the black of printed text (the contrast checks of the tints) and the fill a
 * redaction mark paints. Not an ink: the ink black is `INK.black`.
 */
export const PURE_BLACK = '#000000';

/** Least contrast on white paper per ink role (WCAG 1.4.3 for writing, 1.4.11 for accents). */
export const INK_CONTRAST_MIN: Readonly<Record<InkRole, number>> = { writing: 4.5, accent: 3 };
/** Least contrast of black text on a tint, drawn with Multiply at opacity 1. */
export const TINT_CONTRAST_MIN = 10;

function upper(hex: string): string {
  return hex.toUpperCase();
}

/** The ink with this colour (any case), if it is one of the eight. */
export function inkOf(hex: string): Ink | undefined {
  const h = upper(hex);
  return INKS.find((ink) => ink.hex === h);
}

/** The tint with this colour (any case), if it is one of the four. */
export function tintOf(hex: string): Tint | undefined {
  const h = upper(hex);
  return TINTS.find((tint) => tint.hex === h);
}

/** Whether the colour (any case) is one of the eight inks, not a custom colour. */
export function isDefaultInk(hex: string): boolean {
  return inkOf(hex) !== undefined;
}

/** Whether the colour (any case) is one of the four highlighter tints. */
export function isTint(hex: string): boolean {
  return tintOf(hex) !== undefined;
}

/** The palette id of an ink or tint (`'blue'`), or undefined for a custom colour. */
export function paletteId(hex: string): InkId | TintId | undefined {
  return (inkOf(hex) ?? tintOf(hex))?.id;
}

// --- Colour maths (WCAG 2.2 relative luminance, the same as styles/tokens.test.ts) ---

export type Rgb = readonly [number, number, number];

export const WHITE: Rgb = [255, 255, 255];

export function hexRgb(hex: string): Rgb {
  const n = Number.parseInt(hex.slice(1, 7), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** `ink` at `alpha` over `under` (source-over, sRGB, unrounded). */
export function overRgb(ink: Rgb, alpha: number, under: Rgb): Rgb {
  const mix = (a: number, b: number) => a * alpha + b * (1 - alpha);
  return [mix(ink[0], under[0]), mix(ink[1], under[1]), mix(ink[2], under[2])];
}

/** `ink` blended with Multiply at full opacity over `under` (unrounded). */
export function multiplyRgb(ink: Rgb, under: Rgb): Rgb {
  return [(ink[0] * under[0]) / 255, (ink[1] * under[1]) / 255, (ink[2] * under[2]) / 255];
}

function linear(c: number): number {
  const v = c / 255;
  return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
}

function luminance([r, g, b]: Rgb): number {
  return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
}

/** WCAG contrast ratio of two opaque colours. */
export function contrastRatio(a: Rgb, b: Rgb): number {
  const la = luminance(a);
  const lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}
