// A page's runs laid out as one text: rows, joins, words and places, and how a line is set.
import { describe, expect, it } from 'vitest';

import type { PageFrame } from './geometry';
import {
  assignRows,
  layoutPageText,
  rangeBoxes,
  rowAt,
  textNear,
  type TextRun,
  wordAt,
} from './text-model';
import { lineSpans } from './text-spans';

const LETTER: PageFrame = {
  size: { width: 612, height: 792 },
  originX: 0,
  originY: 0,
  rotation: 0,
  scale: 1,
};

/** A run of `text` on a baseline, glyphs 6 pt apart. */
function run(text: string, x: number, y: number, size = 10): TextRun {
  const glyphs = Array.from(text).map((ch, i) => ({
    text: ch,
    rect: { x: x + i * 6, y, width: 5, height: size },
    fontSize: size,
  }));
  return { text, rect: { x, y, width: text.length * 6 - 1, height: size }, glyphs };
}
/** A run that ends with a hyphen the engine took out of its text. */
function broken(text: string, x: number, y: number): TextRun {
  const whole = run(`${text}-`, x, y);
  return {
    ...whole,
    text,
    glyphs: whole.glyphs.map((g) => (g.text === '-' ? { ...g, text: '' } : g)),
  };
}
const laid = (...runs: TextRun[]) => layoutPageText(runs, LETTER);

describe('assignRows', () => {
  it('keeps runs on one baseline in one row and starts a row per line', () => {
    const rows = assignRows([
      run('Name', 72, 700),
      run('Value', 200, 701),
      run('Next line', 72, 680),
      run('far right', 400, 680.5),
    ]);
    expect(rows).toEqual([0, 0, 1, 1]);
  });

  it('separates vertical text from horizontal text at the same height', () => {
    // An engine run, glyph text and size included: the layout reads only its boxes.
    const vertical = {
      text: 'ab',
      rect: { x: 300, y: 690, width: 10, height: 30 },
      glyphs: [
        { text: 'a', rect: { x: 300, y: 710, width: 10, height: 8 }, fontSize: 10 },
        { text: 'b', rect: { x: 300, y: 690, width: 10, height: 8 }, fontSize: 10 },
      ],
    };
    expect(assignRows([run('left', 72, 700), vertical])).toEqual([0, 1]);
  });
});

describe('the page as one text', () => {
  it('parts rows with a new line, pieces of one row with a space, and joins those that touch', () => {
    const page = laid(
      run('Ada Lovelace', 72, 700),
      run(', 1843', 72 + 72, 701),
      run('London', 400, 700),
      run('Next', 72, 680),
    );
    expect(page.text).toBe('Ada Lovelace, 1843 London\nNext');
    expect(page.lines.map((line) => line.start)).toEqual([0, 12, 19, 26]);
  });

  it('puts a header and a footer drawn out of their turn where they stand (DSN-197)', () => {
    const header = [run('Chapter', 72, 760), run('One', 72, 748)];
    const footer = [run('page 4', 72, 40), run('Recto', 400, 40)];
    const body = [run('first', 72, 700), run('second', 72, 688), run('third', 72, 676)];
    const read = 'Chapter\nOne\nfirst\nsecond\nthird\npage 4 Recto';
    expect(laid(...header, ...body, ...footer).text).toBe(read);
    expect(laid(...footer, ...body, ...header).text).toBe(read);
    expect(laid(...footer, ...header, ...body).text).toBe(read);
    expect(laid(...body, ...header, ...footer).text).toBe(read);
    // Every line says where its words are in the one text.
    const { text, lines } = laid(...footer, ...body, ...header);
    for (const line of lines) expect(text.slice(line.start).startsWith(line.text)).toBe(true);
  });

  it('leaves columns in the order of the file', () => {
    const left = [run('a1', 72, 700), run('a2', 72, 688), run('a3', 72, 676)];
    const right = [run('b1', 320, 700), run('b2', 320, 688), run('b3', 320, 676)];
    const foot = run('foot', 72, 40);
    expect(laid(foot, ...left, ...right).text).toBe('a1\na2\na3\nb1\nb2\nb3\nfoot');
    // Which of two is read first is the file's to say, where they stand beside each other.
    expect(laid(...right, ...left).text).toBe('b1\nb2\nb3\na1\na2\na3');
  });

  it('makes one word of a word broken at the end of a line', () => {
    const page = laid(broken('more difficult to com', 72, 700), run('pile than', 72, 688));
    expect(page.text).toBe('more difficult to compile than');
    // Before a number or a capital's dash the line ends as printed.
    expect(laid(broken('pages 12', 72, 700), run('14', 72, 688)).text).toBe('pages 12\n14');
  });

  it('keeps Turkish letters, drops empty runs and shows letters a font does not name', () => {
    const empty = { text: '', rect: { x: 0, y: 0, width: 0, height: 0 }, glyphs: [] };
    expect(laid(run('ığüşöç İĞÜŞÖÇ', 72, 700), empty, run('a\u0004\u00a0b', 72, 680)).text).toBe(
      'ığüşöç İĞÜŞÖÇ\na\ufffd b',
    );
  });

  it('gives lines that reach into each other one edge, and closes a small gap', () => {
    const page = laid(run('one', 72, 700, 14), run('two', 72, 690, 14), run('three', 72, 672, 14));
    const [one, two, three] = page.lines.map(({ box }) => [box.top, box.top + box.height]);
    expect(one?.[1]).toBeCloseTo(two?.[0] ?? 0);
    expect(two?.[1]).toBeCloseTo(three?.[0] ?? 0);
  });

  it('reads a line set from the right in its own order', () => {
    const glyphs = ['\u0628', '\u064a', '\u062a'].map((text, i) => ({
      text,
      rect: { x: 112 - i * 6, y: 700, width: 6, height: 10 },
    }));
    const page = laid({
      text: '\u0628\u064a\u062a',
      rect: { x: 100, y: 700, width: 18, height: 10 },
      glyphs,
    });
    expect(page.lines[0]).toMatchObject({ rtl: true, angle: 0, left: 100, length: 18 });
    expect(textNear(page, { x: 117, y: 87 })?.offset).toBe(0);
    expect(textNear(page, { x: 101, y: 87 })?.offset).toBe(3);
  });
});

describe('from a point of the page', () => {
  // Two columns; the last line of the left one is short.
  const page = laid(
    run('left column line', 72, 700),
    run('goes on', 72, 688),
    run('right column line', 300, 700),
    run('and its second one', 300, 688),
  );
  const at = (x: number, y: number) => {
    const near = textNear(page, { x, y: 792 - y });
    return near && page.text.slice(0, near.offset);
  };

  it('finds the nearest edge between two letters', () => {
    expect(at(72 + 4 * 6 + 1, 705)).toBe('left');
    expect(at(72 + 4 * 6 + 4, 705)).toBe('left ');
  });

  it('stays in the column the point is over, beside a short line and in a margin', () => {
    expect(at(160, 693)).toBe('left column line\ngoes on');
    expect(at(20, 693)).toBe('left column line\n');
    expect(at(110, 640)).toBe('left column line\ngoes on'.slice(0, 23));
  });

  it('takes the word and the row at an offset', () => {
    const [from, to] = wordAt(page, 7);
    expect(page.text.slice(from, to)).toBe('column');
    const split = laid(broken('to com', 72, 700), run('pile it', 72, 688));
    expect(split.text.slice(...wordAt(split, 4))).toBe('compile');
    const row = laid(run('Name', 72, 700), run('Value', 200, 701), run('Next', 72, 680));
    const line = row.lines[1];
    expect(line && row.text.slice(...rowAt(row, line))).toBe('Name Value');
  });

  it('turns with the page', () => {
    const turned = layoutPageText([run('turned', 72, 700)], { ...LETTER, rotation: 90 });
    const line = turned.lines[0];
    expect(line).toMatchObject({ angle: 90, length: 35 });
    // On a page turned clockwise the text runs down, 72 pt from the top.
    expect(textNear(turned, { x: 705, y: 72 + 12 })?.offset).toBe(2);
  });
});

describe('a line as set', () => {
  /** Every letter 4 wide, a space 2. */
  const measure = (text: string) =>
    Array.from(text).reduce((sum, ch) => sum + (ch === ' ' ? 2 : 4), 0);

  it('sets a line whose words fit one spacing in one span', () => {
    const [line] = laid(run('three words here', 72, 700)).lines;
    const spans = line ? lineSpans(line, measure) : [];
    expect(spans.map((span) => span.text)).toEqual(['three words here']);
    // Each glyph is 5 wide with 1 between, the last with none.
    expect(spans[0]?.letterSpacing).toBeCloseTo((5 * 6 - 1 + 29 + 23) / 14 - 4);
  });

  it('begins a new span past a wide gap, ending where the file does', () => {
    const wide = run('Fee of 320', 72, 700);
    const page = laid({
      ...wide,
      rect: { ...wide.rect, width: 259 },
      glyphs: wide.glyphs
        .filter((g) => g.text !== ' ')
        .map((g, i) => (i < 3 ? g : { ...g, rect: { ...g.rect, x: g.rect.x + 200 } })),
    });
    const [line] = page.lines;
    const spans = line ? lineSpans(line, measure) : [];
    // One word space fits any gap once; the next word has its own.
    expect(spans.map((span) => span.text)).toEqual(['Fee of', ' ', '320']);
    const spaces = (text: string) => Array.from(text).filter((ch) => ch === ' ').length;
    const width = spans.reduce(
      (sum, { text, letterSpacing, wordSpacing }) =>
        sum + measure(text) + text.length * letterSpacing + spaces(text) * wordSpacing,
      0,
    );
    expect(width).toBeCloseTo(line?.length ?? 0);
  });
});

describe('the boxes of a range', () => {
  it('are one for each printed row, from its first letter to its last', () => {
    const page = laid(run('Ada Lovelace', 72, 700), run(', 1843', 144, 700), run('Next', 72, 680));
    // "Lovelace, 1843" over two pieces that touch, then "Ne"; 5 is a letter's width here.
    const boxes = rangeBoxes(page, [4, page.text.indexOf('Next') + 2]);
    expect(boxes).toHaveLength(2);
    expect(boxes[0]).toMatchObject({ left: 96, width: 144 + 6 * 5 + 5 - 96 });
    expect(boxes[1]).toMatchObject({ left: 72, width: 11 });
  });

  it('keep two columns of one row apart, and leave out what is only a space', () => {
    const page = laid(run('left', 72, 700), run('right', 400, 700), run(' ', 72, 680));
    expect(rangeBoxes(page, [0, Infinity]).map((box) => box.left)).toEqual([72, 400]);
    expect(rangeBoxes(page, [4, 5])).toEqual([]);
    expect(rangeBoxes(page, [2, 2])).toEqual([]);
  });

  it('follow a page that is turned, down its lines', () => {
    const page = layoutPageText([run('turned', 72, 700)], { ...LETTER, rotation: 90 });
    const [box] = rangeBoxes(page, [2, 4]);
    // Letters 2 and 3 of a line that runs down the screen.
    expect(box?.width).toBeCloseTo(10);
    expect(box?.height).toBeCloseTo(11);
    expect(box?.top).toBeCloseTo(72 + 12);
  });
});
