// The pointer's light (GLS-32): a mouse lights the glass it is over or near and leaves the rest
// alone; leaving puts the light out; under reduced motion there is none.
import { afterEach, expect, test } from 'vitest';

import { HOVER } from './look';
import { distanceTo, PointerLight } from './pointer';
import { type GlassGroup, shapeOf, type Tone } from './shapes';

const TONE = { press: 0.28 } as Tone;

function group(key: string, x: number): GlassGroup {
  const s = shapeOf({ x, y: 16, w: 92, h: 48 });
  return {
    key,
    shapes: [{ ...s, k: 0, neckX: 0, neckY: 0, neckW: 0, sigma: 4, tintAlpha: 0.36 }],
    ink: 1,
    light: [0, 0, 0, 0],
    alpha: 1,
  };
}

/** Moves the light to (x, y) and lets its fade settle; returns the groups as lit. */
function lit(light: PointerLight, x: number, y: number): GlassGroup[] {
  light.move(x, y);
  while (light.step(1 / 60));
  const groups = [group('near', 100), group('far', 1200)];
  light.apply(groups, TONE);
  return groups;
}

afterEach(() => {
  delete document.documentElement.dataset.motion;
});

test('distance is negative inside a rounded rect and grows outside it', () => {
  const g = group('g', 100);
  expect(distanceTo(g, 146, 40)).toBe(-24);
  expect(distanceTo(g, 146, 0)).toBeCloseTo(16, 6);
  // Past the round end: from the end cap's centre.
  expect(distanceTo(g, 100 - 30, 40)).toBeCloseTo(30, 6);
});

test('over a body: a sheen under the pointer and the rim leaning to it; far glass is untouched', () => {
  const [near, far] = lit(new PointerLight(), 120, 40);
  expect(near?.hover?.slice(0, 2)).toEqual([120, 40]);
  expect(near?.hover?.[3]).toBeCloseTo(TONE.press * HOVER.sheen, 3);
  expect(near?.lean).toBe(1);
  expect(far?.hover).toBeUndefined();
  expect(far?.lean).toBeUndefined();
});

test('near but outside: the rim leans, no sheen', () => {
  const [near] = lit(new PointerLight(), 146, 16 - HOVER.edge - 20);
  expect(near?.hover?.[3]).toBe(0);
  expect(near?.lean).toBeGreaterThan(0);
  expect(near?.lean).toBeLessThan(1);
});

test('leaving the stage fades the light out', () => {
  const light = new PointerLight();
  lit(light, 120, 40);
  light.leave();
  while (light.step(1 / 60));
  const groups = [group('near', 100)];
  light.apply(groups, TONE);
  expect(groups[0]?.hover).toBeUndefined();
});

test('a press of another pointer puts the light out at once', () => {
  const light = new PointerLight();
  lit(light, 120, 40);
  light.leave(true);
  expect(light.step(1 / 60)).toBe(false);
  const groups = [group('near', 100)];
  light.apply(groups, TONE);
  expect(groups[0]?.hover).toBeUndefined();
});

test('under reduced motion the pointer lights nothing', () => {
  document.documentElement.dataset.motion = 'reduced';
  const [near] = lit(new PointerLight(), 120, 40);
  expect(near?.hover).toBeUndefined();
  expect(near?.lean).toBeUndefined();
});
