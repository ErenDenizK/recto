/**
 * What the text view shows of a page (PRD-48): its text as pieces in reading order, and in their
 * places, as pictures of the page, whatever could not be set truthfully as text.
 */

/** A rectangle of the displayed page (turned as the person sees it), in points, y down. */
export interface PageBox {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

/** A stretch of text in one style. A `\n` in it is a line break the document's author set. */
export interface TextRun {
  readonly text: string;
  readonly bold?: true;
  readonly italic?: true;
  readonly mono?: true;
  /** Raised above the line (`n²`, a note's number) or lowered below it (`H₂O`). */
  readonly shift?: 'raised' | 'lowered';
}

interface Piece {
  /** Where the piece starts on its page: 0 at the top edge, 1 at the bottom one. */
  readonly y: number;
}

export interface HeadingPiece extends Piece {
  readonly kind: 'heading';
  readonly level: 1 | 2 | 3;
  readonly runs: readonly TextRun[];
}

export interface ParagraphPiece extends Piece {
  readonly kind: 'paragraph';
  readonly runs: readonly TextRun[];
  /** Size on the page, points. */
  readonly size: number;
  /** Set smaller than the document's text: a caption, a footnote, a line above a title. */
  readonly small?: true;
}

export interface ItemPiece extends Piece {
  readonly kind: 'item';
  /** The item's own number or letter (`1.`, `b)`); absent for a bullet. Not in `runs`. */
  readonly marker?: string;
  readonly runs: readonly TextRun[];
  readonly small?: true;
}

export interface PicturePiece extends Piece {
  readonly kind: 'picture';
  /**
   * `table` and `code` are read letter by letter, so a view keeps their letters large enough;
   * `whole` is the page itself: then only the words a recognition left on it follow.
   */
  readonly shows: 'figure' | 'table' | 'code' | 'whole';
  readonly box: PageBox;
  /**
   * A formula: it is part of what is said around it, so the words before it never go on past it.
   */
  readonly formula?: true;
  /** Its smallest letters, points on the page; absent when the page holds no letters there. */
  readonly letters?: number;
}

export type ArticlePiece = HeadingPiece | ParagraphPiece | ItemPiece | PicturePiece;

export interface ArticlePage {
  /** In reading order; empty for a blank page. */
  readonly pieces: readonly ArticlePiece[];
  /** The size of the document's running text around this page, points. */
  readonly body: number;
  /**
   * The page has no letters of its own, or only hidden ones that a recognition left: those stand
   * under its picture, as they may be wrong (DSN-193).
   */
  readonly scan: boolean;
}
