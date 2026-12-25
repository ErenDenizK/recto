/**
 * What a filled field looks like and what is written of it (PF-47): letters the file's font
 * lacks, fields nobody touched, forms that leave drawing to the reader, and the facts a filler
 * needs from the field tree. The adapter runs on the hosted engine, as in the app's worker.
 */
import {
  decodePDFRawStream,
  PDFDict,
  PDFDocument,
  PDFHexString,
  PDFName,
  PDFNumber,
  PDFRawStream,
  PDFString,
} from '@cantoo/pdf-lib';
import * as fontkit from '@cantoo/fontkit';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';

import { layoutField } from '../src/forms/field-layout';
import { loadPageFace } from '../src/fonts/page-faces';
import { createHostedEngine } from '../src/pdfium/host';
import { PdfiumAdapter } from '../src/pdfium/pdfium-adapter';
import { PdfLibAssembler } from '../src/pdflib/pdflib-assembler';
import type { FormField, FormFieldLook } from '../src/types';
import { sid, toBuffer, wasmUrl } from './helpers';

const TURKISH = 'Işık Öğüş Şİğ';

let adapter: PdfiumAdapter;
let counter = 0;

beforeAll(async () => {
  const host = await createHostedEngine({ wasm: wasmUrl });
  adapter = new PdfiumAdapter({
    wasmUrl,
    // Reads the form at open, as in the app.
    inspector: new PdfLibAssembler(),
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

const form = async (init: (doc: PDFDocument) => void) => {
  const doc = await PDFDocument.create();
  doc.addPage([400, 300]);
  init(doc);
  // As it was made: no field drawn again on the way.
  return toBuffer(await doc.save({ updateFieldAppearances: false }));
};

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

/** A text field as the file has it: its value and picture set by hand, whatever the letters. */
function prefilled(doc: PDFDocument, name: string, value: string, y = 200, drawn = true) {
  const text = doc.getForm().createTextField(name);
  text.addToPage(doc.getPage(0), { x: 20, y, width: 200, height: 24 });
  text.acroField.dict.set(PDFName.of('V'), PDFHexString.fromText(value));
  const widget = text.acroField.getWidgets()[0]?.dict;
  // A black box of its own stands for letters no face here has.
  const own = doc.context.stream('0 g 4 4 40 14 re f', {
    Type: 'XObject',
    Subtype: 'Form',
    BBox: [0, 0, 200, 24],
  });
  if (drawn) widget?.set(PDFName.of('AP'), doc.context.obj({ N: doc.context.register(own) }));
  else widget?.delete(PDFName.of('AP'));
  return text.acroField.dict;
}
const need = (doc: PDFDocument) =>
  doc.getForm().acroForm.dict.set(PDFName.of('NeedAppearances'), doc.context.obj(true));
const dictOf = async (id: ReturnType<typeof sid>, name: string) => {
  const doc = await PDFDocument.load((await adapter.save(id)).slice(0));
  return { doc, dict: doc.getForm().getField(name).acroField.dict };
};
const stored = (dict: PDFDict) => (dict.get(PDFName.of('V')) as PDFHexString).decodeText();

describe('what the file itself holds', () => {
  test('comes back whole, letters no face here has and all', async () => {
    const id = await open(await form((doc) => void prefilled(doc, 'name', '漢字')));
    const before = await ink(id, 'name');
    await adapter.setFormFieldValue(id, 'name', 'Ankara');
    expect(await ink(id, 'name')).not.toBe(before);
    await adapter.setFormFieldValue(id, 'name', '漢字');
    expect((await field(id, 'name')).value).toBe('漢字');
    expect(await ink(id, 'name')).toBe(before);
    expect(stored((await dictOf(id, 'name')).dict)).toBe('漢字');
  });

  test('comes back to a field without a picture, a choice of its own, and past /MaxLen', async () => {
    const id = await open(
      await form((doc) => {
        prefilled(doc, 'bare', '漢', 200, false);
        prefilled(doc, 'long', 'ONIKIHARFLIK.', 160).set(PDFName.of('MaxLen'), PDFNumber.of(10));
        const city = doc.getForm().createDropdown('city');
        city.setOptions(['Ankara']);
        city.addToPage(doc.getPage(0), { x: 20, y: 100, width: 200, height: 24 });
        city.acroField.dict.set(PDFName.of('V'), PDFString.of('Sivas'));
      }),
    );
    for (const [name, value] of [
      ['bare', '漢'],
      ['long', 'ONIKIHARFLIK.'],
      ['city', 'Sivas'],
    ] as const) {
      expect((await field(id, name)).value).toBe(value);
      await adapter.setFormFieldValue(id, name, 'Ankara');
      await adapter.setFormFieldValue(id, name, value);
      expect((await field(id, name)).value).toBe(value);
    }
    const { dict, doc } = await dictOf(id, 'long');
    expect(stored(dict)).toBe('ONIKIHARFLIK.');
    const bare = doc.getForm().getField('bare').acroField.getWidgets()[0]?.dict;
    expect(bare?.get(PDFName.of('AP'))).toBeUndefined();
  });

  test('a value past /MaxLen can lose letters, and gains none', async () => {
    const id = await open(
      await form((doc) => {
        prefilled(doc, 'long', '1234567890123').set(PDFName.of('MaxLen'), PDFNumber.of(10));
      }),
    );
    await adapter.setFormFieldValue(id, 'long', '123456789012');
    expect((await field(id, 'long')).value).toBe('123456789012');
    await adapter.setFormFieldValue(id, 'long', '12345678901234567');
    expect((await field(id, 'long')).value).toBe('1234567890123');
  });

  test('filling one field leaves the others their words where the reader was to draw', async () => {
    const id = await open(
      await form((doc) => {
        prefilled(doc, 'name', '');
        prefilled(doc, 'kanji', '漢字', 160);
        const long = prefilled(doc, 'long', 'WWWWWWWWWWWWWWWWWWWW', 120, false);
        long.set(PDFName.of('MaxLen'), PDFNumber.of(2));
        need(doc);
      }),
    );
    await adapter.setFormFieldValue(id, 'name', TURKISH);
    expect(await ink(id, 'kanji')).toBeGreaterThan(1000);
    expect(await ink(id, 'long')).toBeGreaterThan(400);
    const { doc, dict } = await dictOf(id, 'kanji');
    expect(stored(dict)).toBe('漢字');
    const own = decodePDFRawStream(appearance(doc, 'kanji')).decode();
    expect(new TextDecoder().decode(own)).toContain('40 14 re');
    // Everything has a picture: no reader draws the form again.
    expect(String(doc.getForm().acroForm.dict.get(PDFName.of('NeedAppearances')))).toBe('false');
  });

  test('a value the file has no picture of is shown and saved whole, filled or not', async () => {
    const id = await open(
      await form((doc) => {
        prefilled(doc, 'name', '', 40);
        prefilled(doc, 'city', 'ŞĞİşğıŞĞİşğı', 200, false);
        prefilled(doc, 'long', 'WWWWWWWWWWWWWWWWWWWW', 120, false).set(
          PDFName.of('MaxLen'),
          PDFNumber.of(2),
        );
      }),
    );
    expect(await ink(id, 'city')).toBeGreaterThan(300);
    expect(await ink(id, 'long')).toBeGreaterThan(400);
    await adapter.setFormFieldValue(id, 'name', 'Ankara');
    const { doc, dict } = await dictOf(id, 'city');
    expect(stored(dict)).toBe('ŞĞİşğıŞĞİşğı');
    // Our picture, not PDFium's.
    const fonts = appearance(doc, 'city').dict.lookup(PDFName.of('Resources'), PDFDict).toString();
    expect(fonts).toContain('RectoField');
  });

  test('a reader goes on drawing what cannot be drawn here', async () => {
    const id = await open(
      await form((doc) => {
        prefilled(doc, 'name', '');
        prefilled(doc, 'kanji', '漢字', 160, false);
        const box = doc.getForm().createCheckBox('box');
        box.addToPage(doc.getPage(0), { x: 20, y: 100, width: 14, height: 14 });
        box.check();
        box.acroField.getWidgets()[0]?.dict.delete(PDFName.of('AP'));
        need(doc);
      }),
    );
    await adapter.setFormFieldValue(id, 'name', TURKISH);
    await adapter.setFormFieldValue(id, 'name', 'Ankara');
    const { doc } = await dictOf(id, 'name');
    expect(String(doc.getForm().acroForm.dict.get(PDFName.of('NeedAppearances')))).toBe('true');
  });
});

describe('beside something only a reader can draw', () => {
  const asks = async (id: ReturnType<typeof sid>) => {
    const { doc } = await dictOf(id, 'name');
    return String(doc.getForm().acroForm.dict.get(PDFName.of('NeedAppearances')));
  };
  const box = (doc: PDFDocument, on: boolean) => {
    const made = doc.getForm().createCheckBox('box');
    made.addToPage(doc.getPage(0), { x: 20, y: 100, width: 14, height: 14 });
    if (on) made.check();
    made.acroField.getWidgets()[0]?.dict.delete(PDFName.of('AP'));
  };
  const button = (doc: PDFDocument, type: string) => {
    const widget = doc.context.obj({ Type: 'Annot', Subtype: 'Widget', FT: type, F: 4 });
    widget.set(PDFName.of('T'), PDFString.of(type));
    widget.set(PDFName.of('Rect'), doc.context.obj([20, 60, 120, 80]));
    if (type === 'Btn') widget.set(PDFName.of('Ff'), PDFNumber.of(1 << 16));
    const ref = doc.context.register(widget);
    doc.getForm().acroForm.addField(ref);
    doc.getPage(0).node.addAnnot(ref);
  };
  const kanji = (doc: PDFDocument) => void prefilled(doc, 'kanji', '漢字', 160, false);

  const cases: [string, (doc: PDFDocument) => void, string | undefined][] = [
    ['an unsigned signature', (doc) => button(doc, 'Sig'), 'false'],
    ['a push button', (doc) => button(doc, 'Btn'), 'false'],
    ['an empty checkbox', (doc) => box(doc, false), 'false'],
    ['a ticked checkbox', (doc) => box(doc, true), undefined],
    ['a letter no face here has', kanji, 'true'],
  ];
  test.each(
    // In the app a page is mostly looked at before a field on it is filled.
    cases.flatMap(([what, ...rest]) => [
      [what, true, ...rest] as const,
      [`${what}, on a page not seen`, false, ...rest] as const,
    ]),
  )('%s: what is typed is on the page, and in the file', async (_, seen, beside, asked) => {
    const fill = async (init: (doc: PDFDocument) => void) => {
      const id = await open(
        await form((doc) => {
          prefilled(doc, 'name', '');
          init(doc);
          need(doc);
        }),
      );
      if (seen) await ink(id, 'name');
      await adapter.setFormFieldValue(id, 'name', 'ğışİ ğışİ');
      return id;
    };
    const alone = await ink(await fill(() => undefined), 'name');
    const id = await fill(beside);
    expect(alone).toBeGreaterThan(100);
    expect(await ink(id, 'name')).toBe(alone);
    if (asked) expect(await asks(id)).toBe(asked);
    // Drawn here or by the reader, a tick is there.
    else
      expect(await ink(await open((await adapter.save(id)).slice(0)), 'box')).toBeGreaterThan(30);
    expect(stored((await dictOf(id, 'name')).dict)).toBe('ğışİ ğışİ');
  });

  test('a file that asks no reader to draw is not made to', async () => {
    const id = await open(
      await form((doc) => {
        prefilled(doc, 'name', '');
        kanji(doc);
      }),
    );
    await ink(id, 'kanji');
    await adapter.setFormFieldValue(id, 'name', 'ğışİ ğışİ');
    expect(await ink(id, 'name')).toBeGreaterThan(100);
    expect(await asks(id)).not.toBe('true');
    // Nor given a picture without its letters, and the editor is told that the page has none.
    const { dict, doc } = await dictOf(id, 'kanji');
    expect(stored(dict)).toBe('漢字');
    const widget = doc.getForm().getField('kanji').acroField.getWidgets()[0]?.dict;
    expect(widget?.get(PDFName.of('AP'))).toBeUndefined();
    expect(await field(id, 'kanji')).toMatchObject({ value: '漢字', unseen: true });
    await adapter.setFormFieldValue(id, 'kanji', 'Ankara');
    expect((await field(id, 'kanji')).unseen).toBeUndefined();
    expect(await ink(id, 'kanji')).toBeGreaterThan(100);
  });
});

/** A field turned a quarter, whose picture lies along it by its /Matrix. */
test.each([
  ['at its corner', [0, 0, 200, 24], [0, 1, -1, 0, 24, 0]],
  ['away from it', [10, 5, 210, 29], [0, 1, -1, 0, 0, 0]],
])('undo brings a turned picture back, %s', async (_, BBox, Matrix) => {
  const id = await open(
    await form((doc) => {
      const text = doc.getForm().createTextField('turned');
      text.addToPage(doc.getPage(0), { x: 20, y: 40, width: 24, height: 200 });
      text.acroField.dict.set(PDFName.of('V'), PDFHexString.fromText('eski'));
      const widget = text.acroField.getWidgets()[0]?.dict;
      widget?.set(PDFName.of('MK'), doc.context.obj({ R: 90 }));
      const own = doc.context.stream('0 g 14 9 40 14 re f', {
        Type: 'XObject',
        Subtype: 'Form',
        BBox,
        Matrix,
      });
      widget?.set(PDFName.of('AP'), doc.context.obj({ N: doc.context.register(own) }));
    }),
  );
  const before = await ink(id, 'turned');
  expect(before).toBeGreaterThan(1000);
  await adapter.setFormFieldValue(id, 'turned', 'yeni');
  await adapter.setFormFieldValue(id, 'turned', 'eski');
  expect(await ink(id, 'turned')).toBe(before);
  const again = await open((await adapter.save(id)).slice(0));
  expect(await ink(again, 'turned')).toBe(before);
});

describe('choices and buttons', () => {
  test('"Off" is a choice like any other', async () => {
    const id = await open(
      await form((doc) => {
        const light = doc.getForm().createDropdown('light');
        light.setOptions(['On', 'Off']);
        light.addToPage(doc.getPage(0), { x: 20, y: 200, width: 200, height: 24 });
        const way = doc.getForm().createRadioGroup('way');
        way.addOptionToPage('On', doc.getPage(0), { x: 20, y: 20, width: 12, height: 12 });
        way.addOptionToPage('Off', doc.getPage(0), { x: 60, y: 20, width: 12, height: 12 });
      }),
    );
    await adapter.setFormFieldValue(id, 'light', 'Off');
    await adapter.setFormFieldValue(id, 'way', 'Off');
    expect(await ink(id, 'way', 1)).toBeGreaterThan(2 * (await ink(id, 'way')));
    const again = await open((await adapter.save(id)).slice(0));
    expect((await field(again, 'light')).value).toBe('Off');
    expect((await field(again, 'way')).value).toBe('Off');
  });

  test('two choices that read alike store what each stands for', async () => {
    const id = await open(
      await form((doc) => {
        const other = doc.getForm().createDropdown('other');
        other.setOptions(['x']);
        other.addToPage(doc.getPage(0), { x: 20, y: 200, width: 200, height: 24 });
        const pair = (a: string, b: string) => [PDFString.of(a), PDFString.of(b)];
        other.acroField.dict.set(
          PDFName.of('Opt'),
          doc.context.obj([pair('a', 'Other'), pair('b', 'Other')]),
        );
      }),
    );
    const { options = [] } = await field(id, 'other');
    expect(new Set(options).size).toBe(2);
    await adapter.setFormFieldValue(id, 'other', options[1]);
    const { dict } = await dictOf(id, 'other');
    expect(stored(dict)).toBe('b');
    const again = await open((await adapter.save(id)).slice(0));
    expect((await field(again, 'other')).value).toBe(options[1]);
  });

  test('of radio buttons that stand for one thing, the one pressed is on', async () => {
    const id = await open(
      await form((doc) => {
        const way = doc.getForm().createRadioGroup('way');
        for (const [i, x] of [20, 60].entries())
          way.addOptionToPage(`w${i}`, doc.getPage(0), { x, y: 20, width: 12, height: 12 });
        way.acroField.dict.set(
          PDFName.of('Opt'),
          doc.context.obj([PDFString.of('same'), PDFString.of('same')]),
        );
      }),
    );
    const second = (await field(id, 'way')).widgets?.[1]?.exportValue;
    await adapter.setFormFieldValue(id, 'way', second);
    expect(await ink(id, 'way', 1)).toBeGreaterThan(2 * (await ink(id, 'way')));
    const { doc } = await dictOf(id, 'way');
    const states = doc.getForm().getField('way').acroField.getWidgets();
    expect(states.map((w) => String(w.getAppearanceState()))).toEqual(['/Off', '/1']);
  });
});

describe('facts', () => {
  test('one broken box does not take the form along', async () => {
    const id = await open(
      await form((doc) => {
        prefilled(doc, 'name', 'x');
        for (const [i, key] of ['MK', 'BS', 'AP', 'Rect', 'Border'].entries()) {
          prefilled(doc, key, 'x', 20 + i * 30);
          const widget = doc.getForm().getField(key).acroField.getWidgets()[0]?.dict;
          widget?.set(PDFName.of(key), PDFNumber.of(3));
        }
      }),
    );
    expect((await adapter.listFormFields(id)).map((f) => f.name)).toHaveLength(6);
    await adapter.setFormFieldValue(id, 'name', 'Ankara');
    expect(stored((await dictOf(id, 'name')).dict)).toBe('Ankara');
    // Nor is it in the way of writing the form into the pages.
    await adapter.save(id, { flattenForms: true });
  });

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
