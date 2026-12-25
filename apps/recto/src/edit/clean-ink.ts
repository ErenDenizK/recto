/**
 * A photo of a signature made into its ink (DSN-114): the paper goes, the strokes stay in the
 * signature's one ink, cropped to them. The signature core keeps a picked image as it is
 * (`imageInk`, MK-13 §4); a photo of a signature on paper would place a grey sheet over the
 * document, so the card cleans it first and hands the core the cleaned PNG.
 *
 * How bright the paper is differs over a photo: a shadow falls on it, the table shows beside it. So
 * the paper is read around every pixel, as the picture with everything narrower than a pen stroke
 * filled in by what is beside it (a closing), and ink is what is darker than the paper there, as a
 * share of it. How dark the ink is, its darkest pixels say: a signature may cover little of a photo.
 * What is nearer the paper than a quarter of the way to the ink is clear, what is past three fifths
 * is solid ink, and the band between fades, so the strokes keep their soft edges. Specks go, and
 * what lies along the photo's edge: the table beside the sheet, the shadow at its rim.
 * An image with too little between the two (a blank page, a dark photo) has no ink.
 */
import { imageInk, SIGNATURE_INK, type SignatureInk } from '@pdf-editor/app-core/signatures';

/** How much darker than its paper the ink must be, as a share of the paper's lightness. */
const CONTRAST_MIN = 0.17;
/** Half the width of the widest stroke, as a share of the image's longer side. */
const STROKE = 0.04;
/** The share of the photo's pixels, the darkest against their paper, that say how dark the ink is. */
const DARKEST = 0.0002;
/** Paper darker than this share of the photo's bright paper is no paper: the table beside it. */
const TABLE = 0.35;
/** A mark smaller than this share of the largest is a speck. */
const SPECK = 0.005;
/** A mark that lies along this share of a side of the photo is no stroke. */
const ALONG = 0.15;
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

/** The level at or below which `share` of the levels lie. */
function percentile(levels: Uint8Array, share: number): number {
  const counts = new Uint32Array(256);
  for (const level of levels) counts[level] = (counts[level] ?? 0) + 1;
  let seen = 0;
  for (let level = 0; level < 256; level += 1) {
    seen += counts[level] ?? 0;
    if (seen >= levels.length * share) return level;
  }
  return 255;
}

/**
 * The brightest (`sign` 1) or darkest (-1) of the `2 * reach + 1` pixels around each, along rows
 * (`step` 1) or columns. A running window: the time does not grow with `reach`.
 */
function extremes(from: Uint8Array, width: number, height: number, reach: number, sign: 1 | -1) {
  const pass = (src: Uint8Array, lines: number, length: number, line: number, step: number) => {
    const out = new Uint8Array(src.length);
    const queue = new Int32Array(length);
    for (let l = 0; l < lines; l += 1) {
      const at = (i: number) => sign * (src[l * line + i * step] ?? 0);
      let head = 0;
      let tail = 0;
      for (let i = 0; i < length + reach; i += 1) {
        if (i < length) {
          while (tail > head && at(queue[tail - 1] ?? 0) <= at(i)) tail -= 1;
          queue[tail] = i;
          tail += 1;
        }
        const to = i - reach;
        if (to < 0) continue;
        while ((queue[head] ?? 0) < to - reach) head += 1;
        out[l * line + to * step] = sign * at(queue[head] ?? 0);
      }
    }
    return out;
  };
  return pass(pass(from, height, width, width, 1), width, height, 1, width);
}

/** Takes the specks, and what lies along the photo's edge, out of `cover`. */
function dropStrays(cover: Float32Array, width: number, height: number): void {
  const mark = new Int32Array(cover.length);
  const stack: number[] = [];
  const marks: { area: number; stray: boolean }[] = [{ area: 0, stray: false }];
  for (let start = 0; start < cover.length; start += 1) {
    if (mark[start] !== 0 || (cover[start] ?? 0) === 0) continue;
    const id = marks.length;
    let area = 0;
    // Pixels on the photo's left, right, top and bottom side.
    const sides = [0, 0, 0, 0];
    mark[start] = id;
    stack.push(start);
    for (let p = stack.pop(); p !== undefined; p = stack.pop()) {
      area += 1;
      const x = p % width;
      const y = (p - x) / width;
      if (x === 0) sides[0] = (sides[0] ?? 0) + 1;
      if (x === width - 1) sides[1] = (sides[1] ?? 0) + 1;
      if (y === 0) sides[2] = (sides[2] ?? 0) + 1;
      if (y === height - 1) sides[3] = (sides[3] ?? 0) + 1;
      for (let ny = Math.max(0, y - 1); ny <= Math.min(height - 1, y + 1); ny += 1) {
        for (let nx = Math.max(0, x - 1); nx <= Math.min(width - 1, x + 1); nx += 1) {
          const n = ny * width + nx;
          if (mark[n] !== 0 || (cover[n] ?? 0) === 0) continue;
          mark[n] = id;
          stack.push(n);
        }
      }
    }
    const along = sides.some((n, i) => n > ALONG * (i < 2 ? height : width));
    marks.push({ area, stray: along });
  }
  const largest = Math.max(...marks.map(({ area, stray }) => (stray ? 0 : area)));
  for (let p = 0; p < cover.length; p += 1) {
    const of = marks[mark[p] ?? 0];
    if (of && (of.stray || of.area < SPECK * largest)) cover[p] = 0;
  }
}

/** The ink of an RGBA image `width` px wide, or null when it holds none. */
export function cleanInk(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
): CleanedInk | null {
  const light = new Uint8Array(width * height);
  let total = 0;
  for (let p = 0; p < light.length; p += 1) {
    const i = p * 4;
    const l = 0.299 * (rgba[i] ?? 0) + 0.587 * (rgba[i + 1] ?? 0) + 0.114 * (rgba[i + 2] ?? 0);
    // Under a clear pixel there is no ink: it counts as nothing, not as black.
    const seen = (rgba[i + 3] ?? 0) > 0;
    light[p] = seen ? Math.round(l) : 255;
    if (seen) total += 1;
  }
  if (total === 0) return null;
  const reach = Math.max(1, Math.round(STROKE * Math.max(width, height)));
  const paper = extremes(extremes(light, width, height, reach, 1), width, height, reach, -1);
  const bright = percentile(paper, 0.9);
  // How much darker than its paper each pixel is, 0 to 1, and how many are that dark.
  const cover = new Float32Array(light.length);
  const levels = new Uint32Array(256);
  for (let p = 0; p < light.length; p += 1) {
    const around = paper[p] ?? 0;
    const darker = around <= TABLE * bright ? 0 : 1 - (light[p] ?? 0) / around;
    cover[p] = darker;
    const level = Math.round(darker * 255);
    levels[level] = (levels[level] ?? 0) + 1;
  }
  let ink = 255;
  for (let n = levels[255] ?? 0; ink > 0 && n < Math.max(1, total * DARKEST); ) {
    ink -= 1;
    n += levels[ink] ?? 0;
  }
  const darkest = ink / 255;
  if (darkest < CONTRAST_MIN) return null;
  const clear = darkest * 0.25;
  const solid = darkest * 0.6;
  for (let p = 0; p < cover.length; p += 1) {
    cover[p] = Math.min(1, Math.max(0, ((cover[p] ?? 0) - clear) / (solid - clear)));
  }
  dropStrays(cover, width, height);
  const data = new Uint8ClampedArray(rgba.length);
  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;
  for (let p = 0; p < cover.length; p += 1) {
    const i = p * 4;
    const alpha = Math.round((cover[p] ?? 0) * (rgba[i + 3] ?? 0));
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
