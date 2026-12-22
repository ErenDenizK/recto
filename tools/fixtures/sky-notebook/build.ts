/**
 * The new app's sample (DSN-134): "Sky notebook / Gökyüzü defteri", one day of the sky on five
 * pages, each with one thing to try on a real document: text to change (morning), a scribble to
 * erase and a cloud to draw (noon), stars to join and a record to sign (night), pictures to move
 * and a page out of its place (evening). It teaches only what the app has.
 *
 *   pnpm --filter @pdf-editor/fixtures-tool sky           # (re)write apps/recto/public/sample
 *   pnpm --filter @pdf-editor/fixtures-tool sky --check   # rebuild in memory, compare
 *
 * The skies in `art/` are the app's own sky (DSN-130, `apps/recto/src/design/sky`) worked out for
 * a sun at the horizon and for a deeper night; the sun, the moon, the cloud, the balloon and the
 * paper plane are drawn once and kept as a JPEG and its mask. Everything else is drawn here, so a
 * rebuild is byte-identical. Text is set line by line in whole subsets of the bundled faces, so a
 * person can type any letter into it (`sample/kit.ts`).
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
  PDFRawStream,
  rgb,
} from '@cantoo/pdf-lib';
import { newDoc, save } from '../lib/build.ts';
import { REPO_ROOT, withDeterministicRandom } from '../lib/common.ts';
import { type FaceId, type Faces, embedFaces } from '../sample/kit.ts';
import { COPY, type Copy, HOURS, type Locale } from './copy.ts';

export const LOCALES: readonly Locale[] = ['en', 'tr'];
export const SKY_DIR = join(REPO_ROOT, 'apps', 'recto', 'public', 'sample');
/** Each file is fetched when it is first opened, and kept for offline use. */
export const MAX_BYTES = 330 * 1024;
/** Evening stands after night on purpose: the last thing to try is to put it back. */
export const PAGES = ['cover', 'morning', 'noon', 'night', 'evening'] as const;
export type PageId = (typeof PAGES)[number];

const W = 595.28;
const H = 841.89;
/** The page's one margin and the width between two. */
const M = 56;
const INNER = W - 2 * M;

type Rgb = ReturnType<typeof rgb>;
const hex = (value: string): Rgb => {
  const n = Number.parseInt(value.slice(1), 16);
  return rgb(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
};
const INK = hex('#0F1C30');
const BODY = hex('#33425A');
const QUIET = hex('#5B6B84');
const BLUE = hex('#1F5FC4');
const LINE = hex('#D5DEEB');
const PALE = hex('#EDF3FB');
const WHITE = hex('#FFFFFF');

const ART = fileURLToPath(new URL('./art/', import.meta.url));

interface Style {
  readonly face: FaceId;
  readonly size: number;
  readonly color: Rgb;
  readonly leading: number;
}
const H1: Style = { face: 'bold', size: 36, color: INK, leading: 42 };
const NOTE: Style = { face: 'serif', size: 14, color: BODY, leading: 21 };
const LEAD: Style = { face: 'sans', size: 13, color: QUIET, leading: 20 };
const TRY: Style = { face: 'sans', size: 11.5, color: BODY, leading: 17.5 };
const HOUR: Style = { face: 'bold', size: 11.5, color: QUIET, leading: 16 };

/** One page being set; `y` is measured from the top, as it is read. */
class Sheet {
  readonly doc: PDFDocument;
  readonly page: PDFPage;
  readonly faces: Faces;
  constructor(doc: PDFDocument, page: PDFPage, faces: Faces) {
    this.doc = doc;
    this.page = page;
    this.faces = faces;
  }

  width(style: Style, value: string): number {
    return this.faces[style.face].widthOfTextAtSize(value, style.size);
  }

  /** One line, its baseline `y` from the top. */
  text(style: Style, x: number, y: number, value: string, align: 'left' | 'right' = 'left'): void {
    this.page.drawText(value, {
      x: align === 'left' ? x : x - this.width(style, value),
      y: H - y,
      size: style.size,
      font: this.faces[style.face],
      color: style.color,
    });
  }

  /** A paragraph set to `width`; the baseline after its last line. */
  paragraph(style: Style, x: number, y: number, width: number, value: string): number {
    let line = '';
    let at = y;
    for (const word of value.split(' ')) {
      const next = line === '' ? word : `${line} ${word}`;
      if (line !== '' && this.width(style, next) > width) {
        this.text(style, x, at, line);
        at += style.leading;
        line = word;
      } else line = next;
    }
    this.text(style, x, at, line);
    return at + style.leading;
  }

  box(x: number, y: number, w: number, h: number, r: number, color: Rgb, opacity = 1): void {
    this.page.drawSvgPath(
      `M${r} 0H${w - r}A${r} ${r} 0 0 1 ${w} ${r}V${h - r}A${r} ${r} 0 0 1 ${w - r} ${h}H${r}A${r} ${r} 0 0 1 0 ${h - r}V${r}A${r} ${r} 0 0 1 ${r} 0Z`,
      { x, y: H - y, color, opacity, borderWidth: 0 },
    );
  }

  rule(x: number, y: number, w: number, color: Rgb, thickness = 0.75): void {
    this.page.drawLine({
      start: { x, y: H - y },
      end: { x: x + w, y: H - y },
      thickness,
      color,
    });
  }

  image(image: PDFImage, x: number, y: number, w: number): number {
    const h = (w * image.height) / image.width;
    this.page.drawImage(image, { x, y: H - y - h, width: w, height: h });
    return h;
  }

  /** A sky over the whole page: its ground, which the app's picture tool leaves alone. */
  sky(image: PDFImage): void {
    this.page.drawImage(image, { x: 0, y: 0, width: W, height: H });
  }

  /** The one thing to try: its label, and what to do, `y` its first baseline. */
  attempt(copy: Copy, y: number, value: string, light = false): number {
    const label: Style = { ...TRY, face: 'bold', color: light ? WHITE : BLUE };
    this.text(label, M, y, copy.tryLabel);
    const x = M + 74;
    return this.paragraph(light ? { ...TRY, color: WHITE } : TRY, x, y, W - M - x, value);
  }

  /** What was drawn by hand: an ink annotation, as the app's own pen leaves one. */
  ink(strokes: readonly (readonly (readonly [number, number])[])[], color: Rgb, width: number) {
    const ctx = this.doc.context;
    const points = strokes.flat();
    const pad = width / 2 + 1;
    const xs = points.map(([x]) => x);
    const ys = points.map(([, y]) => H - y);
    const rect = [
      Math.min(...xs) - pad,
      Math.min(...ys) - pad,
      Math.max(...xs) + pad,
      Math.max(...ys) + pad,
    ].map(r2);
    const { red, green, blue } = color as unknown as { red: number; green: number; blue: number };
    const c = [red, green, blue].map(r3);
    const path = strokes
      .map((s) => s.map(([x, y], i) => `${r2(x)} ${r2(H - y)} ${i === 0 ? 'm' : 'l'}`).join('\n'))
      .map((s) => `${s}\nS`)
      .join('\n');
    const body = `q\n1 J 1 j ${width} w ${c.join(' ')} RG\n${path}\nQ`;
    const form = ctx.flateStream(body, {
      Type: 'XObject',
      Subtype: 'Form',
      BBox: rect,
      Resources: {},
    });
    const annot = ctx.obj({
      Type: 'Annot',
      Subtype: 'Ink',
      Rect: rect,
      C: c,
      F: 4,
      BS: { W: width, S: 'S' },
      InkList: strokes.map((s) => s.flatMap(([x, y]) => [r2(x), r2(H - y)])),
      AP: { N: ctx.register(form) },
    });
    this.page.node.addAnnot(ctx.register(annot));
  }

  link(x: number, y: number, w: number, h: number, to: PDFPage): void {
    const ctx = this.doc.context;
    this.page.node.addAnnot(
      ctx.register(
        ctx.obj({
          Type: 'Annot',
          Subtype: 'Link',
          Rect: [x, H - y - h, x + w, H - y].map(r2),
          Border: [0, 0, 0],
          Dest: [to.ref, 'XYZ', null, r2(H), null],
        }),
      ),
    );
  }
}

const r2 = (v: number) => Math.round(v * 100) / 100;
const r3 = (v: number) => Math.round(v * 1000) / 1000;

const read = (file: string) => new Uint8Array(readFileSync(join(ART, file)));

/** A picture with its mask: one image of its own on the page, so it can be moved. */
async function thing(doc: PDFDocument, name: string): Promise<PDFImage> {
  const image = await doc.embedJpg(read(`${name}.jpg`));
  const mask = await doc.embedJpg(read(`${name}-mask.jpg`));
  await image.embed();
  await mask.embed();
  const stream = doc.context.lookup(image.ref);
  if (!(stream instanceof PDFRawStream)) throw new Error(`${name}: not embedded`);
  stream.dict.set(PDFName.of('SMask'), mask.ref);
  return image;
}

type Point = readonly [number, number];
/** A soft hand-drawn line through `points` (Catmull-Rom). */
function curve(points: readonly Point[]): Point[] {
  const out: Point[] = [];
  for (let i = 0; i < points.length - 1; i++) {
    const at = (k: number) => points[Math.min(points.length - 1, Math.max(0, k))] as Point;
    const [a, b, c, d] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    for (let k = 0; k < 8; k++) {
      const t = k / 8;
      const mix = (n: 0 | 1) =>
        0.5 *
        (2 * b[n] +
          (c[n] - a[n]) * t +
          (2 * a[n] - 5 * b[n] + 4 * c[n] - d[n]) * t * t +
          (3 * b[n] - a[n] - 3 * c[n] + d[n]) * t * t * t);
      out.push([mix(0), mix(1)]);
    }
  }
  out.push(points[points.length - 1] as Point);
  return out;
}

function cover(s: Sheet, copy: Copy, sky: PDFImage): void {
  s.sky(sky);
  const title: Style = { face: 'bold', size: 76, color: WHITE, leading: 78 };
  copy.cover.title.forEach((line, i) => s.text(title, M - 4, 132 + i * title.leading, line));
  s.text({ ...HOUR, color: INK }, M, H - 88, HOURS.cover);
  s.paragraph({ ...LEAD, color: INK }, M, H - 64, INNER, copy.cover.line);
}

function morning(s: Sheet, copy: Copy, pageOf: (id: PageId) => PDFPage): void {
  const c = copy.morning;
  s.text(HOUR, M, 72, HOURS.morning);
  s.text(H1, M - 2, 116, c.title);
  let y = s.paragraph(NOTE, M, 164, INNER, c.note);
  s.box(M, y + 14, INNER, 150, 14, PALE);
  const big: Style = { face: 'bold', size: 34, color: BLUE, leading: 40 };
  s.text(big, M + 28, y + 14 + 75 + 12, c.big);
  y = s.attempt(copy, y + 204, c.tryLine);
  y += 56;
  s.text({ ...HOUR, color: INK }, M, y, c.seen);
  y += 14;
  for (const [hour, name, id] of c.rows) {
    s.rule(M, y, INNER, LINE);
    s.text({ ...HOUR, face: 'sans' }, M, y + 27, hour);
    s.text({ ...LEAD, color: INK }, M + 74, y + 27, name);
    s.link(M, y, INNER, 43, pageOf(id as PageId));
    y += 43;
  }
  s.rule(M, y, INNER, LINE);
}

function noon(s: Sheet, copy: Copy): void {
  const c = copy.noon;
  s.text(HOUR, M, 72, HOURS.noon);
  s.text(H1, M - 2, 116, c.title);
  s.paragraph(LEAD, M, 148, INNER, c.line);
  const gap = 20;
  const w = (INNER - gap) / 2;
  const h = 196;
  const at = c.frames.map(
    (_, i): Point => [M + (i % 2) * (w + gap), 178 + Math.floor(i / 2) * 256],
  );
  c.frames.forEach(([name, line], i) => {
    const [x, y] = at[i] as Point;
    s.box(x, y, w, h, 14, i === 3 ? PALE : hex('#A9CBEF'));
    s.text({ ...HOUR, color: INK, size: 12.5 }, x + 2, y + h + 21, name);
    s.text({ ...TRY, color: QUIET }, x + 2, y + h + 37, line);
  });
  const [a, b, d] = at as [Point, Point, Point, Point];
  const from = ([x, y]: Point, points: readonly Point[]) =>
    curve(points.map(([px, py]): Point => [x + px, y + py]));
  // Cirrus: long trails that lift at one end.
  s.ink(
    [
      from(a, [
        [28, 92],
        [70, 70],
        [122, 62],
        [176, 44],
        [198, 30],
      ]),
      from(a, [
        [40, 114],
        [92, 92],
        [150, 84],
        [206, 62],
      ]),
      from(a, [
        [62, 134],
        [112, 116],
        [160, 110],
        [196, 96],
      ]),
      from(a, [
        [96, 150],
        [134, 140],
        [172, 136],
      ]),
    ],
    WHITE,
    5,
  );
  // The scribble to take away.
  s.ink(
    [
      from(b, [
        [62, 120],
        [96, 60],
        [84, 134],
        [128, 54],
        [112, 140],
        [160, 62],
        [140, 138],
        [182, 76],
        [166, 128],
      ]),
      from(b, [
        [54, 84],
        [104, 110],
        [150, 82],
        [192, 112],
      ]),
    ],
    hex('#E0483A'),
    4,
  );
  // Stratus: a blanket, low.
  s.ink(
    [
      from(d, [
        [24, 112],
        [80, 106],
        [140, 112],
        [208, 106],
      ]),
      from(d, [
        [38, 130],
        [100, 126],
        [160, 132],
        [214, 127],
      ]),
      from(d, [
        [22, 148],
        [84, 146],
        [150, 150],
        [200, 146],
      ]),
    ],
    WHITE,
    9,
  );
  s.attempt(copy, 730, c.tryLine);
}

/** The Big Dipper, from the end of its handle, page pt from the top. */
const DIPPER: readonly Point[] = [
  [92, 344],
  [176, 296],
  [246, 306],
  [320, 338],
  [338, 432],
  [474, 420],
  [486, 318],
];

function night(s: Sheet, copy: Copy, sky: PDFImage): void {
  const c = copy.night;
  s.sky(sky);
  s.text({ ...HOUR, color: hex('#B7C6DE') }, M, 72, HOURS.night);
  s.text({ ...H1, color: WHITE }, M - 2, 116, c.title);
  s.paragraph({ ...LEAD, color: hex('#C9D6EA') }, M, 148, INNER, c.line);
  DIPPER.forEach(([x, y], i) => {
    for (const [r, o] of [
      [15, 0.05],
      [10, 0.08],
      [6.5, 0.16],
    ] as const)
      s.page.drawCircle({ x, y: H - y, size: r, color: WHITE, opacity: o });
    s.page.drawCircle({ x, y: H - y, size: 3.4, color: WHITE });
    s.text({ ...HOUR, color: hex('#B7C6DE') }, x + 11, y - 11, String(i + 1));
  });
  const top = 560;
  s.box(M - 16, top, INNER + 32, 178, 16, WHITE);
  s.text({ ...HOUR, color: INK, size: 13 }, M + 8, top + 36, c.record);
  s.paragraph({ ...NOTE, size: 13 }, M + 8, top + 62, INNER - 16, c.seen);
  const half = (INNER - 16) * 0.62;
  s.rule(M + 8, top + 138, half - 24, INK, 0.9);
  s.rule(M + 8 + half, top + 138, INNER - 16 - half, INK, 0.9);
  s.text({ ...TRY, size: 10.5, color: QUIET }, M + 8, top + 156, c.observer);
  s.text({ ...TRY, size: 10.5, color: QUIET }, M + 8 + half, top + 156, c.date);
  s.attempt(copy, 776, c.tryLine, true);
}

function evening(s: Sheet, copy: Copy, sky: PDFImage, things: Record<string, PDFImage>): void {
  const c = copy.evening;
  s.sky(sky);
  s.text({ ...HOUR, color: hex('#F1E4F2') }, M, 72, HOURS.evening);
  s.text({ ...H1, color: WHITE }, M - 2, 116, c.title);
  const top = 560;
  s.box(M - 16, top, INNER + 32, 226, 16, WHITE);
  const put = (name: string, x: number, y: number, w: number) => {
    const image = things[name];
    if (image) s.image(image, x, y, w);
  };
  // As left by whoever began: the things lie on the tray, the moon where it does not belong.
  put('balloon', 392, 216, 84);
  put('cloud', M + 82, top + 26, 118);
  put('sun', M - 2, top + 14, 78);
  put('moon', M + 224, top + 22, 60);
  put('plane', M + 318, top + 28, 128);
  const y = s.attempt(copy, top + 126, c.tryLine);
  s.paragraph(TRY, M + 74, y + 8, INNER - 74, c.place);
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
        Dest: [page.ref, 'XYZ', null, r2(H), null],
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

export const skyFile = (locale: Locale): string => `recto-sample-${locale}.pdf`;

export function buildSky(locale: Locale): Promise<Uint8Array> {
  const file = skyFile(locale);
  return withDeterministicRandom(file, async () => {
    const copy = COPY[locale];
    const doc = await newDoc(copy.title);
    doc.setCreator('Recto');
    doc.setProducer('Recto');
    doc.setAuthor('Recto');
    doc.setSubject(copy.subject);
    doc.setLanguage(locale);
    doc.catalog.set(PDFName.of('ViewerPreferences'), doc.context.obj({ DisplayDocTitle: true }));
    const faces = await embedFaces(doc);
    const [dawn, dusk, dark] = await Promise.all(
      ['dawn', 'dusk', 'night'].map((name) => doc.embedJpg(read(`${name}.jpg`))),
    );
    if (!dawn || !dusk || !dark) throw new Error('the skies are missing');
    const things: Record<string, PDFImage> = {};
    for (const name of ['sun', 'moon', 'cloud', 'balloon', 'plane'])
      things[name] = await thing(doc, name);
    const pages = PAGES.map(() => doc.addPage([W, H]));
    const pageOf = (id: PageId) => pages[PAGES.indexOf(id)] as PDFPage;
    const sheet = (id: PageId) => new Sheet(doc, pageOf(id), faces);
    cover(sheet('cover'), copy, dawn);
    morning(sheet('morning'), copy, pageOf);
    noon(sheet('noon'), copy);
    night(sheet('night'), copy, dark);
    evening(sheet('evening'), copy, dusk, things);
    writeOutline(
      doc,
      PAGES.map((id) => copy.outline[id] ?? id),
    );
    return save(doc, file, { objectStreams: true });
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const check = process.argv.includes('--check');
  let stale = false;
  for (const locale of LOCALES) {
    const bytes = await buildSky(locale);
    const path = join(SKY_DIR, skyFile(locale));
    if (bytes.length > MAX_BYTES) throw new Error(`${skyFile(locale)}: ${bytes.length} bytes`);
    if (check) {
      const same = existsSync(path) && Buffer.compare(readFileSync(path), bytes) === 0;
      if (!same) stale = true;
      console.log(`${skyFile(locale)}: ${same ? 'as committed' : 'differs'}`);
    } else {
      mkdirSync(SKY_DIR, { recursive: true });
      writeFileSync(path, bytes);
      console.log(`${skyFile(locale)}: ${bytes.length} bytes`);
    }
  }
  if (stale) process.exitCode = 1;
}
