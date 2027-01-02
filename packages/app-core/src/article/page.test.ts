/**
 * The article's rules on pages made by hand: blocks of text with their boxes, and a picture
 * painted with rectangles. One test a rule, so a rule that goes wrong says which one it is.
 */
import type { SourceId } from '@pdf-editor/document-model';
import type { ParagraphBlock, ParagraphLine, ParagraphSpan } from '@pdf-editor/engine';
import { describe, expect, it } from 'vitest';

import { articlePage, joinPages, type PageText, type Pixels } from './page';
import { plainText } from './text';
import type { ArticlePage, ArticlePiece } from './types';

const W = 600;
const H = 800;
const FRAME = { size: { width: W, height: H }, originX: 0, originY: 0, rotation: 0, scale: 1 };

const PROSE = 'The members of the club gather in the long shed every autumn and sort the pears.';

interface Style {
  readonly font?: string;
  readonly mono?: true;
  readonly bold?: true;
  readonly size?: number;
  /** Points above the baseline. */
  readonly up?: number;
  /** Text-space x of the slice, for a gap before it. */
  readonly at?: number;
}
type Slice = readonly [text: string, style?: Style];

interface Made {
  readonly size?: number;
  readonly width?: number;
  /** Lines of the block; its text is all of them joined with spaces. */
  readonly lines?: readonly (readonly Slice[])[];
  readonly kind?: ParagraphBlock['kind'];
  readonly tag?: string;
  readonly marker?: string;
  readonly refusal?: ParagraphBlock['refusal'];
  readonly direction?: ParagraphBlock['direction'];
  readonly bold?: true;
}

/** A block whose first line starts at `x`, `top` (from the page's top), a line 1.2 × its size. */
function block(x: number, top: number, text: string, made: Made = {}): ParagraphBlock {
  const { size = 10, width = 200, kind = 'paragraph', direction = { x: 1, y: 0 } } = made;
  const slices = made.lines ?? [[[text, made.bold ? { bold: true } : {}] as const]];
  const whole = slices.map((line) => line.map(([t]) => t).join('')).join(' ');
  let start = 0;
  const lines = slices.map((line, i): ParagraphLine => {
    const baseline = H - top - size - i * size * 1.2;
    const words = line.map(([t]) => t).join('');
    const spans = line.map(([t, style = {}], j): ParagraphSpan => {
      const left = style.at ?? x + (width * j) / line.length;
      const own = style.size ?? size;
      return {
        run: 0,
        glyphStart: 0,
        glyphEnd: t.length,
        text: t,
        font: {
          baseName: style.font ?? 'Inter',
          embedded: true,
          kind: 'embedded',
          flags: 0,
          bold: style.bold === true,
          italic: false,
          monospace: style.mono === true,
          serif: false,
        },
        fontSize: own,
        size: own,
        matrix: [1, 0, 0, 1, left, baseline + (style.up ?? 0)],
        renderMode: 0,
        x0: left,
        x1: left + width / line.length,
      };
    });
    const made: ParagraphLine = {
      spans,
      baseline,
      x0: x,
      x1: x + width,
      size,
      text: words,
      start,
      end: i === slices.length - 1 ? 'end' : 'space',
      endsWithHyphen: false,
    };
    start += words.length + 1;
    return made;
  });
  const height = size * (1 + 1.2 * (lines.length - 1));
  return {
    ref: { source: 's' as SourceId, pageIndex: 0, index: 0, runs: [] },
    lines,
    align: 'left',
    leading: size * 1.2,
    source: 'geometry',
    kind,
    direction,
    measure: { left: x, right: x + width },
    indent: 0,
    size,
    text: whole,
    box: { x, y: H - top - height, width, height },
    ...(made.tag === undefined ? {} : { tag: made.tag }),
    ...(made.marker === undefined ? {} : { marker: made.marker }),
    ...(made.refusal === undefined ? {} : { refusal: made.refusal }),
  };
}

type Colour = readonly [number, number, number];
const TEAL: Colour = [20, 120, 130];
const PALE: Colour = [200, 210, 220];
const INK: Colour = [30, 30, 30];

/** White paper with rectangles on it, `[x0, y0, x1, y1, colour]`, y down. */
function paint(
  ...rects: (readonly [x0: number, y0: number, x1: number, y1: number, colour: Colour])[]
): Pixels {
  const data = new Uint8ClampedArray(W * H * 4).fill(255);
  for (const [x0, y0, x1, y1, colour] of rects) {
    for (let y = y0; y < y1; y++) {
      for (let x = x0; x < x1; x++) data.set(colour, (y * W + x) * 4);
    }
  }
  return { data, width: W, height: H };
}

/** Two colours side by side: a drawing, not a flat ground. */
const drawing = (x0: number, y0: number, x1: number, y1: number) => {
  const middle = Math.round((x0 + x1) / 2);
  return [
    [x0, y0, middle, y1, TEAL],
    [middle, y0, x1, y1, INK],
  ] as const;
};

const page = (...blocks: ParagraphBlock[]): PageText => ({
  frame: { ...FRAME, rotation: 0 },
  blocks,
});

const read = (blocks: ParagraphBlock[], pixels = paint(), around: PageText[] = []): ArticlePage =>
  articlePage({ page: page(...blocks), around, pixels });

/** A piece in short: `h2 Membership`, `p Membership grew`, `li 3. Deposit`, `picture figure`. */
function short(piece: ArticlePiece): string {
  if (piece.kind === 'picture') return `picture ${piece.shows}`;
  const text = plainText(piece.runs).slice(0, 24);
  if (piece.kind === 'heading') return `h${piece.level} ${text}`;
  if (piece.kind === 'item') return ['li', piece.marker, text].filter(Boolean).join(' ');
  return `${piece.small ? 'small' : 'p'} ${text}`;
}
const shorts = (article: ArticlePage) => article.pieces.map(short);

/** The set paragraph most tests need so the page is one of running text. */
const prose = (top: number, x = 60, width = 480) => block(x, top, `${PROSE} ${PROSE}`, { width });
const SET = 'p The members of the club ';

describe('what is running text', () => {
  it('takes the size most characters have, on the pages around too, as the body', () => {
    const large = block(60, 60, PROSE, { size: 14 });
    expect(read([large]).body).toBe(14);
    expect(read([large], paint(), [page(prose(60), prose(90))]).body).toBe(10);
  });

  it('leaves out running heads and page numbers, but not on a document of two pages', () => {
    const lines = (n: number) => [
      block(60, 30, `Annual report ${n}`),
      prose(200),
      block(500, 760, `${n}`, { width: 10 }),
    ];
    const around = [page(...lines(1)), page(...lines(3))];
    expect(shorts(read(lines(2), paint(), around))).toEqual([SET]);
    expect(shorts(read(lines(2), paint(), around.slice(0, 1)))).toEqual([
      'p Annual report 2',
      SET,
      'p 2',
    ]);
  });

  it('keeps a number in the head band when other text stands between it and the edge', () => {
    const lines = [block(60, 20, 'A title of this page alone'), block(60, 60, '214'), prose(200)];
    const others = [page(block(60, 60, '188'), prose(200)), page(block(60, 60, '190'), prose(200))];
    expect(shorts(read(lines, paint(), others))).toEqual([
      'p A title of this page alo',
      'p 214',
      SET,
    ]);
  });

  it('keeps a number at the foot of the page that has a label beside it', () => {
    const label = block(60, 700, 'Total to pay in pounds', { width: 120 });
    const others = [page(prose(60), prose(201)), page(prose(60), prose(202))];
    const total = [prose(60), prose(200), label, block(400, 700, '1250', { width: 30 })];
    expect(shorts(read(total, paint(), others))).toEqual([SET, SET, 'picture table']);
  });

  it('leaves out a page number beside a running foot', () => {
    const lines = (n: number) => [
      prose(60),
      block(60, 760, 'Annual report', { width: 80 }),
      block(500, 760, `${n}`, { width: 10 }),
    ];
    const around = [page(...lines(1)), page(...lines(3))];
    expect(shorts(read(lines(2), paint(), around))).toEqual([SET]);
  });

  it('keeps large headings that differ only by their number, not one that repeats', () => {
    const chapter = (title: string) => [
      block(60, 60, title, { kind: 'heading', size: 22 }),
      prose(200),
    ];
    const around = [page(...chapter('Chapter 1')), page(...chapter('Chapter 3'))];
    expect(shorts(read(chapter('Chapter 2'), paint(), around))).toEqual(['h1 Chapter 2', SET]);
    expect(shorts(read(chapter('Chapter 3'), paint(), around))).toEqual([SET]);
  });

  it('keeps the line right over a title that numbers it, not the running head above', () => {
    const lines = (n: number) => [
      block(60, 30, `Annual report, part ${n}`),
      block(60, 80, `SECTION ${n}`, { size: 8 }),
      block(60, 92, ['Foreword', 'Members', 'Boats'][n] ?? '', { kind: 'heading', size: 22 }),
      prose(200),
    ];
    const around = [page(...lines(0)), page(...lines(2))];
    expect(shorts(read(lines(1), paint(), around))).toEqual(['small SECTION 1', 'h1 Members', SET]);
  });
});

describe('what becomes a picture', () => {
  it('keeps what is drawn as a picture between its paragraphs, letters and all', () => {
    const label = block(110, 160, 'Jan', { size: 7, width: 12 });
    const article = read([prose(60), label, prose(400)], paint(...drawing(100, 150, 400, 350)));
    expect(shorts(article)).toEqual([SET, 'picture figure', SET]);
    const picture = article.pieces[1];
    expect(picture).toMatchObject({ letters: 7, box: { left: 96, top: 146, width: 308 } });
  });

  it('takes in the axis labels beside a chart and the rule along it', () => {
    const article = read(
      [prose(60), block(80, 200, '250', { size: 7, width: 12 }), prose(400)],
      paint(...drawing(100, 150, 400, 330), [100, 134, 400, 135, PALE]),
    );
    expect(shorts(article)).toEqual([SET, 'picture figure', SET]);
    expect(article.pieces[1]).toMatchObject({ box: { left: 76, top: 130 } });
  });

  it('takes rules, small marks and grounds behind text for no picture', () => {
    const article = read(
      [block(60, 60, 'A title', { kind: 'heading', size: 20 }), prose(200)],
      paint([60, 90, 120, 94, TEAL], [500, 60, 512, 72, INK], [50, 180, 560, 240, PALE]),
    );
    expect(shorts(article)).toEqual(['h1 A title', SET]);
  });

  it('takes a thin frame around running text for no picture', () => {
    const frame = [
      [40, 100, 560, 101, INK],
      [40, 299, 560, 300, INK],
      [40, 100, 41, 300, INK],
      [559, 100, 560, 300, INK],
    ] as const;
    expect(shorts(read([prose(60), prose(150)], paint(...frame)))).toEqual([SET, SET]);
  });

  it('joins the cells of a table into one, with its lines', () => {
    const cells = [150, 170, 190].flatMap((top) =>
      [60, 200, 340].map((x) => block(x, top, 'Day 06:12', { kind: 'cell', width: 60 })),
    );
    const article = read([prose(60), ...cells, prose(300)], paint([60, 206, 500, 207, INK]));
    expect(shorts(article)).toEqual([SET, 'picture table', SET]);
    expect(article.pieces[1]).toMatchObject({ box: { width: 448 }, letters: 10 });
  });

  it('gives a row to the table it ends, not to the drawing below, and cuts no line beside it', () => {
    const rows = [160, 175, 190, 205].flatMap((top) =>
      [60, 170].map((x) => block(x, top, 'Day 06:12', { kind: 'cell', size: 8, width: 40 })),
    );
    // One line of a dozen: a cut through it is a small part of the paragraph.
    const long = block(260, 66, '', {
      width: 220,
      lines: Array.from({ length: 12 }, () => [['The members of the club gather in the shed']]),
    });
    const article = read(
      [prose(30), ...rows, long, prose(500)],
      paint(...drawing(60, 230, 540, 400), [60, 217, 210, 218, INK]),
    );
    expect(shorts(article)).toEqual([SET, 'picture table', SET, 'picture figure', SET]);
    const [table, figure] = article.pieces.flatMap((p) => (p.kind === 'picture' ? [p.box] : []));
    expect(table).toMatchObject({ top: 156, height: 66 });
    expect(figure).toMatchObject({ top: 226 });
  });

  it('leaves out the stroke of a pen in the margin, where nothing is written', () => {
    const stroke = Array.from({ length: 80 }, (_, i) => {
      const x = 560 + Math.round(i / 5);
      return [x, 100 + i, x + 1, 101 + i, TEAL] as const;
    });
    expect(shorts(read([prose(60), prose(300)], paint(...stroke)))).toEqual([SET, SET]);
    // A drawing there that is more than a stroke stays.
    const sign = paint(...drawing(560, 100, 590, 130));
    expect(shorts(read([prose(60), prose(300)], sign))).toEqual([SET, SET, 'picture figure']);
  });

  it('takes no letters of a running head into the air around a picture', () => {
    const lines = [prose(60), block(60, 760, 'The club, 2024', { width: 80 }), prose(300)];
    const around = [page(...lines), page(...lines)];
    const article = read(lines, paint(...drawing(60, 600, 300, 757)), around);
    expect(article.pieces.at(-1)).toMatchObject({ box: { top: 596, height: 163 } });
  });

  it('takes lines side by side in one column for a row, and not lines of two columns', () => {
    const row = [
      block(60, 200, 'Hire fee', { width: 50 }),
      block(300, 200, 'Three hundred pounds', { width: 120 }),
    ];
    expect(shorts(read([prose(60), ...row, prose(300)]))).toEqual([SET, 'picture table', SET]);

    const column = (x: number) => [
      prose(60, x, 220),
      block(x, 200, 'A short line', { width: 80 }),
      prose(240, x, 220),
    ];
    const lines = [SET, 'p A short line', SET];
    expect(shorts(read([...column(60), ...column(320)]))).toEqual([...lines, ...lines]);
  });

  it('takes a line with a gap wider than two letters inside for a row', () => {
    const gap = block(60, 200, '', {
      width: 400,
      lines: [
        [
          ['The hire of the room for one whole evening', { at: 60 }],
          ['three hundred', { at: 320 }],
        ],
      ],
    });
    expect(shorts(read([prose(60), gap, prose(300), prose(340)]))).toEqual([
      SET,
      'picture figure',
      SET,
      SET,
    ]);
  });

  it('keeps code, formulas, turned text and drawn letters as they stand', () => {
    const doubts: readonly [Made, string][] = [
      [{ lines: [[[PROSE, { mono: true }]]] }, 'picture code'],
      [{ lines: [[['x = y + z', { font: 'ABCDEF+CMMI10' }]]] }, 'picture figure'],
      [{ direction: { x: 0, y: 1 } }, 'picture figure'],
      [{ refusal: 'type3' }, 'picture figure'],
    ];
    for (const [made, picture] of doubts) {
      const blocks = [prose(60), prose(100), block(60, 200, PROSE, made), prose(300)];
      expect(shorts(read(blocks))).toEqual([SET, SET, picture, SET]);
    }
  });

  it('keeps a box to tick and its line together, as a picture', () => {
    const box = [
      [60, 200, 72, 201, INK],
      [60, 211, 72, 212, INK],
      [60, 200, 61, 212, INK],
      [71, 200, 72, 212, INK],
    ] as const;
    const article = read(
      [prose(60), block(80, 201, 'Use of the kitchen'), prose(300)],
      paint(...box),
    );
    expect(shorts(article)).toEqual([SET, 'picture table', SET]);
    expect(article.pieces[1]).toMatchObject({ box: { left: 56 } });
  });

  it('puts a drawing at the head of the second column after the first', () => {
    const title = block(60, 60, 'A title over both', { kind: 'heading', size: 20, width: 480 });
    const blocks = [title, prose(120, 60, 220), prose(400, 60, 220), prose(400, 320, 220)];
    expect(shorts(read(blocks, paint(...drawing(320, 120, 540, 300))))).toEqual([
      'h1 A title over both',
      SET,
      SET,
      'picture figure',
      SET,
    ]);
  });
});

describe('when the page is one whole picture', () => {
  const whole = ['picture whole'];

  it('when a drawing cuts through running text', () => {
    const cut = paint(...drawing(300, 40, 580, 100));
    expect(shorts(read([prose(60), prose(300)], cut))).toEqual(whole);
  });

  it('when most of it is drawn, or most letters stand in pictures', () => {
    // In many colours, so the paper is still the page's commonest one.
    const large = paint(
      ...Array.from({ length: 10 }, (_, i) => {
        return [5 + i * 59, 100, 64 + i * 59, 790, [i * 24, 90, 200 - i * 15]] as const;
      }),
    );
    expect(shorts(read([prose(40)], large))).toEqual(whole);
    const cells = [200, 220, 240, 260].map((top) => block(60, top, PROSE, { kind: 'cell' }));
    expect(shorts(read([block(60, 60, PROSE), ...cells]))).toEqual(whole);
  });

  it('when it has no running text and something is drawn; a few lines alone stay text', () => {
    const lines = [block(60, 60, 'The end'), block(60, 90, 'of the story')];
    expect(shorts(read(lines, paint([60, 200, 300, 202, INK])))).toEqual(whole);
    expect(shorts(read(lines))).toEqual(['p The end', 'p of the story']);
  });

  it('when it has no letters of its own: a scan; and nothing at all on a blank page', () => {
    const scan = paint(...drawing(50, 50, 550, 400));
    expect(read([], scan)).toMatchObject({ scan: true, pieces: [{ shows: 'whole' }] });
    const hidden = block(60, 60, PROSE, { refusal: 'invisible' });
    expect(read([hidden], scan)).toMatchObject({
      scan: true,
      pieces: [{ shows: 'whole' }, { kind: 'paragraph', runs: [{ text: PROSE }] }],
    });
    const unread = block(60, 60, '\ue000'.repeat(40), { refusal: 'invisible' });
    expect(read([unread], scan)).toMatchObject({ scan: true, pieces: [{ shows: 'whole' }] });
    expect(read([])).toMatchObject({ scan: false, pieces: [] });
  });

  it('when its order or its letters are not proven: right to left, private letters', () => {
    const line = (text: string) => block(60, 60, text.repeat(12), { width: 480 });
    expect(shorts(read([line('مرحبا بكم ')]))).toEqual(whole);
    expect(shorts(read([line('\ue001\ue002bc ')]))).toEqual(whole);
  });
});

describe('the pieces of text', () => {
  it('gives headings their level by size, a tag first, and small lines none', () => {
    const heading = (top: number, size: number, tag?: string) =>
      block(60, top, 'Membership', { kind: 'heading', size, ...(tag ? { tag } : {}) });
    const article = read([
      heading(20, 24),
      heading(60, 14),
      heading(90, 10),
      heading(110, 8),
      heading(130, 10, 'H2'),
      prose(200),
    ]);
    expect(shorts(article)).toEqual([
      'h1 Membership',
      'h2 Membership',
      'h3 Membership',
      'small Membership',
      'h2 Membership',
      SET,
    ]);
  });

  it('sets captions and footnotes small', () => {
    const note = block(60, 300, PROSE, { size: 8 });
    expect(read([prose(60), note]).pieces.at(-1)).toMatchObject({ small: true, size: 8 });
  });

  it('takes the bullet off an item, drawn or written, and keeps its number', () => {
    const item = (top: number, marker: string) =>
      block(80, top, `${marker} Bring the copy`, { kind: 'list-item', marker });
    const drawn = block(80, 200, 'Two wins at the regatta');
    const article = read(
      [prose(60), item(120, '•'), item(140, '2.'), drawn],
      paint([66, 204, 70, 208, INK]),
    );
    expect(shorts(article)).toEqual([
      SET,
      'li Bring the copy',
      'li 2. Bring the copy',
      'li Two wins at the regatta',
    ]);
  });

  it('reads a bold numbered line before a paragraph as a heading, a bold list as a list', () => {
    const line = (top: number) =>
      block(60, top, '1. Introduction', { kind: 'list-item', marker: '1.', bold: true });
    expect(shorts(read([line(60), prose(80)]))).toEqual(['h3 1. Introduction', SET]);
    expect(shorts(read([line(60), line(80), prose(100)]))).toEqual([
      'li 1. Introduction',
      'li 1. Introduction',
      SET,
    ]);
  });

  it('keeps a bold line with a bullet an item, however alone it stands', () => {
    const line = block(60, 100, '• Boat fees', { kind: 'list-item', marker: '•', bold: true });
    expect(shorts(read([prose(60), line, prose(140)]))).toEqual([SET, 'li Boat fees', SET]);
  });

  it('says raised, lowered and bold where they stand, and never drops a word for them', () => {
    const styled = block(60, 60, '', {
      width: 480,
      lines: [
        [
          ['The area n'],
          ['2', { size: 6, up: 4 }],
          [' of H'],
          ['2', { size: 6, up: -2 }],
          ['O in the long shed of the '],
          ['club', { bold: true }],
        ],
      ],
    });
    expect(read([styled]).pieces[0]).toMatchObject({
      runs: [
        { text: 'The area n' },
        { text: '2 ', shift: 'raised' },
        { text: 'of H' },
        { text: '2', shift: 'lowered' },
        { text: 'O in the long shed of the ' },
        { text: 'club', bold: true },
      ],
    });
    // The lines do not spell the block's text: the text wins, plain.
    expect(read([{ ...styled, text: PROSE }]).pieces[0]).toMatchObject({ runs: [{ text: PROSE }] });
  });
});

describe('a paragraph cut in two', () => {
  const open = 'The members of the club gather in the long shed every autumn and then they';
  const rest = 'sort the pears that the wind left in the grass of the orchard.';

  it('goes on in the next column, past the picture and its caption at the head of it', () => {
    const caption = block(320, 210, 'Figure 1. The shed, seen from the orchard in May.');
    const blocks = [
      prose(60, 60, 220),
      block(60, 400, open, { width: 220 }),
      caption,
      block(320, 300, rest, { width: 220 }),
    ];
    const article = read(blocks, paint(...drawing(320, 60, 540, 200)));
    expect(shorts(article)).toEqual([SET, SET, 'picture figure', 'p Figure 1. The shed, seen']);
    const second = article.pieces[1];
    expect(second?.kind === 'paragraph' && plainText(second.runs)).toBe(`${open} ${rest}`);
  });

  it('stays apart from what a formula divides it from', () => {
    const formula = block(60, 90, 'a = b', { lines: [[['a = b', { font: 'CMMI10' }]]] });
    const article = read([block(60, 60, open), formula, block(60, 120, rest)]);
    expect(shorts(article)).toEqual([SET, 'picture figure', 'p sort the pears that the ']);
  });

  const column = { width: 220 };
  const formula = (x: number, top: number) =>
    block(x, top, 'a = b', { width: 60, lines: [[['a = b', { font: 'CMMI10' }]]] });

  it.each([
    'where a is the mean weight of a pear in the shed, and we note:',
    'The mean weight of a pear in the shed is a, as we found before.',
  ])('is not taken up again in the next column past a formula and "%s"', (after) => {
    const next = 'if the sum is larger than the harvest itself, the count is wrong.';
    const article = read([
      block(60, 60, PROSE, column),
      block(60, 300, open, column),
      formula(60, 340),
      block(60, 380, after, column),
      block(320, 60, next, column),
      block(320, 300, PROSE, column),
    ]);
    expect(shorts(article)).toEqual([
      SET,
      SET,
      'picture figure',
      `p ${after.slice(0, 24)}`,
      'p if the sum is larger tha',
      SET,
    ]);
  });

  it('does not run past a formula at the head of the next column or page', () => {
    const where = 'where a is the mean weight of a pear in the shed.';
    const left = [block(60, 60, PROSE, column), block(60, 700, open, column)];
    const right = [
      formula(320, 60),
      block(320, 100, where, column),
      block(320, 300, PROSE, column),
    ];
    const set = ['picture figure', 'p where a is the mean weig', SET];
    expect(shorts(read([...left, ...right]))).toEqual([SET, SET, ...set]);
    const [first, second] = [read(left), read(right)];
    expect(joinPages(first, second)).toEqual([first, second]);
  });

  it('goes on in the text below a picture when that starts in the middle of a sentence', () => {
    const article = read(
      [
        block(60, 90, open, column),
        block(60, 300, rest, column),
        block(320, 60, 'if the bell rings, they go home at once.', column),
        block(320, 300, PROSE, column),
      ],
      paint(...drawing(60, 120, 280, 280)),
    );
    expect(shorts(article)).toEqual([
      SET,
      'picture figure',
      'p sort the pears that the ',
      'p if the bell rings, they ',
      SET,
    ]);
  });

  it('goes on over the page below the table at the head of it, past its caption', () => {
    const cells = [60, 80, 100].flatMap((top) =>
      [60, 200, 340].map((x) => block(x, top, 'Day 06:12', { kind: 'cell', width: 60 })),
    );
    const row = (top: number) =>
      block(60, top, '', {
        width: 400,
        lines: [
          [
            ['The hire of the room for one evening', { at: 60 }],
            ['three hundred', { at: 320 }],
          ],
        ],
      });
    const first = read([prose(60), block(60, 700, open)]);
    const caption = block(60, 130, 'Table 1. The tides at the shed in the month of May.');
    for (const [table, between] of [
      [cells, []],
      [cells, [caption]],
      [[row(90), row(110)], []],
    ] as const) {
      const second = read([...table, ...between, block(60, 160, rest), prose(300)]);
      const [a, b] = joinPages(first, second);
      const last = a.pieces.at(-1);
      expect(last?.kind === 'paragraph' && plainText(last.runs)).toBe(`${open} ${rest}`);
      expect(shorts(b)).toEqual([
        table === cells ? 'picture table' : 'picture figure',
        ...between.map(() => 'p Table 1. The tides at th'),
        SET,
      ]);
    }
  });

  it('goes on over the page, a word cut by a hyphen too', () => {
    const first = read([prose(60), block(60, 700, `${open} care-`)]);
    const second = read([block(60, 60, `fully ${rest}`), prose(100)]);
    const [a, b] = joinPages(first, second);
    const last = a.pieces.at(-1);
    expect(last?.kind === 'paragraph' && plainText(last.runs)).toBe(`${open} carefully ${rest}`);
    expect(shorts(b)).toEqual([SET]);

    const ended = read([prose(60)]);
    expect(joinPages(ended, second)).toEqual([ended, second]);
  });
});
