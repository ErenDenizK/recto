import { expect, it } from 'vitest';

import { languagesFor } from './languages';

it('takes the interface’s language, English and the browser’s others, three at most', () => {
  expect(languagesFor('tr', ['tr-TR', 'en-US'])).toEqual(['tur', 'eng']);
  expect(languagesFor('en', ['de-DE', 'ja', 'fr', 'es'])).toEqual(['eng', 'deu', 'fra']);
});
