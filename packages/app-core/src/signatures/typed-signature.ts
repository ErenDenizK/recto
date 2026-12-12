// A typed signature's face, and the image it is placed as.
/**
 * The old app's rule, carried unchanged (apps/web `annotations/stamps.ts`; MK-13 §6, no script
 * font): Inter's true italic at weight 300 under its own name, 'Recto Signature', then the UI
 * face, 36 pt, in the signature's ink. Light, so the italic reads as a pen's line rather than
 * as bold type. Choosing another face is the owner's decision, not this module's.
 *
 * The face itself is the app's to ship (an `@font-face` for 'Recto Signature'); without it the
 * fallbacks of the stack draw. The text is drawn as a PNG at four pixels per point (sharp to
 * about 400 % zoom); it is not a vector, because a vector needs the face's outlines in the
 * appearance, which the engine does not take from here.
 *
 * The picture is sized by the ink's own bounds, not by the text's advance: a handwriting face
 * reaches past its advance (a final t's bar, an f's tail), and was cut off at the edge
 * (PRC-47). Its height is the 1.5 em band it always had, grown only where the ink leaves it.
 */

/** The family a typed signature is drawn in. */
export const TYPED_SIGNATURE_FONT =
  "'Recto Signature', 'Inter Recto', 'Inter Recto Fallback', Helvetica, Arial, sans-serif";
/** A typed signature's size in points. */
export const TYPED_SIGNATURE_SIZE = 36;
/** Its weight: light, so the italic reads as a pen's line. */
export const TYPED_SIGNATURE_WEIGHT = 300;
/** Pixels per point of a typed signature's image. */
export const TYPED_IMAGE_SCALE = 4;

/** The CSS or canvas font of a typed signature at `size` pixels. */
export function typedSignatureFont(size: number): string {
  return `italic ${TYPED_SIGNATURE_WEIGHT} ${size}px ${TYPED_SIGNATURE_FONT}`;
}

let faceLoad: Promise<unknown> | undefined;

/**
 * Loads the face once (a face with a `unicode-range` loads on first use), so a measure or a
 * drawing does not fall back to another face. Resolves whether or not it loaded.
 */
export function loadSignatureFace(): Promise<unknown> {
  const fonts = (globalThis as { fonts?: FontFaceSet }).fonts ?? globalThis.document?.fonts;
  if (!fonts) return Promise.resolve();
  faceLoad ??= fonts
    .load(typedSignatureFont(TYPED_SIGNATURE_SIZE), 'AaÇçĞğİıŞş')
    .catch(() => undefined);
  return faceLoad;
}

/** The clear margin around a typed signature's ink, points. */
const INK_MARGIN = 4;

/** A typed signature as a PNG, with its pixel size (the aspect of the placed stamp). */
export async function typedSignatureImage(
  text: string,
  color: string,
): Promise<{ blob: Blob; width: number; height: number }> {
  await loadSignatureFace();
  const size = TYPED_SIGNATURE_SIZE * TYPED_IMAGE_SCALE;
  const font = typedSignatureFont(size);
  const margin = INK_MARGIN * TYPED_IMAGE_SCALE;
  const probe = new OffscreenCanvas(1, 1).getContext('2d');
  if (!probe) throw new Error('No 2D context for the signature');
  probe.font = font;
  probe.textBaseline = 'middle';
  const ink = probe.measureText(text);
  const left = Math.ceil(ink.actualBoundingBoxLeft);
  const width = left + Math.ceil(ink.actualBoundingBoxRight) + 2 * margin;
  const band = Math.round(size * 0.75);
  const above = Math.max(band, Math.ceil(ink.actualBoundingBoxAscent) + margin);
  const below = Math.max(band, Math.ceil(ink.actualBoundingBoxDescent) + margin);
  const canvas = new OffscreenCanvas(width, above + below);
  const g = canvas.getContext('2d');
  if (!g) throw new Error('No 2D context for the signature');
  g.font = font;
  g.fillStyle = color;
  g.textBaseline = 'middle';
  g.fillText(text, margin + left, above);
  return { blob: await canvas.convertToBlob({ type: 'image/png' }), width, height: above + below };
}
