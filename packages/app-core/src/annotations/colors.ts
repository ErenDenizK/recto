/**
 * The style fields a selection's controls edit (ported from the old app's
 * `annotations/colors.ts`, and the width rule of `lasso/split.ts`'s `restyleInk`).
 */
import type { Annotation, InkAnnotation } from '@pdf-editor/engine';

import { PURE_BLACK } from '../ink/palette';
import { alignedWidths } from '../ink/split';

/**
 * The colour the colour controls edit for an annotation, if it has one: a text box's text
 * colour, a redaction mark's fill (/IC) from a file, no colour for stamps and links.
 */
export function primaryColor(a: Annotation): string | undefined {
  if (a.kind === 'free-text') return a.textColor ?? a.color;
  if (a.kind === 'redact') return a.interiorColor ?? PURE_BLACK;
  if (a.kind === 'stamp' || a.kind === 'link') return undefined;
  return a.color;
}

/** The annotation with its primary colour changed. */
export function withColor(a: Annotation, color: string): Annotation {
  if (a.kind === 'free-text') return { ...a, textColor: color };
  if (a.kind === 'redact') return { ...a, interiorColor: color };
  return { ...a, color };
}

export function hasStrokeWidth(a: Annotation): a is Extract<Annotation, { strokeWidth: number }> {
  return 'strokeWidth' in a;
}

export function normalizeHex(value: string): string {
  return /^#[0-9a-f]{6}$/i.test(value) ? value.toUpperCase() : value;
}

/**
 * The ink at nominal width `strokeWidth`, its per-point widths (ADR-0018) scaled with it: the
 * stored widths, not /BS /W, are what the appearance draws. Points and rect are kept.
 */
export function withStrokeWidth(ink: InkAnnotation, strokeWidth: number): InkAnnotation {
  if (strokeWidth <= 0) return ink;
  const widths = alignedWidths(ink);
  const factor = ink.strokeWidth > 0 ? strokeWidth / ink.strokeWidth : 1;
  const scaled = widths?.map((w) => w.map((x) => Math.round(x * factor * 1000) / 1000));
  const { widths: _old, ...base } = ink;
  return { ...base, strokeWidth, ...(scaled ? { widths: scaled } : {}) };
}
