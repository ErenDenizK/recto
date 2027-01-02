// The words of a line in the order they stand, whichever way the line runs on its page.
import { expect, it } from 'vitest';

import { wordsInPlace } from './words-in-place';

/** `words` set one after another along `way`, and given in the order of `given`. */
function line(words: readonly string[], way: { x: number; y: number }, given: readonly number[]) {
  let at = 0;
  const set = words.map((text) => {
    const glyphs = Array.from(text).map((letter) => {
      at += 6;
      return {
        text: letter,
        rect: { x: 300 + way.x * at, y: 300 + way.y * at, width: 5, height: 9 },
        fontSize: 10,
      };
    });
    at += 4;
    return { text, glyphs };
  });
  const order = given.flatMap((i) => set[i] ?? []);
  return { text: order.map((w) => w.text).join(' '), glyphs: order.flatMap((w) => w.glyphs) };
}
const WORDS = ['Kiraya', 'veren', 'ile', 'kiracı'];

it('puts the words of a turned line back along the way its letters run', () => {
  for (const way of [
    { x: -1, y: 0 },
    { x: 0, y: -1 },
    { x: 0, y: 1 },
  ]) {
    const found = wordsInPlace(line(WORDS, way, [2, 1, 0, 3]));
    expect(found.text).toBe('Kiraya veren ile kiracı');
    expect(found.glyphs.map((glyph) => glyph.text).join('')).toBe('Kirayaverenilekiracı');
  }
});

it('leaves a line alone whose words are in order, that runs from the right, or that it cannot tell', () => {
  const inOrder = line(WORDS, { x: 1, y: 0 }, [0, 1, 2, 3]);
  expect(wordsInPlace(inOrder)).toBe(inOrder);
  const hebrew = line(['שלום', 'עולם'], { x: -1, y: 0 }, [1, 0]);
  expect(wordsInPlace(hebrew)).toBe(hebrew);
  const other = { ...line(WORDS, { x: -1, y: 0 }, [1, 0]), text: 'not these words' };
  expect(wordsInPlace(other)).toBe(other);
});
