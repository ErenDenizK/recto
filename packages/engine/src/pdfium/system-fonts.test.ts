/**
 * Letters of fonts the file does not carry (PF-45): the ones PDFium's own faces lack are drawn in
 * the app's, at Arial's, Times's and Courier's widths, and a face is fetched only for a file that
 * needs one. Every page here is written by hand, one letter to a cell, and a letter counts as
 * shown when its cell has ink.
 */
import { init, type WrappedPdfiumModule } from '@embedpdf/pdfium';
import { afterAll, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';

import { makePdf, sid, wasmUrl } from '../../test/helpers';
import { loadPageFace, type PageFace, pageFaceFor } from '../fonts/page-faces';
import { createPdfiumProxy, type PdfiumProxy } from '../worker/pdfium-proxy';
import type { PdfiumHeap } from './host/memory';
import { installSystemFonts, lettersMissing } from './system-fonts';

const CELL = 20;

/** A PDF of `objects`, numbered from 1, the first the catalog. */
function rawPdf(objects: readonly string[]): ArrayBuffer {
  let out = '%PDF-1.7\n';
  const offsets = objects.map((body, i) => {
    const at = out.length;
    out += `${i + 1} 0 obj\n${body}\nendobj\n`;
    return at;
  });
  const xref = out.length;
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const at of offsets) out += `${String(at).padStart(10, '0')} 00000 n \n`;
  out += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Uint8Array.from(out, (c) => c.charCodeAt(0)).buffer;
}

/** One page for each of `pages`, all in `font`: `letters` codes, one to a cell. */
function lettersPdf(font: string, pages: readonly (readonly number[])[], mode = 0): ArrayBuffer {
  const count = pages.length;
  return rawPdf([
    '<< /Type /Catalog /Pages 2 0 R >>',
    `<< /Type /Pages /Count ${count} /Kids [${pages.map((_, i) => `${4 + i * 2} 0 R`).join(' ')}] >>`,
    font,
    ...pages.flatMap((letters, i) => {
      const shown = letters.map(
        (code, at) => `1 0 0 1 ${at * CELL + 4} 6 Tm <${code.toString(16).padStart(2, '0')}> Tj`,
      );
      const stream = `BT /F 14 Tf ${mode} Tr ${shown.join(' ')} ET`;
      const box = `[0 0 ${letters.length * CELL} ${CELL}]`;
      return [
        `<< /Type /Page /Parent 2 0 R /MediaBox ${box} /Contents ${5 + i * 2} 0 R /Resources << /Font << /F 3 0 R >> >> >>`,
        `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
      ];
    }),
  ]);
}

/**
 * One page of twenty cells with `content` on it; `page` and `catalog` are entries more, and the
 * objects of `extra` are numbered from 6.
 */
function pagePdf(
  font: string,
  content: string,
  { page = '', catalog = '', extra = [] as readonly string[] } = {},
): ArrayBuffer {
  return rawPdf([
    `<< /Type /Catalog /Pages 2 0 R ${catalog} >>`,
    '<< /Type /Pages /Count 1 /Kids [4 0 R] >>',
    font,
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${20 * CELL} ${CELL}] /Contents 5 0 R ` +
      `/Resources << /Font << /F 3 0 R >> /Properties << /L 6 0 R >> /XObject << /X 7 0 R >> >> ${page} >>`,
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
    ...extra,
  ]);
}
/** `codes` in the cell `at`. */
const show = (codes: string, at = 0) =>
  `BT /F 14 Tf 1 0 0 1 ${at * CELL + 4} 6 Tm <${codes}> Tj ET`;

/** ğ, ş, İ, Ğ, Ş, ı as Windows-1254 has them, over the encoding a writer names. */
const TURKISH = [0xf0, 0xfe, 0xdd, 0xd0, 0xde, 0xfd];
const TURKISH_NAMES =
  '/Differences [208 /Gbreve 221 /Idotaccent /Scedilla 240 /gbreve 253 /dotlessi /scedilla]';
/** α, Ω, ж, Я. */
const GREEK_AND_CYRILLIC = [0xe1, 0xe2, 0xe3, 0xe4];
const GREEK_AND_CYRILLIC_NAMES = '/Differences [225 /alpha /Omega /afii10072 /afii10049]';

const type1 = (name: string, differences = TURKISH_NAMES) =>
  `<< /Type /Font /Subtype /Type1 /BaseFont /${name} /Encoding << /BaseEncoding /WinAnsiEncoding ${differences} >> >>`;
const trueType = (name: string) =>
  `<< /Type /Font /Subtype /TrueType /BaseFont /${name} /FirstChar 32 /LastChar 255 /Widths [${Array(224).fill(600).join(' ')}] ` +
  `/Encoding << /BaseEncoding /WinAnsiEncoding ${TURKISH_NAMES} >> /FontDescriptor << /Type /FontDescriptor /FontName /${name} /Flags 32 ` +
  `/FontBBox [0 -200 1000 900] /ItalicAngle 0 /Ascent 900 /Descent -200 /CapHeight 700 /StemV 80 >> >>`;
/** Two of the kana, in the encoding of Windows. */
const KANA = [0x82a0, 0x82a2];
const JAPANESE =
  '<< /Type /Font /Subtype /Type0 /BaseFont /MS-Gothic /Encoding /90ms-RKSJ-H /DescendantFonts [<< /Type /Font /Subtype /CIDFontType2 ' +
  '/BaseFont /MS-Gothic /CIDSystemInfo << /Registry (Adobe) /Ordering (Japan1) /Supplement 2 >> /DW 1000 /FontDescriptor << /Type /FontDescriptor ' +
  '/FontName /MS-Gothic /Flags 4 /FontBBox [0 -136 1000 859] /ItalicAngle 0 /Ascent 859 /Descent -140 /CapHeight 679 /StemV 80 >> >>] >>';

/** The faces asked for since the test began; `offline` answers none. */
let asked: PageFace[];
let offline = false;
let broken = false;

async function pdfium(): Promise<WrappedPdfiumModule> {
  const module = await init({ wasmBinary: await (await fetch(wasmUrl)).arrayBuffer() });
  module.PDFiumExt_Init();
  installSystemFonts(module, (face) => {
    asked.push(face);
    if (broken) throw new Error('broken');
    return offline ? undefined : loadPageFace(face);
  });
  return module;
}

let module: WrappedPdfiumModule;
let engine: PdfiumProxy;
const heap = () => module.pdfium as unknown as PdfiumHeap;

beforeAll(async () => {
  module = await pdfium();
  engine = createPdfiumProxy(
    new Worker(new URL('../worker/pdfium.worker.ts', import.meta.url), { type: 'module' }),
    { wasmUrl },
  );
});
afterAll(() => engine.destroy());
beforeEach(() => {
  asked = [];
  offline = false;
  broken = false;
});

interface Drawn {
  /** Per page, how many of its cells have ink. */
  readonly inked: readonly number[];
  /** Per page, whether its document was known to lack letters once it was drawn. */
  readonly missing: readonly boolean[];
}

function draw(bytes: ArrayBuffer, password = ''): Drawn {
  const { wasmExports } = module.pdfium;
  const file = wasmExports.malloc(bytes.byteLength);
  heap().HEAPU8.set(new Uint8Array(bytes), file);
  const doc = module.FPDF_LoadMemDocument(file, bytes.byteLength, password);
  const inked: number[] = [];
  const missing: boolean[] = [];
  for (let index = 0; index < module.FPDF_GetPageCount(doc); index++) {
    const page = module.FPDF_LoadPage(doc, index);
    const width = module.FPDF_GetPageWidthF(page);
    const bitmap = module.FPDFBitmap_Create(width, CELL, 0);
    module.FPDFBitmap_FillRect(bitmap, 0, 0, width, CELL, 0xffffffff);
    module.FPDF_RenderPageBitmap(bitmap, page, 0, 0, width, CELL, 0, 0);
    const start = module.FPDFBitmap_GetBuffer(bitmap);
    const pixels = heap().HEAPU8.slice(start, start + width * CELL * 4);
    const cells = new Set<number>();
    for (let i = 0; i < pixels.length; i += 4) {
      if ((pixels[i] as number) < 128) cells.add(Math.floor(((i / 4) % width) / CELL));
    }
    inked.push(cells.size);
    missing.push(lettersMissing(module, doc));
    module.FPDFBitmap_Destroy(bitmap);
    module.FPDF_ClosePage(page);
  }
  module.FPDF_CloseDocument(doc);
  wasmExports.free(file);
  return { inked, missing };
}

describe('the face of the same kind', () => {
  const ask = (name: string, weight = 400, italic = false, pitchFamily = 0) =>
    pageFaceFor({ name, weight, italic, pitchFamily });

  test.each<[string, PageFace]>([
    [ask('Helvetica'), 'Arimo-Regular'],
    [ask('Arial', 700), 'Arimo-Bold'],
    // PDFium slants it.
    [ask('Arial', 400, true), 'Arimo-Regular'],
    [ask('Times-Roman'), 'Tinos-Regular'],
    [ask('Times New Roman', 700), 'Tinos-Bold'],
    [ask('Times-Italic', 400, true), 'Tinos-Italic'],
    [ask('Times-BoldItalic', 700, true), 'Tinos-BoldItalic'],
    [ask('Courier', 700), 'JetBrainsMono-Regular'],
    // A name that says nothing: the font's own flags do.
    [ask('F1', 400, false, 16), 'Tinos-Regular'],
    [ask('F1', 400, false, 1), 'JetBrainsMono-Regular'],
  ])('%s', (face, expected) => {
    expect(face).toBe(expected);
  });
});

describe('letters PDFium has no glyph for', () => {
  test.each([
    ['Helvetica', type1('Helvetica'), 'Arimo-Regular'],
    ['Times-Bold', type1('Times-Bold'), 'Tinos-Bold'],
    ['Courier', type1('Courier'), 'JetBrainsMono-Regular'],
    ['Arial, TrueType', trueType('Arial'), 'Arimo-Regular'],
  ])('Turkish in %s is drawn, every letter', (_, font, face) => {
    expect(draw(lettersPdf(font, [TURKISH]))).toEqual({ inked: [6], missing: [false] });
    expect(new Set(asked)).toEqual(new Set([face]));
  });

  test('Greek and Cyrillic are drawn', () => {
    const font = type1('Helvetica', GREEK_AND_CYRILLIC_NAMES);
    expect(draw(lettersPdf(font, [GREEK_AND_CYRILLIC]))).toEqual({ inked: [4], missing: [false] });
  });

  test('a letter first used on a later page is drawn: the font could say it all along', () => {
    const pdf = lettersPdf(type1('Helvetica'), [[0x61, 0x62], TURKISH]);
    expect(draw(pdf).inked).toEqual([2, 6]);
  });

  test('so is one that the font has among the codes of control signs', () => {
    const font = type1('Helvetica', '/Differences [128 /gbreve /scedilla 1 /Scedilla]');
    const pdf = lettersPdf(font, [[0x61], [128, 129, 1]]);
    expect(draw(pdf)).toEqual({ inked: [1, 3], missing: [false, false] });
  });

  test.each([450, 20_000])('a page in an article of %i parts is read as any other', (count) => {
    const beads = Array.from({ length: count }, (_, i) => {
      const [next, last] = [6 + ((i + 1) % count), 6 + ((i + count - 1) % count)];
      return `<< /Type /Bead /N ${next} 0 R /V ${last} 0 R /P 4 0 R /R [0 0 9 9] >>`;
    });
    const pdf = pagePdf(type1('Helvetica'), show('f0'), { page: '/B [6 0 R]', extra: beads });
    expect(draw(pdf)).toEqual({ inked: [1], missing: [false] });
  });

  test('a file with a password is read with it', () => {
    const { wasmExports } = module.pdfium;
    const plain = new Uint8Array(lettersPdf(type1('Helvetica'), [TURKISH]));
    const file = wasmExports.malloc(plain.length);
    heap().HEAPU8.set(plain, file);
    const doc = module.FPDF_LoadMemDocument(file, plain.length, '');
    module.EPDF_SetEncryption(doc, 'open', 'own', 0xffff);
    const writer = module.PDFiumExt_OpenFileWriter();
    module.PDFiumExt_SaveAsCopy(doc, writer);
    const size = module.PDFiumExt_GetFileWriterSize(writer);
    const out = wasmExports.malloc(size);
    module.PDFiumExt_GetFileWriterData(writer, out, size);
    const locked = heap().HEAPU8.slice(out, out + size).buffer;
    module.PDFiumExt_CloseFileWriter(writer);
    module.FPDF_CloseDocument(doc);
    wasmExports.free(out);
    wasmExports.free(file);
    expect(draw(locked, 'open')).toEqual({ inked: [6], missing: [false] });
  });

  test('a page copied out of its file keeps the face', () => {
    const { wasmExports } = module.pdfium;
    const bytes = lettersPdf(type1('Helvetica'), [TURKISH]);
    const file = wasmExports.malloc(bytes.byteLength);
    heap().HEAPU8.set(new Uint8Array(bytes), file);
    const doc = module.FPDF_LoadMemDocument(file, bytes.byteLength, '');
    module.FPDF_ClosePage(module.FPDF_LoadPage(doc, 0));
    const copy = module.FPDF_CreateNewDocument();
    module.FPDF_ImportPagesByIndex(copy, doc, 0, 0, 0);
    asked = [];
    module.FPDF_ClosePage(module.FPDF_LoadPage(copy, 0));
    expect(asked).toContain('Arimo-Regular');
    module.FPDF_CloseDocument(copy);
    module.FPDF_CloseDocument(doc);
    wasmExports.free(file);
  });

  test('with no widths in the file they stand as far apart as in Arial', () => {
    const { wasmExports } = module.pdfium;
    const text = 'BT /F 100 Tf 10 10 Td <f0fe61> Tj ET';
    const bytes = rawPdf([
      '<< /Type /Catalog /Pages 2 0 R >>',
      '<< /Type /Pages /Count 1 /Kids [4 0 R] >>',
      type1('Helvetica'),
      '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 400 200] /Contents 5 0 R /Resources << /Font << /F 3 0 R >> >> >>',
      `<< /Length ${text.length} >>\nstream\n${text}\nendstream`,
    ]);
    const file = wasmExports.malloc(bytes.byteLength);
    heap().HEAPU8.set(new Uint8Array(bytes), file);
    const doc = module.FPDF_LoadMemDocument(file, bytes.byteLength, '');
    const page = module.FPDF_LoadPage(doc, 0);
    const textPage = module.FPDFText_LoadPage(page);
    const at = wasmExports.malloc(16);
    const lefts = [0, 1, 2].map((i) => {
      module.FPDFText_GetCharOrigin(textPage, i, at, at + 8);
      return heap().HEAPF64[at / 8];
    });
    // ğ is 0.556 em wide in Arial and ş half an em.
    expect(lefts.map((left = 0) => Math.round(left))).toEqual([10, 66, 116]);
    module.FPDFText_ClosePage(textPage);
    module.FPDF_ClosePage(page);
    module.FPDF_CloseDocument(doc);
    wasmExports.free(at);
    wasmExports.free(file);
  });
});

describe('no face is fetched', () => {
  test('for English in fonts that are not embedded', () => {
    const font =
      '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>';
    expect(draw(lettersPdf(font, [[0x61, 0xe9, 0x80]]))).toEqual({ inked: [3], missing: [false] });
    expect(asked).toEqual([]);
  });

  test('for English in the encoding of a Mac, which has signs for sums', () => {
    const font =
      '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /MacRomanEncoding >>';
    expect(draw(lettersPdf(font, [[0x61, 0x8e]]))).toEqual({ inked: [2], missing: [false] });
    expect(asked).toEqual([]);
  });

  test('for a letter that says it is several signs, one of them a mark', () => {
    const map =
      '/CIDInit /ProcSet findresource begin 12 dict begin begincmap /CMapName /M def 1 begincodespacerange <00> <FF> endcodespacerange ' +
      '1 beginbfchar <69> <00690307> endbfchar endcmap end end';
    const text = 'BT /F 14 Tf 4 6 Td (i) Tj ET';
    const pdf = rawPdf([
      '<< /Type /Catalog /Pages 2 0 R >>',
      '<< /Type /Pages /Count 1 /Kids [4 0 R] >>',
      '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding /ToUnicode 6 0 R >>',
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${CELL} ${CELL}] /Contents 5 0 R /Resources << /Font << /F 3 0 R >> >> >>`,
      `<< /Length ${text.length} >>\nstream\n${text}\nendstream`,
      `<< /Length ${map.length} >>\nstream\n${map}\nendstream`,
    ]);
    expect(draw(pdf)).toEqual({ inked: [1], missing: [false] });
    expect(asked).toEqual([]);
  });

  test('for a file that carries its fonts', async () => {
    const face = loadPageFace('Tinos-Regular');
    if (face === undefined) throw new Error('No face');
    const pdf = await makePdf([], async (doc) => {
      const { default: fontkit } = await import('@cantoo/fontkit');
      doc.registerFontkit(fontkit);
      const font = await doc.embedFont(face, { subset: true });
      doc.addPage([60, CELL]).drawText('ğ', { x: 4, y: 6, size: 14, font });
    });
    expect(draw(pdf)).toEqual({ inked: [1], missing: [false] });
    expect(asked).toEqual([]);
  });
});

describe('letters that cannot be shown', () => {
  test('are known once the page with them is loaded, and not before', () => {
    const pdf = lettersPdf(JAPANESE, [[0x2020], KANA]);
    expect(draw(pdf)).toEqual({ inked: [0, 0], missing: [false, true] });
    expect(asked).toEqual([]);
  });

  test('do not count where the text is not to be seen', () => {
    expect(draw(lettersPdf(JAPANESE, [KANA], 3)).missing).toEqual([false]);
  });

  describe('on a layer', () => {
    const kana = show('82a082a2');
    const form = (content: string, layer = '') =>
      `<< /Type /XObject /Subtype /Form /BBox [0 0 ${20 * CELL} ${CELL}] ${layer} ` +
      `/Resources << /Font << /F 3 0 R >> /Properties << /L 6 0 R >> >> /Length ${content.length} >>\nstream\n${content}\nendstream`;
    const layered = (state: 'ON' | 'OFF', content: string, object = 'null') =>
      pagePdf(JAPANESE, content, {
        catalog: `/OCProperties << /OCGs [6 0 R] /D << /${state} [6 0 R] >> >>`,
        extra: ['<< /Type /OCG /Name (L) >>', object],
      });

    test.each([
      ['text', `/OC /L BDC ${kana} EMC`, undefined],
      ['a form', '/X Do', form(kana, '/OC 6 0 R')],
      ['a form placed there', '/OC /L BDC /X Do EMC', form(kana)],
      ['text in a form', '/X Do', form(`/OC /L BDC ${kana} EMC`)],
    ])('%s counts only when the layer is on', (_, content, object) => {
      expect(draw(layered('ON', content, object)).missing).toEqual([true]);
      expect(draw(layered('OFF', content, object)).missing).toEqual([false]);
    });

    test('that is off, they hide none beside it', () => {
      const pdf = layered('OFF', `/OC /L BDC ${kana} EMC ${show('82a0', 5)}`);
      expect(draw(pdf).missing).toEqual([true]);
    });

    test('that is off, a thousand pieces of text are asked about in one go', () => {
      const pieces = Array.from(
        { length: 1000 },
        (_, i) => `/OC /L BDC ${show('82a0', i / 60)} EMC`,
      );
      const renders = vi.spyOn(module, 'FPDF_RenderPageBitmap');
      expect(draw(layered('OFF', pieces.join(' '))).missing).toEqual([false]);
      expect(renders).toHaveBeenCalledTimes(2);
      renders.mockRestore();
    });
  });

  test('are judged by what is drawn, not by the text it says it stands for', () => {
    const standsFor = (text: string, shown: string) =>
      `/Span << /ActualText <FEFF${text}> >> BDC ${shown} EMC`;
    const english =
      '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>';
    expect(draw(pagePdf(english, standsFor('65E5672C', show('6869')))).missing).toEqual([false]);
    expect(draw(pagePdf(JAPANESE, standsFor('00610062', show('82a0')))).missing).toEqual([true]);
  });

  test('count when the face does not arrive, and the page is drawn all the same', () => {
    offline = true;
    // Of the six, PDFium's own face has the dotless i.
    expect(draw(lettersPdf(type1('Helvetica'), [TURKISH]))).toEqual({
      inked: [1],
      missing: [true],
    });
  });

  test.each([true, false])('are known whatever was open before (still open: %s)', async (kept) => {
    const turkish = lettersPdf(type1('Helvetica'), [TURKISH]);
    const greek = lettersPdf(type1('Helvetica', GREEK_AND_CYRILLIC_NAMES), [GREEK_AND_CYRILLIC]);
    const kana = lettersPdf(JAPANESE, [KANA]);
    const said: unknown[] = [];
    const opened: ReturnType<typeof sid>[] = [];
    for (const [i, file] of [turkish, kana, greek, kana, kana, turkish].entries()) {
      const id = sid(`in-turn-${String(kept)}-${i}`);
      await engine.open(id, file.slice(0));
      opened.push(id);
      const { bitmap, lettersMissing: missing } = await engine.renderPage(id, 0, { scale: 1 });
      bitmap.close();
      said.push(missing);
      if (!kept) await engine.close(id);
    }
    expect(said).toEqual([undefined, true, undefined, true, true, undefined]);
    if (kept) await Promise.all(opened.map((id) => engine.close(id)));
  });

  test('are said with the page by the engine worker, which draws the others', async () => {
    await engine.open(sid('kana'), lettersPdf(JAPANESE, [KANA]));
    await engine.open(sid('turkish'), lettersPdf(type1('Helvetica'), [TURKISH]));
    const kana = await engine.renderPage(sid('kana'), 0, { scale: 1 });
    const turkish = await engine.renderPage(sid('turkish'), 0, { scale: 1 });
    expect([kana.lettersMissing, turkish.lettersMissing]).toEqual([true, undefined]);
    kana.bitmap.close();
    turkish.bitmap.close();
  });
});

describe('when a reading goes wrong', () => {
  const pdf = lettersPdf(type1('Helvetica'), [[0x61, ...TURKISH]]);
  const during = (error: Error) => {
    const breaks = vi.spyOn(module, 'FPDFFont_GetIsEmbedded').mockImplementation(() => {
      throw error;
    });
    const closed = vi.spyOn(module, 'FPDF_ClosePage');
    try {
      return { ...draw(pdf), closed: closed.mock.calls.length };
    } finally {
      breaks.mockRestore();
      closed.mockRestore();
    }
  };

  test('the page is drawn in the faces of PDFium, and nothing stays open', () => {
    expect(during(new Error('ours'))).toEqual({ inked: [2], missing: [false], closed: 2 });
  });

  test('a trap of PDFium is not passed over', () => {
    expect(() => during(new WebAssembly.RuntimeError('unreachable'))).toThrow('unreachable');
  });

  test('a face that breaks on its way is as one that did not arrive', () => {
    broken = true;
    expect(draw(pdf)).toEqual({ inked: [2], missing: [true] });
  });
});
