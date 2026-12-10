/** The one fold Find and Replace share (`caseFold`); matching itself: text-edit/replace.test.ts. */
import { describe, expect, it } from 'vitest';

import { caseFold } from './case-fold';
import { caseFold as textEditFold, matchesIn } from './text-edit';

const ANY = { matchCase: false, wholeWord: false };
const CASE = { matchCase: true, wholeWord: false };

it('folds Turkish and English at once, one for one with the text', () => {
  expect(caseFold('İI')).toEqual({ plain: 'ii', turkish: 'iı', offsets: [0, 1, 2] });
  // I followed by a combining dot above is İ decomposed: one letter, plain i in both folds.
  expect(caseFold('I\u0307s')).toEqual({ plain: 'is', turkish: 'is', offsets: [0, 2, 3] });
});

it('is the fold text-edit exports, so Find and Replace cannot drift apart', () => {
  expect(textEditFold).toBe(caseFold);
});

describe('canonical equivalence', () => {
  /** Each Turkish letter with a mark, composed and as some PDFs store it, decomposed. */
  const TURKISH: readonly (readonly [string, string])[] = [
    ['ş', 's\u0327'],
    ['Ş', 'S\u0327'],
    ['ç', 'c\u0327'],
    ['Ç', 'C\u0327'],
    ['ğ', 'g\u0306'],
    ['Ğ', 'G\u0306'],
    ['ö', 'o\u0308'],
    ['Ö', 'O\u0308'],
    ['ü', 'u\u0308'],
    ['Ü', 'U\u0308'],
    ['İ', 'I\u0307'],
  ];

  it.each(TURKISH)('%s matches its decomposed form both ways, whole', (composed, decomposed) => {
    expect(caseFold(decomposed)).toEqual({ ...caseFold(composed), offsets: [0, 2] });
    // A composed query finds the decomposed letter with its mark, and the other way round.
    expect(matchesIn(`a${decomposed}b`, composed, ANY)).toEqual([{ start: 1, end: 3 }]);
    expect(matchesIn(`a${composed}b`, decomposed, ANY)).toEqual([{ start: 1, end: 2 }]);
    expect(matchesIn(`a${decomposed}b`, composed, CASE)).toEqual([{ start: 1, end: 3 }]);
    expect(matchesIn(`a${composed}b`, decomposed, CASE)).toEqual([{ start: 1, end: 2 }]);
  });

  it('finds a mixed word stored decomposed, with case folded or kept', () => {
    // "Değişiklik" with ğ and ş decomposed; İ in the query.
    const text = 'Bu Deg\u0306is\u0327iklik';
    expect(matchesIn(text, 'DEĞİŞİKLİK', ANY)).toEqual([{ start: 3, end: 15 }]);
    expect(matchesIn(text, 'değişiklik', ANY)).toEqual([{ start: 3, end: 15 }]);
    expect(matchesIn(text, 'Değişiklik', CASE)).toEqual([{ start: 3, end: 15 }]);
    expect(matchesIn(text, 'değişiklik', CASE)).toEqual([]);
    expect(matchesIn('Değişiklik', 'DEG\u0306I\u0307S\u0327I\u0307KLI\u0307K', ANY)).toEqual([
      { start: 0, end: 10 },
    ]);
  });

  it('keeps the Turkish and English case rules on decomposed text', () => {
    expect(matchesIn('kıs\u0327', 'KIŞ', ANY)).toHaveLength(1);
    expect(matchesIn('kış', 'KIS\u0327', ANY)).toHaveLength(1);
    expect(matchesIn('I\u0307STANBUL', 'istanbul', ANY)).toHaveLength(1);
    expect(matchesIn('istanbul', 'I\u0307STANBUL', ANY)).toHaveLength(1);
    expect(matchesIn('kis\u0327', 'kış', ANY)).toEqual([]);
    expect(matchesIn('kış', 'kis\u0327', ANY)).toEqual([]);
    // A base letter alone is not the letter with its mark.
    expect(matchesIn('s\u0327', 's', ANY)).toEqual([]);
  });

  it('matches a mark NFC cannot compose literally, as before', () => {
    // There is no x with an acute: the letter stays two characters, mapped one for one.
    expect(caseFold('X\u0301')).toEqual({
      plain: 'x\u0301',
      turkish: 'x\u0301',
      offsets: [0, 1, 2],
    });
    expect(matchesIn('ax\u0301b', 'X\u0301', ANY)).toEqual([{ start: 1, end: 3 }]);
  });

  it('takes the whole letter when NFC composes only part of it', () => {
    // e, dot below, acute (in either order) is \u1eb9 and an acute: both fold indices are inside
    // the one letter, so a match ending after \u1eb9 still takes the acute.
    expect(caseFold('e\u0301\u0323').offsets).toEqual([0, 0, 3]);
    expect(matchesIn('e\u0301\u0323', '\u1eb9\u0301', ANY)).toEqual([{ start: 0, end: 3 }]);
    expect(matchesIn('xe\u0323\u0301y', '\u1eb9', ANY)).toEqual([{ start: 1, end: 4 }]);
  });

  it('maps offsets at the start, middle and end of a text and next to a surrogate pair', () => {
    expect(caseFold('s\u0327ok')).toMatchObject({ plain: 'şok', offsets: [0, 2, 3, 4] });
    expect(caseFold('kas\u0327ık')).toMatchObject({ plain: 'kaşık', offsets: [0, 1, 2, 4, 5, 6] });
    expect(caseFold('kas\u0327')).toMatchObject({ plain: 'kaş', offsets: [0, 1, 2, 4] });
    // An emoji is two UTF-16 units, each mapped as written.
    const emoji = '\u{1f600}';
    expect(caseFold(`${emoji}s\u0327${emoji}`)).toMatchObject({
      plain: `${emoji}ş${emoji}`,
      offsets: [0, 1, 2, 4, 5, 6],
    });
    expect(matchesIn(`${emoji}s\u0327${emoji}`, 'Ş', ANY)).toEqual([{ start: 2, end: 4 }]);
  });
});
