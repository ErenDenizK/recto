/**
 * Form post-pass of `PdfEditor.save()` (pdf-lib), for what EmbedPDF 2.15 cannot do:
 *
 * - Flatten form fields only. `EPDFAnnot_Flatten` refuses widgets whose normal appearance
 *   is a state dictionary (every checkbox and radio button), and `FPDFPage_Flatten` bakes
 *   and removes *every* annotation of the page. Here each widget's current appearance
 *   (/AP /N, or /AP /N /<AS> for buttons) is drawn into the page content exactly where a
 *   viewer shows it (ISO 32000-2 12.5.5: BBox transformed by Matrix, fitted to Rect), the
 *   widget leaves /Annots, and /AcroForm goes. Other annotations are untouched.
 * - The filled values and their appearances (`forms/fill-fields.ts`, PF-47), before any
 *   flattening.
 *
 * Pure functions of the bytes and the request; the adapter runs them around PDFium.
 */

import {
  concatTransformationMatrix,
  drawObject,
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFName,
  PDFNumber,
  type PDFObject,
  popGraphicsState,
  pushGraphicsState,
  PDFRef,
  PDFStream,
} from '@cantoo/pdf-lib';
import { appearanceTransform, layGrounds } from '../forms/field-grounds';
import { type FieldValues, fillFields, type Undrawn } from '../forms/fill-fields';
import { PDFLIB_LOAD_TICKS, PDFLIB_SAVE_TICKS } from '../pdflib/ticks';

export interface FormFinalizeRequest extends Undrawn {
  /** Bake widget appearances into the pages and remove the form. */
  readonly flatten: boolean;
  /** The bytes go to other readers: marks over fields show there too (`forms/field-grounds.ts`). */
  readonly leaving?: boolean;
  /** What was filled, by full field name. */
  readonly values: FieldValues;
  /** Password of an encrypted input (the output is written unencrypted). */
  readonly password?: string;
}

export interface FormFinalizeResult {
  readonly bytes: ArrayBuffer;
  /** Fields whose value has no picture (`fillFields`). */
  readonly left: readonly string[];
  /** Widgets drawn into page content. */
  readonly flattened: number;
}

const N = {
  AcroForm: PDFName.of('AcroForm'),
  Annots: PDFName.of('Annots'),
  AP: PDFName.of('AP'),
  AS: PDFName.of('AS'),
  BBox: PDFName.of('BBox'),
  F: PDFName.of('F'),
  Matrix: PDFName.of('Matrix'),
  N: PDFName.of('N'),
  Rect: PDFName.of('Rect'),
  Subtype: PDFName.of('Subtype'),
  Widget: PDFName.of('Widget'),
};

/** Annotation flags that keep a widget off the page (Invisible, Hidden, NoView). */
const NOT_SHOWN = 1 | 2 | 32;

function numbers(doc: PDFDocument, value: PDFObject | undefined): number[] | undefined {
  // A broken widget is left out, not the save.
  const array = doc.context.lookup(value);
  if (!(array instanceof PDFArray)) return undefined;
  const out: number[] = [];
  for (let i = 0; i < array.size(); i++) {
    const n = doc.context.lookup(array.get(i));
    if (!(n instanceof PDFNumber)) return undefined;
    out.push(n.asNumber());
  }
  return out;
}

/** The appearance stream a viewer shows for the widget now, as a reference. */
function currentAppearance(doc: PDFDocument, widget: PDFDict): PDFRef | undefined {
  const { context } = doc;
  const ap = context.lookup(widget.get(N.AP));
  if (!(ap instanceof PDFDict)) return undefined;
  let normal: PDFObject | undefined = ap.get(N.N);
  const resolved = normal === undefined ? undefined : context.lookup(normal);
  if (resolved instanceof PDFDict && !(resolved instanceof PDFStream)) {
    const state = context.lookup(widget.get(N.AS));
    normal = state instanceof PDFName ? resolved.get(state) : undefined;
  }
  if (normal instanceof PDFRef) {
    return context.lookup(normal) instanceof PDFStream ? normal : undefined;
  }
  if (normal instanceof PDFStream) return context.register(normal);
  return undefined;
}

export async function finalizeForms(
  bytes: ArrayBuffer | Uint8Array,
  request: FormFinalizeRequest,
): Promise<FormFinalizeResult> {
  const doc = await PDFDocument.load(bytes, {
    ...PDFLIB_LOAD_TICKS,
    updateMetadata: false,
    throwOnInvalidObject: false,
    ...(request.password === undefined ? {} : { password: request.password }),
  });
  const { context, catalog } = doc;
  const left = await fillFields(doc, request.values, request);
  if (request.leaving) layGrounds(doc);
  let flattened = 0;
  if (request.flatten) {
    for (const page of doc.getPages()) {
      const annots = context.lookupMaybe(page.node.get(N.Annots), PDFArray);
      if (!annots) continue;
      const keep: PDFObject[] = [];
      for (let i = 0; i < annots.size(); i++) {
        const item = annots.get(i);
        const dict = context.lookupMaybe(item, PDFDict);
        if (dict?.get(N.Subtype) !== N.Widget) {
          keep.push(item);
          continue;
        }
        const flags = context.lookup(dict.get(N.F));
        const hidden = flags instanceof PDFNumber && (flags.asNumber() & NOT_SHOWN) !== 0;
        const appearance = hidden ? undefined : currentAppearance(doc, dict);
        const stream = appearance ? context.lookup(appearance, PDFStream) : undefined;
        const rect = numbers(doc, dict.get(N.Rect));
        const bbox = stream ? numbers(doc, stream.dict.get(N.BBox)) : undefined;
        const matrix = stream ? numbers(doc, stream.dict.get(N.Matrix)) : undefined;
        const cm =
          rect?.length === 4 && bbox?.length === 4
            ? appearanceTransform(rect, bbox, matrix?.length === 6 ? matrix : undefined)
            : undefined;
        if (appearance && cm) {
          const name = page.node.newXObject('FlatWidget', appearance);
          page.pushOperators(
            pushGraphicsState(),
            concatTransformationMatrix(...cm),
            drawObject(name),
            popGraphicsState(),
          );
          flattened += 1;
        }
      }
      if (keep.length === annots.size()) continue;
      if (keep.length === 0) page.node.delete(N.Annots);
      else page.node.set(N.Annots, context.obj(keep));
    }
    catalog.delete(N.AcroForm);
  }
  const saved = await doc.save({
    ...PDFLIB_SAVE_TICKS,
    useObjectStreams: false,
    updateFieldAppearances: false,
  });
  return { bytes: saved.slice().buffer, left, flattened };
}
