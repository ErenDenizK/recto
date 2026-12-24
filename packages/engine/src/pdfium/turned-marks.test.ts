/**
 * DSN-164 against the real PDFium: an underline runs at the foot of its words and a strikethrough
 * through their middle whichever way the words are drawn on the page, in the file as saved, also
 * after an update and after a removed mark is put back.
 */
import { decodePDFRawStream, PDFDict, PDFDocument, PDFName, PDFRawStream } from '@cantoo/pdf-lib';
import type { Rect, SourceId } from '@pdf-editor/document-model';
import { afterAll, beforeAll, expect, test } from 'vitest';

import { sid, wasmUrl } from '../../test/helpers';
import { checkAnnotationConformance } from '../annotations/conformance';
import type { MarkupAnnotation } from '../types';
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
  await adapter.destroy();
});

/** The words' own matrix, by the quarter turns they are drawn at. */
const DRAWN = ['1 0 0 1 150 400', '0 1 -1 0 300 200', '-1 0 0 -1 400 400', '0 -1 1 0 200 500'];

/** A page for each turn, each with /Rotate `rotate`: two lines of words. */
function pages(rotate: number): ArrayBuffer {
  const stream = (body: string) => `<< /Length ${body.length} >>\nstream\n${body}\nendstream`;
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    `<< /Type /Pages /Kids [${DRAWN.map((_, i) => `${4 + 2 * i} 0 R`).join(' ')}] /Count 4 >>`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    ...DRAWN.flatMap((matrix, i) => [
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 500 600] /Rotate ${rotate} /Contents ${5 + 2 * i} 0 R /Resources << /Font << /F1 3 0 R >> >> >>`,
      stream(
        `q ${matrix} cm BT /F1 20 Tf 1 0 0 1 0 0 Tm (Upper words) Tj 1 0 0 1 0 -40 Tm (Lower words) Tj ET Q`,
      ),
    ]),
  ];
  let out = '%PDF-1.7\n';
  const at = objects.map((body, i) => {
    const offset = out.length;
    out += `${i + 1} 0 obj\n${body}\nendobj\n`;
    return offset;
  });
  const xref = out.length;
  const rows = at.map((offset) => `${String(offset).padStart(10, '0')} 00000 n \n`).join('');
  out += `xref\n0 ${at.length + 1}\n0000000000 65535 f \n${rows}trailer\n<< /Size ${at.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return new TextEncoder().encode(out).buffer;
}

/** The kind, quads and line segments of every mark on the page, as saved. */
async function saved(id: SourceId, pageIndex: number) {
  const bytes = await adapter.save(id);
  expect((await checkAnnotationConformance(new Uint8Array(bytes))).problems).toEqual([]);
  const doc = await PDFDocument.load(bytes);
  const annots = doc.getPage(pageIndex).node.Annots();
  return (annots?.asArray() ?? []).map((ref) => {
    const annot = doc.context.lookup(ref, PDFDict);
    const ap = annot.lookup(PDFName.of('AP'), PDFDict).lookup(PDFName.of('N'));
    if (!(ap instanceof PDFRawStream)) throw new Error('no appearance');
    const content = new TextDecoder().decode(decodePDFRawStream(ap).decode());
    return {
      kind: annot.get(PDFName.of('Subtype'))?.toString(),
      quads:
        annot
          .get(PDFName.of('QuadPoints'))
          ?.toString()
          .match(/[\d.]+/g)
          ?.map(Number) ?? [],
      lines: [...content.matchAll(/([\d.]+) ([\d.]+) m\s+([\d.]+) ([\d.]+) l/g)].map((found) =>
        found.slice(1).map(Number),
      ),
      red: /^(?:\/GS gs )?\.?0?\.?85\d* /m.test(content),
    };
  });
}

/** Where the words' foot and middle run, from their start to their end. */
function lineOf({ x, y, width: w, height: h }: Rect, turn: number, foot: boolean) {
  const [cx, cy] = [x + w / 2, y + h / 2];
  if (turn === 0) return foot ? [x, y + 1, x + w, y + 1] : [x, cy, x + w, cy];
  if (turn === 1) return foot ? [x + w - 1, y, x + w - 1, y + h] : [cx, y, cx, y + h];
  if (turn === 2) return foot ? [x + w, y + h - 1, x, y + h - 1] : [x + w, cy, x, cy];
  return foot ? [x + 1, y + h, x + 1, y] : [cx, y + h, cx, y];
}

const near = (got: readonly number[] | undefined, want: readonly number[]) => {
  expect(got).toHaveLength(want.length);
  want.forEach((v, i) => {
    expect(got?.[i]).toBeCloseTo(v, 1);
  });
};

test.each([0, 90, 180, 270])('lines run along words however drawn, /Rotate %i', async (rotate) => {
  const id = sid(`turned-marks-${rotate}`);
  await adapter.open(id, pages(rotate));
  for (const turn of [0, 1, 2, 3]) {
    const quads = (await adapter.getPageText(id, turn)).map((run) => run.rect);
    expect(quads).toHaveLength(2);
    const [upper, lower] = quads as [Rect, Rect];
    for (const kind of ['underline', 'strikeout'] as const) {
      const mark = await adapter.createAnnotation(id, {
        kind,
        pageIndex: turn,
        rect: upper,
        quads,
        color: '#DB1C22',
      });
      const read = (mark as MarkupAnnotation).quads;
      quads.forEach((q, i) => {
        const back = read[i];
        near(
          [back?.x ?? 0, back?.y ?? 0, back?.width ?? 0, back?.height ?? 0],
          [q.x, q.y, q.width, q.height],
        );
      });
      // Another colour and back, then taken away and put back: undo's two ways.
      await adapter.updateAnnotation(id, { ...mark, color: '#111111' });
      const again = await adapter.updateAnnotation(id, { ...mark, color: '#DB1C22' });
      await adapter.deleteAnnotation(id, turn, mark.id);
      await adapter.createAnnotation(id, again);
    }
    const marks = await saved(id, turn);
    expect(marks.map((mark) => mark.kind)).toEqual(['/Underline', '/StrikeOut']);
    marks.forEach((mark, k) => {
      expect(mark.red).toBe(true);
      near(mark.lines[0], lineOf(upper, turn, k === 0));
      near(mark.lines[1], lineOf(lower, turn, k === 0));
      // The first corner is the words' own upper left, the next their upper right.
      const { x, y, width: w, height: h } = upper;
      const corners = [
        [x, y + h, x + w, y + h],
        [x, y, x, y + h],
        [x + w, y, x, y],
        [x + w, y + h, x + w, y],
      ];
      near(mark.quads.slice(0, 4), corners[turn] ?? []);
    });
  }
});

test('a mark over no words stays as it was', async () => {
  const id = sid('turned-marks-none');
  await adapter.open(id, pages(0));
  const empty = { x: 20, y: 20, width: 60, height: 20 };
  await adapter.createAnnotation(id, {
    kind: 'underline',
    pageIndex: 1,
    rect: empty,
    quads: [empty],
    color: '#DB1C22',
  });
  near((await saved(id, 1))[0]?.lines[0], [20, 21, 80, 21]);
});
