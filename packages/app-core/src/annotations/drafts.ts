/**
 * The marks the tools make, as the annotations the engine creates (`createAnnotations`): text
 * marks over selected text, shapes dragged out on the page, text boxes and notes. Pen strokes,
 * Highlighter strokes and held shapes come from the ink core (`inkAnnotation`,
 * `highlighterAnnotation`, `shapeDraft`).
 *
 * Ported from the old app's `annotations/drafts.ts`, `selection-markup.ts` (the glyphs a text
 * selection covers: the ink core's `glyphsInRects`) and the drag-to-draft step of
 * `AnnotationLayer.tsx` (`finishDraw`) and `InlineEditors.tsx`, without the DOM: the interface
 * maps a browser selection to user-space rects on each page, and measures the text box.
 */
import type { Rect } from '@pdf-editor/document-model';
import type { NewAnnotation, TextRun } from '@pdf-editor/engine';

import { cssPointToUser, roundRect } from '../ink/commit';
import { boundsOf, type Point, snapAngle, snapSquare } from '../ink/ink';
import { glyphsInRects, quadsForGlyphs } from '../ink/quads';
import { type Box, displayedSize, type PageFrame } from '../viewer/geometry';
import { boxFromPoints, cssBoxToUser, noteRectForIcon, rectFromPoints } from './geometry';

/** The text marks the app makes over selected text. */
export type TextMarkKind = 'highlight' | 'underline' | 'strikeout';

/** The shapes dragged out with a shape tool. */
export type DragShape = 'rectangle' | 'ellipse' | 'line' | 'arrow';

/** A drag shorter than this (CSS px) is a tap, not a drawn shape. */
export const DRAG_THRESHOLD_PX = 4;

/** A tapped text box's width, points (it grows down as the text wraps). */
export const TEXT_BOX_WIDTH_PT = 200;

/** A note's icon, points a side. */
export const NOTE_SIZE_PT = 20;

/** The style a mark is made in (the tool's remembered style). */
export interface MarkStyle {
  /** `#RRGGBB`. */
  readonly color: string;
  readonly opacity: number;
  /** Shapes: the border's width, points. */
  readonly strokeWidth: number;
}

function rectUnion(a: Rect, b: Rect): Rect {
  return rectFromPoints(
    { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y) },
    { x: Math.max(a.x + a.width, b.x + b.width), y: Math.max(a.y + a.height, b.y + b.height) },
  );
}

/** A text mark over `quads` (user space), its rect their union. */
export function markupDraft(
  kind: TextMarkKind,
  pageIndex: number,
  quads: readonly Rect[],
  color: string,
  opacity: number,
): NewAnnotation {
  let rect = quads[0] ?? { x: 0, y: 0, width: 0, height: 0 };
  for (const q of quads) rect = rectUnion(rect, q);
  return { kind, pageIndex, quads, rect: roundRect(rect), color, opacity };
}

/**
 * The text mark over the text a selection covers on one page (`rects`, user space), one quad
 * per line; undefined when it covers no glyph.
 */
export function textMarkDraft(
  kind: TextMarkKind,
  pageIndex: number,
  runs: readonly TextRun[],
  rects: readonly Rect[],
  style: Pick<MarkStyle, 'color' | 'opacity'>,
): NewAnnotation | undefined {
  const quads = quadsForGlyphs(runs, glyphsInRects(runs, rects));
  if (quads.length === 0) return undefined;
  return markupDraft(kind, pageIndex, quads, style.color, style.opacity);
}

/** Whether a press from `start` to `end` (CSS px) is a drag rather than a tap. */
export function dragged(start: Point, end: Point): boolean {
  return Math.hypot(end.x - start.x, end.y - start.y) >= DRAG_THRESHOLD_PX;
}

/**
 * A line's /Rect: the box of its two ends (user space), grown by half its width and 6 pt more,
 * so its caps lie inside. The drag that draws a line and the drag of one of its ends agree.
 */
export function lineRect(vertices: readonly Point[], strokeWidth: number): Rect {
  return roundRect(boundsOf([vertices], strokeWidth / 2 + 6));
}

/**
 * The shape dragged from `start` to `end` (CSS px of the displayed page): a rectangle is a
 * /Square and an ellipse a /Circle in the dragged box; a line is a /Line and an arrow a /Line
 * with an open arrow at its end. Shift makes a square or circle, and snaps a line to 45°.
 * Undefined for a tap.
 */
export function dragShapeDraft(
  shape: DragShape,
  frame: PageFrame,
  pageIndex: number,
  start: Point,
  current: Point,
  shift: boolean,
  style: MarkStyle,
): NewAnnotation | undefined {
  if (!dragged(start, current)) return undefined;
  const line = shape === 'line' || shape === 'arrow';
  const end = !shift ? current : line ? snapAngle(start, current) : snapSquare(start, current);
  const base = {
    pageIndex,
    opacity: style.opacity,
    color: style.color,
    strokeWidth: style.strokeWidth,
  };
  if (!line) {
    const rect = roundRect(cssBoxToUser(frame, boxFromPoints(start, end)));
    return { ...base, kind: shape === 'rectangle' ? 'square' : 'circle', rect };
  }
  const vertices = [cssPointToUser(frame, start), cssPointToUser(frame, end)];
  return {
    ...base,
    kind: 'line',
    rect: lineRect(vertices, style.strokeWidth),
    vertices,
    ...(shape === 'arrow' ? { lineEndings: { start: 'none', end: 'open-arrow' } } : {}),
  };
}

/**
 * Where a text box goes for a press from `start` to `end` (CSS px): a drag gives its box (and
 * the box keeps that width), a tap a box `TEXT_BOX_WIDTH_PT` wide that grows to its text.
 */
export function textBoxRect(
  frame: PageFrame,
  start: Point,
  end: Point,
): { readonly rect: Rect; readonly fixedWidth: boolean } {
  const isDrag = dragged(start, end);
  const box: Box = isDrag
    ? boxFromPoints(start, end)
    : { left: start.x, top: start.y, width: TEXT_BOX_WIDTH_PT * frame.scale, height: 0 };
  return { rect: roundRect(cssBoxToUser(frame, box)), fixedWidth: isDrag };
}

/**
 * A text box (/FreeText) holding `text` in `rect` (user space, as the interface measured it),
 * or undefined for no text (trailing white space does not count).
 */
export function freeTextDraft(input: {
  readonly pageIndex: number;
  readonly rect: Rect;
  readonly text: string;
  readonly fontSize: number;
  /** `#RRGGBB`: the text's colour (`textColorOn` picks one for a dark page). */
  readonly textColor: string;
  readonly opacity: number;
}): NewAnnotation | undefined {
  const text = input.text.replace(/\s+$/, '');
  if (text === '') return undefined;
  return {
    kind: 'free-text',
    pageIndex: input.pageIndex,
    rect: roundRect(input.rect),
    text,
    fontSize: input.fontSize,
    textColor: input.textColor,
    opacity: input.opacity,
  };
}

/**
 * Where a note tapped at `at` (CSS px) goes: the /Rect whose icon is drawn with its middle under
 * the tap, or as near to it as the page lets the whole icon stand.
 */
export function noteRect(frame: PageFrame, at: Point): Rect {
  const side = NOTE_SIZE_PT * frame.scale;
  const page = displayedSize(frame);
  const within = (v: number, length: number) =>
    Math.max(0, Math.min(v - side / 2, length * frame.scale - side));
  const icon = cssBoxToUser(frame, {
    left: within(at.x, page.width),
    top: within(at.y, page.height),
    width: side,
    height: side,
  });
  return roundRect(noteRectForIcon(frame, icon));
}

/**
 * A note (/Text with the Comment icon) at `rect` holding `text` in /Contents, or undefined for
 * no text (a new note left empty is not made).
 */
export function noteDraft(input: {
  readonly pageIndex: number;
  readonly rect: Rect;
  readonly text: string;
  readonly style: Pick<MarkStyle, 'color' | 'opacity'>;
}): NewAnnotation | undefined {
  const contents = input.text.trim();
  if (contents === '') return undefined;
  return {
    kind: 'text',
    pageIndex: input.pageIndex,
    rect: input.rect,
    contents,
    color: input.style.color,
    opacity: input.style.opacity,
    icon: 'Comment',
  };
}
