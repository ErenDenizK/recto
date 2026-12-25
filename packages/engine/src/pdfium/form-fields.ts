/** Shows a filled field in the open document (PF-47); `save()` writes it (`forms/`). */
import type { Font } from '@cantoo/fontkit';
import { PdfAnnotationSubtype } from '@embedpdf/models';

import { fieldAppearancePdf } from '../forms/field-appearance';
import { buttonStates, faceBytes, lacking } from '../forms/fill-fields';
import { EngineError, type FormField } from '../types';
import { saveDocumentBytes } from '../text-edit/content';
import type { RawAccess } from './host/hosted-engine';

/**
 * The appearance of each widget of a text or choice field, as one-page documents. Refuses
 * letters the face lacks (as text boxes do) before anything is changed.
 */
export async function fieldPages(field: FormField): Promise<Uint8Array[]> {
  const { default: fontkit } = await import('@cantoo/fontkit');
  const out: Uint8Array[] = [];
  for (const widget of field.widgets ?? []) {
    const bytes = faceBytes(widget.look?.face ?? 'Arimo-Regular');
    const missing = lacking(fontkit.create(bytes) as Font, field);
    if (missing.length > 0) {
      throw new EngineError(
        'unsupported',
        `Form fields cannot show these characters yet: ${missing.join(' ')}`,
      );
    }
    out.push(await fieldAppearancePdf(field, widget, bytes, fontkit));
  }
  return out;
}

const WIDGET: number = PdfAnnotationSubtype.WIDGET;
/** The picture at rest (`FPDF_ANNOT_APPEARANCEMODE_NORMAL`). */
const NORMAL = 0;

/** Runs `fn` with the `ordinal`th widget of a page. */
function withWidget(raw: RawAccess, page: number, ordinal: number, fn: (annot: number) => void) {
  const m = raw.module;
  let left = ordinal;
  for (let i = 0; i < m.FPDFPage_GetAnnotCount(page); i++) {
    const annot = m.FPDFPage_GetAnnot(page, i);
    try {
      if (m.FPDFAnnot_GetSubtype(annot) !== WIDGET || left-- > 0) continue;
      fn(annot);
      return;
    } finally {
      m.FPDFPage_CloseAnnot(annot);
    }
  }
  throw new EngineError('internal', 'A form field is no longer on its page');
}

function setAppearance(raw: RawAccess, annot: number, pdf: Uint8Array): boolean {
  const m = raw.module;
  return raw.memory.withMem(pdf.length, (ptr) => {
    raw.memory.heap().HEAPU8.set(pdf, ptr);
    const doc = m.FPDF_LoadMemDocument(ptr, pdf.length, '');
    if (!doc) return false;
    try {
      return m.EPDFAnnot_SetAppearanceFromPage(annot, doc, 0);
    } finally {
      m.FPDF_CloseDocument(doc);
    }
  });
}

/** The picture of each widget of a field, as a page; `null` for one that has none. */
export type Pictures = readonly (Uint8Array | null)[];

function eachWidget(
  raw: RawAccess,
  field: FormField,
  fn: (annot: number, i: number) => void,
): void {
  for (const [i, widget] of (field.widgets ?? []).entries()) {
    const page = raw.doc.acquirePage(widget.pageIndex);
    try {
      withWidget(raw, page.pagePtr, widget.ordinal ?? 0, (annot) => fn(annot, i));
    } finally {
      page.release();
    }
  }
}

/** The pictures `field` has now; undefined when one of them cannot be had. */
export function picturesOf(raw: RawAccess, field: FormField): Pictures | undefined {
  const m = raw.module;
  const out: (Uint8Array | null)[] = [];
  let whole = true;
  eachWidget(raw, field, (annot, i) => {
    out[i] = null;
    if (!m.EPDFAnnot_HasAppearanceStream(annot, NORMAL)) return;
    const doc = m.EPDFAnnot_ExportAppearanceAsDocument(annot);
    if (!doc) {
      whole = false;
      return;
    }
    try {
      out[i] = saveDocumentBytes(m, raw.memory, doc);
    } finally {
      m.FPDF_CloseDocument(doc);
    }
  });
  return whole ? out : undefined;
}

/** Shows `field`: a button by its state, any other by `pictures`. */
export function showField(raw: RawAccess, field: FormField, pictures?: Pictures): void {
  const m = raw.module;
  const states = buttonStates(field);
  eachWidget(raw, field, (annot, i) => {
    const picture = pictures?.[i];
    let ok: boolean;
    if (picture) ok = setAppearance(raw, annot, picture);
    else if (pictures) ok = m.FPDFAnnot_SetAP(annot, NORMAL, 0);
    else {
      // Each button by itself: PDFium's form filler knows them by what they stand for, which two
      // may share. `save()` writes the state as the name it is.
      const text = raw.memory.wideString(states[i] ?? 'Off');
      ok = m.FPDFAnnot_SetStringValue(annot, 'AS', text);
      raw.memory.free(text);
    }
    if (!ok) throw new EngineError('internal', `Could not show the field ${field.name}`);
  });
  for (const page of new Set(field.widgets?.map((w) => w.pageIndex))) raw.dropPageCache(page);
}
