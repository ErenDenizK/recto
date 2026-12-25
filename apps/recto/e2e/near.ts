/**
 * Whether two pictures of a text hold the same letters in the same place, whichever engine drew
 * them. Plain grey levels tell it in Chromium alone, whose letters the page's come closest to:
 * Firefox and WebKit draw a letter's edges otherwise, and Firefox sets turned text on whole
 * pixels, so the very same letters score there as if they were a pixel aside.
 */
export interface Grey {
  readonly width: number;
  readonly height: number;
  /** 0 to 255, row by row. */
  readonly grey: readonly number[];
}

/** Letters within a pixel of their place score 1 at most, two pixels off 4.6 at least. */
export const NEAR = 2;

/** How far the pixels of each picture lie outside what the other has within a pixel of them. */
export function strays(a: Grey, b: Grey): number {
  return a.width === b.width && a.height === b.height ? outside(a, b) + outside(b, a) : 255;
}

function outside(of: Grey, within: Grey): number {
  let sum = 0;
  for (let y = 0; y < of.height; y++) {
    for (let x = 0; x < of.width; x++) {
      let low = 255;
      let high = 0;
      for (let j = Math.max(0, y - 1); j <= Math.min(of.height - 1, y + 1); j++) {
        for (let i = Math.max(0, x - 1); i <= Math.min(of.width - 1, x + 1); i++) {
          const v = within.grey[j * of.width + i] ?? 255;
          low = Math.min(low, v);
          high = Math.max(high, v);
        }
      }
      const v = of.grey[y * of.width + x] ?? 255;
      sum += Math.max(0, low - v, v - high);
    }
  }
  return sum / of.grey.length;
}
