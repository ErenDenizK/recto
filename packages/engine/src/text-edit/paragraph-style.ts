/**
 * A style change of a whole paragraph (PF-33, `ParagraphEdit.restyle`): its colour, a
 * synthetic bold and a synthetic slant, set on the paragraph's own text objects. Nothing is
 * laid out again: the stroke and the skew leave every advance as it was.
 *
 * - **Colour:** `SetFillColor` (RGB) on every object; a synthetic bold's stroke follows it.
 * - **Bold:** render mode 2 (fill, then stroke) with a stroke of `SYNTHETIC_BOLD_STROKE` em in
 *   the fill colour, the furniture's synthetic bold. An object whose font is bold already is
 *   left alone (never a stroke on a real bold); off removes only a stroke of this shape.
 * - **Italic:** the object matrix times `[1 0 ITALIC_SKEW 1 0 0]`; off divides only that skew
 *   out. An object whose font is italic is left alone.
 *
 * Refused (`ParagraphStyleRefusal`): text drawn with a render mode, a stroke or a skew of its
 * own (`style-drawn`), and off asked of a bold or slant that is the font's (`style-font`).
 * What paragraph editing refuses (shared objects, forms, text clips: PF-29) is refused before
 * this runs. The change is read back from a fresh load of the page; a page that does not read
 * as planned is set back and the edit fails.
 */
import { SYNTHETIC_BOLD_STROKE } from '../fonts/font-catalog';
import type { RawAccess } from '../pdfium/host/hosted-engine';
import type { ParagraphLook, ParagraphRestyle, TextMatrix } from '../types';
import { textEditError } from './errors';
import { ITALIC_SKEW } from './fonts';
import { paragraphRefusalError } from './paragraph-input';
import { multiply, PAGEOBJ_TEXT, RawText } from './raw';

/** One text object of the paragraph and what its font is. */
export interface StyledObject {
  /** Page object index. */
  readonly index: number;
  readonly fontBold: boolean;
  readonly fontItalic: boolean;
}

type Trait = 'none' | 'font' | 'ours' | 'own';

interface ObjectState {
  readonly fill: readonly number[];
  readonly stroke: readonly number[] | undefined;
  readonly width: number | undefined;
  readonly mode: number;
  readonly matrix: TextMatrix;
}

const UNSKEW: TextMatrix = [1, 0, -ITALIC_SKEW, 1, 0, 0];
const SKEW: TextMatrix = [1, 0, ITALIC_SKEW, 1, 0, 0];

function stateOf(raw: RawText, obj: number): ObjectState {
  return {
    fill: raw.fillColor(obj) ?? [0, 0, 0, 255],
    stroke: raw.strokeColor(obj),
    width: raw.strokeWidth(obj),
    mode: raw.renderMode(obj),
    matrix: raw.matrix(obj),
  };
}

/** The synthetic bold's line width for an object, user space. */
function boldWidth(raw: RawText, obj: number, matrix: TextMatrix): number {
  return SYNTHETIC_BOLD_STROKE * raw.fontSize(obj) * Math.hypot(matrix[0], matrix[1]);
}

const near = (a: number, b: number, tolerance: number) => Math.abs(a - b) <= tolerance;
const sameRgb = (a: readonly number[], b: readonly number[] | undefined) =>
  b !== undefined && a[0] === b[0] && a[1] === b[1] && a[2] === b[2];

/** Cosine of the angle between a matrix's x and y axes: 0 for an upright one. */
function skewOf(mx: TextMatrix): number {
  const x = Math.hypot(mx[0], mx[1]);
  const y = Math.hypot(mx[2], mx[3]);
  return x === 0 || y === 0 ? 0 : (mx[0] * mx[2] + mx[1] * mx[3]) / (x * y);
}

function boldTrait(raw: RawText, obj: number, s: ObjectState, font: boolean): Trait {
  if (s.mode === 2) {
    const ours =
      sameRgb(s.fill, s.stroke) &&
      s.width !== undefined &&
      near(s.width, boldWidth(raw, obj, s.matrix), 1e-3);
    if (ours) return 'ours';
  }
  if (s.mode !== 0) return 'own';
  return font ? 'font' : 'none';
}

function italicTrait(s: ObjectState, font: boolean): Trait {
  if (Math.abs(skewOf(s.matrix)) < 1e-3) return font ? 'font' : 'none';
  return Math.abs(skewOf(multiply(UNSKEW, s.matrix))) < 1e-3 ? 'ours' : 'own';
}

function lookOf(states: readonly ObjectState[], bold: Trait[], italic: Trait[]): ParagraphLook {
  const first = states[0]?.fill ?? [0, 0, 0];
  const shared = states.every((s) => sameRgb(first, s.fill));
  const fold = (traits: Trait[]): ParagraphLook['bold'] => {
    if (traits.every((t) => t === 'none')) return 'none';
    if (traits.every((t) => t === 'font')) return 'font';
    if (traits.every((t) => t === 'font' || t === 'ours')) return 'synthetic';
    return 'mixed';
  };
  return {
    ...(shared ? { fill: [first[0] ?? 0, first[1] ?? 0, first[2] ?? 0] as const } : {}),
    bold: fold(bold),
    italic: fold(italic),
  };
}

/** The paragraph's look as the style change reads it (`objects` on `pagePtr`). */
function read(raw: RawText, ptrs: readonly number[], objects: readonly StyledObject[]) {
  const states = ptrs.map((obj) => stateOf(raw, obj));
  const bold = states.map((s, i) => boldTrait(raw, ptrs[i] ?? 0, s, objects[i]?.fontBold === true));
  const italic = states.map((s, i) => italicTrait(s, objects[i]?.fontItalic === true));
  return { states, bold, italic, look: lookOf(states, bold, italic) };
}

function sameLook(a: ParagraphLook, b: ParagraphLook): boolean {
  return (
    a.bold === b.bold &&
    a.italic === b.italic &&
    (a.fill === undefined ? b.fill === undefined : sameRgb(a.fill, b.fill))
  );
}

/**
 * Sets `obj` from `from` to `s` (the planned state, or `from` back on a rollback), touching only
 * what differs: `SetFillColor` writes DeviceRGB, so a fill that does not change is never set
 * and a CMYK or spot colour stays as it is.
 */
function setState(raw: RawText, obj: number, s: ObjectState, from: ObjectState): void {
  const { m } = raw;
  const same = (a: readonly number[] | undefined, b: readonly number[] | undefined) =>
    a !== undefined && b !== undefined && a.every((v, i) => v === b[i]);
  if (!same(s.fill, from.fill)) {
    m.FPDFPageObj_SetFillColor(
      obj,
      s.fill[0] ?? 0,
      s.fill[1] ?? 0,
      s.fill[2] ?? 0,
      s.fill[3] ?? 255,
    );
  }
  if (s.stroke && !same(s.stroke, from.stroke)) {
    m.FPDFPageObj_SetStrokeColor(
      obj,
      s.stroke[0] ?? 0,
      s.stroke[1] ?? 0,
      s.stroke[2] ?? 0,
      s.stroke[3] ?? 255,
    );
  }
  if (s.width !== undefined && s.width !== from.width) m.FPDFPageObj_SetStrokeWidth(obj, s.width);
  if (s.mode !== from.mode) m.FPDFTextObj_SetTextRenderMode(obj, s.mode);
  if (!same(s.matrix, from.matrix)) raw.setMatrix(obj, s.matrix);
}

/** What `obj` becomes under `change`; throws the refusal when it cannot take it. */
function planned(
  raw: RawText,
  obj: number,
  s: ObjectState,
  bold: Trait,
  italic: Trait,
  change: ParagraphRestyle,
): ObjectState {
  if ((change.fill !== undefined || change.bold !== undefined) && bold === 'own') {
    throw paragraphRefusalError('style-drawn', 'its text has a render mode of its own');
  }
  if (change.italic !== undefined && italic === 'own') {
    throw paragraphRefusalError('style-drawn', 'its text has a slant of its own');
  }
  const fill = change.fill
    ? [change.fill[0], change.fill[1], change.fill[2], s.fill[3] ?? 255]
    : s.fill;
  let next: ObjectState = { ...s, fill };
  let strong = bold === 'ours';
  if (change.bold === true && bold === 'none') strong = true;
  if (change.bold === false && bold === 'ours') strong = false;
  if (change.italic === true && italic === 'none') {
    next = { ...next, matrix: multiply(SKEW, s.matrix) };
  } else if (change.italic === false && italic === 'ours') {
    // Float residue of the skew taken out is no skew: an upright matrix writes upright.
    const upright = multiply(UNSKEW, s.matrix).map((v) => (Math.abs(v) < 1e-5 ? 0 : v));
    next = { ...next, matrix: upright as unknown as TextMatrix };
  }
  if (strong) {
    next = { ...next, mode: 2, stroke: next.fill, width: boldWidth(raw, obj, next.matrix) };
  } else if (bold === 'ours') {
    next = { ...next, mode: 0 };
  }
  return next;
}

function sameState(a: ObjectState, b: ObjectState): boolean {
  return (
    sameRgb(a.fill, b.fill) &&
    a.mode === b.mode &&
    (a.mode !== 2 ||
      (sameRgb(a.stroke ?? [], b.stroke) && near(a.width ?? 0, b.width ?? 0, 1e-3))) &&
    a.matrix.every((v, i) => near(v, b.matrix[i] ?? NaN, 1e-4))
  );
}

/**
 * Restyles `objects` of page `pageIndex` (on `access`, the source or a dry run's copy) and,
 * when `commit`, writes the page and reads it back. Returns the look before and after.
 */
export function restyleParagraph(
  access: RawAccess,
  pageIndex: number,
  objects: readonly StyledObject[],
  change: ParagraphRestyle,
  commit: boolean,
): { before: ParagraphLook; after: ParagraphLook; changed: number; readback?: string } {
  const raw = new RawText(access.module, access.memory);
  const ptrsOf = (pagePtr: number) => {
    const all = raw.pageObjects(pagePtr);
    return objects.map(({ index }) => {
      const obj = all[index];
      if (!obj || raw.objectType(obj) !== PAGEOBJ_TEXT) {
        throw textEditError('stale-run', `No text object at ${index} on page ${pageIndex + 1}`);
      }
      return obj;
    });
  };
  const page = access.doc.acquirePage(pageIndex);
  let plan: ObjectState[];
  let originals: ObjectState[];
  let before: ParagraphLook;
  let texts: string[] = [];
  try {
    const ptrs = ptrsOf(page.pagePtr);
    // The objects' text, read again after the write (a dry run's copy has no text page).
    if (commit) {
      const textPage = page.getTextPage();
      texts = ptrs.map((obj) => raw.objectText(obj, textPage));
    }
    const was = read(raw, ptrs, objects);
    before = was.look;
    if (change.before && !sameLook(change.before, before)) {
      throw textEditError('stale-run', 'The paragraph is not drawn as when the style was changed');
    }
    if (
      (change.bold === false &&
        was.bold.every((t) => t === 'font' || t === 'none') &&
        was.bold.includes('font')) ||
      (change.italic === false &&
        was.italic.every((t) => t === 'font' || t === 'none') &&
        was.italic.includes('font'))
    ) {
      throw paragraphRefusalError('style-font', 'the font is bold or italic itself');
    }
    originals = was.states;
    plan = ptrs.map((obj, i) =>
      planned(
        raw,
        obj,
        was.states[i] as ObjectState,
        was.bold[i] ?? 'none',
        was.italic[i] ?? 'none',
        change,
      ),
    );
    // Nothing to change (bold asked of a bold font): the page is not written again.
    if (countChanged(originals, plan) === 0) return { before, after: before, changed: 0 };
    ptrs.forEach((obj, i) =>
      setState(raw, obj, plan[i] as ObjectState, originals[i] as ObjectState),
    );
    // What PDFium holds now must be what was planned.
    ptrs.forEach((obj, i) => {
      if (!sameState(stateOf(raw, obj), plan[i] as ObjectState)) {
        throw textEditError('verification-failed', 'A text object did not take its style');
      }
    });
    if (!commit) {
      return {
        before,
        after: read(raw, ptrs, objects).look,
        changed: countChanged(originals, plan),
      };
    }
    if (!raw.m.FPDFPage_GenerateContent(page.pagePtr)) {
      throw new Error('FPDFPage_GenerateContent failed');
    }
  } finally {
    page.release();
    // Uncommitted or failed before writing: closing the page drops every change.
    access.dropPageCache(pageIndex);
  }

  // Read back from the page as written: every object as planned.
  const again = access.doc.acquirePage(pageIndex);
  try {
    const ptrs = ptrsOf(again.pagePtr);
    const textPage = again.getTextPage();
    const readback = ptrs.map((obj) => raw.objectText(obj, textPage));
    const bad = ptrs.findIndex(
      (obj, i) => !sameState(stateOf(raw, obj), plan[i] as ObjectState) || readback[i] !== texts[i],
    );
    if (bad >= 0) {
      ptrs.forEach((obj, i) => setState(raw, obj, originals[i] as ObjectState, stateOf(raw, obj)));
      raw.m.FPDFPage_GenerateContent(again.pagePtr);
      throw textEditError('verification-failed', 'The page did not read back with the new style');
    }
    return {
      before,
      after: read(raw, ptrs, objects).look,
      changed: countChanged(originals, plan),
      readback: readback.join(''),
    };
  } finally {
    again.release();
    access.dropPageCache(pageIndex);
  }
}

function countChanged(a: readonly ObjectState[], b: readonly ObjectState[]): number {
  return a.filter((s, i) => !sameState(s, b[i] as ObjectState)).length;
}
