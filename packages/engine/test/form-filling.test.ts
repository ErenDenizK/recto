/**
 * What a filled field looks like and what is written of it (PF-47): letters the file's font
 * lacks, fields nobody touched, forms that leave drawing to the reader, and the facts a filler
 * needs from the field tree. The adapter runs on the hosted engine, as in the app's worker.
 */
import { PDFDict, PDFDocument, PDFName, PDFNumber, PDFRawStream, PDFString } from '@cantoo/pdf-lib';
import * as fontkit from '@cantoo/fontkit';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';

import { layoutField } from '../src/forms/field-layout';
import { loadPageFace } from '../src/fonts/page-faces';
import { createHostedEngine } from '../src/pdfium/host';
import { PdfiumAdapter } from '../src/pdfium/pdfium-adapter';
import type { FormField, FormFieldLook } from '../src/types';
import { makePdf, sid, wasmUrl } from './helpers';

const TURKISH = 'Işık Öğüş Şİğ';

let adapter: PdfiumAdapter;
let counter = 0;

beforeAll(async () => {
  const host = await createHostedEngine({ wasm: wasmUrl });
  adapter = new PdfiumAdapter({
    wasmUrl,
    engineFactory: () => host.engine,
    rawTask: (id, fn, options) => host.withRawTask(id, fn, options),
  });
});

afterAll(() => adapter.destroy());

async function open(bytes: ArrayBuffer) {
  const id = sid(`filling-${++counter}`);
  await adapter.open(id, bytes);
  return id;
}

const field = async (id: ReturnType<typeof sid>, name: string) => {
  const found = (await adapter.listFormFields(id)).find((f) => f.name === name);
  if (!found) throw new Error(`no field ${name}`);
  return found;
};

/** Dark pixels inside a field's first widget, or another of its widgets, on page 1. */
async function ink(id: ReturnType<typeof sid>, name: string, widget = 0) {
  const { widgets, rect: first } = await field(id, name);
  const rect = widgets?.[widget]?.rect ?? first;
  const r = await adapter.renderPage(id, 0, { scale: 2 });
  const canvas = new OffscreenCanvas(r.width, r.height);
  const ctx = canvas.getContext('2d') as OffscreenCanvasRenderingContext2D;
  ctx.drawImage(r.bitmap, 0, 0);
  const at = [rect.x + 2, r.height / 2 - rect.y - rect.height + 2];
  const { data } = ctx.getImageData(
    (at[0] as number) * 2,
    (at[1] as number) * 2,
    (rect.width - 4) * 2,
    (rect.height - 4) * 2,
  );
  let dark = 0;
  for (let i = 0; i < data.length; i += 4) if ((data[i] ?? 255) < 120) dark += 1;
  return dark;
}

/** The normal appearance of a field's first widget, as written. */
function appearance(doc: PDFDocument, name: string): PDFRawStream {
  const widget = doc.getForm().getField(name).acroField.getWidgets()[0]?.dict;
  const ap = doc.context.lookup(widget?.get(PDFName.of('AP')), PDFDict);
  return doc.context.lookup(ap.get(PDFName.of('N'))) as PDFRawStream;
}

const form = (init: (doc: PDFDocument) => void) => makePdf([{ size: [400, 300] }], init);

describe('filling', () => {
  test('letters the font of the file lacks are shown, saved and read back as text', async () => {
    const id = await open(
      await form((doc) => {
        const page = doc.getPage(0);
        doc
          .getForm()
          .createTextField('name')
          .addToPage(page, { x: 20, y: 200, width: 200, height: 24 });
        const kept = doc.getForm().createTextField('kept');
        kept.setText('As it was');
        kept.addToPage(page, { x: 20, y: 150, width: 200, height: 24 });
      }),
    );
    const before = appearance(await PDFDocument.load(await adapter.save(id)), 'kept').contents;
    expect(await ink(id, 'name')).toBe(0);
    await adapter.setFormFieldValue(id, 'name', TURKISH);
    expect(await ink(id, 'name')).toBeGreaterThan(100);

    const saved = await PDFDocument.load((await adapter.save(id)).slice(0));
    expect(saved.getForm().getTextField('name').getText()).toBe(TURKISH);
    expect(appearance(saved, 'kept').contents).toEqual(before);
    // Flattened, the words are the page's own: its text says which letters they are.
    const flat = await open(await adapter.save(id, { flattenForms: true }));
    const words = (await adapter.getPageText(flat, 0)).map((run) => run.text).join(' ');
    expect(words).toContain(TURKISH);
    expect(words).toContain('As it was');
  });

  test('a letter no face here has is refused and nothing changes', async () => {
    const id = await open(
      await form((doc) => {
        const text = doc.getForm().createTextField('name');
        text.addToPage(doc.getPage(0), { x: 20, y: 200, width: 200, height: 24 });
      }),
    );
    await expect(adapter.setFormFieldValue(id, 'name', '漢')).rejects.toMatchObject({
      code: 'unsupported',
    });
    expect((await field(id, 'name')).value).toBe('');
  });

  test('a form that leaves drawing to the reader is drawn whole, once', async () => {
    const id = await open(
      await form((doc) => {
        for (const [i, name] of ['one', 'two'].entries()) {
          const text = doc.getForm().createTextField(name);
          text.setText(name === 'two' ? 'Şişli' : '');
          text.addToPage(doc.getPage(0), { x: 20, y: 200 - i * 50, width: 200, height: 24 });
          for (const w of text.acroField.getWidgets()) w.dict.delete(PDFName.of('AP'));
        }
        doc.getForm().acroForm.dict.set(PDFName.of('NeedAppearances'), doc.context.obj(true));
      }),
    );
    await adapter.setFormFieldValue(id, 'one', TURKISH);
    expect(await ink(id, 'one')).toBeGreaterThan(100);
    expect(await ink(id, 'two')).toBeGreaterThan(50);
    const saved = await PDFDocument.load((await adapter.save(id)).slice(0));
    expect(String(saved.getForm().acroForm.dict.get(PDFName.of('NeedAppearances')))).toBe('false');
    expect(appearance(saved, 'two')).toBeInstanceOf(PDFRawStream);
    expect(saved.getForm().getTextField('two').getText()).toBe('Şişli');
  });

  test('reading the marks of a page leaves its fields as the file draws them', async () => {
    const id = await open(
      await form((doc) => {
        const text = doc.getForm().createTextField('name');
        text.setText('Someone');
        text.addToPage(doc.getPage(0), { x: 20, y: 200, width: 200, height: 24 });
        doc.getForm().acroForm.dict.set(PDFName.of('NeedAppearances'), doc.context.obj(true));
      }),
    );
    const drawn = async () =>
      appearance(
        await PDFDocument.load((await adapter.save(id)).slice(0)),
        'name',
      ).getContentsString();
    const before = await drawn();
    await adapter.listAnnotations(id, 0);
    expect(await drawn()).toEqual(before);
  });

  test('boxes under one name that stand for different things: one is on, or none', async () => {
    const id = await open(
      await form((doc) => {
        const group = doc.getForm().createRadioGroup('status');
        group.addOptionToPage('single', doc.getPage(0), { x: 20, y: 20, width: 12, height: 12 });
        group.addOptionToPage('married', doc.getPage(0), { x: 60, y: 20, width: 12, height: 12 });
        // Checkboxes of a tax form: the same field without the radio flag.
        group.acroField.setFlags(0);
      }),
    );
    expect(await field(id, 'status')).toMatchObject({ kind: 'checkbox', value: false });
    await adapter.setFormFieldValue(id, 'status', 'married');
    await adapter.setFormFieldValue(id, 'status', 'single');
    expect((await field(id, 'status')).value).toBe('single');
    // The page shows the one that is on, whose appearance has a name of its own.
    expect(await ink(id, 'status')).toBeGreaterThan(2 * (await ink(id, 'status', 1)));
    const states = async () => {
      const saved = await PDFDocument.load((await adapter.save(id)).slice(0));
      const { acroField } = saved.getForm().getField('status');
      return acroField.getWidgets().map((w) => String(w.getAppearanceState()));
    };
    expect(await states()).toEqual(['/0', '/Off']);
    await adapter.setFormFieldValue(id, 'status', false);
    expect(await states()).toEqual(['/Off', '/Off']);
  });

  test('a choice is stored by what it exports and shown by its label', async () => {
    const id = await open(
      await form((doc) => {
        const city = doc.getForm().createDropdown('city');
        city.setOptions(['x']);
        city.addToPage(doc.getPage(0), { x: 20, y: 200, width: 200, height: 24 });
        const pair = (a: string, b: string) => [PDFString.of(a), PDFString.of(b)];
        city.acroField.dict.set(
          PDFName.of('Opt'),
          doc.context.obj([pair('06', 'Ankara'), pair('34', 'Istanbul')]),
        );
      }),
    );
    await adapter.setFormFieldValue(id, 'city', 'Istanbul');
    expect(await ink(id, 'city')).toBeGreaterThan(50);
    const saved = await adapter.save(id);
    const again = await open(saved.slice(0));
    expect(await field(again, 'city')).toMatchObject({
      value: 'Istanbul',
      exportValues: ['06', '34'],
    });
    const { dict } = (await PDFDocument.load(saved)).getForm().getField('city').acroField;
    expect((dict.get(PDFName.of('V')) as PDFString).decodeText()).toBe('34');
    expect(String(dict.get(PDFName.of('I')))).toBe('[ 1 ]');
  });
});

describe('facts', () => {
  test('tab order by rows, words, hidden widgets and what a parent carries', async () => {
    const id = await open(
      await form((doc) => {
        const page = doc.getPage(0);
        const at = { a: [200, 202], b: [20, 200], c: [20, 100] } as const;
        for (const [name, [x, y]] of Object.entries(at)) {
          const text = doc.getForm().createTextField(`group.${name}`);
          text.addToPage(page, { x, y, width: 100, height: 20 });
        }
        page.node.set(PDFName.of('Tabs'), PDFName.of('R'));
        const { dict } = doc.getForm().getField('group.a').acroField;
        const parent = doc.context.lookup(dict.get(PDFName.of('Parent')), PDFDict);
        parent.set(PDFName.of('MaxLen'), PDFNumber.of(9));
        parent.set(PDFName.of('Q'), PDFNumber.of(2));
        dict.set(PDFName.of('DA'), PDFString.of('1 0 0 rg /TiBo 9 Tf'));
        const hidden = doc.getForm().getField('group.c').acroField.getWidgets()[0]?.dict;
        hidden?.set(PDFName.of('F'), PDFNumber.of(2));
      }),
    );
    const [a, b, c] = (await adapter.listFormFields(id)) as [FormField, FormField, FormField];
    expect([a, b, c].map((f) => f.widgets?.[0]?.tab)).toEqual([1, 0, 2]);
    expect([a, b, c].map((f) => f.widgets?.[0]?.hidden ?? false)).toEqual([false, false, true]);
    expect(a.maxLength).toBe(9);
    expect(a.widgets?.[0]?.look).toMatchObject({
      face: 'Tinos-Bold',
      size: 9,
      color: '#ff0000',
      align: 2,
    });
  });
});

describe('layout', () => {
  const look: FormFieldLook = {
    face: 'Arimo-Regular',
    size: 10,
    color: '#000000',
    align: 0,
    turn: 0,
    borderWidth: 1,
    borderStyle: 'S',
  };
  /** Every letter half its size wide. */
  const lay = (
    width: number,
    height: number,
    value: string,
    more: Partial<FormField> = {},
    l = look,
  ) => {
    const rect = { x: 0, y: 0, width, height };
    const text = { name: 'f', kind: 'text', pageIndex: 0, rect, readOnly: false, required: false };
    return layoutField(
      { ...text, value, ...more } as FormField,
      { pageIndex: 0, rect, look: l },
      (s) => s.length / 2,
    );
  };

  test('sides, cells and lines', () => {
    expect(lay(100, 20, 'abcd', {}, { ...look, align: 1 }).lines[0]?.x).toBe(40);
    expect(lay(100, 20, 'abcd', {}, { ...look, align: 2 }).lines[0]?.x).toBe(78);
    const cells = lay(100, 20, 'abcdefgh', { comb: true, maxLength: 5 }).lines;
    expect(cells.map((l) => l.x)).toEqual([7.5, 27.5, 47.5, 67.5, 87.5]);
    const lines = lay(34, 60, 'one two\nthree', { multiline: true }).lines;
    expect(lines.map((l) => l.text)).toEqual(['one', 'two', 'three']);
    expect(lay(100, 20, 'abc', { password: true }).lines[0]?.text).toBe('***');
  });

  test('an automatic size fits the box', () => {
    const auto = { ...look, size: 0 };
    expect(lay(100, 25, 'ab', {}, auto).size).toBe(20);
    expect(lay(100, 25, 'a'.repeat(20), {}, auto).size).toBeCloseTo(9.6);
    expect(lay(100, 100, 'ab', { multiline: true }, auto).size).toBe(12);
    const many = 'word '.repeat(40);
    const small = lay(100, 60, many, { multiline: true }, auto);
    expect(small.size).toBeLessThan(12);
    expect(small.lines.length * small.size * 1.15).toBeLessThanOrEqual(58);
  });

  test('a quarter-turned box lays its words along its height', () => {
    const turned = lay(20, 100, 'abcd', {}, { ...look, turn: 90, align: 2 });
    expect([turned.width, turned.height, turned.lines[0]?.x]).toEqual([100, 20, 78]);
  });

  test.each([
    ['Arimo-Regular', 0.905, 0.212],
    ['Tinos-Regular', 0.891, 0.216],
    ['JetBrainsMono-Regular', 1.02, 0.3],
  ] as const)('the rise and fall of %s are those of its file', (face, ascent, descent) => {
    const font = fontkit.create(loadPageFace(face) as Uint8Array) as fontkit.Font;
    expect(font.ascent / font.unitsPerEm).toBeCloseTo(ascent, 2);
    expect(-font.descent / font.unitsPerEm).toBeCloseTo(descent, 2);
  });
});
