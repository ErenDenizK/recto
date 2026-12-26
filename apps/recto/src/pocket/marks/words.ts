/**
 * The words a finger goes over (DSN-176), without the DOM: whole words, from the one it pressed to
 * the one it is at, in reading order, whichever way it goes. Points are the displayed page's.
 */
import {
  type Box,
  type PageText,
  rangeBoxes,
  textNear,
  type TextRange,
  wordAt,
} from "@pdf-editor/app-core/viewer";

export interface Point {
  readonly x: number;
  readonly y: number;
}

/** A press further than this from every word is not on text, points. */
const REACH = 24;
const SPACE = /\s/u;
const LETTER = /[\p{L}\p{N}]/u;

/** The word at `at`; for a mark, with the word it stands against, before it or else after. */
function wordOf(page: PageText, at: number): TextRange {
  const { text } = page;
  let [from, to] = wordAt(page, at);
  const isWord = () => LETTER.test(text.slice(from, to));
  const own = from;
  while (!isWord() && from > 0 && !SPACE.test(text.charAt(from - 1))) {
    from = wordAt(page, from - 1)[0];
  }
  if (!isWord()) from = own;
  while (!isWord() && to < text.length && !SPACE.test(text.charAt(to))) to = wordAt(page, to)[1];
  return [from, to];
}

/** The word under a press, or the nearest one within reach of it. */
export function wordNear(page: PageText, at: Point): TextRange | undefined {
  const near = textNear(page, at);
  if (near === undefined || near.away > REACH) return undefined;
  let char = near.line.start + near.char;
  // Between two words it is the one whose side of the space was pressed.
  if (SPACE.test(page.text.charAt(char))) char = near.offset > char ? char + 1 : char - 1;
  const word = trimmed(page, wordOf(page, Math.max(0, char)));
  return word;
}

/** `range` without the spaces at its ends; undefined when it is nothing else. */
function trimmed({ text }: PageText, [from, to]: TextRange): TextRange | undefined {
  while (from < to && SPACE.test(text.charAt(from))) from += 1;
  while (to > from && SPACE.test(text.charAt(to - 1))) to -= 1;
  return to > from ? [from, to] : undefined;
}

/**
 * The words from the one pressed at `from` to the one at `to`; undefined when the press was not on
 * text. While the finger goes on, the nearest line counts however far it is, and a finger that has
 * left the page is at the page's first or last word.
 */
export function wordsBetween(
  page: PageText,
  from: Point,
  to: Point | "start" | "end",
): TextRange | undefined {
  const pressed = wordNear(page, from);
  if (pressed === undefined) return undefined;
  let end: TextRange;
  if (to === "start") end = [0, 0];
  else if (to === "end") end = [page.text.length, page.text.length];
  else {
    const near = textNear(page, to);
    if (near === undefined) return pressed;
    const char = near.line.start + near.char;
    end = SPACE.test(page.text.charAt(char)) ? [char, char] : wordOf(page, char);
  }
  return trimmed(page, [Math.min(pressed[0], end[0]), Math.max(pressed[1], end[1])]);
}

const holds = (box: Box, { left, top, width, height }: Box): boolean => {
  const x = left + width / 2;
  const y = top + height / 2;
  return x >= box.left && x <= box.left + box.width && y >= box.top && y <= box.top + box.height;
};

/** What of `range` does not lie under `worn`, the boxes of the marks of the same colour: a second
 * pass over the same words adds nothing, so it never makes them darker. */
export function bare(page: PageText, range: TextRange, worn: readonly Box[]): TextRange[] {
  if (worn.length === 0) return [range];
  const out: TextRange[] = [];
  let from: number | undefined;
  const close = (at: number) => {
    const part = from === undefined ? undefined : trimmed(page, [from, at]);
    if (part) out.push(part);
    from = undefined;
  };
  for (const line of page.lines) {
    const { box, start, text } = line;
    const near = worn.filter(
      (one) =>
        one.left < box.left + box.width &&
        one.left + one.width > box.left &&
        one.top < box.top + box.height &&
        one.top + one.height > box.top,
    );
    const alone = { text: page.text, lines: [line] };
    const end = Math.min(range[1], start + text.length);
    for (let at = Math.max(range[0], start); at < end; at += 1) {
      // A space has no box: it is as the letter before it.
      const [letter] = near.length === 0 ? [] : rangeBoxes(alone, [at, at + 1]);
      if (letter !== undefined && near.some((one) => holds(one, letter))) close(at);
      else if (letter !== undefined || near.length === 0) from ??= at;
    }
  }
  close(range[1]);
  return out;
}
