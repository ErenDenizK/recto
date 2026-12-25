/**
 * The new app's text box (DSN-116): a /FreeText set in the bundled sans the engine embeds
 * (Inter: ğ ş İ ı included), laid out here exactly as the engine lays out its appearance, so
 * the box the interface types in and the committed annotation hold the same lines at the same
 * places (`annotations/free-text-appearance.ts` of the engine).
 *
 * - **Face.** Every box asks for the bundled face (`bundledFace`), whatever its text: PDFium's
 *   own appearance would set WinAnsi text in Helvetica, and the box would change face when it
 *   is committed. The interface loads the same file (`TEXT_BOX_FACE`) and measures with it.
 * - **Lines.** The engine's rule (`wrapTextBox`): left-aligned, words wrapped at the box's
 *   width, a word wider than the box broken between characters, `\n` starts a line. The first
 *   baseline lies one ascent below the box's top and lines are ascent plus descent apart
 *   (`TEXT_BOX_ASCENT`, `TEXT_BOX_LEADING`: the face's own metrics, read by the engine from the
 *   same file), which is also CSS's line box for that face at that line height.
 * - **Size.** A box is as wide as its widest line (and a hair more, `WIDTH_SLACK_PT`, so the
 *   engine's own measure never wraps a line that fits), up to the width it may take (the page's
 *   margin), and as tall as its lines. It grows right as it is typed, then down.
 *
 * The interface measures (`measure`: a string's advance width at 1 pt, without kerning, as the
 * engine's embedded font advances) and keeps the box's top-left where it was placed.
 *
 * - **Turned pages** (DSN-159). A box reads upright at the turn its page was shown at when it was
 *   made (`upright`, `viewer/upright.ts`): its lines, width and top left are the box's as read,
 *   its /Rect is user space.
 */
import type { Rect, Rotation } from '@pdf-editor/document-model';
import type { FreeTextAnnotation, NewAnnotation } from '@pdf-editor/engine';

import { roundRect } from '../ink/commit';
import { readPoint, readRect } from '../viewer/upright';

/** The bundled face the text box is set in (the engine's `freeTextFace` for a sans family). */
export const TEXT_BOX_FACE = { family: 'inter', weight: 400 } as const;

/** Inter's ascent (hhea and typo, 1984 of 2048 units) per point of font size. */
export const TEXT_BOX_ASCENT = 1984 / 2048;
/** Inter's ascent plus descent (494 units), per point: the distance between baselines. */
export const TEXT_BOX_LEADING = (1984 + 494) / 2048;

/** Added to a box's widest line, points: the engine's measure and ours may differ by a hair. */
export const WIDTH_SLACK_PT = 0.5;

/** The sizes the text box offers, points (DSN-116). */
export const TEXT_BOX_SIZES = [10, 14, 20] as const;

/** A string's advance width at a font size of 1 pt. */
export type Measure = (text: string) => number;

/**
 * `text` broken into lines no wider than `width` (points, at `fontSize`): the engine's
 * `wrapFreeText`, ported so the interface lays out what the engine will draw. Words keep their
 * trailing space while a line is built and are measured without it.
 */
export function wrapTextBox(
  text: string,
  width: number,
  fontSize: number,
  measure: Measure,
): string[] {
  const at = (s: string) => measure(s) * fontSize;
  const lines: string[] = [];
  for (const paragraph of text.split(/\r\n|\r|\n/)) {
    let line = '';
    for (const word of paragraph.split(/(?<= )/)) {
      if (line === '' || at((line + word).trimEnd()) <= width) {
        line += word;
      } else {
        lines.push(line.trimEnd());
        line = word;
      }
      // A word wider than the box breaks between characters (at least one per line).
      while (at(line.trimEnd()) > width && Array.from(line.trimEnd()).length > 1) {
        const chars = Array.from(line);
        let take = 1;
        while (take < chars.length && at(chars.slice(0, take + 1).join('')) <= width) take++;
        lines.push(chars.slice(0, take).join('').trimEnd());
        line = chars.slice(take).join('');
      }
    }
    lines.push(line.trimEnd());
  }
  return lines;
}

/**
 * `text` as a box draws it: what has nothing to draw (a joiner, a soft hyphen, a control character
 * of a paste) is left out, for the face lacks most of it and one such would cost the whole box;
 * every way of ending a line is `\n`. A tab is a space: the browser and the engine give it widths
 * of their own, and the words after it wrapped out of the box.
 */
export function drawnText(text: string): string {
  return text
    .replace(/\r\n?|[\v\f\u0085\u2028\u2029]/g, '\n')
    .replaceAll('\t', ' ')
    .replace(/(?!\n)\p{Cc}|\p{Default_Ignorable_Code_Point}/gu, '');
}

/** The letters of `text`, as a person sees them, that a face with `characters` cannot write (TXT-31). */
export function unwritable(text: string, characters: ReadonlySet<number>): string[] {
  const missing = new Set<string>();
  for (const { segment } of new Intl.Segmenter().segment(text)) {
    const drawn = Array.from(drawnText(segment).replaceAll('\n', ''));
    if (drawn.some((ch) => !characters.has(ch.codePointAt(0) ?? 0))) missing.add(segment);
  }
  return [...missing];
}

export interface TextBoxLayout {
  readonly lines: readonly string[];
  /** Points. */
  readonly width: number;
  readonly height: number;
}

/**
 * The lines and size of a box holding `text` at `fontSize`, at most `maxWidth` wide (points).
 * An empty box is one line high and wide enough for the caret.
 */
export function layoutTextBox(
  text: string,
  fontSize: number,
  maxWidth: number,
  measure: Measure,
): TextBoxLayout {
  const lines = wrapTextBox(text, maxWidth, fontSize, measure);
  const widest = Math.max(0, ...lines.map((line) => measure(line) * fontSize));
  const width = Math.min(maxWidth, Math.max(widest + WIDTH_SLACK_PT, fontSize / 2));
  return { lines, width, height: lines.length * TEXT_BOX_LEADING * fontSize };
}

/**
 * The rect of a box laid out as `layout` whose top-left as read is user-space point `top` (y up),
 * upright at the turn `upright`.
 */
export function textBoxRectAt(
  top: { readonly x: number; readonly y: number },
  layout: TextBoxLayout,
  upright: Rotation = 0,
): Rect {
  return roundRect(readRect(top, layout, upright));
}

/** What a text box is drawn with. */
export interface TextBoxStyle {
  readonly fontSize: number;
  /** `#RRGGBB`. */
  readonly color: string;
  /** The turn the page is shown at, at which the text reads upright (DSN-159). */
  readonly upright?: Rotation;
}

/**
 * A new text box holding `text` at `rect`, in the bundled face; undefined for no text (an empty
 * box is dropped, trailing white space does not count).
 */
export function textBoxDraft(
  pageIndex: number,
  rect: Rect,
  text: string,
  style: TextBoxStyle,
): NewAnnotation | undefined {
  const kept = text.replace(/\s+$/, '');
  if (kept === '') return undefined;
  return {
    kind: 'free-text',
    pageIndex,
    rect: roundRect(rect),
    text: kept,
    contents: kept,
    fontSize: style.fontSize,
    textColor: style.color,
    bundledFace: true,
    ...(style.upright ? { upright: style.upright } : {}),
  };
}

/**
 * `box` holding `text` at `rect`, in the bundled face; undefined for no text (an emptied box is
 * deleted by the caller instead).
 */
export function textBoxEdited(
  box: FreeTextAnnotation,
  rect: Rect,
  text: string,
): FreeTextAnnotation | undefined {
  const kept = text.replace(/\s+$/, '');
  if (kept === '') return undefined;
  return { ...box, rect: roundRect(rect), text: kept, contents: kept, bundledFace: true };
}

/** The top-left of a box as read, upright at the turn `upright`, in user space (y up). */
export function textBoxTop(
  rect: Rect,
  upright: Rotation = 0,
): { readonly x: number; readonly y: number } {
  return readPoint(rect, upright, 0, 0);
}
