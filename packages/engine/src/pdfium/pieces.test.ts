/**
 * PF-34 against the real PDFium (browser mode): a page rendered without one piece is the page
 * with that piece truly deleted, pixel for pixel, for an image object (on the page, in a Form
 * XObject, under a clip, on a turned page) and for every annotation kind the app moves; the
 * render changes nothing of the saved bytes; and a piece drawn alone over the page without it
 * gives the page back.
 */
import { PDFDocument, PDFName, PDFString } from '@cantoo/pdf-lib';
import type { SourceId } from '@pdf-editor/document-model';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';

import { pngBlob } from '../../test/annotation-helpers';
import { sid, toBuffer, wasmUrl } from '../../test/helpers';
import { createImageEditor, type HostedImageEditor } from '../image-objects/editor';
import { imagePdf, sameBytes, solidPng } from '../image-objects/test-helpers';
import type { NewAnnotation, PagePiece, RenderOptions } from '../types';
import { createHostedEngine, type HostedEngine } from './host';
import { PdfiumAdapter } from './pdfium-adapter';

let host: HostedEngine;
let adapter: PdfiumAdapter;
let editor: HostedImageEditor;
let counter = 0;

beforeAll(async () => {
  host = await createHostedEngine({ wasm: wasmUrl });
  adapter = new PdfiumAdapter({
    wasmUrl,
    engineFactory: () => host.engine,
    rawTask: (source, fn, options) => host.withRawTask(source, fn, options),
  });
  editor = createImageEditor(host);
});

afterAll(async () => {
  await adapter.destroy?.();
});

async function open(bytes: ArrayBuffer): Promise<SourceId> {
  const id = sid(`pieces-${++counter}`);
  await adapter.open(id, bytes.slice(0));
  return id;
}

async function render(id: SourceId, options: RenderOptions): Promise<ImageData> {
  const result = await adapter.renderPage(id, 0, options);
  const canvas = new OffscreenCanvas(result.width, result.height);
  const g = canvas.getContext('2d');
  if (!g) throw new Error('no 2d context');
  g.drawImage(result.bitmap, 0, 0);
  result.bitmap.close();
  return g.getImageData(0, 0, result.width, result.height);
}

/** Pixels whose colour differs by more than `tolerance` in a channel; sizes must match. */
function differing(a: ImageData, b: ImageData, tolerance = 0): number {
  expect([a.width, a.height]).toEqual([b.width, b.height]);
  let count = 0;
  for (let i = 0; i < a.data.length; i += 4) {
    for (let c = 0; c < 4; c++) {
      if (Math.abs((a.data[i + c] ?? 0) - (b.data[i + c] ?? 0)) > tolerance) {
        count++;
        break;
      }
    }
  }
  return count;
}

/** `alone` drawn over `under` (`blend` as the page would), as the drag shows them. */
function composite(under: ImageData, alone: ImageData, blend: GlobalCompositeOperation) {
  const canvas = new OffscreenCanvas(under.width, under.height);
  const g = canvas.getContext('2d');
  const top = new OffscreenCanvas(alone.width, alone.height);
  const t = top.getContext('2d');
  if (!g || !t) throw new Error('no 2d context');
  g.putImageData(under, 0, 0);
  t.putImageData(alone, 0, 0);
  g.globalCompositeOperation = blend;
  g.drawImage(top, 0, 0);
  return g.getImageData(0, 0, under.width, under.height);
}

const save = async (id: SourceId) => new Uint8Array(await adapter.save(id));

describe('an image object left out (PF-34)', () => {
  const cases = {
    'on the page': { imageMatrix: [120, 0, 0, 90, 60, 10] },
    'in a form': { imageMatrix: [120, 0, 0, 90, 0, 0], formMatrix: [1, 0, 0, 1, 60, 10] },
    'under a clip': {
      imageMatrix: [120, 0, 0, 90, 60, 10],
      clip: { x: 70, y: 15, width: 80, height: 60 },
    },
    'on a turned page': { imageMatrix: [120, 0, 0, 90, 60, 10], rotate: 90 as const },
  };

  for (const [name, layout] of Object.entries(cases)) {
    test(`${name}: the render is the page with it deleted, and the bytes stay`, async () => {
      const png = await solidPng(16, 12, [30, 90, 200, 255]);
      const id = await open(await imagePdf({ ...layout, png }));
      const [image] = await editor.locateImages(id, 0);
      if (!image) throw new Error('no image');
      const piece: PagePiece = { kind: 'image', ref: image };
      const clip = { x: 40, y: 0, width: 200, height: 120 };

      const before = await save(id);
      const withIt = await render(id, { scale: 2, clip });
      const without = await render(id, { scale: 2, clip, without: piece });
      const alone = await render(id, { scale: 2, clip, only: piece });
      const whole = await render(id, { scale: 1.5, without: piece });
      expect(sameBytes(before, await save(id))).toBe(true);
      // The piece is gone from one render only: the page draws it again.
      expect(differing(withIt, await render(id, { scale: 2, clip }))).toBe(0);
      expect(differing(without, withIt)).toBeGreaterThan(100);
      // Alone over the page without it, it is the page again (edges: antialiasing).
      expect(differing(composite(without, alone, 'source-over'), withIt, 2)).toBe(0);

      await editor.removeImage(image);
      expect(differing(without, await render(id, { scale: 2, clip }))).toBe(0);
      expect(differing(whole, await render(id, { scale: 1.5 }))).toBe(0);
      await adapter.close(id);
    });
  }

  test('a stale reference is refused and leaves the page as it was', async () => {
    const id = await open(await imagePdf({ imageMatrix: [120, 0, 0, 90, 60, 10] }));
    const [image] = await editor.locateImages(id, 0);
    if (!image) throw new Error('no image');
    const stale = { ...image, bounds: { ...image.bounds, x: image.bounds.x + 5 } };
    const withIt = await render(id, { scale: 1 });
    await expect(render(id, { scale: 1, without: { kind: 'image', ref: stale } })).rejects.toThrow(
      /stale-image/,
    );
    expect(differing(withIt, await render(id, { scale: 1 }))).toBe(0);
    await adapter.close(id);
  });
});

/** A page with text under where the marks go, so a mark left out shows what lies beneath. */
async function markedPage(): Promise<ArrayBuffer> {
  return imagePdf({ imageMatrix: [300, 0, 0, 200, 40, 40] });
}

const MARKS: Readonly<Record<string, NewAnnotation>> = {
  pen: {
    kind: 'ink',
    pageIndex: 0,
    rect: { x: 0, y: 0, width: 0, height: 0 },
    paths: [
      [
        { x: 80, y: 100 },
        { x: 140, y: 180 },
        { x: 200, y: 110 },
      ],
    ],
    strokeWidth: 3,
    color: '#1E88E5',
  },
  highlighter: {
    kind: 'ink',
    pageIndex: 0,
    rect: { x: 0, y: 0, width: 0, height: 0 },
    paths: [
      [
        { x: 70, y: 150 },
        { x: 260, y: 150 },
      ],
    ],
    strokeWidth: 14,
    color: '#FFEB3B',
    opacity: 0.5,
    blendMode: 'multiply',
  },
  rectangle: {
    kind: 'square',
    pageIndex: 0,
    rect: { x: 90, y: 60, width: 120, height: 70 },
    strokeWidth: 2,
    color: '#E53935',
  },
  ellipse: {
    kind: 'circle',
    pageIndex: 0,
    rect: { x: 100, y: 80, width: 140, height: 90 },
    strokeWidth: 2,
    color: '#43A047',
  },
  line: {
    kind: 'line',
    pageIndex: 0,
    rect: { x: 0, y: 0, width: 0, height: 0 },
    strokeWidth: 2,
    vertices: [
      { x: 60, y: 60 },
      { x: 300, y: 200 },
    ],
    lineEndings: { end: 'open-arrow' },
    color: '#000000',
  },
  'text box': {
    kind: 'free-text',
    pageIndex: 0,
    rect: { x: 80, y: 120, width: 180, height: 40 },
    text: 'Typed text, çağ',
    fontSize: 14,
    textColor: '#C62828',
  },
  picture: {
    kind: 'stamp',
    pageIndex: 0,
    rect: { x: 120, y: 90, width: 60, height: 60 },
    imageBlob: pngBlob(),
  },
};

describe('an annotation left out (PF-34)', () => {
  for (const [name, mark] of Object.entries(MARKS)) {
    test(`${name}: the render is the page with it deleted, and the bytes stay`, async () => {
      const id = await open(await markedPage());
      // Another mark over it stays in every render.
      const other = await adapter.createAnnotation(id, {
        ...(MARKS.rectangle as NewAnnotation),
        rect: { x: 50, y: 50, width: 260, height: 170 },
        color: '#6A1B9A',
      });
      const created = await adapter.createAnnotation(id, mark);
      const piece: PagePiece = { kind: 'annotation', id: created.id };
      const clip = { x: 30, y: 30, width: 300, height: 220 };

      const before = await save(id);
      const withIt = await render(id, { scale: 2, clip });
      const without = await render(id, { scale: 2, clip, without: piece });
      const alone = await render(id, { scale: 2, clip, only: piece });
      expect(sameBytes(before, await save(id))).toBe(true);
      expect(differing(withIt, await render(id, { scale: 2, clip }))).toBe(0);
      expect(differing(without, withIt)).toBeGreaterThan(50);
      const blend =
        mark.kind === 'ink' && mark.blendMode === 'multiply' ? 'multiply' : 'source-over';
      expect(differing(composite(without, alone, blend), withIt, 2)).toBe(0);

      await adapter.deleteAnnotation(id, 0, created.id);
      expect(differing(without, await render(id, { scale: 2, clip }))).toBe(0);
      expect((await adapter.listAnnotations(id, 0)).map((a) => a.id)).toEqual([other.id]);
      await adapter.close(id);
    });
  }
});

test('an annotation without /F is refused: hiding it would add /F to the file', async () => {
  const doc = await PDFDocument.create();
  const page = doc.addPage([300, 200]);
  const ctx = doc.context;
  const annot = ctx.register(
    ctx.obj({
      Type: 'Annot',
      Subtype: 'Square',
      Rect: [40, 40, 200, 140],
      NM: PDFString.of('bare'),
      C: [1, 0, 0],
    }),
  );
  page.node.set(PDFName.of('Annots'), ctx.obj([annot]));
  const id = await open(toBuffer(await doc.save()));
  const before = await save(id);
  await expect(
    render(id, { scale: 1, without: { kind: 'annotation', id: 'bare' } }),
  ).rejects.toMatchObject({ code: 'unsupported' });
  expect(sameBytes(before, await save(id))).toBe(true);
  await adapter.close(id);
});

test('what is drawn over an image is what is painted after it, on transparent', async () => {
  const doc = await PDFDocument.create();
  const page = doc.addPage([300, 200]);
  const image = await doc.embedPng(await solidPng(4, 4, [0, 0, 255, 255]));
  page.node.set(PDFName.of('Resources'), doc.context.obj({ XObject: { Im1: image.ref } }));
  const content = [
    'q 1 0 0 rg 20 20 200 30 re f Q',
    'q 160 0 0 120 40 40 cm /Im1 Do Q',
    'q 0 1 0 rg 60 100 200 30 re f Q',
  ].join('\n');
  page.node.set(PDFName.of('Contents'), doc.context.register(doc.context.stream(content)));
  const id = await open(toBuffer(await doc.save()));
  const [located] = await editor.locateImages(id, 0);
  if (!located) throw new Error('no image');
  const before = await save(id);
  const over = await render(id, { scale: 1, over: { kind: 'image', ref: located } });
  expect(sameBytes(before, await save(id))).toBe(true);
  const at = (x: number, y: number) => [
    ...over.data.slice((y * over.width + x) * 4, (y * over.width + x) * 4 + 4),
  ];
  // Display y runs down: the green bar (painted after) at y 70..100, the image alone at 150,
  // the red bar (painted before) alone at 165.
  expect(at(150, 85)).toEqual([0, 255, 0, 255]);
  expect(at(100, 140)?.[3]).toBe(0);
  expect(at(30, 165)?.[3]).toBe(0);
  await adapter.close(id);
});
