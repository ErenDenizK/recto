import { describe, expect, it } from 'vitest';

import { changeOf } from './change';

/** The change from `before` to `after`, and that it leads there. */
function from(before: string, after: string) {
  const change = changeOf(before, after);
  if (change !== undefined) {
    const { start, end, text } = change;
    expect(before.slice(0, start) + text + before.slice(end)).toBe(after);
  }
  return change;
}

describe('what a field did to its text', () => {
  it('is nothing while the text is the same', () => {
    expect(changeOf('same', 'same')).toBeUndefined();
  });

  it('is a letter put in the middle, or taken out', () => {
    expect(from('Recto edits', 'Recto redits')).toEqual({ start: 6, end: 6, text: 'r' });
    expect(from('Recto edits', 'Reco edits')).toEqual({ start: 3, end: 4, text: '' });
  });

  it('is a word autocorrect replaced, by what differs in it', () => {
    expect(from('say teh word', 'say the word')).toEqual({ start: 5, end: 7, text: 'he' });
  });

  it('is one letter when it is typed beside its like', () => {
    expect(from('bal', 'ball')).toEqual({ start: 3, end: 3, text: 'l' });
    expect(from('aaa', 'aa')).toEqual({ start: 2, end: 3, text: '' });
  });

  it('never halves an emoji', () => {
    // The two share their first half, then their second.
    expect(from('a😀b', 'a😁b')).toEqual({ start: 1, end: 3, text: '😁' });
    const [low, other] = ['\u{1F600}', '\u{1FA00}'];
    expect(from(`a${low}b`, `a${other}b`)).toEqual({ start: 1, end: 3, text: other });
    expect(from('😀', '😀😀')).toEqual({ start: 2, end: 2, text: '😀' });
  });

  it('takes the letter with the mark that follows it, so the two are composed', () => {
    expect(from('dag', 'dag\u0306')).toEqual({ start: 2, end: 3, text: 'g\u0306' });
    expect(from('da', 'dag\u0306')).toEqual({ start: 2, end: 2, text: 'g\u0306' });
  });

  it('makes a pasted text of two lines one', () => {
    expect(changeOf('a b', 'a one\r\ntwo\nb')).toEqual({ start: 2, end: 2, text: 'one two ' });
  });
});
