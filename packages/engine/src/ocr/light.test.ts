/** The light evened over a photographed page (`light.ts`): shade goes, an even scan is not touched. */
import { describe, expect, test } from 'vitest';

import { evenLight } from './light';

const [WIDTH, HEIGHT] = [600, 800];

/** Paper with dark strokes, its light falling to `shade` at the right edge. */
function page(shade: number): Uint8Array {
  const grey = new Uint8Array(WIDTH * HEIGHT);
  for (let y = 0; y < HEIGHT; y++)
    for (let x = 0; x < WIDTH; x++) {
      const stroke = y % 20 < 3 && x % 7 < 3;
      grey[y * WIDTH + x] = (stroke ? 40 : 240) * (1 - (1 - shade) * (x / WIDTH));
    }
  return grey;
}

const at = (grey: Uint8Array, x: number, y: number) => grey[y * WIDTH + x] ?? 0;

describe('evenLight', () => {
  test('a shaded page gets one paper white, and its strokes stay dark', () => {
    const grey = page(0.3);
    expect(evenLight(grey, WIDTH, HEIGHT)).toBe(true);
    const papers = [10, 200, 400, 590].map((x) => at(grey, x - (x % 7) + 5, 410));
    for (const paper of papers) expect(paper).toBeGreaterThan(205);
    const strokes = [10, 200, 400, 588].map((x) => at(grey, x - (x % 7) + 1, 401));
    for (const stroke of strokes) expect(stroke).toBeLessThan(70);
  });

  test('an evenly lit page stays as it is, byte for byte', () => {
    const grey = page(1);
    expect(evenLight(grey, WIDTH, HEIGHT)).toBe(false);
    expect(grey).toEqual(page(1));
  });
});
