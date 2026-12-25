/**
 * DSN-170 against the real PDFium: a mark put on a field is over it, on the page as the app draws
 * it and in the saved file as a reader draws it that lays the fields over every other annotation
 * (PDFium by itself, as MuPDF does), and the field stays one that is filled.
 */
import {
  decodePDFRawStream,
  degrees,
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFName,
  PDFRawStream,
  rgb,
} from '@cantoo/pdf-lib';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';

import { createHostedEngine, type HostedEngine } from '../src/pdfium/host';
import { PdfiumAdapter } from '../src/pdfium/pdfium-adapter';
import { PdfLibAssembler } from '../src/pdflib/pdflib-assembler';
import type { NewAnnotation } from '../src/types';
import { sid, toBuffer, wasmUrl } from './helpers';

let host: HostedEngine;
let adapter: PdfiumAdapter;
let counter = 0;
type Id = ReturnType<typeof sid>;

beforeAll(async () => {
  host = await createHostedEngine({ wasm: wasmUrl });
  adapter = new PdfiumAdapter({
    wasmUrl,
    inspector: new PdfLibAssembler(),
    engineFactory: () => host.engine,
    rawTask: (id, fn, options) => host.withRawTask(id, fn, options),
  });
});
afterAll(() => adapter.destroy());

const SIZE = [300, 240] as const;
const GROUND = [204, 230, 255] as const;
const look = { backgroundColor: rgb(0.8, 0.9, 1), borderColor: rgb(0, 0.5, 0), borderWidth: 2 };
/** The middle of each field. */
const AT = { name: [120, 200], agree: [40, 140], free: [120, 80], bare: [120, 40] } as const;

async function form(rotate = 0): Promise<ArrayBuffer> {
  const doc = await PDFDocument.create();
  const page = doc.addPage([...SIZE]);
  page.setRotation(degrees(rotate));
  const text = (name: string, y: number, value = '') => {
    const field = doc.getForm().createTextField(name);
    field.setText(value);
    field.addToPage(page, { x: 20, y, width: 200, height: 24, ...look });
    return field;
  };
  text('name', 188, 'WWWWWWWWWWWWWWWWWW');
  const box = doc.getForm().createCheckBox('agree');
  box.addToPage(page, { x: 28, y: 128, width: 24, height: 24, ...look });
  box.check();
  text('free', 68);
  // Drawn by the reader, from /MK.
  text('bare', 28).acroField.getWidgets()[0]?.dict.delete(PDFName.of('AP'));
  return toBuffer(await doc.save({ updateFieldAppearances: false }));
}

const stroke = (x: number, y: number, reach = 60): NewAnnotation => ({
  kind: 'ink',
  pageIndex: 0,
  rect: { x: 0, y: 0, width: 0, height: 0 },
  paths: [
    [
      { x: x - reach, y },
      { x: x + reach, y },
    ],
  ],
  strokeWidth: 4,
  color: '#D00000',
});

async function open(bytes: ArrayBuffer): Promise<Id> {
  const id = sid(`over-${++counter}`);
  await adapter.open(id, bytes.slice(0));
  return id;
}

interface Pixels {
  readonly data: Uint8ClampedArray;
  readonly width: number;
}

const shown = (id: Id): Promise<Pixels> => adapter.renderPagePixels(id, 0, { scale: 2 });

/** The page as PDFium draws it by itself: the fields last, as other readers have them. */
async function elsewhere(bytes: ArrayBuffer): Promise<Pixels> {
  const { engine } = host;
  const doc = await engine
    .openDocumentBuffer({ id: `reader-${++counter}`, content: bytes.slice(0) })
    .toPromise();
  const [page] = doc.pages;
  if (!page) throw new Error('no page');
  const options = { scaleFactor: 2, withAnnotations: true, withForms: true };
  const out = await engine.renderPageRaw(doc, page, options).toPromise();
  await engine.closeDocument(doc).toPromise();
  return out;
}

/** The colour at a point of the page before /Rotate. */
function at({ data, width }: Pixels, [x, y]: readonly [number, number], rotate = 0) {
  const [w, h] = SIZE;
  const [dx, dy] =
    rotate === 90
      ? [y, x]
      : rotate === 180
        ? [w - x, y]
        : rotate === 270
          ? [h - y, w - x]
          : [x, h - y];
  const i = (Math.floor(dy * 2) * width + Math.floor(dx * 2)) * 4;
  return [data[i] ?? 0, data[i + 1] ?? 0, data[i + 2] ?? 0];
}
const RED = [208, 0, 0];
const beside = ([x, y]: readonly [number, number], dx: number, dy: number) =>
  [x + dx, y + dy] as const;

const widget = (doc: PDFDocument, name: string) =>
  doc.getForm().getField(name).acroField.getWidgets()[0]?.dict as PDFDict;
/** How often the page itself draws a ground. */
function grounds(doc: PDFDocument): number {
  const contents = doc.getPage(0).node.Contents();
  const streams = contents instanceof PDFArray ? contents.asArray() : [contents];
  return (
    streams
      .map((ref) => doc.context.lookup(ref))
      .flatMap((s) => (s instanceof PDFRawStream ? [...decodePDFRawStream(s).decode()] : []))
      .map((byte) => String.fromCharCode(byte))
      .join('')
      .split('/FieldGround').length - 1
  );
}

describe('a mark over a field', () => {
  test.each([0, 90, 180, 270])('is seen on the page and in the file, turned %i', async (rotate) => {
    const id = await open(await form(rotate));
    const before = await shown(id);
    for (const [x, y] of Object.values(AT)) {
      await adapter.createAnnotation(id, stroke(x, y, x === 40 ? 30 : 60));
    }
    const saved = await adapter.save(id);
    const after = await shown(id);
    const read = await elsewhere(saved);
    for (const spot of [AT.free, AT.bare, beside(AT.agree, -9, 0)] as const) {
      expect(at(before, spot, rotate)).toEqual([...GROUND]);
      expect(at(after, spot, rotate)).toEqual(RED);
      expect(at(read, spot, rotate)).toEqual(RED);
    }
    // Over the field's own border too, and nothing but the marks looks another way.
    expect(at(before, [28, AT.agree[1]], rotate)).toEqual([0, 128, 0]);
    expect(at(read, [28, AT.agree[1]], rotate)).toEqual(RED);
    for (const spot of [beside(AT.name, 0, 10), beside(AT.free, 0, 8), beside(AT.agree, 9, 9)]) {
      expect(at(after, spot, rotate)).toEqual(at(before, spot, rotate));
      expect(at(read, spot, rotate)).toEqual(at(before, spot, rotate));
    }
  });

  test('leaves the field one that is filled, its value beside and under the mark', async () => {
    const id = await open(await form());
    await adapter.createAnnotation(id, stroke(120, 200));
    await adapter.setFormFieldValue(id, 'name', 'Şükrü MMMMMMMMMMMM');
    const saved = await adapter.save(id);
    const doc = await PDFDocument.load(saved);
    expect(widget(doc, 'name').lookup(PDFName.of('MK'), PDFDict).keys().map(String)).toEqual([
      '/R',
    ]);
    expect(widget(doc, 'free').lookup(PDFName.of('MK'), PDFDict).has(PDFName.of('BG'))).toBe(true);
    const again = await open(saved);
    expect((await adapter.listFormFields(again))[0]).toMatchObject({
      name: 'name',
      value: 'Şükrü MMMMMMMMMMMM',
      readOnly: false,
    });
    /** Pixels of black letters in the field, above the line. */
    const dark = (pixels: Pixels) => {
      let count = 0;
      for (let x = 24; x < 216; x += 0.5) {
        for (let y = 203; y < 210; y += 0.5) {
          const [r = 255, g = 255] = at(pixels, [x, y]);
          if (r < 90 && g < 90) count += 1;
        }
      }
      return count;
    };
    expect(dark(await elsewhere(saved))).toBeGreaterThan(100);
    await adapter.setFormFieldValue(again, 'name', '');
    const emptied = await shown(again);
    expect(dark(emptied)).toBe(0);
    expect(at(emptied, [150, 208])).toEqual([...GROUND]);
  });

  test('goes from our own file, and the ground is there once', async () => {
    const plain = await shown(await open(await form()));
    const id = await open(await form());
    await adapter.createAnnotation(id, stroke(...AT.free));
    await adapter.createAnnotation(id, stroke(...AT.agree, 30));
    const once = await adapter.save(id);
    expect(grounds(await PDFDocument.load(once))).toBe(2);

    const again = await open(once);
    const [mark, other] = await adapter.listAnnotations(again, 0);
    if (!mark || !other) throw new Error('no marks');
    await adapter.deleteAnnotation(again, 0, mark.id);
    const twice = await adapter.save(again);
    expect(grounds(await PDFDocument.load(twice))).toBe(2);
    await adapter.deleteAnnotation(again, 0, other.id);
    const last = await adapter.save(again);
    expect(grounds(await PDFDocument.load(last))).toBe(2);
    expect((await elsewhere(last)).data).toEqual(plain.data);
    expect((await shown(again)).data).toEqual(plain.data);
    // The box still takes its tick, and gives it back.
    await adapter.setFormFieldValue(again, 'agree', false);
    const off = await elsewhere(await adapter.save(again));
    expect(at(off, AT.agree)).toEqual([...GROUND]);
  });

  test('taken back, leaves the saved file as it was, and so does one beside the fields', async () => {
    const id = await open(await form());
    const { id: mark } = await adapter.createAnnotation(id, stroke(...AT.free));
    await adapter.deleteAnnotation(id, 0, mark);
    await adapter.createAnnotation(id, stroke(120, 110));
    const doc = await PDFDocument.load(await adapter.save(id));
    expect(grounds(doc)).toBe(0);
    for (const name of ['name', 'agree', 'free']) {
      const kept = widget(doc, name).lookup(PDFName.of('MK'), PDFDict);
      expect([kept.has(PDFName.of('BG')), kept.has(PDFName.of('BC'))]).toEqual([true, true]);
    }
  });

  /** The form with one thing of it changed, saved with a mark over `free` and over `agree`. */
  const marked = async (change: (doc: PDFDocument) => void) => {
    const doc = await PDFDocument.load(await form());
    change(doc);
    const id = await open(toBuffer(await doc.save({ updateFieldAppearances: false })));
    await adapter.createAnnotation(id, stroke(...AT.free));
    await adapter.createAnnotation(id, stroke(...AT.agree, 30));
    const bytes = await adapter.save(id);
    return { bytes, saved: await PDFDocument.load(bytes) };
  };
  const N = (key: string) => PDFName.of(key);
  /** Gives `field` a picture of `content`, or one for each state. */
  const paint = (
    doc: PDFDocument,
    field: string,
    content: string | Readonly<Record<string, string>>,
  ) => {
    const picture = (ops: string) =>
      doc.context.register(
        doc.context.stream(ops, {
          Type: 'XObject',
          Subtype: 'Form',
          BBox: [0, 0, 200, 24],
          Resources: {},
        }),
      );
    const states = (all: Readonly<Record<string, string>>) =>
      doc.context.obj(Object.fromEntries(Object.entries(all).map(([k, v]) => [k, picture(v)])));
    const normal = typeof content === 'string' ? picture(content) : states(content);
    widget(doc, field).set(N('AP'), doc.context.obj({ N: normal }));
  };
  const page = (doc: PDFDocument, index = 0) => doc.getPage(index).node;
  /** How often a page draws a ground: what it drew stands in its resources. */
  const drawn = (doc: PDFDocument, index = 0) => {
    const resources = doc.context.lookup(page(doc, index).get(N('Resources')));
    const forms = resources instanceof PDFDict && doc.context.lookup(resources.get(N('XObject')));
    if (!(forms instanceof PDFDict)) return 0;
    return forms.keys().filter((key) => String(key).startsWith('/FieldGround')).length;
  };
  const FILL = '0.8 0.9 1 rg 0 0 200 24 re f ';
  const TICK = '0 g 5 5 9 9 re f';

  test.each<[string, (doc: PDFDocument) => void]>([
    [
      'a page whose forms are an array',
      (doc) => page(doc).set(N('Resources'), doc.context.obj({ XObject: [] })),
    ],
    [
      'a page whose resources are a number',
      (doc) => page(doc).set(N('Resources'), doc.context.obj(-1)),
    ],
    [
      'a page whose content closes what it did not open',
      (doc) =>
        page(doc).set(N('Contents'), doc.context.register(doc.context.stream('Q 2 0 0 2 0 0 cm'))),
    ],
    [
      'a field that stands on two pages',
      (doc) => {
        const other = doc.addPage([...SIZE]).node;
        other.set(N('Annots'), doc.context.obj([...(page(doc).Annots()?.asArray() ?? [])]));
      },
    ],
    [
      'a signature',
      (doc) => {
        for (const field of ['free', 'agree', 'bare']) {
          const { dict } = doc.getForm().getField(field).acroField;
          dict.set(N('FT'), N('Sig'));
          dict.set(N('V'), doc.context.obj({ Type: 'Sig' }));
        }
      },
    ],
  ])('is saved, and leaves the fields alone, on %s', async (_, change) => {
    const { saved } = await marked(change);
    expect(drawn(saved)).toBe(0);
    for (const field of ['free', 'agree', 'bare']) {
      expect(widget(saved, field).lookup(N('MK'), PDFDict).has(N('BG'))).toBe(true);
    }
  });

  test('needs nothing of a page but its forms', async () => {
    const { saved } = await marked((doc) =>
      page(doc).set(N('Resources'), doc.context.obj({ Font: [] })),
    );
    expect(drawn(saved)).toBe(2);
  });

  test.each<[string, string, string | Readonly<Record<string, string>>]>([
    ['an image under its colour', 'free', `BI /W 1 /H 1 /BPC 8 /CS /G ID \x01 EI ${FILL}`],
    [
      'another line width when it is on',
      'agree',
      { Off: '1 w 0 0 200 24 re S', Yes: `8 w 0 0 200 24 re S ${TICK}` },
    ],
    ['another place when it is on', 'agree', { Off: FILL, Yes: `.5 0 0 .5 0 0 cm ${FILL}${TICK}` }],
  ])('leaves a field alone that has %s', async (_, field, content) => {
    const { saved } = await marked((doc) => paint(doc, field, content));
    expect(drawn(saved)).toBe(1);
    expect(widget(saved, field).lookup(N('MK'), PDFDict).has(N('BG'))).toBe(true);
  });

  test('leaves the chosen row of a list alone that does not say where its words are', async () => {
    const { saved } = await marked((doc) => {
      widget(doc, 'free').set(N('FT'), N('Ch'));
      paint(doc, 'free', `${FILL}0.6 0.7 0.8 rg 0 12 200 12 re f`);
    });
    expect(drawn(saved)).toBe(1);
  });

  test('has its ground where the field is, whatever the page leaves open', async () => {
    const plain = await elsewhere(await form());
    const { bytes } = await marked((doc) =>
      page(doc).set(
        N('Contents'),
        doc.context.register(doc.context.stream('q .5 0 0 .5 0 0 cm q .5 0 0 .5 0 0 cm q')),
      ),
    );
    const read = await elsewhere(bytes);
    for (const spot of [beside(AT.free, 0, 8), beside(AT.free, -99, 0), beside(AT.agree, 9, 9)]) {
      expect(at(read, spot)).toEqual(at(plain, spot));
    }
    expect(at(read, AT.free)).toEqual(RED);
  });

  test('lays nothing on a page that shares its content or its resources', async () => {
    const { saved } = await marked((doc) => {
      const { context } = doc;
      const first = page(doc);
      const other = doc.addPage([...SIZE]).node;
      const contents = context.register(
        context.obj([context.register(context.stream('0.9 g 0 0 9 9 re f'))]),
      );
      const resources = context.register(context.obj({ XObject: {} }));
      for (const node of [first, other]) {
        node.set(N('Contents'), contents);
        node.set(N('Resources'), resources);
      }
    });
    expect(drawn(saved)).toBe(2);
    expect(drawn(saved, 1)).toBe(0);
    expect(page(saved, 1).lookup(N('Contents'), PDFArray).size()).toBe(1);
  });
});
