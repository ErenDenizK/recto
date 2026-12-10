/** The one fold Find and Replace share (`caseFold`); matching itself: text-edit/replace.test.ts. */
import { expect, it } from 'vitest';

import { caseFold } from './case-fold';
import { caseFold as textEditFold } from './text-edit';

it('folds Turkish and English at once, one for one with the text', () => {
  expect(caseFold('İI')).toEqual({ plain: 'ii', turkish: 'iı', offsets: [0, 1, 2] });
  // I followed by a combining dot above is İ decomposed: one letter, plain i in both folds.
  expect(caseFold('İs')).toEqual({ plain: 'is', turkish: 'is', offsets: [0, 2, 3] });
});

it('is the fold text-edit exports, so Find and Replace cannot drift apart', () => {
  expect(textEditFold).toBe(caseFold);
});
