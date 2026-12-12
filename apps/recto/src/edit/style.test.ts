import type { LocatedRun, ParagraphBlock } from '@pdf-editor/engine';
import { describe, expect, it } from 'vitest';

import { inkOf, INKS, lookOfAfter, lookOfRuns } from './style';

const block = {
  ref: { runs: [{ objectPath: [3] }, { objectPath: [4] }] },
} as unknown as ParagraphBlock;

function run(path: number, over: Partial<LocatedRun> = {}): LocatedRun {
  return {
    objectPath: [path],
    fill: [0, 0, 0, 255],
    renderMode: 0,
    matrix: [1, 0, 0, 1, 0, 0],
    font: { bold: false, italic: false },
    ...over,
  } as unknown as LocatedRun;
}

describe('the look of an open paragraph', () => {
  it('reads only its own runs: one colour, bold by stroke or font, slanted by skew or font', () => {
    const other = run(9, { fill: [255, 0, 0, 255] });
    expect(lookOfRuns(block, [run(3), run(4), other])).toEqual({
      fill: [0, 0, 0],
      bold: false,
      italic: false,
    });
    const styled = [
      run(3, { renderMode: 2, matrix: [1, 0, 0.21, 1, 0, 0] }),
      run(4, { font: { bold: true, italic: true } as LocatedRun['font'] }),
    ];
    expect(lookOfRuns(block, styled)).toMatchObject({ bold: true, italic: true });
    expect(lookOfRuns(block, [run(3), run(4, { fill: [37, 99, 235, 255] })]).fill).toBeNull();
  });

  it('marks one of the pen’s inks, or none', () => {
    expect(inkOf(INKS[1] ?? null)).toBe(1);
    expect(inkOf([1, 2, 3])).toBeNull();
    expect(inkOf(null)).toBeNull();
  });

  it('takes a style change’s answer: the font’s own bold is on, mixed is off', () => {
    expect(lookOfAfter({ fill: [1, 2, 3], bold: 'font', italic: 'mixed' })).toEqual({
      fill: [1, 2, 3],
      bold: true,
      italic: false,
    });
  });
});
