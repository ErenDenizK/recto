import { describe, expect, it } from 'vitest';

import { textColumn } from './text-column';

const A4 = { width: 595, height: 842 };
const line = (left: number, top: number, width: number, height = 12) => ({
  left,
  top,
  width,
  height,
});
/** `n` lines of text from `top`, the last one short, as a paragraph ends. */
const column = (left: number, width: number, top: number, n: number) =>
  Array.from({ length: n }, (_, i) => line(left, top + i * 16, i === n - 1 ? width / 3 : width));

describe('textColumn', () => {
  it('is all of the text on a page set in one column', () => {
    const page = [line(72, 60, 200, 28), ...column(72, 451, 120, 20)];
    expect(textColumn(page, A4, { x: 300, y: 300 })).toEqual({ left: 72, right: 523 });
  });

  it('is the column pressed on a page set in two, under a title that runs over both', () => {
    const page = [line(50, 40, 480, 24), ...column(50, 236, 120, 30), ...column(306, 236, 120, 30)];
    expect(textColumn(page, A4, { x: 120, y: 300 })).toEqual({ left: 50, right: 286 });
    expect(textColumn(page, A4, { x: 420, y: 300 })).toEqual({ left: 306, right: 542 });
  });

  it('is the column pressed on a page set in three', () => {
    const page = [0, 1, 2].flatMap((k) => column(40 + k * 176, 160, 80, 30));
    expect(textColumn(page, A4, { x: 300, y: 300 })).toEqual({ left: 216, right: 376 });
    expect(textColumn(page, A4, { x: 480, y: 300 })).toEqual({ left: 392, right: 552 });
  });

  it('does not take names and their values for two columns', () => {
    const names = Array.from({ length: 12 }, (_, i) => line(72, 100 + i * 20, 70));
    const values = Array.from({ length: 12 }, (_, i) => line(300, 100 + i * 20, 90));
    const page = [...names, ...values, ...column(72, 451, 400, 10)];
    expect(textColumn(page, A4, { x: 90, y: 160 })).toEqual({ left: 72, right: 523 });
  });

  it('joins a line the engine cut in pieces, and leaves a stray number out', () => {
    const cut = column(72, 200, 120, 40).flatMap((l) => [l, line(275, l.top, 240)]);
    const page = [...cut, line(12, 300, 8)];
    expect(textColumn(page, A4, { x: 90, y: 300 })).toEqual({ left: 72, right: 515 });
  });

  it('says nothing of a page with next to no text', () => {
    expect(textColumn([line(72, 60, 200)], A4, { x: 90, y: 60 })).toBeUndefined();
    expect(textColumn([], A4, { x: 90, y: 60 })).toBeUndefined();
  });
});
