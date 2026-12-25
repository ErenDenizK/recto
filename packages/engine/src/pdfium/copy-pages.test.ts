/**
 * `copyPages` (DSN-168): pages as a small file of their own. What a person sees is compared as it
 * is drawn, page against copy.
 */
import { PDFDict, PDFDocument, PDFName, PDFRef, PDFString } from '@cantoo/pdf-lib';
import type { SourceId } from '@pdf-editor/document-model';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';

import annotationsUrl from '../../../../test/fixtures/annotations.pdf?url';
import cropUrl from '../../../../test/fixtures/cropbox.pdf?url';
import encryptedUrl from '../../../../test/fixtures/encrypted-aes-256.pdf?url';
import formsUrl from '../../../../test/fixtures/forms-a.pdf?url';
import linksUrl from '../../../../test/fixtures/outline-named-dests.pdf?url';
import turnedUrl from '../../../../test/fixtures/rotated-pages.pdf?url';

import { makePdf, wasmUrl } from '../../test/helpers';
import { createHostedEngine, type HostedEngine } from './host/hosted-engine';
import { PdfiumAdapter } from './pdfium-adapter';

let host: HostedEngine;
let adapter: PdfiumAdapter;
let count = 0;

beforeAll(async () => {
  host = await createHostedEngine({ wasm: wasmUrl });
  adapter = new PdfiumAdapter({
    wasmUrl,
    engineFactory: () => host.engine,
    rawTask: (id, fn, options) => host.withRawTask(id, fn, options),
  });
});
afterAll(async () => {
  await adapter.destroy();
});

async function open(from: string | ArrayBuffer, password?: string): Promise<SourceId> {
  const id = `copy-${(count += 1)}` as SourceId;
  const bytes = typeof from === 'string' ? await (await fetch(from)).arrayBuffer() : from.slice(0);
  await adapter.open(id, bytes, password === undefined ? {} : { password });
  return id;
}

async function pixels(id: SourceId, index: number): Promise<Uint8ClampedArray> {
  const { bitmap, width, height } = await adapter.renderPage(id, index, { scale: 1 });
  const context = new OffscreenCanvas(width, height).getContext('2d');
  if (!context) throw new Error('no canvas');
  context.drawImage(bitmap, 0, 0);
  return context.getImageData(0, 0, width, height).data;
}

/** Pixels that differ by more than anti-aliasing may. */
async function differing(a: [SourceId, number], b: [SourceId, number]): Promise<number> {
  const [one, two] = [await pixels(...a), await pixels(...b)];
  expect(two.length).toBe(one.length);
  let off = 0;
  for (let i = 0; i < one.length; i += 4) {
    if (Math.abs((one[i] ?? 0) - (two[i] ?? 0)) > 48) off += 1;
  }
  return off;
}

describe('copyPages', () => {
  test.each([
    ['a form', formsUrl, 0, undefined],
    ['annotations', annotationsUrl, 1, undefined],
    ['a crop box', cropUrl, 1, undefined],
    ['a turned page', turnedUrl, 1, undefined],
    ['a password file', encryptedUrl, 0, 'user'],
  ] as const)('%s: the copy looks as its page does', async (_, url, index, password) => {
    const id = await open(url, password);
    const copy = await open(await adapter.copyPages(id, [index]));
    expect(await differing([id, index], [copy, 0])).toBeLessThan(5);
  });

  test('a filled field stays readable on the copy, which has no fields; the page keeps its own', async () => {
    const id = await open(formsUrl);
    await adapter.setFormFieldValue(id, 'name', 'Işık Öğüş, elle');
    const copy = await open(await adapter.copyPages(id, [0]));
    expect(await differing([id, 0], [copy, 0])).toBeLessThan(5);
    expect(await adapter.listFormFields(copy)).toEqual([]);
    expect((await adapter.listFormFields(id)).find((f) => f.name === 'name')?.value).toBe(
      'Işık Öğüş, elle',
    );
  });

  test('marks come along under new ids, and later ones on either side stay there', async () => {
    const id = await open(annotationsUrl);
    const had = await adapter.listAnnotations(id, 1);
    const copy = await open(await adapter.copyPages(id, [1]));
    const has = await adapter.listAnnotations(copy, 0);
    expect(has.map((a) => a.kind)).toEqual(had.map((a) => a.kind));
    expect(has.filter((a) => had.some((b) => b.id === a.id))).toEqual([]);
    await adapter.deleteAnnotation(id, 1, had[0]!.id);
    expect(await adapter.listAnnotations(copy, 0)).toHaveLength(has.length);
  });

  test('a comment window belongs to the copied mark; one that never did goes at the next save', async () => {
    const [parentKey, popupKey] = [PDFName.of('Parent'), PDFName.of('Popup')];
    /** Of each window on page `index`: whether its mark is on the page and points back at it. */
    const windows = async (bytes: ArrayBuffer, index: number) => {
      const doc = await PDFDocument.load(bytes);
      const refs = doc.getPage(index).node.Annots()?.asArray() ?? [];
      return refs.flatMap((ref) => {
        const dict = doc.context.lookup(ref, PDFDict);
        if (dict.get(PDFName.of('Subtype')) !== popupKey) return [];
        const parent = dict.get(parentKey);
        const mark = parent instanceof PDFRef ? doc.context.lookup(parent) : undefined;
        return [refs.includes(parent as PDFRef) && (mark as PDFDict).get(popupKey) === ref];
      });
    };
    const fixture = await (await fetch(annotationsUrl)).arrayBuffer();
    const had = await windows(fixture, 1);
    expect(had).toContain(true);
    const id = await open(annotationsUrl);
    expect(await windows(await adapter.copyPages(id, [1]), 0)).toEqual(had);

    const mark = { Type: 'Annot', Subtype: 'Text', Rect: [20, 20, 40, 40], NM: PDFString.of('a') };
    const lone = await makePdf([{ size: [200, 300] }], (doc) => {
      const ctx = doc.context;
      const parent = ctx.register(ctx.obj(mark));
      const popup = ctx.obj({ Type: 'Annot', Subtype: 'Popup', Rect: [50, 50, 90, 90] });
      popup.set(parentKey, parent);
      const page = doc.getPage(0).node;
      // Fonts and content before it, so that its number is another object's in the copy.
      page.set(PDFName.of('Contents'), ctx.register(ctx.flateStream('0 g 0 0 10 10 re f')));
      page.set(PDFName.of('Annots'), ctx.obj([parent, ctx.register(popup)]));
    });
    const copy = await open(await adapter.copyPages(await open(lone), [0]));
    const [note] = await adapter.listAnnotations(copy, 0);
    await adapter.updateAnnotation(copy, { ...note!, contents: 'changed' });
    expect(await windows(await adapter.save(copy), 0)).not.toContain(false);
  });

  test('several pages are one file; web links work, others lead nowhere', async () => {
    const id = await open(linksUrl);
    const copy = `copy-${(count += 1)}` as SourceId;
    const opened = await adapter.open(copy, await adapter.copyPages(id, [1, 2]));
    expect(opened.pageCount).toBe(2);
    const text = async (page: number) =>
      (await adapter.getPageText(copy, page)).map((run) => run.text).join(' ');
    expect(await text(0)).toContain('PAGE 2 OF');
    expect(await text(1)).toContain('PAGE 3 OF');
    const links = (await adapter.listAnnotations(copy, 0)).filter((a) => a.kind === 'link');
    expect(links.flatMap((a) => (a.kind === 'link' && a.uri ? [a.uri] : []))).toEqual([
      'https://example.com/',
    ]);
  });

  test.each([undefined, 'key'])('a hidden layer stays hidden (password %s)', async (password) => {
    const name = (n: string) => PDFName.of(n);
    const file = await makePdf([{ size: [200, 300] }, { size: [200, 300] }], (doc) => {
      const ctx = doc.context;
      const group = (title: string) =>
        ctx.register(ctx.obj({ Type: 'OCG', Name: PDFString.of(title) }));
      const [off, on] = [group('Prices'), group('Public')];
      const page = doc.getPage(1);
      page.node.set(name('Resources'), ctx.obj({ Properties: { Off: off, On: on } }));
      const band = (layer: string, y: number) => `/OC /${layer} BDC 0 g 20 ${y} 100 40 re f EMC`;
      page.node.set(
        name('Contents'),
        ctx.register(ctx.flateStream(`${band('Off', 100)}\n${band('On', 200)}`)),
      );
      // What the other page is made of is no part of the copy.
      const other = ctx.stream(`%${'x'.repeat(100_000)}\n`);
      doc.getPage(0).node.set(name('Contents'), ctx.register(other));
      doc.catalog.set(name('OCProperties'), ctx.obj({ OCGs: [off, on], D: { OFF: [off] } }));
      if (password) doc.encrypt({ userPassword: password, ownerPassword: password });
    });
    const id = await open(file, password);
    const bytes = await adapter.copyPages(id, [1]);
    expect(bytes.byteLength).toBeLessThan(5_000);
    const copy = await open(bytes);
    expect(await differing([id, 1], [copy, 0])).toBeLessThan(5);
  });
});
