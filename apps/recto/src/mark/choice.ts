/**
 * What the pen and the highlighter draw with (DSN-115): one of four inks and one of three widths
 * for the pen, one of four tints for the highlighter at its one width. And what the text box
 * writes with (DSN-116): one of the pen's four inks and one of three sizes. And which shape the
 * shapes tool draws (DSN-117), with the pen's own ink and width. The colours are the ink
 * core's palette (`INK`, `TINT`: writing inks pass 4.5:1 on white paper, black text stays at least
 * 10:1 under a tint drawn with Multiply), so the pill, the live line and the file use the same
 * values. Paper is white in both themes, so no colour changes with the theme.
 *
 * The choice is a preference of this device, kept under `recto2:mark`; storage that is
 * unavailable or holds something else reads as the default, and `forgetMarkChoice()` removes it
 * (Forget everything).
 */
import { STORAGE_PREFIX } from '@pdf-editor/app-core';
import { type DragShape, TEXT_BOX_SIZES } from '@pdf-editor/app-core/annotations';
import { INK, TINT } from '@pdf-editor/app-core/ink';
import { useSyncExternalStore } from 'react';

export const MARK_KEY = `${STORAGE_PREFIX}mark`;

/** Near-black, blue, red and green: the pen's inks, in the pill's order. */
export const PEN_COLOURS = [INK.black, INK.blue, INK.red, INK.green] as const;
/** The pen's nominal widths in points (thin, medium, thick); pressure draws from half to 1.5 times. */
export const PEN_WIDTHS = [1, 2, 4] as const;
/** Yellow, green, pink and blue: the highlighter's tints, in the pill's order. */
export const HIGHLIGHT_COLOURS = [TINT.yellow, TINT.green, TINT.pink, TINT.blue] as const;
/** The shapes tool's kinds, in the pill's order. */
export const SHAPES: readonly DragShape[] = ['rectangle', 'ellipse', 'line', 'arrow'];
/** The highlighter's one width in points: a line of body text. */
export const HIGHLIGHT_WIDTH = 12;

export interface MarkChoice {
  /** Index into `PEN_COLOURS`. */
  readonly penColour: number;
  /** Index into `PEN_WIDTHS`. */
  readonly penWidth: number;
  /** Index into `HIGHLIGHT_COLOURS`. */
  readonly highlight: number;
  /** The text box's ink: index into `PEN_COLOURS`. */
  readonly textColour: number;
  /** Index into `TEXT_BOX_SIZES` (10, 14 and 20 pt). */
  readonly textSize: number;
  /** The shape drawn: index into `SHAPES`. */
  readonly shape: number;
}

export const DEFAULT_CHOICE: MarkChoice = {
  penColour: 0,
  penWidth: 1,
  highlight: 0,
  textColour: 0,
  textSize: 1,
  shape: 0,
};

const index = (value: unknown, length: number, fallback: number): number =>
  typeof value === 'number' && Number.isInteger(value) && value >= 0 && value < length
    ? value
    : fallback;

/** A stored choice, field by field: anything unexpected keeps that field's default. */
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
    penColour: index(v.penColour, PEN_COLOURS.length, DEFAULT_CHOICE.penColour),
    penWidth: index(v.penWidth, PEN_WIDTHS.length, DEFAULT_CHOICE.penWidth),
    highlight: index(v.highlight, HIGHLIGHT_COLOURS.length, DEFAULT_CHOICE.highlight),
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

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** The choice, re-rendering when it changes. */
export const useChoice = (): MarkChoice => useSyncExternalStore(subscribe, getChoice);

/** The pen's ink and nominal width now. */
export function penStyle(choice: MarkChoice = current): { color: string; width: number } {
  return {
    color: PEN_COLOURS[choice.penColour] ?? INK.black,
    width: PEN_WIDTHS[choice.penWidth] ?? 2,
  };
}

/** The highlighter's tint and width now. */
export function highlightStyle(choice: MarkChoice = current): { color: string; width: number } {
  return { color: HIGHLIGHT_COLOURS[choice.highlight] ?? TINT.yellow, width: HIGHLIGHT_WIDTH };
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
