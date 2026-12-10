/** Matching for find and replace (the edits themselves: engine.test.ts). */
import { describe, expect, it } from 'vitest';

import { caseFold, matchesIn } from './replace';

const ANY = { matchCase: false, wholeWord: false };
const found = (text: string, query: string) => matchesIn(text, query, ANY).length > 0;

describe('matchesIn', () => {
  it('finds every match left to right, without overlaps', () => {
    expect(matchesIn('aaaa', 'aa', ANY)).toEqual([
      { start: 0, end: 2 },
      { start: 2, end: 4 },
    ]);
    expect(matchesIn('abc', '', ANY)).toEqual([]);
  });

  it('ignores case unless asked', () => {
    expect(matchesIn('Fox fox FOX', 'fox', ANY)).toHaveLength(3);
    expect(matchesIn('Fox fox FOX', 'fox', { ...ANY, matchCase: true })).toEqual([
      { start: 4, end: 7 },
    ]);
  });

  it('ignores case in Turkish and English at once', () => {
    // Turkish: I and ı, İ and i.
    expect(found('kış', 'KIŞ')).toBe(true);
    expect(found('KIŞ', 'kış')).toBe(true);
    expect(found('istanbul', 'İSTANBUL')).toBe(true);
    expect(found('İSTANBUL', 'istanbul')).toBe(true);
    // English: I and i.
    expect(found('file', 'FILE')).toBe(true);
    expect(found('FILE', 'file')).toBe(true);
    // The dotless and the dotted i stay different letters.
    expect(found('kiş', 'kış')).toBe(false);
    expect(found('kış', 'kiş')).toBe(false);
    expect(found('KİŞ', 'kış')).toBe(false);
  });

  it('reads İ written as I and a combining dot, and maps the match back to the text', () => {
    const decomposed = 'Ka İstanbul';
    expect(matchesIn(decomposed, 'istanbul', ANY)).toEqual([{ start: 3, end: 12 }]);
    expect(matchesIn('i̇stanbul', 'İstanbul', ANY)).toEqual([{ start: 0, end: 9 }]);
    expect(caseFold('İI')).toEqual({ plain: 'ii', turkish: 'iı', offsets: [0, 1, 2] });
  });

  it('takes whole words only when asked', () => {
    const text = 'cat category bobcat cat.';
    expect(matchesIn(text, 'cat', ANY)).toHaveLength(4);
    expect(matchesIn(text, 'cat', { ...ANY, wholeWord: true })).toEqual([
      { start: 0, end: 3 },
      { start: 20, end: 23 },
    ]);
  });

  it('does not split a letter from its combining mark for a whole word', () => {
    // "cafe" followed by a combining acute is "café", not the word "cafe".
    expect(matchesIn('café cafe', 'cafe', { ...ANY, wholeWord: true })).toEqual([
      { start: 6, end: 10 },
    ]);
  });
});
