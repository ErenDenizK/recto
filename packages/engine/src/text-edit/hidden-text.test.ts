/**
 * Text of a layer that is switched off is no text of the page to edit (TXT-30): neither under
 * the layer's mark nor in a form that belongs to it, while text without ink of its own (an OCR
 * layer) stays; and the text beside it still takes an edit, tried and made.
 */
import { PDFDocument, PDFName } from '@cantoo/pdf-lib';
import { afterAll, beforeAll, expect, test, vi } from 'vitest';

import { toBuffer } from '../../test/helpers';
import { createHarness, type Harness } from './test-helpers';

let h: Harness;

beforeAll(async () => {
  h = await createHarness();
});

afterAll(async () => {
  await h.adapter.destroy();
});

/** Two layers of one name, the first switched off, and a form on it. */
async function layered(): Promise<ArrayBuffer> {
  const doc = await PDFDocument.create();
  const ctx = doc.context;
  const page = doc.addPage([400, 300]);
  const layer = () => ctx.register(ctx.obj({ Type: 'OCG', Name: ctx.obj('Prices') }));
  const [off, on] = [layer(), layer()];
  const F1 = ctx.register(ctx.obj({ Type: 'Font', Subtype: 'Type1', BaseFont: 'Helvetica' }));
  const form = ctx.register(
    ctx.stream('BT /F1 14 Tf 30 60 Td (Stamp not shown) Tj ET', {
      Type: 'XObject',
      Subtype: 'Form',
      BBox: [0, 0, 400, 300],
      Resources: { Font: { F1 } },
      OC: off,
    }),
  );
  page.node.set(
    PDFName.of('Resources'),
    ctx.obj({
      Font: { F1 },
      Properties: { Off: off, On: on },
      XObject: { Hidden: form },
    }),
  );
  const line = (text: string, y: number, mode = 0) =>
    `BT ${mode} Tr /F1 14 Tf 30 ${y} Td (${text}) Tj ET`;
  page.node.set(
    PDFName.of('Contents'),
    ctx.register(
      ctx.stream(
        [
          line('Shown to all', 240),
          `/OC /Off BDC ${line('Internal price 480', 200)} EMC`,
          `/OC /On BDC ${line('Public price 520', 160)} EMC`,
          `/OC /On BDC ${line('Read by a machine', 120, 3)} EMC`,
          '0 Tr /Hidden Do',
        ].join('\n'),
      ),
    ),
  );
  doc.catalog.set(
    PDFName.of('OCProperties'),
    ctx.obj({ OCGs: [off, on], D: { OFF: [off], ON: [on] } }),
  );
  return toBuffer(await doc.save());
}

test('text the page does not show is neither a run nor a paragraph', async () => {
  const id = await h.open(await layered());
  const shown = ['Shown to all', 'Public price 520', 'Read by a machine'];
  expect((await h.editor.locateRuns(id, 0)).map((r) => r.text)).toEqual(shown);
  const blocks = await h.editor.analyzeParagraphs(id, 0);
  expect(blocks.map((b) => b.text)).toEqual(expect.arrayContaining(shown.slice(0, 2)));
  expect(blocks.map((b) => b.text).join()).not.toMatch(/Internal|Stamp/);
  await h.adapter.close(id);
});

test('the text beside it is edited, and nothing hidden comes to light', async () => {
  const id = await h.open(await layered());
  const block = (await h.editor.analyzeParagraphs(id, 0)).find((b) => b.text.startsWith('Public'));
  if (!block) throw new Error('no paragraph');
  const edit = {
    ref: block.ref,
    text: 'Public price 530',
    caretSpan: { start: 13, end: 16 },
  };
  expect((await h.editor.applyParagraphEdit(id, 0, edit, { commit: false })).committed).toBe(false);
  expect((await h.editor.applyParagraphEdit(id, 0, edit, { commit: true })).committed).toBe(true);
  const texts = (await h.editor.locateRuns(id, 0)).map((r) => r.text);
  expect(texts.join('|')).toContain('Public price 530');
  expect(texts.join('|')).not.toMatch(/Internal|Stamp/);
  await h.adapter.close(id);
});

test('an edit draws no piece again but its own', async () => {
  const id = await h.open(await layered());
  await h.editor.locateRuns(id, 0);
  // Only the drawing of a piece asks where a point of the page lies.
  const corners = vi.spyOn(h.host.module, 'FPDF_PageToDevice');
  try {
    const edit = async (from: string, text: string) => {
      const block = (await h.editor.analyzeParagraphs(id, 0)).find((b) => b.text === from);
      if (!block) throw new Error('no paragraph');
      const caretSpan = { start: from.lastIndexOf(' ') + 1, end: from.length };
      const change = { ref: block.ref, text, caretSpan };
      const done = await h.editor.applyParagraphEdit(id, 0, change, { commit: true });
      expect(done.committed).toBe(true);
      await h.editor.locateRuns(id, 0);
    };
    await edit('Shown to all', 'Shown to many');
    expect(corners).not.toHaveBeenCalled();
    await edit('Public price 520', 'Public price 5200');
    expect(corners).toHaveBeenCalled();
  } finally {
    corners.mockRestore();
  }
  await h.adapter.close(id);
});
