/**
 * A photo of a signature made into its ink (DSN-114): the paper goes, the strokes stay in the
 * signature's one ink, cropped to them. The signature core keeps a picked image as it is
 * (`imageInk`, MK-13 §4); a photo of a signature on paper would place a grey sheet over the
 * document, so the card cleans it first and hands the core the cleaned PNG.
 *
 * The paper is the image's bright end (its 90th percentile of lightness), the ink its dark end
 * (its 1st: a signature covers little of a photo). What is nearer the paper than a quarter of
 * the way to the ink is clear, what is past three fifths is solid ink, and the band between
 * fades, so the strokes keep their soft edges.
 * An image with too little between the two (a blank page, a dark photo) has no ink.
 */
import { imageInk, SIGNATURE_INK, type SignatureInk } from '@pdf-editor/app-core/signatures';

/** Lightness the ink must stand below the paper by, 0 to 255. */
const CONTRAST_MIN = 40;
/** A pixel at least this opaque counts as ink when the crop is found. */
const INK_ALPHA = 32;
/** The largest side read from the photo, px (the core scales again to its own limits). */
const READ_MAX = 1600;

const INK = [1, 3, 5].map((i) => Number.parseInt(SIGNATURE_INK.slice(i, i + 2), 16)) as [
  number,
  number,
  number,
];

export interface CleanedInk {
  /** RGBA, the ink's colour with the strokes' coverage as alpha. */
  readonly data: Uint8ClampedArray<ArrayBuffer>;
  /** Where the ink is, px of the image. */
  readonly bounds: {
    readonly x: number;
    readonly y: number;
    readonly w: number;
    readonly h: number;
  };
}

/** The level below which `share` of the (opaque) pixels' lightness lies. */
function percentile(histogram: Uint32Array, total: number, share: number): number {
  let seen = 0;
  for (let level = 0; level < histogram.length; level += 1) {
    seen += histogram[level] ?? 0;
    if (seen >= total * share) return level;
  }
  return 255;
}

/** The ink of an RGBA image `width` px wide, or null when it holds none. */
export function cleanInk(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
): CleanedInk | null {
  const light = new Uint8Array(width * height);
  const histogram = new Uint32Array(256);
  let total = 0;
  for (let p = 0; p < light.length; p += 1) {
    const i = p * 4;
    const l = Math.round(
      0.299 * (rgba[i] ?? 0) + 0.587 * (rgba[i + 1] ?? 0) + 0.114 * (rgba[i + 2] ?? 0),
    );
    light[p] = l;
    if ((rgba[i + 3] ?? 0) > 0) {
      histogram[l] = (histogram[l] ?? 0) + 1;
      total += 1;
    }
  }
  if (total === 0) return null;
  const paper = percentile(histogram, total, 0.9);
  const ink = percentile(histogram, total, 0.01);
  if (paper - ink < CONTRAST_MIN) return null;
  const clear = paper - (paper - ink) * 0.25;
  const solid = paper - (paper - ink) * 0.6;
  const data = new Uint8ClampedArray(rgba.length);
  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;
  for (let p = 0; p < light.length; p += 1) {
    const i = p * 4;
    const cover = Math.min(1, Math.max(0, (clear - (light[p] ?? 0)) / (clear - solid)));
    const alpha = Math.round(cover * (rgba[i + 3] ?? 0));
    data[i] = INK[0];
    data[i + 1] = INK[1];
    data[i + 2] = INK[2];
    data[i + 3] = alpha;
    if (alpha >= INK_ALPHA) {
      const x = p % width;
      const y = (p - x) / width;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }
  if (maxX < 0) return null;
  return { data, bounds: { x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1 } };
}

/**
 * The picked photo as signature ink: read upright, cleaned, cropped to its strokes with a small
 * margin, and kept by the core as a PNG. `null` when the file is an image without ink; rejects
 * when it is no image the browser can read.
 */
export async function photoInk(file: Blob): Promise<SignatureInk | null> {
  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  let read: ImageData;
  try {
    const fit = Math.min(1, READ_MAX / Math.max(bitmap.width, bitmap.height));
    const width = Math.max(1, Math.round(bitmap.width * fit));
    const height = Math.max(1, Math.round(bitmap.height * fit));
    const canvas = new OffscreenCanvas(width, height);
    const g = canvas.getContext('2d');
    if (!g) throw new Error('No 2D context for the signature photo');
    g.drawImage(bitmap, 0, 0, width, height);
    read = g.getImageData(0, 0, width, height);
  } finally {
    bitmap.close();
  }
  const cleaned = cleanInk(read.data, read.width, read.height);
  if (cleaned === null) return null;
  const { x, y, w, h } = cleaned.bounds;
  const margin = Math.ceil(Math.max(w, h) * 0.02);
  const out = new OffscreenCanvas(w + 2 * margin, h + 2 * margin);
  const g = out.getContext('2d');
  if (!g) throw new Error('No 2D context for the signature photo');
  g.putImageData(new ImageData(cleaned.data, read.width, read.height), margin - x, margin - y);
  return imageInk(await out.convertToBlob({ type: 'image/png' }));
}
