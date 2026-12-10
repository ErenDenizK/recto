// The glass's springs: they settle on their target, keep their velocity when retargeted, and
// jump under reduced motion.
import { afterEach, describe, expect, test } from 'vitest';

import { SPRINGS } from './look';
import { Fade, fromOmega, Spring } from './springs';

const STEP = 1 / 60;

/** Steps until the spring rests; returns the frames it took and the furthest it went. */
function settle(s: Spring, frames = 600): { frames: number; peak: number } {
  let peak = s.x;
  for (let i = 0; i < frames; i++) {
    const moving = s.step(STEP);
    peak = Math.max(peak, s.x);
    if (!moving) return { frames: i + 1, peak };
  }
  return { frames, peak };
}

afterEach(() => {
  delete document.documentElement.dataset.motion;
});

describe('fromOmega', () => {
  test('speed and damping ratio give stiffness ω² and damping 2ζω', () => {
    expect(fromOmega({ omega: 10, zeta: 0.5 })).toEqual({ stiffness: 100, damping: 10 });
  });
});

describe('Spring', () => {
  test('reaches its target and rests exactly on it', () => {
    const s = new Spring(0, fromOmega(SPRINGS.slide));
    s.to(100);
    const { frames } = settle(s);
    expect(frames).toBeLessThan(600);
    expect(s.x).toBe(100);
    expect(s.v).toBe(0);
    expect(s.moving).toBe(false);
  });

  test('an under-damped spring overshoots; a critically damped one does not', () => {
    const bouncy = new Spring(0, fromOmega(SPRINGS.press));
    bouncy.to(1);
    expect(settle(bouncy).peak).toBeGreaterThan(1);
    const firm = new Spring(0, fromOmega(SPRINGS.budIn));
    firm.to(1);
    expect(settle(firm).peak).toBeLessThanOrEqual(1);
  });

  test('retargeted mid-flight it keeps its velocity', () => {
    const s = new Spring(0, fromOmega(SPRINGS.slide));
    s.to(100);
    for (let i = 0; i < 5; i++) s.step(STEP);
    const v = s.v;
    expect(v).toBeGreaterThan(0);
    s.to(-100);
    expect(s.v).toBe(v);
    settle(s);
    expect(s.x).toBe(-100);
  });

  test('jump sets it at rest', () => {
    const s = new Spring(0, fromOmega(SPRINGS.slide));
    s.to(5);
    s.step(STEP);
    s.jump(3);
    expect([s.x, s.target, s.v, s.moving]).toEqual([3, 3, 0, false]);
    expect(s.step(STEP)).toBe(false);
  });

  test('under reduced motion it is at its target at once', () => {
    document.documentElement.dataset.motion = 'reduced';
    const s = new Spring(0, fromOmega(SPRINGS.slide));
    s.to(42);
    expect(s.x).toBe(42);
    expect(s.moving).toBe(false);
  });
});

describe('Fade', () => {
  test('runs linearly to its target in its time', () => {
    const f = new Fade(0.16);
    f.target = 1;
    f.step(0.08);
    expect(f.x).toBeCloseTo(0.5);
    f.step(0.1);
    expect(f.x).toBe(1);
    expect(f.step(0.1)).toBe(false);
    f.target = 0;
    f.step(0.04);
    expect(f.x).toBeCloseTo(0.75);
  });
});
