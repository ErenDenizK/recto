import { describe, expect, test } from 'vitest';

import { clearOf, lineIn, nearestLine, type Run, signLines, signs, standOn } from './line';

const run = (text: string, left: number, top: number, width = text.length * 6): Run => ({
  text,
  left,
  top,
  width,
  height: 12,
});
const LINE = '_'.repeat(25);

describe('where a page asks for a signature (DSN-156)', () => {
  test('the line over the word, once', () => {
    expect(signLines([run(LINE, 60, 500), run('İmza', 60, 516)])).toEqual([
      { left: 60, right: 210, y: 512, asked: true },
    ]);
  });

  test('the line after the word, in one run or two', () => {
    expect(signLines([run(`Signature: ${LINE}`, 60, 500)])).toEqual([
      { left: 126, right: 276, y: 512, asked: true },
    ]);
    expect(signLines([run('Signature:', 60, 500), run(LINE, 130, 500)])).toEqual([
      { left: 130, right: 280, y: 512, asked: true },
    ]);
  });

  test('a line that asks for a name is no place to sign, one nobody named may be', () => {
    expect(signLines([run(`Ad Soyad: ${LINE}`, 60, 500)])).toEqual([]);
    expect(signLines([run('Tarih:', 60, 500), run(LINE, 100, 500)])).toEqual([]);
    expect(signLines([run(LINE, 60, 500), run('Mehmet Kaya', 60, 516)])).toEqual([
      { left: 60, right: 210, y: 512, asked: false },
    ]);
  });

  test('a word alone: over it, where that is free, or beside it after a colon', () => {
    expect(signLines([run('İmza', 60, 500)])).toEqual([
      { left: 60, right: 210, y: 498, asked: true },
    ]);
    expect(signLines([run('İmza', 60, 500), run('Mehmet Kaya', 60, 484)])).toEqual([
      { left: 60, right: 210, y: 548, asked: true },
    ]);
    expect(signLines([run('İmza:', 60, 500)])).toEqual([
      { left: 96, right: 246, y: 512, asked: true },
    ]);
  });

  test('a sentence about signatures asks for none, whole or word by word', () => {
    expect(
      signLines([
        run('This agreement needs the signature of both parties to be in force.', 60, 100),
        run('the', 60, 200),
        run('signature', 82, 200),
        run('of', 140, 200),
      ]),
    ).toEqual([]);
  });

  test('the nearest is taken, one that is asked for first, none that is far', () => {
    const lines = signLines([
      run(LINE, 60, 400),
      run(LINE, 60, 500),
      run('İmza', 60, 516),
      run(LINE, 330, 500),
      run('İmza', 330, 516),
    ]);
    expect(nearestLine(lines, { x: 400, y: 400 }, 200)).toMatchObject({ left: 330, y: 512 });
    expect(nearestLine(lines, { x: 100, y: 400 }, 200)).toMatchObject({ left: 60, y: 512 });
    expect(nearestLine(lines, { x: 100, y: 400 }, 50)).toMatchObject({ left: 60, y: 412 });
    expect(nearestLine(lines, { x: 100, y: 100 }, 200)).toBeUndefined();
  });

  test('a signature stands on the line shown, no wider than it, a little sunk', () => {
    const line = { left: 60, right: 160, y: 500, asked: true };
    const shown = lineIn(line, { left: 100, top: -200 }, 2);
    expect(shown).toEqual({ left: 220, right: 420, y: 800, asked: true });
    expect(standOn(shown, 2, 300, 0.5, 44)).toEqual({ x: 320, w: 200, y: 756 });
    expect(standOn(shown, 2, 100, 0.5, 44)).toEqual({ x: 320, w: 100, y: 781 });
    expect(standOn({ ...shown, right: 240 }, 2, 300, 0.5, 44).w).toBe(44);
  });

  test('a line with a signature on it is signed; with no line, one comes under another', () => {
    const line = { left: 60, right: 160, y: 500, asked: true };
    const there = { left: 80, top: 470, width: 60, height: 32 };
    expect(signs(there, line)).toBe(true);
    expect(signs({ ...there, top: 510 }, line)).toBe(false);
    expect(clearOf([there], { x: 100, y: 490 }, 100, 40)).toBe(538);
    expect(clearOf([there], { x: 100, y: 600 }, 100, 40)).toBe(600);
  });
});
