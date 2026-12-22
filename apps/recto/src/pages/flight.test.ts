import { describe, expect, it } from 'vitest';

import { nearer } from './flight';

describe('nearer', () => {
  const SCREEN = 900;

  it('leaves a page within a screen of the edge at its true place', () => {
    expect(nearer(0, SCREEN)).toBe(0);
    expect(nearer(640, SCREEN)).toBe(640);
    expect(nearer(SCREEN, SCREEN)).toBe(SCREEN);
  });

  it('brings farther pages nearer, in their order, the last of 500 within eight screens', () => {
    const starts = Array.from({ length: 500 }, (_, i) => nearer((i + 1) * 1200, SCREEN));
    for (const [i, start] of starts.entries()) {
      expect(start).toBeLessThan((i + 1) * 1200);
      expect(start).toBeGreaterThan(starts[i - 1] ?? 0);
    }
    expect(starts.at(-1)).toBeLessThan(8 * SCREEN);
  });
});
