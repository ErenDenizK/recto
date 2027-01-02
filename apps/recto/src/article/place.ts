/**
 * Where one is in the text view, and how large its pictures are (DSN-180). A place is a page and
 * how far down it, so it means the same on the pages and in the text. Pure maths; `reading.ts`
 * measures.
 */
import type { PicturePiece } from '@pdf-editor/app-core/article';

export interface Place {
  readonly page: number;
  /** 0 at the page's top edge, 1 at its bottom one. */
  readonly y: number;
}

/** Letters that are read one by one, in a table or code, are never drawn smaller, px. */
const LEAST_LETTERS = 11;

/** Where on its page a piece starts, and how much of the page's height a picture is of. */
export interface Extent {
  readonly start: number;
  /** 0 for text, which is not measured. */
  readonly tall: number;
}

/**
 * Which of a page's pieces stands at `y`: the nearest one that starts at or before it. Pieces are
 * in reading order, which in two columns is not from top to bottom. -1, the page's top, when `y`
 * is over the first of them, whatever else is up there; and a picture that stands higher than what
 * is read before it (a drawing beside the text) is meant only by a place on it.
 */
export function pieceAt(pieces: readonly Extent[], y: number): number {
  if (y < (pieces[0]?.start ?? 0)) return -1;
  let best = -1;
  for (const [i, { start, tall }] of pieces.entries()) {
    const aside = tall > 0 && start < (pieces[i - 1]?.start ?? 0) && y > start + tall;
    if (start <= y && !aside && start > (pieces[best]?.start ?? -Infinity)) best = i;
  }
  return best;
}

/** The last of `count` things, one under the other, that starts at or over `line`; else the first. */
export function standingAt(count: number, topOf: (index: number) => number, line: number): number {
  let low = 0;
  let high = count - 1;
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if (topOf(middle) <= line) low = middle;
    else high = middle - 1;
  }
  return low;
}

/** Something on the screen and where it stood, px from the top. */
export interface Mark<T> {
  readonly el: T;
  readonly top: number;
}

/**
 * How far the text must be scrolled for what was being read to stand where it stood: by the first
 * of `marks` that is still there (`topOf` undefined: it is not). Nothing when none is.
 */
export function moved<T>(marks: readonly Mark<T>[], topOf: (el: T) => number | undefined): number {
  for (const { el, top } of marks) {
    const now = topOf(el);
    if (now !== undefined) return now - top;
  }
  return 0;
}

/**
 * A picture's width: its letters about as large as the text around it (`em`, the column's own
 * size), and no wider than the column. The letters of a table or of code are at least 11 px; one
 * too wide for the column then slides sideways in its frame.
 */
export function pictureWidth({ box, shows, letters }: PicturePiece, body: number): string {
  const fitting = `min(100%, ${round(box.width / body)}em)`;
  const read = shows === 'table' || shows === 'code';
  if (!read || letters === undefined) return fitting;
  return `max(${fitting}, ${round((box.width * LEAST_LETTERS) / letters)}px)`;
}

const round = (value: number) => Math.round(value * 100) / 100;
