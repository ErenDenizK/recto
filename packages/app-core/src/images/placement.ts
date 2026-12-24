/**
 * Where an added picture goes on the page, and the annotation that carries it.
 *
 * An added picture is a Stamp annotation with the image as its appearance, as the old app
 * placed one (and as typed and image signatures are placed): PDFium, through the engine, can
 * move, resize, replace and remove the image objects a page already has, but cannot insert a
 * new one. A stamp is drawn above the page content by every reader and is listed with the
 * page's images (`page-images.ts`).
 *
 * - **Size** (DSN-120). A picture is first placed as large as its pixels at 150 dpi (a photo's
 *   pixels printed sharp), made smaller to lie within half the page's width and a third of its
 *   height as seen, never larger; its longer side at least 24 pt so it can be taken; its aspect
 *   always kept. A drag sets the width.
 * - **Upright** (DSN-81, DSN-159): the engine draws a stamp upright to the viewer at the turn the
 *   page is shown at (`upright`), so a quarter turn swaps the /Rect's sides.
 *
 * Ported from apps/web `annotations/stamps.ts` (`naturalStampSize` for images, `placedStampRect`).
 */
import type { Rect, Rotation } from '@pdf-editor/document-model';
import type { NewAnnotation } from '@pdf-editor/engine';

/** The pixels per inch a picture is first placed at, at most (DSN-120). */
export const IMAGE_DPI = 150;
/** A first placed picture's longer side is at least this long, in points. */
const MIN_SIDE = 24;

/**
 * The size in points a picture of `width` × `height` pixels is first placed at on a page of
 * `page` points as seen (DSN-120): its pixels at `IMAGE_DPI`, within half the page's width and
 * a third of its height, its longer side at least `MIN_SIDE`, its aspect kept.
 */
export function naturalImageSize(
  width: number,
  height: number,
  page: { readonly width: number; readonly height: number },
): { width: number; height: number } {
  const w = (Math.max(1, width) * 72) / IMAGE_DPI;
  const h = (Math.max(1, height) * 72) / IMAGE_DPI;
  let k = Math.min(1, page.width / 2 / w, page.height / 3 / h);
  k = Math.max(k, MIN_SIDE / Math.max(w, h));
  return { width: w * k, height: h * k };
}

/** Where a picture goes: centred on a tap (user space), or a drag's rect. */
export type ImagePlacement =
  | { readonly at: { readonly x: number; readonly y: number } }
  | { readonly drag: Rect };

/**
 * The /Rect (user space) of a picture of `natural` size (as the viewer sees it) placed on a
 * page shown turned `rotation`: centred on a tap at its natural size; or by a drag, whose
 * width as seen decides (at least 12 pt), the aspect kept, at the box's top as seen.
 */
export function placedImageRect(
  natural: { width: number; height: number },
  rotation: Rotation,
  placed: ImagePlacement,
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
  const width = odd ? natural.height : natural.width;
  const height = odd ? natural.width : natural.height;
  return { x: placed.at.x - width / 2, y: placed.at.y - height / 2, width, height };
}

const q = (v: number) => Math.round(v * 100) / 100;

/**
 * The Stamp that shows `image` (PNG or JPEG) in `rect` on page `pageIndex`, upright on the page
 * shown turned `upright`.
 */
export function imageStampDraft(
  pageIndex: number,
  rect: Rect,
  image: Blob,
  upright: Rotation,
): NewAnnotation {
  return {
    kind: 'stamp',
    pageIndex,
    rect: { x: q(rect.x), y: q(rect.y), width: q(rect.width), height: q(rect.height) },
    imageBlob: image,
    upright,
  };
}
