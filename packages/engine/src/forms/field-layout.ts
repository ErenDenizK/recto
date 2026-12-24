/**
 * Where the words of a filled field stand (PF-47): one answer for the appearance written into
 * the file and for the editor laid over the page, so nothing moves when a field is left.
 * All lengths are PDF points; `x` from the left and `y` from the bottom of the box as it is read.
 */
import { wrapFreeText } from '../annotations/wrap-text';
import type { PageFace } from '../fonts/page-faces';
import type { FormField, FormFieldWidget } from '../types';

/** The width of a string set at one point. */
export type MeasureText = (text: string) => number;

/** Rise and fall of each family over its size: the hhea table of the bundled files. */
const METRICS = {
  Arimo: { ascent: 0.905, descent: 0.212 },
  Tinos: { ascent: 0.891, descent: 0.216 },
  JetBrainsMono: { ascent: 1.02, descent: 0.3 },
} as const;

/** From one line to the next, over the size. */
export const FIELD_LINE = 1.15;

/** What a size of 0 ("auto") may come to, in a box of one line and in one of many. */
const SMALLEST = 4;
const LARGEST_IN_LINES = 12;

export interface FieldLine {
  readonly text: string;
  readonly x: number;
  readonly y: number;
  /** A chosen row of a list. */
  readonly chosen?: boolean;
}

export interface FieldLayout {
  /** The box as it is read: a quarter-turned widget lays its lines along its height. */
  readonly width: number;
  readonly height: number;
  readonly size: number;
  /** From the box's edge to the words. */
  readonly pad: number;
  readonly lines: readonly FieldLine[];
}

/** An unseen character, in no field's own words. */
const APART = '\u2060';

/**
 * `names` with those that read alike told apart, unseen: two choices of one label, or two radio
 * buttons of one meaning, are two values.
 */
export function apart(names: readonly string[]): string[] {
  const seen = new Map<string, number>();
  return names.map((name) => {
    const before = seen.get(name) ?? 0;
    seen.set(name, before + 1);
    return name + APART.repeat(before);
  });
}

/** `text` as it is drawn and as it is stored: without what tells it `apart`. */
export const plain = (text: string) => text.replaceAll(APART, '');

/**
 * The characters `field` can hold of `text`: one line where it has one, and at most /MaxLen, or as
 * many as it holds now where the file has put more in it.
 */
export function fieldText(field: FormField, text: string): string {
  const lines = text.replace(/\r\n?/g, '\n').replace(/\t/g, ' ');
  const kept = field.multiline ? lines : lines.replace(/\n/g, ' ');
  if (field.maxLength === undefined) return kept;
  const now = typeof field.value === 'string' ? Array.from(field.value).length : 0;
  return Array.from(kept).slice(0, Math.max(field.maxLength, now)).join('');
}

/** The cells of a comb field; undefined for every other. */
export function combCells(field: FormField): number | undefined {
  return field.comb && field.maxLength !== undefined && !field.multiline && !field.password
    ? field.maxLength
    : undefined;
}

export function layoutField(
  field: FormField,
  widget: FormFieldWidget,
  measure: MeasureText,
): FieldLayout {
  const look = widget.look;
  const odd = look?.turn === 90 || look?.turn === 270;
  const width = odd ? widget.rect.height : widget.rect.width;
  const height = odd ? widget.rect.width : widget.rect.height;
  const border = look?.borderWidth ?? 1;
  const pad = 2 * Math.max(border, 1);
  const inner = Math.max(width - 2 * pad, 1);
  const face = (look?.face ?? 'Arimo-Regular').split('-')[0] as keyof typeof METRICS;
  const { ascent, descent } = METRICS[face];
  const lift = (ascent - descent) / 2;
  const asked = look?.size ?? 0;
  /** The baseline of the line whose middle is `middle` high. */
  const base = (middle: number, size: number) => middle - lift * size;
  /** Where words start that leave `free` beside them; words too long start at the edge. */
  const left = (free: number) =>
    free <= 0 ? 0 : look?.align === 1 ? free / 2 : look?.align === 2 ? free : 0;

  if (field.kind === 'listbox') {
    const size = asked || LARGEST_IN_LINES;
    const rows = field.options ?? [];
    const chosen = new Set(typeof field.value === 'object' ? field.value : [field.value]);
    const fit = Math.max(1, Math.floor((height - 2 * border) / (size * FIELD_LINE)));
    const first = rows.findIndex((row) => chosen.has(row));
    const top = first < fit ? 0 : Math.min(first, rows.length - fit);
    const lines = rows.slice(top, top + fit).map((text, i) => ({
      text,
      x: pad,
      y: base(height - border - (i + 0.5) * size * FIELD_LINE, size),
      ...(chosen.has(text) ? { chosen: true } : {}),
    }));
    return { width, height, size, pad, lines };
  }

  const value = fieldText(field, typeof field.value === 'string' ? field.value : '');
  const text = field.password ? '*'.repeat(Array.from(value).length) : value;

  if (field.multiline) {
    const wrapped = (size: number) => wrapFreeText(text, inner, (s) => measure(s) * size);
    let size = asked || LARGEST_IN_LINES;
    let lines = wrapped(size);
    while (
      asked === 0 &&
      size > SMALLEST &&
      lines.length * size * FIELD_LINE > height - 2 * border
    ) {
      size -= 1;
      lines = wrapped(size);
    }
    // A box too low for its first line shows the middle of it.
    const top = Math.min(pad, (height - size * FIELD_LINE) / 2);
    return {
      width,
      height,
      size,
      pad,
      lines: lines.map((line, i) => ({
        text: line,
        x: pad + left(inner - measure(line) * size),
        y: base(height - top - (i + 0.5) * size * FIELD_LINE, size),
      })),
    };
  }

  const tallest = Math.max((height - 2 * border) / FIELD_LINE, SMALLEST);
  const cells = combCells(field);
  if (cells !== undefined) {
    const cell = width / cells;
    const size = asked || Math.min(tallest, cell);
    const chars = Array.from(text).slice(0, cells);
    const skip = Math.floor(left(cells - chars.length));
    return {
      width,
      height,
      size,
      pad,
      lines: chars.map((char, i) => ({
        text: char,
        x: (skip + i + 0.5) * cell - (measure(char) * size) / 2,
        y: base(height / 2, size),
      })),
    };
  }
  const long = measure(text);
  const size = asked || Math.max(SMALLEST, Math.min(tallest, long === 0 ? tallest : inner / long));
  return {
    width,
    height,
    size,
    pad,
    lines: [{ text, x: pad + left(inner - long * size), y: base(height / 2, size) }],
  };
}

/** The family and weight of a face as CSS says them. */
export function cssFace(face: PageFace): { family: string; weight: 400 | 700; italic: boolean } {
  const [family, style = ''] = face.split('-') as [string, string?];
  return { family, weight: style.includes('Bold') ? 700 : 400, italic: style.includes('Italic') };
}
