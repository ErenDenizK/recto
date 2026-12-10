// Mapping between PDF user space and a displayed page, as far as clipped repaints need it.
/**
 * The page mapping a clipped repaint needs (`clipped-repaint.ts`), taken from the viewer's
 * geometry (apps/web `viewer/geometry.ts`, which every overlay goes through) so the engine
 * bridge depends on no viewer code.
 *
 * Engine geometry (glyph boxes, search hits, link rects, render clips) is *absolute*
 * unrotated user space: origin bottom-left, y up, and a CropBox at x = 50 means visible
 * content starts at x = 50 (packages/engine/src/pdfium/coords.ts). The page on screen is
 * the CropBox, turned clockwise by the page's total rotation (intrinsic /Rotate plus the
 * model's delta), origin top-left, y down, scaled by `scale` CSS pixels per point.
 */
import type { Rect, Rotation, Size } from '@pdf-editor/document-model';

export interface PageFrame {
  /** Unrotated CropBox size in points. */
  readonly size: Size;
  /** Lower-left corner of the CropBox in user space ((0, 0) for most files). */
  readonly originX: number;
  readonly originY: number;
  /** Total clockwise rotation applied on screen. */
  readonly rotation: Rotation;
  /** CSS pixels per point. */
  readonly scale: number;
  /**
   * Resized pages stretched non-uniformly: user-space y is multiplied by this before the
   * mapping (x by 1). Undefined reads as 1.
   */
  readonly stretchY?: number;
}

export interface Box {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

/** Displayed size in points (after rotation). */
export function displayedSize(frame: PageFrame): Size {
  const quarter = frame.rotation === 90 || frame.rotation === 270;
  return quarter
    ? { width: frame.size.height, height: frame.size.width }
    : { width: frame.size.width, height: frame.size.height };
}

/**
 * A user-space rectangle as a CSS box on the displayed page. Rectangles stay axis-aligned
 * under quarter turns, so the result is exact.
 */
export function userRectToCss(frame: PageFrame, rect: Rect): Box {
  const { width: W, height: H } = frame.size;
  const k = frame.stretchY ?? 1;
  // Unrotated, top-left origin, y down.
  const ux = rect.x - frame.originX;
  const uy = frame.originY + H - k * (rect.y + rect.height);
  const w = rect.width;
  const h = rect.height * k;
  let box: Box;
  switch (frame.rotation) {
    case 90:
      box = { left: H - (uy + h), top: ux, width: h, height: w };
      break;
    case 180:
      box = { left: W - (ux + w), top: H - (uy + h), width: w, height: h };
      break;
    case 270:
      box = { left: uy, top: W - (ux + w), width: h, height: w };
      break;
    default:
      box = { left: ux, top: uy, width: w, height: h };
  }
  const s = frame.scale;
  return { left: box.left * s, top: box.top * s, width: box.width * s, height: box.height * s };
}

/**
 * The inverse of `userRectToCss` for a box given in displayed *points* (not CSS pixels):
 * which user-space rectangle a region of the displayed page shows. Used for render clips.
 */
export function displayRectToUser(frame: PageFrame, box: Box): Rect {
  const { width: W, height: H } = frame.size;
  let ux: number;
  let uy: number;
  let w: number;
  let h: number;
  switch (frame.rotation) {
    case 90:
      ux = box.top;
      uy = H - (box.left + box.width);
      w = box.height;
      h = box.width;
      break;
    case 180:
      ux = W - (box.left + box.width);
      uy = H - (box.top + box.height);
      w = box.width;
      h = box.height;
      break;
    case 270:
      ux = W - (box.top + box.height);
      uy = box.left;
      w = box.height;
      h = box.width;
      break;
    default:
      ux = box.left;
      uy = box.top;
      w = box.width;
      h = box.height;
  }
  const k = frame.stretchY ?? 1;
  return {
    x: ux + frame.originX,
    y: (frame.originY + H - (uy + h)) / k,
    width: w,
    height: h / k,
  };
}
