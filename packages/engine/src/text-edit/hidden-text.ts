/**
 * Text the page does not show (TXT-30): that of a layer switched off, or of a form that belongs
 * to one. PDFium's text page reads it like any other, so it was offered for editing and read
 * out. The raw API names an object's layer but not whether the layer is on, so the renderer is
 * asked: each piece of layered text is drawn alone, where it stands, on a page of its own
 * handle, and what draws nothing there, though its glyphs have ink, is hidden. Text that paints
 * nothing by itself (a scan's recognised words) is filled for the question; glyphs without any
 * shape (spaces, some scanners' fonts) cannot be asked and stay as they were. A piece keeps its
 * answer until an edit changes its place: a form of 500 fields is drawn once, not after each edit.
 */
import type { WrappedPdfiumModule } from '@embedpdf/pdfium';
import type { Rect, SourceId } from '@pdf-editor/document-model';

import type { TextMatrix } from '../types';
import type { RawAccess } from '../pdfium/host/hosted-engine';
import { multiply, PAGEOBJ_FORM, PAGEOBJ_TEXT, type Point, type RawText } from './raw';

/** The marked-content tag of optional content. */
const LAYER = 'OC';
/** Pixels of the longer side a piece is drawn at, at most. */
const LONGEST = 1500;
/** `FPDFBitmap_BGRA`. */
const BITMAP_BGRA = 4;
/** Text render modes that paint nothing (3 `Tr`, and 7, which only clips), and the one that fills. */
const UNPAINTED: ReadonlySet<number> = new Set([3, 7]);
const FILL = 0;
/** Room round a piece, pixels. */
const ROOM = 2;
/** Pages whose answers are kept. */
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

/** Where the piece's objects stand on the page (`FPDFPageObj_GetBounds`, out of their forms). */
function placesOf(raw: RawText, { forms, objects }: Piece): (Rect | undefined)[] {
  const [a, b, c, d, e, f] = forms.reduceRight<TextMatrix>(
    (out, form) => multiply(out, raw.matrix(form)),
    [1, 0, 0, 1, 0, 0],
  );
  return objects.map(({ obj }) => {
    const own = raw.bounds(obj);
    return own && around([own], (x, y) => ({ x: a * x + c * y + e, y: b * x + d * y + f }));
  });
}

/** The rect round the corners of `rects`, each put through `to`. */
function around(rects: readonly Rect[], to: (x: number, y: number) => Point): Rect {
  const corners = rects.flatMap((r) =>
    [r.x, r.x + r.width].flatMap((x) => [r.y, r.y + r.height].map((y) => to(x, y))),
  );
  const [xs, ys] = [corners.map((c) => c.x), corners.map((c) => c.y)];
  const [x, y] = [Math.min(...xs), Math.min(...ys)];
  return { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y };
}

/** Which objects of the pieces at `wanted` the page does not show. */
function measure(
  access: RawAccess,
  raw: RawText,
  pageIndex: number,
  wanted: readonly number[],
): boolean[][] {
  const { module: m, memory } = access;
  // A handle of its own: switching objects off and filling them marks them as changed.
  const page = m.FPDF_LoadPage(access.docPtr, pageIndex);
  if (!page) throw new Error('FPDF_LoadPage failed');
  const pageWidth = Math.max(1, Math.round(m.FPDF_GetPageWidthF(page)));
  const pageHeight = Math.max(1, Math.round(m.FPDF_GetPageHeightF(page)));
  const toDevice = (x: number, y: number): Point =>
    memory.withMem(8, (p) => {
      m.FPDF_PageToDevice(page, 0, 0, pageWidth, pageHeight, 0, x, y, p, p + 4);
      return { x: memory.i32(p), y: memory.i32(p + 4) };
    });
  /** Whether what is active leaves a pixel at `places`. */
  const draws = (places: readonly Rect[]): boolean => {
    const at = around(places, toDevice);
    const scale = Math.min(1, LONGEST / Math.max(at.width, at.height, 1));
    const width = Math.max(1, Math.round(pageWidth * scale));
    const height = Math.max(1, Math.round(pageHeight * scale));
    const x0 = Math.max(0, Math.floor(at.x * scale) - ROOM);
    const y0 = Math.max(0, Math.floor(at.y * scale) - ROOM);
    const w = Math.min(width, Math.ceil((at.x + at.width) * scale) + ROOM) - x0;
    const h = Math.min(height, Math.ceil((at.y + at.height) * scale) + ROOM) - y0;
    if (!(w > 0 && h > 0)) return false;
    const buffer = memory.malloc(w * h * 4);
    const bitmap = m.FPDFBitmap_CreateEx(w, h, BITMAP_BGRA, buffer, w * 4);
    try {
      if (!bitmap) throw new Error('FPDFBitmap_CreateEx failed');
      m.FPDFBitmap_FillRect(bitmap, 0, 0, w, h, 0);
      m.FPDF_RenderPageBitmap(bitmap, page, -x0, -y0, width, height, 0, 0);
      return memory.readBytes(buffer, w * h * 4).some((v) => v !== 0);
    } finally {
      if (bitmap) m.FPDFBitmap_Destroy(bitmap);
      memory.free(buffer);
    }
  };
  try {
    const pieces = layeredText(raw, page);
    const off = (objects: readonly number[]) => {
      for (const obj of objects) {
        m.FPDFPageObj_SetIsActive(obj, false);
        if (raw.objectType(obj) === PAGEOBJ_FORM) off(raw.formObjects(obj));
      }
    };
    off(raw.pageObjects(page));
    return wanted.map((at) => {
      const piece = pieces[at];
      if (!piece) return [];
      const own = [...piece.forms, ...piece.objects.map(({ obj }) => obj)];
      for (const obj of own) m.FPDFPageObj_SetIsActive(obj, true);
      for (const { obj } of piece.objects) {
        if (UNPAINTED.has(raw.renderMode(obj))) m.FPDFTextObj_SetTextRenderMode(obj, FILL);
      }
      const drawn = draws(placesOf(raw, piece).filter((r) => r !== undefined));
      for (const obj of own) m.FPDFPageObj_SetIsActive(obj, false);
      return piece.objects.map(
        ({ obj }) =>
          !drawn &&
          (raw.renderedText(access.docPtr, page, obj, 1)?.bytes.some((v) => v !== 0) ?? false),
      );
    });
  } finally {
    m.FPDF_ClosePage(page);
  }
}

/**
 * A name for each piece that lasts over edits elsewhere: where its objects stand, and which of
 * how many it is there (a price in two layers stands in one place twice).
 */
function namesOf(raw: RawText, pieces: readonly Piece[]): string[] {
  const places = pieces.map((piece) =>
    placesOf(raw, piece)
      .map((r) => (r ? [r.x, r.y, r.width, r.height].map((v) => v.toFixed(2)).join() : 'x'))
      .join(' '),
  );
  const total = new Map<string, number>();
  const nth = places.map((place) => {
    const n = (total.get(place) ?? 0) + 1;
    total.set(place, n);
    return n;
  });
  return places.map((place, i) => `${nth[i]}/${total.get(place)} ${place}`);
}

/** By the pieces' names: which of a piece's objects are hidden. */
type Answers = ReadonlyMap<string, boolean[]>;
/** The answers per page. */
const known = new WeakMap<WrappedPdfiumModule, Map<string, Answers>>();

/**
 * The paths (`TextRunRef.objectPath`, joined by `/`) of the page's text objects it does not show.
 * `source` and `sourcePageIndex` name the page it is: a dry run's copy, which has lost the file's
 * layers, answers as its source did.
 */
export function hiddenText(
  access: RawAccess,
  raw: RawText,
  pagePtr: number,
  pageIndex: number,
  source: SourceId | string = access.sourceId,
  sourcePageIndex: number = pageIndex,
): ReadonlySet<string> {
  const pieces = layeredText(raw, pagePtr);
  if (pieces.length === 0) return NONE;
  let pages = known.get(access.module);
  if (!pages) known.set(access.module, (pages = new Map<string, Answers>()));
  const key = `${source}:${sourcePageIndex}`;
  const before = pages.get(key);
  const names = namesOf(raw, pieces);
  const wanted = names.flatMap((name, i) => (before?.has(name) ? [] : [i]));
  const fresh = wanted.length > 0 ? measure(access, raw, pageIndex, wanted) : [];
  const answers = names.map((name, i) => before?.get(name) ?? fresh[wanted.indexOf(i)] ?? []);
  pages.delete(key);
  pages.set(key, new Map(names.map((name, i) => [name, answers[i] ?? []])));
  const [oldest] = pages.keys();
  if (pages.size > KNOWN_PAGES && oldest !== undefined) pages.delete(oldest);
  return new Set(
    pieces.flatMap(({ objects }, i) =>
      objects.filter((_, k) => answers[i]?.[k]).map(({ path }) => path),
    ),
  );
}
