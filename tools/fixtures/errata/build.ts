/**
 * The app's sample (DSN-136): "Errata / Yanlış Doğru Cetveli", five famous mistakes on A4, each
 * page printed with its mistake still in it, and marked by the proofreader who had it first: his
 * red pen (`marks.ts`, in the hand of `hand.ts`) asks for the correction and leaves it undone. The
 * marks are the app's own ink, one annotation a note, so each is taken away when it is dealt with.
 *
 *   pnpm --filter @pdf-editor/fixtures-tool errata           # (re)write apps/recto/public/sample
 *   pnpm --filter @pdf-editor/fixtures-tool errata --check   # rebuild in memory, compare
 *
 * The drawings are worked out here (`art/`), from the ground in `data/` (`prepare.ts`,
 * SOURCES.md); a rebuild is byte-identical.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  type PDFDocument,
  PDFHexString,
  type PDFImage,
  PDFName,
  type PDFPage,
  degrees,
} from '@cantoo/pdf-lib';
import { newDoc, save } from '../lib/build.ts';
import { REPO_ROOT, withDeterministicRandom } from '../lib/common.ts';
import { coral, depthAt, islandShore, onCoral } from './art/coral.ts';
import { dorado, dormer, dory, doric } from './art/cuts.ts';
import { type Yolk, halfEgg, wholeEgg } from './art/egg.ts';
import { curve, skeleton } from './art/fossil.ts';
import { circle, field, globeCut, saturn } from './art/saturn.ts';
import { arrow, meeting, section, sectionAt } from './art/section.ts';
import { shell } from './art/shell.ts';
import { STRAIT, onStrait, strait } from './art/strait.ts';
import { COPY, type Copy, type Locale } from './copy.ts';
import { Plate, type Pt, chance, mix } from './engrave.ts';
import {
  type Faces,
  H,
  INK,
  LEFT,
  RED,
  RIGHT,
  type Rgb,
  SOFT,
  Sheet,
  type Style,
  W,
  WHITE,
  col,
  embedFaces,
  hex,
  span,
  writeStructure,
} from './kit.ts';
import { type Stroke, draw } from './hand.ts';
import {
  MARKER,
  NIB,
  type Note,
  PEN,
  coralMarks,
  coverMarks,
  dordMarks,
  fossilMarks,
  saturnMarks,
  slipMarks,
  straitMarks,
  strayMarks,
} from './marks.ts';
import { SKULL, skullPicture } from './skull.ts';
import { STAMP, stampPicture } from './stamp.ts';

export const LOCALES: readonly Locale[] = ['en', 'tr'];
export const SAMPLE_DIR = join(REPO_ROOT, 'apps', 'recto', 'public', 'sample');
/** Each file is fetched when it is first opened, and kept for offline use. */
export const MAX_BYTES = 1700 * 1024;
/**
 * As they are bound: page 5 before page 4, page 6 upside down, and before the slip a leaf that
 * belongs to another book. The slip knows of the first alone; the pen has found them all.
 */
export const PAGES = [
  'cover',
  'saturn',
  'strait',
  'dord',
  'fossil',
  'coral',
  'stray',
  'slip',
] as const;
export type PageId = (typeof PAGES)[number];
const FOLIO: Record<PageId, string> = {
  cover: '',
  saturn: '2',
  strait: '3',
  fossil: '4',
  dord: '5',
  coral: '6',
  stray: '112',
  slip: '7',
};

const BODY: Style = { face: 'text', size: 9.8, leading: 13.2, color: INK };
const HEAD: Style = { face: 'display', size: 45, leading: 45, color: INK };
const DECK: Style = { face: 'displayItalic', size: 17, leading: 20.5, color: INK };
const NOTE: Style = { face: 'sans', size: 7.6, leading: 10.4, color: SOFT };
const LABEL: Style = { face: 'sansBold', size: 7.6, leading: 10.4, color: INK };
const CELL: Style = { face: 'sans', size: 8.4, leading: 12.6, color: INK };

const mark = (s: Sheet, notes: readonly Note[]): void => {
  for (const note of notes) s.pen(note, PEN, NIB);
};
const ink = (p: Plate, c: Rgb): Plate => p.color(c[0], c[1], c[2]);

/** The year at the head of a page, and at its foot the correction and the page's number. */
function furniture(s: Sheet, c: Copy, id: PageId, year: string, foot: string, on: Rgb = INK): void {
  s.text({ ...LABEL, color: on }, LEFT, 35, year);
  s.text({ ...NOTE, face: 'italic', size: 9, color: on }, RIGHT, 35, c.running, 'right');
  footer(s, c, id, foot);
}
function footer(s: Sheet, c: Copy, id: PageId, foot: string): void {
  s.rule(INK, LEFT, 792, RIGHT - LEFT, 0.5);
  const at = s.text({ ...LABEL, color: RED }, LEFT, 808, c.erratum);
  s.text({ ...BODY, face: 'italic', size: 11 }, at + 8, 808, foot);
  s.text({ ...HEAD, size: 17 }, RIGHT, 809, FOLIO[id], 'right');
}

const headSize = (s: Sheet, value: string): number =>
  Math.min(HEAD.size, Math.floor((HEAD.size * 2 * (RIGHT - LEFT + 2)) / s.width(HEAD, value)) / 2);
/** A headline on one line, made smaller where the words need it. */
function headline(s: Sheet, y: number, value: string, color: Rgb = INK): void {
  const size = headSize(s, value);
  s.block(() => s.text({ ...HEAD, size, color }, LEFT - 2, y, value), 'H2');
}

/** Two columns of a small table: what, and how much. */
function table(
  s: Sheet,
  x: number,
  y: number,
  w: number,
  title: string,
  rows: readonly (readonly [string, string])[],
  color: Rgb = INK,
): number {
  s.text({ ...LABEL, color }, x, y, title);
  let at = y + 6;
  for (const [a, b] of rows) {
    s.rule(color, x, at, w, 0.35);
    s.text({ ...CELL, color }, x, at + 10.2, a);
    s.text({ ...CELL, color }, x + w, at + 10.2, b, 'right');
    at += 14.6;
  }
  s.rule(color, x, at, w, 0.35);
  return at;
}

const COVER = hex('#D9A441');
const STAMP_INK = hex('#223A8C');
/** The page a number in a list stands for. */
const ON: Record<string, PageId> = {
  '2': 'saturn',
  '3': 'strait',
  '4': 'fossil',
  '5': 'dord',
  '5, 4': 'dord',
  '6': 'coral',
};

function cover(
  s: Sheet,
  c: Copy,
  locale: Locale,
  proof: PDFImage,
  pageOf: (id: PageId) => PDFPage,
): void {
  s.fill(COVER, 0, 0, W, H);
  const drawn = shell({
    x: 290,
    y: locale === 'en' ? 468 : 486,
    r: 194,
    hand: -1,
    spin: 3.35,
    tip: 0.56,
    lean: -0.7,
    lines: 200,
  });
  const p = new Plate();
  p.tolerance = 0.075;
  ink(p, hex('#FBF3E1')).fill(drawn.silhouette);
  ink(p, hex('#15161C'));
  drawn.draw(p);
  s.plate(p);
  const big: Style = { ...HEAD, size: locale === 'en' ? 178 : 160 };
  const y0 = locale === 'en' ? 152 : 138;
  const x0 = LEFT - (locale === 'en' ? 7 : 3);
  const [title = '', rest] = c.cover.title;
  s.block(() => s.text(big, x0, y0, title), 'H1');
  if (rest) s.text({ ...HEAD, size: 58 }, LEFT - 2, y0 + 72, rest);
  // The proof's stamp, and what the corrector wrote under it.
  const sx = 424;
  const sy = locale === 'en' ? 182 : 236;
  s.picture(proof, sx, sy, STAMP.width, STAMP.height);
  const [one, two, three] = ['Ya', 'Yal', 'Yaln'].map((t) => x0 + s.width(big, t)) as [
    number,
    number,
    number,
  ];
  mark(
    s,
    coverMarks(locale, {
      caret: [x0 + s.width(big, 'Er'), y0],
      swap: [
        [one - 5, y0 + 5],
        [one - 2, y0 + 19],
        [mix(one, two, 0.55), y0 + 23],
        [two - 1, y0 + 8],
        [two + 1, y0 - 40],
        [two + 3, y0 - 84],
        [mix(two, three, 0.45), y0 - 101],
        [three - 4, y0 - 92],
        [three + 2, y0 - 74],
      ],
      stamp: [sx + 6, sy + 97],
    }),
  );
  const list = 712;
  s.block(() =>
    c.cover.line.forEach((l, i) =>
      s.text({ ...DECK, size: 21, leading: 24 }, LEFT, list + i * 24, l),
    ),
  );
  let y = list - 9;
  for (const [year, line, page] of c.cover.list) {
    const x = col(7);
    s.rule(INK, x, y, RIGHT - x, 0.5);
    s.text({ ...CELL, face: 'sansBold' }, x, y + 12, year);
    s.text({ ...CELL, face: 'sans' }, x + 34, y + 12, line);
    s.text(CELL, RIGHT, y + 12, page, 'right');
    s.link(x, y, RIGHT - x, 17.4, pageOf(ON[page] ?? 'cover'));
    y += 17.4;
  }
  s.rule(INK, col(7), y, RIGHT - col(7), 0.5);
}

/** A line as a hand draws it through `points`. */
function curveOf(points: readonly Pt[]): Pt[] {
  const c = curve(points);
  const n = Math.max(6, Math.round(c.length / 0.9));
  return Array.from({ length: n + 1 }, (_, i) => c.point((c.length * i) / n));
}

const NIGHT = hex('#0F1826');
const CREAM = hex('#FAEFD6');

function saturnPage(s: Sheet, c: Copy, locale: Locale): void {
  const t = c.saturn;
  const low = 428;
  s.fill(NIGHT, 0, 0, W, low);
  const p = new Plate();
  p.tolerance = 0.075;
  field(p, W, low, 380, hex('#C9D3E0'));
  saturn(p, { x: 348, y: 268, r: 122, open: 0.4, lean: 0.3, pitch: 1.5 }, CREAM);
  s.plate(p);
  s.text({ ...LABEL, color: CREAM }, LEFT, 35, t.year);
  s.text({ ...NOTE, face: 'italic', size: 9, color: CREAM }, RIGHT, 35, c.running, 'right');
  headline(s, 82, t.head, CREAM);
  s.set({ ...DECK, size: 15.5, leading: 19, color: CREAM }, LEFT, 112, span(5), t.deck);

  // Six drawings of one planet, the last as its author left it to us: without his answer.
  const q = new Plate();
  q.tolerance = 0.03;
  const y = 478;
  const step = (RIGHT - LEFT) / 6;
  const at = (i: number) => LEFT + step * (i + 0.5);
  const R = 17.5;
  for (let i = 0; i < 6; i++) {
    const x = at(i);
    ink(q, INK);
    if (i === 0) {
      globeCut(q, x - 26, y, 7.5, 13);
      globeCut(q, x + 26, y, 7.5, 13);
    }
    if (i === 2)
      for (const d of [-1, 1])
        q.line(
          curveOf([
            [x + d * 13, y - 11],
            [x + d * 27, y - 11],
            [x + d * 36, y],
            [x + d * 27, y + 11],
            [x + d * 13, y + 11],
          ]),
          1.1,
        ).line(
          curveOf([
            [x + d * 16, y - 6.4],
            [x + d * 25, y - 5.6],
            [x + d * 29, y],
            [x + d * 25, y + 5.6],
            [x + d * 16, y + 6.4],
          ]),
          0.6,
        );
    if (i === 3)
      for (const d of [-1, 1])
        q.line(
          curveOf([
            [x + d * 11, y - 13],
            [x + d * 25, y - 12],
            [x + d * 37, y - 1],
            [x + d * 25, y - 5],
            [x + d * 17, y - 1],
            [x + d * 25, y + 4],
            [x + d * 37, y + 1],
            [x + d * 25, y + 12],
            [x + d * 11, y + 13],
          ]),
          0.9,
        );
    if (i === 4)
      q.line(circle(x, y, 36, 15.5, -0.1), 0.6, true).line(
        circle(x, y, 33.5, 13.4, -0.1),
        0.45,
        true,
      );
    ink(q, WHITE).fill([circle(x, y, R)]);
    ink(q, INK);
    globeCut(q, x, y, i === 3 ? 14.5 : R, 24);
    if (i === 4)
      q.line(
        Array.from({ length: 40 }, (_, k): Pt => {
          const a = (Math.PI * k) / 39;
          return [
            x + 36 * Math.cos(a) * Math.cos(-0.1) - 15.5 * Math.sin(a) * Math.sin(-0.1),
            y + 36 * Math.cos(a) * Math.sin(-0.1) + 15.5 * Math.sin(a),
          ];
        }),
        0.8,
      );
  }
  s.plate(q);
  t.figures.forEach(([who, what], i) => {
    s.text(LABEL, at(i), 519, who, 'center');
    s.text(NOTE, at(i), 529.5, what, 'center');
  });
  const top = 560;
  const [first = '', second = '', third = ''] = t.body;
  s.set(BODY, col(1), top, span(4), first);
  s.set(BODY, col(5), top, span(4), second);
  s.set(BODY, col(9), top, span(4), third);
  const tx = col(5);
  s.text(LABEL, tx, 744, t.letters);
  s.text({ ...BODY, size: 7.5 }, tx, 756, 'smaismrmilmepoetaleumibunenugttauiras');
  s.text(
    { ...BODY, face: 'italic', size: 7.5 },
    tx,
    766.5,
    'altissimum planetam tergeminum observavi',
  );
  s.text(NOTE, tx, 778, t.solved);
  s.text(NOTE, col(9), 778, t.tableNote);
  table(s, col(9), 674, span(4), t.table, t.rows);
  footer(s, c, 'saturn', t.foot);
  mark(s, saturnMarks(locale, [at(5), y]));
}

const SEA_INK = hex('#0E212B');
const SEA_BLUE = hex('#1D4A5C');

function straitPage(s: Sheet, c: Copy, locale: Locale): void {
  const t = c.strait;
  const p = new Plate();
  p.tolerance = 0.17;
  strait(p);
  // The water's way, as anyone can see it.
  ink(p, SEA_INK);
  const way = curve([
    [352, 26],
    [326, 82],
    [309, 102],
    [297, 116],
    [284, 136],
    [271, 151],
    [274, 170],
    [288, 190],
    [296, 208],
    [289, 225],
    [277, 240],
    [270, 262],
    [266, 281],
    [258, 314],
    [236, 353],
    [202, 386],
    [187, 402],
  ]);
  for (const [a, b] of [
    [0.02, 0.3],
    [0.37, 0.62],
    [0.7, 0.915],
  ] as const) {
    const pts = Array.from({ length: 24 }, (_, i) => way.point(way.length * mix(a, b, i / 23)));
    const [tip, dir] = [pts[23] as Pt, way.way(way.length * b)];
    p.swell([pts.slice(0, 22).map((q, i) => [q[0], q[1], mix(0.3, 1.9, i / 21)])]);
    const n = 3.1;
    p.fill([
      [
        [tip[0] + dir[0] * 3, tip[1] + dir[1] * 3],
        [tip[0] - dir[0] * 6 - dir[1] * n, tip[1] - dir[1] * 6 + dir[0] * n],
        [tip[0] - dir[0] * 4, tip[1] - dir[1] * 4],
        [tip[0] - dir[0] * 6 + dir[1] * n, tip[1] - dir[1] * 6 - dir[0] * n],
      ],
    ]);
  }
  const sea: Style = { face: 'italic', size: 9, leading: 12, color: SEA_BLUE, track: 1.4 };
  s.plate(p, (letter) => {
    letter(sea, 366, 17, t.blackSea);
  });
  names(s, [
    ['Rumelifeneri', 29.1095, 41.2335, -1],
    ['Anadolufeneri', 29.1525, 41.2185, 1],
    ['Sarıyer', 29.057, 41.167, -1],
    ['Beykoz', 29.092, 41.133, 1],
    ['Kandilli', 29.0585, 41.0745, 1],
    ['Rumelihisarı', 29.0555, 41.0845, -1],
    ['Üsküdar', 29.0155, 41.0265, 1],
    [t.horn, 28.9545, 41.034, -1],
  ]);
  const top = STRAIT.height;
  s.text(LABEL, LEFT, top + 21, t.year);
  s.text({ ...NOTE, face: 'italic', size: 9, color: INK }, RIGHT, top + 21, c.running, 'right');
  headline(s, top + 61, t.head);
  const y = top + 85;
  const [first = '', second = '', third = ''] = t.body;
  const small = { ...BODY, size: 9.4, leading: 12.3 };
  s.set(small, col(1), y, span(4), first);
  table(s, col(1), 580, span(4), t.facts, t.rows);
  s.set(small, col(5), y, span(4), second);
  s.set(small, col(9), y, span(4), third);
  const b = { x: LEFT, y: 664, w: RIGHT - LEFT, h: 96 } as const;
  const q = new Plate();
  q.tolerance = 0.03;
  section(q, b);
  ink(q, SEA_INK);
  for (const [a, z] of [
    [0.96, 0.8],
    [0.72, 0.56],
    [0.49, 0.33],
    [0.17, 0.04],
  ] as const) {
    const m = (meeting(a) + meeting(z)) / 4.4;
    arrow(q, sectionAt(b, a, m), sectionAt(b, z, m * 0.94), -1.2, 2.6);
  }
  s.plate(q);
  s.text(LABEL, LEFT, b.y - 6, t.south);
  s.text(LABEL, RIGHT, b.y - 6, t.north, 'right');
  s.text(NOTE, sectionAt(b, 0.275, 0)[0], b.y - 6, t.corks);
  s.text(NOTE, sectionAt(b, 0.62, 0)[0], b.y - 6, t.light);
  s.text(
    { ...NOTE, color: SEA_INK },
    sectionAt(b, 0.86, 0)[0],
    sectionAt(b, 0, 57)[1],
    t.heavy,
    'center',
  );
  s.text(NOTE, sectionAt(b, 0.435, 0)[0], b.y + b.h + 9, t.depth, 'center');
  s.text(NOTE, sectionAt(b, 0.1, 0)[0], sectionAt(b, 0, 34)[1] + 25, t.sill, 'center');
  s.text(NOTE, RIGHT, 783, t.caption, 'right');
  footer(s, c, 'strait', t.foot);
  mark(s, straitMarks(locale));
}

/** Names on the map: a dot at the place, the word on a small ground of its own. */
function names(s: Sheet, list: readonly (readonly [string, number, number, 1 | -1])[]): void {
  const p = new Plate();
  const st: Style = { face: 'sansBold', size: 7, leading: 9, color: SEA_INK };
  const at = list.map(([name, lon, lat, side]) => {
    const [x, y] = onStrait(lon, lat);
    const w = s.width(st, name);
    const from = side > 0 ? x + 5 : x - 5 - w;
    ink(p, hex('#EEF3F0')).fill([
      [
        [from - 2.6, y - 5],
        [from + w + 2.6, y - 5],
        [from + w + 2.6, y + 4.4],
        [from - 2.6, y + 4.4],
      ],
    ]);
    ink(p, WHITE).fill([circle(x, y, 2.3)]);
    ink(p, SEA_INK).fill([circle(x, y, 1.5)]);
    return [name, from, y + 2.3] as const;
  });
  s.plate(p, (letter) => {
    for (const [name, x, y] of at) letter(st, x, y, name);
  });
}

const STONE = hex('#E7DCC6');
export const FOSSIL_INKS = { bone: hex('#FCF6E8'), line: hex('#211A14') };
/** Both ends of the spine: the skull's joint stands here, the same height and way. */
const TAIL_END: Pt = [146, 756];

function fossilPage(s: Sheet, c: Copy, skullImage: PDFImage, locale: Locale): void {
  const t = c.fossil;
  s.fill(STONE, 0, 0, W, H);
  const p = new Plate();
  p.tolerance = 0.075;
  skeleton(p, FOSSIL_INKS, {
    tail: [TAIL_END, [176, 754], [208, 739], [231, 708], [242, 668]],
    trunk: [
      [242, 670],
      [240, 600],
      [226, 526],
      [214, 452],
    ],
    neck: [
      [213, 450],
      [214, 404],
      [240, 354],
      [300, 318],
      [384, 312],
      [462, 340],
      [518, 402],
      [538, 484],
      [530, 572],
      [502, 652],
      [462, 712],
      [420, 745],
      [392, TAIL_END[1] - 2],
    ],
  });
  s.plate(p);
  furniture(s, c, 'fossil', t.year, t.foot);
  headline(s, 82, t.head);
  s.set({ ...DECK, size: 15.5, leading: 19 }, LEFT, 116, span(3), t.deck);
  const [first = '', second = ''] = t.body;
  s.set(BODY, col(4) + 6, 112, span(5) - 12, first);
  s.set(BODY, col(9), 112, span(4), second);
  // One mark a bone.
  const x = 374;
  let y = 566;
  s.text(LABEL, x, y, t.counts);
  y += 14;
  const q = new Plate();
  ink(q, INK);
  for (const [who, n, say] of t.rows) {
    s.text(NOTE, x, y, who);
    s.text({ ...NOTE, face: 'sansBold', color: INK }, x + 118, y, say, 'right');
    const marks: Pt[][] = [];
    for (let i = 0; i < n; i++)
      marks.push([
        [x + 0.5 + i * 1.645, y + 3.6],
        [x + 0.5 + i * 1.645, y + 9.6],
      ]);
    q.lines(marks, 0.9);
    y += 20;
  }
  s.plate(q);
  // The skull, where Cope put it and somewhat smaller than it was.
  const small = 0.8;
  const end: Pt = [TAIL_END[0] - SKULL.joint[0] * small, TAIL_END[1] - SKULL.joint[1] * small];
  s.picture(skullImage, ...end, SKULL.width * small, SKULL.height * small);
  const seen: Pt = [end[0], end[1] + SKULL.air * small];
  mark(s, fossilMarks(locale, [seen, [326, 740]], [x, y - 3]));
}

function dordPage(s: Sheet, c: Copy, locale: Locale): void {
  const t = c.dord;
  furniture(s, c, 'dord', t.year, t.foot);
  headline(s, 82, t.head);
  const [first = '', second = ''] = t.body;
  s.set(BODY, col(1), 112, span(4), first);
  const under = s.set(BODY, col(5), 112, span(4), second);
  // The slip, and what a later editor thought of it.
  const x = col(9);
  s.fill(hex('#F3EBD8'), x, 101, span(4), 66);
  s.path(
    hex('#B9A98A'),
    [
      [x, 101],
      [x + span(4), 101],
      [x + span(4), 167],
      [x, 167],
      [x, 101],
    ],
    0.5,
  );
  s.text({ ...BODY, face: 'text', size: 13 }, x + 12, 139, t.slip[0] ?? '');
  s.text(NOTE, x, 179, t.slipNote);
  const yq = s.set({ ...DECK, size: 14, leading: 17 }, x, 208, span(4), t.quote);
  s.set(NOTE, x, yq - 2, span(4), t.by);

  // The dictionary's page.
  const top = 292;
  s.rule(INK, LEFT, top, RIGHT - LEFT, 1.1);
  const guide: Style = { ...BODY, face: 'bold', size: 12.5 };
  s.text(guide, LEFT, top + 15, t.guide[0]);
  s.text({ ...BODY, size: 11 }, W / 2, top + 15, '771', 'center');
  s.text(guide, RIGHT, top + 15, t.guide[1], 'right');
  s.rule(INK, LEFT, top + 21, RIGHT - LEFT, 0.4);
  const cw = span(4);
  const xs = [col(1), col(5), col(9)];
  for (const k of [1, 2])
    s.path(
      INK,
      [
        [(xs[k] ?? 0) - 6, top + 29],
        [(xs[k] ?? 0) - 6, 780],
      ],
      0.35,
    );
  const small: Style = { ...BODY, size: 9.4, leading: 11.9 };
  const word: Style = { ...small, face: 'bold', size: 9.8 };
  const kind: Style = { ...small, face: 'italic' };
  const cuts = new Plate();
  cuts.tolerance = 0.02;
  const notes: (() => void)[] = [];
  const CUTS = { dorado: 134, doric: 156, dormer: 113, dory: 100, dot: 15 } as const;
  /** The height an entry takes, or sets it when `draw`. */
  const entry = (
    e: Copy['dord']['entries'][number],
    x0: number,
    y0: number,
    draw: boolean,
  ): number => {
    const lead: (readonly [Style, string])[] = [
      [word, `${e.word} `],
      ...(e.say ? ([[small, `${e.say} `]] as const) : []),
      [kind, `${e.kind} `],
    ];
    const used = lead.reduce((sum, [st, v]) => sum + s.width(st, v), 0);
    // The first line is shorter by its headword; the rest hang in by 8.
    const words = e.means.split(' ');
    let line = '';
    while (
      words.length > 0 &&
      used + s.width(small, line === '' ? (words[0] ?? '') : `${line} ${words[0]}`) <= cw
    )
      line = line === '' ? (words.shift() ?? '') : `${line} ${words.shift()}`;
    if (draw) s.words(x0, y0, [...lead, [small, line]]);
    let at = y0 + small.leading;
    if (words.length > 0) {
      const rest = words.join(' ');
      const lines = s.wrap(small, cw - 8, rest);
      if (draw) s.set(small, x0 + 8, at, cw - 8, rest);
      at += lines.length * small.leading;
    }
    if (e.cut) {
      const [name, says] = e.cut;
      const h = CUTS[name];
      if (draw) {
        const mid = x0 + cw / 2;
        if (name === 'doric') doric(cuts, mid, at - 3, h - 9);
        if (name === 'dory') dory(cuts, mid, at + 56, 146);
        if (name === 'dormer') dormer(cuts, mid - 60, at - 4, 120);
        if (name === 'dorado') dorado(cuts, mid - 62, at, 124);
        if (name === 'dot') ink(cuts, INK).fill([circle(mid, at + 2, 1.1)]);
        const under = at + h;
        notes.push(() => s.text({ ...NOTE, size: 7, color: INK }, mid, under, says, 'center'));
      }
      at += h + 15;
    }
    // Room under the word that is none, for the pen.
    return at + 2.6 + (e.word === 'dord' ? 15 : 0) - y0;
  };
  let at: readonly [number, number, number] = [0, 0, 0];
  // Three columns as even as whole entries allow.
  const heights = t.entries.map((e) => entry(e, 0, 0, false));
  const total = heights.reduce((a, b) => a + b, 0);
  let k = 0;
  let y = top + 38;
  let done = 0;
  t.entries.forEach((e, i) => {
    const h = heights[i] ?? 0;
    if (k < 2 && done + h * 0.5 > (total * (k + 1)) / 3) {
      k++;
      y = top + 38;
    }
    if (e.word === 'dord') at = [xs[k] ?? 0, y, s.width(word, 'dord')];
    s.block(() => void entry(e, xs[k] ?? 0, y, true));
    y += h;
    done += h;
    if (y > 796)
      throw new Error(`the dictionary's column ${k + 1} is ${Math.round(y - 786)} too long`);
  });
  s.plate(cuts);
  for (const note of notes) note();
  // Marked once with the yellow pen; the word stands in more places than this one.
  const size = headSize(s, t.head);
  const [before, from] = locale === 'en' ? ['', 'Dord'] : ['“', 'Dord'];
  const hx = LEFT - 2 + s.width({ ...HEAD, size }, before);
  s.highlight(MARKER, hx - 3, 82 - size * 0.76, s.width({ ...HEAD, size }, from) + 6, size * 0.86);
  mark(s, dordMarks(locale, { word: at, under }));
}

const CHART = hex('#0C2A40');

function coralPage(s: Sheet, c: Copy, locale: Locale): void {
  const t = c.coral;
  const p = new Plate();
  p.tolerance = 0.17;
  coral(p);
  // The chart's frame: degrees, and their tenths in black and white.
  const F = 20;
  const [l, r, u, d] = [F, W - F, F, 776];
  const band = 5;
  const frame: Pt[][] = [
    [
      [0, 0],
      [W, 0],
      [W, H],
      [0, H],
    ],
    [
      [l, u],
      [r, u],
      [r, d],
      [l, d],
    ],
  ];
  ink(p, WHITE).fill(frame);
  ink(p, CHART);
  p.line(frame[1] as Pt[], 0.5, true);
  p.line(
    [
      [l + band, u + band],
      [r - band, u + band],
      [r - band, d - band],
      [l + band, d - band],
    ],
    0.5,
    true,
  );
  const ticks: Pt[][] = [];
  const grid: Pt[][] = [];
  const degrees: [number, number, string, 'x' | 'y'][] = [];
  for (let k = 0; k < 160; k++) {
    const lon = 155 + k / 10;
    const [x] = onCoral(lon, -19);
    const [x2] = onCoral(lon + 0.1, -19);
    if (x >= l + band && x2 <= r - band && k % 2 === 0)
      for (const y of [u, d - band])
        ticks.push([
          [x, y],
          [x2, y],
          [x2, y + band],
          [x, y + band],
        ]);
    if (k % 10 === 0 && x > l + 12 && x < r - 12) {
      grid.push([
        [x, u + band],
        [x, d - band],
      ]);
      degrees.push([x, u - 4, `${lon}°`, 'x']);
    }
    const lat = -14 - k / 10;
    const [, y] = onCoral(158, lat);
    const [, y2] = onCoral(158, lat - 0.1);
    if (y >= u + band && y2 <= d - band && k % 2 === 0)
      for (const xx of [l, r - band])
        ticks.push([
          [xx, y],
          [xx + band, y],
          [xx + band, y2],
          [xx, y2],
        ]);
    if (k % 10 === 0 && y > u + 12 && y < d - 12) {
      grid.push([
        [l + band, y],
        [r - band, y],
      ]);
      degrees.push([l - 4, y, `${-lat}°`, 'y']);
    }
  }
  p.fill(ticks).lines(grid, 0.22);
  // The title block.
  const [bx, by, bw, bh] = [col(7) + 4, 40, RIGHT - col(7) - 4 + 8, 330];
  ink(p, hex('#F7FAF8')).fill([
    [
      [bx, by],
      [bx + bw, by],
      [bx + bw, by + bh],
      [bx, by + bh],
    ],
  ]);
  ink(p, CHART).line(
    [
      [bx, by],
      [bx + bw, by],
      [bx + bw, by + bh],
      [bx, by + bh],
    ],
    1,
    true,
  );
  p.line(
    [
      [bx + 3, by + 3],
      [bx + bw - 3, by + 3],
      [bx + bw - 3, by + bh - 3],
      [bx + 3, by + bh - 3],
    ],
    0.35,
    true,
  );
  // The scale.
  const [sx, sy] = [col(9) + 18, 730];
  const km = (n: number) =>
    onCoral(160 + n / (111.32 * Math.cos((22.5 * Math.PI) / 180)), -22.5)[0] -
    onCoral(160, -22.5)[0];
  for (let i = 0; i < 4; i++) {
    const [a, b] = [sx + km(i * 25), sx + km((i + 1) * 25)];
    const cell: Pt[] = [
      [a, sy],
      [b, sy],
      [b, sy + 3.4],
      [a, sy + 3.4],
    ];
    ink(p, i % 2 ? WHITE : CHART).fill([cell]);
    ink(p, CHART).line(cell, 0.4, true);
  }
  const depth: Style = { face: 'italic', size: 6.4, leading: 8, color: CHART };
  const name: Style = { face: 'italic', size: 9, leading: 11, color: CHART };
  const wide: Style = { ...name, size: 15, track: 5 };
  const named = (
    [
      [62, 262, wide, t.places.sea],
      [150, 448, name, t.places.reef],
      [184, 566, name, t.places.reef2],
    ] as const
  ).map(([x, y, st, says]) => [x, y, s.width(st, says), st, says] as const);
  s.plate(p, (letter) => {
    for (const [x, y, says, side] of degrees)
      if (side === 'x') letter({ ...NOTE, size: 6.4, color: CHART }, x, y, says, 'center');
      else letter({ ...NOTE, size: 6.4, color: CHART }, x, y, says, 'center', Math.PI / 2);
    // Soundings, scattered as a survey leaves them.
    const next = chance(1876);
    for (let j = 0; j < 24; j++)
      for (let i = 0; i < 15; i++) {
        const [x, y] = [
          l + 22 + (i + (j % 2) * 0.5) * 36 + next() * 14,
          u + 26 + j * 31 + next() * 14,
        ];
        if (x > r - 20 || y > d - 14) continue;
        if (x > bx - 16 && y < by + bh + 10) continue;
        if (Math.abs(x - 312) < 40 && Math.abs(y - 426) < 34) continue;
        // Nor where the pen has written, on the leaf as it is and as it is bound.
        if (x > 340 && Math.abs(y - 432) < 22) continue;
        if (x > 58 && x < 392 && y > 684) continue;
        if (
          named.some(([nx, ny, nw]) => x > nx - 14 && x < nx + nw + 12 && y > ny - 16 && y < ny + 9)
        )
          continue;
        if (y > sy - 124 && x > col(9) - 26) continue;
        const [lon, lat] = placeOf(x, y);
        const m = depthAt(lon, lat);
        if (m >= 40) letter(depth, x, y, String(m), 'center');
      }
    // The depth where the island was.
    letter(depth, 334, 428, '1340', 'center');
    named.forEach(([x, y, , st, says]) => letter(st, x, y, says));
    letter({ ...NOTE, color: CHART }, sx, sy - 4, '0');
    letter({ ...NOTE, color: CHART }, sx + km(100), sy - 4, t.scale, 'center');
  });
  const on: Style = { ...BODY, color: CHART };
  s.text({ ...LABEL, color: CHART }, bx + 14, by + 22, t.year);
  s.block(
    () =>
      t.head.forEach((line, i) =>
        s.text({ ...HEAD, size: 38, color: CHART }, bx + 12, by + 60 + i * 37, line),
      ),
    'H2',
  );
  s.set({ ...on, size: 9.4, leading: 12.5 }, bx + 14, by + 119, bw - 28, t.body, 4);
  // Its dates, on the quiet floor below.
  const [dx, dw] = [col(9) - 4, RIGHT - col(9) + 4];
  s.fill(hex('#F7FAF8'), dx - 10, 612, dw + 18, 92);
  let y = 616;
  for (const [year, what] of t.dates) {
    if (y > 616) s.rule(CHART, dx, y, dw, 0.35);
    s.text({ ...CELL, face: 'sansBold', color: CHART }, dx, y + 11, year);
    s.text({ ...CELL, color: CHART }, dx + 40, y + 11, what);
    y += 16.8;
  }
  s.text({ ...NOTE, color: CHART }, bx + 14, by + bh - 12, t.note);
  footer(s, c, 'coral', t.foot);

  // The island, in ink, its shore where the data has it.
  const shore = islandShore();
  const ys = shore.map(([, yy]) => yy);
  const [y0, y1] = [Math.min(...ys), Math.max(...ys)];
  const hatch: Pt[][] = [];
  for (let yy = y0 + 3; yy < y1 - 1; yy += 2) {
    const cross: number[] = [];
    shore.forEach((a, i) => {
      const b = shore[(i + 1) % shore.length] as Pt;
      if (a[1] < yy !== b[1] < yy) cross.push(a[0] + ((yy - a[1]) * (b[0] - a[0])) / (b[1] - a[1]));
    });
    cross.sort((a, b) => a - b);
    const [a, b] = [cross[0], cross.at(-1)];
    if (a !== undefined && b !== undefined && b - a > 3)
      hatch.push([
        [a + 0.8, yy + 0.8],
        [(a + b) / 2, yy],
        [b - 0.8, yy - 0.8],
      ]);
  }
  s.ink([shore, ...hatch], hex('#5B1A5E'), 1.5);
  mark(s, coralMarks(locale, [312, 428]));
}
/** The place on Earth of a point of the chart. */
function placeOf(x: number, y: number): [number, number] {
  const [x0] = onCoral(157, -19);
  const [x1] = onCoral(158, -19);
  const lon = 157 + (x - x0) / (x1 - x0);
  let [low, high] = [-26, -12];
  for (let i = 0; i < 30; i++) {
    const m = (low + high) / 2;
    if (onCoral(158, m)[1] > y) low = m;
    else high = m;
  }
  return [lon, (low + high) / 2];
}

const MINT = hex('#B9CFBE');
const EGG = {
  skin: [0.93, 0.76, 0.59],
  line: [0.17, 0.1, 0.09],
} as const;
const YOLKS: readonly Yolk[] = [
  { rim: [0.98, 0.72, 0.2], middle: [0.93, 0.48, 0.05], loose: 0.88 },
  { rim: [0.98, 0.76, 0.27], middle: [0.94, 0.53, 0.09], loose: 0.72 },
  { rim: [0.98, 0.8, 0.36], middle: [0.95, 0.62, 0.17], loose: 0.4 },
  { rim: [0.98, 0.85, 0.48], middle: [1, 1, 1], loose: 0 },
];

/** Page 112 of a cookery book: another hand set it, in another face, on another paper. */
function strayPage(s: Sheet, c: Copy, locale: Locale): void {
  const t = c.stray;
  s.fill(MINT, 0, 0, W, H);
  const tall: Style = { face: 'sansBold', size: 74, leading: 70, color: INK };
  s.text({ ...LABEL, size: 9 }, LEFT, 38, t.chapter);
  s.block(
    () => t.head.forEach((line, i) => s.text(tall, LEFT - 5, 108 + i * tall.leading, line)),
    'H2',
  );
  const p = new Plate();
  p.tolerance = 0.07;
  wholeEgg(p, 398, 366, 128, EGG.skin, EGG.line);
  const step = (RIGHT - LEFT) / 4;
  const middle = (i: number) => LEFT + step * (i + 0.5);
  YOLKS.forEach((yolk, i) => halfEgg(p, middle(i), 628, 50, yolk, EGG.line));
  s.plate(p);
  const plain: Style = { face: 'sans', size: 10.6, leading: 14.6, color: INK };
  s.set(plain, LEFT, 300, span(4) + 14, t.body, 8);
  t.minutes.forEach(([n, says], i) => {
    s.text({ ...tall, size: 34 }, middle(i), 724, n, 'center');
    s.text({ ...plain, size: 10 }, middle(i), 740, says, 'center');
  });
  s.text({ ...LABEL, size: 9 }, LEFT, 566, t.minute);
  s.text({ ...LABEL, size: 9 }, RIGHT, 809, FOLIO.stray, 'right');
  mark(s, strayMarks(locale));
}

const SLIP = hex('#F2C6B4');

function slipPage(s: Sheet, c: Copy, locale: Locale, pageOf: (id: PageId) => PDFPage): void {
  const t = c.slip;
  s.fill(SLIP, 0, 0, W, H);
  s.text({ ...NOTE, face: 'italic', size: 9, color: INK }, RIGHT, 35, c.running, 'right');
  const size = s.width({ ...HEAD, size: 72 }, t.head) > RIGHT - LEFT ? 56 : 92;
  s.block(() => s.text({ ...HEAD, size }, LEFT - 4, 104, t.head), 'H2');
  s.set({ ...DECK, size: 15.5, leading: 19 }, LEFT, 136, span(7), t.deck);
  const top = 186;
  const [x2, x3] = [col(2) + 16, col(7) - 10];
  const [a, b, d] = t.columns;
  s.text(LABEL, LEFT, top, a);
  s.text(LABEL, x2, top, b);
  s.text(LABEL, x3, top, d);
  s.text(LABEL, RIGHT, top, t.done, 'right');
  const [box, tall] = [14, 24.4];
  s.rule(INK, LEFT, top + 6, RIGHT - LEFT, 1);
  const row: Style = { ...BODY, size: 11.4, leading: 14 };
  let y = top + 6;
  for (const [page, wrong, right] of t.rows) {
    s.text({ ...CELL, size: 9 }, LEFT, y + 16.4, page);
    s.text({ ...row, face: 'italic' }, x2, y + 16.4, wrong);
    s.text(row, x3, y + 16.4, right);
    // A box to tick by hand, beside what is linked.
    const [bx, by] = [RIGHT - box - 0.5, y + (tall - box) / 2];
    s.path(
      INK,
      [
        [bx, by],
        [bx + box, by],
        [bx + box, by + box],
        [bx, by + box],
        [bx, by],
      ],
      0.6,
    );
    s.link(LEFT, y, RIGHT - LEFT - 28, tall, pageOf(ON[page] ?? 'cover'));
    y += tall;
    s.rule(INK, LEFT, y, RIGHT - LEFT, 0.35);
  }
  // The line that is left open.
  s.text({ ...row, face: 'italic' }, x2, y + 15.6, t.yours);
  y += 44;
  s.rule(INK, LEFT, y, RIGHT - LEFT, 0.35);

  const my = y + 28;
  s.text(LABEL, LEFT, my, t.marks);
  // Each sign is a pen's own mark; the second row has slid one place along.
  signs(LEFT, my + 12).forEach((sign) => s.pen(sign, INK, 1.6));
  const p = new Plate();
  p.tolerance = 0.06;
  // The shell as it grows.
  const sh = shell({
    x: 481,
    y: my + 78,
    r: 58,
    hand: 1,
    spin: 3.35,
    tip: 0.5,
    lean: -0.72,
    lines: 84,
  });
  ink(p, hex('#FFF6EE')).fill(sh.silhouette);
  ink(p, INK);
  sh.draw(p);
  s.plate(p);
  t.signs.forEach((says, i) =>
    s.text(
      { ...NOTE, color: INK },
      LEFT + (i % 4) * SIGN + 17,
      my + 14 + Math.floor(i / 4) * 62 + 49,
      says,
      'center',
    ),
  );
  s.set({ ...NOTE, color: INK }, col(7) - 10, my, span(3) + 6, t.right);

  const sy = 716;
  const half = span(7);
  s.fill(WHITE, LEFT, sy - 72, RIGHT - LEFT, 84);
  s.rule(INK, LEFT + 14, sy - 10, half - 30, 0.7);
  s.rule(INK, LEFT + 14 + half, sy - 10, RIGHT - LEFT - half - 28, 0.7);
  s.text(NOTE, LEFT + 14, sy + 2, t.by);
  s.text(NOTE, LEFT + 14 + half, sy + 2, t.date);
  const fine: Style = { ...NOTE, size: 7.2, leading: 9.8, color: INK };
  s.set(fine, LEFT, 752, span(5) + 8, t.colophon[0] ?? '');
  s.set(fine, col(7) - 4, 752, span(5) + 20, t.colophon[1] ?? '');
  s.text({ ...HEAD, size: 17 }, RIGHT, 809, FOLIO.slip, 'right');
  mark(
    s,
    slipMarks(locale, {
      tick: [RIGHT - box / 2 - 0.5, top + 6 + tall * 1.5],
      signs: [
        [LEFT + SIGN - 8, my + 72],
        [LEFT + SIGN * 5 - 14, my + 114],
      ],
      line: [LEFT + 17, sy - 13],
    }),
  );
}

const SIGN = 58;
/** The corrector's signs, as a pen makes them. */
function signs(x0: number, y0: number): Stroke[][] {
  const made: Stroke[][] = [];
  const pen = (i: number, strokes: readonly (readonly Pt[])[]) => {
    const row = Math.floor(i / 4);
    const [x, y] = [x0 + ((i % 4) + row) * SIGN, y0 + row * 62];
    made.push(
      strokes.map((k) =>
        draw(
          k.map(([a, b]): Pt => [x + a, y + b]),
          1.6,
          0.15,
        ),
      ),
    );
  };
  pen(0, [
    [
      [6, 33],
      [12, 22],
      [17, 12],
      [17, 12],
      [22, 22],
      [28, 33],
    ],
  ]);
  pen(1, [
    [
      [29, 6],
      [16, 12],
      [6, 24],
      [8, 34],
      [18, 33],
      [23, 23],
      [17, 15],
      [12, 21],
      [20, 34],
      [32, 36],
    ],
  ]);
  pen(2, [
    [
      [4, 18],
      [4, 30],
      [14, 32],
      [17, 21],
      [20, 10],
      [30, 11],
      [31, 24],
    ],
  ]);
  pen(3, [
    [
      [4, 18],
      [10, 10],
      [24, 10],
      [30, 18],
    ],
    [
      [4, 26],
      [10, 34],
      [24, 34],
      [30, 26],
    ],
  ]);
  pen(4, [
    [
      [12, 8],
      [11, 22],
      [10, 36],
    ],
    [
      [24, 8],
      [23, 22],
      [22, 36],
    ],
    [
      [4, 18],
      [17, 16],
      [31, 17],
    ],
    [
      [3, 28],
      [16, 27],
      [30, 27],
    ],
  ]);
  pen(5, [
    [
      [30, 8],
      [16, 7],
      [7, 13],
      [11, 21],
      [19, 21],
    ],
    [
      [19, 8],
      [19, 22],
      [18, 37],
    ],
    [
      [26, 8],
      [26, 22],
      [25, 37],
    ],
  ]);
  pen(6, [
    [
      [30, 10],
      [22, 9],
      [18, 16],
      [22, 21],
      [13, 24],
      [8, 32],
      [3, 34],
    ],
  ]);
  pen(7, [
    [
      [5, 14],
      [11, 15],
      [17, 14],
      [24, 15],
      [30, 14],
    ],
    ...[7, 14, 21, 28].map((a): Pt[] => [
      [a, 27],
      [a + 0.6, 27.8],
      [a + 0.2, 28.6],
    ]),
  ]);
  return made;
}

function writeOutline(doc: PDFDocument, titles: readonly string[]): void {
  const ctx = doc.context;
  const root = ctx.nextRef();
  const refs = titles.map(() => ctx.nextRef());
  titles.forEach((title, i) => {
    const ref = refs[i];
    const page = doc.getPages()[i];
    if (!ref || !page) return;
    const [prev, next] = [refs[i - 1], refs[i + 1]];
    ctx.assign(
      ref,
      ctx.obj({
        Title: PDFHexString.fromText(title),
        Parent: root,
        Dest: [page.ref, 'XYZ', null, H, null],
        ...(prev ? { Prev: prev } : {}),
        ...(next ? { Next: next } : {}),
      }),
    );
  });
  ctx.assign(
    root,
    ctx.obj({ Type: 'Outlines', First: refs[0], Last: refs.at(-1), Count: titles.length }),
  );
  doc.catalog.set(PDFName.of('Outlines'), root);
}

export const sampleFile = (locale: Locale): string => `recto-sample-${locale}.pdf`;

export function buildErrata(locale: Locale): Promise<Uint8Array> {
  const file = sampleFile(locale);
  return withDeterministicRandom(file, async () => {
    const copy = COPY[locale];
    const doc = await newDoc(copy.title);
    doc.setCreator('Recto');
    doc.setProducer('Recto');
    doc.setAuthor('Recto');
    doc.setSubject(copy.subject);
    doc.setLanguage(locale);
    doc.catalog.set(PDFName.of('ViewerPreferences'), doc.context.obj({ DisplayDocTitle: true }));
    const faces: Faces = await embedFaces(doc);
    const pages = PAGES.map(() => doc.addPage([W, H]));
    const pageOf = (id: PageId) => pages[PAGES.indexOf(id)] as PDFPage;
    const sheets = new Map<PageId, Sheet>();
    const set = (id: PageId, draw: (s: Sheet) => void) => {
      const s = new Sheet(doc, pageOf(id), faces);
      draw(s);
      s.finish();
      sheets.set(id, s);
    };
    const skull = await skullPicture(doc);
    const proof = await stampPicture(doc, faces, copy.cover.stamp, STAMP_INK);
    set('cover', (s) => cover(s, copy, locale, proof, pageOf));
    set('saturn', (s) => saturnPage(s, copy, locale));
    set('strait', (s) => straitPage(s, copy, locale));
    set('fossil', (s) => fossilPage(s, copy, skull, locale));
    set('dord', (s) => dordPage(s, copy, locale));
    set('coral', (s) => coralPage(s, copy, locale));
    set('stray', (s) => strayPage(s, copy, locale));
    set('slip', (s) => slipPage(s, copy, locale, pageOf));
    pageOf('coral').setRotation(degrees(180));
    writeStructure(
      doc,
      PAGES.map((id) => sheets.get(id) as Sheet),
    );
    writeOutline(doc, copy.outline);
    return save(doc, file, { objectStreams: true });
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const check = process.argv.includes('--check');
  let stale = false;
  for (const locale of LOCALES) {
    const bytes = await buildErrata(locale);
    const path = join(SAMPLE_DIR, sampleFile(locale));
    if (bytes.length > MAX_BYTES) throw new Error(`${sampleFile(locale)}: ${bytes.length} bytes`);
    if (check) {
      const same = existsSync(path) && Buffer.compare(readFileSync(path), bytes) === 0;
      if (!same) stale = true;
      console.log(`${sampleFile(locale)}: ${same ? 'as committed' : 'differs'}`);
    } else {
      mkdirSync(SAMPLE_DIR, { recursive: true });
      writeFileSync(path, bytes);
      console.log(`${sampleFile(locale)}: ${bytes.length} bytes`);
    }
  }
  if (stale) process.exitCode = 1;
}
