// The proportion system (DSN-101, DSN-103): the numbers every rect and glass shape come from.
import { describe, expect, test } from 'vitest';

import {
  capLength,
  ctls,
  cssVars,
  CTL,
  DIV,
  DOCKS,
  EDGE,
  flyout,
  frame,
  GAP_OUT,
  itemRect,
  menu,
  MENU_W,
  nearestDock,
  rail,
  run,
  runLength,
  sys,
  tipSide,
  ONE_ROW,
} from './system';

const RAIL = [...ctls(6), DIV, CTL, CTL];
const FLY = [...ctls(4), DIV, ...ctls(3)];

describe('sys', () => {
  test('C is 40 for a fine pointer and 44 for touch; T = C + 8; D = C − 16', () => {
    expect(sys('pointer')).toMatchObject({ C: 40, T: 48, D: 24, W: 1440, H: 900 });
    expect(sys('touch')).toMatchObject({ C: 44, T: 52, D: 28, W: 1180, H: 820 });
  });

  test('the CSS gets the same numbers', () => {
    const v = cssVars(sys('touch'));
    expect(v['--C']).toBe('44px');
    expect(v['--T']).toBe('52px');
    expect(v['--D']).toBe('28px');
    expect(v['--pad']).toBe('4px');
    expect(v['--edge']).toBe('16px');
  });
});

describe('run', () => {
  test('padding 4, items 4 apart, a divider a 1 px slot', () => {
    const s = sys('pointer');
    expect(run(s, [CTL, DIV, CTL])).toEqual([
      { at: 4, len: 40 },
      { at: 48, len: 1 },
      { at: 53, len: 40 },
    ]);
    expect(runLength(s, [CTL, DIV, CTL])).toBe(97);
    expect(runLength(s, [CTL])).toBe(s.T);
    expect(runLength(s, [])).toBe(8);
  });

  test('a capsule is its text plus 12 a side, up to the u grid', () => {
    expect(capLength(41)).toBe(68);
    expect(capLength(40)).toBe(64);
  });
});

describe('frame', () => {
  for (const size of ['pointer', 'touch'] as const) {
    test(`${size}: every piece 16 from its edges, the cluster 8 before the button`, () => {
      const s = sys(size);
      const f = frame(s, { mode: ctls(3), cluster: ctls(2), pagePill: ctls(2), buttonW: 92 });
      expect(f.brand).toMatchObject({ x: EDGE, y: EDGE, h: s.T });
      expect(f.mode.y).toBe(EDGE);
      expect(f.mode.x % 4).toBe(0);
      expect(f.button.x + f.button.w).toBe(s.W - EDGE);
      expect(f.button.x - (f.cluster.x + f.cluster.w)).toBe(GAP_OUT);
      expect(f.pagePill.x + f.pagePill.w).toBe(s.W - EDGE);
      expect(f.pagePill.y + f.pagePill.h).toBe(s.H - EDGE);
      for (const r of [f.mode, f.cluster, f.button, f.pagePill]) expect(r.h).toBe(s.T);
    });
  }
});

describe('a narrow window', () => {
  const at = (w: number, size: 'pointer' | 'touch') => {
    const s = sys(size, { w, h: 800 });
    // 124: "Kaydedildi", the widest Save of the two languages.
    return frame(s, { mode: ctls(3), cluster: ctls(2), pagePill: ctls(2), buttonW: 124 });
  };

  test('no piece of the top bar lies on another, at any width (DSN-135)', () => {
    for (const size of ['pointer', 'touch'] as const) {
      for (let w = 360; w <= 1200; w += 1) {
        const f = at(w, size);
        const besides = f.mode.x + f.mode.w + GAP_OUT <= f.cluster.x;
        const below = f.mode.y >= f.cluster.y + f.cluster.h + GAP_OUT;
        expect({ w, size, clear: besides || below }).toEqual({ w, size, clear: true });
      }
    }
  });

  test('the mode pill leaves the first row only there', () => {
    expect(at(ONE_ROW, 'touch').mode.y).toBe(EDGE);
    expect(at(ONE_ROW - 1, 'touch').mode.y).toBe(EDGE + sys('touch').T + GAP_OUT);
  });
});

describe('rail', () => {
  test('16 from its edge, centred on the u grid, T thick', () => {
    const s = sys('pointer');
    const len = runLength(s, RAIL);
    expect(rail(s, 'left', RAIL)).toEqual({ x: 16, y: 268, w: 48, h: len });
    expect(rail(s, 'right', RAIL)).toEqual({ x: 1440 - 16 - 48, y: 268, w: 48, h: len });
    const bottom = rail(s, 'bottom', RAIL);
    expect(bottom.y + bottom.h).toBe(900 - 16);
    expect(bottom.x % 4).toBe(0);
    expect(bottom.w).toBe(len);
  });

  test('in a low window a side rail keeps clear of the top bar, and then of the foot', () => {
    const len = runLength(sys('pointer'), RAIL);
    const at = (h: number) => rail(sys('pointer', { w: 1280, h }), 'left', RAIL).y;
    expect(at(len + 110)).toBe(16 + 48 + 8);
    expect(at(len + 40)).toBe(24);
  });

  test('the nearest dock is the nearest of the left, right and bottom edges', () => {
    const s = sys('pointer');
    expect(nearestDock(s, 100, 400)).toBe('left');
    expect(nearestDock(s, 1400, 400)).toBe('right');
    expect(nearestDock(s, 700, 850)).toBe('bottom');
    expect(nearestDock(s, 700, 10)).toBe('left');
  });

  test('tooltips open away from the dock', () => {
    expect(DOCKS.map(tipSide)).toEqual(['right', 'top', 'left']);
  });
});

describe('flyout', () => {
  for (const size of ['pointer', 'touch'] as const) {
    const s = sys(size);
    for (const dock of DOCKS) {
      test(`${size}, ${dock}: 8 from the rail, on its opener's line`, () => {
        const r = rail(s, dock, RAIL);
        const vertical = dock !== 'bottom';
        for (let i = 0; i < 6; i++) {
          const opener = itemRect(s, r, RAIL, i, vertical);
          const f = flyout(s, r, opener, dock, FLY);
          expect(f.h).toBe(s.T);
          expect(f.w).toBe(runLength(s, FLY));
          if (dock === 'left') expect(f.x - (r.x + r.w)).toBe(GAP_OUT);
          if (dock === 'right') expect(r.x - (f.x + f.w)).toBe(GAP_OUT);
          if (vertical) {
            expect(Math.abs(f.y + f.h / 2 - (opener.y + opener.h / 2))).toBeLessThanOrEqual(0.5);
          } else {
            expect(r.y - (f.y + f.h)).toBe(GAP_OUT);
            if (f.w >= r.w) {
              expect(Math.abs(f.x + f.w / 2 - (r.x + r.w / 2))).toBeLessThanOrEqual(0.5);
            } else {
              expect(f.x).toBeGreaterThanOrEqual(r.x);
              expect(f.x + f.w).toBeLessThanOrEqual(r.x + r.w);
            }
          }
          expect(Math.min(f.x, s.W - f.x - f.w)).toBeGreaterThanOrEqual(EDGE);
        }
      });
    }
  }
});

test('a menu is 8 under its piece, flush with its right end, MENU_W wide', () => {
  const s = sys('pointer');
  const piece = { x: 1200, y: 16, w: 92, h: 48 };
  const m = menu(s, piece, [...ctls(3), DIV, CTL]);
  expect(m).toEqual({
    x: 1292 - MENU_W,
    y: 72,
    w: MENU_W,
    h: runLength(s, [...ctls(3), DIV, CTL]),
  });
});

test('a menu of a piece in the lower half stands 8 over it (DSN-166)', () => {
  const s = sys('pointer');
  const piece = { x: 1200, y: s.H - 64, w: 92, h: 48 };
  const m = menu(s, piece, ctls(2));
  expect(m.y + m.h).toBe(piece.y - 8);
  expect(m.x + m.w).toBe(1292);
});
