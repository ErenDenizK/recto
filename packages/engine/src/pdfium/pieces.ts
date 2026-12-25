/**
 * A page rendered without one of its pieces, or one piece alone (PF-34): what a drag shows at
 * the old place of the thing it moves, and the thing itself. Valid only inside raw access
 * (`withRawTask` from the adapter's render); nothing of the document changes.
 *
 * - **An image object** is set inactive for the render (`FPDFPageObj_SetIsActive`): PDFium's
 *   renderer skips an inactive object, in the page and inside a Form XObject, and the flag is
 *   no part of the content (the page is not regenerated). Alone, every other object on its
 *   path (the page's, each enclosing form's) is set inactive instead, annotations and forms are
 *   left out and the background is transparent. What is drawn over it (`over`) is the page
 *   with it and everything painted before it inactive, on transparent: a drag lays that over
 *   the moving image, so text over a picture stays over it. Each flag is put back as it was
 *   before the render returns, in the same task, so no other call ever sees it.
 * - **An annotation** is given the hidden flag for the render and its /F put back after. PDFium
 *   has no call that removes a key, so one without /F cannot be hidden without adding /F to the
 *   file, and it writes /F back as a direct integer: one without /F, or with /F indirect or
 *   fractional, is refused (`unsupported`) and the caller keeps its fallback. Alone, its
 *   normal appearance is drawn by `EPDF_RenderAnnotBitmap` with the very matrix the page
 *   render uses for the same rect (`buildUserToDeviceMatrix`), on transparent.
 * - **Several annotations** (PF-36) are hidden together, or drawn alone into one bitmap in the
 *   order given; one that is refused is passed over.
 *
 * The renders themselves are EmbedPDF's (`PdfiumNative.renderPageRect`), the same call the
 * adapter makes for every page and tile, so a piece's pixels line up with the page's.
 *
 * **Marks lie over the fields** (DSN-170). PDFium draws a form's fields after every other
 * annotation, whatever /Annots says, so a field with a ground of its own hid the signature put on
 * it. A page with a mark over a field is drawn without its annotations, then its annotations are
 * drawn over it by the same page render, with every object of the page inactive.
 */
import {
  buildUserToDeviceMatrix,
  type ImageDataLike,
  PdfAnnotationSubtype,
  type PdfDocumentObject,
  type PdfPageObject,
  type PdfRenderPageOptions,
  type Rect as DeviceRect,
} from '@embedpdf/models';
import type { Rect } from '@pdf-editor/document-model';

import { resolveImage } from '../image-objects/locate';
import { RawImages } from '../image-objects/raw';
import { intersects } from '../redaction/pdf-util';
import { EngineError, type PagePiece } from '../types';
import { APPEARANCE_MODE_NORMAL, withAnnotation } from './host/annot-appearance';
import type { RawAccess } from './host/hosted-engine';

/** `FPDF_ANNOT_FLAG_HIDDEN`. */
const ANNOT_HIDDEN = 1 << 1;
/** `FPDF_REVERSE_BYTE_ORDER`: RGBA out, as EmbedPDF renders. */
const RENDER_RGBA = 0x10;
/** `FPDF_ANNOT`: the page's annotations with it. */
const RENDER_ANNOTATIONS = 0x01;
/** `FPDF_OBJECT_NUMBER`. */
const OBJECT_NUMBER = 2;
/** `FPDFBitmap_BGRA`. */
const BITMAP_BGRA = 4;

export interface PiecePixels {
  readonly data: Uint8ClampedArray<ArrayBuffer>;
  readonly width: number;
  readonly height: number;
}

export interface PieceRender {
  readonly doc: PdfDocumentObject;
  readonly page: PdfPageObject;
  /** The rect rendered, EmbedPDF's device space at scale 1 (as `renderPageRect` takes it). */
  readonly rect: DeviceRect;
  readonly options: PdfRenderPageOptions;
  readonly without?: PagePiece;
  readonly only?: PagePiece;
  readonly over?: Extract<PagePiece, { kind: 'image' }>;
}

const WIDGET: number = PdfAnnotationSubtype.WIDGET;
/** Annotations that are no marks: a field, a link's box, the window of a note. */
const NO_MARK: ReadonlySet<number> = new Set([
  WIDGET,
  PdfAnnotationSubtype.LINK,
  PdfAnnotationSubtype.POPUP,
]);

/** Whether a mark of the page lies over one of its form's fields. */
function marksOverFields(access: RawAccess, pagePtr: number): boolean {
  const { module: m, memory } = access;
  const fields: Rect[] = [];
  const marks: Rect[] = [];
  memory.withMem(16, (p) => {
    for (let i = 0; i < m.FPDFPage_GetAnnotCount(pagePtr); i++) {
      const annot = m.FPDFPage_GetAnnot(pagePtr, i);
      const kind = m.FPDFAnnot_GetSubtype(annot);
      if ((kind === WIDGET || !NO_MARK.has(kind)) && m.EPDFAnnot_GetRect(annot, p)) {
        const [x0, y0, x1, y1] = [0, 4, 8, 12].map((at) => memory.f32(p + at)) as [
          number,
          number,
          number,
          number,
        ];
        (kind === WIDGET ? fields : marks).push({
          x: Math.min(x0, x1),
          y: Math.min(y0, y1),
          width: Math.abs(x1 - x0),
          height: Math.abs(y1 - y0),
        });
      }
      m.FPDFPage_CloseAnnot(annot);
    }
  });
  return marks.some((mark) => fields.some((field) => intersects(mark, field)));
}

/** The annotations of the page but its fields, drawn over `under` as the page render does. */
function withMarks(access: RawAccess, r: PieceRender, pagePtr: number, under: PiecePixels) {
  const { module: m, memory } = access;
  const { width, height } = under;
  const buffer = memory.malloc(under.data.length);
  const matrix = memory.malloc(6 * 4);
  const clip = memory.malloc(4 * 4);
  let bitmap = 0;
  try {
    memory.heap().HEAPU8.set(under.data, buffer);
    bitmap = m.FPDFBitmap_CreateEx(width, height, BITMAP_BGRA, buffer, width * 4);
    if (!bitmap) throw new EngineError('out-of-memory', 'FPDFBitmap_CreateEx failed');
    const M = buildUserToDeviceMatrix(r.rect, r.options.rotation ?? 0, width, height);
    const floats = memory.heap().HEAPF32;
    floats.set([M.a, M.b, M.c, M.d, M.e, M.f], matrix >> 2);
    floats.set([0, 0, width, height], clip >> 2);
    withInactive(access, new RawImages(m, memory).pageObjects(pagePtr), () =>
      m.FPDF_RenderPageBitmapWithMatrix(
        bitmap,
        pagePtr,
        matrix,
        clip,
        RENDER_RGBA | RENDER_ANNOTATIONS,
      ),
    );
    const data = new Uint8ClampedArray(under.data.length);
    data.set(memory.readBytes(buffer, data.length));
    return { data, width, height };
  } finally {
    if (bitmap) m.FPDFBitmap_Destroy(bitmap);
    memory.free(clip);
    memory.free(matrix);
    memory.free(buffer);
  }
}

/** The page as it is shown: its content, its fields, and its marks over both. */
function renderRect(access: RawAccess, r: PieceRender, options: PdfRenderPageOptions): PiecePixels {
  if (!options.withAnnotations || !options.withForms) return renderPlain(access, r, options);
  const page = access.doc.acquirePage(r.page.index);
  try {
    if (!marksOverFields(access, page.pagePtr)) return renderPlain(access, r, options);
    const under = renderPlain(access, r, { ...options, withAnnotations: false });
    return withMarks(access, r, page.pagePtr, under);
  } finally {
    page.release();
  }
}

/** EmbedPDF's render of `rect`, read out of its (synchronous) task. */
function renderPlain(
  access: RawAccess,
  r: PieceRender,
  options: PdfRenderPageOptions,
): PiecePixels {
  let out: ImageDataLike | undefined;
  let failed: unknown;
  access.native.renderPageRect(r.doc, r.page, r.rect, options).wait(
    (image) => {
      out = image;
    },
    (error) => {
      failed = error;
    },
  );
  if (!out) {
    throw new EngineError('internal', `The page could not be rendered: ${JSON.stringify(failed)}`);
  }
  // EmbedPDF has already copied the pixels out of the wasm heap into an array of their own.
  return { data: out.data, width: out.width, height: out.height };
}

/** Whether `obj` is active now (`FPDFPageObj_GetIsActive`). */
function isActive(access: RawAccess, obj: number): boolean {
  return access.memory.withMem(4, (p) =>
    access.module.FPDFPageObj_GetIsActive(obj, p) ? access.memory.i32(p) !== 0 : true,
  );
}

/** Runs `fn` with each of `objects` inactive, each put back as it was afterwards. */
function withInactive<R>(access: RawAccess, objects: readonly number[], fn: () => R): R {
  const m = access.module;
  const changed: number[] = [];
  try {
    for (const obj of objects) {
      if (!isActive(access, obj)) continue;
      if (!m.FPDFPageObj_SetIsActive(obj, false)) {
        throw new EngineError('internal', 'PDFium did not set an object inactive');
      }
      changed.push(obj);
    }
    return fn();
  } finally {
    for (const obj of changed) m.FPDFPageObj_SetIsActive(obj, true);
  }
}

/**
 * The objects beside the image's path, level by level (the page's, then each form's): with
 * `keep` 'path', every one but the path (the image alone); with 'over', every one painted
 * before it and the image itself, so what is painted after it is what is left.
 */
function besideImage(
  raw: RawImages,
  pagePtr: number,
  path: readonly number[],
  keep: 'path' | 'over',
): number[] {
  const out: number[] = [];
  let objects = raw.pageObjects(pagePtr);
  for (const [depth, index] of path.entries()) {
    const last = depth === path.length - 1;
    out.push(
      ...objects.filter((_, i) =>
        keep === 'path' ? i !== index : i < index || (last && i === index),
      ),
    );
    const next = objects[index];
    if (next === undefined || last) break;
    objects = raw.formObjects(next);
  }
  return out;
}

/**
 * The annotations `ids` drawn alone over `r.rect`, in that order, on transparent, aligned with
 * the page render; one with no appearance is passed over when `lenient`, else refused.
 */
function annotationsAlone(
  access: RawAccess,
  r: PieceRender,
  ids: readonly string[],
  lenient: boolean,
): PiecePixels {
  const { module: m, memory } = access;
  const scale = Math.max(0.01, r.options.scaleFactor ?? 1);
  const rotation = r.options.rotation ?? 0;
  const swap = (rotation & 1) === 1;
  // Sized as EmbedPDF sizes a page render of the same rect.
  const width = Math.max(1, Math.round((swap ? r.rect.size.height : r.rect.size.width) * scale));
  const height = Math.max(1, Math.round((swap ? r.rect.size.width : r.rect.size.height) * scale));
  const stride = width * 4;
  const buffer = memory.malloc(stride * height);
  const matrix = memory.malloc(6 * 4);
  let bitmap = 0;
  try {
    bitmap = m.FPDFBitmap_CreateEx(width, height, BITMAP_BGRA, buffer, stride);
    if (!bitmap) throw new EngineError('out-of-memory', 'FPDFBitmap_CreateEx failed');
    m.FPDFBitmap_FillRect(bitmap, 0, 0, width, height, 0);
    const M = buildUserToDeviceMatrix(r.rect, rotation, width, height);
    new Float32Array(memory.heap().HEAPF32.buffer, matrix, 6).set([M.a, M.b, M.c, M.d, M.e, M.f]);
    const page = access.doc.acquirePage(r.page.index);
    try {
      for (const id of ids) {
        const drawn = withAnnotation(access, r.page.index, id, (annot) =>
          m.EPDF_RenderAnnotBitmap(
            bitmap,
            page.pagePtr,
            annot,
            APPEARANCE_MODE_NORMAL,
            matrix,
            RENDER_RGBA,
          ),
        );
        if (!drawn && !lenient) {
          throw new EngineError('unsupported', 'The annotation has no appearance to draw');
        }
      }
    } finally {
      page.release();
    }
    const data = new Uint8ClampedArray(stride * height);
    data.set(memory.readBytes(buffer, stride * height));
    return { data, width, height };
  } finally {
    if (bitmap) m.FPDFBitmap_Destroy(bitmap);
    memory.free(matrix);
    memory.free(buffer);
  }
}

/**
 * Whether the annotation's /F is a direct whole number: the only /F that `FPDFAnnot_SetFlags`
 * writes back as it was (it writes a direct integer; an indirect /F would become direct, a
 * fraction would lose its part).
 */
function plainFlags(access: RawAccess, annot: number): boolean {
  const m = access.module;
  if (m.FPDFAnnot_GetValueType(annot, 'F') !== OBJECT_NUMBER) return false;
  return access.memory.withMem(4, (p) => {
    if (!m.FPDFAnnot_GetNumberValue(annot, 'F', p)) return false;
    return Number.isInteger(access.memory.heap().HEAPF32[p >> 2]);
  });
}

/**
 * Runs `fn` with the annotation `id` hidden, its /F put back after; refuses one whose /F is
 * missing or not a direct whole number, which hiding would change in the file.
 */
function withHidden<R>(access: RawAccess, pageIndex: number, id: string, fn: () => R): R {
  const m = access.module;
  return withAnnotation(access, pageIndex, id, (annot) => {
    if (!m.FPDFAnnot_HasKey(annot, 'F') || !plainFlags(access, annot)) {
      throw new EngineError(
        'unsupported',
        'The annotation has no plain /F; hiding it would change /F in the file',
      );
    }
    const flags = m.FPDFAnnot_GetFlags(annot);
    if (!m.FPDFAnnot_SetFlags(annot, flags | ANNOT_HIDDEN)) {
      throw new EngineError('internal', 'PDFium did not hide the annotation');
    }
    try {
      return fn();
    } finally {
      m.FPDFAnnot_SetFlags(annot, flags);
    }
  });
}

/** Runs `fn` with each of `ids` hidden (`withHidden`), those refused left as they are. */
function withAllHidden<R>(
  access: RawAccess,
  pageIndex: number,
  ids: readonly string[],
  fn: () => R,
): R {
  const [id, ...rest] = ids;
  if (id === undefined) return fn();
  const next = () => withAllHidden(access, pageIndex, rest, fn);
  const plain = withAnnotation(
    access,
    pageIndex,
    id,
    (annot) => access.module.FPDFAnnot_HasKey(annot, 'F') && plainFlags(access, annot),
  );
  return plain ? withHidden(access, pageIndex, id, next) : next();
}

/**
 * The render `r` asks for: without its `without` piece, of its `only` piece alone, or of what
 * is drawn over its `over` image.
 */
export function renderPiece(access: RawAccess, r: PieceRender): PiecePixels {
  const raw = new RawImages(access.module, access.memory);
  const piece = r.only ?? r.over ?? r.without;
  if (!piece) return renderRect(access, r, r.options);
  if (piece.kind === 'annotation') {
    if (r.only) return annotationsAlone(access, r, [piece.id], false);
    return withHidden(access, r.page.index, piece.id, () => renderRect(access, r, r.options));
  }
  if (piece.kind === 'annotations') {
    if (r.only) return annotationsAlone(access, r, piece.ids, true);
    return withAllHidden(access, r.page.index, piece.ids, () => renderRect(access, r, r.options));
  }
  const page = access.doc.acquirePage(r.page.index);
  try {
    const place = resolveImage(raw, page.pagePtr, piece.ref);
    if (r.over) {
      const over = { ...r.options, transparentBackground: true };
      return withInactive(access, besideImage(raw, page.pagePtr, place.path, 'over'), () =>
        renderRect(access, r, over),
      );
    }
    if (!r.only) return withInactive(access, [place.obj], () => renderRect(access, r, r.options));
    const alone: PdfRenderPageOptions = {
      ...r.options,
      withAnnotations: false,
      withForms: false,
      transparentBackground: true,
    };
    return withInactive(access, besideImage(raw, page.pagePtr, place.path, 'path'), () =>
      renderRect(access, r, alone),
    );
  } finally {
    page.release();
  }
}
