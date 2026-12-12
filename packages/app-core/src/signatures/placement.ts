// A saved signature placed on a page: the annotation the engine takes, and how it moves and sizes.
/**
 * Ported from apps/web `annotations/stamps.ts` (`placedStampRect`, `naturalStampSize`),
 * `annotations/geometry.ts` (`translateAnnotation`, `resizeAnnotation`) and
 * `AnnotationLayer.tsx` (`resizeBox`), with one change of technique: a drawn signature is
 * placed as an Ink annotation, not as a picture of its strokes, so it stays sharp at every
 * zoom and in every reader (roadmap phase 5). Its pressure becomes the ink's widths, and the
 * engine draws their filled outline (`/PdfEditorInkWidths`, ADR-0018). Typed and image
 * signatures are pictures: the image core's Stamp with a PNG or JPEG appearance
 * (`images/placement.ts`), as before.
 *
 * - **Size.** A tap places a signature at its natural size: a drawn one at one point per pad
 *   unit, an image at two pixels per point; at most 180 pt wide and at least 24, its aspect
 *   kept. A given width, or a drag, sets the width instead.
 * - **Upright** (DSN-81): on a page with /Rotate the signature reads upright to the viewer. The
 *   engine turns a stamp's appearance itself; an ink's points are turned here, and a quarter
 *   turn swaps the /Rect's sides for both.
 * - **Move and resize.** A move shifts the /Rect and an ink's points. A resize always keeps the
 *   aspect (a stamp's rule in the old app, now every signature's) and scales an ink's widths
 *   with it, so a smaller signature is a finer line, not a bolder one.
 * - **Marked** (DSN-116): a placed signature's /NM starts with `SIGNATURE_ID_PREFIX`. /NM is
 *   the standard annotation name: no reader shows it, the engine writes a requested one, and
 *   save, reopen, undo and replay keep it. So the sign tool knows its own from a picture or a
 *   pen stroke in the same ink. Signatures placed before the mark read as pictures and inks.
 */
import type { Rect, Rotation } from '@pdf-editor/document-model';
import type { Annotation, InkAnnotation, NewAnnotation, StampAnnotation } from '@pdf-editor/engine';

import { imageStampDraft } from '../images/placement';
import type { SignatureInk, StrokePoint } from './signature-ink';
import { smoothPoints } from './smooth-ink';
import { typedSignatureImage } from './typed-signature';

/** The ink colour every signature is drawn in (the old signature tool's navy). */
export const SIGNATURE_INK = '#1A237E';
/** A drawn signature's line at pressure 0.5, in pad units (points at its natural size). */
export const SIGNATURE_LINE = 2.5;
/** A tapped signature is at most this wide, in points. */
export const SIGNATURE_MAX_WIDTH = 180;
const MIN_WIDTH = 24;
const MIN_HEIGHT = 8;
/** An image signature's pixels per point at its natural size. */
const IMAGE_PIXELS_PER_POINT = 2;

/**
 * Pressure to width, as the pen draws it: half the line at pressure 0, the line at 0.5, one
 * and a half times it at 1. A stand-in for the ink core's `widthFromPressure`
 * (`packages/app-core/src/ink`, being ported from apps/web `annotations/pen/ink-input.ts`):
 * call that one once it lands, and delete this.
 */
export function widthFromPressure(nominal: number, pressure: number): number {
  const p = Math.min(1, Math.max(0, pressure));
  return nominal * (1 + 0.5 * (2 * p - 1));
}

/** What a saved signature looks like once made ready to place (made once per signature). */
export type SignatureAppearance =
  | {
      readonly kind: 'vector';
      /** The smoothed strokes, in pad units, from the top-left of the box (y down). */
      readonly strokes: readonly (readonly StrokePoint[])[];
      /** The box round the strokes' outline, in pad units. */
      readonly width: number;
      readonly height: number;
    }
  | {
      readonly kind: 'image';
      /** PNG or JPEG. */
      readonly blob: Blob;
      /** Pixel size. */
      readonly width: number;
      readonly height: number;
    };

function dataUrlBlob(dataUrl: string): Blob {
  const comma = dataUrl.indexOf(',');
  const type = dataUrl.slice(5, dataUrl.indexOf(';'));
  const binary = atob(dataUrl.slice(comma + 1));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return new Blob([bytes], { type });
}

/** A drawn signature's strokes, smoothed, moved so the box round their outline starts at 0. */
function vectorAppearance(strokes: readonly (readonly StrokePoint[])[]): SignatureAppearance {
  const smooth = strokes.map(smoothPoints);
  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  for (const p of smooth.flat()) {
    const half = widthFromPressure(SIGNATURE_LINE, p.pressure) / 2;
    minX = Math.min(minX, p.x - half);
    minY = Math.min(minY, p.y - half);
    maxX = Math.max(maxX, p.x + half);
    maxY = Math.max(maxY, p.y + half);
  }
  return {
    kind: 'vector',
    strokes: smooth.map((s) => s.map((p) => ({ ...p, x: p.x - minX, y: p.y - minY }))),
    width: maxX - minX,
    height: maxY - minY,
  };
}

/** A signature's ink made ready to place. */
export async function signatureAppearance(ink: SignatureInk): Promise<SignatureAppearance> {
  switch (ink.kind) {
    case 'drawn':
      return vectorAppearance(ink.strokes);
    case 'typed':
      return { kind: 'image', ...(await typedSignatureImage(ink.text, SIGNATURE_INK)) };
    case 'image':
      return {
        kind: 'image',
        blob: dataUrlBlob(ink.dataUrl),
        width: ink.width,
        height: ink.height,
      };
  }
}

/** The size in points a tap places a signature at, as the viewer sees it. */
export function naturalSignatureSize(appearance: SignatureAppearance): {
  width: number;
  height: number;
} {
  const ratio = appearance.height / Math.max(1e-6, appearance.width);
  const own =
    appearance.kind === 'vector' ? appearance.width : appearance.width / IMAGE_PIXELS_PER_POINT;
  const width = Math.min(SIGNATURE_MAX_WIDTH, Math.max(MIN_WIDTH, own));
  return { width, height: Math.max(MIN_HEIGHT, width * ratio) };
}

/** Where a signature goes: centred on a tap (at its natural size or `width`), or a drag. */
export type SignaturePlacement =
  | { readonly at: { readonly x: number; readonly y: number }; readonly width?: number }
  | { readonly drag: Rect };

/**
 * The /Rect (user space) of a signature of `natural` size (as the viewer sees it) placed on a
 * page with `rotation` (its /Rotate): centred on a tap, at its natural size or the given
 * width; or by a drag, whose width as seen decides (at least 12 pt), the aspect kept, at the
 * box's top as seen. A quarter turn swaps the /Rect's sides (DSN-81).
 */
export function placedSignatureRect(
  natural: { width: number; height: number },
  rotation: Rotation,
  placed: SignaturePlacement,
): Rect {
  const odd = rotation === 90 || rotation === 270;
  const ratio = natural.height / natural.width;
  if ('drag' in placed) {
    const r = placed.drag;
    // The width the viewer dragged runs along user y on a quarter turn.
    const shown = Math.max(12, odd ? r.height : r.width);
    const width = odd ? shown * ratio : shown;
    const height = odd ? shown : shown * ratio;
    // Anchored at the viewer's top edge of the box: the largest user y on 0°, the smallest on
    // 180°, the smallest user x on 90° and the largest on 270°.
    return {
      x: rotation === 270 ? r.x + r.width - width : r.x,
      y: rotation === 180 ? r.y : r.y + r.height - height,
      width,
      height,
    };
  }
  const shownWidth = placed.width ?? natural.width;
  const shownHeight = shownWidth * ratio;
  const width = odd ? shownHeight : shownWidth;
  const height = odd ? shownWidth : shownHeight;
  return { x: placed.at.x - width / 2, y: placed.at.y - height / 2, width, height };
}

/**
 * A point of the box as the viewer sees it (`u` right, `v` down from its top-left) in user
 * space, inside `rect` on a page with `rotation` (viewers turn pages clockwise).
 */
function boxToUser(rect: Rect, rotation: Rotation, u: number, v: number) {
  switch (rotation) {
    case 90:
      return { x: rect.x + v, y: rect.y + u };
    case 180:
      return { x: rect.x + rect.width - u, y: rect.y + v };
    case 270:
      return { x: rect.x + rect.width - v, y: rect.y + rect.height - u };
    default:
      return { x: rect.x + u, y: rect.y + rect.height - v };
  }
}

const q = (v: number) => Math.round(v * 100) / 100;

/**
 * The box round an ink's outline: each point grown by its half width, then by half a point, as
 * the engine writes and lists an ink's /Rect (`inkOutlineBounds`, `annotations/ink-outline.ts`).
 */
function outlineBounds(
  paths: readonly (readonly { x: number; y: number }[])[],
  widths: readonly (readonly number[])[],
): Rect {
  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  paths.forEach((path, i) =>
    path.forEach((p, j) => {
      const half = (widths[i]?.[j] ?? 0) / 2 + 0.5;
      minX = Math.min(minX, p.x - half);
      minY = Math.min(minY, p.y - half);
      maxX = Math.max(maxX, p.x + half);
      maxY = Math.max(maxY, p.y + half);
    }),
  );
  return { x: q(minX), y: q(minY), width: q(maxX - minX), height: q(maxY - minY) };
}

/** The start of every placed signature's /NM: the mark that says it is one (DSN-116). */
export const SIGNATURE_ID_PREFIX = 'recto-signature-';

/** A new placed signature's /NM. */
export function signatureId(): string {
  return `${SIGNATURE_ID_PREFIX}${globalThis.crypto.randomUUID()}`;
}

/** Whether `a` is a signature placed by the sign tool: its mark, an ink or a picture, shown. */
export function isPlacedSignature(a: Annotation): a is PlacedSignature {
  return (
    a.id.startsWith(SIGNATURE_ID_PREFIX) &&
    (a.kind === 'ink' || a.kind === 'stamp') &&
    a.flags?.hidden !== true
  );
}

/** The page a signature is placed on. */
export interface SignaturePage {
  readonly pageIndex: number;
  /** The page's own /Rotate (the app's view rotation is not countered). */
  readonly rotation: Rotation;
}

/**
 * The annotation that places a signature: a Stamp for an image, an Ink for a drawn one, its
 * points and widths scaled to the placed size and turned upright for the viewer, its /NM
 * marked (`signatureId`). An ink's /Rect is its outline's box, as the engine writes and lists
 * it back.
 */
export function placeSignature(
  appearance: SignatureAppearance,
  page: SignaturePage,
  placed: SignaturePlacement,
): NewAnnotation {
  const rect = placedSignatureRect(naturalSignatureSize(appearance), page.rotation, placed);
  const id = signatureId();
  if (appearance.kind === 'image') {
    return { ...imageStampDraft(page.pageIndex, rect, appearance.blob), id };
  }
  const odd = page.rotation === 90 || page.rotation === 270;
  const scale = (odd ? rect.height : rect.width) / appearance.width;
  const paths = appearance.strokes.map((stroke) =>
    stroke.map((p) => {
      const user = boxToUser(rect, page.rotation, p.x * scale, p.y * scale);
      return { x: q(user.x), y: q(user.y) };
    }),
  );
  const widths = appearance.strokes.map((stroke) =>
    stroke.map((p) => Math.max(0.01, q(widthFromPressure(SIGNATURE_LINE, p.pressure) * scale))),
  );
  return {
    kind: 'ink',
    id,
    pageIndex: page.pageIndex,
    rect: outlineBounds(paths, widths),
    color: SIGNATURE_INK,
    strokeWidth: q(SIGNATURE_LINE * scale),
    paths,
    widths,
  };
}

/** A signature as it sits on a page. */
export type PlacedSignature = StampAnnotation | InkAnnotation;

/** Moves a placed signature by a user-space delta. */
export function moveSignature(a: PlacedSignature, dx: number, dy: number): PlacedSignature {
  const rect = { ...a.rect, x: q(a.rect.x + dx), y: q(a.rect.y + dy) };
  if (a.kind === 'stamp') return { ...a, rect };
  return {
    ...a,
    rect,
    paths: a.paths.map((path) => path.map((p) => ({ x: q(p.x + dx), y: q(p.y + dy) }))),
  };
}

/**
 * Sizes a placed signature so that its /Rect becomes `to` (user space, the aspect kept by
 * `resizeSignatureBox`): an ink's points are mapped and its widths scaled with it.
 */
export function resizeSignature(a: PlacedSignature, to: Rect): PlacedSignature {
  const from = a.rect;
  const sx = from.width > 0 ? to.width / from.width : 1;
  const sy = from.height > 0 ? to.height / from.height : 1;
  const rect = { x: q(to.x), y: q(to.y), width: q(to.width), height: q(to.height) };
  if (a.kind === 'stamp') return { ...a, rect };
  const map = (p: { x: number; y: number }) => ({
    x: q(to.x + (p.x - from.x) * sx),
    y: q(to.y + (p.y - from.y) * sy),
  });
  const line = Math.sqrt(sx * sy);
  return {
    ...a,
    rect,
    paths: a.paths.map((path) => path.map(map)),
    strokeWidth: Math.max(0.01, q(a.strokeWidth * line)),
    ...(a.widths ? { widths: a.widths.map((w) => w.map((v) => Math.max(0.01, q(v * line)))) } : {}),
  };
}

/** A box as the viewer sees it (CSS pixels, y down). */
export interface Box {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

export type Handle = 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw';

/**
 * The box of a signature with `handle` dragged by (dx, dy), as the viewer sees it: at least
 * 4 px a side, and always the signature's aspect (the opposite corner or edge stays put).
 */
export function resizeSignatureBox(box: Box, handle: Handle, dx: number, dy: number): Box {
  let left = box.left;
  let top = box.top;
  let right = box.left + box.width;
  let bottom = box.top + box.height;
  if (handle.includes('w')) left += dx;
  if (handle.includes('e')) right += dx;
  if (handle.startsWith('n')) top += dy;
  if (handle.startsWith('s')) bottom += dy;
  let width = Math.max(4, right - left);
  let height = Math.max(4, bottom - top);
  if (box.width > 0 && box.height > 0) {
    const ratio = box.height / box.width;
    if (handle === 'n' || handle === 's') width = height / ratio;
    else height = width * ratio;
  }
  if (handle.includes('w')) left = right - width;
  if (handle.startsWith('n')) top = bottom - height;
  return { left, top, width, height };
}
