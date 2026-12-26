/**
 * A page's text blocks (`TextEditPages.pageParagraphs`) as they stand on the displayed page, and
 * what the article asks of them before it looks at the drawings: the size of the running text,
 * the running heads, and which blocks are certainly running text.
 */
import type { ParagraphBlock, ParagraphLine, ParagraphSpan } from '@pdf-editor/engine';

import { displayedSize, type PageFrame, userPointToCss, userRectToCss } from '../viewer/geometry';
import { type Edges, edges, overlapX, overlapY } from './box';

/** A page's text and how it stands: `frame` at one unit a point (`cssScale: 1`). */
export interface PageText {
  readonly frame: PageFrame;
  readonly blocks: readonly ParagraphBlock[];
}

export interface PlacedBlock {
  readonly block: ParagraphBlock;
  readonly box: Edges;
  /** Its lines one by one: the box of a paragraph is wider than its last line. */
  readonly lines: readonly Edges[];
  /** It reads from left to right on the page as displayed. */
  readonly upright: boolean;
  /** Its size as displayed, points. */
  readonly size: number;
  /** The start of its first line: the left edge and the baseline. */
  readonly start: { readonly x: number; readonly y: number };
}

/** The displayed page as a box. */
export function sheet(frame: PageFrame): Edges {
  const { width, height } = displayedSize(frame);
  return { x0: 0, y0: 0, x1: width * frame.scale, y1: height * frame.scale };
}

/** The page's blocks with letters on the visible page, in reading order. */
export function placeBlocks({ frame, blocks }: PageText): readonly PlacedBlock[] {
  const page = sheet(frame);
  const placed: PlacedBlock[] = [];
  for (const block of blocks) {
    if (block.text.trim() === '') continue;
    const box = edges(userRectToCss(frame, block.box));
    const x = (box.x0 + box.x1) / 2;
    const y = (box.y0 + box.y1) / 2;
    if (x < page.x0 || x > page.x1 || y < page.y0 || y > page.y1) continue;
    const { x: dx, y: dy } = block.direction;
    const first = block.lines[0];
    // Text space to user space (engine/types.ts, "Text space").
    const at = (x: number, y: number) =>
      userPointToCss(frame, { x: x * dx - y * dy, y: x * dy + y * dx });
    const lines = block.lines.map(({ x0, x1, baseline, size }): Edges => {
      const a = at(x0, baseline - 0.2 * size);
      const b = at(x1, baseline + 0.75 * size);
      return {
        x0: Math.min(a.x, b.x),
        y0: Math.min(a.y, b.y),
        x1: Math.max(a.x, b.x),
        y1: Math.max(a.y, b.y),
      };
    });
    const start = at(first?.x0 ?? 0, first?.baseline ?? 0);
    const along = { 0: dx, 90: dy, 180: -dx, 270: -dy }[frame.rotation];
    placed.push({
      block,
      box,
      lines,
      upright: along > 0.99,
      size: block.size * frame.scale,
      start,
    });
  }
  return placed;
}

/** Letters that a scan's recognition left under the picture: nobody sees them, they may be wrong. */
export const isHidden = ({ block }: PlacedBlock): boolean => block.refusal === 'invisible';

export const lettersIn = (text: string): number => text.replace(/\s+/gu, '').length;

/**
 * The size of the running text: the one most characters of the longer blocks have, in steps of
 * half a point, on this page and those around it.
 */
export function bodySize(pages: readonly (readonly PlacedBlock[])[]): number {
  const measure = (atLeast: number): number | undefined => {
    const counts = new Map<number, number>();
    for (const { block, size } of pages.flat()) {
      if (block.kind === 'cell' || block.text.length < atLeast) continue;
      const step = Math.round(size * 2) / 2;
      counts.set(step, (counts.get(step) ?? 0) + block.text.length);
    }
    return [...counts].sort((a, b) => b[1] - a[1])[0]?.[0];
  };
  return measure(60) ?? measure(1) ?? 10;
}

/** The part of the page at its top and its foot where running heads stand. */
const HEAD_BAND = 0.15;

/**
 * The page's running heads and feet: a line in the top or bottom band that stands at the same
 * height (2 pt) with the same words, whatever its numbers, on another of the pages around, and a
 * page number there with nothing but such lines beside it. Nothing but other heads lies between one
 * and the page's edge, so the figures of a table that runs over many pages are not taken for page
 * numbers. A heading larger than the text (`body`) must repeat to the digit: "Chapter 2" after
 * "Chapter 1" is a title, not a head. So is "Section 2" right over a title: it numbers that title.
 */
export function runningHeads(
  page: readonly PlacedBlock[],
  sheetBox: Edges,
  others: readonly { readonly blocks: readonly PlacedBlock[]; readonly sheet: Edges }[],
  body: number,
): ReadonlySet<PlacedBlock> {
  const heads = new Set<PlacedBlock>();
  if (others.length < 2) return heads;
  const words = (b: PlacedBlock) => {
    const isTitle = b.block.kind === 'heading' && b.size >= 1.15 * body;
    return (isTitle ? b.block.text : b.block.text.replace(/\d+/gu, '#')).trim();
  };
  const band = (b: PlacedBlock, on: Edges): 'top' | 'foot' | undefined => {
    if (b.block.kind === 'cell' || b.block.text.length >= 120) return undefined;
    if (b.box.y1 < on.y1 * HEAD_BAND) return 'top';
    return b.box.y0 > on.y1 * (1 - HEAD_BAND) ? 'foot' : undefined;
  };
  const known = new Map<string, number[]>();
  for (const { blocks, sheet: on } of others) {
    for (const b of blocks) {
      const where = band(b, on);
      if (where === undefined) continue;
      const key = `${where}:${words(b)}`;
      known.set(key, [...(known.get(key) ?? []), b.box.y0]);
    }
  }
  const numbersTitle = (b: PlacedBlock) =>
    /\p{L}.*\d/u.test(b.block.text) &&
    page.some(({ block, size, box }) => {
      const gap = box.y0 - b.box.y1;
      const isTitle = block.kind === 'heading' && size >= 1.15 * body;
      return isTitle && Math.abs(gap) < 0.6 * size && box.y1 > b.box.y1 && overlapX(box, b.box) > 0;
    });
  const banded = page.filter((b) => band(b, sheetBox) !== undefined && !numbersTitle(b));
  const repeated = banded.filter((b) =>
    known.get(`${band(b, sheetBox)}:${words(b)}`)?.some((y) => Math.abs(y - b.box.y0) <= 2),
  );
  // A number with a label beside it that is of this page alone is what the label says.
  const isAlone = (b: PlacedBlock) =>
    page.every(
      (other) => other === b || repeated.includes(other) || overlapY(b.box, other.box) <= 0,
    );
  const found = banded.filter(
    (b) =>
      repeated.includes(b) ||
      (/^[\p{P}\s]*(?:\d{1,4}|[ivxl]{1,6})[\p{P}\s]*$/u.test(b.block.text) && isAlone(b)),
  );
  for (const b of found) {
    const outside = (other: PlacedBlock) =>
      b.box.y0 < sheetBox.y1 / 2 ? other.box.y1 <= b.box.y0 : other.box.y0 >= b.box.y1;
    if (page.every((other) => found.includes(other) || !outside(other))) heads.add(b);
  }
  // Pages that are alike from edge to edge (forms, slides) have no heads: it is all they say.
  return heads.size === page.length ? new Set() : heads;
}

/** Every slice of a block's lines that shows something. */
function* spansOf(block: ParagraphBlock): Generator<ParagraphSpan> {
  for (const line of block.lines) for (const s of line.spans) if (s.text.trim() !== '') yield s;
}

export const isMono = (block: ParagraphBlock): boolean => {
  const spans = [...spansOf(block)];
  return spans.length > 0 && spans.every((s) => s.font.monospace);
};

export const isBold = (block: ParagraphBlock): boolean => {
  const spans = [...spansOf(block)];
  return spans.length > 0 && spans.every((s) => s.font.bold);
};

/** Fonts of formulas; a text face of the STIX family is not one. */
const MATHS = /CMMI|CMSY|CMEX|MSAM|MSBM|Math|Symbol|STIX(?!.*(?:Text|General-(?:Reg|Bold|Ital)))/iu;

/** A third or so of its letters stand in a font for formulas. */
export function isMaths(block: ParagraphBlock): boolean {
  let all = 0;
  let maths = 0;
  for (const s of spansOf(block)) {
    const n = lettersIn(s.text);
    all += n;
    if (MATHS.test(s.font.baseName)) maths += n;
  }
  return maths >= 0.3 * Math.max(1, all);
}

/** A gap over 2 em inside a line: the line is a row of a table. */
const isRow = (line: ParagraphLine): boolean =>
  line.spans.some((s, i) => {
    const next = line.spans[i + 1];
    return next !== undefined && next.x0 - s.x1 > 2 * line.size;
  });

/** Certainly running text: all else is a heading, a short line or a doubt. */
export function isSolid({ block, upright, size }: PlacedBlock, body: number): boolean {
  const { text, lines } = block;
  return (
    (block.kind === 'paragraph' || block.kind === 'list-item') &&
    upright &&
    // A large first letter only keeps the paragraph from being edited; its words are whole.
    (block.refusal === undefined || block.refusal === 'drop-cap') &&
    size >= 0.7 * body &&
    text.length >= 40 &&
    text.length / Math.max(1, lines.length) >= 18 &&
    !isMono(block) &&
    !isMaths(block) &&
    !lines.some(isRow)
  );
}

/** Blocks whose letters cannot be read as they are set on the page, whatever stands beside them. */
export function isDoubtful({ block, upright }: PlacedBlock): boolean {
  return (
    block.kind === 'cell' ||
    !upright ||
    ['type3', 'paths', 'vertical', 'nested-form'].includes(block.refusal ?? '') ||
    isMono(block) ||
    isMaths(block) ||
    block.lines.some(isRow)
  );
}
