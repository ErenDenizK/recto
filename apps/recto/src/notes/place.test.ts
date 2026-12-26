// Where a note's card stands beside its icon (DSN-184).
import { expect, test } from 'vitest';

import { placeCard } from './place';

const inside = { left: 16, top: 72, right: 1184, bottom: 700 };
const card = { width: 260, height: 120 };
const icon = (left: number, top: number) => ({ left, top, right: left + 20, bottom: top + 20 });

test('it stands to the right of the icon, their tops in line', () => {
  expect(placeCard(icon(300, 200), card, inside)).toEqual({ left: 328, top: 200 });
});

test('it goes to the left where the right has no room', () => {
  expect(placeCard(icon(1000, 200), card, inside)).toEqual({ left: 732, top: 200 });
});

test('it moves up only as far as it needs where it would run off below', () => {
  expect(placeCard(icon(300, 640), card, inside)).toEqual({ left: 328, top: 580 });
  expect(placeCard(icon(300, 585), card, inside)).toEqual({ left: 328, top: 580 });
});

test('it never leaves the free part of the window', () => {
  // An icon scrolled half out at each edge.
  expect(placeCard(icon(300, 20), card, inside).top).toBe(72);
  expect(placeCard(icon(300, 760), card, inside).top).toBe(580);
  // Neither side has room: along the right edge, over the icon rather than off the window.
  const narrow = { ...inside, right: 316 };
  expect(placeCard(icon(150, 200), card, narrow).left).toBe(56);
  // A window smaller than the card shows its start.
  expect(placeCard(icon(20, 80), card, { ...inside, right: 200, bottom: 150 })).toEqual({
    left: 16,
    top: 72,
  });
});
