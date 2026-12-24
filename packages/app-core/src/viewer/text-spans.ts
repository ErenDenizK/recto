/**
 * How a line of the text layer is set so that it lies on the printed one (DSN-162): in spans of
 * the layer's own font, each letter and word space made wider or narrower until every word begins
 * and ends where the file has it. The words of a line share a span while one spacing fits them
 * all, so a line is mostly one piece of text to a screen reader; a wide gap (a table's) or another
 * font begins a new one. A line with letters that join is one span, stretched as a whole.
 */
import type { TextLine } from './text-model';

/** One span of a line, lengths in points. */
export interface LineSpan {
  readonly text: string;
  readonly letterSpacing: number;
  readonly wordSpacing: number;
  /** Stretched along the line by this much, in place of the spacings. */
  readonly stretch?: number;
}

/** How far a word may stand off its printed place, as a share of the line's height. */
const TOLERANCE = 0.1;
/** Letters that join are not spaced apart. */
const JOINED = /[\u0590-\u08ff\u0900-\u0dff\ufb1d-\ufdff\ufe70-\ufefc]/u;

interface Word {
  readonly text: string;
  /** The space after it, "" for the last. */
  readonly space: string;
  readonly from: number;
  readonly to: number;
  readonly natural: number;
  readonly letters: number;
}

/** The spans of `line`; `measure` gives a text's width in the layer's font at the line's size. */
export function lineSpans(line: TextLine, measure: (text: string) => number): LineSpan[] {
  if (line.rtl || JOINED.test(line.text)) {
    const natural = measure(line.text);
    const stretch = natural > 0 ? line.length / natural : 1;
    return [{ text: line.text, letterSpacing: 0, wordSpacing: 0, stretch }];
  }
  const words = wordsOf(line, measure);
  const space = measure(' ');
  const spans: LineSpan[] = [];
  for (let first = 0; first < words.length; ) {
    let last = first;
    let fit = fitted(words, first, first, space);
    while (last + 1 < words.length) {
      const wider = fitted(words, first, last + 1, space);
      if (wider.off > TOLERANCE * line.thickness) break;
      fit = wider;
      last += 1;
    }
    const part = words.slice(first, last + 1);
    const text = part.map((w, i) => w.text + (i < part.length - 1 ? w.space : '')).join('');
    if (text !== '') spans.push({ text, letterSpacing: fit.letter, wordSpacing: fit.word });
    const end = words[last];
    if (end !== undefined && end.space !== '') {
      const gap = (words[last + 1]?.from ?? line.length) - end.to;
      spans.push({
        text: end.space,
        letterSpacing: gap / end.space.length - space,
        wordSpacing: 0,
      });
    }
    first = last + 1;
  }
  return spans;
}

function wordsOf(line: TextLine, measure: (text: string) => number): Word[] {
  const words: Word[] = [];
  let at = 0;
  for (const [whole, text = '', space = ''] of line.text.matchAll(/(\S*)(\s*)/gu)) {
    if (whole === '') continue;
    const from = line.chars[at]?.[0] ?? 0;
    const to = text === '' ? from : (line.chars[at + text.length - 1]?.[1] ?? from);
    const letters = Array.from(text).length;
    words.push({ text, space, from, to, natural: text === '' ? 0 : measure(text), letters });
    at += whole.length;
  }
  return words;
}

/** The one spacing that sets words `first` to `last` at their whole length, and how far off. */
function fitted(words: readonly Word[], first: number, last: number, space: number) {
  let long = 0;
  let natural = 0;
  let letters = 0;
  let gaps = 0;
  let spaces = 0;
  for (let i = first; i <= last; i += 1) {
    const word = words[i];
    if (word === undefined) break;
    long += word.to - word.from;
    natural += word.natural;
    letters += word.letters;
    const next = i < last ? words[i + 1] : undefined;
    if (next === undefined) continue;
    gaps += next.from - word.to;
    spaces += word.space.length;
  }
  const letter = letters > 0 ? (long - natural) / letters : 0;
  const word = spaces > 0 ? gaps / spaces - space - letter : 0;
  let off = 0;
  let at = words[first]?.from ?? 0;
  for (let i = first; i <= last; i += 1) {
    const one = words[i];
    if (one === undefined) break;
    off = Math.max(off, Math.abs(at - one.from));
    at += one.natural + one.letters * letter;
    off = Math.max(off, Math.abs(at - one.to));
    at += one.space.length * (space + letter + word);
  }
  return { letter, word, off };
}
