import fontkit, { type Font } from '@cantoo/fontkit';
import { expect, test } from 'vitest';

import { loadBundledFont } from './bundled-fonts';
import { charactersOfFace } from './coverage';
import { BUNDLED_FACES } from './font-catalog';

test.each(BUNDLED_FACES)('$key has the characters the engine finds in it', async (face) => {
  const bytes = await loadBundledFont(face);
  const font = fontkit.create(bytes) as Font;
  const found = charactersOfFace(bytes);
  expect(found.size).toBeGreaterThan(700);
  const differ = [];
  for (let c = 0; c < 0x20000; c++) {
    if (c !== 0xffff && font.hasGlyphForCodePoint(c) !== found.has(c)) differ.push(c.toString(16));
  }
  expect(differ).toEqual([]);
});
