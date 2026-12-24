/**
 * The faces PDFium draws a page's letters in when the file does not carry its fonts (PF-45).
 *
 * PDFium has fourteen faces of its own for that, and they hold Latin-1 and little else: Turkish
 * text in an Arial that is not embedded lost its ğ, ş and İ, and Greek and Cyrillic lost every
 * letter. PDFium also asks its host for a face (`FPDF_SYSFONTINFO.MapFont`), and nothing
 * answered. `installSystemFonts` answers with the app's own files (`fonts/page-faces.ts`), only
 * for a document that needs them:
 *
 * - The question says which face is wanted, never for which letters, and the answer stays with
 *   the document. So before the first answer of a page, the page is copied into a document of
 *   our own and read there: the letters its fonts' encodings hold, where they are not embedded,
 *   and the letters it uses. Only when PDFium's faces lack one of them is the document marked,
 *   and answered from then on, for all its fonts, so that a page does not mix two faces.
 * - A document whose fonts are embedded never asks, so it pays nothing. One whose letters
 *   PDFium's faces have keeps them, and no file is fetched.
 *
 * What no face here has (Chinese, Japanese, Korean, Arabic, …) stays undrawn, and `lettersMissing`
 * says so.
 */
import type { WrappedPdfiumModule } from '@embedpdf/pdfium';

import { loadPageFace, type PageFace, pageFaceFor } from '../fonts/page-faces';

/** What is used here of Emscripten's runtime (typed loosely by `@embedpdf/pdfium`). */
interface Runtime {
  readonly HEAPU8: Uint8Array;
  readonly addFunction: (call: (...args: number[]) => unknown, signature: string) => number;
  readonly setValue: (pointer: number, value: number, type: 'i32') => void;
  readonly UTF16ToString: (pointer: number) => string;
  readonly wasmExports: {
    readonly malloc: (size: number) => number;
    readonly free: (pointer: number) => void;
  };
}

/** `FPDF_SYSFONTINFO`: a version and eight functions, four bytes each. */
const STRUCT_BYTES = 36;
/**
 * Version 2 lists no fonts and asks `MapFont` with the weight the name says; in version 1 a
 * `Calibri-Bold` is asked for as weight 400.
 */
const STRUCT_VERSION = 2;

/** `FXFONT_*_CHARSET` of Japanese, Korean, simplified and traditional Chinese. */
const CJK_CHARSETS = new Set([128, 129, 134, 136]);

/** `FPDF_PAGEOBJ_*`, `FPDF_ANNOT_*` and a text render mode. */
const OBJECT_TEXT = 1;
const OBJECT_FORM = 5;
const ANNOT_FREE_TEXT = 3;
const ANNOT_WIDGET = 20;
const MODE_INVISIBLE = 3;

/**
 * The last codes of a one-byte encoding, C0 to FF: where every Windows, ISO and Mac encoding of
 * another alphabet than Latin-1 has letters of it. Setting all 255 costs four times as much.
 */
const TOP_CODES = 64;

/** What the app's faces have beside Latin-1 (`assets/fonts/LICENSES.md`). */
const OURS =
  /[\u0100-\u024F\u02B0-\u03FF\u0400-\u052F\u1E00-\u1EFF\u2000-\u209F\u20A0-\u20CF\u2100-\u22FF\u25A0-\u25FF\uFB00-\uFB06]/;
/** Text all of whose signs PDFium's own faces have. */
const PLAIN = /^[\t\r\n\u0020-\u00FFıŁłŒœŠšŸŽžƒˆ˜–—‘’‚“”„†‡•…‰‹›€™−ﬁﬂ]*$/;
const LETTER = /[\p{L}\p{N}]/u;

/** Signs that are not drawn: some the app's faces have, some letters no face here has. */
interface Lacking {
  readonly ours: boolean;
  readonly nobodys: boolean;
}
const NOTHING: Lacking = { ours: false, nobodys: false };

interface DocumentFonts {
  /** Answer with the app's faces. */
  ours: boolean;
  /** A page read uses letters that only those faces have. */
  used: boolean;
  /** One of its fonts can hold letters no face here has: its pages are read until one does. */
  watched: boolean;
  /** A page has letters that are not drawn. */
  missing: boolean;
}

/** A page PDFium is loading or drawing, and whether it was read for this. */
interface PageAtHand {
  readonly doc: number;
  readonly index: number;
  readonly fonts: DocumentFonts;
  read: boolean;
}

const installed = new WeakMap<WrappedPdfiumModule, Map<number, DocumentFonts>>();

/**
 * Whether a page of the document loaded so far has letters that are not drawn: its font is not
 * embedded and no face here has them.
 */
export function lettersMissing(module: WrappedPdfiumModule, docPtr: number): boolean {
  return installed.get(module)?.get(docPtr)?.missing === true;
}

/** Answers PDFium's questions for a face, for every document of `module`, from now on. */
export function installSystemFonts(
  module: WrappedPdfiumModule,
  load: (face: PageFace) => Uint8Array | undefined = loadPageFace,
): void {
  if (installed.has(module)) return;
  const documents = new Map<number, DocumentFonts>();
  installed.set(module, documents);
  const pages = new Map<number, PageAtHand>();
  const pdfium = module.pdfium as unknown as Runtime;
  const loadUnasked = module.FPDF_LoadPage;

  // --- The answers -----------------------------------------------------------------------------

  let current: PageAtHand | undefined;
  /** The faces handed out: a handle is a place in here, plus one. */
  const faces: PageFace[] = [];

  const mapFont = (
    weight: number,
    italic: number,
    charset: number,
    pitch: number,
    name: string,
  ) => {
    if (!current) return 0;
    const { fonts } = current;
    if (CJK_CHARSETS.has(charset)) fonts.watched = true;
    if (!current.read) {
      current.read = true;
      try {
        readCopy(current);
      } catch {
        // PDFium is in the middle of a call: nothing may be thrown through it. The page then
        // gets PDFium's own faces, as it did before.
      }
    }
    if (!fonts.ours || CJK_CHARSETS.has(charset)) return 0;
    const face = pageFaceFor({ name, weight, italic: italic !== 0, pitchFamily: pitch });
    if (load(face) === undefined) {
      // Without a connection, and never kept: PDFium's own face, less the letters it lacks.
      if (fonts.used) fonts.missing = true;
      return 0;
    }
    const at = faces.indexOf(face);
    return at < 0 ? faces.push(face) : at + 1;
  };
  /** The whole file (`table` 0), into `buffer` when it fits; the size it needs. */
  const fontData = (handle: number, table: number, buffer: number, size: number) => {
    const face = faces[handle - 1];
    const bytes = table === 0 && face !== undefined ? load(face) : undefined;
    if (bytes === undefined) return 0;
    if (buffer !== 0 && size >= bytes.length) pdfium.HEAPU8.set(bytes, buffer);
    return bytes.length;
  };

  /** A name as its bytes: some are written in the encoding of a Chinese or Japanese system. */
  const nameAt = (face: number) => {
    const end = face === 0 ? 0 : pdfium.HEAPU8.indexOf(0, face);
    return String.fromCharCode(...pdfium.HEAPU8.subarray(face, end));
  };

  const struct = pdfium.wasmExports.malloc(STRUCT_BYTES);
  // One function each: Emscripten gives a function it has seen its first address again.
  [
    STRUCT_VERSION,
    pdfium.addFunction(() => undefined, 'vi'), // Release
    pdfium.addFunction(() => undefined, 'vii'), // EnumFonts
    pdfium.addFunction(
      (_: number, weight: number, italic: number, charset: number, pitch: number, face: number) =>
        mapFont(weight, italic, charset, pitch, nameAt(face)),
      'iiiiiiii',
    ),
    pdfium.addFunction(() => 0, 'iii'), // GetFont
    pdfium.addFunction(
      (_: number, handle: number, table: number, buffer: number, size: number) =>
        fontData(handle, table >>> 0, buffer, size),
      'iiiiii',
    ),
    pdfium.addFunction(() => 0, 'iiiii'), // GetFaceName
    pdfium.addFunction(() => 0, 'iii'), // GetFontCharset
    pdfium.addFunction(() => undefined, 'vii'), // DeleteFont
  ].forEach((value, i) => pdfium.setValue(struct + i * 4, value, 'i32'));
  module.FPDF_SetSystemFontInfo(struct);

  // --- Reading a page's fonts ------------------------------------------------------------------

  const origin = pdfium.wasmExports.malloc(16);
  const codes = pdfium.wasmExports.malloc(TOP_CODES * 4);
  for (let i = 0; i < TOP_CODES; i++) pdfium.setValue(codes + i * 4, 256 - TOP_CODES + i, 'i32');

  /** The fonts that are not embedded, of the text a page shows. */
  const looseFonts = (page: number, annotations: readonly number[] = []): Set<number> => {
    const seen = new Map<number, boolean>();
    const look = (object: number): void => {
      const type = module.FPDFPageObj_GetType(object);
      if (type === OBJECT_FORM) {
        const count = module.FPDFFormObj_CountObjects(object);
        for (let i = 0; i < count; i++) look(module.FPDFFormObj_GetObject(object, i));
      } else if (type === OBJECT_TEXT && !invisible(object)) {
        const font = module.FPDFTextObj_GetFont(object);
        if (font && !seen.has(font)) seen.set(font, module.FPDFFont_GetIsEmbedded(font) === 0);
      }
    };
    const count = module.FPDFPage_CountObjects(page);
    for (let i = 0; i < count; i++) look(module.FPDFPage_GetObject(page, i));
    for (const annotation of annotations) {
      const drawn = module.FPDFAnnot_GetObjectCount(annotation);
      for (let i = 0; i < drawn; i++) look(module.FPDFAnnot_GetObject(annotation, i));
    }
    return new Set([...seen].filter(([, loose]) => loose).map(([font]) => font));
  };
  /** Text laid under a scan to be found, not seen. */
  const invisible = (object: number) =>
    module.FPDFTextObj_GetTextRenderMode(object) === MODE_INVISIBLE;

  const originOf = (textPage: number, index: number): string => {
    module.FPDFText_GetCharOrigin(textPage, index, origin, origin + 8);
    return pdfium.HEAPU8.slice(origin, origin + 16).join();
  };

  /** What of the text on `page`, set in one of `fonts`, PDFium's own faces have no glyph for. */
  const lackingOn = (page: number, fonts: Set<number>): Lacking => {
    const textPage = module.FPDFText_LoadPage(page);
    const count = module.FPDFText_CountChars(textPage);
    const buffer = pdfium.wasmExports.malloc((count + 1) * 2);
    module.FPDFText_GetText(textPage, 0, count, buffer);
    const plain = PLAIN.test(pdfium.UTF16ToString(buffer));
    pdfium.wasmExports.free(buffer);
    let { ours, nobodys } = NOTHING;
    for (let i = 0; !plain && i < count && !(ours && nobodys); i++) {
      const code = module.FPDFText_GetUnicode(textPage, i);
      if (code > 0x10ffff) continue;
      const sign = String.fromCodePoint(code);
      const known = OURS.test(sign);
      if (PLAIN.test(sign) || (known ? ours : nobodys || !LETTER.test(sign))) continue;
      const object = module.FPDFText_GetTextObject(textPage, i);
      const font = object && !invisible(object) ? module.FPDFTextObj_GetFont(object) : 0;
      if (!fonts.has(font) || module.FPDFFont_GetGlyphPath(font, code, 1) !== 0) continue;
      // One code can stand for several signs (a letter and its mark): its first one answers.
      if (i > 0 && originOf(textPage, i) === originOf(textPage, i - 1)) continue;
      if (known) ours = true;
      else nobodys = true;
    }
    module.FPDFText_ClosePage(textPage);
    return { ours, nobodys };
  };

  /** The same for what `fonts` can say, used here or not: their top codes, on a page of `doc`. */
  const lackingIn = (doc: number, fonts: Set<number>): Lacking => {
    const page = module.FPDFPage_New(doc, 1, 1000, 1000);
    let y = 0;
    for (const font of fonts) {
      const object = module.FPDFPageObj_CreateTextObj(doc, font, 1);
      module.FPDFText_SetCharcodes(object, codes, TOP_CODES);
      module.FPDFPageObj_Transform(object, 1, 0, 0, 1, 0, (y += 2));
      module.FPDFPage_InsertObject(page, object);
    }
    const lacking = lackingOn(page, fonts);
    module.FPDF_ClosePage(page);
    return lacking;
  };

  /** Reads the page in a document of our own: its fonts there are not the ones it gets here. */
  const readCopy = ({ doc, index, fonts }: PageAtHand): void => {
    const copy = module.FPDF_CreateNewDocument();
    const which = pdfium.wasmExports.malloc(4);
    pdfium.setValue(which, index, 'i32');
    if (module.FPDF_ImportPagesByIndex(copy, doc, which, 1, 0)) {
      during(undefined, () => {
        const page = loadUnasked(copy, 0);
        const annotations = openAnnotations(page);
        const loose = looseFonts(page, annotations);
        if (loose.size > 0) {
          const canSay = lackingIn(copy, loose);
          const says = lackingOn(page, loose);
          if (says.ours) fonts.used = true;
          if (canSay.ours || says.ours) fonts.ours = true;
          if (canSay.nobodys) fonts.watched = true;
          if (says.nobodys) fonts.missing = true;
        }
        annotations.forEach((annotation) => module.FPDFPage_CloseAnnot(annotation));
        module.FPDF_ClosePage(page);
      });
    }
    pdfium.wasmExports.free(which);
    module.FPDF_CloseDocument(copy);
  };

  /** The annotations that set text of their own: filled fields and text boxes. */
  const openAnnotations = (page: number): number[] => {
    const found: number[] = [];
    const count = module.FPDFPage_GetAnnotCount(page);
    for (let i = 0; i < count; i++) {
      const annotation = module.FPDFPage_GetAnnot(page, i);
      const type = module.FPDFAnnot_GetSubtype(annotation);
      if (type === ANNOT_WIDGET || type === ANNOT_FREE_TEXT) found.push(annotation);
      else module.FPDFPage_CloseAnnot(annotation);
    }
    return found;
  };

  // --- Where PDFium loads and draws ------------------------------------------------------------

  const during = <T>(page: PageAtHand | undefined, run: () => T): T => {
    const outer = current;
    current = page;
    try {
      return run();
    } finally {
      current = outer;
    }
  };
  type Call = (...args: number[]) => number;
  const calls = module as unknown as Record<string, Call>;
  const wrap = (name: keyof WrappedPdfiumModule, by: (call: Call, args: number[]) => number) => {
    const call = calls[name] as Call;
    calls[name] = (...args) => by(call, args);
  };

  for (const name of ['FPDF_LoadPage', 'EPDF_LoadPageNormalized'] as const) {
    wrap(name, (call, args) => {
      const [doc, index] = args as [number, number];
      let fonts = documents.get(doc);
      if (!fonts) {
        fonts = { ours: false, used: false, watched: false, missing: false };
        documents.set(doc, fonts);
      }
      const atHand: PageAtHand = { doc, index, fonts, read: false };
      const page = during(atHand, () => call(...args));
      if (page === 0) return page;
      pages.set(page, atHand);
      if (fonts.watched && !fonts.missing && !atHand.read) {
        fonts.missing = lackingOn(page, looseFonts(page)).nobodys;
      }
      return page;
    });
  }
  // What an annotation shows is read when it is drawn, so its fonts are asked for then.
  for (const [name, at] of [
    ['FPDF_RenderPageBitmap', 1],
    ['FPDF_RenderPageBitmapWithMatrix', 1],
    ['EPDF_RenderAnnotBitmap', 1],
    ['EPDF_RenderAnnotBitmapUnrotated', 1],
    ['FPDF_FFLDraw', 2],
  ] as const) {
    wrap(name, (call, args) => during(pages.get(args[at] as number), () => call(...args)));
  }
  wrap('FPDF_ClosePage', (call, args) => {
    pages.delete(args[0] as number);
    return call(...args);
  });
  wrap('FPDF_CloseDocument', (call, args) => {
    documents.delete(args[0] as number);
    return call(...args);
  });
}
