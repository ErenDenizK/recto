import { describe, expect, it } from 'vitest';

import { even, nearer } from './flight';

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

describe('even', () => {
  it('lets a page cross the edge when the one across from it does', () => {
    // The page being read lies 260 nearer the top: 300 of the screen to cross above, 820 below.
    const [above, below] = [300, 820];
    const far = 1000;
    /** How far into the way from `far` past the edge a page comes over it. */
    const crossing = (far: number, way: number) => far / (far + way);
    expect(crossing(far * even(above, 520), above)).toBeCloseTo(
      crossing(far * even(below, -520), below),
    );
  });

  it('leaves both sides alone round the middle of the screen, and never loses a page’s order', () => {
    expect(even(300, 0)).toBe(1);
    expect(even(0, 500)).toBeGreaterThan(0);
  });
});
