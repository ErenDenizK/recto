// Where the keyboard's signature comes among the pages in view (DSN-158): the empty line, the
// asked one first, on whichever page it is, else the middle of the page most is seen of, clear of
// a signature that is there and inside what is seen.
import { describe, expect, test } from 'vitest';

import { spotAmong, within } from './landing';
import type { Line } from './line';

const size = { width: 150, height: 50 };
const line = (y: number, patch: Partial<Line> = {}): Line => ({
  left: 60,
  right: 260,
  y,
  asked: true,
  ...patch,
});
const page = (patch: Partial<Parameters<typeof spotAmong>[0][number]> = {}) => ({
  box: { left: 100, top: 0, width: 1200, height: 1600 },
  seen: { left: 100, top: 80, width: 1200, height: 740 },
  k: 2,
  lines: [] as readonly Line[],
  signed: [],
  ...patch,
});
const centre = (box: { left: number; top: number; width: number; height: number }) => ({
  x: box.left + box.width / 2,
  y: box.top + box.height / 2,
});

describe('where the keyboard signs (DSN-158)', () => {
  test('on the empty line in view, a little sunk into it', () => {
    const spot = spotAmong([page({ lines: [line(300)] })], size);
    expect(spot).toMatchObject({ on: 'line', box: { left: 270, width: 300, height: 100 } });
    // The line is at 600 px; 3 points of the signature lie under it.
    expect((spot?.box.top ?? 0) + 100).toBe(606);
  });

  test('no wider than a short line', () => {
    const spot = spotAmong([page({ lines: [line(300, { right: 160 })] })], size);
    expect(spot?.box).toMatchObject({ left: 220, width: 200 });
  });

  test('a line that is signed, or out of view, is not taken', () => {
    const signed = [{ left: 80, top: 270, width: 120, height: 32 }];
    const lines = [line(300), line(700)];
    const spot = spotAmong([page({ lines, signed })], size);
    expect(spot?.on).toBe('middle');
    expect(centre(spot?.box ?? { left: 0, top: 0, width: 0, height: 0 })).toEqual({
      x: 700,
      y: 450,
    });
  });

  test('a line on the other page in view is found; one that is asked for comes first', () => {
    const first = page({ lines: [line(200, { asked: false })] });
    const second = page({
      box: { left: 100, top: 620, width: 1200, height: 1600 },
      seen: { left: 100, top: 620, width: 1200, height: 200 },
      lines: [line(80)],
    });
    expect(spotAmong([first, second], size)?.page).toBe(second);
    expect(spotAmong([first], size)?.on).toBe('line');
  });

  test('with no line, under a signature that lies in the middle, and always in view', () => {
    const signed = [{ left: 240, top: 210, width: 120, height: 30 }];
    const spot = spotAmong([page({ signed })], size);
    expect(spot).toMatchObject({ on: 'middle', box: { left: 550, top: 496 } });
    const low = page({ seen: { left: 100, top: 400, width: 1200, height: 90 } });
    expect(spotAmong([low], size)?.box).toMatchObject({ top: 400, height: 90, width: 270 });
  });

  test('no page in view: nowhere', () => {
    expect(spotAmong([], size)).toBeNull();
    const a = { left: 0, top: 0, width: 10, height: 10 };
    expect(within(a, { ...a, left: 10 })).toBeNull();
    expect(within(a, { ...a, left: 4, top: 6 })).toEqual({ left: 4, top: 6, width: 6, height: 4 });
  });
});
