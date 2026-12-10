// The signature's smoothed line (motion-2026-10 forms-compact §2), traced and flattened.
import { describe, expect, it } from 'vitest';

import { smoothPoints, svgPath } from './smooth-ink';

const pt = (x: number, y: number, pressure = 0.5) => ({ x, y, pressure });

describe('svgPath', () => {
  it('joins the samples by curves through their midpoints, ending on the last one', () => {
    expect(svgPath([[pt(0, 0), pt(10, 0), pt(10, 10), pt(20, 10)]])).toBe(
      'M0 0Q10 0 10 5Q10 10 15 10L20 10',
    );
  });

  it('draws a straight line for two points and a dot for one', () => {
    expect(svgPath([[pt(0, 0), pt(10, 0)]])).toBe('M0 0L10 0');
    expect(svgPath([[pt(5, 5)]])).toBe('M5 5L5.1 5');
  });
});

describe('smoothPoints', () => {
  it('flattens the same curve, carrying the pressure along it', () => {
    const points = smoothPoints([pt(0, 0, 0), pt(10, 0, 1), pt(10, 10, 0)]);
    // From (0, 0) through the control (10, 0) to the midpoint (10, 5) in four steps, then the end.
    expect(points).toHaveLength(6);
    expect(points[0]).toEqual(pt(0, 0, 0));
    expect(points[4]).toEqual(pt(10, 5, 0.5));
    expect(points[2]).toEqual(pt(7.5, 1.25, 0.625));
    expect(points[5]).toEqual(pt(10, 10, 0));
  });

  it('keeps two points as they are and makes one a short dot', () => {
    expect(smoothPoints([pt(0, 0), pt(10, 0)])).toEqual([pt(0, 0), pt(10, 0)]);
    expect(smoothPoints([pt(5, 5)])).toEqual([pt(5, 5), pt(5.1, 5)]);
  });
});
