/** The sky notebook (DSN-134): committed as built, within its size, and really editable. */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PDFDict, PDFDocument, PDFName } from '@cantoo/pdf-lib';
import { describe, expect, it } from 'vitest';
import { LOCALES, MAX_BYTES, PAGES, SKY_DIR, buildSky, skyFile } from './sky-notebook/build.ts';
import { COPY } from './sky-notebook/copy.ts';

describe.each(LOCALES)('the sky notebook, %s', (locale) => {
  const committed = () => new Uint8Array(readFileSync(join(SKY_DIR, skyFile(locale))));

  it('is committed as the generator builds it, within its size', async () => {
    const bytes = await buildSky(locale);
    expect(bytes.length).toBeLessThanOrEqual(MAX_BYTES);
    expect(Buffer.compare(bytes, committed())).toBe(0);
  });

  it('has its pages, ink to erase, links to follow and pictures to move', async () => {
    const doc = await PDFDocument.load(committed());
    expect(doc.getTitle()).toBe(COPY[locale].title);
    expect(doc.getPageCount()).toBe(PAGES.length);
    const kinds = (id: (typeof PAGES)[number]) => {
      const annots = doc.getPage(PAGES.indexOf(id)).node.Annots()?.asArray() ?? [];
      return annots.map((ref) =>
        String(doc.context.lookup(ref, PDFDict).get(PDFName.of('Subtype'))),
      );
    };
    expect(kinds('noon')).toEqual(['/Ink', '/Ink', '/Ink']);
    expect(kinds('morning')).toEqual(['/Link', '/Link', '/Link']);
    const resources = doc.getPage(PAGES.indexOf('evening')).node.Resources();
    const images = resources?.lookup(PDFName.of('XObject'), PDFDict).keys() ?? [];
    // The sky and the five things.
    expect(images).toHaveLength(6);
  });
});
