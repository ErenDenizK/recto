/**
 * What the image tool does not take, so a press on it can say why in one sentence (DSN-120):
 *
 * - **Shared forms** (`sharedForms`): an image inside a Form XObject that the document draws
 *   more than once (on other pages, or twice on this one). Every image edit takes the image out
 *   of its form (`editor.ts`), so the other places would lose it without a word: such an image
 *   is listed (`LocatedImage.sharedForm`) and not edited. Told from a snapshot of the document,
 *   as text edits tell a shared form (`text-edit/analysis.ts`): one save and parse of the
 *   whole document, only for a page with an image in a form. That is about 0.5 s for 500 pages
 *   and 1.1 s for 53 MB, so one snapshot is kept (`Snapshots`) and serves every listing and
 *   edit until a call that may change a document begins (`Snapshots`, told by the worker).
 * - **At a point** (`imageAbsenceAt`), where no image is listed: `nested`, an image inside forms
 *   deeper than the image tool walks (`MAX_FORM_DEPTH`); `drawing`, a drawn shape (a path that
 *   paints) smaller than the page. Text, empty paper and a shape the size of the page (a
 *   background) say nothing.
 */
import type { PDFDocument, PDFRef } from '@cantoo/pdf-lib';

import type { RawAccess } from '../pdfium/host/hosted-engine';
import {
  formData,
  formResources,
  formUseCount,
  interpret,
  loadSnapshot,
  pageContent,
  pageResources,
  savePagesBytes,
} from '../text-edit/content';
import { PAGEOBJ_FORM, PAGEOBJ_PATH } from '../text-edit/raw';
import type { ImageAbsence, TextMatrix } from '../types';
import { applyMatrix, multiplyMatrix } from './geometry';
import { type ImagePlace, MAX_FORM_DEPTH } from './locate';
import { PAGEOBJ_IMAGE, type RawImages } from './raw';

/** A point in user space. */
interface Point {
  readonly x: number;
  readonly y: number;
}

/** Deepest form nesting the hit test walks. */
const MAX_WALK_DEPTH = 32;
/** A drawn shape covering at least this share of the page is its background. */
const BACKGROUND_SHARE = 0.9;

/** How many objects of `type` come before `index` in `objects`. */
function countBefore(raw: RawImages, objects: readonly number[], index: number, type: number) {
  let n = 0;
  for (let i = 0; i < index; i++) if (raw.objectType(objects[i] ?? 0) === type) n++;
  return n;
}

/** A parsed snapshot of a document, and how often it draws each form (by object number). */
interface Snapshot {
  readonly doc: PDFDocument;
  readonly uses: Map<string, number>;
}

/**
 * The last document snapshot taken, kept while no call that may change a document has begun
 * (the worker tells each one's start and end, `begin` and `end`). It is kept only when no such
 * call ran while it was taken, and given again only when none began since, but for the image
 * edit asking (`inEdit`: its own call has begun, `begin(true)`, and changed nothing yet). It is
 * dropped when any other such call begins and when any ends, a close included, so a parsed copy
 * of a large document is never held past a change or the document. Not `gated` (tests on the
 * engine itself), every lookup takes a fresh one.
 */
export class Snapshots {
  private revision = 0;
  private running = 0;
  private kept:
    | { source: string; docPtr: number; revision: number; snapshot: Snapshot }
    | undefined;

  constructor(private readonly gated = false) {}

  /** Whether a snapshot is held now. */
  get held(): boolean {
    return this.kept !== undefined;
  }

  /** A call that may change a document begins; `edit`: an image edit, which may read it. */
  begin(edit = false): void {
    this.revision++;
    this.running++;
    if (!edit) this.kept = undefined;
  }

  /** That call has ended, however it ended. */
  end(): void {
    this.revision++;
    this.running--;
    this.kept = undefined;
  }

  async of(access: RawAccess, inEdit = false): Promise<Snapshot> {
    const { kept } = this;
    const mine = inEdit ? 1 : 0;
    if (
      this.gated &&
      this.running === mine &&
      kept?.revision === this.revision - mine &&
      kept.source === access.sourceId &&
      kept.docPtr === access.docPtr
    ) {
      return kept.snapshot;
    }
    this.kept = undefined;
    const { revision } = this;
    const bytes = savePagesBytes(access.module, access.memory, access.docPtr, 'all');
    const { doc } = await loadSnapshot(bytes, 0);
    const snapshot = { doc, uses: new Map<string, number>() };
    if (this.gated && !inEdit && this.running === 0 && revision === this.revision) {
      this.kept = { source: access.sourceId, docPtr: access.docPtr, revision, snapshot };
    }
    return snapshot;
  }
}

/**
 * For each of `places` (images of the page at `pageIndex`), whether a form around it is drawn
 * more than once in the document. A form the snapshot cannot tell apart is taken as shared:
 * nothing is lost by refusing it.
 */
export async function sharedForms(
  access: RawAccess,
  raw: RawImages,
  snapshots: Snapshots,
  pageIndex: number,
  pagePtr: number,
  places: readonly Pick<ImagePlace, 'path' | 'forms'>[],
  inEdit = false,
): Promise<boolean[]> {
  if (places.every((place) => place.forms.length === 0)) return places.map(() => false);
  const { doc, uses } = await snapshots.of(access, inEdit);
  const usesOf = (ref: PDFRef) => {
    const key = ref.toString();
    const known = uses.get(key);
    if (known !== undefined) return known;
    const count = formUseCount(doc, ref);
    uses.set(key, count);
    return count;
  };
  const page = doc.getPage(pageIndex).node;
  return places.map((place) => {
    let resources = pageResources(doc, page);
    let level = interpret(doc, pageContent(doc, page), resources);
    let objects = raw.pageObjects(pagePtr);
    for (const [depth, form] of place.forms.entries()) {
      const index = place.path[depth] ?? 0;
      const use = level.forms[countBefore(raw, objects, index, PAGEOBJ_FORM)];
      if (!use?.ref || usesOf(use.ref) > 1) return true;
      const data = formData(use.stream);
      if (!data) return true;
      resources = formResources(doc, use.stream, resources);
      level = interpret(doc, data, resources, use.state);
      objects = raw.formObjects(form);
    }
    return false;
  });
}

/** The topmost object whose bounds hold `point` (page space), with the forms around it. */
interface Hit {
  readonly obj: number;
  readonly type: number;
  readonly path: readonly number[];
  readonly forms: readonly number[];
  /** Its bounds' area in page space, pt². */
  readonly area: number;
}

/** The corners of `obj`'s bounds through `m` (form space to page space), as a box. */
function boundsIn(raw: RawImages, obj: number, m: TextMatrix) {
  const b = raw.bounds(obj);
  if (!b) return undefined;
  const corners = [
    applyMatrix(m, b.x, b.y),
    applyMatrix(m, b.x + b.width, b.y),
    applyMatrix(m, b.x, b.y + b.height),
    applyMatrix(m, b.x + b.width, b.y + b.height),
  ];
  const xs = corners.map((c) => c.x);
  const ys = corners.map((c) => c.y);
  return { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
}

function topmostAt(raw: RawImages, pagePtr: number, point: Point): Hit | undefined {
  let hit: Hit | undefined;
  const walk = (
    objects: readonly number[],
    path: readonly number[],
    forms: readonly number[],
    toPage: TextMatrix,
  ): void => {
    objects.forEach((obj, i) => {
      const type = raw.objectType(obj);
      const box = boundsIn(raw, obj, toPage);
      if (!box || point.x < box.x0 || point.x > box.x1 || point.y < box.y0 || point.y > box.y1) {
        return;
      }
      const here = [...path, i];
      if (type === PAGEOBJ_FORM) {
        if (forms.length < MAX_WALK_DEPTH) {
          walk(
            raw.formObjects(obj),
            here,
            [...forms, obj],
            multiplyMatrix(raw.matrix(obj), toPage),
          );
        }
        return;
      }
      const area = (box.x1 - box.x0) * (box.y1 - box.y0);
      hit = { obj, type, path: here, forms, area };
    });
  };
  walk(raw.pageObjects(pagePtr), [], [], [1, 0, 0, 1, 0, 0]);
  return hit;
}

/** Why the image tool lists nothing at `point` (user space), when there is a thing to say. */
export function imageAbsenceAt(
  access: RawAccess,
  raw: RawImages,
  pagePtr: number,
  point: Point,
): ImageAbsence | undefined {
  const hit = topmostAt(raw, pagePtr, point);
  if (!hit) return undefined;
  if (hit.type === PAGEOBJ_IMAGE) return hit.forms.length > MAX_FORM_DEPTH ? 'nested' : undefined;
  if (hit.type !== PAGEOBJ_PATH) return undefined;
  const mode = raw.pathDrawMode(hit.obj);
  if (!mode || (mode.fill === 0 && !mode.stroke)) return undefined;
  const page =
    access.module.FPDF_GetPageWidthF(pagePtr) * access.module.FPDF_GetPageHeightF(pagePtr);
  return hit.area < BACKGROUND_SHARE * page ? 'drawing' : undefined;
}
