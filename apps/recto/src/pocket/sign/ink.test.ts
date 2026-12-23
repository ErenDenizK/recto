import type { StrokePoint } from '@pdf-editor/app-core/signatures';
import { describe, expect, test } from 'vitest';

import { Ink, type Touch } from './ink';

const at = (x: number, y = 50): StrokePoint => ({ x, y, pressure: 0.5 });
const finger = (id: number, breadth = 20): Touch => ({ id, pen: false, breadth });
const pen = (id: number): Touch => ({ id, pen: true, breadth: 0 });
const xs = (ink: Ink) => ink.strokes.map((stroke) => stroke.map(({ x }) => x));

describe('which touch writes (DSN-156)', () => {
  test('a stroke has every point from the first, and a tap is a dot', () => {
    const ink = new Ink();
    ink.down(finger(1), at(10));
    expect(ink.empty).toBe(false);
    ink.move(1, [at(12), at(30)]);
    ink.up(1);
    ink.down(finger(2), at(60));
    ink.up(2);
    expect(xs(ink)).toEqual([[10, 12, 30], [60]]);
  });

  test('a second finger draws nothing, and the first goes on', () => {
    const ink = new Ink();
    ink.down(finger(1), at(10));
    ink.move(1, [at(30)]);
    ink.down(finger(2), at(200));
    expect(ink.move(2, [at(260)])).toBe(false);
    ink.move(1, [at(40)]);
    ink.up(2);
    ink.up(1);
    expect(xs(ink)).toEqual([[10, 30, 40]]);
  });

  test('a palm that lies there gives way to the finger that moves, with all it wrote', () => {
    const ink = new Ink();
    ink.down(finger(1), at(300));
    ink.move(1, [at(301)]);
    ink.down(finger(2), at(100));
    expect(ink.move(2, [at(103)])).toBe(false);
    expect(ink.move(2, [at(120)])).toBe(true);
    ink.move(1, [at(302)]);
    ink.up(2);
    ink.up(1);
    expect(xs(ink)).toEqual([[100, 103, 120]]);
  });

  test('a touch as broad as a palm never writes', () => {
    const ink = new Ink();
    ink.down(finger(1, 120), at(300));
    ink.move(1, [at(340)]);
    ink.up(1);
    expect(ink.empty).toBe(true);
  });

  test('the pen takes over from the hand that holds it, and no finger writes after it', () => {
    const ink = new Ink();
    ink.down(finger(1), at(300));
    ink.move(1, [at(330)]);
    expect(ink.down(pen(2), at(10))).toBe(true);
    ink.move(2, [at(20)]);
    ink.up(2);
    ink.up(1);
    ink.down(finger(3), at(200));
    ink.up(3);
    expect(xs(ink)).toEqual([[10, 20]]);
    ink.clear();
    ink.down(finger(4), at(200));
    ink.up(4);
    expect(xs(ink)).toEqual([[200]]);
  });

  test('a touch the system took leaves its stroke, but no dot', () => {
    const ink = new Ink();
    ink.down(finger(1), at(10));
    expect(ink.up(1, true)).toBe(true);
    expect(ink.empty).toBe(true);
    ink.down(finger(1), at(10));
    ink.move(1, [at(40)]);
    ink.up(1, true);
    expect(xs(ink)).toEqual([[10, 40]]);
  });
});
