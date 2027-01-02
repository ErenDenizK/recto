import { describe, expect, it } from 'vitest';

import { isSeen, seenRuns } from './seen';
import type { TextRun } from './text-model';

/** `text` with letters 10 wide and 12 tall from `x`, `y`; a space has no box of its own. */
function run(text: string, x: number, y: number): TextRun {
  return {
    text,
    rect: { x, y, width: 10 * text.length, height: 12 },
    glyphs: Array.from(text, (letter, i) => ({
      text: letter,
      rect:
        letter === ' '
          ? { x: 0, y: 0, width: 0, height: 0 }
          : { x: x + 10 * i, y, width: 10, height: 12 },
    })),
  };
}

const box = { x: 100, y: 100, width: 100, height: 100 };

describe('the text of a page that is seen', () => {
  it('keeps what is in it and leaves out what is beside it', () => {
    const inside = run('all', 110, 120);
    expect(seenRuns([inside, run('above', 110, 240), run('left', 20, 120)], box)).toEqual([inside]);
  });

  it('cuts a line at the edge, between its letters', () => {
    const [cut, ...others] = seenRuns([run('ab cd ef', 78, 120)], box);
    expect(others).toEqual([]);
    expect(cut?.text).toBe('cd ef');
    expect(cut?.rect).toEqual({ x: 108, y: 120, width: 50, height: 12 });
  });
});

it('tells what touches the page shown, turned too', () => {
  const frame = {
    size: { width: 100, height: 100 },
    originX: 100,
    originY: 100,
    scale: 2,
  } as const;
  for (const rotation of [0, 90, 180, 270] as const) {
    const on = (x: number, y: number) =>
      isSeen({ ...frame, rotation }, { x, y, width: 20, height: 20 });
    expect([on(90, 150), on(190, 190), on(70, 150), on(150, 210)]).toEqual([
      true,
      true,
      false,
      false,
    ]);
  }
});
