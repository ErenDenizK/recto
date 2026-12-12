/**
 * How an open paragraph is drawn, for the style pill (DSN-118, PF-33): its colour when every
 * run shares one, and whether all of it is bold and italic, by its font or by a style change.
 * Read from the page's runs when the paragraph opens, then from what each style change answers.
 */
import type { LocatedRun, ParagraphBlock, ParagraphLook } from '@pdf-editor/engine';

import { PEN_COLOURS } from '../mark/choice';

export interface Look {
  /** RGB 0–255, or null when the runs differ. */
  readonly fill: readonly [number, number, number] | null;
  readonly bold: boolean;
  readonly italic: boolean;
}

/** The pen's four inks as RGB, in the pill's order. */
export const INKS: readonly (readonly [number, number, number])[] = PEN_COLOURS.map(
  (hex) =>
    [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16)) as unknown as [
      number,
      number,
      number,
    ],
);

/** The ink `fill` is, by index, or null when it is none of the four. */
export function inkOf(fill: Look['fill']): number | null {
  if (fill === null) return null;
  const i = INKS.findIndex((ink) => ink.every((v, k) => v === fill[k]));
  return i < 0 ? null : i;
}

/** A run whose axes are not at right angles: slanted, by a style change or its own matrix. */
function slanted(run: LocatedRun): boolean {
  const [a, b, c, d] = run.matrix;
  const x = Math.hypot(a, b);
  const y = Math.hypot(c, d);
  return x > 0 && y > 0 && Math.abs((a * c + b * d) / (x * y)) > 1e-3;
}

/** The look of `block` from the page's `runs` (its own runs matched by object path). */
export function lookOfRuns(block: ParagraphBlock, runs: readonly LocatedRun[]): Look {
  const paths = new Set(block.ref.runs.map((r) => r.objectPath.join('/')));
  const own = runs.filter((r) => paths.has(r.objectPath.join('/')));
  const first = own[0]?.fill;
  const shared =
    first !== undefined && own.every((r) => r.fill?.slice(0, 3).every((v, k) => v === first[k]));
  return {
    fill: shared ? [first[0], first[1], first[2]] : null,
    bold: own.length > 0 && own.every((r) => r.font.bold || r.renderMode === 2),
    italic: own.length > 0 && own.every((r) => r.font.italic || slanted(r)),
  };
}

/** The look a style change answers with (`ParagraphEditResult.restyled.after`). */
export function lookOfAfter(after: ParagraphLook): Look {
  const on = (trait: ParagraphLook['bold']) => trait === 'font' || trait === 'synthetic';
  return {
    fill: after.fill ? [after.fill[0], after.fill[1], after.fill[2]] : null,
    bold: on(after.bold),
    italic: on(after.italic),
  };
}
