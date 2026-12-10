/**
 * Where hits land when a glyph's text and its run's text disagree, on the real PDFium worker:
 * a ligature whose ToUnicode is several characters (made here, and the LaTeX-like corpus page
 * with its fi and fl glyphs) and letters written with a combining mark. PDFium reports a
 * ligature as one character per letter, each with the whole ligature's box, so a query that
 * starts or ends inside it takes the whole ligature, and the hits after it are not shifted.
 */
/// <reference types="vite/client" />
import type { Rect, SourceId } from '@pdf-editor/document-model';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import latexUrl from '../../../../test/fixtures/text-edit-corpus/latex-justified.pdf?url';
import { getEngineService } from '../engine';
import { unionRect } from '../engine/clipped-repaint';
import { bootTestEngine } from '../workspace/test-engine';
import { normalizeQuery, type PageRun, pageMatches } from './match';

const ANY = { matchCase: false, wholeWord: false };

/**
 * A one-page PDF in Helvetica, 24 pt, one line per entry of `lines` (content-stream operators),
 * whose ToUnicode maps the codes of `cmap` (one character each) to its texts.
 */
function handPdf(lines: readonly string[], cmap: Readonly<Record<string, string>>): File {
  const hex = (text: string) =>
    Array.from(text, (c) => (c.codePointAt(0) ?? 0).toString(16).padStart(4, '0')).join('');
  const entries = Object.entries(cmap).map(
    ([code, text]) => `<${code.charCodeAt(0).toString(16).padStart(2, '0')}> <${hex(text)}>`,
  );
  const toUnicode = [
    '/CIDInit /ProcSet findresource begin 12 dict begin begincmap',
    '/CMapName /T def /CMapType 2 def',
    '1 begincodespacerange <00> <FF> endcodespacerange',
    `${entries.length} beginbfchar`,
    ...entries,
    'endbfchar endcmap CMapName currentdict /CMap defineresource pop end end',
  ].join('\n');
  const content = `BT /F1 24 Tf 72 700 Td 30 TL ${lines.join(' T* ')} ET`;
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding /ToUnicode 6 0 R >>',
    `<< /Length ${toUnicode.length} >>\nstream\n${toUnicode}\nendstream`,
  ];
  let pdf = '%PDF-1.7\n';
  const offsets: number[] = [];
  objects.forEach((body, i) => {
    offsets.push(pdf.length);
    pdf += `${i + 1} 0 obj\n${body}\nendobj\n`;
  });
  const xref = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets) pdf += `${String(offset).padStart(10, '0')} 00000 n \n`;
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return new File([new TextEncoder().encode(pdf)], 'hand.pdf', { type: 'application/pdf' });
}

async function openSource(file: File): Promise<SourceId> {
  const opened = await getEngineService().open(file);
  if (!opened.ok) throw new Error(opened.error.message);
  return opened.value.id;
}

async function runsOf(source: SourceId): Promise<readonly PageRun[]> {
  const text = await getEngineService().getPageText(source, 0);
  if (!text.ok) throw new Error(text.error.message);
  return text.value;
}

/** The union of the engine's boxes of glyphs `from` to `to` (inclusive) of `run`. */
function boxOf(run: PageRun, from: number, to: number): Rect {
  const boxes = run.glyphs.slice(from, to + 1).map((glyph) => glyph.rect);
  return boxes.reduce(unionRect);
}

/** The glyph texts whose box centres lie in the hit's rectangles, in page order. */
function textUnder(runs: readonly PageRun[], rects: readonly Rect[]): string {
  let text = '';
  for (const run of runs) {
    for (const { text: t, rect } of run.glyphs) {
      const x = rect.x + rect.width / 2;
      const y = rect.y + rect.height / 2;
      if (rects.some((r) => x >= r.x && x <= r.x + r.width && y >= r.y && y <= r.y + r.height))
        text += t;
    }
  }
  return text;
}

describe('hit rectangles over ligatures and combining marks', () => {
  let hand: SourceId;
  let latex: SourceId;

  beforeAll(async () => {
    bootTestEngine();
    // X is an "ffi" ligature, Z an i with a combining dot above, W a g with a combining breve.
    hand = await openSource(
      handPdf(['(oXce and oXce) Tj', '(Zstanbul daW) Tj'], {
        X: 'ffi',
        Z: 'i̇',
        W: 'ğ',
      }),
    );
    const bytes = await (await fetch(latexUrl)).arrayBuffer();
    latex = await openSource(new File([bytes], 'latex-justified.pdf'));
  }, 60_000);

  afterAll(async () => {
    await getEngineService().close(hand);
    await getEngineService().close(latex);
  });

  it('covers the right glyphs before, inside and after a three-letter ligature', async () => {
    const runs = await runsOf(hand);
    const line = runs[0] as PageRun;
    expect(line.text).toBe('office and office');
    // o, then f f i sharing the ligature's one box, then c, e: glyphs 0-5 and 11-16.
    expect(line.glyphs.slice(1, 4).map((g) => g.rect)).toEqual(
      Array.from({ length: 3 }, () => line.glyphs[1]?.rect),
    );
    const expected: Record<string, [number, number][]> = {
      office: [
        [0, 5],
        [11, 16],
      ],
      // Starting or ending inside the ligature takes all of it.
      fic: [
        [1, 4],
        [12, 15],
      ],
      ice: [
        [1, 5],
        [12, 16],
      ],
      // After the ligature: not shifted.
      ce: [
        [4, 5],
        [15, 16],
      ],
      and: [[7, 9]],
    };
    for (const [query, spans] of Object.entries(expected)) {
      expect(pageMatches(runs, query, ANY), query).toEqual(
        spans.map(([from, to]) => [boxOf(line, from, to)]),
      );
    }
  });

  it('covers a letter written with a combining mark, mark included', async () => {
    const runs = await runsOf(hand);
    const line = runs[1] as PageRun;
    expect(line.text).toBe('i̇stanbul dağ'.normalize('NFD'));
    // i, the dot, s t a n b u l, space, d a, g, the breve: glyphs 0-8 and 10-13.
    expect(pageMatches(runs, 'İstanbul', ANY)).toEqual([[boxOf(line, 0, 8)]]);
    expect(pageMatches(runs, 'istanbul', ANY)).toEqual([[boxOf(line, 0, 8)]]);
    expect(pageMatches(runs, 'dağ'.normalize('NFD'), ANY)).toEqual([[boxOf(line, 10, 13)]]);
    expect(pageMatches(runs, 'bul', ANY)).toEqual([[boxOf(line, 6, 8)]]);
  });

  it('places hits on the fi and fl ligatures of a LaTeX-like page, and later words on the line', async () => {
    const runs = await runsOf(latex);
    const under = (query: string) =>
      pageMatches(runs, normalizeQuery(query), ANY).map((rects) => textUnder(runs, rects));
    const floats = under('float');
    expect(floats.length).toBeGreaterThan(1);
    expect(new Set(floats)).toEqual(new Set(['float']));
    // Inside the ligature: the whole fl comes with it; after it: exactly the letters.
    expect(under('loat')).toEqual(floats);
    expect(under('oat')).toEqual(floats.map(() => 'oat'));
    expect(under('first')).toEqual(under('irst').map(() => 'first'));
    // A word after a ligature on the same line lands on its own letters.
    expect(under('pressure sensor')).toEqual(['pressuresensor']);
    expect(under('fishermen had always')).toEqual(['fishermenhadalways']);
  });
});
