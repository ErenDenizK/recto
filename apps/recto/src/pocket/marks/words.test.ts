// The words a finger goes over, on pages laid out as the engine's text is (DSN-176).
import {
  layoutPageText,
  type PageFrame,
  type PageText,
  rangeBoxes,
  type TextRange,
} from '@pdf-editor/app-core/viewer';
import { describe, expect, it } from 'vitest';

import { bare, type Point, wordsBetween } from './words';

const LETTER: PageFrame = {
  size: { width: 612, height: 792 },
  originX: 0,
  originY: 0,
  rotation: 0,
  scale: 1,
};

/** A run of `text` from (x, y) of the unrotated page, glyphs 6 pt apart and 10 high. */
const run = (text: string, x: number, y: number) => ({
  text,
  rect: { x, y, width: text.length * 6 - 1, height: 10 },
  glyphs: Array.from(text).map((ch, i) => ({
    text: ch,
    rect: { x: x + i * 6, y, width: 5, height: 10 },
  })),
});
/** The same, up the page: read from the left once the page is turned by 90°. */
const upward = (text: string, x: number, y: number) => ({
  text,
  rect: { x, y, width: 10, height: text.length * 6 - 1 },
  glyphs: Array.from(text).map((ch, i) => ({
    text: ch,
    rect: { x, y: y + i * 6, width: 10, height: 5 },
  })),
});
const laid = (...runs: ReturnType<typeof run>[]) => layoutPageText(runs, LETTER);

/** The middle of the letter `n` letters into the `nth` place `word` is found. */
function at(page: PageText, word: string, n = 1): Point {
  const from = page.text.indexOf(word) + n;
  const [box] = rangeBoxes(page, [from, from + 1]);
  if (box === undefined) throw new Error(`no box for ${word}`);
  return { x: box.left + box.width / 2, y: box.top + box.height / 2 };
}
const said = (page: PageText, range: TextRange | undefined) =>
  range === undefined ? undefined : page.text.slice(...range);
const over = (page: PageText, from: Point, to: Point | 'start' | 'end' = from) =>
  said(page, wordsBetween(page, from, to));

const page = laid(
  run('The first line, of the page', 72, 700),
  run('and the second below it.', 72, 688),
  run('the end', 72, 676),
);

describe('wordsBetween', () => {
  it('takes the word pressed, whole', () => {
    expect(over(page, at(page, 'first', 3))).toBe('first');
  });

  it('takes whole words from the first to the last, either way', () => {
    const [first, line] = [at(page, 'first', 3), at(page, 'line', 0)];
    expect(over(page, first, line)).toBe('first line');
    expect(over(page, line, first)).toBe('first line');
  });

  it('goes over lines in reading order', () => {
    expect(over(page, at(page, 'page', 2), at(page, 'second'))).toBe('page\nand the second');
    expect(over(page, at(page, 'second'), at(page, 'page', 2))).toBe('page\nand the second');
  });

  it('takes a mark with the word it stands against', () => {
    expect(over(page, at(page, ',', 0))).toBe('line,');
    const quoted = laid(run('he said (yes) there', 72, 700));
    expect(over(quoted, at(quoted, '(', 0))).toBe('(yes');
    expect(over(quoted, at(quoted, ')', 0))).toBe('yes)');
    const alone = laid(run('one - two', 72, 700));
    expect(over(alone, at(alone, '-', 0))).toBe('-');
  });

  it('takes the nearer word for a press on a space, and no space at an end', () => {
    // The space after "first" is 6 wide, and has no glyph's middle to stand on.
    const x = at(page, 'first', 4).x;
    const { y } = at(page, 'first');
    expect(over(page, { x: x + 4.5, y })).toBe('first');
    expect(over(page, { x: x + 7.5, y })).toBe('line');
    expect(over(page, at(page, 'The'), { x: x + 5.5, y })).toBe('The first');
  });

  it('is only for a press near text, and any line will do from then on', () => {
    const { x, y } = at(page, 'the end', 1);
    expect(over(page, { x, y: y + 5 + 23 })).toBe('the');
    expect(over(page, { x, y: y + 5 + 25 })).toBeUndefined();
    expect(over(page, at(page, 'second'), { x, y: y + 300 })).toBe('second below it.\nthe');
    expect(over(laid(), { x, y })).toBeUndefined();
  });

  it('ends at the first or the last word once the finger has left the page', () => {
    expect(over(page, at(page, 'below'), 'end')).toBe('below it.\nthe end');
    expect(over(page, at(page, 'line'), 'start')).toBe('The first line');
  });

  it('stays in its column', () => {
    const columns = laid(
      run('left one here', 72, 700),
      run('left two here', 72, 688),
      run('right one', 300, 700),
      run('right two', 300, 688),
    );
    const from = at(columns, 'left one', 0);
    // In the gap between the two, nearer to the left one.
    expect(over(columns, from, { x: 200, y: at(columns, 'left two').y })).toBe(
      'left one here\nleft two here',
    );
  });

  it('takes a word whose letters each are a run of their own', () => {
    const letters = Array.from('spaced').map((ch, i) => run(ch, 72 + i * 6, 700));
    const whole = laid(...letters, run('after', 72 + 7 * 6, 700));
    expect(whole.text).toBe('spaced after');
    expect(over(whole, at(whole, 'spaced', 2))).toBe('spaced');
  });

  it('reads a turned page as it is displayed', () => {
    const turned = layoutPageText(
      [upward('standing up now', 300, 100), upward('second line', 312, 100)],
      { ...LETTER, rotation: 90 },
    );
    expect(turned.lines[0]?.angle).toBe(0);
    expect(over(turned, at(turned, 'up'), at(turned, 'second'))).toBe('up now\nsecond');
  });
});

describe('bare', () => {
  const range = (text: string): TextRange => {
    const from = page.text.indexOf(text);
    return [from, from + text.length];
  };
  const parts = (all: string, ...worn: string[]) =>
    bare(
      page,
      range(all),
      worn.flatMap((one) => rangeBoxes(page, range(one))),
    ).map((part) => said(page, part));

  it('leaves a range alone while nothing in it is marked', () => {
    expect(parts('first line')).toEqual(['first line']);
    expect(parts('first line', 'second')).toEqual(['first line']);
  });

  it('has nothing left of what is marked', () => {
    expect(parts('first', 'first')).toEqual([]);
    expect(parts('page\nand the', 'of the page\nand the second')).toEqual([]);
  });

  it('gives what stands round a mark', () => {
    expect(parts('The first line, of', 'first')).toEqual(['The', 'line, of']);
    expect(parts('the page\nand the second', 'page')).toEqual(['the', 'and the second']);
    expect(parts('the second below', 'second below it.\nthe end')).toEqual(['the']);
  });
});
