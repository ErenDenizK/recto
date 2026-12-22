/**
 * How the pages mode lays its grid out (DSN-108), the approved frame's pages screen: for the grid
 * itself, and for what makes its pictures ahead of it (`ahead.ts`).
 */
import {
  gridSections,
  layoutPagesGrid,
  PAD_TOP_PLAIN,
  type PagesGrid,
} from '@pdf-editor/app-core/pages';
import type { Workspace } from '@pdf-editor/app-core/workspace';

/**
 * The thumbnail's width: the approved frame's pages screen, 164 for a fine pointer and 148 for
 * a finger (DSN-108). One size, no slider (DSN-100).
 */
const THUMB = { pointer: 164, touch: 148 } as const;
/** A cell's padding round its page and number: its focus ring and press area (the prototype's). */
export const CELL_PAD = 8;
/** Between the pages: 16 between the padded cells, 32 between the pages themselves. */
const CELL_GAP = 16 + 2 * CELL_PAD;

/**
 * The active document's grid, `width` wide, for controls of size `control` (44 for a finger); the
 * pieces take `insetY` at the top and the bottom.
 */
export function layoutGrid(
  ws: Workspace,
  width: number,
  control: number,
  insetY: number,
): PagesGrid {
  return layoutPagesGrid(ws, gridSections(ws, 'document'), {
    width,
    cellWidth: control === 44 ? THUMB.touch : THUMB.pointer,
    gap: CELL_GAP,
    overTop: insetY - PAD_TOP_PLAIN,
    padBottom: insetY,
  });
}
