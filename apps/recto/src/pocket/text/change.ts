/**
 * What a phone's field did to its text (DSN-178), as one replaced range: the keyboard, autocorrect,
 * dictation and a paste all only leave another text behind. The smallest change is taken, so the
 * letters round it keep their own style.
 */
export interface Change {
  readonly start: number;
  readonly end: number;
  readonly text: string;
}

/** A mark that belongs to the letter before it: "ğ" may come as g and a breve. */
const MARK = /^\p{M}/u;
/** A line break; the text of a page has none of its own. */
const BREAK = /\r\n|[\n\r\u2028\u2029]/g;

/** Whether `at` lies between the two halves of one character of `text`. */
const splits = (text: string, at: number): boolean =>
  /[\uD800-\uDBFF]/.test(text[at - 1] ?? '') && /[\uDC00-\uDFFF]/.test(text[at] ?? '');

/** What makes `before` into `after`; undefined when they are the same. Line breaks become spaces. */
export function changeOf(before: string, after: string): Change | undefined {
  if (before === after) return undefined;
  const least = Math.min(before.length, after.length);
  let start = 0;
  while (start < least && before[start] === after[start]) start += 1;
  let kept = 0;
  while (
    kept < least - start &&
    before[before.length - 1 - kept] === after[after.length - 1 - kept]
  ) {
    kept += 1;
  }
  const halved = (at: number, back: number) =>
    splits(before, at) || splits(after, at + back * (after.length - before.length));
  while (kept > 0 && halved(before.length - kept, 1)) kept -= 1;
  while (start > 0 && (halved(start, 0) || MARK.test(after.slice(start, after.length - kept)))) {
    start -= 1;
  }
  return {
    start,
    end: before.length - kept,
    text: after.slice(start, after.length - kept).replace(BREAK, ' '),
  };
}
