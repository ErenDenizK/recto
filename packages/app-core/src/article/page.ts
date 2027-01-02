/**
 * One page as an article (PRD-48): the text that `settle` found safe to set, as headings,
 * paragraphs and list items in the page's reading order, and the pictures of the page in their
 * places between them. Pure: the blocks and the pixels come in, the pieces go out.
 */
import { isMaths, lettersIn, type PlacedBlock } from './blocks';
import { type Edges, grown, overlapX, pageBox, shared } from './box';
import { type ArticleInput, isBoldLine, type Picture, type Settled, settle } from './settle';
import { goesOn, isCut, isEnded, joinRuns, plainText, runsOf, startsLower } from './text';
import type { ArticlePage, ArticlePiece, ParagraphPiece, PicturePiece } from './types';

export type { PageText } from './blocks';
export type { Pixels } from './ink';
export type { ArticleInput } from './settle';

export function articlePage(input: ArticleInput): ArticlePage {
  return compose(settle(input));
}

/** The pieces of a page whose blocks have found their places. */
function compose(settled: Settled): ArticlePage {
  const { blocks, set, pictures, heads, body, scan, sheet, read } = settled;
  const text = blocks.filter((b) => set.has(b));
  const placed: { order: number; box: Edges; piece: ArticlePiece }[] = text.map((b, i) => ({
    order: i,
    box: b.box,
    piece: textPiece(b, text[i - 1], text[i + 1], settled),
  }));
  for (const picture of pictures) {
    placed.push({
      order: orderOf(picture, text, blocks),
      box: picture.box,
      piece: picturePiece(picture, [...text, ...heads], sheet),
    });
  }
  for (const [i, b] of read.entries()) {
    // Its words alone: the letters were given no looks.
    const y = Math.min(1, Math.max(0, b.box.y0 / sheet.y1));
    const piece = { kind: 'paragraph', y, runs: [{ text: b.block.text }], size: body } as const;
    placed.push({ order: pictures.length + i, box: b.box, piece });
  }
  placed.sort((a, b) => a.order - b.order || a.box.y0 - b.box.y0);

  const pieces: ArticlePiece[] = [];
  let last: { at: number; box: Edges } | undefined;
  for (const { piece, box } of placed) {
    const before = last === undefined ? undefined : pieces[last.at];
    // The paragraph goes on at the top of the next column, or right below. When something stands
    // between the two in one column (a formula), it belongs to the sentence: they stay apart.
    const whole = before && joined(before, piece);
    const next = last?.at === pieces.length - 1 && before?.kind === 'paragraph' && isLong(before);
    if (last && whole && (next || box.y0 < last.box.y0)) {
      pieces[last.at] = whole;
      last = { at: last.at, box };
      continue;
    }
    pieces.push(piece);
    if (!isAside(pieces, pieces.length - 1)) last = { at: pieces.length - 1, box };
  }
  return { pieces, body, scan };
}

/**
 * Pictures and small text stand between the parts of a cut paragraph without ending it, and so
 * does a caption set as large as the text: whole sentences right after a picture. A formula is no
 * such picture: the sentence runs through it, and what follows it is running text.
 */
function isAside(pieces: readonly ArticlePiece[], at: number): boolean {
  const piece = pieces[at];
  if (piece === undefined) return true;
  if (piece.kind === 'picture') return piece.formula !== true;
  if (piece.kind === 'heading') return false;
  if (piece.small || piece.kind !== 'paragraph') return piece.small === true;
  const before = pieces[at - 1];
  const afterPicture = before?.kind === 'picture' && !before.formula;
  return afterPicture && !startsLower(piece.runs) && isEnded(piece.runs);
}

/** The two as one paragraph when the second goes on with the first one's sentence. */
function joined(a: ArticlePiece, b: ArticlePiece): ParagraphPiece | undefined {
  if (a.kind !== 'paragraph' || b.kind !== 'paragraph' || b.small) return undefined;
  if (Math.abs(a.size - b.size) > 0.5 || !goesOn(a.runs, b.runs)) return undefined;
  return { ...a, runs: joinRuns(a.runs, b.runs) };
}

/**
 * Two pages that follow one another, the paragraph that the turn of the page cut made whole at the
 * end of the first. The same two pages when nothing is cut.
 */
export function joinPages(a: ArticlePage, b: ArticlePage): readonly [ArticlePage, ArticlePage] {
  const end = a.pieces.findLastIndex((_, i) => !isAside(a.pieces, i));
  const last = a.pieces[end];
  if (last === undefined) return [a, b];
  for (const [start, piece] of b.pieces.entries()) {
    const whole = joined(last, piece);
    if (whole !== undefined) {
      return [
        { ...a, pieces: a.pieces.with(end, whole) },
        { ...b, pieces: b.pieces.toSpliced(start, 1) },
      ];
    }
    if (!isAside(b.pieces, start)) break;
  }
  return [a, b];
}

/** A bullet; a marker with a letter or a digit is the item's own number. */
const isBullet = (marker: string): boolean => !/[\p{L}\p{N}]/u.test(marker);

function textPiece(
  b: PlacedBlock,
  before: PlacedBlock | undefined,
  after: PlacedBlock | undefined,
  { body, bulleted, sheet }: Settled,
): ArticlePiece {
  const { block, size } = b;
  const y = Math.min(1, Math.max(0, b.box.y0 / sheet.y1));
  const tag = /^H([1-6])$/u.exec(block.tag ?? '')?.[1];
  // Bold words that run on (a list of authors, the first line of a caption) are no title.
  const isTitle = block.kind === 'heading' && block.text.length < 120 && !isCut(runsOf(block));
  if (tag !== undefined || (isTitle && size >= 0.97 * body) || isNumberedTitle()) {
    const ratio = size / body;
    const level =
      tag === undefined ? (ratio >= 1.8 ? 1 : ratio >= 1.35 ? 2 : 3) : Math.min(3, Number(tag));
    return { kind: 'heading', y, level: level as 1 | 2 | 3, runs: runsOf(block) };
  }
  const small =
    size <= (block.kind === 'heading' ? 0.97 : 0.85) * body ? { small: true as const } : {};
  const { marker } = block;
  if (block.kind === 'list-item' && marker !== undefined && block.text.startsWith(marker)) {
    const from = block.text.length - block.text.slice(marker.length).trimStart().length;
    const own = isBullet(marker) ? {} : { marker };
    return { kind: 'item', y, ...own, runs: runsOf(block, from), ...small };
  }
  if (block.kind === 'list-item' || bulleted.has(b)) {
    return { kind: 'item', y, runs: runsOf(block), ...small };
  }
  return { kind: 'paragraph', y, runs: runsOf(block), size, ...small };

  /** "1. Introduction": a bold line that a paragraph follows, not one item of a bold list. */
  function isNumberedTitle(): boolean {
    if (block.kind !== 'list-item' || !isBoldLine(b)) return false;
    if (block.marker === undefined || isBullet(block.marker)) return false;
    const inList = (other: PlacedBlock | undefined) => other?.block.kind === 'list-item';
    return size >= 1.1 * body || (size >= 0.97 * body && !inList(before) && !inList(after));
  }
}

function picturePiece(
  { shows, box, drawn, holds }: Picture,
  text: readonly PlacedBlock[],
  sheet: Edges,
): PicturePiece {
  // Air around its letters, on each side as much as shows no line of the text beside it.
  let free = box;
  for (const side of ['x0', 'y0', 'x1', 'y1'] as const) {
    const wider = [4, 2].map((by): Edges => ({ ...free, [side]: grown(box, by)[side] }));
    free = wider.find((e) => text.every((b) => shared(e, b.box) <= shared(free, b.box))) ?? free;
  }
  const cut: Edges = {
    x0: Math.max(sheet.x0, free.x0),
    y0: Math.max(sheet.y0, free.y0),
    x1: Math.min(sheet.x1, free.x1),
    y1: Math.min(sheet.y1, free.y1),
  };
  return {
    kind: 'picture',
    y: cut.y0 / sheet.y1,
    shows,
    box: pageBox(cut),
    ...(!drawn && isFormula(holds) ? { formula: true as const } : {}),
    ...(holds.length === 0 ? {} : { letters: Math.min(...holds.map((b) => b.size)) }),
  };
}

/** Most of the letters are a formula's; a table's rows with a sign or two in them are not. */
function isFormula(holds: readonly PlacedBlock[]): boolean {
  const letters = (blocks: readonly PlacedBlock[]) =>
    blocks.reduce((n, { block }) => n + lettersIn(block.text), 0);
  return letters(holds.filter(({ block }) => isMaths(block))) > 0.5 * letters(holds);
}

/**
 * Where a picture stands among the blocks set as text, as a place between their numbers: after the
 * last one above it in its column. A title over all the columns is above every one of them, so a
 * drawing at the head of the second column stands before the text below it instead, not before the
 * whole first column. Beside no column at all it stands where the first of its own letters did.
 */
function orderOf(
  { box, holds }: Picture,
  text: readonly PlacedBlock[],
  blocks: readonly PlacedBlock[],
): number {
  const inColumn = (b: PlacedBlock) =>
    overlapX(b.box, box) > 0.3 * Math.min(b.box.x1 - b.box.x0, box.x1 - box.x0);
  const over = text.findLastIndex((b) => inColumn(b) && b.box.y0 < box.y0);
  const under = text.findIndex((b, i) => i > over && inColumn(b));
  const others = text.slice(over + 1, Math.max(0, under));
  const spans = (at: number) =>
    others.some((b) => text[at] !== undefined && overlapX(b.box, text[at].box) > 0);
  if (under >= 0 && (over < 0 || (spans(over) && !spans(under)))) return under - 0.5;
  if (over >= 0) return over + 0.5;
  const first = Math.min(...holds.map((b) => blocks.indexOf(b)));
  return text.filter((b) => blocks.indexOf(b) < first).length - 0.5;
}

/** Long enough to be running text rather than a line that stands for itself. */
const isLong = ({ runs }: ParagraphPiece): boolean => plainText(runs).length >= 40;
