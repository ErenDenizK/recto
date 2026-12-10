/** Matching for find and replace (the edits themselves: engine.test.ts). */
import { describe, expect, it } from 'vitest';

import { matchesIn } from './replace';

const ANY = { matchCase: false, wholeWord: false };

describe('matchesIn', () => {
  it('finds every match left to right, without overlaps', () => {
    expect(matchesIn('aaaa', 'aa', ANY)).toEqual([
      { start: 0, end: 2 },
      { start: 2, end: 4 },
    ]);
    expect(matchesIn('abc', '', ANY)).toEqual([]);
  });

  it('ignores case unless asked, folding İ to i as Find does', () => {
    expect(matchesIn('Fox fox FOX', 'fox', ANY)).toHaveLength(3);
    expect(matchesIn('Fox fox FOX', 'fox', { ...ANY, matchCase: true })).toEqual([
      { start: 4, end: 7 },
    ]);
    expect(matchesIn('İstanbul', 'istanbul', ANY)).toEqual([{ start: 0, end: 8 }]);
    // The dotless ı is its own letter.
    expect(matchesIn('KIŞ', 'kış', ANY)).toEqual([]);
  });

  it('takes whole words only when asked', () => {
    const text = 'cat category bobcat cat.';
    expect(matchesIn(text, 'cat', ANY)).toHaveLength(4);
    expect(matchesIn(text, 'cat', { ...ANY, wholeWord: true })).toEqual([
      { start: 0, end: 3 },
      { start: 20, end: 23 },
    ]);
  });
});
