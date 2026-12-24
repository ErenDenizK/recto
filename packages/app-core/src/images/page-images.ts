/**
 * The images of a page, as the Image tool sees them: the page's image objects (located by the
 * engine in page content and in Form XObjects, `PdfImageEditor.locateImages`) and the pictures
 * placed on it as image stamps (`placement.ts`), each with its box in unrotated user space.
 * Objects come in paint order, then stamps, which every reader draws above the content; the
 * last image under a point is the one on top (`hitImage`).
 *
 * Object paths go stale after any change to the page: list the page again after every edit,
 * undo or redo (the page's revision, `EngineService.pageRevision`, says when). An edit's outcome
 * carries the image as it now is.
 *
 * Ported from apps/web `image-objects/images.ts` (listing) and `readout.ts`, without the
 * per-revision cache and the React hook: the interface keeps what it shows.
 */
import type { Rect, SourceId } from '@pdf-editor/document-model';
import type { ImageAbsence, LocatedImage, StampAnnotation, TextMatrix } from '@pdf-editor/engine';

import { readAnnotations } from '../annotations/edit-runner';
import { getEngineService } from '../engine';

export type PageImage =
  | {
      readonly kind: 'object';
      /** Stable while the page does not change: `object:<path>`. */
      readonly key: string;
      readonly bounds: Rect;
      readonly image: LocatedImage;
    }
  | {
      readonly kind: 'stamp';
      /** `stamp:<annotation id>`, stable across edits. */
      readonly key: string;
      readonly bounds: Rect;
      readonly stamp: StampAnnotation;
    };

export function objectImage(image: LocatedImage): PageImage {
  return {
    kind: 'object',
    key: `object:${image.objectPath.join('.')}`,
    bounds: image.bounds,
    image,
  };
}

export function stampImage(stamp: StampAnnotation): PageImage {
  return { kind: 'stamp', key: `stamp:${stamp.id}`, bounds: stamp.rect, stamp };
}

/**
 * A stamp the Image tool treats as a picture: one drawn from an image, not a named stamp
 * (Approved, Draft: stamps are Later), and not hidden.
 */
export function isPictureStamp(stamp: StampAnnotation): boolean {
  return stamp.name === undefined && stamp.flags?.hidden !== true;
}

/** The images of a source page. Rejects when the engine fails. */
export async function listPageImages(
  source: SourceId,
  pageIndex: number,
): Promise<readonly PageImage[]> {
  const service = getEngineService();
  const opened = await service.ensureOpen(source);
  if (!opened.ok) throw new Error(`Reopening ${source} failed: ${opened.error.message}`);
  const editor = await service.imageEditor();
  const [objects, annotations] = await Promise.all([
    editor.locateImages(source, pageIndex),
    readAnnotations(source, pageIndex),
  ]);
  const stamps = annotations.filter(
    (a): a is StampAnnotation => a.kind === 'stamp' && isPictureStamp(a),
  );
  return [...objects.map(objectImage), ...stamps.map(stampImage)];
}

/**
 * Why the image tool lists nothing at user-space `point` of a source page, when there is a
 * thing to say (a drawn shape, an image nested too deep, DSN-120); undefined for text, paper,
 * a background, or an engine that cannot tell.
 */
export async function imageAbsenceAt(
  source: SourceId,
  pageIndex: number,
  point: { readonly x: number; readonly y: number },
): Promise<ImageAbsence | undefined> {
  const service = getEngineService();
  const opened = await service.ensureOpen(source);
  if (!opened.ok) return undefined;
  const editor = await service.imageEditor();
  return editor.imageAbsenceAt?.(source, pageIndex, point);
}

/** Whether user-space point `p` lies on the unit square `m` maps (the image, any turn). */
function onImage(m: TextMatrix, p: { x: number; y: number }): boolean {
  const det = m[0] * m[3] - m[1] * m[2];
  if (!Number.isFinite(det) || Math.abs(det) < 1e-12) return false;
  const x = p.x - m[4];
  const y = p.y - m[5];
  const u = (x * m[3] - y * m[2]) / det;
  const v = (y * m[0] - x * m[1]) / det;
  return u >= 0 && u <= 1 && v >= 0 && v <= 1;
}

function inRect(r: Rect, p: { x: number; y: number }): boolean {
  return p.x >= r.x && p.x <= r.x + r.width && p.y >= r.y && p.y <= r.y + r.height;
}

/**
 * The image on top at user-space point `p`, or undefined. An object is hit on its own
 * (turned) square, not on its bounding box; a stamp on its /Rect.
 */
export function hitImage(
  images: readonly PageImage[],
  p: { x: number; y: number },
): PageImage | undefined {
  for (let i = images.length - 1; i >= 0; i--) {
    const image = images[i] as PageImage;
    const hit = image.kind === 'object' ? onImage(image.image.matrix, p) : inRect(image.bounds, p);
    if (hit) return image;
  }
  return undefined;
}

/** Bounds closer than this (points, every edge) are the same image after a re-list. */
const SAME_BOUNDS = 0.5;

export function sameImage(a: Rect, b: Rect): boolean {
  return (
    Math.abs(a.x - b.x) <= SAME_BOUNDS &&
    Math.abs(a.y - b.y) <= SAME_BOUNDS &&
    Math.abs(a.width - b.width) <= SAME_BOUNDS &&
    Math.abs(a.height - b.height) <= SAME_BOUNDS
  );
}

/**
 * `previous` in a new listing of its page (after an undo, a redo or another edit): a stamp by
 * its id, an object by its bounds and pixel size (its path may have changed).
 */
export function findImage(
  images: readonly PageImage[],
  previous: PageImage,
): PageImage | undefined {
  if (previous.kind === 'stamp') return images.find((i) => i.key === previous.key);
  const was = previous.image;
  return images.find(
    (i) =>
      i.kind === 'object' &&
      sameImage(i.bounds, was.bounds) &&
      i.image.pixelWidth === was.pixelWidth &&
      i.image.pixelHeight === was.pixelHeight,
  );
}

export interface SizeReadout {
  /** Size of the bounds on the page, points. */
  readonly width: number;
  readonly height: number;
  readonly pixelWidth: number;
  readonly pixelHeight: number;
  /** The lower of the two axes' effective resolutions, rounded. */
  readonly dpi: number;
}

/**
 * The size readout of an image object shown at `rect` (default: where it is), also while a
 * resize is dragged: a resize scales the image's axes with the bounds, so the resolution scales
 * inversely.
 */
export function sizeReadout(image: LocatedImage, rect: Rect = image.bounds): SizeReadout {
  const sx = image.bounds.width > 0 ? rect.width / image.bounds.width : 1;
  const sy = image.bounds.height > 0 ? rect.height / image.bounds.height : 1;
  const dpiX = sx > 0 ? image.dpi.x / sx : 0;
  const dpiY = sy > 0 ? image.dpi.y / sy : 0;
  return {
    width: rect.width,
    height: rect.height,
    pixelWidth: image.pixelWidth,
    pixelHeight: image.pixelHeight,
    dpi: Math.round(Math.min(dpiX, dpiY)),
  };
}
