/** A block's words as the article sets them: styled runs, and the joining of cut paragraphs. */
import type { ParagraphBlock, ParagraphLine, ParagraphSpan } from '@pdf-editor/engine';

import type { TextRun } from './types';

type Style = Omit<TextRun, 'text'>;

const same = (a: Style, b: Style): boolean =>
  a.bold === b.bold && a.italic === b.italic && a.mono === b.mono && a.shift === b.shift;

/** Where the slice's baseline stands across the line, in the line's own text space. */
function baselineOf(span: ParagraphSpan, { x, y }: ParagraphBlock['direction']): number {
  const matrix = span.textMatrix ?? span.matrix;
  return -matrix[4] * y + matrix[5] * x;
}

function styleOf(span: ParagraphSpan, line: ParagraphLine, block: ParagraphBlock): Style {
  const off = baselineOf(span, block.direction) - line.baseline;
  const little = span.size < 0.8 * line.size && Math.abs(off) > 0.05 * line.size;
  return {
    ...(span.font.bold ? { bold: true } : {}),
    ...(span.font.italic ? { italic: true } : {}),
    ...(span.font.monospace ? { mono: true } : {}),
    ...(little ? { shift: off > 0 ? 'raised' : 'lowered' } : {}),
  };
}

/** Appends a stretch, into the last run when the style goes on. */
function push(runs: TextRun[], text: string, style: Style): void {
  const last = runs.at(-1);
  if (last !== undefined && same(last, style))
    runs[runs.length - 1] = { ...last, text: last.text + text };
  else runs.push({ text, ...style });
}

/**
 * `block.text` from `from` on, in its styles. The styles come from the slices of the lines, letter
 * by letter; when those do not spell the block's text (a line-end hyphen dropped aside), the text
 * stands alone, without styles: a word is never lost for its looks.
 */
export function runsOf(block: ParagraphBlock, from = 0): readonly TextRun[] {
  const { text } = block;
  const plain: readonly TextRun[] = [{ text: text.slice(from) }];
  const styles: Style[] = [];
  const letters: string[] = [];
  const read = (span: ParagraphSpan, style: Style, slice = span.text) => {
    for (const letter of slice) {
      if (letter.trim() === '') continue;
      letters.push(letter);
      styles.push(style);
    }
  };
  if (block.dropCap) read(block.dropCap, {});
  for (const line of block.lines) {
    for (const span of line.spans) read(span, styleOf(span, line, block));
    if (line.end === 'joined') {
      letters.pop();
      styles.pop();
    }
  }
  const runs: TextRun[] = [];
  let at = 0;
  let offset = 0;
  let space = '';
  for (const letter of text) {
    const here = offset;
    offset += letter.length;
    if (letter.trim() === '') {
      if (here >= from) space += letter;
      continue;
    }
    const style = styles[at];
    if (style === undefined || letters[at] !== letter) return plain;
    at += 1;
    if (here < from) continue;
    // A space belongs to the run it follows, so a styled word never drags one in front of it.
    const last = runs.at(-1);
    if (last !== undefined && space !== '')
      runs[runs.length - 1] = { ...last, text: last.text + space };
    space = '';
    push(runs, letter, style);
  }
  return at === letters.length ? runs : plain;
}

export const plainText = (runs: readonly TextRun[]): string => runs.map((r) => r.text).join('');

/** The words start in the middle of a sentence. */
export const startsLower = (runs: readonly TextRun[]): boolean => /^\p{Ll}/u.test(plainText(runs));
/** The words end a sentence. */
export const isEnded = (runs: readonly TextRun[]): boolean =>
  /[.!?:;…]["'”’»)\]\s]*$/u.test(plainText(runs));

/** `next` goes on in the middle of the sentence that `runs` breaks off. */
export const goesOn = (runs: readonly TextRun[], next: readonly TextRun[]): boolean =>
  !isEnded(runs) && startsLower(next);

/** The last word is cut by a hyphen at the line's end. */
export const isCut = (runs: readonly TextRun[]): boolean =>
  /\p{L}[-\u00ad\u2010]$/u.test(plainText(runs));

/** Both as one text; a hyphen the cut left at the end goes, as at any line's end. */
export function joinRuns(a: readonly TextRun[], b: readonly TextRun[]): readonly TextRun[] {
  const runs = [...a];
  const last = runs.at(-1);
  if (last !== undefined && isCut(a)) {
    runs[runs.length - 1] = { ...last, text: last.text.slice(0, -1) };
  } else if (last !== undefined) {
    runs[runs.length - 1] = { ...last, text: `${last.text} ` };
  }
  for (const { text, ...style } of b) push(runs, text, style);
  return runs;
}
