// Shape maths: a press's swell, how pieces melt, a flyout budding off its rail, a menu growing.
import { describe, expect, test } from 'vitest';

import { ctls, DIV, DOCKS, flyout, itemRect, rail, sys } from '../design/system';
import { COHESION, SWELL } from './look';
import {
  budNeck,
  cohesion,
  flyoutShape,
  gap,
  type GlassShape,
  meltGroup,
  menuShape,
  type Shape,
  shapeOf,
  swellScale,
} from './shapes';

const RAIL = [...ctls(6), DIV, ...ctls(2)];
const FLY = [...ctls(4), DIV, ...ctls(3)];

const glass = (s: Shape): GlassShape => ({
  ...s,
  k: 0,
  neckX: 0,
  neckY: 0,
  neckW: 0,
  sigma: 4,
  tintAlpha: 0.36,
});

const close = (a: Shape, b: Shape) => {
  for (const key of ['cx', 'cy', 'hw', 'hh', 'r'] as const) expect(a[key]).toBeCloseTo(b[key], 6);
};

describe('shapeOf', () => {
  test('a rect by its centre and half size, round across its short side', () => {
    expect(shapeOf({ x: 10, y: 20, w: 100, h: 48 })).toEqual({
      cx: 60,
      cy: 44,
      hw: 50,
      hh: 24,
      r: 24,
    });
  });
});

describe('swellScale', () => {
  test('the reference 1.08, but never more than 3 px a side', () => {
    expect(swellScale(10, 10, 1)).toEqual([SWELL.scale, SWELL.scale]);
    const [sx, sy] = swellScale(200, 24, 1);
    expect(200 * (sx - 1)).toBeCloseTo(SWELL.maxPx);
    expect(24 * (sy - 1)).toBeCloseTo(24 * (SWELL.scale - 1));
    expect(swellScale(200, 24, 0)).toEqual([1, 1]);
  });
});

describe('gap and cohesion', () => {
  const a = shapeOf({ x: 0, y: 0, w: 48, h: 48 });

  test('the gap between two shapes side by side, and overlapping', () => {
    expect(gap(a, shapeOf({ x: 56, y: 0, w: 48, h: 48 }))).toBe(8);
    expect(gap(a, shapeOf({ x: 40, y: 0, w: 48, h: 48 }))).toBe(-8);
  });

  test('no melt beyond reach, all of the softness from half of it', () => {
    const at = (g: number) => cohesion(a, shapeOf({ x: 48 + g, y: 0, w: 48, h: 48 })).k;
    expect(at(COHESION.reach)).toBe(0);
    expect(at(COHESION.reach + 4)).toBe(0);
    expect(at(COHESION.reach / 2)).toBe(COHESION.softness);
    expect(at(0)).toBe(COHESION.softness);
    const mid = at((COHESION.reach * 3) / 4);
    expect(mid).toBeGreaterThan(0);
    expect(mid).toBeLessThan(COHESION.softness);
  });

  test('the neck lies between the facing sides, midway across their overlap', () => {
    const c = cohesion(a, shapeOf({ x: 50, y: 10, w: 48, h: 48 }));
    expect(c.x).toBe(49);
    expect(c.y).toBe(29);
  });

  test('meltGroup gives each shape its strongest pull from those before it', () => {
    const shapes = [
      glass(a),
      glass(shapeOf({ x: 200, y: 0, w: 48, h: 48 })),
      glass(shapeOf({ x: 50, y: 0, w: 48, h: 48 })),
    ];
    meltGroup(shapes);
    expect(shapes[0]?.k).toBe(0);
    expect(shapes[1]?.k).toBe(0);
    expect(shapes[2]?.k).toBe(COHESION.softness);
    expect(shapes[2]?.neckX).toBe(49);
  });
});

describe('flyoutShape', () => {
  for (const size of ['pointer', 'touch'] as const) {
    for (const dock of DOCKS) {
      test(`${size}, ${dock}: from a drop in the rail on the opener to its settled pill`, () => {
        const s = sys(size);
        const r = rail(s, dock, RAIL);
        const opener = itemRect(s, r, RAIL, 2, dock !== 'bottom');
        const settled = shapeOf(flyout(s, r, opener, dock, FLY));
        const railShape = shapeOf(r);
        const o: [number, number] = [opener.x + opener.w / 2, opener.y + opener.h / 2];

        // Settled: exactly the flyout's rect.
        close(flyoutShape(1, railShape, o, settled, dock), settled);

        // At 0: a round drop inside the rail, on the opener's centre line.
        const seed = flyoutShape(0, railShape, o, settled, dock);
        expect(seed.hw).toBeCloseTo(seed.hh, 6);
        expect(seed.hw).toBeLessThan(settled.hh);
        if (dock === 'bottom') {
          expect(seed.cx).toBeCloseTo(o[0], 6);
          expect(seed.cy).toBeCloseTo(railShape.cy, 6);
        } else {
          expect(seed.cy).toBeCloseTo(o[1], 6);
          expect(seed.cx).toBeCloseTo(railShape.cx, 6);
        }

        // On the way it moves only outwards and grows only longer.
        let prev = seed;
        for (let t = 0.1; t <= 1.0001; t += 0.1) {
          const now = flyoutShape(t, railShape, o, settled, dock);
          expect(Math.max(now.hw, now.hh)).toBeGreaterThanOrEqual(
            Math.max(prev.hw, prev.hh) - 1e-9,
          );
          const out =
            dock === 'left'
              ? now.cx - prev.cx
              : dock === 'right'
                ? prev.cx - now.cx
                : prev.cy - now.cy;
          expect(out).toBeGreaterThanOrEqual(-1e-9);
          prev = now;
        }
      });
    }
  }

  test('a bud melts into its rail with the softer bud neck while it is near', () => {
    const s = sys('pointer');
    const r = rail(s, 'left', RAIL);
    const opener = itemRect(s, r, RAIL, 0, true);
    const settled = shapeOf(flyout(s, r, opener, 'left', FLY));
    const railShape = shapeOf(r);
    const o: [number, number] = [opener.x + opener.w / 2, opener.y + opener.h / 2];
    const near = glass(flyoutShape(0.3, railShape, o, settled, 'left'));
    budNeck(railShape, near);
    expect(near.k).toBeGreaterThan(0);
    const away = glass(flyoutShape(1, railShape, o, settled, 'left'));
    budNeck(railShape, away);
    expect(away.k).toBe(0);
  });
});

describe('menuShape', () => {
  const button = shapeOf({ x: 1300, y: 20, w: 40, h: 40 });
  const menu = { ...shapeOf({ x: 1104, y: 72, w: 240, h: 189 }), r: 24 };

  test('starts as its button and ends as its menu', () => {
    close(menuShape(0, button, menu), button);
    close(menuShape(1, button, menu), menu);
  });

  test('on the way its top never rises above the button and its right never passes the menu', () => {
    for (let p = 0; p <= 1.0001; p += 0.05) {
      const m = menuShape(p, button, menu);
      expect(m.cy - m.hh).toBeGreaterThanOrEqual(button.cy - button.hh - 1e-9);
      expect(m.cx + m.hw).toBeLessThanOrEqual(menu.cx + menu.hw + 1e-9);
      expect(m.r).toBeLessThanOrEqual(Math.min(m.hw, m.hh) + 1e-9);
    }
  });
});
