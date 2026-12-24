/**
 * Where a link inside the document points (`LinkAnnotation.targetPoint`, DSN-113): the page and,
 * for a view that names a position, its left and top in user space, read through PDFium from
 * /Dest arrays and GoTo actions; a web link keeps its URI, and an action that is neither
 * (JavaScript, Launch) is a link with no target.
 */
import { type PDFDocument, PDFName, PDFNull, PDFString } from '@cantoo/pdf-lib';
import { afterAll, beforeAll, expect, test } from 'vitest';

import { PdfiumAdapter } from '../src/pdfium/pdfium-adapter';
import type { LinkAnnotation } from '../src/types';
import { makePdf, sid, wasmUrl } from './helpers';

let adapter: PdfiumAdapter;

beforeAll(() => {
  adapter = new PdfiumAdapter({ wasmUrl });
});
afterAll(async () => {
  await adapter.destroy();
});

/** Adds one link per entry on page 1, each 20 pt below the last, in this order. */
function addLinks(doc: PDFDocument, entries: readonly Record<string, unknown>[]): void {
  const page = doc.getPage(0);
  const annots = entries.map((entry, i) =>
    doc.context.register(
      doc.context.obj({
        Type: 'Annot',
        Subtype: 'Link',
        Rect: [72, 700 - i * 20, 200, 714 - i * 20],
        Border: [0, 0, 0],
        ...entry,
      }),
    ),
  );
  page.node.set(PDFName.of('Annots'), doc.context.obj(annots));
}

test('links read their target page, the point a view names, a URI, or nothing', async () => {
  const bytes = await makePdf(
    [{ size: [612, 792] }, { size: [612, 792] }, { size: [792, 612] }],
    (doc) => {
      const [, second, third] = doc.getPages();
      const xyz = (x: unknown, y: unknown) => [second?.ref, PDFName.of('XYZ'), x, y, PDFNull];
      addLinks(doc, [
        { Dest: xyz(72, 500) },
        { A: { S: 'GoTo', D: [third?.ref, PDFName.of('FitH'), 300] } },
        { Dest: [third?.ref, PDFName.of('FitR'), 50, 60, 400, 420] },
        { Dest: [second?.ref, PDFName.of('Fit')] },
        { Dest: xyz(PDFNull, PDFNull) },
        { A: { S: 'URI', URI: PDFString.of('https://example.org/a') } },
        { A: { S: 'JavaScript', JS: PDFString.of('app.alert(1)') } },
        { A: { S: 'Launch', F: PDFString.of('run.exe') } },
      ]);
    },
  );
  const id = sid('links');
  await adapter.open(id, bytes);
  const links = (await adapter.listAnnotations(id, 0))
    .filter((a): a is LinkAnnotation => a.kind === 'link')
    // Top to bottom, as they were added.
    .sort((a, b) => b.rect.y - a.rect.y);
  await adapter.close(id);
  expect(links.map((l) => ({ page: l.targetPageIndex, point: l.targetPoint, uri: l.uri }))).toEqual(
    [
      { page: 1, point: { x: 72, y: 500 }, uri: undefined },
      { page: 2, point: { x: 0, y: 300 }, uri: undefined },
      { page: 2, point: { x: 50, y: 420 }, uri: undefined },
      { page: 1, point: undefined, uri: undefined },
      { page: 1, point: undefined, uri: undefined },
      { page: undefined, point: undefined, uri: 'https://example.org/a' },
      { page: undefined, point: undefined, uri: undefined },
      { page: undefined, point: undefined, uri: undefined },
    ],
  );
});
