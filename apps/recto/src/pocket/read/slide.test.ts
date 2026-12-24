import { expect, test } from 'vitest';

import { landing, placeAt, rollAt, wayFrom } from './slide';

const page = (x: number, from: number, at: number, count: number) =>
  Math.round(placeAt(wayFrom(from, at, count, 390), x));

test('a short document goes by a page for each 26 px, from where the thumb is', () => {
  expect(page(195, 195, 1, 5)).toBe(1);
  expect(page(195 + 26, 195, 1, 5)).toBe(2);
  expect(page(195 + 78, 195, 1, 5)).toBe(4);
  expect(page(195 - 26, 195, 1, 5)).toBe(0);
});

test('the first and the last of a long document are both in reach', () => {
  expect(page(370, 210, 40, 300)).toBe(299);
  expect(page(20, 210, 40, 300)).toBe(0);
});

test('past an end the handle follows at half the finger, three steps at most', () => {
  const way = wayFrom(195, 3, 5, 390);
  expect(placeAt(way, 195 + 26 + 26)).toBeCloseTo(4.5);
  expect(placeAt(way, 390)).toBeLessThanOrEqual(7);
});

test('a flick travels a third of its speed and rests exactly on a page', () => {
  expect(landing(2, 12, 40)).toBe(6);
  expect(landing(2, 900, 40)).toBe(40);
  for (const [from, speed, last] of [
    [2.3, 12, 40],
    [30.8, -25, 40],
    [38, 60, 40],
    [5.5, 0.4, 40],
  ] as const) {
    const to = landing(from, speed, last);
    let before: number = from;
    let t = 0;
    for (; t < 4; t += 1 / 60) {
      const [place, rests] = rollAt(from, speed, to, 0.5, t);
      // No frame leaps: the friction hands over to the spring without a break.
      expect(Math.abs(place - before)).toBeLessThan(Math.abs(speed) / 60 + 0.2);
      before = place;
      if (rests) break;
    }
    expect(before).toBe(to);
    expect(t).toBeLessThan(2);
  }
});
