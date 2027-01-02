/**
 * The look of the notes Recto makes (PF-50): a small sheet of paper in the note's colour, its lower
 * right corner folded, with two short lines of writing. PDFium's own note is a bubble with a hard
 * black outline; a reader that draws the file's appearance (most do) shows ours instead.
 *
 * What makes a note ours is its id (/NM), which undo, redo and a reopened file keep, so nothing
 * else is stored. A note from anywhere else keeps the look it came with.
 */
import type { Rect } from '@pdf-editor/document-model';

import { pdfNumber } from './ink-outline';

/** The start of the id of every note made in Recto. */
export const NOTE_ID_PREFIX = 'recto-note-';

/** The box the sheet is drawn in, points a side; a note of another size scales it. */
const BOX = 20;

/** `#RRGGBB` darkened to `share` of itself, as the operands of `rg` and `RG`. */
function shade(color: string, share: number): string {
  return [1, 3, 5]
    .map((at) => ((Number.parseInt(color.slice(at, at + 2), 16) / 255) * share).toFixed(3))
    .join(' ');
}

/** The normal appearance (user space) of a note at `rect` in `color` (`#RRGGBB`). */
export function noteAppearance(rect: Rect, color: string): string {
  const [sx, sy] = [rect.width / BOX, rect.height / BOX];
  // Pairs of coordinates in the box, y up.
  const at = (...points: readonly number[]): string =>
    points.map((v, i) => pdfNumber(i % 2 === 0 ? rect.x + v * sx : rect.y + v * sy)).join(' ');
  const edge = shade(color, 0.8);
  return [
    `${shade(color, 1)} rg ${edge} RG 0.8 w 1 j 1 J`,
    // The sheet: three round corners (3.5) and the cut of the fold (6).
    `${at(5, 1.5)} m ${at(12.5, 1.5)} l ${at(18.5, 7.5)} l ${at(18.5, 15)} l`,
    `${at(18.5, 16.93, 16.93, 18.5, 15, 18.5)} c ${at(5, 18.5)} l`,
    `${at(3.07, 18.5, 1.5, 16.93, 1.5, 15)} c ${at(1.5, 5)} l`,
    `${at(1.5, 3.07, 3.07, 1.5, 5, 1.5)} c b`,
    // The folded corner.
    `${edge} rg ${at(12.5, 1.5)} m ${at(12.5, 6)} l`,
    `${at(12.5, 7, 13, 7.5, 14, 7.5)} c ${at(18.5, 7.5)} l b`,
    // Two lines of writing.
    `${shade(color, 0.42)} RG 1.3 w`,
    `${at(5.5, 13.5)} m ${at(14.5, 13.5)} l S ${at(5.5, 10)} m ${at(11, 10)} l S`,
  ].join('\n');
}
