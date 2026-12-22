/**
 * What the corrector has marked (DSN-136). Every mistake of the proof is found already, in one
 * hand, and left for the reader to carry out; the mark is a pen's, so it goes with the eraser or
 * with Delete once the page is right. One note is one annotation. A dashed line stands where a
 * thing is to be: the ring, the arrow, the skull. The hand is the only red pen in the book, so
 * nothing else on a page may be mistaken for it.
 */
import type { Locale } from './copy.ts';
import type { Pt } from './engrave.ts';
import * as pen from './hand.ts';
import { type Stroke, turned, write } from './hand.ts';
import { H, W, hex } from './kit.ts';

export const PEN = hex('#D2210F');
export const MARKER = hex('#FFE14D');
/** One pen, pt: a large gesture is a faster one, never a thicker. */
export const NIB = 2;
/** One note: its strokes, taken away together. */
export type Note = readonly Stroke[];

const WORDS = {
  en: {
    letter: 'r',
    press: ['print when', 'corrected'],
    ring: 'ring!',
    back: 'and back!',
    sea: 'which sea?',
    word: 'D or d',
    else: 'where else?',
    first: '4 first!',
    here: 'here',
    bold: 'bold, red',
    up: 'wrong way up!',
    island: 'no such island',
    stray: 'not ours!',
    left: 'one to the left',
    you: 'you',
  },
  tr: {
    letter: '',
    press: ['düzeltilince', 'basılacak'],
    ring: 'halka!',
    back: 'altta geri!',
    sea: 'hangi deniz?',
    word: 'D or d',
    else: 'başka nerede?',
    first: 'önce 4!',
    here: 'buraya',
    bold: 'kalın, kırmızı',
    up: 'ters bağlanmış!',
    island: 'böyle bir ada yok',
    stray: 'bizim değil!',
    left: 'bir sola',
    you: 'siz',
  },
} as const;

const draw = (points: readonly Pt[], thrown?: number): Stroke => pen.draw(points, NIB, thrown);
const dashes = (points: readonly Pt[], on: number, off: number): Stroke[] =>
  pen.dashes(points, NIB, on, off);
const head = (tip: Pt, way: number, size: number): Stroke => pen.head(tip, way, size, NIB);

/** Words and lines of one note. */
class Page {
  readonly notes: Note[] = [];
  readonly say: (typeof WORDS)[Locale];
  private seed: number;
  constructor(locale: Locale, seed: number) {
    this.say = WORDS[locale];
    this.seed = seed * 101;
  }
  words(text: string, x: number, y: number, size: number, rise = 0.04): Stroke[] {
    return write(text, x, y, { size, nib: NIB, seed: ++this.seed, rise }).strokes;
  }
  /** How far the hand gets with `text`. */
  long(text: string, size: number): number {
    return write(text, 0, 0, { size, nib: NIB, seed: 1 }).end;
  }
  note(...strokes: readonly (Stroke | readonly Stroke[])[]): void {
    this.notes.push(strokes.flat());
  }
}

/** The caret and the letter that is missing; or two letters that change places. */
export function coverMarks(
  locale: Locale,
  at: { readonly caret: Pt; readonly swap: readonly Pt[]; readonly stamp: Pt },
): Note[] {
  const p = new Page(locale, 1);
  if (locale === 'en') {
    const [x, y] = at.caret;
    p.note(
      draw(
        [
          [x - 16, y + 33],
          [x - 7, y + 19],
          [x + 1, y + 6],
        ],
        0.1,
      ),
      draw([
        [x + 1, y + 6],
        [x + 8, y + 19],
        [x + 19, y + 34],
      ]),
      p.words(p.say.letter, x - 18, y - 92, 32, 0.02),
    );
  } else p.note(draw(at.swap, 0.12));
  const [x, y] = at.stamp;
  const [one, two] = p.say.press;
  const size = 15;
  const end = x + 20 + p.long(two, size);
  p.note(
    p.words(one, x, y, size, 0.07),
    p.words(two, x + 14, y + 29, size, 0.07),
    draw(
      [
        [x + 6, y + 42],
        [(x + end) / 2, y + 37],
        [end + 10, y + 27],
        [end - 26, y + 38],
        [x + 48, y + 47],
      ],
      0.5,
    ),
  );
  return p.notes;
}

/** The ring Huygens saw, where his globe waits for it. */
export function saturnMarks(locale: Locale, [x, y]: Pt): Note[] {
  const p = new Page(locale, 2);
  const lean = -0.2;
  const ring = Array.from({ length: 25 }, (_, i): Pt => {
    const a = -0.5 + (i / 24) * Math.PI * 1.93;
    const [u, v] = [38 * Math.cos(a), 10.5 * Math.sin(a)];
    return [
      x + u * Math.cos(lean) - v * Math.sin(lean),
      y + u * Math.sin(lean) + v * Math.cos(lean),
    ];
  });
  p.note(dashes(ring, 8, 4.4), p.words(p.say.ring, x + 11, y - 25, 10, 0.12));
  return p.notes;
}

export function straitMarks(locale: Locale): Note[] {
  const p = new Page(locale, 3);
  // The sea at the foot of the map has no name.
  p.note(
    p.words(p.say.sea, 224, 450, 11, 0.03),
    draw(
      [
        [218, 446],
        [203, 447],
        [191, 438],
        [187, 419],
      ],
      0.2,
    ),
    head([187, 418], -Math.PI / 2 - 0.1, 7),
  );
  // The lower water runs the other way.
  p.note(
    dashes(
      [
        [196, 703],
        [268, 713],
        [340, 707],
        [424, 703],
      ],
      19,
      8,
    ),
    head([432, 702.5], -0.06, 11),
    p.words(p.say.back, 318, 764, 12, 0.05),
    draw(
      [
        [366, 744],
        [369, 732],
        [362, 717],
      ],
      0.4,
    ),
  );
  return p.notes;
}

/** The word that is none, wherever it stands; and the leaf that belongs before this one. */
export function dordMarks(
  locale: Locale,
  at: { readonly word: readonly [x: number, y: number, w: number]; readonly under: number },
): Note[] {
  const p = new Page(locale, 4);
  const [x, y, w] = at.word;
  p.note(
    draw([
      [x + w + 6, y - 4.6],
      [x + w * 0.5, y - 3.6],
      [x - 6, y - 1.8],
    ]),
    draw([
      [x - 6, y - 1.8],
      [x - 13, y + 5],
      [x - 6, y + 19],
      [x + 24, y + 22],
      [x + 62, y + 20],
    ]),
    p.words(p.say.word, x + 67, y + 26, 10, 0.04),
  );
  const ex = 222;
  p.note(
    p.words(p.say.else, ex, at.under + 40, 11.5, 0.05),
    draw(
      [
        [ex + 4, at.under + 48],
        [ex + 50, at.under + 45],
        [ex + 104, at.under + 39],
      ],
      0.5,
    ),
  );
  const fx = 532 - p.long(p.say.first, 13);
  p.note(
    p.words(p.say.first, fx, 834, 13, 0.03),
    draw(
      [
        [566, H - 1],
        [574, 800],
        [575, 740],
        [569, 672],
      ],
      0.1,
    ),
    head([568.6, 669], -Math.PI / 2 - 0.07, 13),
  );
  return p.notes;
}

export function fossilMarks(locale: Locale, skull: readonly [Pt, Pt], bold: Pt): Note[] {
  const p = new Page(locale, 5);
  // The other half of the arrow on the leaf bound before this one.
  p.note(
    draw(
      [
        [557, 104],
        [572, 88],
        [576, 48],
        [566, 1],
      ],
      0.05,
    ),
  );
  const [[ax, ay], [bx, by]] = skull;
  // Where the head belongs, as large as it belongs.
  const face: Pt[] = [
    [66, 10],
    [54, 3],
    [40, 3],
    [24, 9],
    [6, 19],
    [1, 24],
    [8, 30],
    [28, 33],
    [48, 32],
    [58, 25],
    [68, 19],
  ];
  const wx = 234;
  p.note(
    draw(
      [
        [ax + 6, ay + 17],
        [ax + 40, ay + 30],
        [(ax + bx) / 2 + 6, ay + 30],
        [bx - 12, by + 25],
      ],
      0.15,
    ),
    head([bx - 9, by + 24], -0.2, 10),
    p.words(p.say.here, wx, ay + 22, 12, 0.04),
    dashes(
      face.map(([x, y]): Pt => [bx + x, by + y]),
      7.5,
      4.2,
    ),
  );
  const [x, y] = bold;
  p.note(
    draw(
      Array.from({ length: 15 }, (_, i): Pt => [x + i * 4.4, y + (i % 2 ? 1.9 : -1.9) - i * 0.06]),
      0.2,
    ),
    p.words(p.say.bold, x + (locale === 'en' ? 27 : 11), y + 24, locale === 'en' ? 10 : 9, 0.05),
  );
  return p.notes;
}

/** The leaf is bound upside down, and one of its islands is none. */
export function coralMarks(locale: Locale, [x, y]: Pt): Note[] {
  const p = new Page(locale, 6);
  p.note(
    draw(
      [
        [x + 16, y - 15],
        [x + 2, y - 24],
        [x - 15, y - 12],
        [x - 17, y + 10],
        [x - 3, y + 23],
        [x + 15, y + 14],
        [x + 20, y - 6],
        [x + 8, y - 24],
        [x - 6, y - 25],
      ],
      0.2,
    ),
    draw([
      [x + 22, y + 2],
      [x + 34, y + 7],
      [x + 46, y + 7],
    ]),
    p.words(p.say.island, x + 52, y + 13, 14, 0.03),
  );
  // Read with the leaf as it is bound.
  const wide = 232;
  const size = wide / p.long(p.say.up, 1);
  const [mx, my] = [216, 132];
  const [cx, cy] = [496, 108];
  // Half a turn and a little over, about where the hand would take hold of the leaf.
  const swing = Array.from({ length: 13 }, (_, i): Pt => {
    const a = 2.5 + (i / 12) * 4.3;
    return [cx + (30 - i * 0.2) * Math.cos(a), cy + (27 - i * 0.2) * Math.sin(a)];
  });
  const tip = swing.at(-1) as Pt;
  p.note(
    turned(
      [...p.words(p.say.up, mx, my, size, 0.04), draw(swing, 0.1), head(tip, 2.05, 13)],
      [W / 2, H / 2],
    ),
  );
  return p.notes;
}

/** A leaf of another book: struck through from corner to corner. */
export function strayMarks(locale: Locale): Note[] {
  const p = new Page(locale, 7);
  p.note(
    locale === 'en'
      ? p.words(p.say.stray, 338, 176, 33, 0.1)
      : p.words(p.say.stray, 344, 194, 26, 0.1),
    draw(
      [
        [522, 212],
        [380, 330],
        [214, 548],
        [101, 690],
      ],
      0.2,
    ),
  );
  return p.notes;
}

export function slipMarks(
  locale: Locale,
  at: { readonly tick: Pt; readonly signs: readonly [Pt, Pt]; readonly line: Pt },
): Note[] {
  const p = new Page(locale, 8);
  const [tx, ty] = at.tick;
  // The shell stays as it is printed; that much is done.
  p.note(
    draw(
      [
        [tx - 5, ty - 1],
        [tx - 2, ty + 5],
        [tx, ty + 6],
        [tx + 5, ty - 6],
        [tx + 14, ty - 18],
      ],
      0.2,
    ),
  );
  const [[ax], [bx, by]] = at.signs;
  // No ring round them: whoever draws the lasso along it would take hold of the ring instead.
  p.note(
    draw(
      [
        [bx - 14, by + 21],
        [(ax + bx) / 2 + 20, by + 24],
        [ax + 20, by + 22],
        [ax - 38, by + 23],
      ],
      0.1,
    ),
    head([ax - 41, by + 23], Math.PI - 0.03, 11),
    p.words(p.say.left, ax + 18, by + 45, 12, 0.03),
  );
  const [lx, ly] = at.line;
  p.note(
    draw([
      [lx, ly - 11],
      [lx + 6, ly - 4],
      [lx + 12, ly + 1],
    ]),
    draw([
      [lx + 12, ly - 12],
      [lx + 5, ly - 5],
      [lx, ly + 2],
    ]),
    p.words(p.say.you, lx + 21, ly - 7, 12, 0.06),
  );
  return p.notes;
}
