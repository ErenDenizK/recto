/** Errata (DSN-136): committed as built, within its size, and really a thing to work on. */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFHexString,
  PDFName,
  PDFRef,
  PDFString,
} from '@cantoo/pdf-lib';
import { describe, expect, it } from 'vitest';
import {
  LOCALES,
  MAX_BYTES,
  PAGES,
  type PageId,
  SAMPLE_DIR,
  buildErrata,
  sampleFile,
} from './errata/build.ts';
import { COPY } from './errata/copy.ts';
import { write } from './errata/hand.ts';
import { NIB } from './errata/marks.ts';

/** What the tests ask of a page's annotations. */
function annots(doc: PDFDocument, id: PageId) {
  const refs = doc.getPage(PAGES.indexOf(id)).node.Annots()?.asArray() ?? [];
  return refs.map((ref) => {
    const a = doc.context.lookup(ref, PDFDict);
    const lines = a.lookupMaybe(PDFName.of('InkList'), PDFArray);
    const color = a.lookupMaybe(PDFName.of('C'), PDFArray)?.asArray() ?? [];
    const widths = a.lookup(PDFName.of('PdfEditorInkWidths'));
    const said = widths instanceof PDFHexString || widths instanceof PDFString;
    return {
      kind: String(a.get(PDFName.of('Subtype'))),
      red: color.length === 3 && Number(String(color[0])) > 0.8,
      nib: Number(String(a.lookupMaybe(PDFName.of('BS'), PDFDict)?.get(PDFName.of('W')) ?? 'NaN')),
      points: (lines?.asArray() ?? []).map((line) => doc.context.lookup(line, PDFArray).size() / 2),
      widths: said
        ? widths
            .decodeText()
            .split(';')
            .slice(1)
            .map((w) => w.trim().split(' ').length)
        : [],
    };
  });
}

const letters = (text: string) => Array.from(text.replaceAll(' ', '')).sort().join('');

it('Galileo’s letters are his sentence', () => {
  const scrambled = 'smaismrmilmepoetaleumibunenugttauiras';
  expect(letters('altissimum planetam tergeminum observavi').replaceAll('v', 'u')).toBe(
    letters(scrambled),
  );
});

it('no letter of the hand is a stamp: one written twice in a word has two shapes', () => {
  const one = write('ll', 0, 0, { size: 12, nib: NIB, seed: 1, rise: 0 }).strokes.flatMap(
    (s) => s.points,
  );
  const mid = (Math.min(...one.map(([x]) => x)) + Math.max(...one.map(([x]) => x))) / 2;
  const high = (side: readonly (readonly [number, number])[]) => {
    const xs = side.filter(([, y]) => y < -4).map(([x]) => x);
    return Math.max(...xs) - Math.min(...xs);
  };
  const [first, second] = [one.filter(([x]) => x < mid), one.filter(([x]) => x >= mid)];
  expect(Math.abs(high(first) - high(second))).toBeGreaterThan(0.2);
});

describe.each(LOCALES)('errata, %s', (locale) => {
  const committed = () => new Uint8Array(readFileSync(join(SAMPLE_DIR, sampleFile(locale))));

  it('is committed as the generator builds it, within its size', async () => {
    const bytes = await buildErrata(locale);
    expect(bytes.length).toBeLessThanOrEqual(MAX_BYTES);
    expect(Buffer.compare(bytes, committed())).toBe(0);
  }, 60_000);

  it('has its pages, pictures to move and links to its mistakes', async () => {
    const doc = await PDFDocument.load(committed());
    expect(doc.getTitle()).toBe(COPY[locale].title);
    expect(doc.getPageCount()).toBe(PAGES.length);
    const links = (id: PageId) => annots(doc, id).filter((a) => a.kind === '/Link').length;
    expect(links('cover')).toBe(5);
    expect(links('slip')).toBe(COPY[locale].slip.rows.length);
    const pictures = (id: PageId) =>
      doc
        .getPage(PAGES.indexOf(id))
        .node.Resources()
        ?.lookup(PDFName.of('XObject'), PDFDict)
        .keys()
        .filter((key) => String(key).startsWith('/P'));
    expect(pictures('cover')).toHaveLength(1);
    expect(pictures('fossil')).toHaveLength(1);
    // The binder's mistakes: a leaf upside down.
    expect(doc.getPage(PAGES.indexOf('coral')).getRotation().angle).toBe(180);
  });

  it('is marked on every page in one pen, one annotation a note, as the app writes ink', async () => {
    const doc = await PDFDocument.load(committed());
    const red = (id: PageId) => annots(doc, id).filter((a) => a.kind === '/Ink' && a.red);
    const notes = Object.fromEntries(PAGES.map((id) => [id, red(id).length]));
    expect(notes).toEqual({
      cover: 2,
      saturn: 1,
      strait: 2,
      dord: 3,
      fossil: 3,
      coral: 2,
      stray: 1,
      slip: 3,
    });
    for (const id of PAGES)
      for (const note of red(id)) {
        expect(note.nib).toBe(NIB);
        // A width a point, stroke by stroke, or the app would draw the line even.
        expect(note.widths).toEqual(note.points);
      }
  });

  it('names its paragraphs in the structure tree, so each is edited whole', async () => {
    const doc = await PDFDocument.load(committed());
    const root = doc.catalog.lookup(PDFName.of('StructTreeRoot'), PDFDict);
    const whole = root.lookup(PDFName.of('K'), PDFDict);
    const perPage = new Map<string, number>();
    for (const kid of doc.context
      .lookup(whole.get(PDFName.of('K')))
      ?.toString()
      .match(/\d+ 0 R/g) ?? []) {
      const element = doc.context.lookup(PDFRef.of(Number.parseInt(kid, 10)), PDFDict);
      const on = String(element.get(PDFName.of('Pg')));
      perPage.set(on, (perPage.get(on) ?? 0) + 1);
    }
    expect([...perPage.keys()]).toEqual(doc.getPages().map((p) => String(p.ref)));
  });
});
