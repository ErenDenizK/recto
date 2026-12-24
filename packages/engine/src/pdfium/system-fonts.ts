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
 *   the document. So before the first answer of a page, the page is read through a second handle
 *   on the same bytes, whose fonts keep PDFium's own faces: the letters its fonts' encodings
 *   hold, where they are not embedded, and the letters it uses. Only when PDFium's faces lack one
 *   of them is the document marked, and answered from then on, for all its fonts, so that a page
 *   does not mix two faces.
 * - A document whose fonts are embedded never asks, so it pays nothing. One whose letters
 *   PDFium's faces have keeps them, and no file is fetched.
 *
 * What no face here has (Chinese, Japanese, Korean, Arabic, …) stays undrawn, and `lettersMissing`
 * says so. Known limit: letters in annotations and form fields do not count for that.
 *
 * When PDFium traps in a reading, the call that asked fails, as it does when loading the page
 * itself traps; anything else that goes wrong there leaves the page to PDFium's own faces.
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

/** Every code of a one-byte encoding but 0: `/Differences` may put a letter at any of them. */
const ALL_CODES = Array.from({ length: 255 }, (_, i) => i + 1);
/** Codes with a sign that has ink in nearly every font: ASCII's. */
const INKED_CODES = ALL_CODES.slice(32, 126);
const SCRATCH_BYTES = 64;
/** Pixels of the longer side a page is drawn at to see whether a layer is on. */
const LONGEST = 800;

/** What the app's faces have beside Latin-1 (`assets/fonts/LICENSES.md`). */
const OURS =
  /[\u0100-\u024F\u02B0-\u03FF\u0400-\u052F\u1E00-\u1EFF\u2000-\u209F\u20A0-\u20CF\u2100-\u22FF\u25A0-\u25FF\uFB00-\uFB06]/;
/** Text all of whose signs PDFium's own faces have. */
const PLAIN = /^[\t\r\n\u0020-\u00FFıŁłŒœŠšŸŽžƒˆ˜–—‘’‚“”„†‡•…‰‹›€™−ﬁﬂ]*$/;
const LETTER = /[\p{L}\p{N}]/u;
/** A letter of an alphabet: no accent alone, and not the π and Ω of Mac encodings. */
const ALPHABETIC = /(?![\u03C0\u03A9\u2126])[\p{Lu}\p{Ll}\p{Lt}\p{Lo}]/u;

/** Signs that are not drawn: some the app's faces have, some letters no face here has. */
interface Lacking {
  readonly ours: boolean;
  readonly nobodys: boolean;
}
/** What the layers of a page do to its texts. */
interface Layers {
  /** Whether the text stands where one can be: under a mark for it, or in a form. */
  readonly over: (text: number) => boolean;
  /** Whether any of the texts is on no layer that is off. */
  readonly show: (texts: ReadonlySet<number>) => boolean;
}

/** `FPDF_LoadMemDocument`: where the bytes are, how many, and the password. */
type OpenArguments = Parameters<WrappedPdfiumModule['FPDF_LoadMemDocument']>;

const NOTHING: Lacking = { ours: false, nobodys: false };

interface DocumentFonts {
  /** Answer with the app's faces. */
  ours: boolean;
  /** One of its faces did not arrive: the others are not waited for. */
  refused: boolean;
  /** Its fonts can hold signs that their encodings alone do not tell: every page is read. */
  watched: boolean;
  /** A page has letters that are not drawn. */
  missing: boolean;
  /** What the pages read so far lack in PDFium's faces, by index. */
  readonly read: Map<number, Lacking>;
}

/** A page PDFium is loading or drawing. */
interface PageAtHand {
  readonly doc: number;
  readonly index: number;
  readonly fonts: DocumentFonts;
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
  const openUnasked = module.FPDF_LoadMemDocument;
  const closeUnasked = module.FPDF_CloseDocument;
  /** The bytes and password each document was opened with; the bytes stay while it is open. */
  const sources = new Map<number, OpenArguments>();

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
    readPage(current, true);
    if (!fonts.ours || fonts.refused || CJK_CHARSETS.has(charset)) return 0;
    const face = pageFaceFor({ name, weight, italic: italic !== 0, pitchFamily: pitch });
    try {
      fonts.refused = load(face) === undefined;
    } catch {
      fonts.refused = true;
    }
    // Without a connection, and never kept: PDFium's own face, less the letters it lacks.
    if (fonts.refused) return 0;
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

  const scratch = pdfium.wasmExports.malloc(SCRATCH_BYTES);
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

  /** `text` says `codes`, whatever it said. */
  const say = (text: number, codes: readonly number[]) => {
    const list = pdfium.wasmExports.malloc(codes.length * 4);
    codes.forEach((code, i) => pdfium.setValue(list + i * 4, code, 'i32'));
    module.FPDFText_SetCharcodes(text, list, codes.length);
    pdfium.wasmExports.free(list);
  };

  /** Every text object under `objects`, with the forms it is in, outermost first. */
  const textsIn = (
    objects: readonly number[],
    forms: readonly number[] = [],
    found = new Map<number, readonly number[]>(),
  ) => {
    for (const object of objects) {
      const type = module.FPDFPageObj_GetType(object);
      if (type === OBJECT_TEXT) found.set(object, forms);
      if (type === OBJECT_FORM) textsIn(objectsOf(object), [...forms, object], found);
    }
    return found;
  };
  const allUnder = (objects: readonly number[]): number[] =>
    objects.flatMap((object) =>
      module.FPDFPageObj_GetType(object) === OBJECT_FORM
        ? [object, ...allUnder(objectsOf(object))]
        : [object],
    );
  const listed = (count: number, at: (i: number) => number) =>
    Array.from({ length: Math.max(count, 0) }, (_, i) => at(i));
  const objectsOf = (form: number) =>
    listed(module.FPDFFormObj_CountObjects(form), (i) => module.FPDFFormObj_GetObject(form, i));
  const objectsOn = (page: number) =>
    listed(module.FPDFPage_CountObjects(page), (i) => module.FPDFPage_GetObject(page, i));
  const marksOf = (object: number) =>
    listed(module.FPDFPageObj_CountMarks(object), (i) => module.FPDFPageObj_GetMark(object, i));

  /** The font of `text`, or 0 for one laid under a scan to be found, not seen. */
  const fontOf = (text: number) =>
    module.FPDFTextObj_GetTextRenderMode(text) === MODE_INVISIBLE
      ? 0
      : module.FPDFTextObj_GetFont(text);

  /** The fonts of `texts` that are not embedded. */
  const looseFonts = (texts: Iterable<number>): Set<number> => {
    const seen = new Set<number>();
    for (const text of texts) seen.add(fontOf(text));
    return new Set([...seen].filter((font) => font && module.FPDFFont_GetIsEmbedded(font) === 0));
  };

  const originOf = (textPage: number, index: number): string => {
    module.FPDFText_GetCharOrigin(textPage, index, scratch, scratch + 8);
    return pdfium.HEAPU8.slice(scratch, scratch + 16).join();
  };

  /**
   * What of the text on `page`, set in one of `fonts`, has no glyph in the faces they have;
   * `layers` leaves out what is switched off. With `letters`, only a letter counts as ours.
   */
  const lackingOn = (
    page: number,
    fonts: Set<number>,
    { layers, letters = false }: { layers?: Layers; letters?: boolean } = {},
  ): Lacking => {
    const textPage = module.FPDFText_LoadPage(page);
    const count = module.FPDFText_CountChars(textPage);
    const buffer = pdfium.wasmExports.malloc((count + 1) * 2);
    module.FPDFText_GetText(textPage, 0, count, buffer);
    const plain = PLAIN.test(pdfium.UTF16ToString(buffer));
    pdfium.wasmExports.free(buffer);
    let { ours, nobodys } = NOTHING;
    /** Texts that lack a letter and stand where a layer can be off. */
    const doubtful = { ours: new Set<number>(), nobodys: new Set<number>() };
    for (let i = 0; !plain && i < count && !(ours && nobodys); i++) {
      const code = module.FPDFText_GetUnicode(textPage, i);
      if (code > 0x10ffff) continue;
      const sign = String.fromCodePoint(code);
      const inOurs = OURS.test(sign);
      if (PLAIN.test(sign) || !(inOurs || LETTER.test(sign))) continue;
      const known = inOurs && (!letters || ALPHABETIC.test(sign));
      if (known ? ours : nobodys) continue;
      const text = module.FPDFText_GetTextObject(textPage, i);
      const doubts = known ? doubtful.ours : doubtful.nobodys;
      if (doubts.has(text)) continue;
      const font = text && fontOf(text);
      if (!fonts.has(font) || module.FPDFFont_GetGlyphPath(font, code, 1) !== 0) continue;
      // One code can stand for several signs (a letter and its mark): its first one answers.
      if (i > 0 && originOf(textPage, i) === originOf(textPage, i - 1)) continue;
      if (layers?.over(text)) doubts.add(text);
      else if (known) ours = true;
      else nobodys = true;
    }
    module.FPDFText_ClosePage(textPage);
    if (layers && !ours) ours = layers.show(doubtful.ours);
    if (layers && !nobodys) nobodys = layers.show(doubtful.nobodys);
    return { ours, nobodys };
  };

  /**
   * What `fonts` can say, used here or not, tried on a page added to `doc`, which is not kept:
   * `ours` is a letter of the app's faces, `nobodys` anything else that only the pages can tell.
   * That is so too for a font of more than one byte, whose codes are too many to try: a one-byte
   * font takes a code past 255 for the one it ends in.
   */
  const lackingIn = (doc: number, fonts: Set<number>): Lacking => {
    const page = module.FPDFPage_New(doc, module.FPDF_GetPageCount(doc), 1000, 1000);
    let y = 0;
    const write = (font: number, codes: readonly number[]) => {
      const text = module.FPDFPageObj_CreateTextObj(doc, font, 1);
      say(text, codes);
      module.FPDFPageObj_Transform(text, 1, 0, 0, 1, 0, (y += 2));
      module.FPDFPage_InsertObject(page, text);
      return text;
    };
    for (const font of fonts) write(font, ALL_CODES);
    const { ours, nobodys } = lackingOn(page, fonts, { letters: true });
    const pairs = new Set([...fonts].map((font) => write(font, [65, 65 + 256])));
    const textPage = module.FPDFText_LoadPage(page);
    const said = new Map<number, number>();
    let wide = false;
    for (let i = module.FPDFText_CountChars(textPage) - 1; i >= 0 && !wide; i--) {
      const text = module.FPDFText_GetTextObject(textPage, i);
      if (!pairs.has(text)) continue;
      const code = module.FPDFText_GetUnicode(textPage, i);
      wide = (said.get(text) ?? code) !== code;
      said.set(text, code);
    }
    module.FPDFText_ClosePage(textPage);
    module.FPDF_ClosePage(page);
    return { ours, nobodys: nobodys || wide };
  };

  /**
   * The layers of `page`. No call tells whether one is off, nor the layer of a form; so letters
   * with ink take the place of the texts in question, and those are drawn alone. That changes the
   * page, which is a reading's own.
   */
  const layersOf = (
    doc: number,
    page: number,
    texts: ReadonlyMap<number, readonly number[]>,
  ): Layers => {
    const formsOf = (text: number) => texts.get(text) ?? [];
    const activate = (objects: Iterable<number>, active: boolean) => {
      for (const object of objects) module.FPDFPageObj_SetIsActive(object, active);
    };
    /** Whether the font of `text` draws those letters: if not, no ink would say nothing. */
    const inks = (text: number) => {
      const alone = module.FPDFTextObj_GetRenderedBitmap(doc, page, text, 1);
      const ink = hasInk(alone);
      module.FPDFBitmap_Destroy(alone);
      return ink;
    };
    return {
      over: (text) =>
        formsOf(text).length > 0 || marksOf(text).some((mark) => tagOf(mark) === 'OC'),
      show: (some) => {
        if (some.size === 0) return false;
        for (const text of some) say(text, INKED_CODES);
        activate(allUnder(objectsOn(page)), false);
        for (const text of some) activate([...formsOf(text), text], true);
        const oneOfEachFont = new Map([...some].map((text) => [fontOf(text), text])).values();
        return ![...oneOfEachFont].every(inks) || drawsAnything(page);
      },
    };
  };
  const drawsAnything = (page: number): boolean => {
    const [width, height] = [module.FPDF_GetPageWidthF(page), module.FPDF_GetPageHeightF(page)];
    const scale = Math.min(1, LONGEST / Math.max(width, height));
    const [w, h] = [Math.ceil(width * scale), Math.ceil(height * scale)];
    const bitmap = module.FPDFBitmap_Create(w, h, 1);
    module.FPDFBitmap_FillRect(bitmap, 0, 0, w, h, 0);
    module.FPDF_RenderPageBitmap(bitmap, page, 0, 0, w, h, 0, 0);
    const ink = hasInk(bitmap);
    module.FPDFBitmap_Destroy(bitmap);
    return ink;
  };
  const hasInk = (bitmap: number): boolean => {
    const at = module.FPDFBitmap_GetBuffer(bitmap);
    const bytes = module.FPDFBitmap_GetStride(bitmap) * module.FPDFBitmap_GetHeight(bitmap);
    return pdfium.HEAPU8.subarray(at, at + bytes).some((value) => value !== 0);
  };
  const tagOf = (mark: number): string => {
    // A longer tag does not fit, and is none that is looked for.
    const size = SCRATCH_BYTES - 4;
    if (!module.FPDFPageObjMark_GetName(mark, scratch, size, scratch + size)) return '';
    return pdfium.UTF16ToString(scratch);
  };

  /**
   * Reads the page once, through the document's second handle: what it lacks in PDFium's faces
   * and, before a font of it is answered, what its fonts can say. A document made here, not
   * opened from bytes, has no second handle and is not read.
   */
  const readPage = ({ doc, index, fonts }: PageAtHand, asked: boolean): Lacking => {
    const known = fonts.read.get(index);
    if (known) return known;
    fonts.read.set(index, NOTHING);
    const source = sources.get(doc);
    if (!source) return NOTHING;
    return during(undefined, () => {
      const second = openUnasked(...source);
      const page = second && loadUnasked(second, index);
      const annotations = page ? openAnnotations(page) : [];
      let says = NOTHING;
      try {
        if (page) says = readFonts(second, page, annotations, fonts, asked);
      } catch (error) {
        // PDFium stopped half way through a call: nothing more may be asked of this instance.
        if (error instanceof WebAssembly.RuntimeError || error instanceof RangeError) throw error;
      }
      for (const annotation of annotations) module.FPDFPage_CloseAnnot(annotation);
      if (page) module.FPDF_ClosePage(page);
      if (second) closeUnasked(second);
      fonts.read.set(index, says);
      return says;
    });
  };
  const readFonts = (
    doc: number,
    page: number,
    annotations: readonly number[],
    fonts: DocumentFonts,
    asked: boolean,
  ): Lacking => {
    const texts = textsIn(objectsOn(page));
    const inAnnotations = textsIn(annotations.flatMap(objectsIn));
    const loose = looseFonts([...texts.keys(), ...inAnnotations.keys()]);
    if (loose.size === 0) return NOTHING;
    if (asked) {
      const canSay = lackingIn(doc, loose);
      if (canSay.ours) fonts.ours = true;
      if (canSay.nobodys) fonts.watched = true;
    }
    for (const text of texts.keys()) showCodes(text);
    const says = lackingOn(page, loose, { layers: layersOf(doc, page, texts) });
    if (says.ours) fonts.ours = true;
    return says;
  };
  /** Text that a mark says stands for another (/ActualText) is read as what it shows. */
  const showCodes = (text: number) => {
    for (const mark of marksOf(text)) {
      if (module.FPDFPageObjMark_GetParamValueType(mark, 'ActualText') === 0) continue;
      module.FPDFPageObj_RemoveMark(text, mark);
    }
  };

  /** The annotations that set text of their own: filled fields and text boxes. */
  const openAnnotations = (page: number): number[] =>
    listed(module.FPDFPage_GetAnnotCount(page), (i) => module.FPDFPage_GetAnnot(page, i)).filter(
      (annotation) => {
        const type = module.FPDFAnnot_GetSubtype(annotation);
        if (type === ANNOT_WIDGET || type === ANNOT_FREE_TEXT) return true;
        module.FPDFPage_CloseAnnot(annotation);
        return false;
      },
    );
  const objectsIn = (annotation: number) =>
    listed(module.FPDFAnnot_GetObjectCount(annotation), (i) =>
      module.FPDFAnnot_GetObject(annotation, i),
    );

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
  type Call = (...args: unknown[]) => number;
  const calls = module as unknown as Record<string, Call>;
  const wrap = (name: keyof WrappedPdfiumModule, by: (call: Call, args: unknown[]) => number) => {
    const call = calls[name] as Call;
    calls[name] = (...args) => by(call, args);
  };
  const fontsOf = (doc: number): DocumentFonts => {
    let fonts = documents.get(doc);
    if (!fonts) {
      fonts = { ours: false, refused: false, watched: false, missing: false, read: new Map() };
      documents.set(doc, fonts);
    }
    return fonts;
  };

  wrap('FPDF_LoadMemDocument', (call, args) => {
    const doc = call(...args);
    if (doc !== 0) sources.set(doc, args as OpenArguments);
    return doc;
  });
  // A page copied into a document made here (a dry run of an edit) keeps its faces, and with them
  // its widths.
  wrap('FPDF_ImportPagesByIndex', (call, args) => {
    const [into, from] = args as [number, number];
    if (fontsOf(from).ours) fontsOf(into).ours = true;
    return call(...args);
  });
  for (const name of ['FPDF_LoadPage', 'EPDF_LoadPageNormalized'] as const) {
    wrap(name, (call, args) => {
      const [doc, index] = args as [number, number];
      const fonts = fontsOf(doc);
      const atHand: PageAtHand = { doc, index, fonts };
      const page = during(atHand, () => call(...args));
      if (page === 0) return page;
      pages.set(page, atHand);
      if (fonts.missing || !(fonts.watched || fonts.read.has(index))) return page;
      const says = readPage(atHand, false);
      // Ours, unless the font was answered before the first such letter, or none arrived.
      fonts.missing =
        says.nobodys ||
        (says.ours && lackingOn(page, looseFonts(textsIn(objectsOn(page)).keys())).ours);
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
    const doc = args[0] as number;
    sources.delete(doc);
    documents.delete(doc);
    return call(...args);
  });
}
