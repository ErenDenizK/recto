// What edit text can point at: paragraphs, and the lines outside them.
import type { LocatedRun, ParagraphBlock } from '@pdf-editor/engine';
import { describe, expect, test } from 'vitest';

import { besides, pageRefusal, targetsOf, targetText } from './targets';

type Rect = ParagraphBlock['box'];

function block(index: number, box: Rect, text: string, refusal?: string): ParagraphBlock {
  return {
    ref: { index },
    box,
    text,
    ...(refusal ? { refusal } : {}),
  } as unknown as ParagraphBlock;
}

function run(
  charStart: number,
  lineBox: Rect,
  text: string,
  font = 'truetype',
  textClip = false,
): LocatedRun {
  return {
    charStart,
    objectPath: [3],
    lineBox,
    text,
    font: { kind: font },
    renderMode: 0,
    vertical: false,
    textClip,
  } as unknown as LocatedRun;
}

describe('targetsOf', () => {
  const para = block(0, { x: 72, y: 600, width: 400, height: 60 }, 'A paragraph of three lines');
  const inPara = run(0, { x: 72, y: 640, width: 400, height: 12 }, 'A paragraph of');
  const alone = run(40, { x: 72, y: 100, width: 200, height: 12 }, 'Page 1');
  const blank = run(50, { x: 72, y: 80, width: 20, height: 12 }, '  ');
  const stamp = run(60, { x: 300, y: 100, width: 80, height: 20 }, 'ABBA', 'type3');

  test('makes a paragraph one target and leaves its own lines out', () => {
    const targets = targetsOf([para], [inPara, alone]);
    expect(targets.map((t) => t.key)).toEqual(['p0', 'r3:40']);
    expect(targets[1]).toMatchObject({ kind: 'line', run: alone });
    expect(targets[1]).not.toHaveProperty('refusal');
  });

  test('skips blank lines and keeps a line that cannot be edited, with its reason', () => {
    const targets = targetsOf([], [blank, stamp]);
    expect(targets).toEqual([{ kind: 'line', key: 'r3:60', run: stamp, refusal: 'type3' }]);
  });

  test('a refused paragraph gives way to its lines', () => {
    const refused = block(1, para.box, para.text, 'mixed-styles');
    expect(targetsOf([refused], [inPara]).map((t) => t.key)).toEqual(['r3:0']);
  });
});

describe('pageRefusal', () => {
  const box = { x: 72, y: 100, width: 200, height: 12 };
  const clipped = (at: number) => run(at, box, 'Margin', 'truetype', true);

  test('names the one reason every line of a page is refused for', () => {
    expect(pageRefusal(targetsOf([], [clipped(0), clipped(10)]))).toBe('text-clip');
  });

  test('is none when one line can be edited, the reasons differ, or there is no text', () => {
    const free = run(20, box, 'Page 1');
    const stamp = run(30, box, 'ABBA', 'type3');
    expect(pageRefusal(targetsOf([], [clipped(0), free]))).toBeUndefined();
    expect(pageRefusal(targetsOf([], [clipped(0), stamp]))).toBeUndefined();
    expect(pageRefusal([])).toBeUndefined();
  });
});

describe('targetText', () => {
  test('collapses white space and shortens long text', () => {
    expect(
      targetText({
        kind: 'paragraph',
        key: 'p0',
        block: block(0, { x: 0, y: 0, width: 1, height: 1 }, ' a \n b '),
      }),
    ).toBe('a b');
    const long = targetText(
      { kind: 'line', key: 'r', run: run(0, { x: 0, y: 0, width: 1, height: 1 }, 'x'.repeat(60)) },
      10,
    );
    expect(long).toBe(`${'x'.repeat(9)}…`);
  });
});

test('the arrows, Home and End go from block to block, and stop at the ends', () => {
  const box = { x: 72, y: 600, width: 400, height: 60 };
  const targets = targetsOf(
    [block(0, box, 'One'), block(1, box, 'Two'), block(2, box, 'Three')],
    [],
  );
  const [one, two, three] = targets;
  if (!one || !two || !three) throw new Error('three targets');
  const from = (key: string) => besides(targets, two, key)?.key;
  expect(['ArrowDown', 'ArrowRight', 'End'].map(from)).toEqual(['p2', 'p2', 'p2']);
  expect(['ArrowUp', 'ArrowLeft', 'Home'].map(from)).toEqual(['p0', 'p0', 'p0']);
  expect(from('a')).toBeUndefined();
  expect(besides(targets, three, 'ArrowDown')).toBeNull();
  expect(besides(targets, one, 'ArrowUp')).toBeNull();
});
