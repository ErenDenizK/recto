/**
 * Text the page does not show (TXT-30): that of a layer switched off, or of a form that belongs
 * to one. PDFium's text page reads it like any other, so it was offered for editing and read
 * out. The raw API names an object's layer but not whether the layer is on, so the renderer is
 * asked: each piece of layered text is drawn alone on a page of its own handle, and what draws
 * nothing there, though its glyphs have ink, is hidden. Text without ink of its own (an OCR
 * layer, spaces) stays as it was.
 */
import type { WrappedPdfiumModule } from '@embedpdf/pdfium';
import type { SourceId } from '@pdf-editor/document-model';

import type { RawAccess } from '../pdfium/host/hosted-engine';
import { PAGEOBJ_FORM, PAGEOBJ_TEXT, type RawText } from './raw';

/** The marked-content tag of optional content. */
const LAYER = 'OC';
/** Pixels of the longer side the pieces are drawn at, at most. */
const LONGEST = 1500;
/** `FPDFBitmap_BGRA`. */
const BITMAP_BGRA = 4;
/** Pages whose answer is kept. */
const KNOWN_PAGES = 32;

const NONE: ReadonlySet<string> = new Set();

/** Text objects that are shown or hidden together, and the forms they are drawn in. */
interface Piece {
  readonly forms: readonly number[];
  readonly objects: { readonly obj: number; readonly path: string }[];
}

/** The page's text under a layer's mark or in a form (whose own layer the API does not tell). */
function layeredText(raw: RawText, pagePtr: number): Piece[] {
  const pieces = new Map<string, Piece>();
  const layersOf = (obj: number) => raw.markHandles(obj, LAYER);
  const walk = (objects: readonly number[], path: string, forms: number[], layers: number[]) => {
    objects.forEach((obj, i) => {
      const type = raw.objectType(obj);
      const at = path === '' ? `${i}` : `${path}/${i}`;
      if (type === PAGEOBJ_FORM) {
        walk(raw.formObjects(obj), at, [...forms, obj], [...layers, ...layersOf(obj)]);
      } else if (type === PAGEOBJ_TEXT) {
        const own = [...layers, ...layersOf(obj)];
        if (own.length === 0 && forms.length === 0) return;
        const key = `${path}|${own.join()}`;
        const piece = pieces.get(key) ?? { forms, objects: [] };
        piece.objects.push({ obj, path: at });
        pieces.set(key, piece);
      }
    });
  };
  walk(raw.pageObjects(pagePtr), '', [], []);
  return [...pieces.values()];
}

/** The pieces that leave the page empty when drawn alone. */
function measure(access: RawAccess, raw: RawText, pageIndex: number): ReadonlySet<string> {
  const { module: m, memory } = access;
  // A handle of its own: switching objects off marks them as changed.
  const page = m.FPDF_LoadPage(access.docPtr, pageIndex);
  if (!page) throw new Error('FPDF_LoadPage failed');
  const longest = Math.max(m.FPDF_GetPageWidthF(page), m.FPDF_GetPageHeightF(page), 1);
  const scale = Math.min(1, LONGEST / longest);
  const width = Math.max(1, Math.round(m.FPDF_GetPageWidthF(page) * scale));
  const height = Math.max(1, Math.round(m.FPDF_GetPageHeightF(page) * scale));
  const bytes = width * height * 4;
  const buffer = memory.malloc(bytes);
  let bitmap = 0;
  try {
    bitmap = m.FPDFBitmap_CreateEx(width, height, BITMAP_BGRA, buffer, width * 4);
    if (!bitmap) throw new Error('FPDFBitmap_CreateEx failed');
    const pieces = layeredText(raw, page);
    const off = (objects: readonly number[]) => {
      for (const obj of objects) {
        m.FPDFPageObj_SetIsActive(obj, false);
        if (raw.objectType(obj) === PAGEOBJ_FORM) off(raw.formObjects(obj));
      }
    };
    off(raw.pageObjects(page));
    const hidden = new Set<string>();
    for (const { forms, objects } of pieces) {
      const own = [...forms, ...objects.map(({ obj }) => obj)];
      for (const obj of own) m.FPDFPageObj_SetIsActive(obj, true);
      m.FPDFBitmap_FillRect(bitmap, 0, 0, width, height, 0);
      m.FPDF_RenderPageBitmap(bitmap, page, 0, 0, width, height, 0, 0);
      for (const obj of own) m.FPDFPageObj_SetIsActive(obj, false);
      if (memory.readBytes(buffer, bytes).some((v) => v !== 0)) continue;
      for (const { obj, path } of objects) {
        const ink = raw.renderedText(access.docPtr, page, obj, 1)?.bytes.some((v) => v !== 0);
        if (ink) hidden.add(path);
      }
    }
    return hidden;
  } finally {
    if (bitmap) m.FPDFBitmap_Destroy(bitmap);
    memory.free(buffer);
    m.FPDF_ClosePage(page);
  }
}

const known = new WeakMap<WrappedPdfiumModule, Map<string, ReadonlySet<string>>>();

/**
 * The paths (`TextRunRef.objectPath`, joined by `/`) of the page's text objects it does not show.
 * `digest` is the state of the page `source` has at `sourcePageIndex` (`pageFingerprint`): a dry
 * run's copy, which has lost the file's layers, answers as its source did.
 */
export function hiddenText(
  access: RawAccess,
  raw: RawText,
  pagePtr: number,
  pageIndex: number,
  digest: () => string,
  source: SourceId | string = access.sourceId,
  sourcePageIndex: number = pageIndex,
): ReadonlySet<string> {
  if (layeredText(raw, pagePtr).length === 0) return NONE;
  let pages = known.get(access.module);
  if (!pages) known.set(access.module, (pages = new Map<string, ReadonlySet<string>>()));
  const key = `${source}:${sourcePageIndex}:${digest()}`;
  let answer = pages.get(key);
  if (answer === undefined) {
    answer = measure(access, raw, pageIndex);
    pages.set(key, answer);
    const [oldest] = pages.keys();
    if (pages.size > KNOWN_PAGES && oldest !== undefined) pages.delete(oldest);
  }
  return answer;
}
