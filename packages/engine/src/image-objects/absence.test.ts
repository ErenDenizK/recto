/**
 * What the image tool does not take (`absence.ts`, DSN-120): an image in a shared form is listed
 * as such; at a point, a drawn shape and an image nested deeper than the tool walks say why;
 * text, paper and a page-sized background say nothing.
 */
import { PDFDocument, PDFName, StandardFonts } from '@cantoo/pdf-lib';
import type { SourceId } from '@pdf-editor/document-model';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';

import { toBuffer } from '../../test/helpers';
import { rejection } from '../text-edit/test-helpers';
import type { LocatedImage } from '../types';
import { createImageEditor } from './editor';
import { imageEditFailureReason } from './errors';
import { createImageHarness, type ImageHarness, imagePdf, solidPng } from './test-helpers';

let h: ImageHarness;

beforeAll(async () => {
  h = await createImageHarness();
});

afterAll(async () => {
  await h.adapter.destroy();
});

const at = (id: SourceId, x: number, y: number) => h.editor.imageAbsenceAt(id, 0, { x, y });

/** A 400 × 300 page: a page-sized background, a line of text, and an image `depth` forms deep. */
async function nestedPdf(depth: number): Promise<ArrayBuffer> {
  const doc = await PDFDocument.create();
  const ctx = doc.context;
  const image = await doc.embedPng(await solidPng(8, 6, [200, 30, 30, 255]));
  let name = 'Im1';
  let ref = image.ref;
  for (let level = depth; level >= 1; level--) {
    ref = ctx.register(
      ctx.stream(level === depth ? `q 40 0 0 30 0 0 cm /${name} Do Q` : `/${name} Do`, {
        Type: 'XObject',
        Subtype: 'Form',
        BBox: [-1000, -1000, 1000, 1000],
        Resources: { XObject: { [name]: ref } },
      }),
    );
    name = `Fm${level}`;
  }
  const page = doc.addPage([400, 300]);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  page.node.set(
    PDFName.of('Resources'),
    ctx.obj({ XObject: { [name]: ref }, Font: { F1: font.ref } }),
  );
  page.node.set(
    PDFName.of('Contents'),
    ctx.register(
      ctx.stream(
        [
          'q 0.95 0.95 0.9 rg 0 0 400 300 re f Q',
          'BT /F1 24 Tf 40 220 Td (Words) Tj ET',
          `q 1 0 0 1 100 100 cm /${name} Do Q`,
        ].join('\n'),
      ),
    ),
  );
  return toBuffer(await doc.save());
}

describe('what the image tool does not take', () => {
  test('a drawn shape is a drawing; the image itself, and empty paper, say nothing', async () => {
    const id = await h.open(await imagePdf({ imageMatrix: [80, 0, 0, 60, 200, 100] }));
    expect(await at(id, 100, 26)).toBe('drawing');
    expect(await at(id, 240, 130)).toBeUndefined();
    expect(await at(id, 350, 250)).toBeUndefined();
    await h.adapter.close(id);
  });

  test('an image in a form drawn once is listed as it is; in a form drawn twice, as shared', async () => {
    const once = await h.open(
      await imagePdf({ imageMatrix: [40, 0, 0, 30, 10, 10], formMatrix: [2, 0, 0, 2, 100, 50] }),
    );
    const [alone] = await h.editor.locateImages(once, 0);
    expect([alone?.inForm, alone?.sharedForm]).toEqual([true, undefined]);
    expect(await at(once, 160, 100)).toBeUndefined();
    const shared = await h.open(
      await imagePdf({
        imageMatrix: [40, 0, 0, 30, 10, 10],
        formMatrix: [1, 0, 0, 1, 0, 0],
        formOnSecondPage: true,
      }),
    );
    for (const page of [0, 1]) {
      expect((await h.editor.locateImages(shared, page))[0]?.sharedForm).toBe(true);
    }
    for (const id of [once, shared]) await h.adapter.close(id);
  });

  /** A page that draws one form twice. */
  async function twicePdf(): Promise<ArrayBuffer> {
    const doc = await PDFDocument.load(
      await imagePdf({ imageMatrix: [40, 0, 0, 30, 10, 10], formMatrix: [1, 0, 0, 1, 0, 0] }),
    );
    const page = doc.getPage(0);
    page.node.set(
      PDFName.of('Contents'),
      doc.context.register(doc.context.stream('/Fm1 Do\nq 1 0 0 1 200 100 cm /Fm1 Do Q')),
    );
    return toBuffer(await doc.save());
  }

  test('a form drawn twice on one page is shared too', async () => {
    const id = await h.open(await twicePdf());
    const images = await h.editor.locateImages(id, 0);
    expect(images.map((image) => image.sharedForm)).toEqual([true, true]);
    await h.adapter.close(id);
  });

  test('one snapshot serves every listing until a change may have begun (the worker gate)', async () => {
    let revision = 0;
    let running = 0;
    const editor = createImageEditor(h.host, { revision: () => revision, running: () => running });
    const id = await h.open(await twicePdf());
    const shared = async () => (await editor.locateImages(id, 0)).map((i) => i.sharedForm);
    expect(await shared()).toEqual([true, true]);
    // The second drawing goes behind the gate's back: the kept snapshot still counts it.
    await h.host.withRawAccess(id, (access) => {
      const page = access.doc.acquirePage(0);
      const m = access.module;
      const second = m.FPDFPage_GetObject(page.pagePtr, m.FPDFPage_CountObjects(page.pagePtr) - 1);
      expect(m.FPDFPage_RemoveObject(page.pagePtr, second)).toBeTruthy();
      m.FPDFPageObj_Destroy(second);
      expect(m.FPDFPage_GenerateContent(page.pagePtr)).toBeTruthy();
      page.release();
      access.dropPageCache(0);
    });
    expect(await shared()).toEqual([true]);
    // An edit that has begun, with nothing else since, reads the kept snapshot too.
    const [image] = await editor.locateImages(id, 0);
    revision++;
    running++;
    const move = editor.transformImage(image as LocatedImage, {
      rect: { x: 300, y: 200, width: 40, height: 30 },
    });
    expect(imageEditFailureReason(await rejection(move))).toBe('shared-form');
    // Another change running beside it: a fresh snapshot, not kept.
    revision++;
    running++;
    expect(await shared()).toEqual([undefined]);
    // Both ended: fresh again, then kept.
    revision += 2;
    running -= 2;
    expect(await shared()).toEqual([undefined]);
    expect(await shared()).toEqual([undefined]);
    await h.adapter.close(id);
  });

  test('an image deeper than the tool walks is nested; text and the background say nothing', async () => {
    const reachable = await h.open(await nestedPdf(3));
    expect(await h.editor.locateImages(reachable, 0)).toHaveLength(1);
    expect(await at(reachable, 120, 115)).toBeUndefined();
    const deep = await h.open(await nestedPdf(4));
    expect(await h.editor.locateImages(deep, 0)).toEqual([]);
    expect(await at(deep, 120, 115)).toBe('nested');
    expect(await at(deep, 60, 228)).toBeUndefined();
    expect(await at(deep, 300, 250)).toBeUndefined();
    for (const id of [reachable, deep]) await h.adapter.close(id);
  });
});
