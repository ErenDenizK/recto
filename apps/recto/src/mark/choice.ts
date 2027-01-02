/**
 * What the marking tools draw with, a preference of this device.
 *
 * - **The pen** has four pens, each a colour and one of three widths; one is taken (DSN-187). A
 *   change reaches the taken pen only.
 * - **The highlighter** has four tints at its one width (DSN-115).
 * - **The text box** writes in one of four inks and three sizes (DSN-116).
 * - **The shapes tool** draws one of four kinds (DSN-117) in an ink and a width of its own.
 *
 * The colours are the ink core's palette (`INK`, `TINT`: writing inks pass 4.5:1 on white paper,
 * black text stays at least 10:1 under a tint drawn with Multiply), so the pill, the live line and
 * the file use the same values. Paper is white in both themes, so no colour changes with the theme.
 *
 * Kept under `recto2:mark`; storage that is unavailable or holds something else reads as the
 * default, and `forgetMarkChoice()` removes it (Forget everything). Version 1.0 kept one ink and
 * one width there (`penColour`, `penWidth`): `parseChoice` carries them over, so the first start
 * draws as the last one did. 1.0 reads what is kept now as its own defaults.
 */
import { STORAGE_PREFIX } from '@pdf-editor/app-core';
import { type DragShape, TEXT_BOX_SIZES } from '@pdf-editor/app-core/annotations';
import { INK, parseHex, TINT } from '@pdf-editor/app-core/ink';
import { useSyncExternalStore } from 'react';

import { m } from '../i18n';

export const MARK_KEY = `${STORAGE_PREFIX}mark`;

/** Near-black, blue, red and green: the inks a pen, a shape and a text box choose from. */
export const PEN_COLOURS = [INK.black, INK.blue, INK.red, INK.green] as const;
/** The pen's nominal widths in points (thin, medium, thick); pressure draws from half to 1.5 times. */
export const PEN_WIDTHS = [1, 2, 4] as const;
/** Yellow, green, pink and blue: the highlighter's tints, in the pill's order. */
export const HIGHLIGHT_COLOURS = [TINT.yellow, TINT.green, TINT.pink, TINT.blue] as const;
/** The shapes tool's kinds, in the pill's order. */
export const SHAPES: readonly DragShape[] = ['rectangle', 'ellipse', 'line', 'arrow'];
/** The highlighter's one width in points: a line of body text. */
export const HIGHLIGHT_WIDTH = 12;

/** One of the four pens. */
export interface Pen {
  /** Upper case `#RRGGBB`. */
  readonly colour: string;
  /** Index into `PEN_WIDTHS`. */
  readonly width: number;
}

export interface MarkChoice {
  /** The four pens, in the pill's order. */
  readonly pens: readonly Pen[];
  /** The taken one: index into `pens`. */
  readonly pen: number;
  /** Index into `HIGHLIGHT_COLOURS`. */
  readonly highlight: number;
  /** The shapes' ink: index into `PEN_COLOURS`. */
  readonly shapeColour: number;
  /** The shapes' width: index into `PEN_WIDTHS`. */
  readonly shapeWidth: number;
  /** The text box's ink: index into `PEN_COLOURS`. */
  readonly textColour: number;
  /** Index into `TEXT_BOX_SIZES` (10, 14 and 20 pt). */
  readonly textSize: number;
  /** The shape drawn: index into `SHAPES`. */
  readonly shape: number;
}

/** Every width is one tap away from the start, and the dots' sizes say that a pen has one. */
const DEFAULT_PENS: readonly Pen[] = [
  { colour: INK.black, width: 1 },
  { colour: INK.blue, width: 1 },
  { colour: INK.red, width: 0 },
  { colour: INK.green, width: 2 },
];

export const DEFAULT_CHOICE: MarkChoice = {
  pens: DEFAULT_PENS,
  pen: 0,
  highlight: 0,
  shapeColour: 0,
  shapeWidth: 1,
  textColour: 0,
  textSize: 1,
  shape: 0,
};

const index = (value: unknown, length: number, fallback: number): number =>
  typeof value === 'number' && Number.isInteger(value) && value >= 0 && value < length
    ? value
    : fallback;

/** The stored pens, slot by slot; without any, the four inks at the one width 1.0 kept. */
function pensOf(v: Record<string, unknown>): readonly Pen[] {
  const stored = Array.isArray(v.pens) ? (v.pens as unknown[]) : null;
  return DEFAULT_PENS.map((pen, i) => {
    if (stored === null) return { ...pen, width: index(v.penWidth, PEN_WIDTHS.length, pen.width) };
    const { colour, width } = (stored[i] ?? {}) as Record<string, unknown>;
    return {
      colour: (typeof colour === 'string' ? parseHex(colour) : null) ?? pen.colour,
      width: index(width, PEN_WIDTHS.length, pen.width),
    };
  });
}

/**
 * A stored choice, field by field: anything unexpected keeps that field's default, and what 1.0
 * kept of its one pen (`penColour`, `penWidth`) stands in for the fields it did not have.
 */
export function parseChoice(raw: string | null): MarkChoice {
  let value: unknown;
  try {
    value = raw === null ? null : JSON.parse(raw);
  } catch {
    return DEFAULT_CHOICE;
  }
  if (typeof value !== 'object' || value === null) return DEFAULT_CHOICE;
  const v = value as Record<string, unknown>;
  return {
    pens: pensOf(v),
    pen: index(v.pen ?? v.penColour, DEFAULT_PENS.length, DEFAULT_CHOICE.pen),
    highlight: index(v.highlight, HIGHLIGHT_COLOURS.length, DEFAULT_CHOICE.highlight),
    shapeColour: index(
      v.shapeColour ?? v.penColour,
      PEN_COLOURS.length,
      DEFAULT_CHOICE.shapeColour,
    ),
    shapeWidth: index(v.shapeWidth ?? v.penWidth, PEN_WIDTHS.length, DEFAULT_CHOICE.shapeWidth),
    textColour: index(v.textColour, PEN_COLOURS.length, DEFAULT_CHOICE.textColour),
    textSize: index(v.textSize, TEXT_BOX_SIZES.length, DEFAULT_CHOICE.textSize),
    shape: index(v.shape, SHAPES.length, DEFAULT_CHOICE.shape),
  };
}

function read(): MarkChoice {
  try {
    return parseChoice(globalThis.localStorage?.getItem(MARK_KEY) ?? null);
  } catch {
    return DEFAULT_CHOICE;
  }
}

let current: MarkChoice = read();
const listeners = new Set<() => void>();
const notify = () => {
  for (const listener of listeners) listener();
};

export const getChoice = (): MarkChoice => current;

/** Changes the choice and keeps it on this device. */
export function choose(patch: Partial<MarkChoice>): void {
  current = parseChoice(JSON.stringify({ ...current, ...patch }));
  try {
    globalThis.localStorage?.setItem(MARK_KEY, JSON.stringify(current));
  } catch {
    // Not kept; the pen still draws with it.
  }
  notify();
}

/** Changes the taken pen; the other three stay as they are. */
export function changePen(patch: Partial<Pen>): void {
  choose({ pens: current.pens.map((pen, i) => (i === current.pen ? { ...pen, ...patch } : pen)) });
}

/** Forgets the stored choice: the key is removed and the defaults draw again. */
export function forgetMarkChoice(): void {
  current = DEFAULT_CHOICE;
  try {
    globalThis.localStorage?.removeItem(MARK_KEY);
  } catch {
    // Unavailable storage holds nothing of ours.
  }
  notify();
}

/**
 * Another tab wrote or removed the choice. Each tab writes the whole of it, so this one takes the
 * pens over: its next choice would undo them. What is taken here (the pen, the tint, the shape)
 * stays, or a colour would change under the hand that draws. A removal is Forget everything.
 */
function fromOtherTab({ key, newValue }: StorageEvent): void {
  if (key !== MARK_KEY && key !== null) return;
  current = newValue === null ? DEFAULT_CHOICE : { ...current, pens: parseChoice(newValue).pens };
  notify();
}
globalThis.addEventListener?.('storage', fromOtherTab);

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** The choice, re-rendering when it changes. */
export const useChoice = (): MarkChoice => useSyncExternalStore(subscribe, getChoice);

/** The taken pen's ink and nominal width now. */
export function penStyle(choice: MarkChoice = current): { color: string; width: number } {
  const pen = choice.pens[choice.pen];
  return { color: pen?.colour ?? INK.black, width: PEN_WIDTHS[pen?.width ?? 1] ?? 2 };
}

/** The highlighter's tint and width now. */
export function highlightStyle(choice: MarkChoice = current): { color: string; width: number } {
  return { color: HIGHLIGHT_COLOURS[choice.highlight] ?? TINT.yellow, width: HIGHLIGHT_WIDTH };
}

/** The shapes' ink and width now. */
export function shapeStyle(choice: MarkChoice = current): { color: string; width: number } {
  return {
    color: PEN_COLOURS[choice.shapeColour] ?? INK.black,
    width: PEN_WIDTHS[choice.shapeWidth] ?? 2,
  };
}

/** The text box's ink and size now. */
export function textStyle(choice: MarkChoice = current): { color: string; fontSize: number } {
  return {
    color: PEN_COLOURS[choice.textColour] ?? INK.black,
    fontSize: TEXT_BOX_SIZES[choice.textSize] ?? 14,
  };
}

/** The shape the shapes tool draws now. */
export function shapeOf(choice: MarkChoice = current): DragShape {
  return SHAPES[choice.shape] ?? 'rectangle';
}

/**
 * What the phone offers: the first three pens as they are now, and the first three tints. The
 * phone takes one (`choose({ pen })`, `choose({ highlight })`) and never changes a pen.
 */
export function pocketMarks(choice: MarkChoice = current): {
  readonly pens: readonly Pen[];
  readonly tints: readonly string[];
} {
  return { pens: choice.pens.slice(0, 3), tints: HIGHLIGHT_COLOURS.slice(0, 3) };
}

const COLOUR_NAME: Readonly<Record<string, () => string>> = {
  [INK.black]: () => m.colour_black(),
  [INK.blue]: () => m.colour_blue(),
  [INK.red]: () => m.colour_red(),
  [INK.green]: () => m.colour_green(),
  [TINT.yellow]: () => m.colour_yellow(),
  [TINT.green]: () => m.colour_green(),
  [TINT.pink]: () => m.colour_pink(),
  [TINT.blue]: () => m.colour_blue(),
};

/** What a pen's or a highlighter's colour is called; one that is not offered has no name. */
export const colourName = (colour: string): string =>
  (COLOUR_NAME[colour] ?? (() => m.colour_own()))();
