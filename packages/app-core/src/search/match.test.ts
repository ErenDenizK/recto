/** Matching one page's runs: the page text, the case fold, and the rectangles per row. */
import type { Rect } from '@pdf-editor/document-model';
import { describe, expect, it } from 'vitest';

import { bareMatches, normalizeQuery, type PageRun, pageMatches } from './match';

const ANY = { matchCase: false, wholeWord: false };

/**
 * A horizontal run at baseline row `y`: each character but the spaces `generated` lists is a
 * 10 pt wide glyph from `x`, as PDFium reports a line (made-up spaces have no glyph).
 */
function run(text: string, y: number, x = 0, generated: readonly number[] = []): PageRun {
  const glyphs: { text: string; rect: Rect }[] = [];
  for (let i = 0; i < text.length; i++) {
    if (generated.includes(i)) continue;
    glyphs.push({ text: text[i] ?? '', rect: { x: x + i * 10, y, width: 10, height: 12 } });
  }
  return { text, rect: { x, y, width: text.length * 10, height: 12 }, glyphs };
}

describe('pageMatches', () => {
  it('places a match on the glyphs it covers', () => {
    expect(pageMatches([run('a cat sat', 100)], 'cat', ANY)).toEqual([
      [{ x: 20, y: 100, width: 30, height: 12 }],
    ]);
  });

  it('passes over spaces PDFium made up, which have no glyph', () => {
    // "a" and "cat" drawn apart: the space between them is generated.
    const line = run('a  cat', 100, 0, [1, 2]);
    expect(pageMatches([line], 'a cat', ANY)).toEqual([[{ x: 0, y: 100, width: 60, height: 12 }]]);
  });

  it('passes over a character without a glyph that is not a space, without shifting', () => {
    // "ab·cd": the dot is text PDFium reports without a box (an invisible or zero-size glyph).
    const line = run('ab\u00b7cd', 100, 0, [2]);
    expect(pageMatches([line], 'cd', ANY)).toEqual([[{ x: 30, y: 100, width: 20, height: 12 }]]);
    expect(pageMatches([line], 'b\u00b7c', ANY)).toEqual([
      [{ x: 10, y: 100, width: 30, height: 12 }],
    ]);
  });

  it('finds words across a line break, one rectangle per line', () => {
    const page = [run('the quick', 700), run('brown fox', 680)];
    expect(pageMatches(page, normalizeQuery(' quick \n  brown '), ANY)).toEqual([
      [
        { x: 40, y: 700, width: 50, height: 12 },
        { x: 0, y: 680, width: 50, height: 12 },
      ],
    ]);
  });

  it('finds a word cut at a line’s end, whole and as it is printed (TXT-35)', () => {
    /** The line as PDFium gives a broken word's: the hyphen a glyph without a text. */
    const cut = (text: string, y: number): PageRun => {
      const line = run(text, y);
      const mark = { text: '', rect: { x: text.length * 10, y, width: 6, height: 12 } };
      return { ...line, glyphs: [...line.glyphs, mark] };
    };
    const both = [
      { x: 40, y: 100, width: 40, height: 12 },
      { x: 0, y: 80, width: 50, height: 12 },
    ];
    for (const first of [cut('the well', 100), run('the well-', 100)]) {
      const page = [first, run('known harbour', 80)];
      expect(pageMatches(page, 'wellknown', ANY)).toEqual([both]);
      expect(pageMatches(page, 'well-known', ANY).map((rects) => rects.length)).toEqual([2]);
      // A word whole in its line is found once, in its place among them.
      const places = pageMatches([...page, run('a wellknown one', 60)], 'wellknown', ANY);
      expect(places.map(([rect]) => rect?.y)).toEqual([100, 60]);
      expect(pageMatches(page, 'harbour', ANY)).toHaveLength(1);
      expect(pageMatches(page, 'known', { ...ANY, wholeWord: true })).toHaveLength(1);
    }
    // A name keeps its hyphen before a capital: only as it is printed.
    const name = [cut('from Jean', 100), run('Paul', 80)];
    expect(pageMatches(name, 'jean-paul', ANY)).toHaveLength(1);
    expect(pageMatches(name, 'jeanpaul', ANY)).toEqual([]);
    // Nothing is closed where no hyphen stands, nor after a figure.
    expect(pageMatches([run('well', 100), run('known', 80)], 'wellknown', ANY)).toEqual([]);
    expect(pageMatches([run('19-', 100), run('known', 80)], '19known', ANY)).toEqual([]);
  });

  it('joins the pieces of one printed line drawn as two runs into one rectangle', () => {
    // Two runs on the same baseline (two text objects the engine did not join).
    const page = [run('total', 500), run('sum', 500, 60)];
    expect(pageMatches(page, 'total sum', ANY)).toEqual([
      [{ x: 0, y: 500, width: 90, height: 12 }],
    ]);
  });

  it('folds case for Turkish and English at once, and keeps whole words and case on ask', () => {
    const page = [run('İstanbul ve ısparta', 100), run('Isparta FILE files', 80)];
    expect(pageMatches(page, 'istanbul', ANY)).toHaveLength(1);
    // Turkish: ISPARTA is ısparta; English: it is isparta, so "Isparta" too.
    expect(pageMatches(page, 'ISPARTA', ANY)).toHaveLength(2);
    // The dotless and the dotted i stay different letters.
    expect(pageMatches(page, 'isparta', ANY)).toEqual([[{ x: 0, y: 80, width: 70, height: 12 }]]);
    expect(pageMatches(page, 'file', ANY)).toHaveLength(2);
    expect(pageMatches(page, 'file', { ...ANY, wholeWord: true })).toHaveLength(1);
    expect(pageMatches(page, 'file', { ...ANY, matchCase: true })).toHaveLength(1);
  });

  it('finds a word stored decomposed by its composed spelling, marks inside the hit', () => {
    // "bu şehir güneş" with ş, ü and ş decomposed: each mark is a glyph of its own here.
    const page = [run('bu s\u0327ehir gu\u0308nes\u0327', 100)];
    expect(pageMatches(page, 'ŞEHİR', ANY)).toEqual([[{ x: 30, y: 100, width: 60, height: 12 }]]);
    // A hit ending on a letter with a mark takes the mark; the next word is not shifted.
    expect(pageMatches(page, 'gün', ANY)).toEqual([[{ x: 100, y: 100, width: 40, height: 12 }]]);
    expect(pageMatches(page, 'güneş', ANY)).toEqual([[{ x: 100, y: 100, width: 70, height: 12 }]]);
    // And the other way round: a decomposed query finds the composed word.
    expect(pageMatches([run('bu şehir', 100)], 's\u0327ehir', ANY)).toEqual([
      [{ x: 30, y: 100, width: 50, height: 12 }],
    ]);
  });

  it('finds nothing for an empty query or a page without text', () => {
    expect(pageMatches([run('text', 0)], '', ANY)).toEqual([]);
    expect(pageMatches([], 'text', ANY)).toEqual([]);
    expect(normalizeQuery('  \n ')).toBe('');
  });
});

describe('matching without marks (Find, when nothing matches as written)', () => {
  const ANY = { matchCase: false, wholeWord: false };
  const bare = (text: string, query: string, options = ANY) => bareMatches(text, query, options);

  it('finds a word whose marks were not typed, composed or decomposed, whole', () => {
    expect(bare('Satürn', 'saturn')).toEqual([{ start: 0, end: 6 }]);
    expect(bare('Satu\u0308rn', 'saturn')).toEqual([{ start: 0, end: 7 }]);
    expect(bare('bir kış', 'KIS')).toEqual([{ start: 4, end: 7 }]);
    expect(bare('kıs\u0327', 'kis')).toEqual([{ start: 0, end: 4 }]);
    // A mark no letter is composed with goes too, and the match takes it along.
    expect(bare('ax\u0301b', 'x')).toEqual([{ start: 1, end: 3 }]);
  });

  it('keeps exact case and whole words where they are asked for', () => {
    expect(bare('Satürn satürn', 'saturn', { ...ANY, matchCase: true })).toEqual([
      { start: 7, end: 13 },
    ]);
    expect(bare('gülleri gül', 'gul', { ...ANY, wholeWord: true })).toEqual([
      { start: 8, end: 11 },
    ]);
  });

  it('answers nothing for a mark alone', () => {
    expect(bare('s\u0327', '\u0327')).toEqual([]);
  });
});
