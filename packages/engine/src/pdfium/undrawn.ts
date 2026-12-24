/**
 * The characters of a page that PDFium does not draw because their layer is off (DSN-162): its
 * text page has them all the same. What a layer shows hangs on more than a list of layers
 * (membership, visibility expressions, usage), so nothing of it is worked out here: the text that
 * may be on a layer is drawn alone, and what leaves no pixel is not on the page.
 *
 * What may be on a layer is text marked /OC, and text in a Form XObject, whose own /OC no call
 * reports. Text that is invisible in itself, as a scan's recognised text is, is no question of
 * layers and stays. The objects' active flags are used as `pieces.ts` uses them: no part of the
 * content, and put back in the same task. Valid only inside raw access.
 */
import type { PdfDocumentObject, PdfPageObject, Rect as DeviceRect } from '@embedpdf/models';
import type { Rect } from '@pdf-editor/document-model';

import { RawImages } from '../image-objects/raw';
import type { RawAccess } from './host/hosted-engine';
import { renderAlone, withInactive } from './pieces';

/** `FPDF_PAGEOBJ_TEXT` and `FPDF_PAGEOBJ_FORM`. */
const TEXT = 1;
const FORM = 5;
/** `FPDF_TEXTRENDERMODE_INVISIBLE`. */
const INVISIBLE = 3;
/** Forms in forms are followed this deep. */
const MAX_DEPTH = 12;
/** Room round the characters drawn, points. */
const ROOM = 2;

/** Text that is on one layer, or on none: objects of one place under the same /OC marks. */
interface Piece {
  readonly objects: number[];
  /** The forms it is in, outermost first. */
  readonly inside: readonly number[];
  readonly boxes: Rect[];
}

export function undrawnChars(
  access: RawAccess,
  doc: PdfDocumentObject,
  page: PdfPageObject,
  toDevice: (rect: Rect) => DeviceRect,
): ReadonlySet<number> {
  const { module: m, memory } = access;
  const raw = new RawImages(m, memory);
  const context = access.doc.acquirePage(page.index);
  try {
    const top = raw.pageObjects(context.pagePtr);
    const all = [...top];
    const pieces = new Map<string, Piece>();
    const pieceOf = new Map<number, Piece>();
    const walk = (objects: readonly number[], inside: readonly number[]): void => {
      for (const obj of objects) {
        const type = m.FPDFPageObj_GetType(obj);
        if (type === FORM && inside.length < MAX_DEPTH) {
          const kids = raw.formObjects(obj);
          all.push(...kids);
          walk(kids, [...inside, obj]);
        }
        if (type !== TEXT || m.FPDFTextObj_GetTextRenderMode(obj) === INVISIBLE) continue;
        const marks = layerMarks(raw, obj);
        if (marks.length === 0 && inside.length === 0) continue;
        const key = [...inside, '', ...marks].join(' ');
        const piece = pieces.get(key) ?? { objects: [], inside, boxes: [] };
        piece.objects.push(obj);
        pieces.set(key, piece);
        pieceOf.set(obj, piece);
      }
    };
    walk(top, []);
    if (pieces.size === 0) return new Set();

    const chars = new Map<Piece, number[]>();
    const textPage = context.getTextPage();
    const count = raw.charCount(textPage);
    for (let i = 0; i < count; i += 1) {
      const piece = pieceOf.get(raw.charObject(textPage, i));
      if (piece === undefined) continue;
      piece.boxes.push(raw.charBox(textPage, i));
      const own = chars.get(piece);
      if (own) own.push(i);
      else chars.set(piece, [i]);
    }

    const undrawn = new Set<number>();
    withInactive(access, all, () => {
      for (const [piece, own] of chars) {
        const path = [...piece.inside, ...piece.objects];
        for (const obj of path) m.FPDFPageObj_SetIsActive(obj, true);
        const pixels = renderAlone(access, doc, page, toDevice(around(piece.boxes)));
        for (const obj of path) m.FPDFPageObj_SetIsActive(obj, false);
        if (!pixels.data.some((value, i) => i % 4 === 3 && value > 0)) {
          for (const i of own) undrawn.add(i);
        }
      }
    });
    return undrawn;
  } finally {
    context.release();
  }
}

/** The object's /OC marks: the same handles for all that one BDC and its EMC enclose. */
function layerMarks(raw: RawImages, obj: number): number[] {
  const out: number[] = [];
  const count = raw.m.FPDFPageObj_CountMarks(obj);
  for (let k = 0; k < count; k += 1) {
    const mark = raw.m.FPDFPageObj_GetMark(obj, k);
    if (mark && raw.markName(mark) === 'OC') out.push(mark);
  }
  return out;
}

function around(boxes: readonly Rect[]): Rect {
  let [left, bottom, right, top] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const { x, y, width, height } of boxes) {
    left = Math.min(left, x);
    bottom = Math.min(bottom, y);
    right = Math.max(right, x + width);
    top = Math.max(top, y + height);
  }
  return {
    x: left - ROOM,
    y: bottom - ROOM,
    width: right - left + 2 * ROOM,
    height: top - bottom + 2 * ROOM,
  };
}
