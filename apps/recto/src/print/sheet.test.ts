// Each printed page on paper of its own size and orientation, with no margin (PF-32).
import { expect, test } from 'vitest';

import { pageName, pageRules, pageStyle } from './sheet';

const letter = { width: 612, height: 792 };
const a4Landscape = { width: 841.89, height: 595.28 };

test('one named page size per size the pages use, and no margin anywhere', () => {
  expect(pageRules([letter, a4Landscape, letter])).toBe(
    [
      '@page { margin: 0 }',
      '@page recto-61200x79200 { size: 612pt 792pt; margin: 0 }',
      '@page recto-84189x59528 { size: 841.89pt 595.28pt; margin: 0 }',
    ].join('\n'),
  );
});

test('a page is laid on its named page at its own size; portrait and landscape differ', () => {
  expect(pageStyle(a4Landscape)).toEqual({
    page: 'recto-84189x59528',
    width: '841.89pt',
    height: '595.28pt',
  });
  expect(pageName({ width: 595.28, height: 841.89 })).not.toBe(pageName(a4Landscape));
});
