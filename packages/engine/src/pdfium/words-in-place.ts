/**
 * The words of a line in the order they stand (PF-60). PDFium gives the words of a line that is
 * turned on its page by their place from left to right, a few at a time: those of a scan that lay on
 * its head came as "ile veren Kiraya", and were copied and searched so. Words of one line are put
 * back along the way their own letters run. A line that runs from left to right in the file, as nearly
 * all do, is left as it is, and so is one whose words are read from the right.
 */
import type { TextRun } from '../types';

type Glyph = TextRun['glyphs'][number];
type Line = Pick<TextRun, 'text' | 'glyphs'>;

const FROM_THE_RIGHT = /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufefc]/u;

interface Word {
  readonly text: string;
  readonly glyphs: Glyph[];
}

/** The line's words with their glyphs; undefined where a glyph is in none of them. */
function wordsOf({ text, glyphs }: Line): Word[] | undefined {
  const words: Word[] = [];
  const left = glyphs.filter((glyph) => glyph.text.trim() !== '');
  for (const part of text.split(/\s+/u)) {
    if (part === '') continue;
    const own: Glyph[] = [];
    let rest = part;
    for (let next = left[0]; next !== undefined && rest.startsWith(next.text); next = left[0]) {
      own.push(next);
      rest = rest.slice(next.text.length);
      left.shift();
    }
    if (rest !== '' || own.length === 0) return undefined;
    words.push({ text: part, glyphs: own });
  }
  return left.length === 0 ? words : undefined;
}

export function wordsInPlace<T extends Line>(line: T): T {
  if (!line.text.includes(' ') || FROM_THE_RIGHT.test(line.text)) return line;
  const middle = ({ rect }: Glyph) => ({ x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 });
  const words = wordsOf(line);
  if (words === undefined) return line;
  // The way the letters run, all words together.
  let x = 0;
  let y = 0;
  for (const { glyphs } of words) {
    const [first, last] = [glyphs[0], glyphs.at(-1)];
    if (first === undefined || last === undefined) continue;
    x += middle(last).x - middle(first).x;
    y += middle(last).y - middle(first).y;
  }
  // From left to right is PDFium's own order.
  if (x > Math.abs(y)) return line;
  const size = Math.hypot(x, y);
  if (size === 0) return line;
  const along = ({ glyphs }: Word) => {
    const first = glyphs[0];
    return first === undefined ? 0 : (middle(first).x * x + middle(first).y * y) / size;
  };
  if (words.every((word, i) => i === 0 || along(word) >= along(words[i - 1] ?? word))) return line;
  const sorted = [...words].sort((a, b) => along(a) - along(b));
  return {
    ...line,
    text: sorted.map((word) => word.text).join(' '),
    glyphs: sorted.flatMap((word) => word.glyphs),
  };
}
