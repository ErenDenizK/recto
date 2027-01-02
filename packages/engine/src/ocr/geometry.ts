/**
 * Tesseract's output (raster pixels, y down) to words in unrotated user space (research 07
 * §3–§4). Each word keeps its pixel box, gets its user-space ink box, and the layer
 * geometry: the rectangle along its line's baseline angle whose axis-aligned bounds are the
 * ink box (`inkGeometry`), so PDFium's boxes for the invisible word (search hits, character
 * boxes, selection) sit on the ink within the pixel rounding, as spec §1.5 asks ("hit rects
 * within 2 pt of the manifest boxes"). The row-height geometry the spike started from (origin
 * on the descender line, size = row height) made every box the whole row band, whose edges
 * were up to 3.7–4.8 pt from the ink of a word without ascenders or descenders (research 07
 * §4, measured for the M5 review); it stays as the fallback for a word whose ink box cannot be
 * turned into such a rectangle (a line near 45°, a degenerate box). No `rotateAuto`: the
 * raster's own coordinates are kept, and skew comes from each line.
 */
import type { Rect } from '@pdf-editor/document-model';

import { project } from './paper';
import {
  OCR_LOW_CONFIDENCE,
  OCR_MIN_WORD_CONFIDENCE,
  type OcrLayerWord,
  type OcrLine,
  type OcrPixelBox,
  type OcrWord,
  type TextMatrix,
} from '../types';

/** The parts of tesseract.js's `Page` this module reads (`blocks` output). */
export interface TessWord {
  readonly text: string;
  readonly confidence: number;
  readonly bbox: OcrPixelBox;
}
export interface TessLine {
  readonly words: readonly TessWord[];
  readonly baseline: OcrPixelBox;
  readonly rowAttributes: {
    readonly ascenders: number;
    readonly descenders: number;
    readonly rowHeight: number;
  };
  readonly bbox: OcrPixelBox;
}
export interface TessBlock {
  readonly paragraphs: readonly { readonly lines: readonly TessLine[] }[];
}

export function mapPoint(m: TextMatrix, x: number, y: number): { x: number; y: number } {
  return { x: m[0] * x + m[2] * y + m[4], y: m[1] * x + m[3] * y + m[5] };
}

/** Axis-aligned user-space bounds of a pixel box. */
export function pixelBoxToUser(m: TextMatrix, box: OcrPixelBox): Rect {
  const corners = [
    mapPoint(m, box.x0, box.y0),
    mapPoint(m, box.x1, box.y0),
    mapPoint(m, box.x0, box.y1),
    mapPoint(m, box.x1, box.y1),
  ];
  const xs = corners.map((p) => p.x);
  const ys = corners.map((p) => p.y);
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  return { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y };
}

/** Points per pixel of the raster (the matrix is a similarity up to rounding). */
export function pointsPerPixel(m: TextMatrix): number {
  return Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2]));
}

/** Smallest ink height (points) the layer is written with: a dash or a dot stays findable. */
const MIN_INK_SIZE = 1;

/**
 * The layer geometry whose box is `rect`: origin, advance and size of the rectangle along
 * `angle` (degrees, user space) whose axis-aligned bounds are `rect` (`layerWordRect` in
 * verify.ts computes those bounds back). For a line at angle α with c = |cos α|, s = |sin α|,
 * the bounds of a w × h rectangle are (c·w + s·h) × (s·w + c·h); solving for w and h needs
 * c² ≠ s², so a line within 15° of a diagonal (no scan does this; Tesseract reads upright or
 * skewed by a few degrees) returns undefined, as does a box too flat to hold a rectangle at
 * that angle (the caller then uses the row-height geometry).
 */
export function inkGeometry(
  rect: Rect,
  angle: number,
): { origin: { x: number; y: number }; width: number; fontSize: number } | undefined {
  const rad = (angle * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const c = Math.abs(cos);
  const s = Math.abs(sin);
  const det = c * c - s * s;
  if (Math.abs(det) < 0.5 || !(rect.width > 0) || !(rect.height > 0)) return undefined;
  // In the rotated frame, the advance runs along the larger projection of the line.
  const along = det > 0 ? rect.width : rect.height;
  const across = det > 0 ? rect.height : rect.width;
  const cc = det > 0 ? c : s;
  const ss = det > 0 ? s : c;
  const d = Math.abs(det);
  const width = (cc * along - ss * across) / d;
  let size = (cc * across - ss * along) / d;
  if (!(width > 0) || !(size > 0)) return undefined;
  size = Math.max(size, MIN_INK_SIZE);
  // Corners: origin + a·(cos, sin) + b·(−sin, cos) for a in [0, width], b in [0, size]; the
  // origin is placed so that the smallest corner coordinates are the box's.
  const x = rect.x - Math.min(0, width * cos) - Math.min(0, -size * sin);
  const y = rect.y - Math.min(0, width * sin) - Math.min(0, size * cos);
  return { origin: { x, y }, width, fontSize: size };
}

/**
 * The words of one line at one height and on one baseline, each as wide as its own ink. Set each at
 * the height of its own letters, `ve` would be smaller text than `şartlarla` beside it and stand
 * higher than it: a reader could neither join the line nor the paragraph (PF-58).
 */
export function onOneBaseline<T extends Omit<OcrLayerWord, 'text' | 'confidence'>>(
  words: readonly T[],
): T[] {
  const [first] = words;
  if (first === undefined || words.length === 1) return [...words];
  const rad = (first.angle * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const across = words.map(({ origin: { x, y } }) => y * cos - x * sin);
  const foot = Math.min(...across);
  const head = Math.max(...words.map(({ fontSize }, i) => (across[i] ?? foot) + fontSize));
  return words.map((word) => {
    const along = word.origin.x * cos + word.origin.y * sin;
    const origin = { x: along * cos - foot * sin, y: along * sin + foot * cos };
    return { ...word, origin, fontSize: head - foot };
  });
}

/** A word without a letter or a digit is mostly a speck, and is kept only when it was read surely. */
const HAS_LETTER = /[\p{L}\p{N}]/u;
const SURE = 70;

/**
 * The confidence a word of `line` needs. In a line read surely a doubtful word is a word all the
 * same: one wrong letter in it is better than a hole in the sentence.
 */
function needed(text: string, line: TessLine, minConfidence: number): number {
  if (!HAS_LETTER.test(text)) return SURE;
  const sum = line.words.reduce((total, word) => total + word.confidence, 0);
  return line.words.length > 3 && text.length > 3 && sum / line.words.length >= SURE
    ? 0
    : minConfidence;
}

/** The bounds in the photo of a box of the sheet that was laid straight out of it. */
function boxInPhoto(toPhoto: readonly number[], { x0, y0, x1, y1 }: OcrPixelBox): OcrPixelBox {
  const corners = [
    project(toPhoto, x0, y0),
    project(toPhoto, x1, y0),
    project(toPhoto, x0, y1),
    project(toPhoto, x1, y1),
  ];
  const xs = corners.map((p) => p.x);
  const ys = corners.map((p) => p.y);
  return { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
}

function lineInPhoto(toPhoto: readonly number[], { x0, y0, x1, y1 }: OcrPixelBox): OcrPixelBox {
  const a = project(toPhoto, x0, y0);
  const b = project(toPhoto, x1, y1);
  return { x0: a.x, y0: a.y, x1: b.x, y1: b.y };
}

export interface RecognisedWords {
  readonly words: OcrWord[];
  readonly lines: OcrLine[];
  /** Words below `OCR_MIN_WORD_CONFIDENCE`. */
  readonly dropped: number;
}

/** Kept words in reading order (blocks → paragraphs → lines → words). */
export function wordsFromBlocks(
  blocks: readonly TessBlock[],
  toUser: TextMatrix,
  minConfidence = OCR_MIN_WORD_CONFIDENCE,
  toPhoto?: readonly number[],
): RecognisedWords {
  const s = pointsPerPixel(toUser);
  const words: OcrWord[] = [];
  const lines: OcrLine[] = [];
  let dropped = 0;
  for (const block of blocks) {
    for (const paragraph of block.paragraphs) {
      for (const line of paragraph.lines) {
        const b = toPhoto ? lineInPhoto(toPhoto, line.baseline) : line.baseline;
        const slope = b.x1 === b.x0 ? 0 : (b.y1 - b.y0) / (b.x1 - b.x0);
        // Baseline direction (pixels, y down) in user space.
        const dir = mapPoint(toUser, 1, slope);
        const origin0 = mapPoint(toUser, 0, 0);
        const angle = (Math.atan2(dir.y - origin0.y, dir.x - origin0.x) * 180) / Math.PI;
        const rowHeight =
          line.rowAttributes.rowHeight > 0
            ? line.rowAttributes.rowHeight
            : Math.max(1, line.bbox.y1 - line.bbox.y0);
        const fontSize = rowHeight * s;
        const descent = Math.abs(line.rowAttributes.descenders);
        const lineIndex = lines.length;
        const own: OcrWord[] = [];
        for (const word of line.words) {
          const text = word.text.trim().normalize('NFC');
          if (text === '') continue;
          if (word.confidence < needed(text, line, minConfidence)) {
            dropped++;
            continue;
          }
          const box = toPhoto ? boxInPhoto(toPhoto, word.bbox) : word.bbox;
          const rect = pixelBoxToUser(toUser, box);
          const baselineY = b.y0 + slope * (box.x0 - b.x0);
          const geometry = inkGeometry(rect, angle) ?? {
            origin: mapPoint(toUser, box.x0, baselineY + descent),
            width: Math.max(0, box.x1 - box.x0) * s,
            fontSize,
          };
          own.push({
            text,
            ...geometry,
            angle,
            confidence: word.confidence,
            rect,
            pixelBox: box,
            line: lineIndex,
            lowConfidence: word.confidence < OCR_LOW_CONFIDENCE,
          });
        }
        words.push(...onOneBaseline(own));
        if (own.length > 0) lines.push({ baseline: b, angle, fontSize });
      }
    }
  }
  return { words, lines, dropped };
}

/** Tesseract language codes (ISO 639-2/T, with script suffixes) → BCP 47 for /Lang. */
const BCP47: Readonly<Record<string, string>> = {
  eng: 'en',
  tur: 'tr',
  deu: 'de',
  fra: 'fr',
  spa: 'es',
  ita: 'it',
  por: 'pt',
  nld: 'nl',
  rus: 'ru',
  pol: 'pl',
  ces: 'cs',
  swe: 'sv',
  dan: 'da',
  nor: 'no',
  fin: 'fi',
  ell: 'el',
  ukr: 'uk',
  ara: 'ar',
  heb: 'he',
  jpn: 'ja',
  kor: 'ko',
  chi_sim: 'zh-Hans',
  chi_tra: 'zh-Hant',
};

export function languageTag(code: string): string {
  return BCP47[code] ?? code.split('_')[0] ?? code;
}
