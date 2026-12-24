/**
 * DSN-162 against the real PDFium: a page's text as it is drawn leaves out what a layer that is
 * off keeps from it, marked in the page or on a Form XObject, and nothing else; read without
 * `drawn`, as redaction reads it, all of it is there.
 */
import type { SourceId } from '@pdf-editor/document-model';
import { afterAll, beforeAll, expect, test } from 'vitest';

import { sid, wasmUrl } from '../../test/helpers';
import { createHostedEngine } from './host';
import { PdfiumAdapter } from './pdfium-adapter';

let adapter: PdfiumAdapter;

beforeAll(async () => {
  const host = await createHostedEngine({ wasm: wasmUrl });
  adapter = new PdfiumAdapter({
    wasmUrl,
    engineFactory: () => host.engine,
    rawTask: (source, fn, options) => host.withRawTask(source, fn, options),
  });
});
afterAll(async () => {
  await adapter.destroy?.();
});

const stream = (dict: string, body: string) =>
  `<< ${dict} /Length ${body.length} >>\nstream\n${body}\nendstream`;
const line = (y: number, words: string, mode = 0) =>
  `BT /F1 12 Tf ${mode} Tr 1 0 0 1 72 ${y} Tm (${words}) Tj ET`;

/** One page. Layers 6 and 7 have one name; 6 is off, 7 on. */
function layered(): ArrayBuffer {
  const form =
    '/Type /XObject /Subtype /Form /BBox [0 0 612 792] /Resources << /Font << /F1 5 0 R >> >>';
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R /OCProperties << /OCGs [6 0 R 7 0 R] /D << /OFF [6 0 R] >> >> >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> /Properties << /P0 6 0 R /P1 7 0 R >> /XObject << /X0 8 0 R /X1 9 0 R /X2 10 0 R >> >> >>',
    stream(
      '',
      [
        line(700, 'always here'),
        `/OC /P0 BDC ${line(680, 'internal price 480')} EMC`,
        `/OC /P1 BDC ${line(660, 'public price 520')} EMC`,
        '/X0 Do /X1 Do /X2 Do',
        line(500, 'recognised', 3),
      ].join('\n'),
    ),
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    '<< /Type /OCG /Name (Prices) >>',
    '<< /Type /OCG /Name (Prices) >>',
    stream(`${form} /OC 6 0 R`, line(600, 'hidden stamp')),
    stream(form, line(580, 'plain stamp')),
    stream(form, line(560, 'recognised in a form', 3)),
  ];
  let out = '%PDF-1.7\n';
  const at = objects.map((body, i) => {
    const offset = out.length;
    out += `${i + 1} 0 obj\n${body}\nendobj\n`;
    return offset;
  });
  const xref = out.length;
  out += `xref\n0 ${at.length + 1}\n0000000000 65535 f \n`;
  for (const offset of at) out += `${String(offset).padStart(10, '0')} 00000 n \n`;
  out += `trailer\n<< /Size ${at.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return new TextEncoder().encode(out).buffer;
}

test('text on a layer that is off is not drawn text', async () => {
  const id: SourceId = sid('layered');
  await adapter.open(id, layered());
  const lines = async (options?: { drawn: boolean }) =>
    (await adapter.getPageText(id, 0, options)).map((run) => run.text);
  const drawn = [
    'always here',
    'public price 520',
    'plain stamp',
    'recognised in a form',
    'recognised',
  ];
  expect(await lines({ drawn: true })).toEqual(drawn);
  // Read again: the page is as it was.
  expect(await lines({ drawn: true })).toEqual(drawn);
  expect(await lines()).toEqual([
    'always here',
    'internal price 480',
    'public price 520',
    'hidden stamp',
    'plain stamp',
    'recognised in a form',
    'recognised',
  ]);
});
