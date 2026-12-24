/** The drawn sky (DSN-130): the words on it keep 4.5:1, and the plain sky before it is its own. */
import { describe, expect, it } from 'vitest';

import { hexRgb, luminance } from '../../glass/renderer';
import { LOOKS, SKY } from './looks';
import { type Picture, picture } from './picture';

/** `--ink` and `--ink-2` (tokens.css). */
const INKS = { day: ['#0b1a2e', '#44566e'], night: ['#e6edf7', '#a3b4cc'] } as const;
const SIZES = [
  [1440, 900],
  [1180, 820],
  [820, 1180],
  [2560, 1440],
] as const;

/** The lowest contrast of `ink` with any px of the box (left, top, right, bottom). */
function lowest({ pixels, width }: Picture, ink: string, box: readonly number[]): number {
  const [left = 0, top = 0, right = 0, bottom = 0] = box;
  const l = luminance(hexRgb(ink));
  let low = Infinity;
  for (let y = top; y < bottom; y++) {
    for (let x = left; x < right; x++) {
      const k = (y * width + x) * 4;
      const [r = 0, g = 0, b = 0] = pixels.subarray(k, k + 3);
      const m = luminance([r / 255, g / 255, b / 255]);
      low = Math.min(low, (Math.max(l, m) + 0.05) / (Math.min(l, m) + 0.05));
    }
  }
  return low;
}

describe.each(['day', 'night'] as const)('the sky by %s', (theme) => {
  const [ink, quiet] = INKS[theme];

  it.each(SIZES)('keeps 4.5:1 for the words on it at %i × %i', (w, h) => {
    const sky = picture(LOOKS[theme][SKY[theme]], w, h, 1);
    // The wordmark and the document's name; the hint under the opening card, whatever the card
    // holds; "Stays on this device".
    expect(lowest(sky, ink, [16, 16, w / 2, 64])).toBeGreaterThan(4.5);
    expect(lowest(sky, quiet, [w / 2 - 160, h / 2, w / 2 + 160, h / 2 + 220])).toBeGreaterThan(4.5);
    expect(lowest(sky, quiet, [w - 200, h - 64, w - 16, h - 16])).toBeGreaterThan(4.5);
  });

  it.each(['a', 'b'] as const)('follows the plain colours of look %s down', (name) => {
    const look = LOOKS[theme][name];
    const { pixels, width, height } = picture(look, 1440, 900, 1);
    look.rest.forEach((colour, i) => {
      const y = Math.round((i / (look.rest.length - 1)) * (height - 1));
      const row = pixels.subarray(y * width * 4, (y + 1) * width * 4);
      hexRgb(colour).forEach((value, c) => {
        const across = row.filter((_, k) => k % 4 === c).sort();
        expect(Math.abs((across[width / 2] ?? 0) - value * 255)).toBeLessThan(4);
      });
    });
  });
});
