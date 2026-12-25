/**
 * Pages of an open source as a file of their own (`PdfEditor.copyPages`, DSN-168), in one raw
 * call, so no edit comes between the pages. The file holds the pages and what they use, so it is
 * small however large the source is.
 *
 * But which layers are hidden stands in the document, not in its pages, and without it every
 * layer shows. Pages that name a layer are therefore the whole document without its other pages,
 * which `pagesAndLayers` then makes small.
 */
import { saveDocumentBytes, savePagesBytes } from '../text-edit/content';
import type { RawAccess } from './host/hosted-engine';
import { indexOfAscii } from './index-of-ascii';

/** `FPDF_ANNOT_WIDGET`. */
const ANNOT_WIDGET = 20;

export interface CopiedPages {
  readonly bytes: Uint8Array;
  /** The /NM each copied annotation had, by the one it has now. */
  readonly names: ReadonlyMap<string, string>;
  /** The pages are in the whole document, with what its other pages used. */
  readonly layers: boolean;
  /** Form fields came along, which point nowhere without their form. */
  readonly fields: boolean;
  /** Pages of the source with a field that has no appearance to copy. */
  readonly undrawn: readonly number[];
}

/** `pages` ascending, each once. `password` opens the source. */
export function copyPagesBytes(
  access: RawAccess,
  pages: readonly number[],
  password: string | undefined,
): CopiedPages {
  const { module: m, memory, docPtr } = access;
  const names = new Map<string, string>();
  const undrawn = new Set<number>();
  let fields = false;

  const prepare = (scratch: number) => {
    names.clear();
    pages.forEach((from, index) => {
      const page = m.FPDF_LoadPage(scratch, index);
      if (!page) throw new Error('FPDF_LoadPage failed');
      try {
        for (let i = 0; i < m.FPDFPage_GetAnnotCount(page); i++) {
          const annot = m.FPDFPage_GetAnnot(page, i);
          if (!annot) continue;
          try {
            if (m.FPDFAnnot_GetSubtype(annot) === ANNOT_WIDGET) {
              fields = true;
              if (!m.EPDFAnnot_HasAppearanceStream(annot, 0)) undrawn.add(from);
            }
            // The import leaves a comment window's /Parent on some other object of the copy.
            const popup = m.FPDFAnnot_GetLinkedAnnot(annot, 'Popup');
            if (popup) {
              m.EPDFAnnot_SetLinkedAnnot(popup, 'Parent', annot);
              m.FPDFPage_CloseAnnot(popup);
            }
            // /NM is one annotation's in a document, and the copies go beside their originals.
            const was = memory.readUtf16Result((buf, len) =>
              m.FPDFAnnot_GetStringValue(annot, 'NM', buf, len),
            );
            if (was === '') continue;
            const name = crypto.randomUUID();
            memory.withWideString(name, (ptr) => m.FPDFAnnot_SetStringValue(annot, 'NM', ptr));
            names.set(name, was);
          } finally {
            m.FPDFPage_CloseAnnot(annot);
          }
        }
      } finally {
        m.FPDF_ClosePage(page);
      }
    });
  };

  let bytes = savePagesBytes(m, memory, docPtr, pages, prepare);
  // PDFium writes its objects in the clear.
  const layers = indexOfAscii(bytes, '/OCG') !== -1;
  if (layers) {
    const whole = saveDocumentBytes(m, memory, docPtr);
    bytes = memory.withMem(whole.length, (ptr) => {
      memory.heap().HEAPU8.set(whole, ptr);
      const scratch = m.FPDF_LoadMemDocument(ptr, whole.length, password ?? '');
      if (!scratch) throw new Error('FPDF_LoadMemDocument failed');
      try {
        if (m.EPDF_IsEncrypted(scratch)) m.EPDF_RemoveEncryption(scratch);
        const keep = new Set(pages);
        for (let i = m.FPDF_GetPageCount(scratch) - 1; i >= 0; i--) {
          if (!keep.has(i)) m.FPDFPage_Delete(scratch, i);
        }
        prepare(scratch);
        return saveDocumentBytes(m, memory, scratch);
      } finally {
        m.FPDF_CloseDocument(scratch);
      }
    });
  }
  return { bytes, names, layers, fields, undrawn: [...undrawn] };
}
