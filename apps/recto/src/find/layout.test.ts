// Where find stands (DSN-111): grown to the left from the top right piece's end, clear of the
// mode pill, and in a second row when the top bar has no room for a field.
import { expect, test } from 'vitest';

import { ctls, EDGE, frame, GAP_OUT, runLength, sys } from '../design';
import { FIELD_MIN, FIELD_W, findItems, findPlace } from './layout';

const parts = (buttonW: number) => ({
  mode: ctls(3),
  cluster: ctls(2),
  pagePill: ctls(1),
  buttonW,
});

test("find keeps the piece's right end and the top bar's line, a menu wide where there is room", () => {
  const s = sys('pointer');
  const f = frame(s, parts(108));
  const place = findPlace(s, f.cluster, f.mode);
  expect(place.field).toBe(FIELD_W);
  expect(place.rect.x + place.rect.w).toBe(f.cluster.x + f.cluster.w);
  expect(place.rect.y).toBe(f.cluster.y);
  expect(place.rect.w).toBe(runLength(s, findItems(FIELD_W)));
  expect(place.rect.x).toBeGreaterThanOrEqual(f.mode.x + f.mode.w + GAP_OUT);
});

test('on the tablet it narrows to stay 8 from the mode pill, in the top row', () => {
  const s = sys('touch');
  // "Kaydedildi" makes the widest Save of the two languages.
  for (const buttonW of [92, 124]) {
    const f = frame(s, parts(buttonW));
    const place = findPlace(s, f.cluster, f.mode);
    expect(place.rect.y).toBe(EDGE);
    expect(place.field).toBeGreaterThanOrEqual(FIELD_MIN);
    expect(place.field).toBeLessThanOrEqual(FIELD_W);
    expect(place.rect.x).toBeGreaterThanOrEqual(f.mode.x + f.mode.w + GAP_OUT);
    expect(place.rect.x + place.rect.w).toBe(f.cluster.x + f.cluster.w);
  }
});

test("with no room for a field it takes a second row, its right end on Save's", () => {
  const s = sys('touch', { w: 820, h: 1180 });
  const f = frame(s, parts(124));
  const place = findPlace(s, f.cluster, f.mode);
  expect(place.field).toBe(FIELD_W);
  expect(place.rect.y).toBe(EDGE + s.T + GAP_OUT);
  expect(place.rect.x + place.rect.w).toBe(f.button.x + f.button.w);
});
