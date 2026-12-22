/** Errata (DSN-136): committed as built, within its size, and really a thing to work on. */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PDFDict, PDFDocument, PDFName, PDFRef } from '@cantoo/pdf-lib';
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

const letters = (text: string) => Array.from(text.replaceAll(' ', '')).sort().join('');

it('Galileo’s letters are his sentence', () => {
  const scrambled = 'smaismrmilmepoetaleumibunenugttauiras';
  expect(letters('altissimum planetam tergeminum observavi').replaceAll('v', 'u')).toBe(
    letters(scrambled),
  );
});

describe.each(LOCALES)('errata, %s', (locale) => {
  const committed = () => new Uint8Array(readFileSync(join(SAMPLE_DIR, sampleFile(locale))));

  it('is committed as the generator builds it, within its size', async () => {
    const bytes = await buildErrata(locale);
    expect(bytes.length).toBeLessThanOrEqual(MAX_BYTES);
    expect(Buffer.compare(bytes, committed())).toBe(0);
  }, 60_000);

  it('has its pages, ink to erase, a skull to move and links from the slip', async () => {
    const doc = await PDFDocument.load(committed());
    expect(doc.getTitle()).toBe(COPY[locale].title);
    expect(doc.getPageCount()).toBe(PAGES.length);
    const page = (id: PageId) => doc.getPage(PAGES.indexOf(id)).node;
    const kinds = (id: PageId) =>
      (page(id).Annots()?.asArray() ?? []).map((ref) =>
        String(doc.context.lookup(ref, PDFDict).get(PDFName.of('Subtype'))),
      );
    expect(kinds('cover')).toEqual(['/Ink']);
    expect(kinds('coral')).toEqual(['/Ink']);
    expect(kinds('slip')).toEqual(COPY[locale].slip.rows.map(() => '/Link'));
    const objects = page('fossil').Resources()?.lookup(PDFName.of('XObject'), PDFDict);
    expect(objects?.keys().filter((key) => String(key).startsWith('/P'))).toHaveLength(1);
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
