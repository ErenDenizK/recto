/**
 * Colours and PDFium's content writer (PF-38). The writer behind `FPDFPage_GenerateContent`
 * (@embedpdf/pdfium 2.15.1) reads spot (`Separation`, `DeviceN`), `Indexed` and `Lab` colours and
 * writes them back as black, for every object of the stream an edit rewrites: a changed letter
 * turned a logo black, on the page and in the saved file. The raw API does not name an object's
 * colour space, so the writer itself is asked: a private copy of the page is rewritten with
 * nothing changed, and each object's painted colour is compared before and after. A page that
 * loses one is refused as one that loses a text clip is (`text-clip`, PF-29), before anything
 * changes. Lifts when the writer keeps these colours.
 */
import type { WrappedPdfiumModule } from '@embedpdf/pdfium';
import type { SourceId } from '@pdf-editor/document-model';

import type { RawAccess } from '../pdfium/host/hosted-engine';
import { PAGEOBJ_FORM, PAGEOBJ_PATH, PAGEOBJ_TEXT, RawText, type Rgba } from './raw';

/** `FPDF_PAGEOBJ_IMAGE`. */
const PAGEOBJ_IMAGE = 3;
/** A channel may move this much in the writer's rounding, of 255. */
const TOLERANCE = 8;

type Painted = readonly (Rgba | undefined)[];

/** The colours `obj` paints with: a colour it only carries is never seen. */
function painted(raw: RawText, obj: number): Painted {
  const type = raw.objectType(obj);
  let fill = false;
  let stroke = false;
  if (type === PAGEOBJ_PATH) {
    const mode = raw.pathDrawMode(obj);
    fill = (mode?.fill ?? 0) !== 0;
    stroke = mode?.stroke ?? false;
  } else if (type === PAGEOBJ_TEXT) {
    const mode = raw.renderMode(obj) % 4;
    fill = mode === 0 || mode === 2;
    stroke = mode === 1 || mode === 2;
  }
  return [fill ? raw.fillColor(obj) : undefined, stroke ? raw.strokeColor(obj) : undefined];
}

const near = (a: Rgba | undefined, b: Rgba | undefined): boolean =>
  a === undefined || (b !== undefined && a.every((v, i) => Math.abs(v - (b[i] ?? 0)) <= TOLERANCE));
const same = (a: Painted, b: Painted | undefined): boolean =>
  b !== undefined && a.every((colour, i) => near(colour, b[i]));

/** A colour of `before` is gone in `after`: object by object, or anywhere when the count changed. */
function lost(before: readonly Painted[], after: readonly Painted[]): boolean {
  if (before.length === after.length) return before.some((c, i) => !same(c, after[i]));
  return before.some((c) => !after.some((d) => same(c, d)));
}

/** Runs `change` on a copy of the page and rewrites it; the objects `read` finds, before and after. */
function rewritten(
  access: RawAccess,
  raw: RawText,
  pageIndex: number,
  read: (pagePtr: number) => readonly number[],
  change: (pagePtr: number) => void,
): boolean {
  const { module: m, memory } = access;
  const doc = m.FPDF_CreateNewDocument();
  if (!doc) throw new Error('FPDF_CreateNewDocument failed');
  let page = 0;
  const load = () => {
    page = m.FPDF_LoadPage(doc, 0);
    if (!page) throw new Error('FPDF_LoadPage failed on the copy');
  };
  try {
    const imported = memory.withMem(4, (ptr) => {
      memory.heap().HEAP32[ptr >> 2] = pageIndex;
      return m.FPDF_ImportPagesByIndex(doc, access.docPtr, ptr, 1, 0);
    });
    if (!imported) throw new Error('FPDF_ImportPagesByIndex failed');
    load();
    change(page);
    const before = read(page).map((obj) => painted(raw, obj));
    if (!m.FPDFPage_GenerateContent(page)) throw new Error('FPDFPage_GenerateContent failed');
    m.FPDF_ClosePage(page);
    load();
    return lost(
      before,
      read(page).map((obj) => painted(raw, obj)),
    );
  } finally {
    if (page) m.FPDF_ClosePage(page);
    m.FPDF_CloseDocument(doc);
  }
}

/** The forms of the page an edit could take an object out of, as paths of object indices. */
function editableForms(raw: RawText, access: RawAccess, pageIndex: number): number[][] {
  const page = access.doc.acquirePage(pageIndex);
  try {
    const out: number[][] = [];
    const walk = (objects: readonly number[], path: readonly number[]): void => {
      objects.forEach((obj, i) => {
        if (raw.objectType(obj) !== PAGEOBJ_FORM || path.length >= 4) return;
        const inner = raw.formObjects(obj);
        const types = inner.map((child) => raw.objectType(child));
        if (inner.length > 1 && types.some((t) => t === PAGEOBJ_TEXT || t === PAGEOBJ_IMAGE)) {
          out.push([...path, i]);
        }
        walk(inner, [...path, i]);
      });
    };
    walk(raw.pageObjects(page.pagePtr), []);
    return out;
  } finally {
    page.release();
  }
}

function measure(access: RawAccess, pageIndex: number): boolean {
  const raw = new RawText(access.module, access.memory);
  const m = access.module;
  const top = rewritten(
    access,
    raw,
    pageIndex,
    (page) => raw.pageObjects(page),
    (page) => {
      // Moved by nothing: every object, and so every stream of the page, is written again.
      for (const obj of raw.pageObjects(page)) m.FPDFPageObj_Transform(obj, 1, 0, 0, 1, 0, 0);
    },
  );
  if (top) return true;
  return editableForms(raw, access, pageIndex).some((path) => {
    const form = (page: number) =>
      path.reduce(
        (at, i, depth) => (depth === 0 ? raw.pageObjects(page) : raw.formObjects(at))[i] ?? 0,
        0,
      );
    return rewritten(
      access,
      raw,
      pageIndex,
      (page) => raw.formObjects(form(page)),
      (page) => {
        // A form is written again when an object leaves it, as an edit of its text does.
        const owner = form(page);
        const first = raw.formObjects(owner)[0] ?? 0;
        if (m.FPDFFormObj_RemoveObject(owner, first)) m.FPDFPageObj_Destroy(first);
      },
    );
  });
}

/** Asked once per page: an edit cannot bring such a colour to a page that has none. */
const known = new WeakMap<WrappedPdfiumModule, Map<string, boolean>>();

/**
 * Rewriting the page would turn a colour on it black. `source` and `sourcePageIndex` name the page
 * (a dry run's copy answers as its source does), `pageIndex` is where it is in `access`.
 */
export function rewriteLosesColour(
  access: RawAccess,
  pageIndex: number,
  source: SourceId | string = access.sourceId,
  sourcePageIndex: number = pageIndex,
): boolean {
  let pages = known.get(access.module);
  if (!pages) known.set(access.module, (pages = new Map<string, boolean>()));
  const key = `${source}:${sourcePageIndex}`;
  let answer = pages.get(key);
  if (answer === undefined) pages.set(key, (answer = measure(access, pageIndex)));
  return answer;
}
